import type { Metadata } from "next";
import Link from "next/link";
import { changePasswordAction } from "@/app/actions";
import { ActionForm, Field, SubmitButton } from "@/components/form";
import { Notice, Panel } from "@/components/ui";
import { isDemoEmail } from "@/lib/demo";
import { requireUser } from "@/server/session";

export const metadata: Metadata = { title: "Account" };

export default async function AccountPage() {
  const user = await requireUser();
  return (
    <main className="mx-auto max-w-xl px-5 py-10">
      <Link href="/stores" className="text-sm text-accent underline underline-offset-4">Your stores</Link>
      <h1 className="mt-4 text-2xl font-semibold tracking-tight">{user.name}</h1>
      <p className="mt-1 mb-6 text-muted">{user.email}</p>
      <Panel title="Change password">
        <div className="p-5">
          {isDemoEmail(user.email) ? (
            <Notice>Demo accounts are shared, so their password can&apos;t be changed.</Notice>
          ) : (
            <ActionForm action={changePasswordAction} className="space-y-4">
              <Field name="currentPassword" label="Current password" type="password" autoComplete="current-password" />
              <Field name="newPassword" label="New password" type="password" autoComplete="new-password" hint="At least 10 characters." />
              <SubmitButton>Change password</SubmitButton>
            </ActionForm>
          )}
        </div>
      </Panel>
    </main>
  );
}
