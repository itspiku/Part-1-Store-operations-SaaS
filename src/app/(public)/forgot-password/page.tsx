import type { Metadata } from "next";
import Link from "next/link";
import { ForgotPasswordForm } from "@/components/auth-form";
import { Notice, Panel } from "@/components/ui";
import { canSendMail } from "@/server/mail";

export const metadata: Metadata = { title: "Forgot password" };

export default function ForgotPasswordPage() {
  return (
    <Panel className="mx-auto max-w-md p-6 sm:p-8">
      <h1 className="mb-2 text-2xl font-semibold tracking-tight">Forgot your password?</h1>
      {canSendMail() ? (
        <>
          <p className="mb-6 text-muted">Enter your email and we&apos;ll send you a link to choose a new one.</p>
          <ForgotPasswordForm />
        </>
      ) : (
        <Notice tone="warn">This site can&apos;t send email yet, so passwords can&apos;t be reset here.</Notice>
      )}
      <p className="mt-6 text-sm"><Link className="text-accent underline underline-offset-4" href="/sign-in">Back to sign in</Link></p>
    </Panel>
  );
}
