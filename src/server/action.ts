import "server-only";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { FormState } from "@/lib/form-state";
import { parseMoney } from "@/lib/money";
import { AppError } from "./errors";

/**
 * Checks a form against a schema, runs the work, and turns expected failures
 * into messages for the form. Unexpected errors, and Next.js redirects, pass
 * through untouched.
 */
export async function runAction<S extends z.ZodType>(
  formData: FormData,
  schema: S,
  fn: (input: z.output<S>) => Promise<FormState | void>,
): Promise<FormState> {
  const parsed = schema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) {
    const fields: Record<string, string> = {};
    for (const issue of parsed.error.issues) fields[String(issue.path[0] ?? "")] ??= issue.message;
    return { error: fields[""] ?? "Check the highlighted fields.", fields };
  }
  try {
    return (await fn(parsed.data)) ?? {};
  } catch (error) {
    if (error instanceof AppError) return { error: error.message };
    throw error;
  }
}

export const refreshStore = (slug: string) => revalidatePath(`/s/${slug}`, "layout");

// ---- shared field rules ----

export const text = (label: string, max: number) =>
  z.string().trim().min(1, `${label} is required.`).max(max, `Keep this under ${max} characters.`);
export const optionalText = (max: number) =>
  z.string().trim().max(max, `Keep this under ${max} characters.`).transform((value) => value || null);
export const email = z.string().trim().toLowerCase().max(254).pipe(z.email("Enter a valid email address."));
export const money = z.string().transform((value, ctx) => {
  const cents = parseMoney(value || "0");
  if (cents === null) {
    ctx.addIssue({ code: "custom", message: "Enter an amount like 12.50." });
    return z.NEVER;
  }
  return cents;
});
export const nothing = z.object({});

/** A JSON value sent in a hidden field, such as a list of order lines. */
export const json = <S extends z.ZodType>(schema: S) =>
  z.string().transform((value, ctx): unknown => {
    try {
      return JSON.parse(value);
    } catch {
      ctx.addIssue({ code: "custom", message: "This form is out of date. Reload and try again." });
      return z.NEVER;
    }
  }).pipe(schema);
