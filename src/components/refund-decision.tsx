import { approveRefundAction, rejectRefundAction, resumeRefundAction } from "@/app/s/[store]/actions";
import { ActionForm, Field, SubmitButton } from "./form";
import { buttonClass } from "./ui";

/** Approve and reject controls. Shown only to people who may decide; the actions check again. */
export function RefundDecision({ slug, id, status }: { slug: string; id: string; status: string }) {
  if (status === "processing") {
    return (
      <ActionForm action={resumeRefundAction.bind(null, slug, id)} className="mt-4">
        <p className="mb-3 text-sm text-muted">This refund was approved but hasn&apos;t finished.</p>
        <SubmitButton variant="secondary" pendingLabel="Checking…">Finish refund</SubmitButton>
      </ActionForm>
    );
  }
  if (status !== "requested") return null;
  return (
    <div className="mt-4 flex flex-wrap items-start gap-3">
      <ActionForm action={approveRefundAction.bind(null, slug, id)}>
        <input type="hidden" name="note" value="" />
        <SubmitButton pendingLabel="Refunding…">Approve refund</SubmitButton>
      </ActionForm>
      <details className="min-w-0 flex-1 basis-64">
        <summary className={buttonClass("secondary", "cursor-pointer list-none")}>Reject…</summary>
        <ActionForm action={rejectRefundAction.bind(null, slug, id)} className="mt-3 max-w-md space-y-3">
          <Field name="note" label="Why is it rejected?" maxLength={1000} />
          <SubmitButton variant="danger" pendingLabel="Rejecting…">Reject refund</SubmitButton>
        </ActionForm>
      </details>
    </div>
  );
}
