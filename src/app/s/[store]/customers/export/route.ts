import { searchParam } from "@/lib/params";
import { csvResponse } from "@/server/export";
import { exportCustomers } from "@/server/services/exports";

export async function GET(request: Request, { params }: RouteContext<"/s/[store]/customers/export">) {
  const q = searchParam(new URL(request.url).searchParams.get("q") ?? undefined);
  return csvResponse((await params).store, "customers", (ctx) => exportCustomers(ctx, { q }));
}
