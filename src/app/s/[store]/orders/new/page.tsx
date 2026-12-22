import type { Metadata } from "next";
import { NewOrderForm } from "@/components/new-order-form";
import { PageHeader } from "@/components/ui";
import { listCustomers } from "@/server/services/customers";
import { loadInStore } from "@/server/session";
import { searchParam } from "@/lib/params";
import { createOrderAction } from "../../actions";

export const metadata: Metadata = { title: "New order" };

export default async function NewOrderPage({ params, searchParams }: PageProps<"/s/[store]/orders/new">) {
  const { store: slug } = await params;
  const q = searchParam((await searchParams).customer);
  const { currency, customers } = await loadInStore(slug, "order:write", async (ctx) => ({
    currency: ctx.store.currency,
    customers: (await listCustomers(ctx, { q })).rows.map(({ id, name, email }) => ({ id, name, email })),
  }));
  return (
    <>
      <PageHeader title="New order" description="For orders taken by phone, in person or by email." />
      <NewOrderForm action={createOrderAction.bind(null, slug)} currency={currency} customers={customers} customerQuery={q} />
    </>
  );
}
