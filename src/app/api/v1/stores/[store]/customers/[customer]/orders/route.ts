import { apiRoute, pathId } from "@/server/api";
import { customerOrders } from "@/server/services/api-orders";

export async function GET(request: Request, { params }: RouteContext<"/api/v1/stores/[store]/customers/[customer]/orders">) {
  const { store, customer } = await params;
  return apiRoute(request, { storeId: store }, (ctx) => customerOrders(ctx, pathId(customer, "Customer")));
}
