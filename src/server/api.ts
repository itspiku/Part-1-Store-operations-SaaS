import type { z } from "zod";
import { AppError, notFound, type AppErrorCode } from "./errors";
import { runAsInvoiceReader, runWithApiKey, type StoreContext } from "./store-context";

const statuses: Record<AppErrorCode, number> = {
  unauthorized: 401, forbidden: 403, demo: 403, not_found: 404, conflict: 409, limit: 409, invalid: 422,
};

const reply = (body: unknown, status = 200) =>
  Response.json(body, {
    status,
    headers: { "cache-control": "no-store", ...(status === 401 && { "www-authenticate": "Bearer" }) },
  });

/**
 * One API request: checks the key, checks that it belongs to the store in the
 * address, and runs `fn` inside that store. With `invoiceReader`, only the
 * invoice reader's signed token works, not a store's API key.
 */
export async function apiRoute<S extends z.ZodType = z.ZodUndefined>(
  request: Request,
  options: { storeId?: string; recordsRefunds?: boolean; invoiceReader?: boolean; body?: S },
  fn: (ctx: StoreContext, body: z.output<S>) => Promise<unknown>,
): Promise<Response> {
  try {
    const key = /^Bearer (\S{1,1000})$/i.exec(request.headers.get("authorization") ?? "")?.[1];
    if (!key) throw new AppError("unauthorized", "Send an API key as a bearer token.");
    const body = options.body?.safeParse(await request.json().catch(() => undefined));
    const work = (ctx: StoreContext) => {
      if (body?.success === false) {
        const [issue] = body.error.issues;
        throw new AppError("invalid", `${issue.path.join(".") || "body"}: ${issue.message}`);
      }
      return fn(ctx, body?.data as z.output<S>);
    };
    return reply(await (options.invoiceReader ? runAsInvoiceReader(key, pathId(options.storeId ?? "", "Store"), work) : runWithApiKey(key, options, work)));
  } catch (error) {
    if (error instanceof AppError) return reply({ error: { code: error.code, message: error.message } }, statuses[error.code]);
    console.error("API request failed", error);
    return reply({ error: { code: "internal", message: "Something went wrong. Try again." } }, 500);
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** An id from the address. Anything malformed is "not found", not a database error. */
export function pathId(value: string, what: string): string {
  if (!UUID.test(value)) throw notFound(what);
  return value.toLowerCase();
}
