"use client";

import { X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import type { FormAction } from "@/lib/form-state";
import { formatMoney, parseMoney } from "@/lib/money";
import { ActionForm, Field, Select, SubmitButton } from "./form";
import { buttonClass, inputClass, Panel } from "./ui";

type Line = { key: number; name: string; sku: string; quantity: string; price: string };
const blank = (key: number): Line => ({ key, name: "", sku: "", quantity: "1", price: "" });

export function NewOrderForm({ action, currency, customers, customerQuery }: {
  action: FormAction;
  currency: string;
  customers: { id: string; name: string; email: string }[];
  customerQuery?: string;
}) {
  const router = useRouter();
  const [mode, setMode] = useState<"existing" | "new">(customers.length || customerQuery ? "existing" : "new");
  const [query, setQuery] = useState(customerQuery ?? "");
  const [lines, setLines] = useState([blank(0)]);
  const [tax, setTax] = useState("");
  const [shipping, setShipping] = useState("");

  const update = (key: number, change: Partial<Line>) =>
    setLines((all) => all.map((line) => (line.key === key ? { ...line, ...change } : line)));
  const items = lines.map((line) => ({ name: line.name, sku: line.sku, quantity: Number(line.quantity), unitCents: parseMoney(line.price) }));
  const total =
    items.reduce((sum, item) => sum + (item.unitCents ?? 0) * (Number.isInteger(item.quantity) ? item.quantity : 0), 0) +
    (parseMoney(tax) ?? 0) + (parseMoney(shipping) ?? 0);
  const findCustomer = () => router.replace(`?customer=${encodeURIComponent(query)}`, { scroll: false });

  return (
    <ActionForm action={action} className="space-y-6">
      <Panel title="Customer">
        <div className="space-y-4 p-5">
          <fieldset className="flex flex-wrap gap-x-6 gap-y-2 text-sm">
            <legend className="sr-only">Customer type</legend>
            {(["existing", "new"] as const).map((value) => (
              <label key={value} className="flex min-h-8 items-center gap-2">
                <input type="radio" name="customerMode" value={value} checked={mode === value} onChange={() => setMode(value)} className="accent-accent" />
                {value === "existing" ? "Existing customer" : "New customer"}
              </label>
            ))}
          </fieldset>
          {mode === "existing" ? (
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="find-customer" className="mb-1.5 block text-sm font-medium">Find by name or email</label>
                <div className="flex gap-2">
                  <input id="find-customer" type="search" value={query} className={inputClass} onChange={(event) => setQuery(event.target.value)}
                    onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); findCustomer(); } }} />
                  <button type="button" onClick={findCustomer} className={buttonClass("secondary")}>Find</button>
                </div>
              </div>
              <Select name="customerId" label="Customer" key={customerQuery ?? ""} defaultValue={customers.length === 1 ? customers[0].id : ""}
                hint={customers.length === 0 ? "Nobody matches that search." : undefined}>
                <option value="">Choose a customer</option>
                {customers.map((customer) => <option key={customer.id} value={customer.id}>{customer.name} ({customer.email})</option>)}
              </Select>
            </div>
          ) : (
            <div className="grid gap-4 sm:grid-cols-3">
              <Field name="name" label="Name" />
              <Field name="email" label="Email" type="email" />
              <Field name="phone" label="Phone (optional)" type="tel" />
            </div>
          )}
        </div>
      </Panel>

      <Panel title="Items">
        <div className="space-y-4 p-5">
          <input type="hidden" name="items" value={JSON.stringify(items)} />
          {lines.map((line, index) => (
            <fieldset key={line.key} className="grid grid-cols-[1fr_1fr_auto] items-end gap-3 border-b border-line pb-4 sm:grid-cols-[1fr_9rem_5.5rem_8rem_auto] sm:border-0 sm:pb-0">
              <legend className="sr-only">Item {index + 1}</legend>
              <label className="col-span-3 text-sm font-medium sm:col-span-1">Item
                <input value={line.name} maxLength={160} onChange={(event) => update(line.key, { name: event.target.value })} className={`${inputClass} mt-1.5 font-normal`} />
              </label>
              <label className="col-span-3 text-sm font-medium sm:col-span-1">SKU (optional)
                <input value={line.sku} maxLength={60} onChange={(event) => update(line.key, { sku: event.target.value })} className={`${inputClass} mt-1.5 font-normal`} />
              </label>
              <label className="text-sm font-medium">Quantity
                <input value={line.quantity} type="number" min={1} step={1} onChange={(event) => update(line.key, { quantity: event.target.value })} className={`${inputClass} mt-1.5 font-normal`} />
              </label>
              <label className="text-sm font-medium">Price each
                <input value={line.price} inputMode="decimal" placeholder="0.00" onChange={(event) => update(line.key, { price: event.target.value })} className={`${inputClass} mt-1.5 text-right font-normal tabular-nums`} />
              </label>
              <button type="button" aria-label={`Remove item ${index + 1}`} disabled={lines.length === 1} className={buttonClass("quiet", "px-2.5")}
                onClick={() => setLines((all) => all.filter((other) => other.key !== line.key))}>
                <X className="size-4" aria-hidden="true" />
              </button>
            </fieldset>
          ))}
          <button type="button" className={buttonClass("secondary")} onClick={() => setLines((all) => [...all, blank(all[all.length - 1].key + 1)])}>Add item</button>
        </div>
      </Panel>

      <Panel title="Payment">
        <div className="grid items-start gap-4 p-5 sm:grid-cols-3">
          <Field name="tax" label="Tax" inputMode="decimal" placeholder="0.00" value={tax} onChange={(event) => setTax(event.target.value)} />
          <Field name="shipping" label="Shipping" inputMode="decimal" placeholder="0.00" value={shipping} onChange={(event) => setShipping(event.target.value)} />
          <div className="sm:text-right">
            <p className="text-sm font-medium">Total</p>
            <p className="mt-1.5 text-2xl font-semibold tabular-nums" aria-live="polite">{formatMoney(total, currency)}</p>
          </div>
          <label className="flex min-h-10 items-center gap-2 text-sm sm:col-span-3">
            <input type="checkbox" name="markPaid" className="size-4 accent-accent" /> The customer has already paid
          </label>
        </div>
      </Panel>
      <SubmitButton pendingLabel="Creating…">Create order</SubmitButton>
    </ActionForm>
  );
}
