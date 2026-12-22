"use client";

import { useSyncExternalStore } from "react";

const never = () => () => {};

/** Shows a time in the reader's own time zone. Until the page is interactive it shows UTC. */
export function LocalTime({ value, dateOnly = false }: { value: Date | string; dateOnly?: boolean }) {
  const inBrowser = useSyncExternalStore(never, () => true, () => false);
  const date = new Date(value);
  const text = new Intl.DateTimeFormat("en-US", {
    dateStyle: "medium",
    ...(!dateOnly && { timeStyle: "short" }),
    ...(!inBrowser && { timeZone: "UTC" }),
  }).format(date);
  return <time dateTime={date.toISOString()} className="whitespace-nowrap">{text}</time>;
}
