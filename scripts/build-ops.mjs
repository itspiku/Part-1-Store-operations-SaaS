// Bundles the database scripts into plain JavaScript, so the production image needs neither
// TypeScript nor the full node_modules. They land in ops/bin because the migration code looks for
// db/migrations two folders up.
import { build } from "esbuild";

await build({
  entryPoints: ["scripts/deploy-database.ts", "scripts/reset-demo.ts"],
  outdir: "ops/bin",
  outExtension: { ".js": ".mjs" },
  bundle: true,
  splitting: false,
  platform: "node",
  target: "node22",
  format: "esm",
  external: ["pg-native"],
  // Some packages still call require(), which ES modules don't have.
  banner: { js: 'import { createRequire } from "node:module"; const require = createRequire(import.meta.url);' },
});
