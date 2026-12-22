import { signInDemoAction } from "@/app/actions";
import { ActionForm, SubmitButton } from "./form";

const roles = [
  { role: "owner", label: "Enter as owner", detail: "Everything, across two stores" },
  { role: "manager", label: "Enter as manager", detail: "Orders, staff and refund approvals" },
  { role: "support", label: "Enter as support", detail: "Look up orders, request refunds" },
];

export function DemoButtons() {
  return (
    <ul className="divide-y divide-line">
      {roles.map(({ role, label, detail }) => (
        <li key={role} className="py-4 first:pt-0 last:pb-0">
          <ActionForm action={signInDemoAction} className="space-y-2">
            <input type="hidden" name="role" value={role} />
            <SubmitButton variant={role === "owner" ? "primary" : "secondary"} pendingLabel="Opening…" className="w-full">{label}</SubmitButton>
            <p className="text-sm text-muted">{detail}</p>
          </ActionForm>
        </li>
      ))}
    </ul>
  );
}
