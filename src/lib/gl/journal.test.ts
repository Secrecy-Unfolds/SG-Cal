import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// lib/gl/journal.ts (0.5.43): what posting and reversing check before they
// write, and what they write. The database's own checks (balance,
// no edits) were tried on the dev branch; see the roadmap's slice 1 notes.

const query = vi.fn();
const clientQuery = vi.fn();
vi.mock("@/lib/db", () => ({
  query: (...a: unknown[]) => query(...a),
  withTransaction: (fn: (c: unknown) => unknown) => fn({ query: (...a: unknown[]) => clientQuery(...a) }),
}));
vi.mock("@/lib/settings", () => ({ getBaseCurrency: async () => "OMR" }));
vi.mock("@/lib/currencies", () => ({ listCurrencies: async () => ["OMR", "USD", "EUR"] }));
const closed = vi.fn();
vi.mock("@/lib/periodClosing", () => ({ isDateInClosedPeriod: (d: string) => closed(d) }));
vi.mock("@/lib/exchangeRates", () => ({
  getExchangeRateSnapshot: async () => ({ current: {}, history: [{ currency: "USD", effectiveMonth: "2026-11-01", rate: 0.3845 }] }),
}));

import { isValidIsoDate, postJournalEntry, reverseJournalEntry, trialBalance } from "@/lib/gl/journal";
import { isGlError } from "@/lib/gl/errors";

const actor = { id: 7, username: "zz_super" };
const accounts = [
  { id: 1, code: "1110", is_group: false, is_active: true },
  { id: 2, code: "6900", is_group: false, is_active: true },
  { id: 3, code: "1000", is_group: true, is_active: true },
  { id: 4, code: "6830", is_group: false, is_active: false },
];

beforeEach(() => {
  closed.mockResolvedValue(false);
  query.mockImplementation(async (sql: string, params: unknown[]) => {
    if (sql.includes("FROM gl_accounts WHERE id = ANY")) {
      const ids = params[0] as number[];
      return { rows: accounts.filter((a) => ids.includes(a.id)) };
    }
    return { rows: [] };
  });
  clientQuery.mockImplementation(async (sql: string) => (sql.includes("INSERT INTO gl_journal_entries") ? { rows: [{ id: 42 }] } : { rows: [] }));
});
afterEach(() => vi.clearAllMocks());

async function refusal(p: Promise<unknown>): Promise<{ message: string; status: number }> {
  try {
    await p;
  } catch (err) {
    if (isGlError(err)) return { message: err.message, status: err.status };
    throw err;
  }
  throw new Error("expected a refusal");
}

const entry = (over: Partial<Parameters<typeof postJournalEntry>[0]> = {}) => ({
  date: "2026-11-28",
  description: "Opening bank balance",
  currency: "OMR",
  lines: [
    { accountId: 1, debit: 500, credit: 0 },
    { accountId: 2, debit: 0, credit: 500 },
  ],
  actor,
  ...over,
});

describe("postJournalEntry", () => {
  it("writes the entry and its lines, with base amounts, in one transaction", async () => {
    await expect(postJournalEntry(entry())).resolves.toBe(42);
    const [headSql, head] = clientQuery.mock.calls[0];
    expect(headSql).toContain("INSERT INTO gl_journal_entries");
    expect(head).toEqual(["2026-11-28", "Opening bank balance", "manual", null, "", null, 7, "zz_super"]);
    const [linesSql, lines] = clientQuery.mock.calls[1];
    expect(linesSql).toContain("INSERT INTO gl_journal_lines");
    expect(lines[0]).toBe(42);
    expect(lines[1]).toEqual([1, 2]); // line numbers
    expect(lines[2]).toEqual([1, 2]); // accounts
    expect(lines[4]).toEqual(["OMR", "OMR"]);
    expect(lines[7]).toEqual([1, 1]); // rate
    expect(lines[8]).toEqual([500, 0]); // debit_base
    expect(lines[9]).toEqual([0, 500]); // credit_base
  });

  it("converts another currency at its month's rate", async () => {
    await postJournalEntry(
      entry({ currency: "usd", lines: [{ accountId: 2, debit: 100, credit: 0 }, { accountId: 1, debit: 0, credit: 100 }] })
    );
    const lines = clientQuery.mock.calls[1][1];
    expect(lines[4]).toEqual(["USD", "USD"]);
    expect(lines[7]).toEqual([0.3845, 0.3845]);
    expect(lines[8]).toEqual([38.45, 0]);
    expect(lines[9]).toEqual([0, 38.45]);
  });

  it("refuses a currency with no rate for that month", async () => {
    const r = await refusal(postJournalEntry(entry({ currency: "EUR" })));
    expect(r.status).toBe(409);
    expect(r.message).toMatch(/no exchange rate from EUR to OMR for 2026-11/);
    expect(clientQuery).not.toHaveBeenCalled();
  });

  it("refuses a currency the app doesn't know", async () => {
    expect((await refusal(postJournalEntry(entry({ currency: "XYZ" })))).status).toBe(400);
  });

  it("refuses a date inside a closed period, unless converting history", async () => {
    closed.mockResolvedValue(true);
    const r = await refusal(postJournalEntry(entry()));
    expect(r.status).toBe(409);
    expect(r.message).toMatch(/closed period/);
    await expect(postJournalEntry(entry({ allowClosedPeriod: true }))).resolves.toBe(42);
  });

  it("refuses a group heading, an inactive account and a missing one", async () => {
    const group = await refusal(postJournalEntry(entry({ lines: [{ accountId: 3, debit: 5, credit: 0 }, { accountId: 2, debit: 0, credit: 5 }] })));
    expect(group.message).toMatch(/1000 is a group heading/);
    const inactive = await refusal(postJournalEntry(entry({ lines: [{ accountId: 4, debit: 5, credit: 0 }, { accountId: 2, debit: 0, credit: 5 }] })));
    expect(inactive.message).toMatch(/6830 is inactive/);
    const missing = await refusal(postJournalEntry(entry({ lines: [{ accountId: 99, debit: 5, credit: 0 }, { accountId: 2, debit: 0, credit: 5 }] })));
    expect(missing.status).toBe(409);
  });

  it("refuses unbalanced lines and a bad date before touching the database", async () => {
    const r = await refusal(postJournalEntry(entry({ lines: [{ accountId: 1, debit: 5, credit: 0 }, { accountId: 2, debit: 0, credit: 4 }] })));
    expect(r.status).toBe(400);
    expect((await refusal(postJournalEntry(entry({ date: "2026-02-30" })))).message).toMatch(/valid date/);
    expect(query).not.toHaveBeenCalled();
  });

  it("posts inside the caller's transaction when given its client", async () => {
    const own = vi.fn(async (sql: string) => (sql.includes("INSERT INTO gl_journal_entries") ? { rows: [{ id: 9 }] } : { rows: [] }));
    await expect(postJournalEntry(entry(), { query: own } as never)).resolves.toBe(9);
    expect(own).toHaveBeenCalledTimes(2);
    expect(clientQuery).not.toHaveBeenCalled();
  });
});

describe("reverseJournalEntry", () => {
  const original = (over: Record<string, unknown> = {}) => ({
    id: 10,
    entry_date: "2026-11-20",
    description: "Rent",
    source_type: "manual",
    source_id: null,
    source_event: "",
    reverses_entry_id: null,
    reversed_by_entry_id: null,
    created_by_username: "zz_super",
    created_at: "2026-11-20 09:00",
    currency: "USD",
    total: "100.00",
    total_base: "38.450",
    line_count: 2,
    ...over,
  });
  const lines = [
    { id: 1, line_no: 1, account_id: 2, account_code: "6900", account_name: "G&A", description: "rent", currency: "USD", debit: "100.00", credit: "0.00", rate_to_base: "0.384500", debit_base: "38.450", credit_base: "0.000" },
    { id: 2, line_no: 2, account_id: 1, account_code: "1110", account_name: "Bank", description: "", currency: "USD", debit: "0.00", credit: "100.00", rate_to_base: "0.384500", debit_base: "0.000", credit_base: "38.450" },
  ];
  function withOriginal(over: Record<string, unknown> = {}) {
    query.mockImplementation(async (sql: string) => {
      if (sql.includes("FROM gl_journal_lines l JOIN gl_accounts")) return { rows: lines };
      if (sql.includes("FROM gl_journal_entries e")) return { rows: [original(over)] };
      return { rows: [] };
    });
  }

  it("posts the mirror entry at the original's rate and base amounts", async () => {
    withOriginal();
    await expect(reverseJournalEntry(10, { date: "2026-11-28", reason: "Wrong account", actor })).resolves.toBe(42);
    const head = clientQuery.mock.calls[0][1];
    expect(head.slice(0, 6)).toEqual(["2026-11-28", "Reversal of JE-00010: Wrong account", "reversal", 10, "", 10]);
    const l = clientQuery.mock.calls[1][1];
    expect(l[5]).toEqual([0, 100]); // debit ← credit
    expect(l[6]).toEqual([100, 0]); // credit ← debit
    expect(l[7]).toEqual([0.3845, 0.3845]);
    expect(l[8]).toEqual([0, 38.45]);
    expect(l[9]).toEqual([38.45, 0]);
  });

  it("refuses to reverse twice, to reverse a reversal, or a missing entry", async () => {
    withOriginal({ reversed_by_entry_id: 11 });
    expect((await refusal(reverseJournalEntry(10, { date: "2026-11-28", reason: "x", actor }))).message).toMatch(/already reversed by JE-00011/);
    withOriginal({ reverses_entry_id: 3 });
    expect((await refusal(reverseJournalEntry(10, { date: "2026-11-28", reason: "x", actor }))).message).toMatch(/itself a reversal/);
    query.mockResolvedValue({ rows: [] });
    expect((await refusal(reverseJournalEntry(10, { date: "2026-11-28", reason: "x", actor }))).status).toBe(404);
  });

  it("needs a reason, a date not before the original, and an open period", async () => {
    withOriginal();
    expect((await refusal(reverseJournalEntry(10, { date: "2026-11-28", reason: " ", actor }))).message).toMatch(/Say why/);
    expect((await refusal(reverseJournalEntry(10, { date: "2026-11-19", reason: "x", actor }))).message).toMatch(/before the entry/);
    closed.mockResolvedValue(true);
    expect((await refusal(reverseJournalEntry(10, { date: "2026-11-28", reason: "x", actor }))).status).toBe(409);
  });

  it("answers 409 when someone else reversed it a moment ago", async () => {
    withOriginal();
    clientQuery.mockImplementation(async (sql: string) => {
      if (sql.includes("INSERT INTO gl_journal_entries")) throw Object.assign(new Error("duplicate"), { code: "23505" });
      return { rows: [] };
    });
    expect((await refusal(reverseJournalEntry(10, { date: "2026-11-28", reason: "x", actor }))).message).toMatch(/a moment ago/);
  });
});

describe("trialBalance", () => {
  it("puts each balance on its side and totals both", async () => {
    query.mockImplementation(async (sql: string) =>
      sql.includes("FROM gl_journal_lines l")
        ? {
            rows: [
              { account_id: 1, code: "1110", name: "Bank", account_type: "asset", net: "461.550" },
              { account_id: 2, code: "3100", name: "Share capital", account_type: "equity", net: "-500.000" },
              { account_id: 3, code: "6900", name: "G&A", account_type: "expense", net: "38.450" },
              { account_id: 4, code: "6830", name: "FX", account_type: "expense", net: "0.000" },
            ],
          }
        : { rows: [] }
    );
    const tb = await trialBalance("2026-11-30");
    expect(tb.rows.map((r) => [r.code, r.debit, r.credit])).toEqual([
      ["1110", 461.55, 0],
      ["3100", 0, 500],
      ["6900", 38.45, 0],
    ]);
    expect(tb.totalDebit).toBe(500);
    expect(tb.totalCredit).toBe(500);
    expect(tb.baseCurrency).toBe("OMR");
  });
});

describe("isValidIsoDate", () => {
  it("accepts real dates only", () => {
    expect(isValidIsoDate("2026-11-28")).toBe(true);
    expect(isValidIsoDate("2026-02-29")).toBe(false);
    expect(isValidIsoDate("2028-02-29")).toBe(true);
    expect(isValidIsoDate("28/11/2026")).toBe(false);
    expect(isValidIsoDate(null)).toBe(false);
  });
});
