"use client";

import { useState } from "react";
import { cn } from "@/lib/cn";
import type { FormAction } from "@/lib/form-state";
import { centsToInput, formatMoney } from "@/lib/money";
import { ActionForm, Field, SubmitButton, TextArea } from "./form";
import { inputClass } from "./ui";

type Item = { id: string; name: string; unitCents: number; left: number };

export function RefundForm({ action, items, currency, refundableCents, subtotalCents, taxCents, idempotencyKey }: {
  action: FormAction;
  items: Item[];
  currency: string;
  refundableCents: number;
  subtotalCents: number;
  taxCents: number;
  idempotencyKey: string;
}) {
  // Kept from the first render: a refresh must not turn a retry into a new request.
  const [key] = useState(idempotencyKey);
  const [quantities, setQuantities] = useState<Record<string, number>>({});
  const [amount, setAmount] = useState("");

  function choose(item: Item, quantity: number) {
    const next = { ...quantities, [item.id]: quantity };
    setQuantities(next);
    // Suggest the items' price plus their share of the tax. It can be edited.
    const value = items.reduce((sum, row) => sum + (next[row.id] ?? 0) * row.unitCents, 0);
    const withTax = value + (subtotalCents ? Math.round((taxCents * value) / subtotalCents) : 0);
    setAmount(withTax ? centsToInput(Math.min(withTax, refundableCents)) : "");
  }
  const chosen = items.filter((item) => quantities[item.id]).map((item) => ({ orderItemId: item.id, quantity: quantities[item.id] }));
  const available = items.filter((item) => item.left > 0);

  return (
    <ActionForm action={action} className="p-5">
      <input type="hidden" name="idempotencyKey" value={key} />
      <input type="hidden" name="items" value={JSON.stringify(chosen)} />
      {available.length > 0 && (
        <ul className="mb-5 space-y-3">
          {available.map((item) => (
            <li key={item.id} className="flex items-center justify-between gap-4 text-sm">
              <label htmlFor={`refund-${item.id}`}>{item.name} <span className="text-muted tabular-nums">({formatMoney(item.unitCents, currency)} each)</span></label>
              <select id={`refund-${item.id}`} value={quantities[item.id] ?? 0} onChange={(event) => choose(item, Number(event.target.value))} className={cn(inputClass, "w-28 shrink-0")}>
                {Array.from({ length: Math.min(item.left, 100) + 1 }, (_, n) => <option key={n} value={n}>{n} of {item.left}</option>)}
              </select>
            </li>
          ))}
        </ul>
      )}
      <div className="grid gap-4 sm:grid-cols-[11rem_1fr]">
        <Field name="amount" label={`Amount (${currency})`} inputMode="decimal" placeholder="0.00" value={amount} onChange={(event) => setAmount(event.target.value)}
          hint={<>Up to {formatMoney(refundableCents, currency)}. <button type="button" className="text-accent underline underline-offset-4" onClick={() => setAmount(centsToInput(refundableCents))}>Use all</button></>} />
        <TextArea name="reason" label="Reason" rows={2} maxLength={1000} />
      </div>
      <p className="mt-4 mb-4 text-sm text-muted">A manager or owner approves it before anything is sent. This app simulates the payment, so no real money moves.</p>
      <SubmitButton pendingLabel="Sending…">Request refund</SubmitButton>
    </ActionForm>
  );
}
