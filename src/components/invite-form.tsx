"use client";

import { useState } from "react";
import type { FormState } from "@/lib/form-state";
import type { Role } from "@/lib/permissions";
import { ActionForm, Field, Select, SubmitButton } from "./form";
import { buttonClass, inputClass } from "./ui";

export function InviteForm({ action, roles }: { action: (state: FormState, data: FormData) => Promise<FormState & { link?: string }>; roles: Role[] }) {
  const [link, setLink] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  return (
    <div className="p-5">
      <ActionForm action={async (state, data) => {
        const result = await action(state, data);
        setLink(result.link ?? null);
        setCopied(false);
        return result;
      }}>
        <div className="grid items-start gap-4 sm:grid-cols-[1fr_10rem_auto]">
          <Field name="email" label="Email" type="email" />
          <Select name="role" label="Role" defaultValue="support">
            {roles.map((role) => <option key={role} value={role} className="capitalize">{role === "manager" ? "Manager" : "Support"}</option>)}
          </Select>
          <SubmitButton className="sm:mt-[1.6rem]" pendingLabel="Creating…">Create invitation</SubmitButton>
        </div>
      </ActionForm>
      {link && (
        <div className="mt-5 border-t border-line pt-4">
          <label htmlFor="invite-link" className="mb-1.5 block text-sm font-medium">Send them this link. It works once, for 7 days, and won&apos;t be shown again.</label>
          <div className="flex gap-2">
            <input id="invite-link" readOnly value={link} className={`${inputClass} font-mono text-sm`} onFocus={(event) => event.target.select()} />
            <button type="button" className={buttonClass("secondary")} onClick={async () => { await navigator.clipboard.writeText(link); setCopied(true); }}>
              {copied ? "Copied" : "Copy"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
