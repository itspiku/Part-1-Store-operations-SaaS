import { createHmac } from "node:crypto";
import { expect, test } from "@playwright/test";
import { createOrder, enterDemo, newVisitor, ownerWithStore, PASSWORD, signUp } from "./helpers";

test("staff join by invitation, support requests a refund, the owner approves it", async ({ browser }) => {
  const owner = await ownerWithStore(browser, "Juniper Shop");
  const support = await newVisitor(browser);
  const email = `sam.${Date.now()}@example.test`;

  await owner.page.goto(`${owner.base}/staff`);
  await owner.page.getByLabel("Email").fill(email);
  await owner.page.getByRole("button", { name: "Create invitation" }).click();
  const link = await owner.page.getByLabel(/Send them this link/).inputValue();

  await support.goto(link);
  await expect(support.getByText("to work here as support")).toBeVisible();
  await support.getByRole("link", { name: "Create account" }).last().click();
  await expect(support.getByLabel("Email")).toHaveValue(email);
  await signUp(support, "Sam Support", email);
  await support.getByRole("button", { name: "Join store" }).click();
  await expect(support.getByRole("heading", { name: "Juniper Shop", level: 1 })).toBeVisible();
  for (const hidden of ["Staff", "Activity", "Billing", "Settings"]) {
    await expect(support.getByRole("navigation", { name: "Store" }).getByRole("link", { name: hidden })).toHaveCount(0);
    expect((await support.request.get(`${owner.base}/${hidden.toLowerCase()}`)).status()).toBe(404);
  }

  const order = await createOrder(owner.page, owner.base, { customer: "Robin Buyer" });
  await support.goto(order);
  await expect(support.getByRole("button", { name: "Mark as shipped" })).toHaveCount(0);
  await support.getByLabel(/Blue mug/).selectOption("1");
  await expect(support.getByLabel(/Amount/)).toHaveValue("13.50");
  await support.getByRole("button", { name: "Request refund" }).click();
  await expect(support.getByText("A reason is required.")).toBeVisible();
  await expect(support.getByLabel(/Amount/)).toHaveValue("13.50");
  await support.getByLabel("Reason").fill("Handle was broken");
  await support.getByRole("button", { name: "Request refund" }).click();
  await expect(support.getByText("Needs approval")).toBeVisible();
  await expect(support.getByRole("button", { name: "Approve refund" })).toHaveCount(0);

  await owner.page.goto(`${owner.base}/refunds?status=requested`);
  await expect(owner.page.getByText("Handle was broken")).toBeVisible();
  await owner.page.getByRole("button", { name: "Approve refund" }).click();
  await expect(owner.page.getByText("No refunds with this status")).toBeVisible();
  await owner.page.goto(order);
  await expect(owner.page.getByText("Refunded", { exact: true }).first()).toBeVisible();

  await owner.page.goto(`${owner.base}/activity`);
  for (const line of [/Sam Support requested refund on #1001/, /Juniper Shop Owner approved refund on #1001/, /Payment provider system completed refund on #1001/]) {
    await expect(owner.page.getByRole("listitem").filter({ hasText: line }).first()).toBeVisible();
  }
});

test("each demo role opens and sees only what it should", async ({ browser }) => {
  const [owner, manager, support] = await Promise.all([1, 2, 3].map(() => newVisitor(browser)));
  await Promise.all([enterDemo(owner, "owner"), enterDemo(manager, "manager"), enterDemo(support, "support")]);
  const links = (page: typeof owner) => page.getByRole("navigation", { name: "Store" }).getByRole("link");
  await expect(links(owner)).toHaveCount(9);
  await expect(links(manager)).toHaveCount(7);
  await expect(links(support)).toHaveCount(5);

  await owner.getByRole("combobox", { name: "Store" }).selectOption({ label: "Harbor Books" });
  await expect(owner.getByRole("heading", { name: "Harbor Books", level: 1 })).toBeVisible();
  // The manager works in one store only.
  expect((await manager.request.get("/s/harbor-books")).status()).toBe(404);

  await owner.goto("/s/northwind-coffee/settings");
  await owner.getByLabel("Store name").fill("Defaced");
  await owner.getByRole("button", { name: "Save settings" }).click();
  await expect(owner.getByRole("alert").filter({ hasText: "turned off in the shared demo" })).toBeVisible();
});

test("a form sent before the page has loaded doesn't put the password in the address", async ({ page }) => {
  let release = () => {};
  const loaded = new Promise<void>((resolve) => { release = resolve; });
  await page.route("**/_next/static/**/*.js", async (route) => { await loaded; await route.continue(); });
  await page.goto("/sign-in", { waitUntil: "commit" });
  await page.getByLabel("Email").fill("early@example.test");
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByLabel("Password").press("Enter");
  await expect(page.getByRole("button", { name: "Sign in" })).toBeDisabled();
  await expect(page).toHaveURL(/\/sign-in$/);

  release();
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("main").getByRole("alert")).toBeVisible();
  await expect(page).toHaveURL(/\/sign-in$/);
});

test("search, filters and pages work together", async ({ browser }) => {
  const page = await newVisitor(browser);
  await enterDemo(page, "support");
  await page.getByRole("link", { name: "Orders", exact: true }).click();
  await expect(page.getByText("320 orders · page 1 of 13")).toBeVisible();
  await page.getByRole("link", { name: "Next" }).click();
  await expect(page.getByText("page 2 of 13")).toBeVisible();
  await page.getByRole("searchbox").fill("1320");
  await page.getByRole("button", { name: "Search" }).click();
  await expect(page.getByRole("link", { name: "#1320" })).toBeVisible();
  await expect(page.getByText("1 order", { exact: true })).toBeVisible();
  for (const odd of ["?q=%25", "?q='%20or%201=1", "?page=-4", "?page=abc", "?status=nope"]) {
    expect((await page.request.get(`/s/northwind-coffee/orders${odd}`)).status(), odd).toBe(200);
  }
  expect((await page.request.get("/s/northwind-coffee/orders/not-an-id")).status()).toBe(404);
});

test("repeated wrong passwords are slowed down", async ({ browser }) => {
  const page = await newVisitor(browser);
  const attempt = () => page.request.post("/api/auth/sign-in/email", {
    headers: { origin: "http://localhost:3100" },
    data: { email: "nobody@example.test", password: "wrong-password" },
  });
  const statuses: number[] = [];
  for (let i = 0; i < 12; i++) statuses.push((await attempt()).status());
  expect(statuses.slice(0, 10).every((status) => status === 401)).toBe(true);
  expect(statuses.slice(10)).toEqual([429, 429]);
});

test("Stripe webhooks need a valid signature", async ({ request }) => {
  const body = JSON.stringify({ id: "evt_1", object: "event", type: "customer.created", livemode: false, data: { object: {} } });
  const time = Math.floor(Date.now() / 1000);
  const sign = (secret: string) => `t=${time},v1=${createHmac("sha256", secret).update(`${time}.${body}`).digest("hex")}`;
  const send = (signature: string) => request.post("/api/stripe/webhook", { data: body, headers: { "stripe-signature": signature, "content-type": "application/json" } });
  expect((await send(sign("whsec_wrong"))).status()).toBe(400);
  expect((await send("")).status()).toBe(400);
  const good = await send(sign("whsec_e2e"));
  expect(good.status()).toBe(200);
  expect(await good.json()).toEqual({ result: "ignored" });
});
