export type Plan = "free" | "pro";

export const plans = {
  free: { name: "Free", staff: 2, ordersPerMonth: 100, price: "$0" },
  pro: { name: "Pro", staff: 15, ordersPerMonth: Infinity, price: "$29" },
} as const;

/** past_due keeps Pro while Stripe retries the card; the billing page shows a warning. */
export function planForStatus(status: string | null | undefined): Plan {
  return status === "active" || status === "trialing" || status === "past_due" ? "pro" : "free";
}
