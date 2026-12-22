import { eq } from "drizzle-orm";
import Stripe from "stripe";
import { planForStatus } from "@/lib/plans";
import { systemDb, type Tx } from "../db/client";
import { auditLog, stripeEvents, subscriptions } from "../db/schema";
import { env } from "../env";
import { AppError } from "../errors";
import { blockInDemo, type StoreRunner } from "../store-context";
import { audit } from "./audit";
import { getSubscription } from "./stores";

/** The parts of Stripe this app uses, so tests can stand in for them. */
export type StripeApi = {
  customers: Pick<Stripe["customers"], "create">;
  subscriptions: Pick<Stripe["subscriptions"], "retrieve">;
  checkout: { sessions: Pick<Stripe["checkout"]["sessions"], "create"> };
  billingPortal: { sessions: Pick<Stripe["billingPortal"]["sessions"], "create"> };
};

let client: Stripe | undefined;

export function billingEnabled() {
  const { STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET, STRIPE_PRO_PRICE_ID } = env();
  return Boolean(STRIPE_SECRET_KEY && STRIPE_WEBHOOK_SECRET && STRIPE_PRO_PRICE_ID);
}

export function stripe(): Stripe {
  if (!billingEnabled()) throw new AppError("conflict", "Billing isn't set up on this server.");
  return (client ??= new Stripe(env().STRIPE_SECRET_KEY!));
}

/** Returns the Stripe page where the owner pays for Pro. */
export async function startCheckout(run: StoreRunner, email: string, api: StripeApi = stripe()) {
  const { store, subscription } = await run("billing:manage", async (ctx) => {
    blockInDemo(ctx);
    return { store: ctx.store, subscription: await getSubscription(ctx) };
  });
  if (planForStatus(subscription?.status) === "pro") {
    throw new AppError("conflict", "This store is already on Pro.");
  }

  let customerId = subscription?.stripeCustomerId;
  if (!customerId) {
    // The key makes Stripe return the same customer if two owners click at once.
    const customer = await api.customers.create(
      { name: store.name, email, metadata: { store_id: store.id } },
      { idempotencyKey: `store-customer-${store.id}` },
    );
    customerId = customer.id;
    await systemDb()
      .insert(subscriptions)
      .values({ storeId: store.id, stripeCustomerId: customerId })
      .onConflictDoNothing();
  }

  const billingUrl = `${env().APP_URL}/s/${store.slug}/billing`;
  const session = await api.checkout.sessions.create({
    mode: "subscription",
    customer: customerId,
    client_reference_id: store.id,
    line_items: [{ price: env().STRIPE_PRO_PRICE_ID!, quantity: 1 }],
    success_url: `${billingUrl}?checkout=done`,
    cancel_url: billingUrl,
  });
  if (!session.url) throw new Error("Stripe returned a checkout session without a URL");
  await run("billing:manage", (ctx) =>
    audit(ctx, {
      action: "subscription.checkout_started",
      entity: { type: "subscription", id: store.id, label: "Pro plan" },
    }),
  );
  return session.url;
}

/** Returns the Stripe page for changing the card, cancelling, or viewing invoices. */
export async function openPortal(run: StoreRunner, api: StripeApi = stripe()) {
  const { store, subscription } = await run("billing:manage", async (ctx) => {
    blockInDemo(ctx);
    return { store: ctx.store, subscription: await getSubscription(ctx) };
  });
  if (!subscription) throw new AppError("conflict", "This store has no billing account yet.");
  const session = await api.billingPortal.sessions.create({
    customer: subscription.stripeCustomerId,
    return_url: `${env().APP_URL}/s/${store.slug}/billing`,
  });
  return session.url;
}

/** The subscription an event is about, or null for events this app ignores. */
function subscriptionIdFrom(event: Stripe.Event): string | null {
  switch (event.type) {
    case "customer.subscription.created":
    case "customer.subscription.updated":
    case "customer.subscription.deleted":
    case "customer.subscription.paused":
    case "customer.subscription.resumed":
      return event.data.object.id;
    case "invoice.paid":
    case "invoice.payment_failed": {
      const parent = event.data.object.parent?.subscription_details?.subscription;
      return typeof parent === "string" ? parent : (parent?.id ?? null);
    }
    default:
      return null;
  }
}

/**
 * Applies a verified webhook event. Stripe may repeat events or send them out
 * of order, so the event only says "something changed": its ID is recorded to
 * skip repeats, and the current state is always fetched from Stripe.
 *
 * If anything throws, the recorded ID is rolled back and Stripe's retry gets a
 * clean attempt.
 */
export async function handleStripeEvent(
  event: Stripe.Event,
  api: StripeApi = stripe(),
): Promise<"applied" | "duplicate" | "ignored"> {
  const subscriptionId = subscriptionIdFrom(event);
  if (!subscriptionId) return "ignored";

  return systemDb().transaction(async (tx) => {
    const [fresh] = await tx
      .insert(stripeEvents)
      .values({ id: event.id, type: event.type })
      .onConflictDoNothing()
      .returning({ id: stripeEvents.id });
    if (!fresh) return "duplicate";
    return applySubscription(tx, subscriptionId, api);
  });
}

async function applySubscription(tx: Tx, subscriptionId: string, api: StripeApi) {
  const customerOf = (value: Stripe.Subscription["customer"]) => (typeof value === "string" ? value : value.id);
  const customerId = customerOf((await api.subscriptions.retrieve(subscriptionId)).customer);

  const [row] = await tx
    .select()
    .from(subscriptions)
    .where(eq(subscriptions.stripeCustomerId, customerId))
    .for("update");
  if (!row) return "ignored";

  // Read again now that the row is locked. Two events handled at once would
  // otherwise let the older reading be saved last.
  const current = await api.subscriptions.retrieve(subscriptionId);
  const isOther = row.stripeSubscriptionId !== null && row.stripeSubscriptionId !== current.id;
  if (isOther && planForStatus(row.status) === "pro" && planForStatus(current.status) === "free") {
    // An old, ended subscription must not switch off the one in use.
    return "ignored";
  }

  const periodEnd = current.items.data[0]?.current_period_end;
  await tx
    .update(subscriptions)
    .set({
      stripeSubscriptionId: current.id,
      status: current.status,
      cancelAtPeriodEnd: current.cancel_at_period_end || current.cancel_at !== null,
      currentPeriodEnd: periodEnd ? new Date(periodEnd * 1000) : null,
      updatedAt: new Date(),
    })
    .where(eq(subscriptions.storeId, row.storeId));

  if (row.status !== current.status) {
    await tx.insert(auditLog).values({
      storeId: row.storeId,
      actorType: "system",
      actorName: "Stripe",
      action: "subscription.updated",
      entityType: "subscription",
      entityId: row.storeId,
      entityLabel: "Pro plan",
      before: { status: row.status, plan: planForStatus(row.status) },
      after: { status: current.status, plan: planForStatus(current.status) },
    });
  }
  return "applied";
}
