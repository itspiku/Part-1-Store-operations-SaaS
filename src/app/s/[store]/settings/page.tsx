import type { Metadata } from "next";
import { ActionForm, Field, SubmitButton } from "@/components/form";
import { Notice, PageHeader, Panel } from "@/components/ui";
import { loadInStore } from "@/server/session";
import { updateStoreAction } from "../actions";

export const metadata: Metadata = { title: "Settings" };

export default async function SettingsPage({ params }: PageProps<"/s/[store]/settings">) {
  const { store: slug } = await params;
  const store = await loadInStore(slug, "store:manage", async (ctx) => ctx.store);
  return (
    <>
      <PageHeader title="Settings" />
      <Panel className="max-w-xl p-5">
        {store.isDemo && <div className="mb-5"><Notice>Settings can&apos;t be saved in the shared demo.</Notice></div>}
        <ActionForm action={updateStoreAction.bind(null, slug)} className="space-y-4">
          <Field name="name" label="Store name" defaultValue={store.name} maxLength={80} />
          <Field name="supportEmail" label="Support email (optional)" type="email" defaultValue={store.supportEmail ?? ""} />
          <Field name="refundWindowDays" label="Refund window in days" type="number" min={0} max={365} defaultValue={store.refundWindowDays}
            hint="Counted from payment. After it closes, only managers and owners can request a refund." />
          <SubmitButton>Save settings</SubmitButton>
        </ActionForm>
      </Panel>
    </>
  );
}
