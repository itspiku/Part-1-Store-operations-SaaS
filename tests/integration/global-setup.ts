import { mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import type { TestProject } from "vitest/node";
import { migrate, provisionRoles } from "../../scripts/lib/database";
import { startPostgres } from "../../scripts/lib/local-postgres";

declare module "vitest" {
  export interface ProvidedContext {
    adminUrl: string;
  }
}

const freePort = () =>
  new Promise<number>((resolve, reject) => {
    const server = createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address() as { port: number };
      server.close(() => resolve(port));
    });
  });

export const ROLE_PASSWORDS = { app_tenant: "tenant-test", app_system: "system-test" };

export default async function setup(project: TestProject) {
  const dir = await mkdtemp(path.join(tmpdir(), "store-ops-test-"));
  const postgres = await startPostgres({ dir: path.join(dir, "data"), port: await freePort(), persistent: true });
  await provisionRoles(postgres.adminUrl("postgres"), ROLE_PASSWORDS);
  // Migrated once here; test files copy this database, which is much faster.
  await postgres.ensureDatabase("template_app");
  await migrate(postgres.adminUrl("template_app"));
  project.provide("adminUrl", postgres.adminUrl("postgres"));
  return async () => {
    await postgres.stop();
    await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  };
}
