import { apiRoute, pathId } from "@/server/api";
import { reverseRecordedRefund } from "@/server/services/refunds";

export async function DELETE(request: Request, { params }: RouteContext<"/api/v1/stores/[store]/orders/[order]/refunds/[refund]">) {
  const { store, order, refund } = await params;
  return apiRoute(request, { storeId: store, recordsRefunds: true }, (ctx) =>
    reverseRecordedRefund(ctx, pathId(order, "Order"), refund));
}
