import Link from "next/link";
import { SignOutButton } from "@/components/auth-form";
import { ButtonLink, Logo } from "@/components/ui";
import { getUser } from "@/server/session";

export default async function PublicLayout({ children }: { children: React.ReactNode }) {
  const user = await getUser();
  return (
    <div className="flex min-h-dvh flex-col">
      <header className="border-b border-line bg-surface">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-4 px-5 py-3">
          <Link href="/"><Logo /></Link>
          <nav className="flex items-center gap-2">
            {user ? (
              <>
                <SignOutButton className="px-3 text-sm underline-offset-4 hover:underline" />
                <ButtonLink href="/stores">Your stores</ButtonLink>
              </>
            ) : (
              <>
                <ButtonLink variant="quiet" href="/sign-in">Sign in</ButtonLink>
                <ButtonLink variant="secondary" href="/sign-up">Create account</ButtonLink>
              </>
            )}
          </nav>
        </div>
      </header>
      <main className="mx-auto w-full max-w-5xl flex-1 px-5 py-10 sm:py-16">{children}</main>
    </div>
  );
}
