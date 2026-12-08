import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { toMuscatDateInput } from "@/lib/time";

// 0.5.96: "today" is Muscat's date. Before, 19 places (an invoice from a
// sales order, ledger entries, payments, goods receipts, form defaults…)
// took the UTC date, yesterday between midnight and 4 am in Muscat: an
// invoice at 1 am on 1 January was dated 31 December, last year.
describe("todayMuscat", () => {
  it("is Muscat's date, ahead of UTC's after 8 pm UTC", () => {
    expect(toMuscatDateInput(new Date("2026-12-31T21:30:00Z"))).toBe("2027-01-01");
    expect(toMuscatDateInput(new Date("2026-12-31T19:59:00Z"))).toBe("2026-12-31");
  });
});

describe("no UTC \"today\" in the code", () => {
  const SRC = path.resolve(__dirname, "..");
  const walk = (dir: string): string[] =>
    readdirSync(dir).flatMap((name) => {
      const p = path.join(dir, name);
      return statSync(p).isDirectory() ? walk(p) : /\.tsx?$/.test(p) && !p.endsWith(".test.ts") ? [p] : [];
    });
  // The current moment cut to a date or a month in UTC.
  const UTC_TODAY = /new Date\(\)\.toISOString\(\)\.(slice\(0, ?(7|10)\)|substring\(0, ?(7|10)\)|split\("T"\)\[0\])/;
  it("uses todayMuscat() (lib/time) instead", () => {
    const offenders = walk(SRC).flatMap((f) =>
      readFileSync(f, "utf8")
        .split("\n")
        .flatMap((line, i) => (UTC_TODAY.test(line) ? [`${path.relative(SRC, f)}:${i + 1}`] : []))
    );
    expect(offenders).toEqual([]);
  });
});
