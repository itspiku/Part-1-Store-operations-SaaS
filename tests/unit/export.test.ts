import { expect, test } from "vitest";
import { axisStep } from "@/components/sales-chart";
import { toCsv } from "@/lib/csv";
import { paidPerLine } from "@/server/services/api-orders";

test("CSV quotes what needs quoting and disarms formulas", () => {
  const csv = toCsv(["Name", "Note", "Count"], [
    ['Ann "Al" Lee', "one, two\nthree", 3],
    ['=HYPERLINK("http://evil.example")', "+1 555 0100", 0],
    [" @SUM(A1)", null, -5],
  ]);
  expect(csv).toBe(
    "\uFEFFName,Note,Count\r\n" +
    '"Ann ""Al"" Lee","one, two\nthree",3\r\n' +
    '"\'=HYPERLINK(""http://evil.example"")",\'+1 555 0100,0\r\n' +
    "' @SUM(A1),,-5\r\n",
  );
});

test("line shares add up to exactly what was paid for the items", () => {
  const lines = [{ quantity: 3, unitCents: 333 }, { quantity: 1, unitCents: 1 }, { quantity: 2, unitCents: 1999 }];
  for (let taxCents = 0; taxCents < 500; taxCents++) {
    const shares = paidPerLine({ subtotalCents: 4998, taxCents, paidCents: 1 }, lines);
    expect(shares.reduce((a, b) => a + b)).toBe(4998 + taxCents);
    expect(shares.every((share, i) => share >= lines[i].quantity * lines[i].unitCents)).toBe(true);
  }
  expect(paidPerLine({ subtotalCents: 0, taxCents: 0, paidCents: 5 }, [{ quantity: 1, unitCents: 0 }])).toEqual([0]);
  expect(paidPerLine({ subtotalCents: 100, taxCents: 8, paidCents: 0 }, [{ quantity: 1, unitCents: 100 }])).toEqual([0]);
});

test.each([[0, 100], [400, 100], [401, 200], [90_000, 50_000], [123_456, 50_000]])("chart axis for %i uses steps of %i", (max, step) => {
  expect(axisStep(max)).toBe(step);
});
