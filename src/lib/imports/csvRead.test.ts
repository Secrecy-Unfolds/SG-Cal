import { describe, expect, it } from "vitest";
import { decodeCsv, detectDelimiter, normalizeHeader, parseCsv, unguardCell } from "@/lib/imports/csvRead";
import { parseCell } from "@/lib/imports/cells";
import { toCsv } from "@/lib/reports/csv";
import type { ImportColumn } from "@/lib/imports/types";

const rowsOf = (text: string) => {
  const r = parseCsv(text);
  if (!r.ok) throw new Error(r.error);
  return r.rows;
};

describe("decodeCsv", () => {
  it("reads UTF-8 and drops the BOM", () => {
    const bytes = new TextEncoder().encode("﻿name\r\nأحمد\r\n");
    const r = decodeCsv(bytes);
    expect(r).toEqual({ ok: true, text: "name\r\nأحمد\r\n" });
  });

  it("refuses a file that isn't UTF-8 (Excel's plain CSV in a Windows code page)", () => {
    const r = decodeCsv(new Uint8Array([0x6e, 0x61, 0x6d, 0x65, 0x0a, 0xc7, 0xcd, 0xe3, 0xcf]));
    expect(r.ok).toBe(false);
  });
});

describe("parseCsv", () => {
  it("handles quotes, doubled quotes, delimiters and line breaks inside cells", () => {
    expect(rowsOf('a,b,c\r\n"x, y","say ""hi""","line 1\nline 2"\r\n')).toEqual([
      ["a", "b", "c"],
      ["x, y", 'say "hi"', "line 1\nline 2"],
    ]);
  });

  it("accepts LF and CR line endings and a missing final newline", () => {
    expect(rowsOf("a,b\n1,2\r3,4")).toEqual([
      ["a", "b"],
      ["1", "2"],
      ["3", "4"],
    ]);
  });

  it("uses semicolons when the header line has more of them", () => {
    expect(detectDelimiter("a;b;c\n1,5;2;3")).toBe(";");
    expect(rowsOf("a;b\n1,5;x")).toEqual([
      ["a", "b"],
      ["1,5", "x"],
    ]);
  });

  it("drops empty lines, including Excel's trailing ;;; lines", () => {
    expect(rowsOf("a;b\n;\n1;2\n\n")).toEqual([
      ["a", "b"],
      ["1", "2"],
    ]);
  });

  it("reports a quote that never closes", () => {
    expect(parseCsv('a\n"open').ok).toBe(false);
  });

  it("reads back exactly what the report CSV writer wrote", () => {
    const csv = toCsv({
      kind: "table",
      columns: [
        { key: "name", header: "Name", type: "text" },
        { key: "phone", header: "Phone", type: "text" },
        { key: "salary", header: "Salary", type: "money" },
      ],
      rows: [{ name: 'Ali "Abu Salem", Jr.', phone: "+968 9123 4567", salary: "850.500" }],
    });
    const decoded = decodeCsv(new TextEncoder().encode(csv));
    if (!decoded.ok) throw new Error(decoded.error);
    const [header, row] = rowsOf(decoded.text);
    expect(header).toEqual(["Name", "Phone", "Salary"]);
    expect(row.map(unguardCell)).toEqual(['Ali "Abu Salem", Jr.', "+968 9123 4567", "850.500"]);
  });
});

describe("normalizeHeader", () => {
  it("ignores case, spaces and punctuation", () => {
    expect(normalizeHeader("Join date")).toBe(normalizeHeader("join_date"));
    expect(normalizeHeader(" JOIN-DATE ")).toBe("joindate");
  });
});

describe("parseCell", () => {
  const col = (type: ImportColumn["type"], choices?: string[]): ImportColumn => ({ key: "k", header: "K", type, choices });

  it("treats a blank cell as empty for every type", () => {
    expect(parseCell("  ", col("number"))).toEqual({ ok: true, value: null });
  });

  it("reads numbers, with Excel's thousands separator", () => {
    expect(parseCell("1,200.50", col("number"))).toEqual({ ok: true, value: 1200.5 });
    expect(parseCell("-3", col("integer"))).toEqual({ ok: true, value: -3 });
    expect(parseCell("1.5", col("integer")).ok).toBe(false);
    expect(parseCell("12,5", col("number")).ok).toBe(false);
    expect(parseCell("OMR 5", col("number")).ok).toBe(false);
  });

  it("only accepts real YYYY-MM-DD dates", () => {
    expect(parseCell("2026-02-28", col("date"))).toEqual({ ok: true, value: "2026-02-28" });
    expect(parseCell("2026-02-30", col("date")).ok).toBe(false);
    expect(parseCell("22/11/2026", col("date")).ok).toBe(false);
  });

  it("reads a date and time as Oman wall-clock time", () => {
    expect(parseCell("2026-11-22 9:05", col("datetime"))).toEqual({ ok: true, value: "2026-11-22T09:05" });
    expect(parseCell("2026-11-22T23:59:00", col("datetime"))).toEqual({ ok: true, value: "2026-11-22T23:59" });
    expect(parseCell("2026-11-22 24:00", col("datetime")).ok).toBe(false);
  });

  it("reads yes/no and choices in any letter case", () => {
    expect(parseCell("Yes", col("boolean"))).toEqual({ ok: true, value: true });
    expect(parseCell("0", col("boolean"))).toEqual({ ok: true, value: false });
    expect(parseCell("admin", col("choice", ["User", "Admin"]))).toEqual({ ok: true, value: "Admin" });
    expect(parseCell("Boss", col("choice", ["User", "Admin"])).ok).toBe(false);
  });

  it("splits a list of usernames on ; or , and drops repeats", () => {
    expect(parseCell(" ali; sara ,ali;", col("usernames"))).toEqual({ ok: true, value: ["ali", "sara"] });
  });
});
