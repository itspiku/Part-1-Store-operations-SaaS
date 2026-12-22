import { randomBytes, randomUUID } from "node:crypto";
import { Client } from "pg";
import { inject } from "vitest";
import { urlFor } from "../../scripts/lib/database";
import type { Role } from "@/lib/permissions";
import { closePools } from "@/server/db/client";
import { createOrder } from "@/server/services/orders";
import { createStore } from "@/server/services/stores";
import { storeRunner } from "@/server/store-context";
import { ROLE_PASSWORDS } from "./global-setup";

/** Gives a test file its own database, with the app's connections pointed at it. */
export async function createTestDatabase() {
  const serverUrl = inject("adminUrl");
  const name = `test_${randomBytes(6).toString("hex")}`;
  const url = new URL(serverUrl);
  url.pathname = `/${name}`;
  const adminUrl = url.toString();

  const server = new Client({ connectionString: serverUrl });
  await server.connect();
  // PostgreSQL copies a template for one caller at a time.
  await server.query("select pg_advisory_lock(727003)");
  await server.query(`create database ${name} template template_app`);
  await server.end();

  process.env.DATABASE_URL_TENANT = urlFor(adminUrl, "app_tenant", ROLE_PASSWORDS.app_tenant);
  process.env.DATABASE_URL_SYSTEM = urlFor(adminUrl, "app_system", ROLE_PASSWORDS.app_system);
  process.env.DATABASE_POOL_SIZE ??= "5";
  process.env.BETTER_AUTH_SECRET = "test-secret-test-secret-test-secret";
  process.env.APP_URL = "http://localhost:3000";

  const admin = new Client({ connectionString: adminUrl });
  await admin.connect();
  return {
    /** Superuser connection. Sees everything; use it to set up and to check results. */
    admin,
    adminUrl,
    tenantUrl: process.env.DATABASE_URL_TENANT,
    systemUrl: process.env.DATABASE_URL_SYSTEM,
    async close() {
      await closePools();
      await admin.end();
    },
  };
}

export type TestDatabase = Awaited<ReturnType<typeof createTestDatabase>>;

export async function createUser(db: TestDatabase, name: string) {
  const id = randomUUID();
  const email = `${name.toLowerCase().replace(/\W+/g, ".")}.${id.slice(0, 8)}@example.test`;
  await db.admin.query(`insert into auth."user" (id, name, email) values ($1, $2, $3)`, [id, name, email]);
  return { id, name, email };
}

export async function addMember(db: TestDatabase, slug: string, name: string, role: Role) {
  const user = await createUser(db, name);
  await db.admin.query(
    `insert into members (store_id, user_id, role, name, email)
     select id, $2, $3, $4, $5 from stores where slug = $1`,
    [slug, user.id, role, user.name, user.email],
  );
  return { user, run: storeRunner(user.id, slug) };
}

/** A store with an owner, a manager and a support person, each with a runner. */
export async function createTeam(db: TestDatabase, storeName: string) {
  const ownerUser = await createUser(db, `${storeName} Owner`);
  const { slug } = await createStore(ownerUser, { name: storeName, currency: "USD" });
  const { rows } = await db.admin.query<{ id: string }>("select id from stores where slug = $1", [slug]);
  return {
    slug,
    storeId: rows[0].id,
    owner: { user: ownerUser, run: storeRunner(ownerUser.id, slug) },
    manager: await addMember(db, slug, `${storeName} Manager`, "manager"),
    support: await addMember(db, slug, `${storeName} Support`, "support"),
  };
}

export type Team = Awaited<ReturnType<typeof createTeam>>;

/** A paid order for two items at $10.00 and one at $5.00, plus $2.00 tax: $27.00. */
export async function createPaidOrder(team: Team) {
  return team.owner.run("order:write", (ctx) =>
    createOrder(ctx, {
      customer: { name: "Test Customer", email: `${randomUUID()}@example.test`, phone: null },
      items: [
        { name: "Mug", sku: "MUG", quantity: 2, unitCents: 1000 },
        { name: "Filter", sku: null, quantity: 1, unitCents: 500 },
      ],
      taxCents: 200,
      shippingCents: 0,
      markPaid: true,
    }),
  );
}
