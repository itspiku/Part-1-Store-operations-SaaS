import Link from "next/link";
import type { ComponentProps, ReactNode } from "react";
import { cn } from "@/lib/cn";

const buttonStyles = {
  primary: "bg-accent text-accent-ink hover:opacity-90",
  secondary: "border border-field bg-surface text-ink hover:bg-sunken",
  danger: "border border-bad bg-surface text-bad hover:bg-bad-soft",
  quiet: "text-ink underline-offset-4 hover:underline",
};
export type ButtonVariant = keyof typeof buttonStyles;

export const buttonClass = (variant: ButtonVariant = "primary", className?: string) =>
  cn(
    "inline-flex min-h-10 items-center justify-center gap-2 rounded-md px-4 text-sm font-medium whitespace-nowrap transition-colors disabled:cursor-not-allowed disabled:opacity-55",
    buttonStyles[variant],
    className,
  );

// Lives here, not in form.tsx: a server component can't read a plain value from a client file.
export const inputClass =
  "block w-full min-h-10 rounded-md border border-field bg-surface px-3 py-2 text-ink placeholder:text-muted aria-invalid:border-bad";

export function ButtonLink({ variant, className, ...props }: ComponentProps<typeof Link> & { variant?: ButtonVariant }) {
  return <Link className={buttonClass(variant, className)} {...props} />;
}

export function PageHeader({ title, description, children }: { title: ReactNode; description?: ReactNode; children?: ReactNode }) {
  return (
    <header className="mb-6 flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-balance">{title}</h1>
        {description && <p className="mt-1 max-w-prose text-muted">{description}</p>}
      </div>
      {children && <div className="flex flex-wrap items-center gap-2">{children}</div>}
    </header>
  );
}

export function Panel({ title, action, children, className }: { title?: ReactNode; action?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={cn("rounded-lg border border-line bg-surface", className)}>
      {title && (
        <div className="flex items-center justify-between gap-4 border-b border-line px-5 py-3">
          <h2 className="font-semibold">{title}</h2>
          {action}
        </div>
      )}
      {children}
    </section>
  );
}

const tones = {
  neutral: "bg-sunken text-ink",
  good: "bg-accent-soft text-accent",
  warn: "bg-warn-soft text-warn",
  bad: "bg-bad-soft text-bad",
  info: "bg-info-soft text-info",
};
export type Tone = keyof typeof tones;

export function Badge({ tone = "neutral", children }: { tone?: Tone; children: ReactNode }) {
  return <span className={cn("inline-block rounded px-2 py-0.5 text-xs font-medium whitespace-nowrap", tones[tone])}>{children}</span>;
}

export function Notice({ tone = "info", children, role }: { tone?: Tone; children: ReactNode; role?: "alert" | "status" }) {
  return (
    <div role={role} className={cn("rounded-md px-4 py-3 text-sm", tones[tone])}>
      {children}
    </div>
  );
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="px-5 py-12 text-center">
      <p className="font-medium">{title}</p>
      {children && <div className="mx-auto mt-1 max-w-sm text-sm text-muted">{children}</div>}
    </div>
  );
}

/** A table that scrolls inside its own box on narrow screens. */
export function Table({ head, children, label }: { head: ReactNode; children: ReactNode; label: string }) {
  return (
    <div className="overflow-x-auto" role="region" aria-label={label} tabIndex={0}>
      <table className="w-full text-sm">
        <thead className="border-b border-line text-left text-muted">
          <tr>{head}</tr>
        </thead>
        <tbody className="divide-y divide-line">{children}</tbody>
      </table>
    </div>
  );
}

export const Th = ({ className, ...props }: ComponentProps<"th">) => (
  <th scope="col" className={cn("px-5 py-2.5 font-medium whitespace-nowrap", className)} {...props} />
);
export const Td = ({ className, ...props }: ComponentProps<"td">) => (
  <td className={cn("px-5 py-3 align-middle", className)} {...props} />
);

/** Previous and next links that keep the current filters. */
export function Pagination({ page, pageCount, total, noun, params }: { page: number; pageCount: number; total: number; noun: string; params: Record<string, string | undefined> }) {
  const href = (target: number) => {
    const query = new URLSearchParams();
    for (const [key, value] of Object.entries(params)) if (value) query.set(key, value);
    query.set("page", String(target));
    return `?${query}`;
  };
  return (
    <nav aria-label="Pages" className="flex items-center justify-between gap-4 border-t border-line px-5 py-3 text-sm text-muted">
      <span className="tabular-nums">
        {total.toLocaleString("en-US")} {total === 1 ? noun : `${noun}s`}
        {pageCount > 1 && ` · page ${page} of ${pageCount}`}
      </span>
      <span className="flex gap-2">
        {page > 1 && <ButtonLink variant="secondary" href={href(page - 1)}>Previous</ButtonLink>}
        {page < pageCount && <ButtonLink variant="secondary" href={href(page + 1)}>Next</ButtonLink>}
      </span>
    </nav>
  );
}

export function Logo({ className }: { className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-2 font-semibold tracking-tight", className)}>
      <svg viewBox="0 0 20 20" className="size-5" aria-hidden="true">
        <path d="M2 7.5 3.5 2h13L18 7.5a2.7 2.7 0 0 1-5.3.6 2.7 2.7 0 0 1-5.4 0A2.7 2.7 0 0 1 2 7.5Z" fill="currentColor" />
        <path d="M3.5 12v6h13v-6" fill="none" stroke="currentColor" strokeWidth="2" />
      </svg>
      Storeops
    </span>
  );
}
