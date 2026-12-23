import Link from "next/link";
import { OrderStatus } from "@/components/status";
import { ButtonLink, Empty, PageHeader, Panel, Table, Td, Th } from "@/components/ui";
import { LocalTime } from "@/components/local-time";
import { SalesChart } from "@/components/sales-chart";
import { formatMoney } from "@/lib/money";
import { can } from "@/lib/permissions";
import { dailySales, getOverview, listOrders, SALES_DAYS } from "@/server/services/orders";
import { loadInStore } from "@/server/session";

export default async function OverviewPage({ params }: PageProps<"/s/[store]">) {
  const { store: slug } = await params;
  const { store, role, overview, sales, recent } = await loadInStore(slug, "order:read", async (ctx) => ({
    store: ctx.store,
    role: ctx.role,
    overview: await getOverview(ctx),
    sales: await dailySales(ctx),
    recent: (await listOrders(ctx, {})).rows.slice(0, 8),
  }));
  const base = `/s/${slug}`;
  const todo = [
    { count: overview.refundsWaiting, one: "refund needs approval", many: "refunds need approval", detail: formatMoney(overview.refundsWaitingCents, store.currency), href: `${base}/refunds?status=requested` },
    { count: overview.toShip, one: "paid order to ship", many: "paid orders to ship", href: `${base}/orders?status=paid` },
    { count: overview.unpaid, one: "order awaiting payment", many: "orders awaiting payment", href: `${base}/orders?status=pending` },
  ].filter((item) => item.count > 0);

  return (
    <>
      <PageHeader
        title={store.name}
        description={`${overview.orders} orders and ${formatMoney(overview.netCents, store.currency)} after refunds in the last ${SALES_DAYS} days.`}
      >
        {can(role, "order:write") && <ButtonLink href={`${base}/orders/new`}>New order</ButtonLink>}
      </PageHeader>
      {overview.netCents > 0 && (
        <Panel title="Sales by day, after refunds" className="mb-6"><SalesChart days={sales} currency={store.currency} /></Panel>
      )}
      <div className="grid items-start gap-6 xl:grid-cols-[1fr_20rem]">
        <Panel title="Latest orders" action={<Link href={`${base}/orders`} className="text-sm text-accent underline underline-offset-4">All orders</Link>} className="min-w-0">
          {recent.length === 0 ? (
            <Empty title="No orders yet">New orders will show up here.</Empty>
          ) : (
            <Table label="Latest orders" head={<><Th>Order</Th><Th>Customer</Th><Th>Status</Th><Th className="text-right">Total</Th></>}>
              {recent.map(({ order, customerName }) => (
                <tr key={order.id} className="hover:bg-sunken">
                  <Td>
                    <Link href={`${base}/orders/${order.id}`} className="font-medium underline-offset-4 hover:underline">#{order.number}</Link>
                    <span className="block text-muted"><LocalTime value={order.placedAt} dateOnly /></span>
                  </Td>
                  <Td>{customerName}</Td>
                  <Td><OrderStatus status={order.status} /></Td>
                  <Td className="text-right tabular-nums">{formatMoney(order.totalCents, order.currency)}</Td>
                </tr>
              ))}
            </Table>
          )}
        </Panel>
        <Panel title="To do">
          {todo.length === 0 ? (
            <Empty title="All caught up" />
          ) : (
            <ul className="divide-y divide-line">
              {todo.map((item) => (
                <li key={item.href}>
                  <Link href={item.href} className="block px-5 py-3.5 hover:bg-sunken">
                    <span className="font-semibold tabular-nums">{item.count}</span> {item.count === 1 ? item.one : item.many}
                    {item.detail && <span className="block text-sm text-muted">{item.detail} in total</span>}
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>
    </>
  );
}
