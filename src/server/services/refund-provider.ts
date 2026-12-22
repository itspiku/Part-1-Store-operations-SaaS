export type RefundResult = { ok: true; reference: string } | { ok: false; reason: string };

/**
 * Sends money back to a customer. Must be safe to call twice with the same
 * refundId, because a refund is retried if the app stops part-way.
 */
export interface RefundProvider {
  refund(input: { refundId: string; amountCents: number; currency: string }): Promise<RefundResult>;
}

/** No real payments exist in this app, so no money moves. Always succeeds. */
export const simulatedProvider: RefundProvider = {
  async refund({ refundId }) {
    return { ok: true, reference: `sim_${refundId.replaceAll("-", "").slice(0, 16)}` };
  },
};
