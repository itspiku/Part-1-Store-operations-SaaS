"use client";

import { useState, type FormEvent } from "react";
import { buttonClass, inputClass, Notice } from "./ui";

/** Posts to the login endpoint directly, so its rate limiting applies. */
async function post(path: string, body: object): Promise<string | null> {
  try {
    const response = await fetch(`/api/auth/${path}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    if (response.ok) return null;
    if (response.status === 429) return "Too many attempts. Wait a minute, then try again.";
    const { message } = (await response.json().catch(() => ({}))) as { message?: string };
    return message ? `${message.replace(/\.$/, "")}.` : "Something went wrong. Try again.";
  } catch {
    return "Can't reach the server. Check your connection and try again.";
  }
}

export function AuthForm({ mode, next, email }: { mode: "sign-in" | "sign-up"; next: string; email?: string }) {
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const signUp = mode === "sign-up";

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setError(null);
    const failure = await post(`${mode}/email`, Object.fromEntries(new FormData(event.currentTarget)));
    if (failure) {
      setError(failure);
      setPending(false);
    } else {
      // A full page load, so nothing from before signing in is reused.
      window.location.assign(next);
    }
  }

  return (
    <form onSubmit={onSubmit} className="space-y-4">
      {signUp && (
        <label className="block text-sm font-medium">
          Your name
          <input name="name" required maxLength={80} autoComplete="name" className={`${inputClass} mt-1.5 text-[15px] font-normal`} />
        </label>
      )}
      <label className="block text-sm font-medium">
        Email
        <input name="email" type="email" required defaultValue={email} autoComplete="email" className={`${inputClass} mt-1.5 text-[15px] font-normal`} />
      </label>
      <label className="block text-sm font-medium">
        Password
        <input
          name="password" type="password" required minLength={signUp ? 10 : undefined} maxLength={128}
          autoComplete={signUp ? "new-password" : "current-password"} className={`${inputClass} mt-1.5 text-[15px] font-normal`}
        />
        {signUp && <span className="mt-1.5 block font-normal text-muted">At least 10 characters.</span>}
      </label>
      {error && <Notice tone="bad" role="alert">{error}</Notice>}
      <button type="submit" disabled={pending} className={buttonClass("primary", "w-full")}>
        {pending ? "One moment…" : signUp ? "Create account" : "Sign in"}
      </button>
    </form>
  );
}

export function SignOutButton({ className }: { className?: string }) {
  return (
    <button
      type="button"
      className={className}
      onClick={async () => {
        await post("sign-out", {});
        window.location.assign("/");
      }}
    >
      Sign out
    </button>
  );
}
