import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

export default defineConfig([
  ...nextVitals,
  ...nextTs,
  globalIgnores([".next/**", "out/**", "build/**", "ops/**", "next-env.d.ts", "test-results/**", "playwright-report/**", ".local/**"]),
  {
    // Pages and components reach store data only through withStore and
    // loadInStore, which check membership and choose the store.
    files: ["src/app/**", "src/components/**", "src/lib/**"],
    ignores: ["src/app/api/health/route.ts"],
    rules: {
      "no-restricted-imports": ["error", {
        patterns: [
          { group: ["**/server/db/*", "pg", "drizzle-orm*"], message: "Use withStore or loadInStore from @/server/session." },
          { group: ["**/server/store-context"], message: "Use withStore or loadInStore from @/server/session." },
        ],
      }],
    },
  },
]);
