// Serves the production build against a throwaway database, for browser tests.
import { spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { migrate, provisionRoles, urlFor } from "./lib/database";
import { startPostgres } from "./lib/local-postgres";

const root = path.join(import.meta.dirname, "..");
const port = process.env.E2E_PORT ?? "3100";
const dir = await mkdtemp(path.join(tmpdir(), "store-ops-e2e-"));
const postgres = await startPostgres({ dir: path.join(dir, "data"), port: Number(process.env.E2E_DB_PORT ?? 54339), persistent: true });
const adminUrl = postgres.adminUrl("e2e");

Object.assign(process.env, {
  DATABASE_URL_TENANT: urlFor(adminUrl, "app_tenant", "tenant-e2e"),
  DATABASE_URL_SYSTEM: urlFor(adminUrl, "app_system", "system-e2e"),
  BETTER_AUTH_SECRET: "e2e-secret-e2e-secret-e2e-secret-e2e",
  APP_URL: `http://localhost:${port}`,
  DEMO_PASSWORD: "e2e-demo-password",
  CRON_SECRET: "e2e-cron-secret",
  // Enough to check webhook signatures. No test calls Stripe.
  STRIPE_SECRET_KEY: "sk_test_e2e",
  STRIPE_WEBHOOK_SECRET: "whsec_e2e",
  STRIPE_PRO_PRICE_ID: "price_e2e",
  // The real invoice reader can be connected by setting both; the tests only look at the link.
  INVOICE_READER_URL: process.env.INVOICE_READER_URL ?? "http://localhost:9",
  SUPPORT_AGENT_URL: "http://localhost:9",
  SUPPORT_AGENT_SECRET: "e2e-agent-e2e-agent-e2e-agent-e2e-ag",
  INVOICE_READER_SECRET: process.env.INVOICE_READER_SECRET ?? "e2e-reader-e2e-reader-e2e-reader-e2e",
});

await postgres.ensureDatabase("e2e");
await provisionRoles(adminUrl, { app_tenant: "tenant-e2e", app_system: "system-e2e" });
await migrate(adminUrl);
const { resetDemo } = await import("../src/server/demo-seed");
const { closePools } = await import("../src/server/db/client");
await resetDemo(process.env.DEMO_PASSWORD!);
await closePools();

const next = spawn(process.execPath, [path.join(root, "node_modules/next/dist/bin/next"), "start", "-p", port], { cwd: root, stdio: "inherit" });
let stopping = false;
async function stop(code: number) {
  if (stopping) return;
  stopping = true;
  next.kill();
  await postgres.stop();
  await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  process.exit(code);
}
next.on("exit", (code) => stop(code ?? 0));
process.on("SIGINT", () => stop(0));
process.on("SIGTERM", () => stop(0));
