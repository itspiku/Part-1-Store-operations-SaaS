import { Client } from "pg";
import type { TestDatabase } from "./helpers";

// Belong to no store. Anything else in the public schema must be protected.
const NOT_STORE_DATA = ["schema_migrations", "stripe_events"];

export type StoreTable = { name: string; storeColumn: string };

export async function listStoreTables(admin: Client): Promise<StoreTable[]> {
  const { rows } = await admin.query<{ name: string }>(
    `select c.relname as name from pg_class c
     where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p') and c.relname <> all($1)
     order by 1`,
    [NOT_STORE_DATA],
  );
  return rows.map(({ name }) => ({ name, storeColumn: name === "stores" ? "id" : "store_id" }));
}

/** Tables the app's roles can touch that are missing any part of their protection. */
export async function findUnprotectedTables(admin: Client): Promise<string[]> {
  const { rows } = await admin.query<{ name: string }>(
    `select c.relname as name from pg_class c
     where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p', 'v', 'm') and c.relname <> 'schema_migrations'
       and not (c.relrowsecurity and c.relforcerowsecurity
                and exists (select 1 from pg_policy p where p.polrelid = c.oid))
     order by 1`,
  );
  return rows.map((row) => row.name);
}

/**
 * Connects as the store role, chooses `ownStore`, and tries to read, update,
 * delete and insert rows of `otherStore`. Returns what got through.
 */
export async function attemptCrossStoreAccess(
  db: Pick<TestDatabase, "admin" | "tenantUrl">,
  table: StoreTable,
  ownStore: string,
  otherStore: string,
) {
  const { name, storeColumn } = table;
  const others = await db.admin.query(`select 1 from ${name} where ${storeColumn} = $1`, [otherStore]);
  if (!others.rowCount) throw new Error(`Test data is missing a row in ${name}, so nothing would be proved`);

  const client = new Client({ connectionString: db.tenantUrl });
  await client.connect();
  const leaks: string[] = [];
  try {
    await client.query("begin");
    await client.query("select set_config('app.store_id', $1, true)", [ownStore]);

    const visible = await client.query(`select ${storeColumn} as store from ${name}`);
    const ownVisible = visible.rows.some((row) => row.store === ownStore);
    if (visible.rows.some((row) => row.store !== ownStore)) leaks.push("read");

    const attempt = async (label: string, sql: string) => {
      await client.query("savepoint attempt");
      try {
        if ((await client.query(sql, [otherStore])).rowCount) leaks.push(label);
      } catch (error) {
        // Refused by a grant or a policy. Any other error means the attempt
        // itself was broken and proved nothing.
        if ((error as { code?: string }).code !== "42501") throw error;
      }
      await client.query("rollback to attempt");
    };

    // Uses a column the role may really update, so the policy is what is tested.
    const { rows: updatable } = await db.admin.query<{ column: string }>(
      `select quote_ident(attname) as column from pg_attribute
       where attrelid = $1::regclass and attnum > 0 and not attisdropped and attgenerated = '' and attidentity = ''
       order by has_column_privilege('app_tenant', attrelid, attnum, 'UPDATE') desc, attnum limit 1`,
      [name],
    );
    await attempt("update", `update ${name} set ${updatable[0].column} = ${updatable[0].column} where ${storeColumn} = $1`);
    await attempt("delete", `delete from ${name} where ${storeColumn} = $1`);

    // Copy one of the other store's rows back in. Column values are read by the
    // superuser, because this role cannot see them.
    const { rows: columns } = await db.admin.query<{ column: string }>(
      `select attname as column from pg_attribute
       where attrelid = $1::regclass and attnum > 0 and not attisdropped and attidentity = ''
         and has_column_privilege('app_tenant', attrelid, attnum, 'INSERT') order by attnum`,
      [name],
    );
    if (columns.length > 0) {
      const names = columns.map((c) => `"${c.column}"`).join(", ");
      const { rows: source } = await db.admin.query(`select to_jsonb(t) as row from ${name} t where ${storeColumn} = $1 limit 1`, [otherStore]);
      await client.query("savepoint attempt");
      try {
        await client.query(`insert into ${name} (${names}) select ${names} from jsonb_populate_record(null::${name}, $1)`, [source[0].row]);
        leaks.push("insert");
      } catch (error) {
        const code = (error as { code?: string }).code;
        // A policy is checked before unique keys, so 23505 means it let the row through.
        if (code === "23505") leaks.push("insert");
        else if (code !== "42501") throw error;
      }
      await client.query("rollback to attempt");
    }
    return { ownVisible, leaks };
  } finally {
    await client.end();
  }
}
