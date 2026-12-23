import type { Metadata } from "next";
import Link from "next/link";
import { Filters } from "@/components/filters";
import { LocalTime } from "@/components/local-time";
import { RefundDecision } from "@/components/refund-decision";
import { RefundStatus, refundStatusLabel } from "@/components/status";
import { buttonClass, Empty, PageHeader, Pagination, Panel } from "@/components/ui";
import { formatMoney } from "@/lib/money";
import { choiceParam, pageParam } from "@/lib/params";
import { can } from "@/lib/permissions";
import { listRefunds } from "@/server/services/refunds";
import { chatsAreOn } from "@/server/services/support-chats";
import { loadInStore } from "@/server/session";

export const metadata: Metadata = { title: "Refunds" };
const statuses = ["requested", "processing", "succeeded", "rejected", "failed"] as const;

export default async function RefundsPage({ params, searchParams }: PageProps<"/s/[store]/refunds">) {
  const { store: slug } = await params;
  const query = await searchParams;
  const status = choiceParam(query.status, statuses);
  const { list, role, chatsOn } = await loadInStore(slug, "refund:read", async (ctx) => ({
    role: ctx.role,
    chatsOn: chatsAreOn(ctx),
    list: await listRefunds(ctx, { status, page: pageParam(query.page) }),
  }));
  return (
    <>
      <PageHeader title="Refunds" description="To request one, open the order it belongs to.">
        {chatsOn && (
          // Not a Link: Next.js would open it ahead of time.
          <a href={`/s/${slug}/support-chats/open`} className={buttonClass("secondary")}>Open support chats</a>
        )}
      </PageHeader>
      <Panel>
        <Filters select={{ name: "status", label: "Any status", value: status, options: statuses.map((s) => [s, refundStatusLabel(s)]) }} />
        {list.rows.length === 0 ? (
          <Empty title={status ? "No refunds with this status" : "No refunds yet"} />
        ) : (
          <ul className="divide-y divide-line">
            {list.rows.map(({ refund, orderNumber, currency, customerName }) => (
              <li key={refund.id} className="p-5">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <span className="text-lg font-semibold tabular-nums">{formatMoney(refund.amountCents, currency)}</span>
                  <RefundStatus status={refund.status} />
                  <span className="text-sm">
                    <Link href={`/s/${slug}/orders/${refund.orderId}`} className="text-accent underline underline-offset-4">Order #{orderNumber}</Link>, {customerName}
                  </span>
                </div>
                <p className="mt-2">{refund.reason}</p>
                <p className="mt-1 text-sm text-muted">
                  {refund.requestedByType === "agent" ? "Recorded" : "Requested"} by {refund.requestedByName}, <LocalTime value={refund.createdAt} />
                  {refund.decidedByName && <> · {refund.status === "rejected" ? "Rejected" : "Approved"} by {refund.decidedByName}</>}
                </p>
                {refund.failureReason && <p className="mt-1 text-sm text-bad">{refund.failureReason}</p>}
                {can(role, "refund:decide") && <RefundDecision slug={slug} id={refund.id} status={refund.status} />}
              </li>
            ))}
          </ul>
        )}
        <Pagination {...list} noun="refund" params={{ status }} />
      </Panel>
    </>
  );
}
