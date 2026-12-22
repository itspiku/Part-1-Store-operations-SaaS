import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { listAudit } from "@/server/services/audit";
import { changeOrderStatus, createOrder, getOrder } from "@/server/services/orders";
import type { RefundProvider } from "@/server/services/refund-provider";
import { approveRefund, rejectRefund, requestRefund, resumeRefund, type RefundRequest } from "@/server/services/refunds";
import { createPaidOrder, createTeam, createTestDatabase, type Team, type TestDatabase } from "./helpers";

let db: TestDatabase;
let team: Team;
beforeAll(async () => {
  db = await createTestDatabase();
  team = await createTeam(db, "Refund Store");
});
afterAll(() => db?.close());

type Member = Team["owner"];
const request = (who: Member, orderId: string, amountCents: number, extra: Partial<RefundRequest> = {}) =>
  who.run("refund:request", (ctx) =>
    requestRefund(ctx, { orderId, amountCents, items: [], reason: "Damaged", idempotencyKey: randomUUID(), ...extra }));
const load = (id: string) => team.owner.run("order:read", (ctx) => getOrder(ctx, id));

test("a refund goes from request to approval to done", async () => {
  const order = await createPaidOrder(team);
  const refund = await request(team.support, order.id, 1000);
  expect((await load(order.id)).refundableCents).toBe(1700);

  expect(await approveRefund(team.manager.run, refund.id, "OK")).toBe("succeeded");
  const after = await load(order.id);
  expect(after.order).toMatchObject({ refundedCents: 1000, refundCommittedCents: 1000 });
  expect(after.refunds[0]).toMatchObject({ status: "succeeded", decidedByName: "Refund Store Manager", decisionNote: "OK" });

  const { entries } = await team.owner.run("audit:read", (ctx) => listAudit(ctx, { entityId: refund.id }));
  expect(entries.map((e) => [e.action, e.actorType])).toEqual([
    ["refund.succeeded", "system"], ["refund.approved", "user"], ["refund.requested", "user"],
  ]);
});

test("support can request but not approve or reject", async () => {
  const order = await createPaidOrder(team);
  const refund = await request(team.support, order.id, 100);
  await expect(approveRefund(team.support.run, refund.id, null)).rejects.toMatchObject({ code: "forbidden" });
  await expect(team.support.run("refund:decide", (ctx) => rejectRefund(ctx, refund.id, "no"))).rejects.toMatchObject({ code: "forbidden" });
  expect((await load(order.id)).refunds[0].status).toBe("requested");
});

describe("money can't be refunded twice", () => {
  test("ten people asking at once for the full amount: one wins", async () => {
    const order = await createPaidOrder(team);
    const results = await Promise.allSettled(Array.from({ length: 10 }, () => request(team.support, order.id, 2700)));
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect((await load(order.id)).order.refundCommittedCents).toBe(2700);
  });

  test("approving the same refund at once pays it once", async () => {
    const order = await createPaidOrder(team);
    const refund = await request(team.support, order.id, 2700);
    let calls = 0;
    const provider: RefundProvider = { refund: async () => (calls++, { ok: true, reference: "r" }) };
    const results = await Promise.allSettled([team.owner, team.manager, team.owner].map((who) => approveRefund(who.run, refund.id, null, provider)));
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(calls).toBe(1);
    expect((await load(order.id)).order.refundedCents).toBe(2700);
  });

  test("a repeated form submission makes one refund", async () => {
    const order = await createPaidOrder(team);
    const idempotencyKey = randomUUID();
    const ids = await Promise.all([1, 2, 3].map(() => request(team.support, order.id, 500, { idempotencyKey })));
    expect(new Set(ids.map((r) => r.id)).size).toBe(1);
    expect((await load(order.id)).order.refundCommittedCents).toBe(500);
    await expect(request(team.support, order.id, 600, { idempotencyKey })).rejects.toMatchObject({ code: "conflict" });
  });

  test("several partial refunds stop at the amount paid", async () => {
    const order = await createPaidOrder(team);
    await request(team.support, order.id, 2000);
    await expect(request(team.support, order.id, 701)).rejects.toThrow("Only $7.00 is left");
    await request(team.support, order.id, 700);
  });

  test("the database refuses even if the code is wrong", async () => {
    const order = await createPaidOrder(team);
    await expect(db.admin.query("update orders set refund_committed_cents = 2701 where id = $1", [order.id])).rejects.toThrow(/check constraint/);
  });
});

test("rejecting or failing gives the money back to the order", async () => {
  const order = await createPaidOrder(team);
  const first = await request(team.support, order.id, 2700);
  await team.manager.run("refund:decide", (ctx) => rejectRefund(ctx, first.id, "Not damaged"));
  expect((await load(order.id)).refundableCents).toBe(2700);

  const second = await request(team.support, order.id, 2700);
  const declines: RefundProvider = { refund: async () => ({ ok: false, reason: "Card closed" }) };
  expect(await approveRefund(team.manager.run, second.id, null, declines)).toBe("failed");
  const after = await load(order.id);
  expect(after.refundableCents).toBe(2700);
  expect(after.order.refundedCents).toBe(0);
});

test("a refund interrupted part-way can be finished", async () => {
  const order = await createPaidOrder(team);
  const refund = await request(team.support, order.id, 900);
  const crashes: RefundProvider = { refund: async () => { throw new Error("network down"); } };
  await expect(approveRefund(team.manager.run, refund.id, null, crashes)).rejects.toThrow("network down");
  expect((await load(order.id)).refunds[0].status).toBe("processing");

  const results = await Promise.all([1, 2].map(() => resumeRefund(team.manager.run, refund.id)));
  expect(results).toEqual(["succeeded", "succeeded"]);
  expect((await load(order.id)).order.refundedCents).toBe(900);
});

test("item quantities can't be refunded beyond what was ordered", async () => {
  const order = await createPaidOrder(team);
  const [mug] = (await load(order.id)).items;
  await request(team.support, order.id, 100, { items: [{ orderItemId: mug.id, quantity: 2 }] });
  await expect(request(team.support, order.id, 100, { items: [{ orderItemId: mug.id, quantity: 1 }] })).rejects.toThrow('Only 0 of "Mug"');

  const other = await createPaidOrder(team);
  await expect(request(team.support, other.id, 100, { items: [{ orderItemId: mug.id, quantity: 1 }] })).rejects.toMatchObject({ code: "not_found" });
});

test("unpaid orders can't be refunded, and late requests need a manager", async () => {
  const unpaid = await team.owner.run("order:write", (ctx) =>
    createOrder(ctx, { customer: { name: "A", email: `${randomUUID()}@example.test`, phone: null }, items: [{ name: "Mug", sku: null, quantity: 1, unitCents: 100 }], taxCents: 0, shippingCents: 0, markPaid: false }));
  await expect(request(team.owner, unpaid.id, 50)).rejects.toMatchObject({ code: "conflict" });

  const old = await createPaidOrder(team);
  await db.admin.query("update orders set paid_at = now() - interval '31 days' where id = $1", [old.id]);
  await expect(request(team.support, old.id, 50)).rejects.toThrow("30-day refund window");
  await request(team.manager, old.id, 50);
});

test("orders follow their allowed steps", async () => {
  const order = await createPaidOrder(team);
  const move = (to: "shipped" | "delivered" | "cancelled") => team.manager.run("order:write", (ctx) => changeOrderStatus(ctx, order.id, to));
  await expect(move("delivered")).rejects.toMatchObject({ code: "conflict" });
  await move("shipped");
  await expect(move("cancelled")).rejects.toMatchObject({ code: "conflict" });
  await move("delivered");
  await expect(team.support.run("order:write", async () => null)).rejects.toMatchObject({ code: "forbidden" });
});

test("a failed change leaves no audit entry", async () => {
  const count = async () => (await db.admin.query("select count(*)::int as n from audit_log")).rows[0].n;
  const order = await createPaidOrder(team);
  const before = await count();
  await expect(team.manager.run("order:write", async (ctx) => {
    await changeOrderStatus(ctx, order.id, "shipped");
    throw new Error("later step failed");
  })).rejects.toThrow("later step failed");
  expect(await count()).toBe(before);
  expect((await load(order.id)).order.status).toBe("paid");
});
