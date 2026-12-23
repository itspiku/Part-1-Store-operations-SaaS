import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import { createOrder, enterDemo, newVisitor, ownerWithStore } from "./helpers";

test("an API key made in settings reads its own store's orders until it is revoked", async ({ browser }) => {
  const { page, base } = await ownerWithStore(browser, "Keyed Shop");
  await createOrder(page, base, { customer: "Robin Buyer" });
  await page.getByRole("link", { name: "Robin Buyer" }).click();
  await expect(page).toHaveURL(/\/customers\/[0-9a-f-]{36}$/);
  const customer = page.url().split("/").pop();

  await page.goto(`${base}/settings`);
  const store = /[0-9a-f]{8}-[0-9a-f-]{27}/.exec(await page.getByRole("main").innerText())![0];
  await page.getByLabel("Name", { exact: true }).fill("Support agent");
  await page.getByRole("button", { name: "Create key" }).click();
  const key = await page.getByLabel(/Copy this key now/).inputValue();

  // No cookies here: only the key.
  const outside = await browser.newContext();
  const read = () => outside.request.get(`/api/v1/stores/${store}/customers/${customer}/orders`, { headers: { authorization: `Bearer ${key}` } });
  const response = await read();
  expect(response.status()).toBe(200);
  expect((await response.json())[0].lines[0]).toMatchObject({ name: "Blue mug", quantity: 2, paid_cents: 2700 });

  await page.reload();
  await expect(page.getByLabel(/Copy this key now/)).toHaveCount(0);
  await expect(page.getByText(`Ends in ${key.slice(-4)}`)).toBeVisible();
  page.on("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: "Revoke" }).click();
  // Not the button: it reads "Revoking…" while the request is still on its way.
  await expect(page.getByText(`Ends in ${key.slice(-4)}`)).toHaveCount(0);
  expect((await read()).status()).toBe(401);
});

test("managers see sales and download orders; support can't download", async ({ browser }) => {
  const [manager, support] = await Promise.all([newVisitor(browser), newVisitor(browser)]);
  await Promise.all([enterDemo(manager, "manager"), enterDemo(support, "support")]);
  const chart = manager.getByRole("group", { name: /Sales by day/ });
  await chart.focus();
  await manager.keyboard.press("End");
  await expect(chart.getByRole("status")).toContainText(/\$[\d,.]+/);

  await manager.goto("/s/northwind-coffee/orders?status=cancelled");
  const waiting = manager.waitForEvent("download");
  await manager.getByRole("link", { name: "Download CSV" }).click();
  const download = await waiting;
  expect(download.suggestedFilename()).toMatch(/^northwind-coffee-orders-\d{4}-\d\d-\d\d\.csv$/);
  const lines = (await readFile(await download.path(), "utf8")).trim().split("\r\n");
  expect(lines.length).toBeGreaterThan(1);
  expect(lines.slice(1).every((line) => line.includes(",cancelled,"))).toBe(true);

  await support.goto("/s/northwind-coffee/orders");
  await expect(support.getByRole("link", { name: "Download CSV" })).toHaveCount(0);
  expect((await support.request.get("/s/northwind-coffee/orders/export")).status()).toBe(404);
});
