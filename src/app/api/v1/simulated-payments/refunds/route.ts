import { z } from "zod";
import { apiRoute } from "@/server/api";
import { hashToken } from "@/server/tokens";

const body = z.object({
  refund_id: z.string().min(1).max(100),
  payment_ref: z.string().min(1).max(200),
  amount_cents: z.number().int().positive(),
});

/** Stands in for a payment provider. Moves no money; the same refund always gets the same reference. */
export async function POST(request: Request) {
  return apiRoute(request, { recordsRefunds: true, body }, async (ctx, input) => ({
    id: `sim_${hashToken(`${ctx.store.id}:${input.refund_id}`).slice(0, 16)}`,
  }));
}
