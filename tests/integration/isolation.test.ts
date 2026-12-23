// Proves that one store cannot see or change another store's data.
//
// The list of tables is read from PostgreSQL, not typed here, so a table added
// later is tested automatically and fails if its protection was forgotten.
import { randomUUID } from "node:crypto";
import { Client, Pool } from "pg";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { createApiKey, revokeApiKey } from "@/server/services/api-keys";
import { getCustomer, listCustomers, updateCustomerNotes } from "@/server/services/customers";
import { changeOrderStatus, getOrder, listOrders } from "@/server/services/orders";
import { approveRefund, listRefunds, rejectRefund, requestRefund } from "@/server/services/refunds";
import { changeRole, inviteStaff, listStaff, removeMember, revokeInvitation } from "@/server/services/staff";
import { getSupplierInvoice } from "@/server/services/supplier-invoices";
import { listMyStores } from "@/server/services/stores";
import { createPaidOrder, createTeam, createTestDatabase, type Team, type TestDatabase } from "./helpers";
import { attemptCrossStoreAccess, findUnprotectedTables, listStoreTables } from "./isolation-probe";

let db: TestDatabase;
let alpha: Team;
let beta: Team;
let betaOrderId: string;
let betaRefundId: string;

/** Puts at least one row in every store table. */
async function fill(team: Team) {
  const order = await createPaidOrder(team);
  const { items } = await team.owner.run("order:read", (ctx) => getOrder(ctx, order.id));
  const refund = await team.support.run("refund:request", (ctx) =>
    requestRefund(ctx, {
      orderId: order.id,
      amountCents: 1000,
      items: [{ orderItemId: items[0].id, quantity: 1 }],
      reason: "Damaged",
      idempotencyKey: randomUUID(),
    }),
  );
  await db.admin.query("insert into subscriptions (store_id, stripe_customer_id, status) values ($1, $2, 'active')", [
    team.storeId,
    `cus_${team.slug}`,
  ]);
  await team.owner.run("staff:manage", (ctx) => inviteStaff(ctx, { email: "new@example.test", role: "support" }));
  await team.owner.run("api:manage", (ctx) => createApiKey(ctx, { name: "Agent", canRecordRefunds: true }));
  await db.admin.query(
    `insert into supplier_invoices (store_id, id, type, supplier_name, number, issued, currency, total, details, approved_by, approved_at)
     values ($1, gen_random_uuid(), 'invoice', 'Marsh & Co', 'S-1', '2026-05-04', 'GBP', 12.5, '{"lines": []}', 'Owner', now())`,
    [team.storeId],
  );
  return { orderId: order.id, refundId: refund.id };
}

beforeAll(async () => {
  db = await createTestDatabase();
  alpha = await createTeam(db, "Alpha");
  beta = await createTeam(db, "Beta");
  await fill(alpha);
  ({ orderId: betaOrderId, refundId: betaRefundId } = await fill(beta));
});
afterAll(() => db?.close());

describe("database setup", () => {
  test("the app's roles cannot bypass row-level security", async () => {
    const { rows } = await db.admin.query(
      "select rolname, rolsuper, rolbypassrls, rolcreaterole from pg_roles where rolname in ('app_tenant', 'app_system') order by 1",
    );
    expect(rows).toEqual([
      { rolname: "app_system", rolsuper: false, rolbypassrls: false, rolcreaterole: false },
      { rolname: "app_tenant", rolsuper: false, rolbypassrls: false, rolcreaterole: false },
    ]);
    const owned = await db.admin.query(
      "select tablename from pg_tables where tableowner in ('app_tenant', 'app_system')",
    );
    expect(owned.rows).toEqual([]);
  });

  test("every table has row-level security enabled, forced, and a policy", async () => {
    expect(await findUnprotectedTables(db.admin)).toEqual([]);
  });

  test("the store role has no access to passwords or sessions", async () => {
    const client = new Client({ connectionString: db.tenantUrl });
    await client.connect();
    for (const table of ["user", "session", "account", "verification"]) {
      await expect(client.query(`select * from auth."${table}"`)).rejects.toThrow(/permission denied/);
    }
    await client.end();
  });

  test("links between tables include the store", async () => {
    // Foreign keys skip row-level security, so each must carry store_id itself.
    const { rows } = await db.admin.query(`
      select c.conrelid::regclass::text as "from", c.confrelid::regclass::text as "to"
      from pg_constraint c
      where c.contype = 'f' and c.connamespace = 'public'::regnamespace
        and c.confrelid <> 'stores'::regclass
        and c.confrelid <> 'auth."user"'::regclass
        and not exists (
          select 1 from unnest(c.conkey) k join pg_attribute a on a.attrelid = c.conrelid and a.attnum = k
          where a.attname = 'store_id')`);
    expect(rows).toEqual([]);
  });
});

describe("raw SQL as store Alpha", () => {
  test("no table lets Alpha read, change, add or delete Beta's rows", async () => {
    const tables = await listStoreTables(db.admin);
    // Guards against the list silently coming back short.
    expect(tables.map((t) => t.name)).toEqual(
      expect.arrayContaining(["stores", "members", "invitations", "customers", "orders", "order_items", "refunds", "refund_items", "audit_log", "subscriptions", "api_keys", "supplier_invoices"]),
    );
    for (const table of tables) {
      const result = await attemptCrossStoreAccess(db, table, alpha.storeId, beta.storeId);
      expect(result, table.name).toEqual({ ownVisible: true, leaks: [] });
    }
  });

  test("with no store chosen, every table is empty", async () => {
    const client = new Client({ connectionString: db.tenantUrl });
    await client.connect();
    for (const { name } of await listStoreTables(db.admin)) {
      const { rows } = await client.query(`select count(*)::int as n from ${name}`);
      expect(rows[0].n, name).toBe(0);
    }
    await client.end();
  });

  test("an order cannot point at another store's customer", async () => {
    const { rows } = await db.admin.query("select id from customers where store_id = $1 limit 1", [beta.storeId]);
    await expect(
      db.admin.query(
        `insert into orders (store_id, number, customer_id, currency, subtotal_cents, tax_cents, shipping_cents, total_cents)
         values ($1, 9999, $2, 'USD', 0, 0, 0, 0)`,
        [alpha.storeId, rows[0].id],
      ),
    ).rejects.toThrow(/foreign key/);
  });

  test("audit entries cannot be changed or deleted", async () => {
    const client = new Client({ connectionString: db.tenantUrl });
    await client.connect();
    await client.query("begin");
    await client.query("select set_config('app.store_id', $1, true)", [alpha.storeId]);
    await client.query("savepoint s");
    await expect(client.query("update audit_log set actor_name = 'x'")).rejects.toThrow(/permission denied/);
    await client.query("rollback to s");
    await expect(client.query("delete from audit_log")).rejects.toThrow(/permission denied/);
    await client.end();
  });

  test("the store role cannot make a demo store, which the daily reset would delete", async () => {
    const client = new Client({ connectionString: db.tenantUrl });
    await client.connect();
    const id = randomUUID();
    await client.query("begin");
    await client.query("select set_config('app.store_id', $1, true)", [id]);
    await expect(
      client.query("insert into stores (id, slug, name, is_demo) values ($1, 'fake-demo', 'Fake', true)", [id]),
    ).rejects.toThrow(/row-level security/);
    await client.query("rollback");
    await client.query("begin");
    await client.query("select set_config('app.store_id', $1, true)", [alpha.storeId]);
    await expect(client.query("update stores set is_demo = true")).rejects.toThrow(/permission denied/);
    await client.end();
  });

  test("the system role can only reach demo stores and billing", async () => {
    const client = new Client({ connectionString: db.systemUrl });
    await client.connect();
    for (const name of ["stores", "members", "invitations", "customers", "orders", "order_items", "refunds", "refund_items", "audit_log"]) {
      const { rows } = await client.query(`select count(*)::int as n from ${name}`);
      expect(rows[0].n, name).toBe(0);
    }
    await client.end();
  });
});

describe("through the app", () => {
  test("someone from Alpha cannot open Beta, and can't tell that it exists", async () => {
    const { storeRunner } = await import("@/server/store-context");
    const real = storeRunner(alpha.owner.user.id, beta.slug)("order:read", (ctx) => listOrders(ctx, {}));
    await expect(real).rejects.toMatchObject({ code: "not_found", message: "Store not found." });
    const fake = storeRunner(alpha.owner.user.id, "no-such-store")("order:read", (ctx) => listOrders(ctx, {}));
    await expect(fake).rejects.toMatchObject({ code: "not_found", message: "Store not found." });
  });

  test("Beta's record ids do nothing inside Alpha", async () => {
    const run = alpha.owner.run;
    const ids = await db.admin.query(
      `select (select customer_id from orders where id = $1) as customer,
              (select id from members where store_id = $2 and role = 'support') as member,
              (select id from invitations where store_id = $2) as invitation,
              (select id from api_keys where store_id = $2) as key,
              (select id from supplier_invoices where store_id = $2) as invoice`,
      [betaOrderId, beta.storeId],
    );
    const { customer, member, invitation, key, invoice } = ids.rows[0];
    const snapshot = () => db.admin.query(
      `select (select json_agg(o order by o.id) from orders o where store_id = $1) as orders,
              (select json_agg(r order by r.id) from refunds r where store_id = $1) as refunds,
              (select json_agg(c order by c.id) from customers c where store_id = $1) as customers,
              (select json_agg(m order by m.id) from members m where store_id = $1) as members,
              (select json_agg(i order by i.id) from invitations i where store_id = $1) as invitations,
              (select json_agg(k order by k.id) from api_keys k where store_id = $1) as keys`,
      [beta.storeId],
    ).then((r) => r.rows[0]);
    const before = await snapshot();

    const attempts = [
      run("order:read", (ctx) => getOrder(ctx, betaOrderId)),
      run("order:write", (ctx) => changeOrderStatus(ctx, betaOrderId, "shipped")),
      run("customer:read", (ctx) => getCustomer(ctx, customer)),
      run("customer:note", (ctx) => updateCustomerNotes(ctx, customer, "hacked")),
      run("refund:request", (ctx) =>
        requestRefund(ctx, { orderId: betaOrderId, amountCents: 1, items: [], reason: "x", idempotencyKey: randomUUID() })),
      run("refund:decide", (ctx) => rejectRefund(ctx, betaRefundId, "x")),
      approveRefund(run, betaRefundId, null),
      run("staff:manage", (ctx) => changeRole(ctx, member, "manager")),
      run("staff:manage", (ctx) => removeMember(ctx, member)),
      run("staff:manage", (ctx) => revokeInvitation(ctx, invitation)),
      run("api:manage", (ctx) => revokeApiKey(ctx, key)),
      run("invoice:read", (ctx) => getSupplierInvoice(ctx, invoice)),
    ];
    for (const result of await Promise.allSettled(attempts)) {
      expect(result).toMatchObject({ status: "rejected", reason: { code: "not_found" } });
    }
    expect(await snapshot()).toEqual(before);
  });

  test("lists contain only the current store's rows", async () => {
    for (const team of [alpha, beta]) {
      const result = await team.owner.run("order:read", async (ctx) => ({
        orders: (await listOrders(ctx, {})).rows.map((row) => row.order.storeId),
        refunds: (await listRefunds(ctx, {})).rows.map((row) => row.refund.storeId),
        customers: (await listCustomers(ctx, {})).total,
        staff: (await listStaff(ctx)).staff.length,
      }));
      expect(result).toEqual({ orders: [team.storeId], refunds: [team.storeId], customers: 1, staff: 3 });
    }
    expect(await listMyStores(alpha.support.user.id)).toEqual([{ slug: alpha.slug, name: "Alpha", role: "support" }]);
  });

  test("parallel requests on shared connections never mix stores", async () => {
    // 300 requests over 5 connections, so each connection serves both stores many times.
    const results = await Promise.all(
      Array.from({ length: 300 }, async (_, i) => {
        const team = i % 2 ? alpha : beta;
        const seen = await team.owner.run("order:read", async (ctx) => {
          const { rows } = await ctx.tx.execute<{ store_id: string }>("select store_id from orders");
          return rows.map((row) => row.store_id);
        });
        return seen.length === 1 && seen[0] === team.storeId;
      }),
    );
    expect(results.every(Boolean)).toBe(true);
  });

  test("a connection keeps no store after its transaction ends", async () => {
    const pool = new Pool({ connectionString: db.tenantUrl, max: 1 });
    const client = await pool.connect();
    await client.query("begin");
    await client.query("select set_config('app.store_id', $1, true)", [alpha.storeId]);
    expect((await client.query("select 1 from orders")).rowCount).toBe(1);
    await client.query("commit");
    client.release();
    expect((await pool.query("select 1 from orders")).rowCount).toBe(0);
    await pool.end();
  });
});
