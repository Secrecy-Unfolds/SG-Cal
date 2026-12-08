import { describe, expect, it } from "vitest";
import { CSV_BOM, csvCell, toCsv } from "./csv";
import type { ReportColumn, ReportTable } from "./types";

const text: ReportColumn = { key: "t", header: "T", type: "text" };
const money: ReportColumn = { key: "m", header: "M", type: "money", currencyKey: "c" };
const integer: ReportColumn = { key: "i", header: "I", type: "integer" };
const date: ReportColumn = { key: "d", header: "D", type: "date" };

describe("csvCell", () => {
  it("writes empty for null and empty", () => {
    expect(csvCell(null, text)).toBe("");
    expect(csvCell("", money)).toBe("");
  });

  it("keeps numbers raw: no separators, no currency, stored decimals kept", () => {
    expect(csvCell(1234.5, money)).toBe("1234.5");
    expect(csvCell("1234.50", money)).toBe("1234.50");
    expect(csvCell("-20.00", money)).toBe("-20.00");
    expect(csvCell(7, integer)).toBe("7");
    expect(csvCell(Number.NaN, integer)).toBe("");
  });

  it("writes dates as given (YYYY-MM-DD)", () => {
    expect(csvCell("2026-11-17", date)).toBe("2026-11-17");
  });

  it("quotes commas, quotes and line breaks", () => {
    expect(csvCell("Oman, Muscat", text)).toBe('"Oman, Muscat"');
    expect(csvCell('6" pipe', text)).toBe('"6"" pipe"');
    expect(csvCell("line1\nline2", text)).toBe('"line1\nline2"');
  });

  it("neutralises text that would run as a spreadsheet formula, never numbers", () => {
    expect(csvCell("=HYPERLINK(1)", text)).toBe("'=HYPERLINK(1)");
    expect(csvCell("+968 9999", text)).toBe("'+968 9999");
    expect(csvCell("@sum", text)).toBe("'@sum");
    expect(csvCell("-5", money)).toBe("-5");
  });

  it("keeps Arabic text untouched", () => {
    expect(csvCell("محمد", text)).toBe("محمد");
  });
});

describe("toCsv", () => {
  it("starts with a BOM, has a header row and CRLF line endings", () => {
    const table: ReportTable = {
      kind: "table",
      columns: [text, money, { key: "c", header: "Currency", type: "text" }],
      rows: [
        { t: "Drill", m: "250.00", c: "OMR" },
        { t: "Pump, small", m: null, c: "USD" },
      ],
    };
    expect(toCsv(table)).toBe(`${CSV_BOM}T,M,Currency\r\nDrill,250.00,OMR\r\n"Pump, small",,USD\r\n`);
  });
});
