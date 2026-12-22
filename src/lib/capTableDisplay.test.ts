import { describe, expect, it } from "vitest";
import {
  PERCENT_UNITS,
  applyRoundPlan,
  capTableRows,
  capTotals,
  classTotals,
  conversionPrice,
  convertibleAmountOn,
  dilutionHistory,
  holdingsOf,
  parseCapClassInput,
  parseCapConvertibleInput,
  parseCapEventInput,
  parseCapHolderInput,
  planCapEvent,
  planRoundIssue,
  rebaseLines,
  roundUnitPrice,
  unitsForAmount,
  type CapBasis,
  type CapEventInput,
  type CapHolderKind,
  type Holding,
} from "@/lib/capTableDisplay";

const TODAY = "2026-12-22";
const ORD = 1;
const PREF = 2;
// holders: 1, 2 founders; 3 an investor; 4 an employee; 9 the pool
const holders = new Map<number, { kind: CapHolderKind; name: string }>([
  [1, { kind: "founder", name: "Founder A" }],
  [2, { kind: "founder", name: "Founder B" }],
  [3, { kind: "investor", name: "Investor C" }],
  [4, { kind: "employee", name: "Employee D" }],
  [9, { kind: "pool", name: "Option pool" }],
]);

function ctx(holdings: Holding[], basis: CapBasis = "percent") {
  return { basis, holdings, holders, classIds: new Set([ORD, PREF]), poolHolderId: 9 };
}

function plan(input: CapEventInput, holdings: Holding[], basis: CapBasis = "percent") {
  const p = planCapEvent(input, ctx(holdings, basis));
  if (!p.ok) throw new Error(p.error);
  return p.lines;
}

function parsed(body: unknown, basis: CapBasis = "percent"): CapEventInput {
  const p = parseCapEventInput(body, basis, TODAY);
  if (!p.ok) throw new Error(p.error);
  return p.value;
}

// 60 / 40 between the founders, percent-based.
function opening(): Holding[] {
  const input = parsed({
    kind: "opening",
    basis: "percent",
    lines: [
      { holderId: 1, classId: ORD, quantity: 60 },
      { holderId: 2, classId: ORD, quantity: 40 },
    ],
  });
  return holdingsOf(plan(input, []));
}

const pctOfHolder = (holdings: Holding[], holderId: number) => capTableRows(holdings).find((r) => r.holder_id === holderId)?.fdPct ?? 0;

describe("the opening", () => {
  it("turns % into units, 100% = PERCENT_UNITS", () => {
    const h = opening();
    expect(capTotals(h).fullyDiluted).toBe(PERCENT_UNITS);
    expect(pctOfHolder(h, 1)).toBeCloseTo(60, 9);
  });

  it("must add up to exactly 100%", () => {
    const p = parseCapEventInput(
      { kind: "opening", basis: "percent", lines: [{ holderId: 1, classId: ORD, quantity: 60 }, { holderId: 2, classId: ORD, quantity: 39.999 }] },
      "percent",
      TODAY
    );
    expect(p).toEqual({ ok: false, error: "The lines add up to 99.999%: they must add up to 100.000%" });
  });

  it("can open share-based with a pool", () => {
    const input = parsed({
      kind: "opening",
      basis: "shares",
      lines: [
        { holderId: 1, classId: ORD, quantity: 9000 },
        { instrument: "pool", quantity: 1000 },
      ],
    });
    const h = holdingsOf(plan(input, [], "shares"));
    expect(capTotals(h)).toEqual({ issued: 9000, options: 0, pool: 1000, fullyDiluted: 10000 });
  });

  it("refuses a second opening, a duplicate line and a fourth decimal", () => {
    const input = parsed({ kind: "opening", basis: "percent", lines: [{ holderId: 1, classId: ORD, quantity: 100 }] });
    expect(planCapEvent(input, ctx(opening()))).toEqual({ ok: false, error: "The cap table already has its opening holdings." });
    const dup = parseCapEventInput(
      { kind: "opening", basis: "percent", lines: [{ holderId: 1, classId: ORD, quantity: 50 }, { holderId: 1, classId: ORD, quantity: 50 }] },
      "percent",
      TODAY
    );
    expect(dup.ok).toBe(false);
    const dec = parseCapEventInput({ kind: "opening", basis: "percent", lines: [{ holderId: 1, classId: ORD, quantity: 99.9995 }] }, "percent", TODAY);
    expect(dec).toEqual({ ok: false, error: "The shares % can have at most 3 decimals" });
  });
});

describe("entries while percent-based", () => {
  it("new shares give the holder that % and dilute the rest", () => {
    const h = opening();
    const after = holdingsOf([...h, ...plan(parsed({ kind: "issue", holderId: 3, classId: ORD, quantity: 20 }), h)]);
    expect(pctOfHolder(after, 3)).toBeCloseTo(20, 6);
    expect(pctOfHolder(after, 1)).toBeCloseTo(48, 6);
    expect(pctOfHolder(after, 2)).toBeCloseTo(32, 6);
  });

  it("a transfer moves percentage points; (nearly) all takes exactly all", () => {
    const h = opening();
    const t1 = holdingsOf([...h, ...plan(parsed({ kind: "transfer", fromHolderId: 1, toHolderId: 3, classId: ORD, quantity: 10 }), h)]);
    expect(pctOfHolder(t1, 1)).toBeCloseTo(50, 9);
    expect(pctOfHolder(t1, 3)).toBeCloseTo(10, 9);
    const all = holdingsOf([...t1, ...plan(parsed({ kind: "transfer", fromHolderId: 2, toHolderId: 3, classId: ORD, quantity: 40 }), t1)]);
    expect(capTableRows(all).some((r) => r.holder_id === 2)).toBe(false);
    const tooMuch = planCapEvent(parsed({ kind: "transfer", fromHolderId: 2, toHolderId: 3, classId: ORD, quantity: 41 }), ctx(h));
    expect(tooMuch).toEqual({ ok: false, error: "Founder B's holding in that class is only 40.000%." });
  });

  it("the pool is set to a % of fully diluted, and options come out of it", () => {
    const h = opening();
    const pooled = holdingsOf([...h, ...plan(parsed({ kind: "pool", quantity: 10 }), h)]);
    expect(pctOfHolder(pooled, 9)).toBeCloseTo(10, 6);
    expect(pctOfHolder(pooled, 1)).toBeCloseTo(54, 6);
    const granted = holdingsOf([...pooled, ...plan(parsed({ kind: "grant", holderId: 4, quantity: 2 }), pooled)]);
    expect(pctOfHolder(granted, 4)).toBeCloseTo(2, 6);
    expect(pctOfHolder(granted, 9)).toBeCloseTo(8, 6);
    // issued-only leaves options and the pool out
    expect(capTableRows(granted).find((r) => r.holder_id === 1)?.issuedPct).toBeCloseTo(60, 6);
    const exercised = holdingsOf([...granted, ...plan(parsed({ kind: "exercise", holderId: 4, classId: ORD, quantity: 1 }), granted)]);
    expect(capTotals(exercised).options).toBeCloseTo(capTotals(granted).options / 2, 3);
    const returned = holdingsOf([...exercised, ...plan(parsed({ kind: "forfeit", holderId: 4, quantity: 1 }), exercised)]);
    expect(capTotals(returned).options).toBe(0);
    expect(pctOfHolder(returned, 9)).toBeCloseTo(9, 6);
    const tooMany = planCapEvent(parsed({ kind: "grant", holderId: 4, quantity: 12 }), ctx(pooled));
    expect(tooMany.ok).toBe(false);
  });

  it("refuses the pool as a holder of shares, and an exercise price per share", () => {
    const h = opening();
    expect(planCapEvent(parsed({ kind: "issue", holderId: 9, classId: ORD, quantity: 5 }), ctx(h))).toEqual({
      ok: false,
      error: "The option pool can't hold shares or options itself.",
    });
    expect(parseCapEventInput({ kind: "grant", holderId: 4, quantity: 1, strike: 1 }, "percent", TODAY)).toEqual({
      ok: false,
      error: "An exercise price per share needs the cap table in shares",
    });
  });

  it("refuses a future date and entries before the opening", () => {
    expect(parseCapEventInput({ kind: "pool", quantity: 5, happenedOn: "2026-12-23" }, "percent", TODAY)).toEqual({
      ok: false,
      error: "The date can't be in the future",
    });
    expect(planCapEvent(parsed({ kind: "pool", quantity: 5 }), ctx([]))).toEqual({ ok: false, error: "Record the opening holdings first." });
  });
});

describe("funding rounds", () => {
  it("prices at pre-money ÷ fully diluted and issues for the money", () => {
    const h = opening();
    expect(roundUnitPrice(2_000_000, PERCENT_UNITS)).toBe(2);
    const p = planRoundIssue({
      basis: "percent",
      holdings: h,
      preMoney: 2_000_000,
      roundCurrency: "OMR",
      fixedPrice: null,
      entries: [
        { ref: 11, holder_id: 3, name: "Investor C", amount: 400_000, currency: "OMR" },
        { ref: 12, holder_id: null, name: "New fund", amount: 100_000, currency: "OMR" },
        { ref: 13, holder_id: null, name: "Dollar fund", amount: 50_000, currency: "USD" },
        { ref: 14, holder_id: null, name: "No money", amount: null, currency: null },
      ],
      convertibles: [],
      onDate: TODAY,
    });
    if (!p.ok) throw new Error(p.error);
    expect(p.price).toBe(2);
    expect(p.lines.map((l) => [l.name, l.units])).toEqual([
      ["Investor C", 200_000],
      ["New fund", 50_000],
    ]);
    expect(p.skipped.map((s) => s.name)).toEqual(["Dollar fund", "No money"]);
    const after = applyRoundPlan(h, p.lines, PREF);
    // 500,000 into 2,000,000 pre-money → 20% post-money
    expect(pctOfHolder(after, 3)).toBeCloseTo(16, 6);
    expect(pctOfHolder(after, -12)).toBeCloseTo(4, 6);
    expect(pctOfHolder(after, 1)).toBeCloseTo(48, 6);
    expect(classTotals(after).find((c) => c.class_id === PREF)?.issuedPct).toBeCloseTo(20, 6);
  });

  it("needs the opening and the pre-money valuation; a later issue keeps the first price", () => {
    const args = { basis: "percent" as const, roundCurrency: "OMR", entries: [], convertibles: [], onDate: TODAY };
    expect(planRoundIssue({ ...args, holdings: [], preMoney: 1, fixedPrice: null })).toEqual({
      ok: false,
      error: "Set up the cap table first: record the opening holdings.",
    });
    expect(planRoundIssue({ ...args, holdings: opening(), preMoney: null, fixedPrice: null })).toEqual({
      ok: false,
      error: "Give the round its pre-money valuation first (Edit on the round).",
    });
    const later = planRoundIssue({ ...args, holdings: opening(), preMoney: null, fixedPrice: 3 });
    expect(later.ok && later.price).toBe(3);
  });

  it("issues whole shares, rounded down, once share-based", () => {
    expect(unitsForAmount(1000, 3, "shares")).toBe(333);
    expect(unitsForAmount(999, 3, "shares")).toBe(333);
    expect(unitsForAmount(1000, 3, "percent")).toBe(333.333333);
  });

  it("converts a SAFE at the lowest of the round price, its discount and its cap", () => {
    const safe = { kind: "safe" as const, currency: "OMR", amount: 100_000, valuation_cap: 1_000_000, discount_pct: 20, interest_pct: null, issued_on: "2026-01-01" };
    // round price 2 per unit; discount → 1.6; cap 1,000,000 ÷ 1,000,000 → 1
    expect(conversionPrice(safe, 2, PERCENT_UNITS)).toBe(1);
    expect(conversionPrice({ ...safe, valuation_cap: null }, 2, PERCENT_UNITS)).toBe(1.6);
    expect(conversionPrice({ ...safe, valuation_cap: 5_000_000, discount_pct: null }, 2, PERCENT_UNITS)).toBe(2);
    const p = planRoundIssue({
      basis: "percent",
      holdings: opening(),
      preMoney: 2_000_000,
      roundCurrency: "OMR",
      fixedPrice: null,
      entries: [],
      convertibles: [{ ...safe, id: 5, holder_id: 3, name: "Investor C" }],
      onDate: TODAY,
    });
    expect(p.ok && p.lines[0].units).toBe(100_000);
  });

  it("adds a note's simple interest up to the conversion", () => {
    const note = { kind: "note" as const, currency: "OMR", amount: 100_000, valuation_cap: null, discount_pct: null, interest_pct: 10, issued_on: "2025-12-22" };
    expect(convertibleAmountOn(note, "2026-12-22")).toBe(110_000);
    expect(convertibleAmountOn({ ...note, kind: "safe", interest_pct: null }, "2026-12-22")).toBe(100_000);
  });
});

describe("the switch to shares", () => {
  it("keeps every % and makes whole shares that add up to the total", () => {
    const h = opening();
    const pooled = holdingsOf([...h, ...plan(parsed({ kind: "pool", quantity: 10 }), h)]);
    const r = rebaseLines(pooled, 1_000_000);
    if (!r.ok) throw new Error(r.error);
    const after = holdingsOf([...pooled, ...r.lines]);
    expect(capTotals(after).fullyDiluted).toBe(1_000_000);
    for (const x of after) expect(Number.isInteger(x.units)).toBe(true);
    expect(pctOfHolder(after, 1)).toBeCloseTo(54, 3);
    expect(pctOfHolder(after, 9)).toBeCloseTo(10, 3);
  });

  it("refuses a total too small for every holding, and switching twice", () => {
    const h = holdingsOf([
      { holder_id: 1, instrument: "shares", class_id: ORD, units: 999_990 },
      { holder_id: 2, instrument: "shares", class_id: ORD, units: 10 },
    ]);
    expect(rebaseLines(h, 100)).toEqual({ ok: false, error: "A holding would be less than one share: enter a larger total." });
    expect(parseCapEventInput({ kind: "rebase", totalShares: 1000 }, "shares", TODAY)).toEqual({
      ok: false,
      error: "The cap table is already share-based",
    });
  });
});

describe("dilution by round", () => {
  it("shows each holder after the opening, each round, and now", () => {
    const events = [
      { id: 1, kind: "opening" as const, happened_on: "2026-01-01", round_id: null, lines: [
        { holder_id: 1, instrument: "shares" as const, class_id: ORD, units: 600_000 },
        { holder_id: 2, instrument: "shares" as const, class_id: ORD, units: 400_000 },
      ] },
      { id: 2, kind: "round" as const, happened_on: "2026-06-01", round_id: 7, lines: [
        { holder_id: 3, instrument: "shares" as const, class_id: ORD, units: 250_000 },
      ] },
      { id: 3, kind: "transfer" as const, happened_on: "2026-07-01", round_id: null, lines: [
        { holder_id: 1, instrument: "shares" as const, class_id: ORD, units: -125_000 },
        { holder_id: 4, instrument: "shares" as const, class_id: ORD, units: 125_000 },
      ] },
    ];
    const cols = dilutionHistory(events);
    expect(cols.map((c) => c.kind)).toEqual(["opening", "round", "now"]);
    expect(cols[0].pct[1]).toBeCloseTo(60, 9);
    expect(cols[1].pct[1]).toBeCloseTo(48, 9);
    expect(cols[1].pct[3]).toBeCloseTo(20, 9);
    expect(cols[2].pct[4]).toBeCloseTo(10, 9);
    expect(dilutionHistory(events.slice(0, 2)).map((c) => c.kind)).toEqual(["opening", "round"]);
  });
});

describe("the forms", () => {
  it("checks holders, classes and convertibles", () => {
    expect(parseCapHolderInput({ name: "A", kind: "pool" })).toEqual({ ok: false, error: "Pick the kind of holder" });
    expect(parseCapHolderInput({ name: "A", kind: "founder", orgId: 4 })).toEqual({
      ok: false,
      error: "Only an investor holder links to an investor in Relations",
    });
    expect(parseCapClassInput({ name: "Series A", kind: "preferred" }).ok).toBe(false);
    expect(parseCapClassInput({ name: "Series A", kind: "preferred", liquidationMultiple: 1, participating: true })).toEqual({
      ok: true,
      value: { name: "Series A", kind: "preferred", liquidationMultiple: 1, participating: true, notes: "" },
    });
    const conv = parseCapConvertibleInput({ holderId: 3, kind: "safe", currency: "OMR", amount: "50000", interestPct: 5, discountPct: 20 }, TODAY);
    // a SAFE has no interest
    expect(conv.ok && conv.value.interestPct).toBe(null);
    expect(parseCapConvertibleInput({ holderId: 3, kind: "note", amount: 1, discountPct: 100 }, TODAY).ok).toBe(false);
    expect(parseCapConvertibleInput({ holderId: 3, kind: "note", amount: 1.0001 }, TODAY)).toEqual({
      ok: false,
      error: "The amount can have at most 3 decimals in OMR.",
    });
  });

  it("checks shares are whole once share-based", () => {
    expect(parseCapEventInput({ kind: "issue", holderId: 1, classId: ORD, quantity: 10.5 }, "shares", TODAY)).toEqual({
      ok: false,
      error: "The number of shares is a whole number more than zero",
    });
    expect(parseCapEventInput({ kind: "pool", quantity: -500 }, "shares", TODAY).ok).toBe(true);
  });
});
