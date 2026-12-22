import type { Metadata } from "next";
import Link from "next/link";
import { ActionForm, Field, SubmitButton, TextArea } from "@/components/form";
import { LocalTime } from "@/components/local-time";
import { OrderStatus } from "@/components/status";
import { Empty, PageHeader, Panel, Table, Td, Th } from "@/components/ui";
import { formatMoney } from "@/lib/money";
import { idParam } from "@/lib/params";
import { can } from "@/lib/permissions";
import { getCustomer } from "@/server/services/customers";
import { loadInStore } from "@/server/session";
import { updateCustomerAction, updateNotesAction } from "../../actions";

export const metadata: Metadata = { title: "Customer" };

export default async function CustomerPage({ params }: PageProps<"/s/[store]/customers/[id]">) {
  const { store: slug, id: rawId } = await params;
  const id = idParam(rawId);
  const { customer, orders, role } = await loadInStore(slug, "customer:read", async (ctx) => ({ role: ctx.role, ...(await getCustomer(ctx, id)) }));
  return (
    <>
      <PageHeader title={customer.name} description={<>{customer.email}{customer.phone && ` · ${customer.phone}`}</>} />
      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <Panel title="Orders" className="min-w-0">
          {orders.length === 0 ? <Empty title="No orders yet" /> : (
            <Table label="Orders" head={<><Th>Order</Th><Th>Placed</Th><Th>Status</Th><Th className="text-right">Total</Th></>}>
              {orders.map((order) => (
                <tr key={order.id} className="hover:bg-sunken">
                  <Td><Link href={`/s/${slug}/orders/${order.id}`} className="font-medium underline-offset-4 hover:underline">#{order.number}</Link></Td>
                  <Td className="text-muted"><LocalTime value={order.placedAt} dateOnly /></Td>
                  <Td><OrderStatus status={order.status} /></Td>
                  <Td className="text-right tabular-nums">{formatMoney(order.totalCents, order.currency)}</Td>
                </tr>
              ))}
            </Table>
          )}
        </Panel>
        <div className="space-y-6">
          <Panel title="Notes">
            <ActionForm action={updateNotesAction.bind(null, slug, id)} className="space-y-3 p-5">
              <TextArea name="notes" label="Notes" hideLabel rows={5} defaultValue={customer.notes} hint="Everyone who works in this store can read these." />
              <SubmitButton variant="secondary">Save notes</SubmitButton>
            </ActionForm>
          </Panel>
          {can(role, "customer:write") && (
            <Panel title="Details">
              <ActionForm action={updateCustomerAction.bind(null, slug, id)} className="space-y-4 p-5">
                <Field name="name" label="Name" defaultValue={customer.name} maxLength={120} />
                <Field name="email" label="Email" type="email" defaultValue={customer.email} />
                <Field name="phone" label="Phone (optional)" type="tel" defaultValue={customer.phone ?? ""} maxLength={40} />
                <SubmitButton variant="secondary">Save details</SubmitButton>
              </ActionForm>
            </Panel>
          )}
        </div>
      </div>
    </>
  );
}
