import type { Metadata } from "next";
import { ResetPasswordForm } from "@/components/auth-form";
import { ButtonLink, Panel } from "@/components/ui";

// The address holds a one-time token, so it must not be passed on to other sites.
export const metadata: Metadata = { title: "Choose a new password", referrer: "no-referrer" };

export default async function ResetPasswordPage({ searchParams }: PageProps<"/reset-password">) {
  const { token } = await searchParams;
  return (
    <Panel className="mx-auto max-w-md p-6 sm:p-8">
      {typeof token === "string" && token ? (
        <>
          <h1 className="mb-6 text-2xl font-semibold tracking-tight">Choose a new password</h1>
          <ResetPasswordForm token={token} />
        </>
      ) : (
        <>
          <h1 className="mb-2 text-2xl font-semibold tracking-tight">This link is incomplete</h1>
          <p className="mb-6 text-muted">Open the full link from the email, or ask for a new one.</p>
          <ButtonLink href="/forgot-password">Get a new link</ButtonLink>
        </>
      )}
    </Panel>
  );
}
