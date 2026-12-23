// The API as another service sees it: real requests to the real route handlers.
import { afterAll, beforeAll, expect, test } from "vitest";
import { GET as getOne } from "@/app/api/v1/stores/[store]/customers/[customer]/orders/[number]/route";
import { DELETE as deleteRefund } from "@/app/api/v1/stores/[store]/orders/[order]/refunds/[refund]/route";
import { GET as getAll } from "@/app/api/v1/stores/[store]/customers/[customer]/orders/route";
import { POST as postRefund } from "@/app/api/v1/stores/[store]/orders/[order]/refunds/route";
import { POST as postPayment } from "@/app/api/v1/simulated-payments/refunds/route";
import { createApiKey, listApiKeys, revokeApiKey } from "@/server/services/api-keys";
import { changeOrderStatus, getOrder } from "@/server/services/orders";
import { createPaidOrder, createTeam, createTestDatabase, type Team, type TestDatabase } from "./helpers";

let db: TestDatabase;
let alpha: Team;
let beta: Team;
let key: string;
let readOnlyKey: string;
let betaKey: string;

const newKey = async (team: Team, canRecordRefunds: boolean) =>
  (await team.owner.run("api:manage", (ctx) => createApiKey(ctx, { name: "Support agent", canRecordRefunds }))).key;

beforeAll(async () => {
  db = await createTestDatabase();
  [alpha, beta] = [await createTeam(db, "Alpha"), await createTeam(db, "Beta")];
  key = await newKey(alpha, true);
  readOnlyKey = await newKey(alpha, false);
  betaKey = await newKey(beta, true);
});
afterAll(() => db?.close());

const request = (bearer: string | null, body?: unknown) =>
  new Request("http://localhost/api", {
    method: body === undefined ? "GET" : "POST",
    headers: bearer ? { authorization: `Bearer ${bearer}` } : {},
    body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body),
  });
const list = (bearer: string | null, store: string, customer: string) =>
  getAll(request(bearer), { params: Promise.resolve({ store, customer }) });
const one = (bearer: string, store: string, customer: string, number: string) =>
  getOne(request(bearer), { params: Promise.resolve({ store, customer, number }) });
const refund = (bearer: string, store: string, order: string, body: unknown) =>
  postRefund(request(bearer, body), { params: Promise.resolve({ store, order }) });

async function delivered(team: Team) {
  const { id } = await createPaidOrder(team);
  await team.owner.run("order:write", (ctx) => changeOrderStatus(ctx, id, "shipped"));
  await team.owner.run("order:write", (ctx) => changeOrderStatus(ctx, id, "delivered"));
  return team.owner.run("order:read", (ctx) => getOrder(ctx, id));
}
const refundBody = (order: Awaited<ReturnType<typeof delivered>>, refundId: string, amount = 1080, quantity = 1) => ({
  refund_id: refundId, provider_refund_id: "re_1", amount_cents: amount, lines: [{ line_id: order.items[0].id, quantity }],
});

test("returns a customer's orders in the documented shape", async () => {
  const { order, customer, items } = await delivered(alpha);
  const response = await list(key, alpha.storeId, customer.id);
  expect(response.status).toBe(200);
  expect(response.headers.get("cache-control")).toBe("no-store");
  const expected = {
    id: order.id, number: String(order.number), customer_id: customer.id, status: "delivered", currency: "USD",
    placed_at: order.placedAt.toISOString(), shipped_at: order.shippedAt!.toISOString(), shipping_cents: 0, refunded_shipping_cents: 0, delivered_at: order.deliveredAt!.toISOString(),
    payment_ref: `order_${order.id}`, delivery_note: "",
    lines: [
      { id: items[0].id, name: "Mug", category: "", quantity: 2, paid_cents: 2160, refunded_quantity: 0, final_sale: false },
      { id: items[1].id, name: "Filter", category: "", quantity: 1, paid_cents: 540, refunded_quantity: 0, final_sale: false },
    ],
  };
  expect(await response.json()).toEqual([expected]);
  expect(await (await one(readOnlyKey, alpha.storeId, customer.id, String(order.number))).json()).toEqual(expected);
});

test("a key works in its own store only", async () => {
  const mine = await delivered(alpha);
  const theirs = await delivered(beta);
  const attempts = [
    list(key, beta.storeId, theirs.customer.id),
    one(key, beta.storeId, theirs.customer.id, "1001"),
    refund(key, beta.storeId, theirs.order.id, refundBody(theirs, "x")),
    // Beta's records under Alpha's own address.
    one(key, alpha.storeId, theirs.customer.id, String(theirs.order.number)),
    refund(key, alpha.storeId, theirs.order.id, refundBody(theirs, "x")),
    // Beta's order line on Alpha's order.
    refund(key, alpha.storeId, mine.order.id, refundBody(theirs, "x")),
  ];
  for (const [i, response] of (await Promise.all(attempts)).entries()) expect(response.status, `attempt ${i}`).toBe(404);
  expect(await (await list(key, alpha.storeId, theirs.customer.id)).json()).toEqual([]);
  // The same requests work with Beta's key, so the refusals above mean something.
  expect((await one(betaKey, beta.storeId, theirs.customer.id, String(theirs.order.number))).status).toBe(200);
});

test("refuses missing, wrong, revoked and too weak keys", async () => {
  const { order, customer, ...rest } = await delivered(alpha);
  for (const bad of [null, "storeops_wrong", key.slice(0, -1), "' or 1=1 --"]) {
    expect((await list(bad, alpha.storeId, customer.id)).status, String(bad)).toBe(401);
  }
  const weak = await refund(readOnlyKey, alpha.storeId, order.id, refundBody({ order, customer, ...rest }, "weak"));
  expect(weak.status).toBe(403);

  const { id, key: shortLived } = await alpha.owner.run("api:manage", (ctx) => createApiKey(ctx, { name: "Old", canRecordRefunds: false }));
  expect((await list(shortLived, alpha.storeId, customer.id)).status).toBe(200);
  await alpha.owner.run("api:manage", (ctx) => revokeApiKey(ctx, id));
  expect((await list(shortLived, alpha.storeId, customer.id)).status).toBe(401);
});

test("records a refund once, however often and however fast it is sent", async () => {
  const found = await delivered(alpha);
  const send = () => refund(key, alpha.storeId, found.order.id, refundBody(found, "agent-1"));
  const answers = await Promise.all((await Promise.all([send(), send(), send()])).map((r) => r.json()));
  expect(answers.filter((answer) => answer.recorded)).toHaveLength(1);
  expect((await refund(key, alpha.storeId, found.order.id, refundBody(found, "agent-1", 999))).status).toBe(409);

  const after = await alpha.owner.run("order:read", (ctx) => getOrder(ctx, found.order.id));
  expect(after.order).toMatchObject({ refundedCents: 1080, refundCommittedCents: 1080 });
  expect(after.refunds).toHaveLength(1);
  expect(after.refunds[0]).toMatchObject({ status: "succeeded", requestedByType: "agent", requestedByName: "Support agent", providerRef: "re_1" });
  expect(after.items[0].refundedQuantity).toBe(1);
  const { rows } = await db.admin.query("select actor_type, actor_name from audit_log where action = 'refund.recorded' and store_id = $1", [alpha.storeId]);
  expect(rows).toEqual([{ actor_type: "agent", actor_name: "Support agent" }]);
});

test("a recorded refund can be reversed, which frees the money, items and shipping", async () => {
  const found = await delivered(alpha);
  // The helper's order has no shipping, so move its tax there.
  await db.admin.query("update orders set tax_cents = 0, shipping_cents = 200 where id = $1", [found.order.id]);
  const send = (id: string, shipping: number) =>
    refund(key, alpha.storeId, found.order.id, { ...refundBody(found, id, 1200), shipping_cents: shipping });
  const reverse = (bearer: string, id: string, order = found.order.id) =>
    deleteRefund(request(bearer), { params: Promise.resolve({ store: alpha.storeId, order, refund: id }) });
  const read = async () => (await (await one(key, alpha.storeId, found.customer.id, String(found.order.number))).json());

  expect((await send("ship-1", 201)).status).toBe(422);
  expect((await send("ship-1", 200)).status).toBe(200);
  expect(await read()).toMatchObject({ shipping_cents: 200, refunded_shipping_cents: 200, lines: [{ refunded_quantity: 1 }, {}] });
  expect((await send("ship-2", 1)).status).toBe(422);

  expect((await reverse(readOnlyKey, "ship-1")).status).toBe(403);
  expect((await reverse(betaKey, "ship-1")).status).toBe(404);
  expect((await reverse(key, "never-sent")).status).toBe(404);
  // Twice at once, as after a lost answer.
  const answers = await Promise.all([reverse(key, "ship-1"), reverse(key, "ship-1")]);
  for (const answer of answers) expect(await answer.json()).toEqual({ reversed: true });
  expect(await read()).toMatchObject({ refunded_shipping_cents: 0, lines: [{ refunded_quantity: 0 }, {}] });
  const { rows } = await db.admin.query("select refunded_cents, refund_committed_cents from orders where id = $1", [found.order.id]);
  expect(rows).toEqual([{ refunded_cents: 0, refund_committed_cents: 0 }]);
  expect((await send("ship-3", 200)).status).toBe(200);
});

test("can't refund more than was paid, or unpaid orders", async () => {
  const found = await delivered(alpha);
  expect((await refund(key, alpha.storeId, found.order.id, refundBody(found, "big", 2701))).status).toBe(422);
  expect((await refund(key, alpha.storeId, found.order.id, refundBody(found, "many", 100, 3))).status).toBe(422);
  await db.admin.query("update orders set paid_at = null, paid_cents = 0 where id = $1", [found.order.id]);
  expect((await refund(key, alpha.storeId, found.order.id, refundBody(found, "unpaid"))).status).toBe(409);
});

test("answers malformed requests with a clear refusal", async () => {
  const { order } = await delivered(alpha);
  for (const body of ["not json", {}, { refund_id: "a", provider_refund_id: "b", amount_cents: -1, lines: [] }]) {
    expect((await refund(key, alpha.storeId, order.id, body)).status).toBe(422);
  }
  expect((await list(key, "nope", "nope")).status).toBe(404);
  expect((await list(key, alpha.storeId, "nope")).status).toBe(404);
  expect((await one(key, alpha.storeId, order.customerId, "99999999999")).status).toBe(404);
});

test("simulated payments give the same refund the same reference", async () => {
  const pay = async (bearer: string, refundId: string) =>
    (await postPayment(request(bearer, { refund_id: refundId, payment_ref: "order_1", amount_cents: 5 }))).json();
  const first = await pay(key, "r1");
  expect(first.id).toMatch(/^sim_[0-9a-f]{16}$/);
  expect(await pay(key, "r1")).toEqual(first);
  expect(await pay(key, "r2")).not.toEqual(first);
});

test("only owners manage keys, and the key itself is never stored", async () => {
  await expect(alpha.manager.run("api:manage", (ctx) => listApiKeys(ctx))).rejects.toMatchObject({ code: "forbidden" });
  const { rows } = await db.admin.query("select to_jsonb(k)::text as row from api_keys k");
  for (const { row } of rows) for (const secret of [key, readOnlyKey, betaKey]) expect(row).not.toContain(secret);
  const listed = await alpha.owner.run("api:manage", (ctx) => listApiKeys(ctx));
  expect(listed.find((k) => k.hint === key.slice(-4))?.lastUsedAt).toBeInstanceOf(Date);
});
