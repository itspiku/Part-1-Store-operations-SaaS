import { spawnSync } from "node:child_process";
import path from "node:path";
import { expect, it } from "vitest";

// If this breaks, failing database tests are reported as passing, and CI lets them through.
it.each([0, 1])("using the test database keeps exit code %i", (code) => {
  const script = `import "./scripts/lib/local-postgres.ts"; process.exitCode = ${code};`;
  const { status } = spawnSync(process.execPath, ["--import", "tsx", "--input-type=module", "-e", script], {
    cwd: path.resolve(import.meta.dirname, "../.."),
  });
  expect(status).toBe(code);
}, 20_000);
