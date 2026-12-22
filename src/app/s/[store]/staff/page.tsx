import type { Metadata } from "next";
import { ActionForm, Select, SubmitButton } from "@/components/form";
import { InviteForm } from "@/components/invite-form";
import { LocalTime } from "@/components/local-time";
import { Badge, Notice, PageHeader, Panel } from "@/components/ui";
import { manageableRoles } from "@/lib/permissions";
import { listStaff } from "@/server/services/staff";
import { loadInStore } from "@/server/session";
import { changeRoleAction, inviteStaffAction, removeMemberAction, revokeInvitationAction } from "../actions";

export const metadata: Metadata = { title: "Staff" };

export default async function StaffPage({ params }: PageProps<"/s/[store]/staff">) {
  const { store: slug } = await params;
  const { store, role, userId, staff, invited, limit, planName } = await loadInStore(slug, "staff:manage", async (ctx) => ({
    store: ctx.store, role: ctx.role, userId: ctx.actor.id, ...(await listStaff(ctx)),
  }));
  const manageable = manageableRoles(role);
  const used = staff.length + invited.length;
  return (
    <>
      <PageHeader title="Staff" description={`${used} of ${limit} places used on the ${planName} plan, counting open invitations.`} />
      <div className="space-y-6">
        <Panel title="Invite someone">
          {store.isDemo ? (
            <div className="p-5"><Notice>Staff changes are turned off in the shared demo. Create your own store to try them.</Notice></div>
          ) : (
            <InviteForm action={inviteStaffAction.bind(null, slug)} roles={manageable.filter((r) => r !== "owner")} />
          )}
        </Panel>
        {invited.length > 0 && (
          <Panel title="Open invitations">
            <ul className="divide-y divide-line">
              {invited.map((invitation) => (
                <li key={invitation.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
                  <div>
                    <p className="font-medium">{invitation.email} <Badge>{invitation.role}</Badge></p>
                    <p className="text-sm text-muted">Invited by {invitation.invitedByName}. Expires <LocalTime value={invitation.expiresAt} dateOnly /></p>
                  </div>
                  {manageable.includes(invitation.role) && (
                    <ActionForm action={revokeInvitationAction.bind(null, slug, invitation.id)}>
                      <SubmitButton variant="secondary" pendingLabel="Cancelling…">Cancel invitation</SubmitButton>
                    </ActionForm>
                  )}
                </li>
              ))}
            </ul>
          </Panel>
        )}
        <Panel title="People">
          <ul className="divide-y divide-line">
            {staff.map((member) => (
              <li key={member.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
                <div>
                  <p className="font-medium">{member.name}{member.userId === userId && <span className="font-normal text-muted"> (you)</span>}</p>
                  <p className="text-sm text-muted">{member.email}</p>
                </div>
                {!store.isDemo && manageable.includes(member.role) ? (
                  <div className="flex flex-wrap items-start gap-2">
                    {manageable.length > 1 && (
                      <ActionForm action={changeRoleAction.bind(null, slug, member.id)} className="flex flex-wrap items-start gap-2">
                        <Select key={member.role} name="role" label={`Role for ${member.name}`} hideLabel defaultValue={member.role} className="w-32">
                          <option value="owner">Owner</option><option value="manager">Manager</option><option value="support">Support</option>
                        </Select>
                        <SubmitButton variant="secondary">Save role</SubmitButton>
                      </ActionForm>
                    )}
                    <ActionForm action={removeMemberAction.bind(null, slug, member.id)} confirm={`Remove ${member.name} from ${store.name}? They lose access immediately.`}>
                      <SubmitButton variant="danger" pendingLabel="Removing…">Remove</SubmitButton>
                    </ActionForm>
                  </div>
                ) : (
                  <Badge>{member.role}</Badge>
                )}
              </li>
            ))}
          </ul>
        </Panel>
      </div>
    </>
  );
}
