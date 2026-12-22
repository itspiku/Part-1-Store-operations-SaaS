import type { Metadata } from "next";
import { ActionForm, Field, SubmitButton } from "@/components/form";
import { PageHeader, Panel } from "@/components/ui";
import { loadInStore } from "@/server/session";
import { createCustomerAction } from "../../actions";

export const metadata: Metadata = { title: "New customer" };

export default async function NewCustomerPage({ params }: PageProps<"/s/[store]/customers/new">) {
  const { store: slug } = await params;
  await loadInStore(slug, "customer:write", async () => null);
  return (
    <>
      <PageHeader title="New customer" />
      <Panel className="max-w-xl p-5">
        <ActionForm action={createCustomerAction.bind(null, slug)} className="space-y-4">
          <Field name="name" label="Name" maxLength={120} />
          <Field name="email" label="Email" type="email" />
          <Field name="phone" label="Phone (optional)" type="tel" maxLength={40} />
          <SubmitButton pendingLabel="Adding…">Add customer</SubmitButton>
        </ActionForm>
      </Panel>
    </>
  );
}
