# Billing in Stripe test mode

Without the three Stripe settings the app works normally, and the billing page says plans can't be changed. Live keys are refused at startup.

## Set up

1. Get a test key (`sk_test_…`) from a Stripe account's sandbox. If Stripe doesn't support your country, its [sandbox docs](https://docs.stripe.com/sandboxes) describe an anonymous sandbox made with the Stripe CLI, with no registration. That route has not been tried with this project yet.
2. Create a product called "Pro" with a monthly price of $29. Copy the price ID (`price_…`).
3. Turn on the customer portal in the sandbox's settings, with cancelling allowed.
4. Add a webhook endpoint for `https://YOUR-SITE/api/stripe/webhook` with these events:
   - `customer.subscription.created`, `.updated`, `.deleted`, `.paused`, `.resumed`
   - `invoice.paid`, `invoice.payment_failed`
5. Set `STRIPE_SECRET_KEY`, `STRIPE_PRO_PRICE_ID` and `STRIPE_WEBHOOK_SECRET` (`whsec_…`).

On your own computer, use the Stripe CLI instead of step 4. It prints the webhook secret:

```
stripe listen --forward-to localhost:3000/api/stripe/webhook
```

## Try it

Create your own store, since demo stores can't change plans. Open Billing, choose Upgrade, and pay with the card `4242 4242 4242 4242`, any future date and any CVC.

## How it behaves

| Stripe status | Plan |
|---|---|
| `active`, `trialing` | Pro |
| `past_due` | Pro, with a warning to update the card |
| Anything else | Free. Data stays; only adding beyond the limits is blocked |

Stripe can repeat webhooks or send them out of order. Each event ID is stored so a repeat does nothing, and the app always asks Stripe for the current state instead of trusting the event's contents.
