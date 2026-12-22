import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, expect, test } from "vitest";
import type { Role } from "@/lib/permissions";
import { acceptInvitation, changeRole, inviteStaff, listStaff, peekInvitation, removeMember, revokeInvitation } from "@/server/services/staff";
import { addMember, createTeam, createTestDatabase, createUser, type Team, type TestDatabase } from "./helpers";

let db: TestDatabase;
let team: Team;
beforeAll(async () => void (db = await createTestDatabase()));
beforeEach(async () => {
  team = await createTeam(db, `Staff ${randomUUID().slice(0, 6)}`);
  await db.admin.query("insert into subscriptions (store_id, stripe_customer_id, status) values ($1, $2, 'active')", [team.storeId, `cus_${team.slug}`]);
});
afterAll(() => db?.close());

type Member = Team["owner"];
const invite = (who: Member, email: string, role: "manager" | "support" = "support") =>
  who.run("staff:manage", (ctx) => inviteStaff(ctx, { email, role }));
const memberId = async (member: Member) => {
  const { staff } = await team.owner.run("staff:manage", listStaff);
  return staff.find((s) => s.userId === member.user.id)!.id;
};
const setRole = async (who: Member, target: Member, role: Role) => {
  const id = await memberId(target);
  return who.run("staff:manage", (ctx) => changeRole(ctx, id, role));
};

test("an invited person joins with the invited role, once", async () => {
  const guest = await createUser(db, "Guest");
  const { token } = await invite(team.owner, guest.email, "manager");
  expect(await peekInvitation(token)).toMatchObject({ role: "manager", email: guest.email });
  expect(await acceptInvitation(guest, token)).toEqual({ slug: team.slug });
  await expect(acceptInvitation(guest, token)).rejects.toMatchObject({ code: "not_found" });
  const { staff } = await team.owner.run("staff:manage", listStaff);
  expect(staff.find((s) => s.userId === guest.id)?.role).toBe("manager");
});

test("an invitation works only for the right person, while it is open", async () => {
  const guest = await createUser(db, "Guest");
  const stranger = await createUser(db, "Stranger");
  const { token } = await invite(team.owner, guest.email);
  await expect(acceptInvitation(stranger, token)).rejects.toMatchObject({ code: "forbidden" });
  await expect(peekInvitation("made-up")).rejects.toMatchObject({ code: "not_found" });

  const replacement = await invite(team.owner, guest.email);
  await expect(peekInvitation(token)).rejects.toMatchObject({ code: "not_found" });
  const { invited } = await team.owner.run("staff:manage", listStaff);
  await team.owner.run("staff:manage", (ctx) => revokeInvitation(ctx, invited[0].id));
  await expect(acceptInvitation(guest, replacement.token)).rejects.toMatchObject({ code: "not_found" });

  const expired = await invite(team.owner, guest.email);
  await db.admin.query("update invitations set expires_at = now() - interval '1 minute' where store_id = $1 and revoked_at is null", [team.storeId]);
  await expect(acceptInvitation(guest, expired.token)).rejects.toMatchObject({ code: "not_found" });
});

test("the raw invitation token is never stored", async () => {
  const { token } = await invite(team.owner, "x@example.test");
  const { rows } = await db.admin.query("select row_to_json(i)::text as row from invitations i where store_id = $1", [team.storeId]);
  expect(rows[0].row).not.toContain(token);
});

test("managers handle support staff only", async () => {
  const { manager, support, owner } = team;
  await invite(manager, "s@example.test", "support");
  await expect(invite(manager, "m@example.test", "manager")).rejects.toMatchObject({ code: "forbidden" });
  await expect(setRole(manager, support, "manager")).rejects.toMatchObject({ code: "forbidden" });
  await expect(setRole(manager, manager, "owner")).rejects.toMatchObject({ code: "forbidden" });
  await expect(setRole(manager, owner, "support")).rejects.toMatchObject({ code: "forbidden" });
  await expect(support.run("staff:manage", listStaff)).rejects.toMatchObject({ code: "forbidden" });
});

test("a store always keeps an owner, even if two leave at once", async () => {
  await expect(setRole(team.owner, team.owner, "support")).rejects.toThrow("at least one owner");
  const second = await addMember(db, team.slug, "Second Owner", "owner");
  const results = await Promise.allSettled([setRole(team.owner, team.owner, "support"), setRole(second, second, "support")]);
  expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
  const { rows } = await db.admin.query("select count(*)::int as n from members where store_id = $1 and role = 'owner'", [team.storeId]);
  expect(rows[0].n).toBe(1);
});

test("removed staff lose access straight away", async () => {
  const id = await memberId(team.support);
  await team.manager.run("staff:manage", (ctx) => removeMember(ctx, id));
  await expect(team.support.run("order:read", async () => null)).rejects.toMatchObject({ code: "not_found" });
});

test("the Free plan's staff limit counts open invitations", async () => {
  await db.admin.query("update subscriptions set status = 'canceled' where store_id = $1", [team.storeId]);
  await expect(invite(team.owner, "extra@example.test")).rejects.toMatchObject({ code: "limit" });
});
