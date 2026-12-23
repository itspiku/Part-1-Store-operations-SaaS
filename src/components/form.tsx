"use client";

import { createContext, startTransition, useActionState, useContext, useId, useSyncExternalStore, type ComponentProps, type FormEvent, type ReactNode } from "react";
import { useFormStatus } from "react-dom";
import { cn } from "@/lib/cn";
import type { FormAction, FormState } from "@/lib/form-state";
import { buttonClass, inputClass, Notice, type ButtonVariant } from "./ui";

const FormContext = createContext<FormState>({});

/** A form tied to a server action. Shows the result and keeps what was typed if it fails. */
export function ActionForm({ action, children, className, confirm }: { action: FormAction; children: ReactNode; className?: string; confirm?: string }) {
  const [state, dispatch, pending] = useActionState(action, {});

  // Submitting through onSubmit rather than `action` keeps React from clearing
  // the fields, which it would otherwise do even when the action fails.
  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending || (confirm && !window.confirm(confirm))) return;
    const data = new FormData(event.currentTarget, (event.nativeEvent as SubmitEvent).submitter);
    startTransition(() => dispatch(data));
  }

  return (
    <FormContext value={state}>
      <PendingContext value={pending}>
        <form onSubmit={onSubmit} className={className} noValidate>
          {children}
          {state.error && <div className="mt-4"><Notice tone="bad" role="alert">{state.error}</Notice></div>}
          {state.ok && !pending && <div className="mt-4"><Notice tone="good" role="status">{state.ok}</Notice></div>}
        </form>
      </PendingContext>
    </FormContext>
  );
}

const PendingContext = createContext(false);

const never = () => () => {};

/**
 * Off until the page has loaded. Before that, the browser would send the form
 * itself and put what was typed, even a password, in the address.
 */
export function SubmitButton({ children, variant, className, pendingLabel, pending: waiting, ...props }: ComponentProps<"button"> & { variant?: ButtonVariant; pendingLabel?: string; pending?: boolean }) {
  const ready = useSyncExternalStore(never, () => true, () => false);
  const status = useFormStatus();
  const pending = useContext(PendingContext) || status.pending || waiting;
  return (
    <button type="submit" disabled={pending || !ready} className={buttonClass(variant, cn(!ready && "disabled:opacity-100", className))} {...props}>
      {pending ? (pendingLabel ?? "Saving…") : children}
    </button>
  );
}

type FieldProps = {
  name: string;
  label: string;
  hint?: ReactNode;
  className?: string;
  /** Hides the label visually; screen readers still get it. */
  hideLabel?: boolean;
};

function useField(name: string) {
  const id = useId();
  const error = useContext(FormContext).fields?.[name];
  const describedBy = [error && `${id}-error`].filter(Boolean).join(" ") || undefined;
  return { id, error, props: { id, name, "aria-invalid": error ? true : undefined, "aria-describedby": describedBy } };
}

function FieldShell({ field, label, hint, className, hideLabel, children }: Omit<FieldProps, "name"> & { field: ReturnType<typeof useField>; children: ReactNode }) {
  return (
    <div className={className}>
      <label htmlFor={field.id} className={cn("mb-1.5 block text-sm font-medium", hideLabel && "sr-only")}>{label}</label>
      {children}
      {hint && <p className="mt-1.5 text-sm text-muted">{hint}</p>}
      {field.error && <p id={`${field.id}-error`} className="mt-1.5 text-sm text-bad">{field.error}</p>}
    </div>
  );
}

export function Field({ name, label, hint, className, hideLabel, ...input }: FieldProps & Omit<ComponentProps<"input">, "name">) {
  const field = useField(name);
  return (
    <FieldShell {...{ field, label, hint, className, hideLabel }}>
      <input className={inputClass} {...input} {...field.props} />
    </FieldShell>
  );
}

export function TextArea({ name, label, hint, className, hideLabel, ...input }: FieldProps & Omit<ComponentProps<"textarea">, "name">) {
  const field = useField(name);
  return (
    <FieldShell {...{ field, label, hint, className, hideLabel }}>
      <textarea rows={3} className={inputClass} {...input} {...field.props} />
    </FieldShell>
  );
}

export function Select({ name, label, hint, className, hideLabel, children, ...input }: FieldProps & Omit<ComponentProps<"select">, "name">) {
  const field = useField(name);
  return (
    <FieldShell {...{ field, label, hint, className, hideLabel }}>
      <select className={inputClass} {...input} {...field.props}>{children}</select>
    </FieldShell>
  );
}
