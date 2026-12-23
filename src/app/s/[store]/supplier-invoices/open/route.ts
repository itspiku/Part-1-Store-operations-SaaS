import { z } from "zod";
import { readerAddress } from "@/server/services/supplier-invoices";
import { loadInStore } from "@/server/session";

/** Signs the person in to the invoice reader and sends them there. */
export async function GET(request: Request, { params }: RouteContext<"/s/[store]/supplier-invoices/open">) {
  const invoice = z.uuid().safeParse(new URL(request.url).searchParams.get("invoice")).data;
  const location = await loadInStore((await params).store, "invoice:read", async (ctx) => readerAddress(ctx, invoice));
  return new Response(null, { status: 303, headers: { location, "cache-control": "no-store", "referrer-policy": "no-referrer" } });
}
