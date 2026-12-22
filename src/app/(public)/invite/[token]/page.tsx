import type { Metadata } from "next";
import { acceptInvitationAction } from "@/app/actions";
import { SignOutButton } from "@/components/auth-form";
import { ActionForm, SubmitButton } from "@/components/form";
import { ButtonLink, Notice, Panel } from "@/components/ui";
import { AppError } from "@/server/errors";
import { peekInvitation } from "@/server/services/staff";
import { getUser } from "@/server/session";

// The address is the secret, so keep it out of search engines and referrers.
export const metadata: Metadata = { title: "Invitation", robots: "noindex", referrer: "no-referrer" };

export default async function InvitePage({ params }: PageProps<"/invite/[token]">) {
  const { token } = await params;
  const invitation = await peekInvitation(token).catch((error) => {
    if (error instanceof AppError) return error;
    throw error;
  });
  if (invitation instanceof AppError) {
    return (
      <Panel className="mx-auto max-w-md p-6 sm:p-8">
        <h1 className="mb-3 text-2xl font-semibold tracking-tight">This link doesn&apos;t work</h1>
        <p className="text-muted">{invitation.message}</p>
      </Panel>
    );
  }

  const user = await getUser();
  const query = { next: `/invite/${token}`, email: invitation.email };
  return (
    <Panel className="mx-auto max-w-md p-6 sm:p-8">
      <h1 className="text-2xl font-semibold tracking-tight text-balance">Join {invitation.storeName}</h1>
      <p className="mt-3 mb-6 text-muted">
        {invitation.invitedByName} invited {invitation.email} to work here as {invitation.role}.
      </p>
      {!user ? (
        <div className="flex flex-wrap gap-2">
          <ButtonLink href={{ pathname: "/sign-up", query }}>Create account</ButtonLink>
          <ButtonLink variant="secondary" href={{ pathname: "/sign-in", query }}>I have an account</ButtonLink>
        </div>
      ) : user.email.toLowerCase() === invitation.email ? (
        <ActionForm action={acceptInvitationAction.bind(null, token)}>
          <SubmitButton pendingLabel="Joining…">Join store</SubmitButton>
        </ActionForm>
      ) : (
        <Notice tone="warn">
          You&apos;re signed in as {user.email}. <SignOutButton className="underline underline-offset-4" />, then open this link again.
        </Notice>
      )}
    </Panel>
  );
}
