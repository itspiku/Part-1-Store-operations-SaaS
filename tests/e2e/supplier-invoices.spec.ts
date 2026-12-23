import { createHmac, randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { enterDemo, ownerWithStore } from "./helpers";

const SECRET = process.env.INVOICE_READER_SECRET ?? "e2e-reader-e2e-reader-e2e-reader-e2e";
const part = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");

test("an approved supplier invoice appears in the store, and the reader opens signed in", async ({ browser }) => {
  const { page, base } = await ownerWithStore(browser, "Invoice Shop");
  await page.getByRole("link", { name: "Supplier invoices" }).click();
  await expect(page.getByText("No supplier invoices yet")).toBeVisible();

  const opened = await page.request.get(`${base}/supplier-invoices/open`, { maxRedirects: 0 });
  expect(opened.status()).toBe(303);
  const [, claims] = /\/#\/enter\/[^.]+\.([^.]+)\./.exec(opened.headers().location)!;
  const { store_id, role } = JSON.parse(Buffer.from(claims, "base64url").toString());
  expect(role).toBe("owner");

  // What the reader sends after someone approves an invoice there.
  const text = `${part({ alg: "HS256", typ: "JWT" })}.${part({ iss: "invoice-reader", aud: "store-app", store_id, exp: Date.now() / 1000 + 60 })}`;
  const sent = await page.request.put(`/api/v1/stores/${store_id}/supplier-invoices/${randomUUID()}`, {
    headers: { authorization: `Bearer ${text}.${createHmac("sha256", SECRET).update(text).digest("base64url")}` },
    data: {
      type: "invoice", supplier: { name: "Lindenhof Papier GmbH", tax_id: null }, number: "RE-77", issued: "2026-03-01", due: "2026-03-31", currency: "EUR",
      subtotal: "100.00", discount: null, shipping: null, tax_total: "19.00", total: "119.00", amount_paid: null, purchase_order: null,
      lines: [{ description: "Kraftpapier", quantity: "4", unit_price: "25.00", amount: "100.00" }], approved_by: "Omar", approved_at: "2026-12-23T00:00:00Z",
    },
  });
  expect(sent.status()).toBe(200);

  await page.reload();
  await page.getByRole("link", { name: "Lindenhof Papier GmbH" }).click();
  await expect(page.getByRole("heading", { name: "Invoice RE-77" })).toBeVisible();
  await expect(page.getByText("Mar 31, 2026")).toBeVisible();
  await expect(page.getByText("€119.00")).toBeVisible();
  await page.goto(`${base}/activity`);
  await expect(page.getByText("RE-77 from Lindenhof Papier GmbH")).toBeVisible();
});

test("the shared demo can't open the reader", async ({ page }) => {
  await enterDemo(page, "owner");
  await page.getByRole("link", { name: "Supplier invoices" }).click();
  await expect(page.getByText("Uploading is turned off in the shared demo.")).toBeVisible();
  const opened = await page.request.get(`${new URL(page.url()).pathname}/open`, { maxRedirects: 0 });
  expect(opened.status()).toBe(404);
});
