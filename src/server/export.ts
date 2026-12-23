import "server-only";
import { toCsv, type Cell } from "@/lib/csv";
import { AppError } from "./errors";
import { loadInStore } from "./session";
import type { StoreContext } from "./store-context";

/** A file download of store data. */
export async function csvResponse(
  slug: string,
  name: string,
  load: (ctx: StoreContext) => Promise<{ header: string[]; rows: Cell[][] }>,
): Promise<Response> {
  try {
    const { header, rows } = await loadInStore(slug, "data:export", load);
    return new Response(toCsv(header, rows), {
      headers: {
        "content-type": "text/csv; charset=utf-8",
        "content-disposition": `attachment; filename="${slug}-${name}-${new Date().toISOString().slice(0, 10)}.csv"`,
        "cache-control": "no-store",
      },
    });
  } catch (error) {
    if (error instanceof AppError) return new Response(error.message, { status: 422 });
    throw error;
  }
}
