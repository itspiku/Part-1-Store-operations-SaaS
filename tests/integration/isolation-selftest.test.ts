// Tests the isolation tests: breaks one protection at a time in a scratch
// database and checks that the probes notice. Without this, a probe that never
// fails would look the same as a system that never leaks.
import { afterAll, beforeAll, expect, test } from "vitest";
import { createPaidOrder, createTeam, createTestDatabase, type Team, type TestDatabase } from "./helpers";
import { attemptCrossStoreAccess, findUnprotectedTables } from "./isolation-probe";

let db: TestDatabase;
let alpha: Team;
let beta: Team;
const customers = { name: "customers", storeColumn: "store_id" };

beforeAll(async () => {
  db = await createTestDatabase();
  alpha = await createTeam(db, "Alpha");
  beta = await createTeam(db, "Beta");
  await createPaidOrder(alpha);
  await createPaidOrder(beta);
});
afterAll(() => db?.close());

const probe = () => attemptCrossStoreAccess(db, customers, alpha.storeId, beta.storeId);

test("starts out clean", async () => {
  expect(await probe()).toEqual({ ownVisible: true, leaks: [] });
  expect(await findUnprotectedTables(db.admin)).toEqual([]);
});

test("notices when row-level security is switched off", async () => {
  await db.admin.query("alter table customers disable row level security");
  expect((await probe()).leaks).toEqual(["read", "update", "insert"]);
  expect(await findUnprotectedTables(db.admin)).toEqual(["customers"]);
  await db.admin.query("alter table customers enable row level security");
});

test("notices a policy that allows too much", async () => {
  await db.admin.query("create policy oops on customers for select to app_tenant using (true)");
  expect((await probe()).leaks).toContain("read");
  await db.admin.query("drop policy oops on customers");
});

test("notices a new table that nobody protected", async () => {
  await db.admin.query("create table loyalty_points (store_id uuid not null, points integer not null)");
  expect(await findUnprotectedTables(db.admin)).toEqual(["loyalty_points"]);
  await db.admin.query("drop table loyalty_points");
});
