// Orders in the shape other services receive. docs/API.md describes it; changing
// a field here breaks them.
import { and, asc, desc, eq, inArray } from "drizzle-orm";
import { orderItems, orders } from "../db/schema";
import { notFound } from "../errors";
import type { StoreContext } from "../store-context";
import { quantitiesInRefunds, shippingInRefunds } from "./orders";

type Order = typeof orders.$inferSelect;

/** What the customer paid for each line, with its share of the tax. The shares add up exactly. */
export function paidPerLine(
  order: { subtotalCents: number; taxCents: number; paidCents: number },
  lines: { quantity: number; unitCents: number }[],
): number[] {
  if (order.paidCents === 0) return lines.map(() => 0);
  let priced = 0;
  let taxed = 0;
  return lines.map((line) => {
    const price = line.quantity * line.unitCents;
    priced += price;
    const taxSoFar = order.subtotalCents ? Math.floor((order.taxCents * priced) / order.subtotalCents) : 0;
    const paid = price + taxSoFar - taxed;
    taxed = taxSoFar;
    return paid;
  });
}

export async function customerOrders(ctx: StoreContext, customerId: string) {
  const found = await ctx.tx
    .select()
    .from(orders)
    .where(and(eq(orders.storeId, ctx.store.id), eq(orders.customerId, customerId)))
    .orderBy(desc(orders.placedAt), desc(orders.number))
    .limit(100);
  return present(ctx, found);
}

export async function customerOrder(ctx: StoreContext, customerId: string, number: number) {
  const found = await ctx.tx
    .select()
    .from(orders)
    .where(and(eq(orders.storeId, ctx.store.id), eq(orders.customerId, customerId), eq(orders.number, number)));
  if (found.length === 0) throw notFound("Order");
  return (await present(ctx, found))[0];
}

async function present(ctx: StoreContext, found: Order[]) {
  if (found.length === 0) return [];
  const ids = found.map((order) => order.id);
  const items = await ctx.tx
    .select()
    .from(orderItems)
    .where(and(eq(orderItems.storeId, ctx.store.id), inArray(orderItems.orderId, ids)))
    .orderBy(asc(orderItems.position));
  const refunded = await quantitiesInRefunds(ctx, ids);
  const refundedShipping = await shippingInRefunds(ctx, ids);
  return found.map((order) => {
    const lines = items.filter((item) => item.orderId === order.id);
    const paid = paidPerLine(order, lines);
    return {
      id: order.id,
      number: String(order.number),
      customer_id: order.customerId,
      status: order.status === "pending" || order.status === "paid" ? ("placed" as const) : order.status,
      currency: order.currency,
      placed_at: order.placedAt,
      shipped_at: order.shippedAt,
      delivered_at: order.deliveredAt,
      shipping_cents: order.paidCents ? order.shippingCents : 0,
      refunded_shipping_cents: refundedShipping.get(order.id) ?? 0,
      payment_ref: `order_${order.id}`,
      // Orders here have no delivery notes, categories or final-sale items.
      delivery_note: "",
      lines: lines.map((item, i) => ({
        id: item.id,
        name: item.name,
        category: "",
        quantity: item.quantity,
        paid_cents: paid[i],
        refunded_quantity: refunded.get(item.id) ?? 0,
        final_sale: false,
      })),
    };
  });
}
