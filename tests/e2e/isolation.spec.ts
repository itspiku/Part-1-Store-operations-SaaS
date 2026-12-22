import { expect, test } from "@playwright/test";
import { createOrder, newVisitor, ownerWithStore } from "./helpers";

test("a store owner can't open anything in another store", async ({ browser }) => {
  const alpha = await ownerWithStore(browser, "Alpha Goods");
  const beta = await ownerWithStore(browser, "Beta Goods");
  const betaOrder = await createOrder(beta.page, beta.base, { customer: "Secret Beta Customer" });
  await beta.page.getByRole("link", { name: "Secret Beta Customer" }).click();
  await expect(beta.page).toHaveURL(/\/customers\/[0-9a-f-]{36}$/);
  const betaCustomer = new URL(beta.page.url()).pathname;

  const orderId = betaOrder.split("/").pop();
  const customerId = betaCustomer.split("/").pop();
  const paths = [
    ...["", "/orders", "/refunds", "/customers", "/staff", "/activity", "/billing", "/settings", "/orders/new"].map((path) => beta.base + path),
    betaOrder,
    betaCustomer,
    // Beta's ids inside Alpha's own address.
    `${alpha.base}/orders/${orderId}`,
    `${alpha.base}/customers/${customerId}`,
  ];
  await Promise.all(paths.map(async (path) => {
    const response = await alpha.page.request.get(path);
    expect(response.status(), path).toBe(404);
    expect(await response.text(), path).not.toContain("Secret Beta Customer");
  }));

  // Same answer as for a store that doesn't exist.
  expect((await alpha.page.request.get("/s/never-existed")).status()).toBe(404);
  // And the owner of Beta really can see it, so the checks above mean something.
  expect(await (await beta.page.request.get(betaOrder)).text()).toContain("Secret Beta Customer");
});

test("a captured request can't be replayed against another store", async ({ browser }) => {
  const alpha = await ownerWithStore(browser, "Gamma Goods");
  const beta = await ownerWithStore(browser, "Delta Goods");
  const alphaOrder = await createOrder(alpha.page, alpha.base, { customer: "Gamma Customer" });
  const betaOrder = await createOrder(beta.page, beta.base, { customer: "Delta Customer" });

  // Record the real "mark as shipped" request, then aim it at Beta's order.
  await alpha.page.goto(alphaOrder);
  const sent = alpha.page.waitForRequest((request) => request.method() === "POST" && Boolean(request.headers()["next-action"]));
  await alpha.page.getByRole("button", { name: "Mark as shipped" }).click();
  const request = await sent;
  await expect(alpha.page.getByText("Shipped").first()).toBeVisible();

  const body = request.postDataBuffer()!.toString("utf8");
  const slug = (base: string) => base.split("/").pop()!;
  const id = (order: string) => order.split("/").pop()!;
  expect(body).toContain(id(alphaOrder));
  const headers = { "next-action": request.headers()["next-action"], "content-type": request.headers()["content-type"], accept: "text/x-component", origin: new URL(alpha.page.url()).origin };
  const replay = (data: string) => alpha.page.request.post(alphaOrder, { headers, data: Buffer.from(data, "utf8") });

  const otherStore = await replay(body.replaceAll(id(alphaOrder), id(betaOrder)).replaceAll(slug(alpha.base), slug(beta.base)));
  expect(await otherStore.text()).toContain("Store not found.");
  const ownStoreOtherOrder = await replay(body.replaceAll(id(alphaOrder), id(betaOrder)));
  expect(await ownStoreOtherOrder.text()).toContain("Order not found.");

  await beta.page.goto(betaOrder);
  await expect(beta.page.getByRole("button", { name: "Mark as shipped" })).toBeVisible();
});

test("signed-out visitors are sent to sign in, and hidden login endpoints stay closed", async ({ browser }) => {
  const page = await newVisitor(browser);
  for (const path of ["/s/northwind-coffee", "/stores", "/account"]) {
    await page.goto(path);
    await expect(page).toHaveURL(/\/sign-in/);
  }
  for (const path of ["update-user", "change-email", "delete-user", "list-sessions"]) {
    expect((await page.request.post(`/api/auth/${path}`, { data: {} })).status(), path).toBe(404);
  }
  expect((await page.request.get("/api/cron/reset-demo")).status()).toBe(401);
});
