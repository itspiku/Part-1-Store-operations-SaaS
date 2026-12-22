import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { nextCookies } from "better-auth/next-js";
import { systemDb } from "./db/client";
import * as schema from "./db/schema";
import { env } from "./env";

function createAuth() {
  const { BETTER_AUTH_SECRET, APP_URL } = env();
  return betterAuth({
    baseURL: APP_URL,
    secret: BETTER_AUTH_SECRET,
    database: drizzleAdapter(systemDb(), {
      provider: "pg",
      schema: {
        user: schema.user,
        session: schema.session,
        account: schema.account,
        verification: schema.verification,
        rateLimit: schema.rateLimit,
      },
    }),
    emailAndPassword: { enabled: true, minPasswordLength: 10, maxPasswordLength: 128 },
    session: { expiresIn: 60 * 60 * 24 * 7, updateAge: 60 * 60 * 24 },
    // In the database, because each serverless instance has its own memory.
    rateLimit: {
      enabled: process.env.NODE_ENV === "production",
      storage: "database",
      window: 60,
      max: 60,
      customRules: {
        "/sign-in/email": { window: 60, max: 10 },
        "/sign-up/email": { window: 3600, max: 10 },
      },
    },
    databaseHooks: {
      user: {
        create: {
          // The form limits this too, but the endpoint can be called directly.
          before: async (user) => ({ data: { ...user, name: user.name.trim().slice(0, 80) || "New user" } }),
        },
      },
    },
    telemetry: { enabled: false },
    // Must stay last: it copies cookies set by server-side calls to the response.
    plugins: [nextCookies()],
  });
}

let instance: ReturnType<typeof createAuth> | undefined;
export const auth = () => (instance ??= createAuth());

/**
 * The only login endpoints open to browsers. The library offers many more, such
 * as changing an email address, that this app does not use.
 */
export const publicAuthPaths = new Set(["/api/auth/sign-in/email", "/api/auth/sign-up/email", "/api/auth/sign-out"]);
