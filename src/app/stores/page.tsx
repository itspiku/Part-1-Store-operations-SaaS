import type { Metadata } from "next";
import Link from "next/link";
import { createStoreAction } from "@/app/actions";
import { SignOutButton } from "@/components/auth-form";
import { ActionForm, Field, Select, SubmitButton } from "@/components/form";
import { Badge, ButtonLink, Logo, Panel } from "@/components/ui";
import { isDemoEmail } from "@/lib/demo";
import { listMyStores } from "@/server/services/stores";
import { requireUser } from "@/server/session";

export const metadata: Metadata = { title: "Your stores" };

export default async function StoresPage() {
  const user = await requireUser();
  const stores = await listMyStores(user.id);
  return (
    <main className="mx-auto max-w-2xl px-5 py-10">
      <div className="mb-10 flex items-center justify-between gap-4">
        <Link href="/"><Logo /></Link>
        <div className="flex items-center gap-1 text-sm">
          <ButtonLink variant="quiet" href="/account">Account</ButtonLink>
          <SignOutButton className="px-3 font-medium underline-offset-4 hover:underline" />
        </div>
      </div>
      <h1 className="mb-6 text-2xl font-semibold tracking-tight">{stores.length ? "Your stores" : `Welcome, ${user.name}`}</h1>
      {stores.length > 0 && (
        <Panel className="mb-8">
          <ul className="divide-y divide-line">
            {stores.map((store) => (
              <li key={store.slug}>
                <Link href={`/s/${store.slug}`} className="flex items-center justify-between gap-4 px-5 py-4 hover:bg-sunken">
                  <span className="font-medium">{store.name}</span>
                  <Badge>{store.role}</Badge>
                </Link>
              </li>
            ))}
          </ul>
        </Panel>
      )}
      {!isDemoEmail(user.email) && (
        <Panel title={stores.length ? "Add another store" : "Create your first store"}>
          <ActionForm action={createStoreAction} className="p-5">
            <div className="grid gap-4 sm:grid-cols-[1fr_10rem]">
              <Field name="name" label="Store name" maxLength={80} />
              <Select name="currency" label="Currency" defaultValue="USD">
                {["USD", "EUR", "GBP", "INR", "NPR", "AUD", "CAD"].map((code) => <option key={code}>{code}</option>)}
              </Select>
            </div>
            <p className="mt-3 mb-4 text-sm text-muted">The currency can&apos;t be changed later.</p>
            <SubmitButton pendingLabel="Creating…">Create store</SubmitButton>
          </ActionForm>
        </Panel>
      )}
    </main>
  );
}
