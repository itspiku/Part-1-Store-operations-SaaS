export type Cell = string | number | null;

/**
 * Makes a file that Excel, Google Sheets and Numbers open correctly.
 *
 * A spreadsheet runs text that starts with = + - or @ as a formula, and names
 * come from customers. An apostrophe in front makes it plain text.
 */
export function toCsv(header: string[], rows: Cell[][]): string {
  const cell = (value: Cell) => {
    if (value === null) return "";
    if (typeof value === "number") return String(value);
    const text = /^[\s]*[=+\-@]/.test(value) ? `'${value}` : value;
    return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
  };
  // The first character tells Excel the file is UTF-8, so accents survive.
  return `\uFEFF${[header, ...rows].map((row) => row.map(cell).join(",")).join("\r\n")}\r\n`;
}
