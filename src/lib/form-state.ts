/** What a server action sends back to its form. */
export type FormState = {
  ok?: string;
  error?: string;
  /** Messages by field name. */
  fields?: Record<string, string>;
};

export type FormAction = (state: FormState, formData: FormData) => Promise<FormState>;

/** Accepts only paths on this site, so a link can't send someone elsewhere after signing in. */
export function safePath(path: unknown, fallback = "/stores"): string {
  return typeof path === "string" && /^\/(?![/\\])[\w\-./?=&%]*$/.test(path) ? path : fallback;
}
