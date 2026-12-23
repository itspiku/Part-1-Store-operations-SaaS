import { expect, test } from "vitest";
import { centsToInput, formatMoney, parseMoney } from "@/lib/money";
import { can, manageableRoles, permissions } from "@/lib/permissions";
import { planForStatus } from "@/lib/plans";
import { slugify } from "@/server/services/stores";

test.each([
  ["12.34", 1234], ["12.3", 1230], ["12", 1200], ["0.07", 7], ["1,250.00", 125000], [" 8.10 ", 810],
  ["", null], ["-1", null], ["1.234", null], ["1e3", null], ["abc", null], [".5", null],
])("parseMoney(%j) is %j", (input, cents) => expect(parseMoney(input)).toBe(cents));

test("money survives a round trip for every cent", () => {
  for (let cents = 0; cents < 2000; cents++) expect(parseMoney(centsToInput(cents))).toBe(cents);
  expect(formatMoney(123456, "USD")).toBe("$1,234.56");
});

test("support has only the permissions meant for it", () => {
  expect(permissions.filter((p) => can("support", p)).sort()).toEqual(
    ["customer:note", "customer:read", "invoice:read", "order:read", "refund:read", "refund:request"],
  );
  expect(permissions.filter((p) => !can("manager", p)).sort()).toEqual(["api:manage", "billing:manage", "store:manage"]);
  expect(permissions.every((p) => can("owner", p))).toBe(true);
  expect(manageableRoles("manager")).toEqual(["support"]);
  expect(manageableRoles("support")).toEqual([]);
});

test("only live subscriptions count as Pro", () => {
  for (const s of ["active", "trialing", "past_due"]) expect(planForStatus(s)).toBe("pro");
  for (const s of ["unpaid", "canceled", "incomplete", "incomplete_expired", "paused", "none", null]) expect(planForStatus(s)).toBe("free");
});

test("store names become safe web addresses", () => {
  expect(slugify("Café Olé & Sons!")).toBe("cafe-ole-sons");
  expect(slugify("日本")).toMatch(/^store-[0-9a-f]{6}$/);
  expect(slugify("x".repeat(39) + " yz")).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
});
