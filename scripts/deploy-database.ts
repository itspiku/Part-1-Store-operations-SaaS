// Prepares a hosted database: creates the two limited roles, applies new
// migrations, and fills the demo stores the first time.
//
//   ADMIN_DATABASE_URL    the database owner's direct (not pooled) address
//   DATABASE_URL_TENANT   address the app uses for store data, user app_tenant
//   DATABASE_URL_SYSTEM   address the app uses for login and billing, user app_system
//   DEMO_PASSWORD         optional; creates the demo stores if they are missing
import { existsSync } from "node:fs";
import { loadEnvFile } from "node:process";
import { Client } from "pg";
import { migrate, provisionRoles } from "./lib/database";

if (existsSync(".env.production.local")) loadEnvFile(".env.production.local");

function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not set`);
  return value;
}
function passwordFor(role: string, name: string): string {
  const url = new URL(required(name));
  if (url.username !== role) throw new Error(`${name} must sign in as ${role}`);
  const password = decodeURIComponent(url.password);
  if (password.length < 24) throw new Error(`Use a password of at least 24 characters in ${name}`);
  return password;
}

const adminUrl = required("ADMIN_DATABASE_URL");
await provisionRoles(adminUrl, {
  app_tenant: passwordFor("app_tenant", "DATABASE_URL_TENANT"),
  app_system: passwordFor("app_system", "DATABASE_URL_SYSTEM"),
});
const applied = await migrate(adminUrl);
console.log(applied.length ? `Applied ${applied.join(", ")}` : "No new migrations");

// Hosts differ in what a new role is given, so check the result where it runs.
const client = new Client({ connectionString: required("DATABASE_URL_TENANT") });
await client.connect();
const { rows } = await client.query(
  `select rolsuper or rolbypassrls as unsafe, (select count(*)::int from public.stores) as visible,
          (select count(*)::int from pg_tables where tableowner = current_user) as owned
   from pg_roles where rolname = current_user`,
);
await client.end();
if (rows[0].unsafe || rows[0].visible > 0 || rows[0].owned > 0) {
  throw new Error("app_tenant can get around row-level security on this server. Do not go live.");
}
console.log("Store isolation is active for app_tenant");

if (process.env.DEMO_PASSWORD) {
  const { systemDb, closePools } = await import("../src/server/db/client");
  const { stores } = await import("../src/server/db/schema");
  // This role can see demo stores only, so an empty list means there are none yet.
  if ((await systemDb().select({ id: stores.id }).from(stores)).length === 0) {
    const { resetDemo } = await import("../src/server/demo-seed");
    await resetDemo(process.env.DEMO_PASSWORD);
    console.log("Demo stores created");
  }
  await closePools();
}
