import type { Metadata } from "next";
import Link from "next/link";
import { Filters } from "@/components/filters";
import { LocalTime } from "@/components/local-time";
import { Badge, ButtonLink, Empty, PageHeader, Panel } from "@/components/ui";
import { formatMoney } from "@/lib/money";
import { choiceParam } from "@/lib/params";
import { listAudit } from "@/server/services/audit";
import { loadInStore } from "@/server/session";

export const metadata: Metadata = { title: "Activity" };

const kinds = [["order", "Orders"], ["refund", "Refunds"], ["customer", "Customers"], ["member", "Staff"], ["invitation", "Invitations"], ["store", "Store settings"], ["subscription", "Billing"], ["api_key", "API keys"], ["supplier_invoice", "Supplier invoices"]] as [string, string][];

const verbs: Record<string, string> = {
  "order.created": "created order", "order.paid": "marked as paid", "order.shipped": "marked as shipped", "order.delivered": "marked as delivered", "order.cancelled": "cancelled order",
  "refund.requested": "requested", "refund.approved": "approved", "refund.rejected": "rejected", "refund.succeeded": "completed", "refund.failed": "declined", "refund.recorded": "recorded a completed", "refund.reversed": "reversed",
  "customer.created": "added customer", "customer.updated": "updated customer", "customer.notes_updated": "changed notes for",
  "member.joined": "joined as staff:", "member.role_changed": "changed the role of", "member.removed": "removed",
  "invitation.created": "invited", "invitation.revoked": "cancelled the invitation for",
  "store.created": "created store", "store.updated": "changed settings for", "orders.exported": "downloaded orders from", "customers.exported": "downloaded customers from",
  "api_key.created": "created API key", "api_key.revoked": "revoked API key", "supplier_invoice.received": "added invoice",
  "subscription.checkout_started": "started checkout for", "subscription.updated": "updated the subscription for",
};

const label = (key: string) => key.replace(/Cents$/, "").replace(/([A-Z])/g, " $1").toLowerCase();
const show = (key: string, value: unknown, currency: string) =>
  value === null || value === undefined || value === "" ? "empty"
    : key.endsWith("Cents") && typeof value === "number" ? formatMoney(value, currency) : String(value);

export default async function ActivityPage({ params, searchParams }: PageProps<"/s/[store]/activity">) {
  const { store: slug } = await params;
  const query = await searchParams;
  const type = choiceParam(query.type, kinds.map(([kind]) => kind));
  const before = Number(query.before);
  const { entries, nextBeforeId, currency } = await loadInStore(slug, "audit:read", async (ctx) => ({
    currency: ctx.store.currency,
    ...(await listAudit(ctx, { entityType: type, beforeId: Number.isSafeInteger(before) && before > 0 ? before : undefined })),
  }));
  return (
    <>
      <PageHeader title="Activity" description="Every change in this store. Entries can't be edited or deleted here." />
      <Panel>
        <Filters select={{ name: "type", label: "Everything", value: type, options: kinds }} />
        {entries.length === 0 ? <Empty title="Nothing here yet" /> : (
          <ol className="divide-y divide-line">
            {entries.map((entry) => {
              const changes = Object.entries(entry.after ?? entry.before ?? {}).filter(([key, value]) => !entry.before || !entry.after || entry.before[key] !== value);
              return (
                <li key={entry.id} className="grid gap-x-6 gap-y-1 px-5 py-3.5 text-sm sm:grid-cols-[1fr_auto]">
                  <div className="min-w-0">
                    <p>
                      <span className="font-medium">{entry.actorName}</span>{" "}
                      {entry.actorType !== "user" && <><Badge>{entry.actorType}</Badge>{" "}</>}
                      {verbs[entry.action] ?? entry.action}{" "}
                      {entry.entityType === "order" || entry.entityType === "customer" ? (
                        <Link href={`/s/${slug}/${entry.entityType}s/${entry.entityId}`} className="text-accent underline underline-offset-4">{entry.entityLabel}</Link>
                      ) : <span>{entry.entityLabel}</span>}
                    </p>
                    {changes.length > 0 && (
                      <ul className="mt-1 space-y-0.5 break-words text-muted">
                        {changes.map(([key, value]) => (
                          <li key={key}>
                            {label(key)}: {entry.before && entry.after && key in entry.before && <>{show(key, entry.before[key], currency)} → </>}{show(key, value, currency)}
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                  <span className="text-muted"><LocalTime value={entry.createdAt} /></span>
                </li>
              );
            })}
          </ol>
        )}
        {nextBeforeId && (
          <div className="border-t border-line px-5 py-3">
            <ButtonLink variant="secondary" href={`?${new URLSearchParams({ ...(type && { type }), before: String(nextBeforeId) })}`}>Older entries</ButtonLink>
          </div>
        )}
      </Panel>
    </>
  );
}
