"use client";

import { useState } from "react";
import type { FormState } from "@/lib/form-state";
import { CopyOnce } from "./copy-once";
import { ActionForm, Field, SubmitButton } from "./form";

export function ApiKeyForm({ action }: { action: (state: FormState, data: FormData) => Promise<FormState & { key?: string }> }) {
  const [key, setKey] = useState<string | null>(null);
  return (
    <div className="p-5">
      <ActionForm action={async (state, data) => {
        const result = await action(state, data);
        setKey(result.key ?? null);
        return result;
      }} className="space-y-4">
        <Field name="name" label="Name" maxLength={60} placeholder="Support agent" hint="Shown in the activity log for everything done with this key." />
        <label className="flex min-h-10 items-center gap-2 text-sm">
          <input type="checkbox" name="canRecordRefunds" className="size-4 accent-accent" /> Can record refunds it has paid
        </label>
        <SubmitButton pendingLabel="Creating…">Create key</SubmitButton>
      </ActionForm>
      {key && <CopyOnce key={key} label="Copy this key now. It won't be shown again." value={key} />}
    </div>
  );
}
