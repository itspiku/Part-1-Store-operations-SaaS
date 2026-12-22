"use server";

import { APIError } from "better-auth/api";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { demoAccounts, isDemoEmail } from "@/lib/demo";
import type { FormState } from "@/lib/form-state";
import { nothing, runAction, text } from "@/server/action";
import { auth } from "@/server/auth";
import { env } from "@/server/env";
import { AppError } from "@/server/errors";
import { acceptInvitation } from "@/server/services/staff";
import { createStore } from "@/server/services/stores";
import { requireUser } from "@/server/session";

export async function signInDemoAction(_: FormState, formData: FormData): Promise<FormState> {
  return runAction(formData, z.object({ role: z.enum(["owner", "manager", "support"]) }), async ({ role }) => {
    const password = env().DEMO_PASSWORD;
    if (!password) throw new AppError("demo", "The demo isn't set up on this server.");
    await auth().api.signInEmail({ body: { email: demoAccounts[role].email, password }, headers: await headers() });
    redirect("/s/northwind-coffee");
  });
}

const currencies = ["USD", "EUR", "GBP", "INR", "NPR", "AUD", "CAD"] as const;

export async function createStoreAction(_: FormState, formData: FormData): Promise<FormState> {
  return runAction(formData, z.object({ name: text("Store name", 80), currency: z.enum(currencies) }), async (input) => {
    const { slug } = await createStore(await requireUser(), input);
    redirect(`/s/${slug}`);
  });
}

export async function acceptInvitationAction(token: string, _: FormState, formData: FormData): Promise<FormState> {
  return runAction(formData, nothing, async () => {
    const { slug } = await acceptInvitation(await requireUser(), z.string().max(200).parse(token));
    redirect(`/s/${slug}`);
  });
}

export async function changePasswordAction(_: FormState, formData: FormData): Promise<FormState> {
  const schema = z.object({
    currentPassword: z.string().min(1, "Enter your current password."),
    newPassword: z.string().min(10, "Use at least 10 characters.").max(128, "Use 128 characters or fewer."),
  });
  return runAction(formData, schema, async (input) => {
    const user = await requireUser();
    if (isDemoEmail(user.email)) throw new AppError("demo", "Demo accounts are shared, so their password can't be changed.");
    try {
      await auth().api.changePassword({ body: { ...input, revokeOtherSessions: true }, headers: await headers() });
    } catch (error) {
      if (error instanceof APIError) throw new AppError("invalid", "Your current password is not correct.");
      throw error;
    }
    return { ok: "Password changed. Other devices have been signed out." };
  });
}
