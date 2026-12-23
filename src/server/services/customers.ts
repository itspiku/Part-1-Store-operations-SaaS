import { and, count, desc, eq, ilike, or, sql } from "drizzle-orm";
import { customers, orders } from "../db/schema";
import { AppError, isUniqueViolation, notFound } from "../errors";
import type { StoreContext } from "../store-context";
import { audit } from "./audit";

export const PAGE_SIZE = 25;

/** Treats % and _ in a search box as ordinary characters. */
export const contains = (text: string) => `%${text.replace(/[\\%_]/g, "\\$&")}%`;

export type CustomerInput = { name: string; email: string; phone: string | null };

export const customerFilter = (ctx: StoreContext, q?: string) =>
  and(
    eq(customers.storeId, ctx.store.id),
    q ? or(ilike(customers.name, contains(q)), ilike(customers.email, contains(q))) : undefined,
  );

/** Customers with what they ordered and spent. Group by customers.id. */
export const customerTotals = (ctx: StoreContext) =>
  ctx.tx
    .select({
      id: customers.id,
      name: customers.name,
      email: customers.email,
      phone: customers.phone,
      createdAt: customers.createdAt,
      orderCount: sql<number>`count(${orders.id})::int`,
      spentCents: sql<number>`coalesce(sum(${orders.paidCents} - ${orders.refundedCents}), 0)::float8`,
    })
    .from(customers)
    .leftJoin(orders, and(eq(orders.storeId, customers.storeId), eq(orders.customerId, customers.id)));

export async function listCustomers(ctx: StoreContext, filter: { q?: string; page?: number }) {
  const page = filter.page ?? 1;
  const where = customerFilter(ctx, filter.q);
  const rows = await customerTotals(ctx)
    .where(where)
    .groupBy(customers.id)
    .orderBy(desc(customers.createdAt), customers.id)
    .limit(PAGE_SIZE)
    .offset((page - 1) * PAGE_SIZE);
  const [{ total }] = await ctx.tx.select({ total: count() }).from(customers).where(where);
  return { rows, total, page, pageCount: Math.max(1, Math.ceil(total / PAGE_SIZE)) };
}

export async function getCustomer(ctx: StoreContext, id: string) {
  const [customer] = await ctx.tx
    .select()
    .from(customers)
    .where(and(eq(customers.storeId, ctx.store.id), eq(customers.id, id)));
  if (!customer) throw notFound("Customer");
  const history = await ctx.tx
    .select()
    .from(orders)
    .where(and(eq(orders.storeId, ctx.store.id), eq(orders.customerId, id)))
    .orderBy(desc(orders.placedAt))
    .limit(100);
  return { customer, orders: history };
}

const duplicate = () => new AppError("conflict", "A customer with this email already exists.");

export async function createCustomer(ctx: StoreContext, input: CustomerInput) {
  const [created] = await ctx.tx
    .insert(customers)
    .values({ storeId: ctx.store.id, ...input })
    .onConflictDoNothing()
    .returning({ id: customers.id });
  if (!created) throw duplicate();
  await audit(ctx, {
    action: "customer.created",
    entity: { type: "customer", id: created.id, label: input.name },
    after: input,
  });
  return created;
}

export async function updateCustomer(ctx: StoreContext, id: string, input: CustomerInput) {
  const { customer } = await getCustomer(ctx, id);
  try {
    await ctx.tx
      .update(customers)
      .set({ ...input, updatedAt: new Date() })
      .where(and(eq(customers.storeId, ctx.store.id), eq(customers.id, id)));
  } catch (error) {
    if (isUniqueViolation(error)) throw duplicate();
    throw error;
  }
  await audit(ctx, {
    action: "customer.updated",
    entity: { type: "customer", id, label: input.name },
    before: { name: customer.name, email: customer.email, phone: customer.phone },
    after: input,
  });
}

export async function updateCustomerNotes(ctx: StoreContext, id: string, notes: string) {
  const { customer } = await getCustomer(ctx, id);
  await ctx.tx
    .update(customers)
    .set({ notes, updatedAt: new Date() })
    .where(and(eq(customers.storeId, ctx.store.id), eq(customers.id, id)));
  await audit(ctx, {
    action: "customer.notes_updated",
    entity: { type: "customer", id, label: customer.name },
    before: { notes: customer.notes },
    after: { notes },
  });
}
