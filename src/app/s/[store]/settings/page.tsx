import type { Metadata } from "next";
import { ApiKeyForm } from "@/components/api-key-form";
import { ActionForm, Field, SubmitButton } from "@/components/form";
import { LocalTime } from "@/components/local-time";
import { Badge, Notice, PageHeader, Panel } from "@/components/ui";
import { env } from "@/server/env";
import { listApiKeys } from "@/server/services/api-keys";
import { loadInStore } from "@/server/session";
import { createApiKeyAction, revokeApiKeyAction, updateStoreAction } from "../actions";

export const metadata: Metadata = { title: "Settings" };

export default async function SettingsPage({ params }: PageProps<"/s/[store]/settings">) {
  const { store: slug } = await params;
  const { store, keys } = await loadInStore(slug, "store:manage", async (ctx) => ({ store: ctx.store, keys: await listApiKeys(ctx) }));
  return (
    <>
      <PageHeader title="Settings" />
      <div className="max-w-xl space-y-6">
      <Panel className="p-5">
        {store.isDemo && <div className="mb-5"><Notice>Settings can&apos;t be saved in the shared demo.</Notice></div>}
        <ActionForm action={updateStoreAction.bind(null, slug)} className="space-y-4">
          <Field name="name" label="Store name" defaultValue={store.name} maxLength={80} />
          <Field name="supportEmail" label="Support email (optional)" type="email" defaultValue={store.supportEmail ?? ""} />
          <Field name="refundWindowDays" label="Refund window in days" type="number" min={0} max={365} defaultValue={store.refundWindowDays}
            hint="Counted from payment. After it closes, only managers and owners can request a refund." />
          <SubmitButton>Save settings</SubmitButton>
        </ActionForm>
      </Panel>

      <Panel title="API keys">
        <div className="space-y-3 px-5 pt-5 text-sm">
          <p className="text-muted">A key lets another program, such as a support agent, read this store&apos;s orders. It can&apos;t reach any other store.</p>
          <dl className="grid gap-x-4 gap-y-1 sm:grid-cols-[6rem_1fr]">
            <dt className="text-muted">Address</dt><dd className="font-mono break-all">{env().APP_URL}/api</dd>
            <dt className="text-muted">Store ID</dt><dd className="font-mono break-all">{store.id}</dd>
          </dl>
        </div>
        {store.isDemo ? (
          <div className="p-5"><Notice>Keys can&apos;t be created in the shared demo. Create your own store to try them.</Notice></div>
        ) : (
          <ApiKeyForm action={createApiKeyAction.bind(null, slug)} />
        )}
        {keys.length > 0 && (
          <ul className="divide-y divide-line border-t border-line">
            {keys.map((key) => (
              <li key={key.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
                <div className="min-w-0">
                  <p className="font-medium break-words">{key.name} {key.canRecordRefunds && <Badge>can record refunds</Badge>}</p>
                  <p className="text-sm text-muted">
                    Ends in <span className="font-mono">{key.hint}</span>. {key.lastUsedAt ? <>Last used <LocalTime value={key.lastUsedAt} /></> : "Never used"}
                  </p>
                </div>
                <ActionForm action={revokeApiKeyAction.bind(null, slug, key.id)} confirm={`Revoke "${key.name}"? Anything using it stops working immediately.`}>
                  <SubmitButton variant="danger" pendingLabel="Revoking…">Revoke</SubmitButton>
                </ActionForm>
              </li>
            ))}
          </ul>
        )}
      </Panel>
      </div>
    </>
  );
}
