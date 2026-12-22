import { notFound } from "next/navigation";
import { z } from "zod";

type Raw = string | string[] | undefined;

/** A record id from the address bar. Anything malformed is a 404, not a database error. */
export function idParam(value: string): string {
  const parsed = z.uuid().safeParse(value);
  return parsed.success ? parsed.data : notFound();
}

export const pageParam = (value: Raw) => {
  const page = Number(value);
  return Number.isInteger(page) && page > 0 && page < 100_000 ? page : 1;
};

export const searchParam = (value: Raw) => (typeof value === "string" && value.trim() ? value.trim().slice(0, 100) : undefined);

export const choiceParam = <T extends string>(value: Raw, choices: readonly T[]): T | undefined => choices.find((choice) => choice === value);
