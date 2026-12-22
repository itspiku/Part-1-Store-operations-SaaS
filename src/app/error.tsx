"use client";

import { buttonClass } from "@/components/ui";

export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <main className="mx-auto max-w-md px-5 py-24 text-center">
      <h1 className="text-2xl font-semibold tracking-tight">Something went wrong</h1>
      <p className="mt-2 mb-6 text-muted">
        Your last change may not have been saved. Reload to check.
        {error.digest && <span className="mt-2 block font-mono text-xs">Reference {error.digest}</span>}
      </p>
      <button type="button" className={buttonClass("secondary")} onClick={reset}>Try again</button>
    </main>
  );
}
