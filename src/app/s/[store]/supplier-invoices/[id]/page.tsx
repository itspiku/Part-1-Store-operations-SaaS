import type { Metadata } from "next";
import { LocalTime } from "@/components/local-time";
import { buttonClass, Empty, PageHeader, Panel, Table, Td, Th } from "@/components/ui";
import { formatAmount, formatDay } from "@/lib/money";
import { idParam } from "@/lib/params";
import { getSupplierInvoice, readerIsOn } from "@/server/services/supplier-invoices";
import { loadInStore } from "@/server/session";

export const metadata: Metadata = { title: "Supplier invoice" };

export default async function SupplierInvoicePage({ params }: PageProps<"/s/[store]/supplier-invoices/[id]">) {
  const { store: slug, id } = await params;
  const { invoice, readerOn } = await loadInStore(slug, "invoice:read", async (ctx) => ({
    invoice: await getSupplierInvoice(ctx, idParam(id)),
    readerOn: readerIsOn(ctx),
  }));
  const { details, currency } = invoice;
  const show = (amount: string | null) => (amount === null ? "" : formatAmount(amount, currency));
  const facts: [string, string | null][] = [
    ["Invoice date", formatDay(invoice.issued)], ["Due", invoice.due && formatDay(invoice.due)],
    ["Supplier's tax number", invoice.supplierTaxId], ["Your order number", details.purchase_order],
  ];
  const sums: [string, string | null][] = [
    ["Subtotal", details.subtotal], ["Discount", details.discount], ["Shipping", details.shipping],
    ["Tax", details.tax_total], ["Total", invoice.total], ["Already paid", details.amount_paid],
  ];
  return (
    <>
      <PageHeader
        title={`${invoice.type === "credit_note" ? "Credit note" : "Invoice"} ${invoice.number}`}
        description={<>From {invoice.supplierName}. Approved by {invoice.approvedBy}, <LocalTime value={invoice.approvedAt} /></>}
      >
        {readerOn && <a href={`/s/${slug}/supplier-invoices/open?invoice=${invoice.id}`} className={buttonClass("secondary")}>See the original</a>}
      </PageHeader>
      <div className="space-y-6">
        <Panel>
          <dl className="grid gap-x-8 gap-y-4 p-5 sm:grid-cols-2 lg:grid-cols-4">
            {facts.filter(([, value]) => value).map(([name, value]) => (
              <div key={name}><dt className="text-sm text-muted">{name}</dt><dd className="break-words">{value}</dd></div>
            ))}
          </dl>
        </Panel>
        <Panel title="Lines">
          {details.lines.length === 0 ? <Empty title="No separate lines on this invoice" /> : (
            <Table label="Lines" head={<><Th>Description</Th><Th className="text-right">Quantity</Th><Th className="text-right">Unit price</Th><Th className="text-right">Amount</Th></>}>
              {details.lines.map((line, index) => (
                <tr key={index}>
                  <Td>{line.description}</Td>
                  <Td className="text-right tabular-nums">{line.quantity}</Td>
                  <Td className="text-right tabular-nums">{show(line.unit_price)}</Td>
                  <Td className="text-right tabular-nums">{show(line.amount)}</Td>
                </tr>
              ))}
            </Table>
          )}
          <dl className="ml-auto w-full max-w-xs space-y-1 border-t border-line p-5">
            {sums.filter(([, value]) => value !== null).map(([name, value]) => (
              <div key={name} className={`flex justify-between gap-4 ${name === "Total" ? "font-semibold" : ""}`}><dt>{name}</dt><dd className="tabular-nums">{show(value)}</dd></div>
            ))}
          </dl>
        </Panel>
      </div>
    </>
  );
}
