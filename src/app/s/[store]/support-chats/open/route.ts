import { chatsAddress } from "@/server/services/support-chats";
import { loadInStore } from "@/server/session";

/** Signs the person in to the support agent and sends them there. */
export async function GET(_: Request, { params }: RouteContext<"/s/[store]/support-chats/open">) {
  const location = await loadInStore((await params).store, "refund:read", async (ctx) => chatsAddress(ctx));
  return new Response(null, { status: 303, headers: { location, "cache-control": "no-store", "referrer-policy": "no-referrer" } });
}
