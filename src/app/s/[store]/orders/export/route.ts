import { choiceParam, searchParam } from "@/lib/params";
import { csvResponse } from "@/server/export";
import { exportOrders } from "@/server/services/exports";
import { orderStatuses } from "@/server/services/orders";

export async function GET(request: Request, { params }: RouteContext<"/s/[store]/orders/export">) {
  const query = new URL(request.url).searchParams;
  const filter = { q: searchParam(query.get("q") ?? undefined), status: choiceParam(query.get("status") ?? undefined, orderStatuses) };
  return csvResponse((await params).store, "orders", (ctx) => exportOrders(ctx, filter));
}
