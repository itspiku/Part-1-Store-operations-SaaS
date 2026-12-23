import { and, asc, count, desc, eq, gt, isNull, ne } from "drizzle-orm";
import { manageableRoles, type Role } from "@/lib/permissions";
import { planForStatus, plans } from "@/lib/plans";
import { tenantDb, type Tx } from "../db/client";
import { invitations, members, stores } from "../db/schema";
import { AppError, notFound } from "../errors";
import { blockInDemo, setLocal, type StoreContext } from "../store-context";
import { hashToken, newToken } from "../tokens";
import { audit } from "./audit";
import { getSubscription, lockStore, type SignedInUser } from "./stores";

const INVITE_DAYS = 7;
/** Invitations are emailed to any address given, so a store can't send them without end. */
const INVITES_PER_DAY = 20;

const openInvitation = () =>
  and(isNull(invitations.acceptedAt), isNull(invitations.revokedAt), gt(invitations.expiresAt, new Date()));

export async function listStaff(ctx: StoreContext) {
  const staff = await ctx.tx
    .select({ id: members.id, userId: members.userId, name: members.name, email: members.email, role: members.role, createdAt: members.createdAt })
    .from(members)
    .where(eq(members.storeId, ctx.store.id))
    .orderBy(asc(members.role), asc(members.name));
  const invited = await ctx.tx
    .select({ id: invitations.id, email: invitations.email, role: invitations.role, invitedByName: invitations.invitedByName, expiresAt: invitations.expiresAt })
    .from(invitations)
    .where(and(eq(invitations.storeId, ctx.store.id), openInvitation()))
    .orderBy(desc(invitations.createdAt));
  const plan = plans[planForStatus((await getSubscription(ctx))?.status)];
  return { staff, invited, limit: plan.staff, planName: plan.name };
}

function requireManageable(ctx: StoreContext, role: Role) {
  if (!manageableRoles(ctx.role).includes(role)) {
    throw new AppError("forbidden", `Your role does not allow managing ${role === "owner" ? "owners" : `${role} staff`}.`);
  }
}

/** Returns the invitation token. It is shown once; only its hash is stored. */
export async function inviteStaff(ctx: StoreContext, input: { email: string; role: "manager" | "support" }) {
  blockInDemo(ctx);
  requireManageable(ctx, input.role);
  await lockStore(ctx);

  const { staff, invited, limit, planName } = await listStaff(ctx);
  if (staff.some((member) => member.email.toLowerCase() === input.email)) {
    throw new AppError("conflict", "This person already works in this store.");
  }
  // Inviting the same address again replaces the old link.
  const others = invited.filter((invitation) => invitation.email !== input.email);
  if (staff.length + others.length >= limit) {
    throw new AppError("limit", `The ${planName} plan includes ${limit} staff, counting open invitations.`);
  }
  const [{ recent }] = await ctx.tx
    .select({ recent: count() })
    .from(invitations)
    .where(and(eq(invitations.storeId, ctx.store.id), gt(invitations.createdAt, new Date(Date.now() - 24 * 60 * 60 * 1000))));
  if (recent >= INVITES_PER_DAY) {
    throw new AppError("limit", `A store can create ${INVITES_PER_DAY} invitations a day. Try again tomorrow.`);
  }
  await ctx.tx
    .update(invitations)
    .set({ revokedAt: new Date() })
    .where(
      and(
        eq(invitations.storeId, ctx.store.id),
        eq(invitations.email, input.email),
        isNull(invitations.acceptedAt),
        isNull(invitations.revokedAt),
      ),
    );

  const token = newToken();
  const [invitation] = await ctx.tx
    .insert(invitations)
    .values({
      storeId: ctx.store.id,
      email: input.email,
      role: input.role,
      tokenHash: hashToken(token),
      invitedBy: ctx.actor.id,
      invitedByName: ctx.actor.name,
      expiresAt: new Date(Date.now() + INVITE_DAYS * 24 * 60 * 60 * 1000),
    })
    .returning({ id: invitations.id });
  await audit(ctx, {
    action: "invitation.created",
    entity: { type: "invitation", id: invitation.id, label: input.email },
    after: { role: input.role },
  });
  return { token };
}

export async function revokeInvitation(ctx: StoreContext, id: string) {
  const where = and(eq(invitations.storeId, ctx.store.id), eq(invitations.id, id), openInvitation());
  const [invitation] = await ctx.tx.select().from(invitations).where(where).for("update");
  if (!invitation) throw notFound("Invitation");
  requireManageable(ctx, invitation.role);
  await ctx.tx.update(invitations).set({ revokedAt: new Date() }).where(where);
  await audit(ctx, {
    action: "invitation.revoked",
    entity: { type: "invitation", id, label: invitation.email },
  });
}

async function lockMember(ctx: StoreContext, id: string) {
  // The store lock makes the owner count below reliable.
  await lockStore(ctx);
  const [member] = await ctx.tx
    .select()
    .from(members)
    .where(and(eq(members.storeId, ctx.store.id), eq(members.id, id)));
  if (!member) throw notFound("Staff member");
  requireManageable(ctx, member.role);
  return member;
}

async function requireAnotherOwner(ctx: StoreContext, memberId: string) {
  const [{ owners }] = await ctx.tx
    .select({ owners: count() })
    .from(members)
    .where(and(eq(members.storeId, ctx.store.id), eq(members.role, "owner"), ne(members.id, memberId)));
  if (owners === 0) throw new AppError("conflict", "A store needs at least one owner.");
}

export async function changeRole(ctx: StoreContext, memberId: string, role: Role) {
  blockInDemo(ctx);
  const member = await lockMember(ctx, memberId);
  requireManageable(ctx, role);
  if (member.role === role) return;
  if (member.role === "owner") await requireAnotherOwner(ctx, memberId);
  await ctx.tx
    .update(members)
    .set({ role })
    .where(and(eq(members.storeId, ctx.store.id), eq(members.id, memberId)));
  await audit(ctx, {
    action: "member.role_changed",
    entity: { type: "member", id: memberId, label: member.name },
    before: { role: member.role },
    after: { role },
  });
}

export async function removeMember(ctx: StoreContext, memberId: string) {
  blockInDemo(ctx);
  const member = await lockMember(ctx, memberId);
  if (member.role === "owner") await requireAnotherOwner(ctx, memberId);
  await ctx.tx.delete(members).where(and(eq(members.storeId, ctx.store.id), eq(members.id, memberId)));
  await audit(ctx, {
    action: "member.removed",
    entity: { type: "member", id: memberId, label: member.name },
    before: { email: member.email, role: member.role },
  });
}

async function findInvitation(tx: Tx, token: string) {
  await setLocal(tx, "app.invite_token_hash", hashToken(token));
  const [invitation] = await tx
    .select()
    .from(invitations)
    .where(and(eq(invitations.tokenHash, hashToken(token)), openInvitation()));
  if (!invitation) {
    throw new AppError("not_found", "This invitation has expired or was already used. Ask for a new link.");
  }
  await setLocal(tx, "app.store_id", invitation.storeId);
  const [store] = await tx.select().from(stores).where(eq(stores.id, invitation.storeId));
  return { invitation, store };
}

/** What an invited person sees before accepting. */
export async function peekInvitation(token: string) {
  return tenantDb().transaction(async (tx) => {
    const { invitation, store } = await findInvitation(tx, token);
    return { storeName: store.name, role: invitation.role, email: invitation.email, invitedByName: invitation.invitedByName };
  });
}

export async function acceptInvitation(user: SignedInUser, token: string) {
  return tenantDb().transaction(async (tx) => {
    const { invitation, store } = await findInvitation(tx, token);
    if (invitation.email !== user.email.toLowerCase()) {
      throw new AppError("forbidden", `This invitation is for ${invitation.email}. Sign in with that address.`);
    }
    const ctx: StoreContext = {
      tx,
      store,
      role: invitation.role,
      actor: { type: "user", id: user.id, name: user.name },
    };
    await lockStore(ctx);
    // Re-check under the lock: two tabs may accept at once, or it may just have been revoked.
    const [claimed] = await tx
      .update(invitations)
      .set({ acceptedAt: new Date() })
      .where(and(eq(invitations.storeId, store.id), eq(invitations.id, invitation.id), openInvitation()))
      .returning({ id: invitations.id });
    if (!claimed) throw new AppError("conflict", "This invitation was already used.");

    // The plan may have dropped to Free since the invitation was sent.
    const plan = plans[planForStatus((await getSubscription(ctx))?.status)];
    const [{ current }] = await tx.select({ current: count() }).from(members).where(eq(members.storeId, store.id));
    if (current >= plan.staff) {
      throw new AppError("limit", `${store.name} has reached its staff limit. Ask the owner to upgrade.`);
    }
    const [member] = await tx
      .insert(members)
      .values({ storeId: store.id, userId: user.id, role: invitation.role, name: user.name, email: user.email })
      .onConflictDoNothing()
      .returning({ id: members.id });
    if (!member) throw new AppError("conflict", "You already work in this store.");
    await audit(ctx, {
      action: "member.joined",
      entity: { type: "member", id: member.id, label: user.name },
      after: { role: invitation.role, email: user.email },
    });
    return { slug: store.slug };
  });
}
