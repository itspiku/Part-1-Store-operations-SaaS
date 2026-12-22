import type Stripe from "stripe";
import { env } from "@/server/env";
import { billingEnabled, handleStripeEvent, stripe } from "@/server/services/billing";

export async function POST(request: Request) {
  if (!billingEnabled()) return new Response("Billing is not set up", { status: 503 });
  // The signature covers the exact bytes sent, so read the body as text.
  const body = await request.text();
  let event: Stripe.Event;
  try {
    event = await stripe().webhooks.constructEventAsync(body, request.headers.get("stripe-signature") ?? "", env().STRIPE_WEBHOOK_SECRET!);
  } catch {
    return new Response("Invalid signature", { status: 400 });
  }
  if (event.livemode) return new Response("Live events are not accepted", { status: 400 });
  // An error here becomes a 500, and Stripe sends the event again later.
  return Response.json({ result: await handleStripeEvent(event) });
}
