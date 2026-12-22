// Refund lifecycle:
//
//   requested --approve--> processing --> succeeded
//       |                      |
//       +--reject--> rejected  +--------> failed
//
// The amount is reserved on the order (refund_committed_cents) when requested
// and released if rejected or failed. Every step locks the order row first, so
// steps on one order happen one at a time.
import { and, count, desc, eq } from "drizzle-orm";
import { can } from "@/lib/permissions";
import { formatMoney } from "@/lib/money";
import { customers, orderItems, orders, refundItems, refunds } from "../db/schema";
import { AppError, notFound } from "../errors";
import type { StoreContext, StoreRunner } from "../store-context";
import { audit } from "./audit";
import { PAGE_SIZE } from "./customers";
import { lockOrder, quantitiesInRefunds } from "./orders";
import { simulatedProvider, type RefundProvider, type RefundResult } from "./refund-provider";

export type RefundStatus = (typeof refunds.$inferSelect)["status"];

export async function listRefunds(ctx: StoreContext, filter: { status?: RefundStatus; page?: number }) {
  const page = filter.page ?? 1;
  const where = and(
    eq(refunds.storeId, ctx.store.id),
    filter.status ? eq(refunds.status, filter.status) : undefined,
  );
  const rows = await ctx.tx
    .select({
      refund: refunds,
      orderNumber: orders.number,
      currency: orders.currency,
      customerName: customers.name,
    })
    .from(refunds)
    .innerJoin(orders, and(eq(orders.storeId, refunds.storeId), eq(orders.id, refunds.orderId)))
    .innerJoin(customers, and(eq(customers.storeId, orders.storeId), eq(customers.id, orders.customerId)))
    .where(where)
    .orderBy(desc(refunds.createdAt), refunds.id)
    .limit(PAGE_SIZE)
    .offset((page - 1) * PAGE_SIZE);
  const [{ total }] = await ctx.tx.select({ total: count() }).from(refunds).where(where);
  return { rows, total, page, pageCount: Math.max(1, Math.ceil(total / PAGE_SIZE)) };
}

export type RefundRequest = {
  orderId: string;
  amountCents: number;
  items: { orderItemId: string; quantity: number }[];
  reason: string;
  /** The same key always means the same request, so a double click makes one refund. */
  idempotencyKey: string;
};

export async function requestRefund(ctx: StoreContext, input: RefundRequest) {
  const order = await lockOrder(ctx, input.orderId);

  const [existing] = await ctx.tx
    .select()
    .from(refunds)
    .where(and(eq(refunds.storeId, ctx.store.id), eq(refunds.idempotencyKey, input.idempotencyKey)));
  if (existing) {
    if (existing.orderId === order.id && existing.amountCents === input.amountCents) {
      return { id: existing.id };
    }
    throw new AppError("conflict", "This form was already used for a different refund. Reload and try again.");
  }

  if (!order.paidAt) throw new AppError("conflict", "This order hasn't been paid, so there is nothing to refund.");
  const windowEnds = order.paidAt.getTime() + ctx.store.refundWindowDays * 24 * 60 * 60 * 1000;
  if (Date.now() > windowEnds && !can(ctx.role, "refund:late")) {
    throw new AppError(
      "forbidden",
      `The ${ctx.store.refundWindowDays}-day refund window has closed. Ask a manager to request this one.`,
    );
  }

  const available = order.paidCents - order.refundCommittedCents;
  if (input.amountCents <= 0) throw new AppError("invalid", "Enter an amount above zero.");
  if (input.amountCents > available) {
    throw new AppError("invalid", `Only ${formatMoney(available, order.currency)} is left to refund on this order.`);
  }

  if (new Set(input.items.map((item) => item.orderItemId)).size !== input.items.length) {
    throw new AppError("invalid", "The same item is listed twice.");
  }
  if (input.items.length > 0) {
    const ordered = await ctx.tx
      .select()
      .from(orderItems)
      .where(and(eq(orderItems.storeId, ctx.store.id), eq(orderItems.orderId, order.id)));
    const alreadyRefunded = await quantitiesInRefunds(ctx, order.id);
    for (const { orderItemId, quantity } of input.items) {
      const item = ordered.find((row) => row.id === orderItemId);
      if (!item) throw notFound("Order item");
      const left = item.quantity - (alreadyRefunded.get(item.id) ?? 0);
      if (quantity > left) throw new AppError("invalid", `Only ${left} of "${item.name}" can still be refunded.`);
    }
  }

  const [refund] = await ctx.tx
    .insert(refunds)
    .values({
      storeId: ctx.store.id,
      orderId: order.id,
      amountCents: input.amountCents,
      reason: input.reason,
      idempotencyKey: input.idempotencyKey,
      requestedBy: ctx.actor.id,
      requestedByName: ctx.actor.name,
      requestedByType: ctx.actor.type,
    })
    .returning({ id: refunds.id });
  if (input.items.length > 0) {
    await ctx.tx.insert(refundItems).values(
      input.items.map((item) => ({ storeId: ctx.store.id, refundId: refund.id, orderId: order.id, ...item })),
    );
  }
  await setCommitted(ctx, order, order.refundCommittedCents + input.amountCents);
  await audit(ctx, {
    action: "refund.requested",
    entity: refundEntity(refund.id, order.number),
    after: { amountCents: input.amountCents, reason: input.reason },
  });
  return refund;
}

export async function rejectRefund(ctx: StoreContext, id: string, note: string) {
  const { refund, order } = await lockRefund(ctx, id);
  requireStatus(refund.status, "requested");
  await updateRefund(ctx, id, { status: "rejected", ...decision(ctx, note) });
  await setCommitted(ctx, order, order.refundCommittedCents - refund.amountCents);
  await audit(ctx, {
    action: "refund.rejected",
    entity: refundEntity(id, order.number),
    before: { status: refund.status },
    after: { status: "rejected", note },
  });
}

/**
 * Approves a refund and sends the money. The approval is saved before the
 * provider is called: if the app stops in between, the refund stays in
 * "processing" and resumeRefund finishes it.
 */
export async function approveRefund(
  run: StoreRunner,
  id: string,
  note: string | null,
  provider: RefundProvider = simulatedProvider,
): Promise<RefundStatus> {
  await run("refund:decide", async (ctx) => {
    const { refund, order } = await lockRefund(ctx, id);
    requireStatus(refund.status, "requested");
    await updateRefund(ctx, id, { status: "processing", ...decision(ctx, note) });
    await audit(ctx, {
      action: "refund.approved",
      entity: refundEntity(id, order.number),
      before: { status: refund.status },
      after: { status: "processing", amountCents: refund.amountCents, ...(note && { note }) },
    });
  });
  return resumeRefund(run, id, provider);
}

/** Finishes a refund that is in "processing". Safe to call more than once. */
export async function resumeRefund(
  run: StoreRunner,
  id: string,
  provider: RefundProvider = simulatedProvider,
): Promise<RefundStatus> {
  const job = await run("refund:decide", async (ctx) => {
    const { refund, order } = await lockRefund(ctx, id);
    return { status: refund.status, amountCents: refund.amountCents, currency: order.currency };
  });
  if (job.status === "requested") throw new AppError("conflict", "This refund hasn't been approved yet.");
  if (job.status !== "processing") return job.status;

  // Outside any transaction: a slow provider must not hold database locks.
  const result = await provider.refund({ refundId: id, amountCents: job.amountCents, currency: job.currency });
  return run("refund:decide", (ctx) => settleRefund(ctx, id, result));
}

async function settleRefund(ctx: StoreContext, id: string, result: RefundResult): Promise<RefundStatus> {
  const { refund, order } = await lockRefund(ctx, id);
  if (refund.status !== "processing") return refund.status;
  const status = result.ok ? "succeeded" : "failed";
  await updateRefund(ctx, id, {
    status,
    completedAt: new Date(),
    ...(result.ok ? { providerRef: result.reference } : { failureReason: result.reason }),
  });
  if (result.ok) {
    await ctx.tx
      .update(orders)
      .set({ refundedCents: order.refundedCents + refund.amountCents })
      .where(and(eq(orders.storeId, ctx.store.id), eq(orders.id, order.id)));
  } else {
    await setCommitted(ctx, order, order.refundCommittedCents - refund.amountCents);
  }
  await audit(
    ctx,
    {
      action: `refund.${status}`,
      entity: refundEntity(id, order.number),
      before: { status: "processing" },
      after: result.ok
        ? { status, amountCents: refund.amountCents, reference: result.reference }
        : { status, reason: result.reason },
    },
    { type: "system", id: null, name: "Payment provider" },
  );
  return status;
}

type Order = typeof orders.$inferSelect;

async function lockRefund(ctx: StoreContext, id: string) {
  const byId = and(eq(refunds.storeId, ctx.store.id), eq(refunds.id, id));
  const [found] = await ctx.tx.select({ orderId: refunds.orderId }).from(refunds).where(byId);
  if (!found) throw notFound("Refund");
  // Order first, then refund. Always the same sequence, so steps can't deadlock.
  const order = await lockOrder(ctx, found.orderId);
  const [refund] = await ctx.tx.select().from(refunds).where(byId).for("update");
  return { refund, order };
}

function requireStatus(actual: RefundStatus, expected: RefundStatus) {
  if (actual !== expected) throw new AppError("conflict", `This refund is already ${actual}.`);
}

const decision = (ctx: StoreContext, note: string | null) => ({
  decidedBy: ctx.actor.id,
  decidedByName: ctx.actor.name,
  decidedAt: new Date(),
  decisionNote: note,
});

const refundEntity = (id: string, orderNumber: number) =>
  ({ type: "refund", id, label: `refund on #${orderNumber}` }) as const;

async function updateRefund(ctx: StoreContext, id: string, values: Partial<typeof refunds.$inferInsert>) {
  await ctx.tx.update(refunds).set(values).where(and(eq(refunds.storeId, ctx.store.id), eq(refunds.id, id)));
}

async function setCommitted(ctx: StoreContext, order: Order, refundCommittedCents: number) {
  await ctx.tx
    .update(orders)
    .set({ refundCommittedCents })
    .where(and(eq(orders.storeId, ctx.store.id), eq(orders.id, order.id)));
}
