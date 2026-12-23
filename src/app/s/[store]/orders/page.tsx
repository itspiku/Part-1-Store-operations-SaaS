import type { Metadata } from "next";
import Link from "next/link";
import { Filters } from "@/components/filters";
import { LocalTime } from "@/components/local-time";
import { OrderStatus, orderStatusLabel } from "@/components/status";
import { buttonClass, ButtonLink, Empty, PageHeader, Pagination, Panel, Table, Td, Th } from "@/components/ui";
import { formatMoney } from "@/lib/money";
import { choiceParam, pageParam, searchParam } from "@/lib/params";
import { can } from "@/lib/permissions";
import { listOrders, orderStatuses } from "@/server/services/orders";
import { loadInStore } from "@/server/session";

export const metadata: Metadata = { title: "Orders" };

export default async function OrdersPage({ params, searchParams }: PageProps<"/s/[store]/orders">) {
  const { store: slug } = await params;
  const query = await searchParams;
  const q = searchParam(query.q);
  const status = choiceParam(query.status, orderStatuses);
  const { list, role } = await loadInStore(slug, "order:read", async (ctx) => ({
    role: ctx.role,
    list: await listOrders(ctx, { q, status, page: pageParam(query.page) }),
  }));
  return (
    <>
      <PageHeader title="Orders">
        {can(role, "data:export") && list.total > 0 && (
          // Not a Link: Next.js would fetch the file ahead of time.
          <a href={`/s/${slug}/orders/export?${new URLSearchParams({ ...(q && { q }), ...(status && { status }) })}`} download className={buttonClass("secondary")}>Download CSV</a>
        )}
        {can(role, "order:write") && <ButtonLink href={`/s/${slug}/orders/new`}>New order</ButtonLink>}
      </PageHeader>
      <Panel>
        <Filters q={q} placeholder="Order number, name or email"
          select={{ name: "status", label: "Any status", value: status, options: orderStatuses.map((s) => [s, orderStatusLabel(s)]) }} />
        {list.rows.length === 0 ? (
          <Empty title={q || status ? "No matching orders" : "No orders yet"}>
            {q || status ? <Link href={`/s/${slug}/orders`} className="text-accent underline underline-offset-4">Clear search</Link> : "Create the first one to get started."}
          </Empty>
        ) : (
          <Table label="Orders" head={<><Th>Order</Th><Th>Customer</Th><Th>Placed</Th><Th>Status</Th><Th className="text-right">Total</Th></>}>
            {list.rows.map(({ order, customerName }) => (
              <tr key={order.id} className="hover:bg-sunken">
                <Td><Link href={`/s/${slug}/orders/${order.id}`} className="font-medium underline-offset-4 hover:underline">#{order.number}</Link></Td>
                <Td>{customerName}</Td>
                <Td className="text-muted"><LocalTime value={order.placedAt} /></Td>
                <Td><OrderStatus status={order.status} /></Td>
                <Td className="text-right tabular-nums">
                  {formatMoney(order.totalCents, order.currency)}
                  {order.refundedCents > 0 && <span className="block text-muted">−{formatMoney(order.refundedCents, order.currency)} refunded</span>}
                </Td>
              </tr>
            ))}
          </Table>
        )}
        <Pagination {...list} noun="order" params={{ q, status }} />
      </Panel>
    </>
  );
}
