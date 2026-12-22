// Shared by local development, tests and production setup.
import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { Client } from "pg";

const MIGRATIONS = path.join(import.meta.dirname, "../../db/migrations");

async function withClient<T>(url: string, fn: (client: Client) => Promise<T>): Promise<T> {
  const client = new Client({ connectionString: url });
  await client.connect();
  try {
    return await fn(client);
  } finally {
    await client.end();
  }
}

/** Creates the two limited roles the app connects as, or updates their passwords. */
export async function provisionRoles(
  adminUrl: string,
  passwords: { app_tenant: string; app_system: string },
) {
  await withClient(adminUrl, async (client) => {
    for (const [role, password] of Object.entries(passwords)) {
      const { rowCount } = await client.query("select 1 from pg_roles where rolname = $1", [role]);
      const verb = rowCount ? "ALTER" : "CREATE";
      await client.query(`${verb} ROLE ${role} LOGIN PASSWORD ${client.escapeLiteral(password)}`);
    }
  });
}

/** Applies new files in db/migrations, each in its own transaction. */
export async function migrate(adminUrl: string): Promise<string[]> {
  return withClient(adminUrl, async (client) => {
    await client.query("select pg_advisory_lock(727001)");
    await client.query(
      `create table if not exists public.schema_migrations (
         name text primary key, checksum text not null, applied_at timestamptz not null default now())`,
    );
    const { rows } = await client.query<{ name: string; checksum: string }>(
      "select name, checksum from public.schema_migrations",
    );
    const done = new Map(rows.map((row) => [row.name, row.checksum]));
    const applied: string[] = [];
    for (const name of (await readdir(MIGRATIONS)).filter((f) => f.endsWith(".sql")).sort()) {
      // Line endings differ between Windows and Linux checkouts.
      const text = (await readFile(path.join(MIGRATIONS, name), "utf8")).replace(/\r\n/g, "\n");
      const checksum = createHash("sha256").update(text).digest("hex");
      if (done.has(name)) {
        if (done.get(name) !== checksum) {
          throw new Error(`${name} was changed after it was applied. Add a new migration instead.`);
        }
        continue;
      }
      try {
        await client.query("begin");
        await client.query(text);
        await client.query("insert into public.schema_migrations (name, checksum) values ($1, $2)", [
          name,
          checksum,
        ]);
        await client.query("commit");
      } catch (error) {
        await client.query("rollback");
        throw new Error(`Migration ${name} failed`, { cause: error });
      }
      applied.push(name);
    }
    return applied;
  });
}

/** Same server and database, different login. */
export function urlFor(adminUrl: string, user: string, password: string): string {
  const url = new URL(adminUrl);
  url.username = user;
  url.password = password;
  return url.toString();
}
