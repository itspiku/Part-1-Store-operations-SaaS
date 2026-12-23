// Runs a real PostgreSQL server from an npm package, so no Docker is needed.
import { existsSync } from "node:fs";
import path from "node:path";
import EmbeddedPostgres from "embedded-postgres";

// Loading embedded-postgres makes Node finish with "success" even after a failure, so failed tests
// would look like passes. Leaving first, with no code given, keeps the real result.
process.prependListener("beforeExit", () => process.exit());

export async function startPostgres(options: { dir: string; port: number; persistent: boolean }) {
  const output: string[] = [];
  const record = (line: unknown) => {
    output.push(String(line));
    if (output.length > 50) output.shift();
  };
  const server = new EmbeddedPostgres({
    databaseDir: options.dir,
    user: "postgres",
    password: "postgres",
    port: options.port,
    persistent: options.persistent,
    initdbFlags: ["--encoding=UTF8", "--locale=C"],
    // Only this computer may connect.
    postgresFlags: ["-c", "listen_addresses=127.0.0.1"],
    onLog: record,
    onError: record,
  });
  try {
    if (!existsSync(path.join(options.dir, "PG_VERSION"))) await server.initialise();
    await server.start();
  } catch (error) {
    throw new Error(`PostgreSQL did not start.\n${output.join("\n")}`, { cause: error });
  }
  return {
    adminUrl: (database: string) =>
      `postgres://postgres:postgres@127.0.0.1:${options.port}/${database}`,
    async ensureDatabase(name: string) {
      const client = server.getPgClient();
      await client.connect();
      try {
        const { rowCount } = await client.query("select 1 from pg_database where datname = $1", [name]);
        if (!rowCount) await client.query(`create database ${client.escapeIdentifier(name)}`);
      } finally {
        await client.end();
      }
    },
    stop: () => server.stop(),
  };
}
