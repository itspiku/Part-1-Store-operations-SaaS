import { expect, test } from "@playwright/test";
import { enterDemo, ownerWithStore } from "./helpers";

test("the support chats open signed in, but not from the shared demo", async ({ browser, page: demo }) => {
  const { page, base } = await ownerWithStore(browser, "Chat Shop");
  await page.getByRole("link", { name: "Refunds" }).click();
  await expect(page.getByRole("link", { name: "Open support chats" })).toHaveAttribute("href", `${base}/support-chats/open`);
  const opened = await page.request.get(`${base}/support-chats/open`, { maxRedirects: 0 });
  expect(opened.status()).toBe(303);
  expect(opened.headers().location).toMatch(/^http:\/\/localhost:9\/#entry=[^.]+\.[^.]+\.[^.]+$/);

  await enterDemo(demo, "owner");
  await demo.goto("/s/northwind-coffee/refunds");
  await expect(demo.getByRole("heading", { name: "Refunds", level: 1 })).toBeVisible();
  await expect(demo.getByRole("link", { name: "Open support chats" })).toHaveCount(0);
  expect((await demo.request.get("/s/northwind-coffee/support-chats/open", { maxRedirects: 0 })).status()).toBe(404);
});
