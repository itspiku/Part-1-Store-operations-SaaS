"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { SubmitButton } from "./form";
import { ButtonLink, inputClass, Notice } from "./ui";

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
      <SubmitButton pending={pending} pendingLabel="One moment…" className="w-full">{signUp ? "Create account" : "Sign in"}</SubmitButton>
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

export function ForgotPasswordForm() {
  const [state, setState] = useState<{ error?: string; sent?: boolean }>({});
  const [pending, setPending] = useState(false);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    const failure = await post("request-password-reset", Object.fromEntries(new FormData(event.currentTarget)));
    setState(failure ? { error: failure } : { sent: true });
    setPending(false);
  }

  // The same answer whether or not the account exists.
  if (state.sent) return <Notice tone="good" role="status">If that address has an account, a link is on its way. It works for 1 hour. Check your spam folder too.</Notice>;
  return (
    <form onSubmit={onSubmit} className="space-y-4">
      <label className="block text-sm font-medium">
        Email
        <input name="email" type="email" required autoComplete="email" className={`${inputClass} mt-1.5 text-[15px] font-normal`} />
      </label>
      {state.error && <Notice tone="bad" role="alert">{state.error}</Notice>}
      <SubmitButton pending={pending} pendingLabel="Sending…" className="w-full">Send link</SubmitButton>
    </form>
  );
}

export function ResetPasswordForm({ token }: { token: string }) {
  const [state, setState] = useState<{ error?: string; done?: boolean }>({});
  const [pending, setPending] = useState(false);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    const failure = await post("reset-password", { token, ...Object.fromEntries(new FormData(event.currentTarget)) });
    setState(failure === "Invalid token." ? { error: "This link has expired or was already used." } : failure ? { error: failure } : { done: true });
    setPending(false);
  }

  if (state.done) {
    return (
      <>
        <div className="mb-6"><Notice tone="good" role="status">Password changed. You&apos;ve been signed out on every device.</Notice></div>
        <ButtonLink href="/sign-in" className="w-full">Sign in</ButtonLink>
      </>
    );
  }
  return (
    <form onSubmit={onSubmit} className="space-y-4">
      <label className="block text-sm font-medium">
        New password
        <input name="newPassword" type="password" required minLength={10} maxLength={128} autoComplete="new-password" className={`${inputClass} mt-1.5 text-[15px] font-normal`} />
        <span className="mt-1.5 block font-normal text-muted">At least 10 characters.</span>
      </label>
      {state.error && (
        <Notice tone="bad" role="alert">{state.error} <Link className="underline underline-offset-4" href="/forgot-password">Get a new link</Link></Notice>
      )}
      <SubmitButton pending={pending} className="w-full">Save password</SubmitButton>
    </form>
  );
}
