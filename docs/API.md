# Store API

Lets another program work with one store's orders. It follows the shape Part 2's support agent expects, and works with that agent's own store client.

## Get a key

As the store's owner, open **Settings, API keys** and create one. Copy it straight away: only a hash is stored. The page also shows the address and store ID you need. Demo stores can't have keys.

A key can read orders. Tick **Can record refunds** only if the program needs it. Revoking a key takes effect immediately.

Send it with every request:

```
curl https://YOUR-SITE/api/v1/stores/STORE_ID/customers/CUSTOMER_ID/orders -H "Authorization: Bearer storeops_…"
```

## Endpoints

| Request | Does |
|---|---|
| `GET /api/v1/stores/{store}/customers/{customer}/orders` | A customer's latest 100 orders, newest first |
| `GET /api/v1/stores/{store}/customers/{customer}/orders/{number}` | One order |
| `POST /api/v1/stores/{store}/orders/{order}/refunds` | Records a refund that was already approved and paid elsewhere |
| `DELETE /api/v1/stores/{store}/orders/{order}/refunds/{refund_id}` | Reverses a recorded refund whose payment failed after all |
| `POST /api/v1/simulated-payments/refunds` | Pretends to pay a refund and returns a reference. Moves no money |

An order:

```json
{
  "id": "…", "number": "1001", "customer_id": "…",
  "status": "placed", "currency": "USD",
  "placed_at": "2026-12-20T09:13:00.000Z", "shipped_at": null, "delivered_at": null,
  "shipping_cents": 595, "refunded_shipping_cents": 0,
  "payment_ref": "order_…", "delivery_note": "",
  "lines": [
    { "id": "…", "name": "Mug", "category": "", "quantity": 2,
      "paid_cents": 2160, "refunded_quantity": 0, "final_sale": false }
  ]
}
```

- `status` is `placed`, `shipped`, `delivered` or `cancelled`. Unpaid orders are `placed` with `paid_cents` 0.
- `paid_cents` is the whole line with its share of tax, without shipping.
- `refunded_quantity` includes refunds still waiting for approval.
- `category`, `final_sale` and `delivery_note` always have the values shown, because orders here don't store them.

Recording a refund:

```json
{ "refund_id": "your-own-id", "provider_refund_id": "re_…", "amount_cents": 1675,
  "shipping_cents": 595,
  "lines": [{ "line_id": "…", "quantity": 1 }] }
```

The answer is `{"recorded": true}`, or `false` if that `refund_id` was recorded before, so repeating a request is safe. `amount_cents` is the total; `shipping_cents` says how much of it is shipping and can be left out. Neither can exceed what is left. Reversing is safe to repeat too, but a reversed `refund_id` can't be recorded again. Both appear in the activity log under the key's name.

## Errors

`{"error": {"code": "…", "message": "…"}}` with one of these:

| Status | Meaning |
|---|---|
| 401 | No key, or it is wrong or revoked |
| 403 | The key can't record refunds |
| 404 | Not found, or it belongs to another store |
| 409 | The refund id was used for a different refund, or the order is unpaid |
| 422 | The request is malformed or asks for more than is left to refund |

## How it stays inside one store

The key decides the store, not the address: a different store ID gets a 404. The request then runs under the same database policies as the web app. There is no limit on how often a key can be used.

## Connect Part 4, the invoice reader

Set two values here and two in the reader. The secret is the same on both sides, at least 32 random characters:

| Here | In the reader |
|---|---|
| `INVOICE_READER_URL=https://YOUR-READER` | `INVOICE_STORE_API_URL=https://YOUR-SITE/api` |
| `INVOICE_READER_SECRET=…` | `INVOICE_JWT_SECRET=…` |

**Supplier invoices** then shows a button that opens the reader with the person signed in. The link carries a token that works for one minute; the reader swaps it for a session of two hours. Someone removed from the store can therefore keep using the reader for up to two hours.

Approved invoices come back through `PUT /api/v1/stores/{store}/supplier-invoices/{id}`. It accepts only the reader's own signed token, which names one store and lasts five minutes. Store API keys don't work there. Sending the same invoice twice adds it once. The shared demo stores can't open the reader.

## Connect Part 2

Set `AGENT_STORE_API_URL=https://YOUR-SITE/api` and `AGENT_STORE_API_TOKEN` to a key that can record refunds. A key covers one store, so the agent serves that store.

To let staff in, set two values here and one in the agent. The secret is the same on both sides, at least 32 random characters, and different from the invoice reader's:

| Here | In the agent |
|---|---|
| `SUPPORT_AGENT_URL=https://YOUR-AGENT` | nothing |
| `SUPPORT_AGENT_SECRET=…` | `AGENT_JWT_SECRET=…` |

**Refunds** then shows a button that opens the agent's chats with the person signed in, in the same way as the invoice reader. Managers and owners can approve refunds there.

Customers can't get in this way, because this app has no customer accounts. A shop's own website has to sign them in: it makes the same kind of token as `entryToken` in `src/server/reader-tokens.ts`, with `role` set to `customer` and `sub` set to the customer's ID here.
