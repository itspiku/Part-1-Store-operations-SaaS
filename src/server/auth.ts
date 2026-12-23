import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { nextCookies } from "better-auth/next-js";
import { after } from "next/server";
import { isDemoEmail } from "@/lib/demo";
import { systemDb } from "./db/client";
import * as schema from "./db/schema";
import { env } from "./env";
import { canSendMail, sendPasswordReset } from "./mail";

function createAuth() {
  const { BETTER_AUTH_SECRET, APP_URL, CLIENT_IP_HEADER } = env();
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
    emailAndPassword: {
      enabled: true,
      minPasswordLength: 10,
      maxPasswordLength: 128,
      resetPasswordTokenExpiresIn: 60 * 60,
      // Whoever knew the old password is signed out everywhere.
      revokeSessionsOnPasswordReset: true,
      sendResetPassword: canSendMail()
        ? async ({ user, token }) => {
            // Demo accounts are shared, so their password can't be changed.
            if (!isDemoEmail(user.email)) await sendPasswordReset(user.email, token);
          }
        : undefined,
    },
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
        "/request-password-reset": { window: 3600, max: 5 },
        "/reset-password": { window: 60, max: 10 },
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
    advanced: {
      ipAddress: { ipAddressHeaders: [CLIENT_IP_HEADER] },
      // Email goes out after the reply. Waiting for it would make replies slower
      // for addresses that have an account, which reveals who does.
      backgroundTasks: { handler: runAfterReply },
    },
    telemetry: { enabled: false },
    // Must stay last: it copies cookies set by server-side calls to the response.
    plugins: [nextCookies()],
  });
}

function runAfterReply(task: Promise<unknown>) {
  try {
    after(() => task);
  } catch {
    // Outside a web request, as in tests, the task simply runs.
  }
}

let instance: ReturnType<typeof createAuth> | undefined;
export const auth = () => (instance ??= createAuth());

/**
 * The only login endpoints open to browsers. The library offers many more, such
 * as changing an email address, that this app does not use.
 */
export const publicAuthPaths = new Set([
  "/api/auth/sign-in/email",
  "/api/auth/sign-up/email",
  "/api/auth/sign-out",
  "/api/auth/request-password-reset",
  "/api/auth/reset-password",
]);
