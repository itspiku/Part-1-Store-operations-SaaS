import type { Metadata } from "next";
import Link from "next/link";
import { Filters } from "@/components/filters";
import { buttonClass, ButtonLink, Empty, PageHeader, Pagination, Panel, Table, Td, Th } from "@/components/ui";
import { formatMoney } from "@/lib/money";
import { pageParam, searchParam } from "@/lib/params";
import { can } from "@/lib/permissions";
import { listCustomers } from "@/server/services/customers";
import { loadInStore } from "@/server/session";

export const metadata: Metadata = { title: "Customers" };

export default async function CustomersPage({ params, searchParams }: PageProps<"/s/[store]/customers">) {
  const { store: slug } = await params;
  const query = await searchParams;
  const q = searchParam(query.q);
  const { list, role, currency } = await loadInStore(slug, "customer:read", async (ctx) => ({
    role: ctx.role,
    currency: ctx.store.currency,
    list: await listCustomers(ctx, { q, page: pageParam(query.page) }),
  }));
  return (
    <>
      <PageHeader title="Customers">
        {can(role, "data:export") && list.total > 0 && (
          // Not a Link: Next.js would fetch the file ahead of time.
          <a href={`/s/${slug}/customers/export?${new URLSearchParams({ ...(q && { q }) })}`} download className={buttonClass("secondary")}>Download CSV</a>
        )}
        {can(role, "customer:write") && <ButtonLink href={`/s/${slug}/customers/new`}>New customer</ButtonLink>}
      </PageHeader>
      <Panel>
        <Filters q={q} placeholder="Name or email" />
        {list.rows.length === 0 ? (
          <Empty title={q ? "No matching customers" : "No customers yet"}>
            {q ? <Link href={`/s/${slug}/customers`} className="text-accent underline underline-offset-4">Clear search</Link> : "They're added with their first order, or here."}
          </Empty>
        ) : (
          <Table label="Customers" head={<><Th>Name</Th><Th>Email</Th><Th className="text-right">Orders</Th><Th className="text-right">Spent after refunds</Th></>}>
            {list.rows.map((customer) => (
              <tr key={customer.id} className="hover:bg-sunken">
                <Td><Link href={`/s/${slug}/customers/${customer.id}`} className="font-medium underline-offset-4 hover:underline">{customer.name}</Link></Td>
                <Td className="text-muted">{customer.email}</Td>
                <Td className="text-right tabular-nums">{customer.orderCount}</Td>
                <Td className="text-right tabular-nums">{formatMoney(customer.spentCents, currency)}</Td>
              </tr>
            ))}
          </Table>
        )}
        <Pagination {...list} noun="customer" params={{ q }} />
      </Panel>
    </>
  );
}
