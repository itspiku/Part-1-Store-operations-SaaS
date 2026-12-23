"use client";

import { useState, type KeyboardEvent } from "react";
import { cn } from "@/lib/cn";
import { formatMoney } from "@/lib/money";

export type SalesDay = { day: string; orders: number; netCents: number };

const dayLabel = (day: string) =>
  new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC" }).format(new Date(`${day}T00:00:00Z`));

/** The smallest of 1, 2 or 5 times a power of ten that puts the tallest bar within four steps. */
export function axisStep(maxCents: number): number {
  const rough = Math.max(maxCents, 400) / 4;
  const power = 10 ** Math.floor(Math.log10(rough));
  return ([1, 2, 5].find((n) => n * power >= rough) ?? 10) * power;
}

export function SalesChart({ days, currency }: { days: SalesDay[]; currency: string }) {
  const [active, setActive] = useState<number | null>(null);
  const max = Math.max(...days.map((day) => day.netCents));
  const step = axisStep(max);
  const top = step * Math.max(1, Math.ceil(max / step));
  const ticks = Array.from({ length: top / step + 1 }, (_, i) => top - i * step);
  const tick = (cents: number) =>
    new Intl.NumberFormat("en-US", {
      style: "currency", currency, maximumFractionDigits: 0,
      ...(top >= 1_000_000 && { notation: "compact" as const, maximumFractionDigits: 1 }),
    }).format(cents / 100);

  function onKeyDown(event: KeyboardEvent) {
    const last = days.length - 1;
    const next = { ArrowLeft: (active ?? last + 1) - 1, ArrowRight: (active ?? -1) + 1, Home: 0, End: last }[event.key];
    if (event.key === "Escape") setActive(null);
    if (next === undefined) return;
    event.preventDefault();
    setActive(Math.min(last, Math.max(0, next)));
  }
  const shown = active === null ? null : days[active];

  return (
    <div className="px-5 pt-5 pb-4">
      <div className="flex gap-3">
        <div aria-hidden="true" className="flex h-44 flex-col justify-between text-right text-xs text-muted tabular-nums">
          {ticks.map((value) => <span key={value} className="flex h-0 items-center justify-end">{tick(value)}</span>)}
        </div>
        <div className="min-w-0 flex-1">
          <div role="group" tabIndex={0} aria-label="Sales by day. Use the left and right arrow keys to read each day."
            onKeyDown={onKeyDown} onBlur={() => setActive(null)} onPointerLeave={() => setActive(null)} className="relative h-44">
            <div aria-hidden="true" className="absolute inset-0 flex flex-col justify-between">
              {ticks.map((value) => <div key={value} className="h-px bg-line" />)}
            </div>
            <div aria-hidden="true" className="absolute inset-0 flex">
              {days.map((day, i) => (
                <div key={day.day} onPointerEnter={() => setActive(i)} onPointerDown={() => setActive(i)} className="flex h-full flex-1 items-end justify-center px-px">
                  <div className={cn("w-full max-w-6 rounded-t bg-chart transition-opacity", active !== null && active !== i && "opacity-45")}
                    style={{ height: day.netCents ? `max(2px, ${(day.netCents / top) * 100}%)` : 0 }} />
                </div>
              ))}
            </div>
            <div role="status" className={cn("pointer-events-none absolute -top-2 z-10 rounded-md border border-line bg-surface px-3 py-2 text-sm whitespace-nowrap shadow-md", !shown && "sr-only")}
              style={active === null ? undefined : active < days.length / 2 ? { left: `${((active + 1) / days.length) * 100}%` } : { right: `${(1 - active / days.length) * 100}%` }}>
              {shown && (
                <>
                  <span className="block font-semibold tabular-nums">{formatMoney(shown.netCents, currency)}</span>
                  <span className="block text-muted">{dayLabel(shown.day)}, {shown.orders} {shown.orders === 1 ? "order" : "orders"}</span>
                </>
              )}
            </div>
          </div>
          <div aria-hidden="true" className="mt-2 flex justify-between text-xs text-muted">
            <span>{dayLabel(days[0].day)}</span>
            <span>{dayLabel(days[Math.floor(days.length / 2)].day)}</span>
            <span>{dayLabel(days[days.length - 1].day)}</span>
          </div>
        </div>
      </div>
      <details className="mt-3 text-sm">
        <summary className="w-fit cursor-pointer text-accent underline underline-offset-4">Show as a table</summary>
        <div className="mt-3 max-h-72 overflow-y-auto rounded-md border border-line" role="region" aria-label="Sales by day" tabIndex={0}>
          <table className="w-full">
            <thead className="sticky top-0 bg-surface text-left text-muted">
              <tr><th scope="col" className="px-3 py-2 font-medium">Day (UTC)</th><th scope="col" className="px-3 py-2 text-right font-medium">Orders</th><th scope="col" className="px-3 py-2 text-right font-medium">Sales</th></tr>
            </thead>
            <tbody className="divide-y divide-line tabular-nums">
              {days.toReversed().map((day) => (
                <tr key={day.day}><td className="px-3 py-1.5">{dayLabel(day.day)}</td><td className="px-3 py-1.5 text-right">{day.orders}</td><td className="px-3 py-1.5 text-right">{formatMoney(day.netCents, currency)}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </div>
  );
}
