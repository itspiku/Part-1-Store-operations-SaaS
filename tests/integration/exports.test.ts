import { afterAll, beforeAll, expect, test } from "vitest";
import { exportCustomers, exportOrders } from "@/server/services/exports";
import { dailySales, getOrder, getOverview, SALES_DAYS } from "@/server/services/orders";
import { createPaidOrder, createTeam, createTestDatabase, type Team, type TestDatabase } from "./helpers";

let db: TestDatabase;
let alpha: Team;
let beta: Team;

beforeAll(async () => {
  db = await createTestDatabase();
  [alpha, beta] = [await createTeam(db, "Alpha"), await createTeam(db, "Beta")];
  for (const team of [alpha, alpha, alpha, beta]) await createPaidOrder(team);
});
afterAll(() => db?.close());

test("exports hold the current store's rows only, and are logged", async () => {
  const orders = await alpha.manager.run("data:export", (ctx) => exportOrders(ctx, {}));
  expect(orders.rows.map((row) => row[0])).toEqual([1003, 1002, 1001]);
  expect(orders.rows[0].slice(5)).toEqual(["USD", "25.00", "2.00", "0.00", "27.00", "27.00", "0.00"]);
  expect(orders.rows.every((row) => row.length === orders.header.length)).toBe(true);
  const customers = await alpha.owner.run("data:export", (ctx) => exportCustomers(ctx, {}));
  expect(customers.rows).toHaveLength(3);
  expect(customers.rows[0].slice(4)).toEqual([1, "USD", "27.00"]);
  expect((await alpha.owner.run("data:export", (ctx) => exportOrders(ctx, { q: "1002", status: "paid" }))).rows).toHaveLength(1);
  const { rows } = await db.admin.query("select action, after from audit_log where action like '%.exported' order by id");
  expect(rows).toEqual([
    { action: "orders.exported", after: { rows: 3 } },
    { action: "customers.exported", after: { rows: 3 } },
    { action: "orders.exported", after: { rows: 1, search: "1002", status: "paid" } },
  ]);
});

test("support can't download everything", async () => {
  await expect(alpha.support.run("data:export", (ctx) => exportOrders(ctx, {}))).rejects.toMatchObject({ code: "forbidden" });
});

test("the sales chart covers every day and matches the headline number", async () => {
  await db.admin.query(
    `update orders set placed_at = case number when 1002 then (date_trunc('day', now() at time zone 'UTC') - interval '29 days') at time zone 'UTC'
       when 1003 then (date_trunc('day', now() at time zone 'UTC') - interval '29 days 1 second') at time zone 'UTC' else placed_at end
     where store_id = $1`, [alpha.storeId]);
  const { days, overview } = await alpha.owner.run("order:read", async (ctx) => ({ days: await dailySales(ctx), overview: await getOverview(ctx) }));
  expect(days).toHaveLength(SALES_DAYS);
  expect(days[0]).toMatchObject({ orders: 1, netCents: 2700 });
  expect(days[29]).toEqual({ day: new Date().toISOString().slice(0, 10), orders: 1, netCents: 2700 });
  expect(days.reduce((sum, day) => sum + day.netCents, 0)).toBe(overview.netCents);
  expect(days.reduce((sum, day) => sum + day.orders, 0)).toBe(overview.orders);
});

test("an order says when its refund window has closed", async () => {
  const { rows } = await db.admin.query("select id from orders where store_id = $1 and number = 1001", [beta.storeId]);
  const read = () => beta.support.run("order:read", (ctx) => getOrder(ctx, rows[0].id));
  expect((await read()).refundWindow).toMatchObject({ days: 30, closed: false });
  await db.admin.query("update orders set paid_at = now() - interval '31 days' where id = $1", [rows[0].id]);
  expect((await read()).refundWindow).toMatchObject({ closed: true });
});
