import { and, asc, count, desc, eq, gte, ilike, inArray, or, sql, type SQL } from "drizzle-orm";
import { plans, planForStatus } from "@/lib/plans";
import { customers, orderItems, orders, refundItems, refunds, stores } from "../db/schema";
import { AppError, notFound } from "../errors";
import type { StoreContext } from "../store-context";
import { audit } from "./audit";
import { contains, createCustomer, PAGE_SIZE } from "./customers";
import { getSubscription, lockStore } from "./stores";

export type OrderStatus = (typeof orders.$inferSelect)["status"];

export const orderStatuses = orders.status.enumValues;

/** Which status can follow which. */
export const nextStatuses: Record<OrderStatus, OrderStatus[]> = {
  pending: ["paid", "cancelled"],
  paid: ["shipped", "cancelled"],
  shipped: ["delivered"],
  delivered: [],
  cancelled: [],
};

const MAX_TOTAL_CENTS = 100_000_000;
const DAY = 24 * 60 * 60 * 1000;

/** Needs a join to customers, because it searches their names. */
export function orderFilter(ctx: StoreContext, filter: { q?: string; status?: OrderStatus }) {
  const where: (SQL | undefined)[] = [eq(orders.storeId, ctx.store.id)];
  if (filter.status) where.push(eq(orders.status, filter.status));
  if (filter.q) {
    const number = /^#?(\d{1,9})$/.exec(filter.q);
    where.push(
      or(
        ilike(customers.name, contains(filter.q)),
        ilike(customers.email, contains(filter.q)),
        number ? eq(orders.number, Number(number[1])) : undefined,
      ),
    );
  }
  return and(...where);
}

export async function listOrders(
  ctx: StoreContext,
  filter: { q?: string; status?: OrderStatus; page?: number },
) {
  const page = filter.page ?? 1;
  const where = orderFilter(ctx, filter);
  const join = and(eq(customers.storeId, orders.storeId), eq(customers.id, orders.customerId));
  const rows = await ctx.tx
    .select({ order: orders, customerName: customers.name })
    .from(orders)
    .innerJoin(customers, join)
    .where(where)
    .orderBy(desc(orders.placedAt), desc(orders.number))
    .limit(PAGE_SIZE)
    .offset((page - 1) * PAGE_SIZE);
  const [{ total }] = await ctx.tx
    .select({ total: count() })
    .from(orders)
    .innerJoin(customers, join)
    .where(where);
  return { rows, total, page, pageCount: Math.max(1, Math.ceil(total / PAGE_SIZE)) };
}

export async function getOrder(ctx: StoreContext, id: string) {
  const [found] = await ctx.tx
    .select({ order: orders, customer: customers })
    .from(orders)
    .innerJoin(customers, and(eq(customers.storeId, orders.storeId), eq(customers.id, orders.customerId)))
    .where(and(eq(orders.storeId, ctx.store.id), eq(orders.id, id)));
  if (!found) throw notFound("Order");
  const items = await ctx.tx
    .select()
    .from(orderItems)
    .where(and(eq(orderItems.storeId, ctx.store.id), eq(orderItems.orderId, id)))
    .orderBy(asc(orderItems.position));
  const orderRefunds = await ctx.tx
    .select()
    .from(refunds)
    .where(and(eq(refunds.storeId, ctx.store.id), eq(refunds.orderId, id)))
    .orderBy(desc(refunds.createdAt));
  const refundedQuantities = await quantitiesInRefunds(ctx, [id]);
  return {
    ...found,
    items: items.map((item) => ({ ...item, refundedQuantity: refundedQuantities.get(item.id) ?? 0 })),
    refunds: orderRefunds,
    refundableCents: found.order.paidCents - found.order.refundCommittedCents,
    refundWindow: refundWindow(ctx, found.order),
  };
}

/** After the window closes, only managers and owners can request a refund. Null until the order is paid. */
export function refundWindow(ctx: StoreContext, order: { paidAt: Date | null }) {
  if (!order.paidAt) return null;
  const endsAt = new Date(order.paidAt.getTime() + ctx.store.refundWindowDays * DAY);
  return { days: ctx.store.refundWindowDays, endsAt, closed: Date.now() > endsAt.getTime() };
}

const countedRefund = inArray(refunds.status, ["requested", "processing", "succeeded"]);

/** Shipping already covered by refunds that are open or done, by order. */
export async function shippingInRefunds(ctx: StoreContext, orderIds: string[]) {
  const rows = await ctx.tx
    .select({ orderId: refunds.orderId, cents: sql<number>`sum(${refunds.shippingCents})::int` })
    .from(refunds)
    .where(and(eq(refunds.storeId, ctx.store.id), inArray(refunds.orderId, orderIds), countedRefund))
    .groupBy(refunds.orderId);
  return new Map(rows.map((row) => [row.orderId, row.cents]));
}

/** Item quantities already covered by refunds that are open or done. */
export async function quantitiesInRefunds(ctx: StoreContext, orderIds: string[]) {
  const rows = await ctx.tx
    .select({ itemId: refundItems.orderItemId, quantity: sql<number>`sum(${refundItems.quantity})::int` })
    .from(refundItems)
    .innerJoin(refunds, and(eq(refunds.storeId, refundItems.storeId), eq(refunds.id, refundItems.refundId)))
    .where(
      and(
        eq(refundItems.storeId, ctx.store.id),
        inArray(refundItems.orderId, orderIds),
        countedRefund,
      ),
    )
    .groupBy(refundItems.orderItemId);
  return new Map(rows.map((row) => [row.itemId, row.quantity]));
}

export function startOfMonth(now = new Date()) {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
}

export async function ordersThisMonth(ctx: StoreContext) {
  const [{ total }] = await ctx.tx
    .select({ total: count() })
    .from(orders)
    .where(and(eq(orders.storeId, ctx.store.id), gte(orders.placedAt, startOfMonth())));
  return total;
}

export type NewOrder = {
  customer: { id: string } | { name: string; email: string; phone: string | null };
  items: { name: string; sku: string | null; quantity: number; unitCents: number }[];
  taxCents: number;
  shippingCents: number;
  markPaid: boolean;
};

export async function createOrder(ctx: StoreContext, input: NewOrder) {
  // Holding the store row makes the number sequence and the plan limit safe
  // when two people create orders at the same moment.
  const store = await lockStore(ctx);
  const plan = plans[planForStatus((await getSubscription(ctx))?.status)];
  if ((await ordersThisMonth(ctx)) >= plan.ordersPerMonth) {
    throw new AppError(
      "limit",
      `The ${plan.name} plan includes ${plan.ordersPerMonth} orders a month. Upgrade to add more.`,
    );
  }

  let customerId: string;
  if ("id" in input.customer) {
    const [customer] = await ctx.tx
      .select({ id: customers.id })
      .from(customers)
      .where(and(eq(customers.storeId, store.id), eq(customers.id, input.customer.id)));
    if (!customer) throw notFound("Customer");
    customerId = customer.id;
  } else {
    customerId = (await createCustomer(ctx, input.customer)).id;
  }

  const subtotalCents = input.items.reduce((sum, item) => sum + item.quantity * item.unitCents, 0);
  const totalCents = subtotalCents + input.taxCents + input.shippingCents;
  if (totalCents > MAX_TOTAL_CENTS) throw new AppError("invalid", "This order total is too large.");

  const [order] = await ctx.tx
    .insert(orders)
    .values({
      storeId: store.id,
      number: store.nextOrderNumber,
      customerId,
      currency: store.currency,
      subtotalCents,
      taxCents: input.taxCents,
      shippingCents: input.shippingCents,
      totalCents,
      status: input.markPaid ? "paid" : "pending",
      paidCents: input.markPaid ? totalCents : 0,
      paidAt: input.markPaid ? new Date() : null,
    })
    .returning({ id: orders.id, number: orders.number, status: orders.status });
  await ctx.tx
    .insert(orderItems)
    .values(input.items.map((item, position) => ({ storeId: store.id, orderId: order.id, position, ...item })));
  await ctx.tx
    .update(stores)
    .set({ nextOrderNumber: store.nextOrderNumber + 1 })
    .where(eq(stores.id, store.id));
  await audit(ctx, {
    action: "order.created",
    entity: { type: "order", id: order.id, label: `#${order.number}` },
    after: { totalCents, status: order.status, items: input.items.length },
  });
  return order;
}

export async function lockOrder(ctx: StoreContext, id: string) {
  const [order] = await ctx.tx
    .select()
    .from(orders)
    .where(and(eq(orders.storeId, ctx.store.id), eq(orders.id, id)))
    .for("update");
  if (!order) throw notFound("Order");
  return order;
}

export async function changeOrderStatus(ctx: StoreContext, id: string, to: OrderStatus) {
  const order = await lockOrder(ctx, id);
  if (!nextStatuses[order.status].includes(to)) {
    throw new AppError("conflict", `This order is ${order.status}, so it can't be marked ${to}.`);
  }
  const now = new Date();
  await ctx.tx
    .update(orders)
    .set({
      status: to,
      ...(to === "paid" && { paidAt: now, paidCents: order.totalCents }),
      ...(to === "shipped" && { shippedAt: now }),
      ...(to === "delivered" && { deliveredAt: now }),
      ...(to === "cancelled" && { cancelledAt: now }),
    })
    .where(and(eq(orders.storeId, ctx.store.id), eq(orders.id, id)));
  await audit(ctx, {
    action: `order.${to}`,
    entity: { type: "order", id, label: `#${order.number}` },
    before: { status: order.status },
    after: { status: to },
  });
}

/** Sales are shown for this many days, today included. */
export const SALES_DAYS = 30;

const salesStart = (now = new Date()) =>
  new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - (SALES_DAYS - 1)));

/** Orders and money by the day the order was placed, in UTC. Quiet days are included as zero. */
export async function dailySales(ctx: StoreContext) {
  const start = salesStart();
  const day = sql<string>`to_char(${orders.placedAt} at time zone 'UTC', 'YYYY-MM-DD')`;
  const rows = await ctx.tx
    .select({
      day,
      orders: sql<number>`count(*)::int`,
      netCents: sql<number>`sum(${orders.paidCents} - ${orders.refundedCents})::float8`,
    })
    .from(orders)
    .where(and(eq(orders.storeId, ctx.store.id), gte(orders.placedAt, start)))
    .groupBy(sql`1`);
  return Array.from({ length: SALES_DAYS }, (_, i) => {
    const key = new Date(start.getTime() + i * DAY).toISOString().slice(0, 10);
    return rows.find((row) => row.day === key) ?? { day: key, orders: 0, netCents: 0 };
  });
}

/** Numbers for the overview page. */
export async function getOverview(ctx: StoreContext) {
  const since = salesStart();
  const [totals] = await ctx.tx
    .select({
      orders: sql<number>`count(*) filter (where ${orders.placedAt} >= ${since.toISOString()}::timestamptz)::int`,
      netCents: sql<number>`coalesce(sum(${orders.paidCents} - ${orders.refundedCents}) filter (where ${orders.placedAt} >= ${since.toISOString()}::timestamptz), 0)::float8`,
      toShip: sql<number>`count(*) filter (where ${orders.status} = 'paid')::int`,
      unpaid: sql<number>`count(*) filter (where ${orders.status} = 'pending')::int`,
    })
    .from(orders)
    .where(eq(orders.storeId, ctx.store.id));
  const [open] = await ctx.tx
    .select({ count: count(), cents: sql<number>`coalesce(sum(${refunds.amountCents}), 0)::float8` })
    .from(refunds)
    .where(and(eq(refunds.storeId, ctx.store.id), eq(refunds.status, "requested")));
  return { ...totals, refundsWaiting: open.count, refundsWaitingCents: open.cents };
}
