import { ButtonLink } from "@/components/ui";

export default function NotFound() {
  return (
    <main className="mx-auto max-w-md px-5 py-24 text-center">
      <h1 className="text-2xl font-semibold tracking-tight">Page not found</h1>
      <p className="mt-2 mb-6 text-muted">It may have moved, or your account may not have access to it.</p>
      <ButtonLink variant="secondary" href="/stores">Go to your stores</ButtonLink>
    </main>
  );
}
