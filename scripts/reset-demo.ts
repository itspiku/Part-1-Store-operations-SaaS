// Rebuilds the demo stores. On AWS a daily scheduled container runs this; on Vercel the
// /api/cron/reset-demo address does the same job.
import { closePools } from "../src/server/db/client";
import { resetDemo } from "../src/server/demo-seed";
import { env } from "../src/server/env";

const { DEMO_PASSWORD } = env();
if (!DEMO_PASSWORD) throw new Error("DEMO_PASSWORD is not set");
await resetDemo(DEMO_PASSWORD);
await closePools();
console.log("Demo stores reset");
