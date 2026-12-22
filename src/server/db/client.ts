// The two database connections. ESLint stops anything outside src/server from
// importing this file; pages and actions go through withStore instead.
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { env } from "../env";
import * as schema from "./schema";

export type Db = NodePgDatabase<typeof schema>;
export type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

type Pools = { tenant: Pool; system: Pool };
// Next.js reloads modules in development; keep one set of pools across reloads.
const globalPools = globalThis as unknown as { __storeOpsPools?: Pools };

function pools(): Pools {
  if (!globalPools.__storeOpsPools) {
    const make = (connectionString: string) => {
      const pool = new Pool({ connectionString, max: env().DATABASE_POOL_SIZE });
      // Without a listener, an idle connection dropping would crash the process.
      pool.on("error", (error) => console.error("Idle database connection failed", error));
      return pool;
    };
    globalPools.__storeOpsPools = {
      tenant: make(env().DATABASE_URL_TENANT),
      system: make(env().DATABASE_URL_SYSTEM),
    };
  }
  return globalPools.__storeOpsPools;
}

let tenant: Db | undefined;
let system: Db | undefined;

/** Store data. Row-level security applies to every query. */
export const tenantDb = () => (tenant ??= drizzle(pools().tenant, { schema }));

/** Login and billing tables only. */
export const systemDb = () => (system ??= drizzle(pools().system, { schema }));

export async function closePools() {
  const current = globalPools.__storeOpsPools;
  globalPools.__storeOpsPools = undefined;
  tenant = system = undefined;
  if (current) await Promise.all([current.tenant.end(), current.system.end()]);
}
