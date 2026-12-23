import type { Metadata } from "next";
import Link from "next/link";
import { Filters } from "@/components/filters";
import { Badge, buttonClass, Empty, PageHeader, Pagination, Panel, Table, Td, Th } from "@/components/ui";
import { formatAmount, formatDay } from "@/lib/money";
import { choiceParam, pageParam, searchParam } from "@/lib/params";
import { listSupplierInvoices, readerIsOn } from "@/server/services/supplier-invoices";
import { loadInStore } from "@/server/session";

export const metadata: Metadata = { title: "Supplier invoices" };

export default async function SupplierInvoicesPage({ params, searchParams }: PageProps<"/s/[store]/supplier-invoices">) {
  const { store: slug } = await params;
  const query = await searchParams;
  const q = searchParam(query.q);
  const { list, supplier, readerOn, isDemo } = await loadInStore(slug, "invoice:read", async (ctx) => {
    const { suppliers } = await listSupplierInvoices(ctx, {});
    const supplier = choiceParam(query.supplier, suppliers);
    return { supplier, readerOn: readerIsOn(ctx), isDemo: ctx.store.isDemo, list: await listSupplierInvoices(ctx, { q, supplier, page: pageParam(query.page) }) };
  });
  const filtered = Boolean(q || supplier);
  return (
    <>
      <PageHeader title="Supplier invoices" description="Invoices from your suppliers, once someone has checked and approved them.">
        {readerOn && (
          // Not a Link: Next.js would open it ahead of time.
          <a href={`/s/${slug}/supplier-invoices/open`} className={buttonClass()}>Upload and check invoices</a>
        )}
      </PageHeader>
      <Panel>
        <Filters q={q} placeholder="Supplier or number" select={{ name: "supplier", label: "Any supplier", value: supplier, options: list.suppliers.map((name) => [name, name]) }} />
        {list.rows.length === 0 ? (
          <Empty title={filtered ? "No matching invoices" : "No supplier invoices yet"}>
            {filtered ? <Link href={`/s/${slug}/supplier-invoices`} className="text-accent underline underline-offset-4">Clear search</Link>
              : isDemo ? "Uploading is turned off in the shared demo."
              : readerOn ? "Upload a PDF or photo, check what was read, and approve it. It then appears here."
              : "The invoice reader isn't connected to this site yet."}
          </Empty>
        ) : (
          <Table label="Supplier invoices" head={<><Th>Supplier</Th><Th>Number</Th><Th>Date</Th><Th>Due</Th><Th className="text-right">Total</Th></>}>
            {list.rows.map((invoice) => (
              <tr key={invoice.id} className="hover:bg-sunken">
                <Td>
                  <Link href={`/s/${slug}/supplier-invoices/${invoice.id}`} className="font-medium underline-offset-4 hover:underline">{invoice.supplierName}</Link>
                  {invoice.type === "credit_note" && <> <Badge>Credit note</Badge></>}
                </Td>
                <Td>{invoice.number}</Td>
                <Td className="whitespace-nowrap">{formatDay(invoice.issued)}</Td>
                <Td className="whitespace-nowrap">{invoice.due ? formatDay(invoice.due) : ""}</Td>
                <Td className="text-right tabular-nums">{formatAmount(invoice.total, invoice.currency)}</Td>
              </tr>
            ))}
          </Table>
        )}
        <Pagination {...list} noun="invoice" params={{ q, supplier }} />
      </Panel>
    </>
  );
}
