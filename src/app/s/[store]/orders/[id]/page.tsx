import type { Metadata } from "next";
import Link from "next/link";
import { ActionForm, SubmitButton } from "@/components/form";
import { LocalTime } from "@/components/local-time";
import { RefundForm } from "@/components/refund-form";
import { RefundDecision } from "@/components/refund-decision";
import { OrderStatus, RefundStatus } from "@/components/status";
import { Notice, PageHeader, Panel, Table, Td, Th } from "@/components/ui";
import { formatMoney } from "@/lib/money";
import { idParam } from "@/lib/params";
import { can } from "@/lib/permissions";
import { getOrder, nextStatuses, type OrderStatus as Status } from "@/server/services/orders";
import { loadInStore } from "@/server/session";
import { changeOrderStatusAction, requestRefundAction } from "../../actions";

export const metadata: Metadata = { title: "Order" };

const steps: Record<Status, string> = { pending: "", paid: "Mark as paid", shipped: "Mark as shipped", delivered: "Mark as delivered", cancelled: "Cancel order" };

export default async function OrderPage({ params }: PageProps<"/s/[store]/orders/[id]">) {
  const { store: slug, id: rawId } = await params;
  const id = idParam(rawId);
  const { order, customer, items, refunds, refundableCents, refundWindow, role } = await loadInStore(slug, "order:read", async (ctx) => ({
    role: ctx.role,
    ...(await getOrder(ctx, id)),
  }));
  const money = (cents: number) => formatMoney(cents, order.currency);
  const refundsLate = refundWindow?.closed ?? false;
  const timeline = [
    ["Placed", order.placedAt], ["Paid", order.paidAt], ["Shipped", order.shippedAt],
    ["Delivered", order.deliveredAt], ["Cancelled", order.cancelledAt],
  ].filter((entry): entry is [string, Date] => entry[1] !== null);

  return (
    <>
      <PageHeader title={<span className="inline-flex flex-wrap items-center gap-3">Order #{order.number} <OrderStatus status={order.status} /></span>}>
        {can(role, "order:write") && nextStatuses[order.status].map((status) => (
          <ActionForm key={status} action={changeOrderStatusAction.bind(null, slug, id)}
            confirm={status === "cancelled" ? `Cancel order #${order.number}? This can't be undone.${order.paidCents ? " Any refund is a separate step." : ""}` : undefined}>
            <input type="hidden" name="status" value={status} />
            <SubmitButton variant={status === "cancelled" ? "danger" : "primary"}>{steps[status]}</SubmitButton>
          </ActionForm>
        ))}
      </PageHeader>

      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="min-w-0 space-y-6">
          <Panel title="Items">
            <Table label="Items" head={<><Th>Item</Th><Th className="text-right">Price</Th><Th className="text-right">Quantity</Th><Th className="text-right">Total</Th></>}>
              {items.map((item) => (
                <tr key={item.id}>
                  <Td>
                    <span className="font-medium">{item.name}</span>
                    {item.sku && <span className="block font-mono text-xs text-muted">{item.sku}</span>}
                  </Td>
                  <Td className="text-right tabular-nums">{money(item.unitCents)}</Td>
                  <Td className="text-right tabular-nums">{item.quantity}</Td>
                  <Td className="text-right tabular-nums">{money(item.quantity * item.unitCents)}</Td>
                </tr>
              ))}
            </Table>
            <dl className="ml-auto grid max-w-xs grid-cols-2 gap-y-1.5 border-t border-line px-5 py-4 text-sm tabular-nums [&>dd]:text-right">
              <dt className="text-muted">Subtotal</dt><dd>{money(order.subtotalCents)}</dd>
              <dt className="text-muted">Tax</dt><dd>{money(order.taxCents)}</dd>
              <dt className="text-muted">Shipping</dt><dd>{money(order.shippingCents)}</dd>
              <dt className="font-semibold">Total</dt><dd className="font-semibold">{money(order.totalCents)}</dd>
              {order.refundedCents > 0 && <><dt className="text-muted">Refunded</dt><dd>−{money(order.refundedCents)}</dd></>}
            </dl>
          </Panel>

          {refunds.length > 0 && (
            <Panel title="Refunds">
              <ul className="divide-y divide-line">
                {refunds.map((refund) => (
                  <li key={refund.id} className="p-5">
                    <div className="flex flex-wrap items-center gap-3">
                      <span className="text-lg font-semibold tabular-nums">{money(refund.amountCents)}</span>
                      <RefundStatus status={refund.status} />
                    </div>
                    <p className="mt-2">{refund.reason}</p>
                    <p className="mt-1 text-sm text-muted">{refund.requestedByType === "agent" ? "Recorded" : "Requested"} by {refund.requestedByName}, <LocalTime value={refund.createdAt} /></p>
                    {refund.decidedAt && (
                      <p className="text-sm text-muted">
                        {refund.status === "rejected" ? "Rejected" : "Approved"} by {refund.decidedByName}, <LocalTime value={refund.decidedAt} />
                        {refund.decisionNote && <>: {refund.decisionNote}</>}
                      </p>
                    )}
                    {refund.failureReason && <p className="text-sm text-bad">{refund.failureReason}</p>}
                    {can(role, "refund:decide") && <RefundDecision slug={slug} id={refund.id} status={refund.status} />}
                  </li>
                ))}
              </ul>
            </Panel>
          )}

          {can(role, "refund:request") && refundableCents > 0 && (
            <Panel title="Request a refund">
              {refundWindow && refundsLate && (
                <div className="px-5 pt-5">
                  <Notice tone="warn">
                    The {refundWindow.days}-day refund window closed on <LocalTime value={refundWindow.endsAt} dateOnly />.{" "}
                    {can(role, "refund:late") ? "You can still request one as an exception." : "Ask a manager or owner to request this one."}
                  </Notice>
                </div>
              )}
              {/* A new key after each refund, so the next one is a separate request. */}
              {refundsLate && !can(role, "refund:late") ? <div className="pb-5" /> : <RefundForm key={refunds.length} action={requestRefundAction.bind(null, slug, id)} currency={order.currency} refundableCents={refundableCents}
                subtotalCents={order.subtotalCents} taxCents={order.taxCents} idempotencyKey={crypto.randomUUID()}
                items={items.map(({ id, name, unitCents, quantity, refundedQuantity }) => ({ id, name, unitCents, left: quantity - refundedQuantity }))} />}
            </Panel>
          )}
        </div>

        <div className="space-y-6">
          <Panel title="Customer">
            <div className="p-5 text-sm">
              <Link href={`/s/${slug}/customers/${customer.id}`} className="font-medium text-accent underline underline-offset-4">{customer.name}</Link>
              <p className="mt-1 break-words text-muted">{customer.email}</p>
              {customer.phone && <p className="text-muted">{customer.phone}</p>}
              {customer.notes && <p className="mt-3 border-t border-line pt-3 whitespace-pre-wrap">{customer.notes}</p>}
            </div>
          </Panel>
          <Panel title="Timeline">
            <ol className="space-y-2.5 p-5 text-sm">
              {timeline.map(([label, at]) => (
                <li key={label} className="flex justify-between gap-4"><span className="font-medium">{label}</span><span className="text-muted"><LocalTime value={at} /></span></li>
              ))}
            </ol>
          </Panel>
        </div>
      </div>
    </>
  );
}
