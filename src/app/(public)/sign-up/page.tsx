import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { AuthForm } from "@/components/auth-form";
import { Panel } from "@/components/ui";
import { safePath } from "@/lib/form-state";
import { getUser } from "@/server/session";

export const metadata: Metadata = { title: "Create your account" };

export default async function SignUpPage({ searchParams }: PageProps<"/sign-up">) {
  const { next: requested, email } = await searchParams;
  const next = safePath(requested);
  if (await getUser()) redirect(next);
  return (
    <Panel className="mx-auto max-w-md p-6 sm:p-8">
      <h1 className="mb-6 text-2xl font-semibold tracking-tight">Create your account</h1>
      <AuthForm mode="sign-up" next={next} email={typeof email === "string" ? email : undefined} />
      <p className="mt-6 text-sm text-muted">
        Already have an account?{" "}
        <Link className="text-accent underline underline-offset-4" href={{ pathname: "/sign-in", query: { next } }}>Sign in</Link>
      </p>
    </Panel>
  );
}
