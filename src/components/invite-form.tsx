"use client";

import { useState } from "react";
import type { FormState } from "@/lib/form-state";
import type { Role } from "@/lib/permissions";
import { CopyOnce } from "./copy-once";
import { ActionForm, Field, Select, SubmitButton } from "./form";

export function InviteForm({ action, roles }: { action: (state: FormState, data: FormData) => Promise<FormState & { link?: string }>; roles: Role[] }) {
  const [link, setLink] = useState<string | null>(null);
  return (
    <div className="p-5">
      <ActionForm action={async (state, data) => {
        const result = await action(state, data);
        setLink(result.link ?? null);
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
      {link && <CopyOnce key={link} label="Send them this link. It works once, for 7 days, and won't be shown again." value={link} />}
    </div>
  );
}
