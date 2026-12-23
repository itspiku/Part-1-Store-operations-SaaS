import { z } from "zod";

const optional = z
  .string()
  .optional()
  .transform((value) => value || undefined);

const schema = z.object({
  DATABASE_URL_TENANT: z.string().min(1),
  DATABASE_URL_SYSTEM: z.string().min(1),
  DATABASE_POOL_SIZE: z.coerce.number().int().positive().default(5),
  BETTER_AUTH_SECRET: z.string().min(32),
  APP_URL: z.url(),
  // The header holding the visitor's address, for login limits. The proxy in front must overwrite it.
  CLIENT_IP_HEADER: z.string().optional().transform((value) => value || "x-forwarded-for"),
  // Without these three, the billing page explains that billing is off.
  STRIPE_SECRET_KEY: optional,
  STRIPE_WEBHOOK_SECRET: optional,
  STRIPE_PRO_PRICE_ID: optional,
  // Without this, the app sends no email: invitation links are copied by hand and passwords can't be reset.
  SMTP_URL: optional,
  MAIL_FROM: optional,
  // Without this, the demo buttons are hidden.
  DEMO_PASSWORD: optional,
  // The invoice reader (Part 4) and the secret shared with it. Without them, its button is hidden.
  INVOICE_READER_URL: optional.pipe(z.url().optional()),
  INVOICE_READER_SECRET: optional.pipe(z.string().min(32).optional()),
  // The support agent (Part 2) and the secret shared with it. Without them, its button is hidden.
  SUPPORT_AGENT_URL: optional.pipe(z.url().optional()),
  SUPPORT_AGENT_SECRET: optional.pipe(z.string().min(32).optional()),
  // Protects the daily demo reset endpoint.
  CRON_SECRET: optional,
});

let cached: z.infer<typeof schema> | undefined;

export function env() {
  if (!cached) {
    const result = schema.safeParse(process.env);
    if (!result.success) {
      const names = result.error.issues.map((issue) => issue.path.join(".")).join(", ");
      throw new Error(`Missing or invalid environment variables: ${names}`);
    }
    if (result.data.STRIPE_SECRET_KEY && !/^(sk|rk)_test_/.test(result.data.STRIPE_SECRET_KEY)) {
      throw new Error("STRIPE_SECRET_KEY must be a test key. This app never takes real payments.");
    }
    if (result.data.SMTP_URL && !result.data.MAIL_FROM) throw new Error("Set MAIL_FROM as well as SMTP_URL.");
    for (const app of ["INVOICE_READER", "SUPPORT_AGENT"] as const) {
      if (Boolean(result.data[`${app}_URL`]) !== Boolean(result.data[`${app}_SECRET`])) {
        throw new Error(`Set ${app}_URL and ${app}_SECRET together.`);
      }
    }
    cached = result.data;
  }
  return cached;
}
