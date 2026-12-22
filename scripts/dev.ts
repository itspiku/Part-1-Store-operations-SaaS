// Starts everything for local development: PostgreSQL, migrations, demo data
// and Next.js. Data is kept in .local/ between runs.
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { loadEnvFile } from "node:process";
import { migrate, provisionRoles, urlFor } from "./lib/database";
import { startPostgres } from "./lib/local-postgres";

const root = path.join(import.meta.dirname, "..");
const envFile = path.join(root, ".env.local");
const port = Number(process.env.DEV_DB_PORT ?? 54329);
const secret = () => randomBytes(24).toString("base64url");

const postgres = await startPostgres({ dir: path.join(root, ".local/postgres"), port, persistent: true });
const adminUrl = postgres.adminUrl("storeops");

if (!existsSync(envFile)) {
  await mkdir(path.dirname(envFile), { recursive: true });
  await writeFile(
    envFile,
    [
      "# Made by `npm run dev`. For this computer only; never commit it.",
      `DATABASE_URL_TENANT=${urlFor(adminUrl, "app_tenant", secret())}`,
      `DATABASE_URL_SYSTEM=${urlFor(adminUrl, "app_system", secret())}`,
      `BETTER_AUTH_SECRET=${secret()}${secret()}`,
      "APP_URL=http://localhost:3000",
      `DEMO_PASSWORD=${secret()}`,
      `CRON_SECRET=${secret()}`,
      "# Stripe test mode. See docs/BILLING.md.",
      "STRIPE_SECRET_KEY=",
      "STRIPE_WEBHOOK_SECRET=",
      "STRIPE_PRO_PRICE_ID=",
      "",
    ].join("\n"),
  );
  console.log("Created .env.local");
}
loadEnvFile(envFile);

const passwordIn = (name: string) => decodeURIComponent(new URL(process.env[name]!).password);
await postgres.ensureDatabase("storeops");
await provisionRoles(adminUrl, { app_tenant: passwordIn("DATABASE_URL_TENANT"), app_system: passwordIn("DATABASE_URL_SYSTEM") });
for (const name of await migrate(adminUrl)) console.log(`Applied ${name}`);

const { resetDemo } = await import("../src/server/demo-seed");
const { closePools } = await import("../src/server/db/client");
await resetDemo(process.env.DEMO_PASSWORD!);
await closePools();
console.log("Demo stores are ready");

const next = spawn(process.execPath, [path.join(root, "node_modules/next/dist/bin/next"), "dev", "-H", "localhost"], { cwd: root, stdio: "inherit" });
let stopping = false;
async function stop(code: number) {
  if (stopping) return;
  stopping = true;
  next.kill();
  await postgres.stop();
  process.exit(code);
}
next.on("exit", (code) => stop(code ?? 0));
process.on("SIGINT", () => stop(0));
process.on("SIGTERM", () => stop(0));
