export type AppErrorCode = "unauthorized" | "not_found" | "forbidden" | "invalid" | "conflict" | "limit" | "demo";

/** An expected failure. The message is written for the person using the app. */
export class AppError extends Error {
  constructor(
    readonly code: AppErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "AppError";
  }
}

export const notFound = (what: string) => new AppError("not_found", `${what} not found.`);

/** PostgreSQL unique violation, whether raised directly or wrapped by Drizzle. */
export function isUniqueViolation(error: unknown): boolean {
  for (let e = error; e instanceof Error; e = e.cause) {
    if ((e as { code?: string }).code === "23505") return true;
  }
  return false;
}
