import { z } from "zod";
import { apiRoute, pathId } from "@/server/api";
import { recordRefund } from "@/server/services/refunds";

const body = z.object({
  refund_id: z.string().min(1).max(100),
  provider_refund_id: z.string().min(1).max(200),
  amount_cents: z.number().int().positive().max(100_000_000),
  shipping_cents: z.number().int().min(0).max(100_000_000).default(0),
  lines: z.array(z.object({ line_id: z.uuid(), quantity: z.number().int().min(1).max(10_000) })).min(1).max(50),
});

export async function POST(request: Request, { params }: RouteContext<"/api/v1/stores/[store]/orders/[order]/refunds">) {
  const { store, order } = await params;
  return apiRoute(request, { storeId: store, recordsRefunds: true, body }, (ctx, input) =>
    recordRefund(ctx, {
      orderId: pathId(order, "Order"),
      externalId: input.refund_id,
      providerRef: input.provider_refund_id,
      amountCents: input.amount_cents,
      shippingCents: input.shipping_cents,
      items: input.lines.map((line) => ({ orderItemId: line.line_id, quantity: line.quantity })),
    }));
}
