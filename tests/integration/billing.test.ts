import { randomUUID } from "node:crypto";
import Stripe from "stripe";
import { afterAll, beforeAll, expect, test, vi } from "vitest";
import { demoAccounts } from "@/lib/demo";
import { demoStores, resetDemo } from "@/server/demo-seed";
import { handleStripeEvent, startCheckout, type StripeApi } from "@/server/services/billing";
import { createOrder, listOrders } from "@/server/services/orders";
import { createStore, getSubscription, updateStore } from "@/server/services/stores";
import { storeRunner } from "@/server/store-context";
import { createPaidOrder, createTeam, createTestDatabase, type Team, type TestDatabase } from "./helpers";

let db: TestDatabase;
beforeAll(async () => {
  Object.assign(process.env, { STRIPE_SECRET_KEY: "sk_test_x", STRIPE_WEBHOOK_SECRET: "whsec_x", STRIPE_PRO_PRICE_ID: "price_x" });
  db = await createTestDatabase();
});
afterAll(() => db?.close());

/** Stands in for Stripe. `subs` is Stripe's current state, which events only point at. */
function fakeStripe() {
  const subs = new Map<string, { customer: string; status: string }>();
  const api = {
    customers: { create: vi.fn(async () => ({ id: `cus_${randomUUID()}` })) },
    subscriptions: {
      retrieve: vi.fn(async (id: string) => ({
        id, ...subs.get(id)!, cancel_at_period_end: false, cancel_at: null, items: { data: [{ current_period_end: 1_900_000_000 }] },
      })),
    },
    checkout: { sessions: { create: vi.fn(async () => ({ url: "https://checkout.stripe.test/x" })) } },
    billingPortal: { sessions: { create: vi.fn() } },
  };
  return { subs, api: api as unknown as StripeApi, calls: api };
}
const event = (subscription: string, id = `evt_${randomUUID()}`) =>
  ({ id, type: "customer.subscription.updated", data: { object: { id: subscription } } }) as unknown as Stripe.Event;
const status = (team: Team) => team.owner.run("billing:manage", async (ctx) => (await getSubscription(ctx))?.status);

async function subscribed(name: string) {
  const team = await createTeam(db, name);
  const stripe = fakeStripe();
  await startCheckout(team.owner.run, team.owner.user.email, stripe.api);
  const { rows } = await db.admin.query("select stripe_customer_id as id from subscriptions where store_id = $1", [team.storeId]);
  const subId = `sub_${randomUUID()}`;
  stripe.subs.set(subId, { customer: rows[0].id, status: "active" });
  return { team, stripe, subId, customer: rows[0].id as string };
}

test("only owners can start a checkout", async () => {
  const team = await createTeam(db, "Checkout Store");
  await expect(startCheckout(team.manager.run, "x@example.test", fakeStripe().api)).rejects.toMatchObject({ code: "forbidden" });
});

test("a subscription turns on Pro for that store only", async () => {
  const { team, stripe, subId } = await subscribed("Pro Store");
  const other = await createTeam(db, "Other Store");
  expect(await status(team)).toBe("none");
  expect(await handleStripeEvent(event(subId), stripe.api)).toBe("applied");
  expect(await status(team)).toBe("active");
  expect(await status(other)).toBeUndefined();
  await expect(startCheckout(team.owner.run, "x@example.test", stripe.api)).rejects.toThrow("already on Pro");
});

test("repeated events are applied once, even at the same moment", async () => {
  const { team, stripe, subId } = await subscribed("Repeat Store");
  const same = event(subId);
  const results = await Promise.all([1, 2, 3, 4].map(() => handleStripeEvent(same, stripe.api)));
  expect(results.sort()).toEqual(["applied", "duplicate", "duplicate", "duplicate"]);
  const { rows } = await db.admin.query("select count(*)::int as n from audit_log where store_id = $1 and action = 'subscription.updated'", [team.storeId]);
  expect(rows[0].n).toBe(1);
});

test("a late, old event can't undo a newer state", async () => {
  const { team, stripe, subId, customer } = await subscribed("Order Store");
  const stale = event(subId);
  stripe.subs.set(subId, { customer, status: "canceled" });
  await handleStripeEvent(event(subId), stripe.api);
  await handleStripeEvent(stale, stripe.api);
  expect(await status(team)).toBe("canceled");

  // A new subscription, then a late event about the ended one.
  stripe.subs.set("sub_new_1", { customer, status: "active" });
  await handleStripeEvent(event("sub_new_1"), stripe.api);
  await handleStripeEvent(event(subId), stripe.api);
  expect(await status(team)).toBe("active");
});

test("an event that fails part-way can be retried", async () => {
  const { team, stripe, subId } = await subscribed("Retry Store");
  const same = event(subId);
  stripe.calls.subscriptions.retrieve.mockRejectedValueOnce(new Error("Stripe is down"));
  await expect(handleStripeEvent(same, stripe.api)).rejects.toThrow("Stripe is down");
  expect(await handleStripeEvent(same, stripe.api)).toBe("applied");
  expect(await status(team)).toBe("active");
});

test("the Free plan stops at 100 orders a month; Pro does not", async () => {
  const { team, stripe, subId } = await subscribed("Limit Store");
  await createPaidOrder(team);
  await db.admin.query(
    `insert into orders (store_id, number, customer_id, currency, subtotal_cents, tax_cents, shipping_cents, total_cents)
     select store_id, 5000 + n, customer_id, 'USD', 0, 0, 0, 0 from orders, generate_series(1, 98) n where store_id = $1`, [team.storeId]);
  // One place is left. Two people try at once.
  const results = await Promise.allSettled([createPaidOrder(team), createPaidOrder(team)]);
  expect(results.map((r) => r.status).sort()).toEqual(["fulfilled", "rejected"]);
  await expect(createPaidOrder(team)).rejects.toMatchObject({ code: "limit" });
  await handleStripeEvent(event(subId), stripe.api);
  await createPaidOrder(team);
});

test("the demo reset rebuilds demo stores and leaves real ones alone", async () => {
  const real = await createTeam(db, "Real Store");
  await createPaidOrder(real);
  await resetDemo("demo-password-123");
  const demo = storeRunner("demo-owner", demoStores[0].slug);
  await demo("order:write", (ctx) => createOrder(ctx, { customer: { name: "V", email: "v@example.test", phone: null }, items: [{ name: "x", sku: null, quantity: 1, unitCents: 1 }], taxCents: 0, shippingCents: 0, markPaid: true }));
  expect((await demo("order:read", (ctx) => listOrders(ctx, {}))).total).toBe(321);

  await resetDemo("demo-password-123");
  expect((await demo("order:read", (ctx) => listOrders(ctx, {}))).total).toBe(320);
  expect((await real.owner.run("order:read", (ctx) => listOrders(ctx, {}))).total).toBe(1);

  // The Free demo store must sit under its own plan limit.
  const { rows } = await db.admin.query(
    "select max(n)::int as busiest from (select count(*) n from orders where store_id = $1 group by date_trunc('month', placed_at)) m", [demoStores[1].id]);
  expect(rows[0].busiest).toBeLessThan(100);
});

test("demo visitors can't change what others rely on", async () => {
  const demo = storeRunner("demo-owner", demoStores[0].slug);
  await expect(demo("store:manage", (ctx) => updateStore(ctx, { name: "x", supportEmail: null, refundWindowDays: 1 }))).rejects.toMatchObject({ code: "demo" });
  await expect(startCheckout(demo, "x@example.test", fakeStripe().api)).rejects.toMatchObject({ code: "demo" });
  await expect(createStore({ id: "demo-owner", ...demoAccounts.owner }, { name: "Mine", currency: "USD" })).rejects.toMatchObject({ code: "demo" });
});
