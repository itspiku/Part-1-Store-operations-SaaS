import type { Metadata } from "next";
import { ActionForm, SubmitButton } from "@/components/form";
import { LocalTime } from "@/components/local-time";
import { Badge, Notice, PageHeader, Panel } from "@/components/ui";
import { planForStatus, plans } from "@/lib/plans";
import { billingEnabled } from "@/server/services/billing";
import { ordersThisMonth } from "@/server/services/orders";
import { listStaff } from "@/server/services/staff";
import { getSubscription } from "@/server/services/stores";
import { loadInStore } from "@/server/session";
import { openPortalAction, startCheckoutAction } from "../actions";

export const metadata: Metadata = { title: "Billing" };

export default async function BillingPage({ params, searchParams }: PageProps<"/s/[store]/billing">) {
  const { store: slug } = await params;
  const { checkout } = await searchParams;
  const { store, subscription, orders, staff } = await loadInStore(slug, "billing:manage", async (ctx) => {
    const { staff, invited } = await listStaff(ctx);
    return { store: ctx.store, subscription: await getSubscription(ctx), orders: await ordersThisMonth(ctx), staff: staff.length + invited.length };
  });
  const current = planForStatus(subscription?.status);
  const plan = plans[current];
  const live = billingEnabled() && !store.isDemo;
  return (
    <>
      <PageHeader title="Billing" description="Payments run in Stripe's test mode. No real card is ever charged." />
      <div className="space-y-6">
        {checkout === "done" && current === "free" && <Notice role="status">Payment received. Stripe is confirming it; reload in a few seconds.</Notice>}
        {subscription?.status === "past_due" && <Notice tone="warn">The last payment failed. Update the card to keep Pro.</Notice>}
        {subscription?.cancelAtPeriodEnd && subscription.currentPeriodEnd && current === "pro" && (
          <Notice tone="warn">Pro ends on <LocalTime value={subscription.currentPeriodEnd} dateOnly />. Your data stays, and Free plan limits apply after that.</Notice>
        )}
        <Panel title="This month">
          <dl className="grid gap-5 p-5 sm:grid-cols-3">
            <div><dt className="text-sm text-muted">Plan</dt><dd className="mt-0.5 text-lg font-semibold">{plan.name}</dd></div>
            <div><dt className="text-sm text-muted">Orders</dt><dd className="mt-0.5 text-lg font-semibold tabular-nums">{orders}{plan.ordersPerMonth === Infinity ? "" : ` of ${plan.ordersPerMonth}`}</dd></div>
            <div><dt className="text-sm text-muted">Staff and open invitations</dt><dd className="mt-0.5 text-lg font-semibold tabular-nums">{staff} of {plan.staff}</dd></div>
          </dl>
        </Panel>
        <div className="grid gap-6 sm:grid-cols-2">
          {(["free", "pro"] as const).map((key) => (
            <Panel key={key} className="p-5">
              <h2 className="flex items-center gap-2 text-lg font-semibold">{plans[key].name} {current === key && <Badge tone="good">Current plan</Badge>}</h2>
              <p className="mt-1 text-muted">{plans[key].price} a month</p>
              <ul className="mt-4 space-y-1 text-sm">
                <li>{plans[key].ordersPerMonth === Infinity ? "Unlimited orders" : `${plans[key].ordersPerMonth} orders a month`}</li>
                <li>{plans[key].staff} staff</li>
              </ul>
              {live && key === "pro" && (
                <div className="mt-5">
                  {current === "free" ? (
                    <ActionForm action={startCheckoutAction.bind(null, slug)}><SubmitButton pendingLabel="Opening Stripe…">Upgrade to Pro</SubmitButton></ActionForm>
                  ) : (
                    <ActionForm action={openPortalAction.bind(null, slug)}><SubmitButton variant="secondary" pendingLabel="Opening Stripe…">Manage or cancel</SubmitButton></ActionForm>
                  )}
                </div>
              )}
            </Panel>
          ))}
        </div>
        {!live && <Notice>{store.isDemo ? "Plan changes are turned off in the shared demo. Create your own store to try them." : "Billing isn't set up on this server, so plans can't be changed."}</Notice>}
      </div>
    </>
  );
}
