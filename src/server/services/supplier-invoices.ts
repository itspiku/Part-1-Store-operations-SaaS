import { and, count, desc, eq, ilike, or } from "drizzle-orm";
import { z } from "zod";
import { supplierInvoices } from "../db/schema";
import { env } from "../env";
import { AppError, notFound } from "../errors";
import { entryToken } from "../reader-tokens";
import type { StoreContext } from "../store-context";
import { audit } from "./audit";
import { contains, PAGE_SIZE } from "./customers";

const amount = z.string().regex(/^-?\d{1,15}(\.\d{1,12})?$/, "must be a decimal number as text");
const short = z.string().trim().min(1).max(300);

/** What the invoice reader sends. */
export const supplierInvoiceBody = z.object({
  type: z.enum(["invoice", "credit_note"]),
  supplier: z.object({ name: short, tax_id: short.nullable() }),
  number: short,
  issued: z.iso.date(),
  due: z.iso.date().nullable(),
  currency: z.string().regex(/^[A-Z]{3}$/),
  subtotal: amount.nullable(),
  discount: amount.nullable(),
  shipping: amount.nullable(),
  tax_total: amount.nullable(),
  total: amount,
  amount_paid: amount.nullable(),
  purchase_order: short.nullable(),
  lines: z.array(z.object({
    description: z.string().max(2000).nullable(),
    quantity: amount.nullable(),
    unit_price: amount.nullable(),
    amount: amount.nullable(),
  })).max(2000),
  approved_by: short,
  approved_at: z.iso.datetime({ offset: true }),
});
type Body = z.infer<typeof supplierInvoiceBody>;
export type SupplierInvoiceDetails = Pick<Body, "subtotal" | "discount" | "shipping" | "tax_total" | "amount_paid" | "purchase_order" | "lines">;

/** Adds an approved invoice. Sending the same one again changes nothing. */
export async function receiveSupplierInvoice(ctx: StoreContext, id: string, body: Body) {
  const { type, supplier, number, issued, due, currency, total, approved_by, approved_at, ...details } = body;
  const [added] = await ctx.tx
    .insert(supplierInvoices)
    .values({
      storeId: ctx.store.id, id, type, number, issued, due, currency, total, details,
      supplierName: supplier.name, supplierTaxId: supplier.tax_id, approvedBy: approved_by, approvedAt: new Date(approved_at),
    })
    .onConflictDoNothing()
    .returning({ id: supplierInvoices.id });
  if (!added) {
    const existing = await getSupplierInvoice(ctx, id);
    if (existing.number === number && existing.supplierName === supplier.name && Number(existing.total) === Number(total)) return { recorded: false };
    throw new AppError("conflict", "This id was already used for a different invoice.");
  }
  await audit(ctx, {
    action: "supplier_invoice.received",
    entity: { type: "supplier_invoice", id, label: `${number} from ${supplier.name}` },
    after: { total: `${total} ${currency}`, approvedBy: approved_by },
  });
  return { recorded: true };
}

export async function listSupplierInvoices(ctx: StoreContext, filter: { q?: string; supplier?: string; page?: number }) {
  const page = filter.page ?? 1;
  const own = eq(supplierInvoices.storeId, ctx.store.id);
  const where = and(
    own,
    filter.supplier ? eq(supplierInvoices.supplierName, filter.supplier) : undefined,
    filter.q ? or(ilike(supplierInvoices.supplierName, contains(filter.q)), ilike(supplierInvoices.number, contains(filter.q))) : undefined,
  );
  const rows = await ctx.tx
    .select()
    .from(supplierInvoices)
    .where(where)
    .orderBy(desc(supplierInvoices.issued), supplierInvoices.id)
    .limit(PAGE_SIZE)
    .offset((page - 1) * PAGE_SIZE);
  const [{ total }] = await ctx.tx.select({ total: count() }).from(supplierInvoices).where(where);
  const suppliers = await ctx.tx
    .selectDistinct({ name: supplierInvoices.supplierName })
    .from(supplierInvoices)
    .where(own)
    .orderBy(supplierInvoices.supplierName);
  return { rows, total, page, pageCount: Math.max(1, Math.ceil(total / PAGE_SIZE)), suppliers: suppliers.map(({ name }) => name) };
}

export async function getSupplierInvoice(ctx: StoreContext, id: string) {
  const [found] = await ctx.tx
    .select()
    .from(supplierInvoices)
    .where(and(eq(supplierInvoices.storeId, ctx.store.id), eq(supplierInvoices.id, id)));
  if (!found) throw notFound("Supplier invoice");
  return found;
}

/** The reader handles real files, so it stays out of the shared demo. */
export const readerIsOn = (ctx: StoreContext) => Boolean(env().INVOICE_READER_URL) && !ctx.store.isDemo;

/** The reader's address with this person signed in. After "#", so it reaches no server log. */
export function readerAddress(ctx: StoreContext, invoiceId?: string): string {
  const { INVOICE_READER_URL: url, INVOICE_READER_SECRET: secret } = env();
  if (!readerIsOn(ctx) || !url || !secret) throw notFound("Invoice reader");
  const token = entryToken("invoice-reader-entry", { store_id: ctx.store.id, store_name: ctx.store.name, sub: ctx.actor.id, name: ctx.actor.name, role: ctx.role }, secret);
  return `${url.replace(/\/$/, "")}/#/enter/${token}${invoiceId ? `/${invoiceId}` : ""}`;
}
