import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { AuthForm } from "@/components/auth-form";
import { Panel } from "@/components/ui";
import { safePath } from "@/lib/form-state";
import { canSendMail } from "@/server/mail";
import { getUser } from "@/server/session";

export const metadata: Metadata = { title: "Sign in" };

export default async function SignInPage({ searchParams }: PageProps<"/sign-in">) {
  const { next: requested, email } = await searchParams;
  const next = safePath(requested);
  if (await getUser()) redirect(next);
  return (
    <Panel className="mx-auto max-w-md p-6 sm:p-8">
      <h1 className="mb-6 text-2xl font-semibold tracking-tight">Sign in</h1>
      <AuthForm mode="sign-in" next={next} email={typeof email === "string" ? email : undefined} />
      {canSendMail() && <p className="mt-6 text-sm"><Link className="text-accent underline underline-offset-4" href="/forgot-password">Forgot your password?</Link></p>}
      <p className="mt-3 text-sm text-muted">
        New here?{" "}
        <Link className="text-accent underline underline-offset-4" href={{ pathname: "/sign-up", query: { next } }}>Create an account</Link>
      </p>
    </Panel>
  );
}
