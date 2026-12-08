import { describe, expect, it } from "vitest";
import {
  applyMapping,
  guessMapping,
  guessMappingFromRows,
  lineKey,
  parseStatementAmount,
  parseStatementDate,
  rankCandidates,
  reconcileFigures,
  splitAgainstImported,
  suggestMatch,
  summarizeStatement,
  type BankCsvMapping,
} from "@/lib/bankStatementDisplay";

// 0.5.77 (A5 part 1): reading any bank's CSV with a mapping.
describe("parseStatementDate", () => {
  it("reads each format, and refuses what isn't a real date", () => {
    expect(parseStatementDate("05/12/2026", "DD/MM/YYYY")).toBe("2026-12-05");
    expect(parseStatementDate("12/05/2026", "MM/DD/YYYY")).toBe("2026-12-05");
    expect(parseStatementDate("2026-12-05", "YYYY-MM-DD")).toBe("2026-12-05");
    expect(parseStatementDate("05-12-26", "DD-MM-YYYY")).toBe("2026-12-05");
    expect(parseStatementDate("05.12.2026", "DD.MM.YYYY")).toBe("2026-12-05");
    expect(parseStatementDate("05-Dec-2026", "DD-MMM-YYYY")).toBe("2026-12-05");
    expect(parseStatementDate("5 December 2026", "DD MMM YYYY")).toBe("2026-12-05");
    expect(parseStatementDate("31/02/2026", "DD/MM/YYYY")).toBeNull();
    expect(parseStatementDate("Opening balance", "DD/MM/YYYY")).toBeNull();
  });
});

describe("parseStatementAmount", () => {
  it("reads the ways banks write amounts", () => {
    expect(parseStatementAmount("1,234.500")).toBe(1234.5);
    expect(parseStatementAmount("-12.5")).toBe(-12.5);
    expect(parseStatementAmount("(12.500)")).toBe(-12.5);
    expect(parseStatementAmount("12.500 DR")).toBe(-12.5);
    expect(parseStatementAmount("12.500 CR")).toBe(12.5);
    expect(parseStatementAmount("OMR 12.345")).toBe(12.345);
    expect(parseStatementAmount("")).toBe(0);
    expect(parseStatementAmount("twelve")).toBeNull();
  });
});

describe("guessMapping and applyMapping", () => {
  const rows = [
    ["Bank Muscat — account statement", "", "", "", ""],
    ["Date", "Narration", "Debit", "Credit", "Balance"],
    ["01/12/2026", "Opening", "", "", "1,000.000"],
    ["02/12/2026", "Card payment ZZ", "12.345", "", "987.655"],
    ["03/12/2026", "Transfer in ZZ", "", "500.000", "1,487.655"],
    ["", "", "", "", ""],
    ["xx/12/2026", "Bad row", "1.000", "", ""],
  ];

  it("guesses debit / credit columns, then reads the rows", () => {
    const guess = guessMapping(rows[1]);
    expect(guess).toMatchObject({ date: "Date", description: "Narration", amountMode: "split", moneyIn: "Credit", moneyOut: "Debit", balance: "Balance" });
    const out = applyMapping(rows, { ...guess, headerRow: 2 });
    expect(out.lines).toEqual([
      { lineNo: 4, date: "2026-12-02", description: "Card payment ZZ", reference: "", amount: -12.345, balance: 987.655 },
      { lineNo: 5, date: "2026-12-03", description: "Transfer in ZZ", reference: "", amount: 500, balance: 1487.655 },
    ]);
    expect(out.problems).toEqual([{ row: 7, message: '"xx/12/2026" isn\'t a date in the DD/MM/YYYY format' }]);
    // The whole-file guess finds the header row under the bank's title.
    expect(guessMappingFromRows(rows)).toMatchObject({ headerRow: 2, date: "Date", moneyOut: "Debit" });
    expect(summarizeStatement(out.lines)).toEqual({
      periodStart: "2026-12-02",
      periodEnd: "2026-12-03",
      moneyIn: 500,
      moneyOut: 12.345,
      openingBalance: 1000,
      closingBalance: 1487.655,
    });
  });

  it("reads a single signed amount column, and says which columns are missing", () => {
    const single: BankCsvMapping = { headerRow: 1, date: "Date", dateFormat: "YYYY-MM-DD", description: "Details", reference: "Ref", amountMode: "single", amount: "Amount", moneyIn: null, moneyOut: null, balance: null };
    const out = applyMapping([["Date", "Details", "Ref", "Amount"], ["2026-12-04", "Bank charge", "BC1", "-1.500"]], single);
    expect(out.lines).toEqual([{ lineNo: 2, date: "2026-12-04", description: "Bank charge", reference: "BC1", amount: -1.5, balance: null }]);
    expect(applyMapping([["When", "What"]], single).problems[0].message).toBe("Choose the column for: Date, Description, Amount");
  });

  it("works out the balances from a newest-first file, and keys a line for duplicates", () => {
    const lines = [
      { lineNo: 2, date: "2026-12-03", description: "B", reference: "", amount: 500, balance: 1487.655 },
      { lineNo: 3, date: "2026-12-02", description: "A", reference: "", amount: -12.345, balance: 987.655 },
    ];
    expect(summarizeStatement(lines)).toMatchObject({ openingBalance: 1000, closingBalance: 1487.655 });
    expect(lineKey({ date: "2026-12-02", amount: -12.345, description: "  Card   Payment " })).toBe("2026-12-02|-12345|card payment");
  });
});

// 0.5.78 (A5 part 2): suggesting the books' line for a statement line.
describe("rankCandidates and suggestMatch", () => {
  const books = [
    { journalLineId: 1, entryId: 11, date: "2026-12-01", description: "ZZ office rent December", amount: -250 },
    { journalLineId: 2, entryId: 12, date: "2026-12-03", description: "ZZ card payment fuel", amount: -12.345 },
    { journalLineId: 3, entryId: 13, date: "2026-12-04", description: "Fuel", amount: -12.345 },
    { journalLineId: 4, entryId: 14, date: "2026-11-01", description: "ZZ card payment", amount: -12.345 },
    { journalLineId: 5, entryId: 15, date: "2026-12-02", description: "ZZ transfer in", amount: 500 },
  ];
  const line = { date: "2026-12-02", amount: -12.345, description: "POS card payment ZZ", reference: "" };

  it("keeps the same amount only, within 30 days, nearest date first, then the most words in common", () => {
    // 4 (2026-11-01) is 31 days away: out of the window.
    expect(rankCandidates(line, books).map((c) => [c.journalLineId, c.days, c.common])).toEqual([
      [2, 1, 2],
      [3, 2, 0],
    ]);
    // Two on the same day: the one sharing more words wins.
    const sameDay = [
      { journalLineId: 6, entryId: 16, date: "2026-12-02", description: "Fuel", amount: -12.345 },
      { journalLineId: 7, entryId: 17, date: "2026-12-02", description: "Card payment", amount: -12.345 },
    ];
    expect(rankCandidates(line, sameDay).map((c) => c.journalLineId)).toEqual([7, 6]);
  });

  it("suggests the best within a week, and nothing when the nearest is further", () => {
    expect(suggestMatch(line, books)?.journalLineId).toBe(2);
    expect(suggestMatch({ ...line, date: "2026-11-20" }, books.filter((b) => b.journalLineId !== 4))).toBeNull();
    expect(suggestMatch({ ...line, amount: -1 }, books)).toBeNull();
  });
});

// 0.5.79: duplicates are counted, so real repeats in one file stay.
describe("splitAgainstImported", () => {
  const atm = { date: "2026-12-03", amount: -20, description: "ATM withdrawal" };
  const fee = { date: "2026-12-03", amount: -0.5, description: "ATM fee" };

  it("keeps two identical withdrawals in one file", () => {
    expect(splitAgainstImported([atm, { ...atm }, fee], new Map())).toEqual({ fresh: [atm, atm, fee], duplicates: [] });
  });

  it("leaves out only as many as earlier statements already hold", () => {
    const one = new Map([[lineKey(atm), 1]]);
    expect(splitAgainstImported([atm, { ...atm }, fee], one)).toEqual({ fresh: [atm, fee], duplicates: [atm] });
    const both = new Map([[lineKey(atm), 2], [lineKey(fee), 1]]);
    expect(splitAgainstImported([atm, { ...atm }, fee], both)).toEqual({ fresh: [], duplicates: [atm, atm, fee] });
  });
});

// 0.5.80 (A5 part 4): the reconciliation's arithmetic.
describe("reconcileFigures", () => {
  // Books: the opening balance (history, before the first statement), a
  // transfer in, a cheque not yet cleared, and fuel booked after the
  // statement's last day though the bank took it on 1 Dec.
  const books = [
    { id: 1, entryId: 1, date: "2026-11-30", description: "Opening balance", amount: 1000, matchedOn: null },
    { id: 2, entryId: 2, date: "2026-12-02", description: "Transfer in", amount: 500, matchedOn: "2026-12-02" },
    { id: 3, entryId: 3, date: "2026-12-03", description: "Cheque 101", amount: -50, matchedOn: null },
    { id: 4, entryId: 4, date: "2026-12-05", description: "Fuel", amount: -12.345, matchedOn: "2026-12-01" },
  ];
  const statementLines = [
    { id: 11, date: "2026-12-01", description: "POS fuel", amount: -12.345, matched: true },
    { id: 12, date: "2026-12-02", description: "Transfer in", amount: 500, matched: true },
    { id: 13, date: "2026-12-03", description: "Bank charge", amount: -1.5, matched: false },
  ];
  const base = { periodEnd: "2026-12-03", closingBalance: 1486.155, firstStart: "2026-12-01", firstOpening: 1000, books, statementLines };

  it("explains the whole gap", () => {
    const r = reconcileFigures(base);
    expect(r.booksBalance).toBe(1450);
    expect(r.notInBooks.total).toBe(-1.5);
    expect(r.notOnStatement).toMatchObject({ total: -50, lines: [{ id: 3 }] });
    expect(r.bookedLater).toMatchObject({ total: -12.345, lines: [{ id: 4 }] });
    expect(r.opening).toEqual({ firstStart: "2026-12-01", statementOpening: 1000, books: 1000, difference: 0 });
    expect(r.expectedClosing).toBe(1486.155);
    expect(r.unexplained).toBe(0);
  });

  it("shows what's left unexplained, and the difference from before the statements", () => {
    expect(reconcileFigures({ ...base, closingBalance: 1480 }).unexplained).toBe(-6.155);
    const r = reconcileFigures({ ...base, firstOpening: 1100, closingBalance: 1586.155 });
    expect(r.opening.difference).toBe(100);
    expect(r.unexplained).toBe(0);
  });

  it("can't work it out without the balances", () => {
    expect(reconcileFigures({ ...base, firstOpening: null })).toMatchObject({ expectedClosing: null, unexplained: null });
    expect(reconcileFigures({ ...base, closingBalance: null })).toMatchObject({ expectedClosing: 1486.155, unexplained: null });
  });
});
