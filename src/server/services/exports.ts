import { and, asc, desc, eq } from "drizzle-orm";
import type { Cell } from "@/lib/csv";
import { centsToInput } from "@/lib/money";
import { customers, orders } from "../db/schema";
import { AppError } from "../errors";
import type { StoreContext } from "../store-context";
import { audit } from "./audit";
import { customerFilter, customerTotals } from "./customers";
import { orderFilter, type OrderStatus } from "./orders";

// The whole file is built in memory.
const MAX_ROWS = 50_000;

type Sheet = { header: string[]; rows: Cell[][] };

/** Records who downloaded what. A file with every customer in it is worth a line in the log. */
async function finish(ctx: StoreContext, what: "orders" | "customers", filter: Record<string, string | undefined>, sheet: Sheet) {
  if (sheet.rows.length > MAX_ROWS) {
    throw new AppError("limit", `A file can hold ${MAX_ROWS.toLocaleString("en-US")} rows. Search or filter first to make it smaller.`);
  }
  await audit(ctx, {
    action: `${what}.exported`,
    entity: { type: "store", id: ctx.store.id, label: ctx.store.name },
    after: { rows: sheet.rows.length, ...(filter.q && { search: filter.q }), ...(filter.status && { status: filter.status }) },
  });
  return sheet;
}

export async function exportOrders(ctx: StoreContext, filter: { q?: string; status?: OrderStatus }) {
  const found = await ctx.tx
    .select({ order: orders, name: customers.name, email: customers.email })
    .from(orders)
    .innerJoin(customers, and(eq(customers.storeId, orders.storeId), eq(customers.id, orders.customerId)))
    .where(orderFilter(ctx, filter))
    .orderBy(desc(orders.placedAt), desc(orders.number))
    .limit(MAX_ROWS + 1);
  return finish(ctx, "orders", filter, {
    header: ["Order", "Placed (UTC)", "Status", "Customer", "Email", "Currency", "Subtotal", "Tax", "Shipping", "Total", "Paid", "Refunded"],
    rows: found.map(({ order, name, email }) => [
      order.number, utc(order.placedAt), order.status, name, email, order.currency,
      ...[order.subtotalCents, order.taxCents, order.shippingCents, order.totalCents, order.paidCents, order.refundedCents].map(centsToInput),
    ]),
  });
}

export async function exportCustomers(ctx: StoreContext, filter: { q?: string }) {
  const found = await customerTotals(ctx)
    .where(customerFilter(ctx, filter.q))
    .groupBy(customers.id)
    .orderBy(asc(customers.name), customers.id)
    .limit(MAX_ROWS + 1);
  return finish(ctx, "customers", filter, {
    header: ["Name", "Email", "Phone", "Added (UTC)", "Orders", "Currency", "Spent after refunds"],
    rows: found.map((c) => [c.name, c.email, c.phone, utc(c.createdAt), c.orderCount, ctx.store.currency, centsToInput(c.spentCents)]),
  });
}

/** A form that spreadsheets recognise as a date. */
const utc = (date: Date) => date.toISOString().slice(0, 16).replace("T", " ");
