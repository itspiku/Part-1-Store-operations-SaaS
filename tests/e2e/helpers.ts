import { randomBytes } from "node:crypto";
import { expect, type Browser, type Page } from "@playwright/test";

export const PASSWORD = "correct-horse-battery";

/** A separate browser profile with its own address, so login rate limits don't mix between tests. */
export async function newVisitor(browser: Browser): Promise<Page> {
  const [a, b, c] = randomBytes(3);
  const context = await browser.newContext({ extraHTTPHeaders: { "x-forwarded-for": `10.${a}.${b}.${c}` } });
  return context.newPage();
}

export async function signUp(page: Page, name: string, email?: string) {
  const address = email ?? `${name.toLowerCase().replace(/\W+/g, ".")}.${randomBytes(4).toString("hex")}@example.test`;
  if (!page.url().includes("/sign-up")) await page.goto("/sign-up");
  await page.getByLabel("Your name").fill(name);
  await page.getByLabel("Email").fill(address);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Create account" }).click();
  return address;
}

/** Signs up someone new and creates their store. Returns the store's path, such as /s/my-store. */
export async function ownerWithStore(browser: Browser, storeName: string) {
  const page = await newVisitor(browser);
  const email = await signUp(page, `${storeName} Owner`);
  await page.getByLabel("Store name").fill(storeName);
  await page.getByRole("button", { name: "Create store" }).click();
  await expect(page).toHaveURL(/\/s\/[a-z0-9-]+$/);
  await expect(page.getByRole("heading", { name: storeName, level: 1 })).toBeVisible();
  return { page, email, base: new URL(page.url()).pathname };
}

export async function createOrder(page: Page, base: string, options: { customer: string; paid?: boolean }) {
  await page.goto(`${base}/orders/new`);
  await page.getByLabel("New customer").check();
  await page.getByLabel("Name", { exact: true }).fill(options.customer);
  await page.getByLabel("Email").fill(`${randomBytes(4).toString("hex")}@example.test`);
  await page.getByLabel("Item", { exact: true }).fill("Blue mug");
  await page.getByLabel("Quantity").fill("2");
  await page.getByLabel("Price each").fill("12.50");
  await page.getByLabel("Tax").fill("2.00");
  if (options.paid ?? true) await page.getByLabel("already paid").check();
  await page.getByRole("button", { name: "Create order" }).click();
  await expect(page.getByRole("heading", { name: /Order #\d+/ })).toBeVisible();
  return new URL(page.url()).pathname;
}

export async function enterDemo(page: Page, role: "owner" | "manager" | "support") {
  await page.goto("/");
  await page.getByRole("button", { name: `Enter as ${role}` }).click();
  await expect(page.getByRole("heading", { name: "Northwind Coffee", level: 1 })).toBeVisible();
}
