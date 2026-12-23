import { apiRoute, pathId } from "@/server/api";
import { notFound } from "@/server/errors";
import { customerOrder } from "@/server/services/api-orders";

export async function GET(request: Request, { params }: RouteContext<"/api/v1/stores/[store]/customers/[customer]/orders/[number]">) {
  const { store, customer, number } = await params;
  return apiRoute(request, { storeId: store }, async (ctx) => {
    if (!/^\d{1,9}$/.test(number)) throw notFound("Order");
    return customerOrder(ctx, pathId(customer, "Customer"), Number(number));
  });
}
