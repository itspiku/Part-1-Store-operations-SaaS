// Rebuilds the two shared demo stores. Runs as app_system, whose policies only
// reach stores marked is_demo, so this can never touch a real store.
import { randomUUID } from "node:crypto";
import { hashPassword } from "better-auth/crypto";
import { eq, inArray, sql } from "drizzle-orm";
import { demoAccounts, type DemoRole } from "@/lib/demo";
import { systemDb, type Tx } from "./db/client";
import { account, auditLog, customers, members, orderItems, orders, refundItems, refunds, stores, subscriptions, user } from "./db/schema";

const DAY = 24 * 60 * 60 * 1000;

type Product = [name: string, sku: string, cents: number];
type DemoStore = {
  id: string;
  slug: string;
  name: string;
  pro: boolean;
  roles: DemoRole[];
  orders: number;
  customers: number;
  /** Days of history. The Free store's is longer so it stays under 100 orders a month. */
  days: number;
  products: Product[];
};

// Fixed ids, so a visitor's open tab still works after a reset.
export const demoStores: DemoStore[] = [
  {
    id: "00000000-0000-4000-8000-00000000d001",
    slug: "northwind-coffee",
    name: "Northwind Coffee",
    pro: true,
    roles: ["owner", "manager", "support"],
    orders: 320,
    customers: 120,
    days: 120,
    products: [
      ["Ethiopia Yirgacheffe, 340 g", "COF-ETH-340", 1850],
      ["House Espresso, 1 kg", "COF-ESP-1K", 3900],
      ["Decaf Colombia, 340 g", "COF-DEC-340", 1750],
      ["Pour-over dripper", "BRW-DRP-01", 2400],
      ["Paper filters, 100 pack", "BRW-FLT-100", 650],
      ["Gooseneck kettle", "BRW-KTL-09", 7900],
      ["Burr hand grinder", "BRW-GRD-02", 6800],
      ["Stoneware mug", "MUG-STN-01", 1600],
    ],
  },
  {
    id: "00000000-0000-4000-8000-00000000d002",
    slug: "harbor-books",
    name: "Harbor Books",
    pro: false,
    roles: ["owner", "support"],
    orders: 300,
    customers: 120,
    days: 240,
    products: [
      ["The Lighthouse Year (hardcover)", "BK-LHY-HC", 2799],
      ["A Field Guide to Tides", "BK-FGT-PB", 1899],
      ["Small Boats, Long Winters", "BK-SBL-PB", 1650],
      ["Letters from the Quay", "BK-LFQ-HC", 2450],
      ["Canvas tote", "GF-TOT-01", 1800],
      ["Reading light", "GF-LGT-02", 2200],
      ["Dotted notebook, A5", "GF-NTB-A5", 1250],
    ],
  },
];

const firstNames = ["Amara", "Ben", "Chloe", "Dmitri", "Elena", "Farid", "Grace", "Hugo", "Ines", "Jonah", "Keiko", "Liam", "Mina", "Noor", "Oscar", "Paula", "Quinn", "Rosa", "Sam", "Tara", "Umar", "Vera", "Wes", "Yara"];
const lastNames = ["Abbott", "Brandt", "Castillo", "Dorsey", "Eklund", "Fontaine", "Gallo", "Hassan", "Ibarra", "Jensen", "Kaur", "Lindqvist", "Moreau", "Novak", "Okafor", "Petrov", "Rahman", "Silva", "Tanaka", "Whitaker"];
const reasons = ["Arrived damaged", "Wrong item in the box", "Customer changed their mind", "Parcel lost in transit", "Ordered twice by mistake", "Item missing from parcel"];

/** Small seeded generator, so every reset produces the same data. */
function random(seed: number) {
  let state = seed;
  const next = () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    chance: (p: number) => next() < p,
    int: (min: number, max: number) => min + Math.floor(next() * (max - min + 1)),
    pick: <T>(list: readonly T[]): T => list[Math.floor(next() * list.length)],
  };
}

export async function resetDemo(password: string, now = new Date()) {
  const passwordHash = await hashPassword(password);
  await systemDb().transaction(async (tx) => {
    // One reset at a time.
    await tx.execute(sql`select pg_advisory_xact_lock(727002)`);
    const userIds = await ensureUsers(tx, passwordHash);
    await tx.delete(stores).where(inArray(stores.id, demoStores.map((store) => store.id)));
    for (const [index, store] of demoStores.entries()) await fillStore(tx, store, userIds, index + 1, now);
  });
}

/** Makes the demo logins match the current password, leaving the demo stores as they are. */
export async function syncDemoPassword(password: string) {
  const passwordHash = await hashPassword(password);
  await systemDb().transaction((tx) => ensureUsers(tx, passwordHash));
}

async function ensureUsers(tx: Tx, passwordHash: string) {
  const ids = {} as Record<DemoRole, string>;
  for (const [role, { email, name }] of Object.entries(demoAccounts) as [DemoRole, { email: string; name: string }][]) {
    const [existing] = await tx.select({ id: user.id }).from(user).where(eq(user.email, email));
    const id = existing?.id ?? `demo-${role}`;
    if (existing) {
      await tx.update(account).set({ password: passwordHash }).where(eq(account.userId, id));
    } else {
      await tx.insert(user).values({ id, email, name, emailVerified: true });
      await tx.insert(account).values({ id: `demo-account-${role}`, accountId: id, providerId: "credential", userId: id, password: passwordHash });
    }
    ids[role] = id;
  }
  return ids;
}

async function fillStore(tx: Tx, demo: DemoStore, userIds: Record<DemoRole, string>, seed: number, now: Date) {
  const rnd = random(seed);
  const storeId = demo.id;
  const ago = (days: number) => new Date(now.getTime() - days * DAY);
  const person = (role: DemoRole) => ({ id: userIds[role], name: demoAccounts[role].name });

  await tx.insert(stores).values({
    id: storeId,
    slug: demo.slug,
    name: demo.name,
    currency: "USD",
    supportEmail: `help@${demo.slug}.example`,
    nextOrderNumber: 1001 + demo.orders,
    isDemo: true,
    createdAt: ago(demo.days + 5),
  });
  await tx.insert(members).values(
    demo.roles.map((role) => ({ storeId, userId: userIds[role], role, name: demoAccounts[role].name, email: demoAccounts[role].email, createdAt: ago(demo.days) })),
  );
  if (demo.pro) {
    await tx.insert(subscriptions).values({ storeId, stripeCustomerId: `demo_${demo.slug}`, status: "active", currentPeriodEnd: new Date(now.getTime() + 18 * DAY) });
  }

  const customerRows = Array.from({ length: demo.customers }, (_, i) => {
    const first = firstNames[i % firstNames.length];
    const last = lastNames[(i * 7 + Math.floor(i / firstNames.length)) % lastNames.length];
    return {
      id: randomUUID(),
      storeId,
      name: `${first} ${last}`,
      email: `${first}.${last}${i}@mail.example`.toLowerCase(),
      phone: rnd.chance(0.6) ? `+1 555 01${String(rnd.int(0, 99)).padStart(2, "0")}` : null,
      notes: rnd.chance(0.1) ? rnd.pick(["Prefers email over phone.", "Leave parcels with the neighbour.", "Wholesale enquiry in progress."]) : "",
      createdAt: ago(demo.days),
    };
  });
  await tx.insert(customers).values(customerRows);

  const orderRows: (typeof orders.$inferInsert & { id: string; number: number; paidCents: number })[] = [];
  const itemRows: (typeof orderItems.$inferInsert & { id: string })[] = [];
  const refundRows: (typeof refunds.$inferInsert)[] = [];
  const refundItemRows: (typeof refundItems.$inferInsert)[] = [];
  const auditRows: (typeof auditLog.$inferInsert & { createdAt: Date })[] = [];

  for (let i = 0; i < demo.orders; i++) {
    const age = demo.days * (1 - (i + 0.5) / demo.orders);
    const placedAt = ago(age);
    const orderId = randomUUID();
    const number = 1001 + i;
    const lines = Array.from({ length: rnd.int(1, 3) }, (_, position) => {
      const [name, sku, unitCents] = demo.products[(i * 3 + position * 2 + rnd.int(0, 1)) % demo.products.length];
      return { id: randomUUID(), storeId, orderId, position, name, sku, unitCents, quantity: rnd.int(1, 3) };
    });
    const subtotalCents = lines.reduce((sum, line) => sum + line.quantity * line.unitCents, 0);
    const taxCents = Math.round(subtotalCents * 0.08);
    const shippingCents = subtotalCents > 6000 ? 0 : 595;
    const totalCents = subtotalCents + taxCents + shippingCents;

    const status = age < 1.5 ? rnd.pick(["pending", "paid", "paid"] as const)
      : age < 4 ? rnd.pick(["paid", "shipped", "shipped"] as const)
      : rnd.chance(0.03) ? "cancelled" : "delivered";
    const paid = status !== "pending" && status !== "cancelled";
    const after = (days: number) => new Date(Math.min(placedAt.getTime() + days * DAY, now.getTime()));
    const paidAt = after(0.02);

    let committed = 0;
    let refunded = 0;
    if (paid && (status === "delivered" || status === "shipped") && (rnd.chance(0.07) || (age > 2 && age < 9 && rnd.chance(0.25)))) {
      const line = rnd.pick(lines);
      const amountCents = Math.round(line.unitCents * 1.08);
      const requestedAt = after(age > 9 ? 5 : age * 0.6);
      const outcome = age < 9 ? "requested" : rnd.chance(0.15) ? "rejected" : "succeeded";
      const requester = person("support");
      const decider = person(demo.roles.includes("manager") ? "manager" : "owner");
      const refundId = randomUUID();
      const decided = outcome !== "requested";
      const decidedAt = new Date(Math.min(requestedAt.getTime() + 0.3 * DAY, now.getTime()));
      const reason = rnd.pick(reasons);
      refundRows.push({
        id: refundId, storeId, orderId, amountCents, status: outcome, reason,
        idempotencyKey: `demo-${number}`,
        requestedBy: requester.id, requestedByName: requester.name, createdAt: requestedAt,
        ...(decided && { decidedBy: decider.id, decidedByName: decider.name, decidedAt }),
        ...(outcome === "rejected" && { decisionNote: "Outside our returns policy." }),
        ...(outcome === "succeeded" && { completedAt: decidedAt, providerRef: `sim_demo${number}` }),
      });
      refundItemRows.push({ storeId, refundId, orderId, orderItemId: line.id, quantity: 1 });
      if (outcome !== "rejected") committed = amountCents;
      if (outcome === "succeeded") refunded = amountCents;
      const entity = { storeId, entityType: "refund", entityId: refundId, entityLabel: `refund on #${number}` };
      auditRows.push({ ...entity, actorType: "user", actorId: requester.id, actorName: requester.name, action: "refund.requested", after: { amountCents, reason }, createdAt: requestedAt });
      if (outcome === "rejected") {
        auditRows.push({ ...entity, actorType: "user", actorId: decider.id, actorName: decider.name, action: "refund.rejected", before: { status: "requested" }, after: { status: "rejected", note: "Outside our returns policy." }, createdAt: decidedAt });
      } else if (outcome === "succeeded") {
        auditRows.push(
          { ...entity, actorType: "user", actorId: decider.id, actorName: decider.name, action: "refund.approved", before: { status: "requested" }, after: { status: "processing", amountCents }, createdAt: decidedAt },
          { ...entity, actorType: "system", actorName: "Payment provider", action: "refund.succeeded", before: { status: "processing" }, after: { status: "succeeded", amountCents, reference: `sim_demo${number}` }, createdAt: new Date(decidedAt.getTime() + 1000) },
        );
      }
    }

    orderRows.push({
      id: orderId, storeId, number, customerId: rnd.pick(customerRows).id, status, currency: "USD",
      subtotalCents, taxCents, shippingCents, totalCents,
      paidCents: paid ? totalCents : 0, refundCommittedCents: committed, refundedCents: refunded, placedAt,
      paidAt: paid ? paidAt : null,
      shippedAt: status === "shipped" || status === "delivered" ? after(1) : null,
      deliveredAt: status === "delivered" ? after(3.5) : null,
      cancelledAt: status === "cancelled" ? after(0.5) : null,
    });
    itemRows.push(...lines);

    if (age < 14 && (status === "shipped" || status === "delivered")) {
      const actor = person(demo.roles.includes("manager") ? "manager" : "owner");
      auditRows.push({ storeId, actorType: "user", actorId: actor.id, actorName: actor.name, action: "order.shipped", entityType: "order", entityId: orderId, entityLabel: `#${number}`, before: { status: "paid" }, after: { status: "shipped" }, createdAt: after(1) });
    }
  }

  await tx.insert(orders).values(orderRows);
  await tx.insert(orderItems).values(itemRows);
  if (refundRows.length) {
    await tx.insert(refunds).values(refundRows);
    await tx.insert(refundItems).values(refundItemRows);
  }
  // The log is ordered by id, so insert oldest first.
  auditRows.sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
  if (auditRows.length) await tx.insert(auditLog).values(auditRows);
}
