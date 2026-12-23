// Invoices arriving from the invoice reader (Part 4), as real requests to the real route handler.
import { createHmac, randomUUID } from "node:crypto";
import { afterAll, beforeAll, expect, test } from "vitest";
import { PUT } from "@/app/api/v1/stores/[store]/supplier-invoices/[invoice]/route";
import { createApiKey } from "@/server/services/api-keys";
import { getSupplierInvoice, listSupplierInvoices, readerAddress } from "@/server/services/supplier-invoices";
import { createTeam, createTestDatabase, type Team, type TestDatabase } from "./helpers";

const SECRET = "reader-secret-reader-secret-reader-secret";
let db: TestDatabase;
let alpha: Team;
let beta: Team;

beforeAll(async () => {
  process.env.INVOICE_READER_URL = "https://reader.example.test";
  process.env.INVOICE_READER_SECRET = SECRET;
  db = await createTestDatabase();
  [alpha, beta] = [await createTeam(db, "Alpha"), await createTeam(db, "Beta")];
});
afterAll(() => db?.close());

const part = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");
function token(store: string, changes: Record<string, unknown> = {}, secret = SECRET) {
  const text = `${part({ alg: "HS256", typ: "JWT" })}.${part({ iss: "invoice-reader", aud: "store-app", store_id: store, exp: Date.now() / 1000 + 60, ...changes })}`;
  return `${text}.${createHmac("sha256", secret).update(text).digest("base64url")}`;
}
const invoice = {
  type: "invoice", supplier: { name: "Marsh & Co Ltd", tax_id: "GB786907366" }, number: "S25/8305", issued: "2026-05-04", due: null, currency: "GBP",
  subtotal: "10019.32", discount: null, shipping: null, tax_total: "2003.86", total: "12023.18", amount_paid: null, purchase_order: "PO-7777",
  lines: [{ description: "Beeswax candle", quantity: "1", unit_price: "3.46", amount: "3.46" }], approved_by: "Nora", approved_at: "2026-12-23T04:20:00+05:45",
};
const send = (bearer: string, store: string, id: string, body: unknown = invoice) =>
  PUT(new Request("http://localhost/api", { method: "PUT", headers: { authorization: `Bearer ${bearer}` }, body: JSON.stringify(body) }), { params: Promise.resolve({ store, invoice: id }) });

test("an approved invoice is saved once, however often it is sent", async () => {
  const id = randomUUID();
  const answers = [];
  for (let i = 0; i < 2; i++) answers.push(await (await send(token(alpha.storeId), alpha.storeId, id)).json());
  expect(answers).toEqual([{ recorded: true }, { recorded: false }]);
  const { list, saved } = await alpha.support.run("invoice:read", async (ctx) => ({
    list: await listSupplierInvoices(ctx, { q: "marsh" }), saved: await getSupplierInvoice(ctx, id),
  }));
  expect(list).toMatchObject({ total: 1, suppliers: ["Marsh & Co Ltd"] });
  expect(saved).toMatchObject({ total: "12023.18", issued: "2026-05-04", due: null, approvedBy: "Nora", details: { tax_total: "2003.86", lines: invoice.lines } });
  const { rows } = await db.admin.query("select actor_name, entity_label from audit_log where action = 'supplier_invoice.received'");
  expect(rows).toEqual([{ actor_name: "Invoice reader", entity_label: "S25/8305 from Marsh & Co Ltd" }]);
  expect((await send(token(alpha.storeId), alpha.storeId, id, { ...invoice, total: "1.00" })).status).toBe(409);
});

test("only a fresh token from the reader, for this store, is accepted", async () => {
  const { key } = await alpha.owner.run("api:manage", (ctx) => createApiKey(ctx, { name: "Agent", canRecordRefunds: true }));
  const none = token(alpha.storeId).split(".").slice(0, 2).join(".");
  const attempts: [string, number][] = [
    [token(beta.storeId), 404],
    [key, 401],
    [token(alpha.storeId, { exp: Date.now() / 1000 - 1 }), 401],
    [token(alpha.storeId, { exp: undefined }), 401],
    [token(alpha.storeId, { iss: "store-app", aud: "invoice-reader-entry" }), 401],
    [token(alpha.storeId, {}, "another-secret-another-secret-another"), 401],
    [`${none}.`, 401],
    [`${none}.x`, 401],
  ];
  for (const [bearer, status] of attempts) expect((await send(bearer, alpha.storeId, randomUUID())).status).toBe(status);
  expect((await send(token(alpha.storeId), "not-a-store", randomUUID())).status).toBe(404);
  expect((await send(token(alpha.storeId), alpha.storeId, "not-an-id")).status).toBe(404);
});

test("a malformed invoice is refused with the field's name", async () => {
  for (const [change, field] of [[{ total: 12.5 }, "total"], [{ currency: "pounds" }, "currency"], [{ issued: "04/05/2026" }, "issued"]] as const) {
    const response = await send(token(alpha.storeId), alpha.storeId, randomUUID(), { ...invoice, ...change });
    expect(response.status).toBe(422);
    expect((await response.json()).error.message).toContain(field);
  }
});

test("the link to the reader carries who, which store and which role, for one minute", async () => {
  const address = await alpha.support.run("invoice:read", async (ctx) => readerAddress(ctx));
  const [, body] = /^https:\/\/reader\.example\.test\/#\/enter\/[^.]+\.([^.]+)\.[^./]+$/.exec(address)!;
  const claims = JSON.parse(Buffer.from(body, "base64url").toString());
  expect(claims).toMatchObject({ iss: "store-app", aud: "invoice-reader-entry", store_id: alpha.storeId, store_name: "Alpha", role: "support", sub: alpha.support.user.id });
  expect(claims.exp - claims.iat).toBe(60);
  await db.admin.query("update stores set is_demo = true where id = $1", [beta.storeId]);
  await expect(beta.owner.run("invoice:read", async (ctx) => readerAddress(ctx))).rejects.toMatchObject({ code: "not_found" });
});
