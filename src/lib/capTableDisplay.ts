// Client-safe cap table maths, labels and form checks (0.5.125,
// docs/erp-v6-roadmap.md "Investor & Government Relations" item 12). No
// server-only imports: the cap table page, its forms and the export use it.
//
// The user's answers (2026-12-22):
//   - "include both options because right now its just percent based equity
//     but we will move to shares as well very soon": one ledger of units,
//     typed and shown as % while percent-based (100% at the opening is
//     PERCENT_UNITS units), as whole shares after the switch (rebaseLines);
//   - "From rounds + what-if": a funding round's invested investors get
//     shares at the round's price (its pre-money valuation ÷ the fully
//     diluted units before it), and an open round can be tried out first
//     (planRoundIssue does both);
//   - ordinary shares and an option pool, preferred classes, SAFEs and
//     convertible notes, and transfers between holders;
//   - View sees it, Edit changes it (lib/relationsRoute.ts).
import { moneyDecimalsError, roundMoney } from "@/lib/moneyPrecision";

export type CapBasis = "percent" | "shares";
export const CAP_BASIS_LABELS: Record<CapBasis, string> = { percent: "Percent-based", shares: "Share-based" };

// While percent-based, 100% at the opening is this many units, so a % typed
// with 3 decimals is a whole number of units (0.001% = 10 units).
export const PERCENT_UNITS = 1_000_000;
// % are typed and shown with this many decimals.
export const PCT_DECIMALS = 3;

export type CapHolderKind = "founder" | "investor" | "employee" | "pool" | "other";
// The kinds a person picks; the option pool is made by its own entry.
export const CAP_HOLDER_KINDS: readonly Exclude<CapHolderKind, "pool">[] = ["founder", "investor", "employee", "other"];
export const CAP_HOLDER_KIND_LABELS: Record<CapHolderKind, string> = {
  founder: "Founder",
  investor: "Investor",
  employee: "Employee",
  pool: "Option pool",
  other: "Other",
};

export type CapInstrument = "shares" | "options" | "pool";
export const CAP_INSTRUMENT_LABELS: Record<CapInstrument, string> = {
  shares: "Shares",
  options: "Options granted",
  pool: "Option pool, not granted",
};

export type CapClassKind = "ordinary" | "preferred";
export const CAP_CLASS_KINDS: readonly CapClassKind[] = ["ordinary", "preferred"];
export const CAP_CLASS_KIND_LABELS: Record<CapClassKind, string> = { ordinary: "Ordinary", preferred: "Preferred" };

export type CapEventKind = "opening" | "issue" | "round" | "transfer" | "pool" | "grant" | "exercise" | "forfeit" | "rebase";
export const CAP_EVENT_LABELS: Record<CapEventKind, string> = {
  opening: "Opening holdings",
  issue: "New shares issued",
  round: "Funding round",
  transfer: "Transfer",
  pool: "Option pool changed",
  grant: "Options granted",
  exercise: "Options exercised",
  forfeit: "Options returned to the pool",
  rebase: "Switched to shares",
};

export type CapConvertibleKind = "safe" | "note";
export const CAP_CONVERTIBLE_KINDS: readonly CapConvertibleKind[] = ["safe", "note"];
export const CAP_CONVERTIBLE_KIND_LABELS: Record<CapConvertibleKind, string> = { safe: "SAFE", note: "Convertible note" };

// ---- Numbers ----

// Below this a holding is nothing (units carry 6 decimals).
const EPS = 1e-6;

function round6(n: number): number {
  return Math.round(n * 1e6) / 1e6;
}

// Units as stored: whole shares, or units with 6 decimals while percent-based.
export function roundUnits(n: number, basis: CapBasis): number {
  return basis === "shares" ? Math.round(n) : round6(n);
}

export function pctOf(units: number, total: number): number {
  return total > 0 ? (units / total) * 100 : 0;
}

export function formatPct(p: number): string {
  return `${p.toFixed(PCT_DECIMALS)}%`;
}

export function formatShares(n: number): string {
  return Math.round(n).toLocaleString("en-US");
}

// A price per share (or per unit) as written: up to 6 decimals, no trailing zeros.
export function formatUnitPrice(price: number): string {
  return price.toLocaleString("en-US", { minimumFractionDigits: 0, maximumFractionDigits: 6 });
}

// ---- Holdings ----

export type CapLineLike = { holder_id: number; instrument: CapInstrument; class_id: number | null; units: number | string };
export type Holding = { holder_id: number; instrument: CapInstrument; class_id: number | null; units: number };

// What each holder holds now: the sum of the ledger's lines, per holder,
// instrument and class. Nothing left → no row.
export function holdingsOf(lines: readonly CapLineLike[]): Holding[] {
  const map = new Map<string, Holding>();
  for (const l of lines) {
    const key = `${l.holder_id}|${l.instrument}|${l.class_id ?? ""}`;
    const h = map.get(key) ?? { holder_id: l.holder_id, instrument: l.instrument, class_id: l.class_id, units: 0 };
    h.units += Number(l.units);
    map.set(key, h);
  }
  return [...map.values()].map((h) => ({ ...h, units: round6(h.units) })).filter((h) => Math.abs(h.units) > EPS);
}

export type CapTotals = { issued: number; options: number; pool: number; fullyDiluted: number };

// Issued = shares only; fully diluted adds options granted and the pool.
export function capTotals(holdings: readonly Holding[]): CapTotals {
  let issued = 0;
  let options = 0;
  let pool = 0;
  for (const h of holdings) {
    if (h.instrument === "shares") issued += h.units;
    else if (h.instrument === "options") options += h.units;
    else pool += h.units;
  }
  return { issued: round6(issued), options: round6(options), pool: round6(pool), fullyDiluted: round6(issued + options + pool) };
}

export function heldUnits(holdings: readonly Holding[], holderId: number, instrument: CapInstrument, classId: number | null = null): number {
  let units = 0;
  for (const h of holdings) {
    if (h.holder_id === holderId && h.instrument === instrument && (instrument !== "shares" || h.class_id === classId)) units += h.units;
  }
  return round6(units);
}

export type CapTableRow = {
  holder_id: number;
  shares: number;
  byClass: { class_id: number; units: number }[];
  options: number;
  pool: number;
  // shares ÷ every issued share
  issuedPct: number;
  // everything held ÷ fully diluted
  fdPct: number;
};

// One row per holder, the largest fully diluted stake first.
export function capTableRows(holdings: readonly Holding[]): CapTableRow[] {
  const totals = capTotals(holdings);
  const rows = new Map<number, CapTableRow>();
  for (const h of holdings) {
    const row = rows.get(h.holder_id) ?? { holder_id: h.holder_id, shares: 0, byClass: [], options: 0, pool: 0, issuedPct: 0, fdPct: 0 };
    if (h.instrument === "shares" && h.class_id !== null) {
      row.shares += h.units;
      row.byClass.push({ class_id: h.class_id, units: h.units });
    } else if (h.instrument === "options") row.options += h.units;
    else row.pool += h.units;
    rows.set(h.holder_id, row);
  }
  return [...rows.values()]
    .map((r) => ({
      ...r,
      issuedPct: pctOf(r.shares, totals.issued),
      fdPct: pctOf(r.shares + r.options + r.pool, totals.fullyDiluted),
    }))
    .sort((a, b) => b.fdPct - a.fdPct || a.holder_id - b.holder_id);
}

// Each class's shares, with its part of the issued and fully diluted totals.
export function classTotals(holdings: readonly Holding[]): { class_id: number; units: number; issuedPct: number; fdPct: number }[] {
  const totals = capTotals(holdings);
  const map = new Map<number, number>();
  for (const h of holdings) if (h.instrument === "shares" && h.class_id !== null) map.set(h.class_id, (map.get(h.class_id) ?? 0) + h.units);
  return [...map.entries()]
    .map(([class_id, units]) => ({ class_id, units: round6(units), issuedPct: pctOf(units, totals.issued), fdPct: pctOf(units, totals.fullyDiluted) }))
    .sort((a, b) => b.units - a.units);
}

// One holder's stake now (for its Relations page).
export function holderStake(holdings: readonly Holding[], holderId: number): { units: number; issuedPct: number; fdPct: number } | null {
  const row = capTableRows(holdings).find((r) => r.holder_id === holderId);
  if (!row) return null;
  return { units: row.shares + row.options + row.pool, issuedPct: row.issuedPct, fdPct: row.fdPct };
}

// ---- Dilution by round ----

export type CapEventLike = { id: number; kind: CapEventKind; happened_on: string; round_id: number | null; lines: readonly CapLineLike[] };
export type DilutionColumn = {
  event_id: number | null;
  kind: CapEventKind | "now";
  happened_on: string | null;
  round_id: number | null;
  // each holder's fully diluted % after it
  pct: Record<number, number>;
};

// Each holder's fully diluted % after the opening and after every funding
// round, then now (when entries came after the last of those).
export function dilutionHistory(events: readonly CapEventLike[]): DilutionColumn[] {
  const ordered = [...events].sort((a, b) => a.id - b.id);
  const lines: CapLineLike[] = [];
  const columns: DilutionColumn[] = [];
  const snapshot = (): Record<number, number> => {
    const pct: Record<number, number> = {};
    for (const r of capTableRows(holdingsOf(lines))) pct[r.holder_id] = r.fdPct;
    return pct;
  };
  ordered.forEach((e, i) => {
    lines.push(...e.lines);
    if (e.kind === "opening" || e.kind === "round") {
      columns.push({ event_id: e.id, kind: e.kind, happened_on: e.happened_on, round_id: e.round_id, pct: snapshot() });
    } else if (i === ordered.length - 1) {
      columns.push({ event_id: null, kind: "now", happened_on: null, round_id: null, pct: snapshot() });
    }
  });
  return columns;
}

// ---- Funding rounds ----

// The round's price per share (per unit while percent-based): the
// pre-money valuation spread over every fully diluted unit before it.
// 9 decimals, as stored (cap_events.unit_price).
export function roundUnitPrice(preMoney: number, fullyDilutedBefore: number): number | null {
  if (!(preMoney > 0) || !(fullyDilutedBefore > 0)) return null;
  return Math.round((preMoney / fullyDilutedBefore) * 1e9) / 1e9;
}

// Shares for money at a price: whole shares, rounded down, once share-based.
export function unitsForAmount(amount: number, price: number, basis: CapBasis): number {
  if (!(price > 0)) return 0;
  const exact = amount / price;
  return basis === "shares" ? Math.floor(exact + 1e-9) : round6(exact);
}

export type ConvertibleLike = {
  kind: CapConvertibleKind;
  currency: string;
  amount: number | string;
  valuation_cap: number | string | null;
  discount_pct: number | string | null;
  interest_pct: number | string | null;
  issued_on: string;
};

function daysBetween(from: string, to: string): number {
  const ms = Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`);
  return Number.isFinite(ms) && ms > 0 ? Math.floor(ms / 86_400_000) : 0;
}

// What converts: the amount, plus a note's simple yearly interest up to the date.
export function convertibleAmountOn(c: ConvertibleLike, onDate: string): number {
  const amount = Number(c.amount);
  if (c.kind !== "note" || c.interest_pct === null) return amount;
  const interest = amount * (Number(c.interest_pct) / 100) * (daysBetween(c.issued_on, onDate) / 365);
  return roundMoney(amount + interest, c.currency);
}

// The price it converts at: the lowest of the round's price, the round's
// price less its discount, and its valuation cap spread over the fully
// diluted units before the round (the cap is read as a pre-money cap).
export function conversionPrice(c: ConvertibleLike, roundPrice: number, fullyDilutedBefore: number): number {
  let price = roundPrice;
  if (c.discount_pct !== null) price = Math.min(price, roundPrice * (1 - Number(c.discount_pct) / 100));
  if (c.valuation_cap !== null && fullyDilutedBefore > 0) price = Math.min(price, Number(c.valuation_cap) / fullyDilutedBefore);
  return Math.round(price * 1e9) / 1e9;
}

export type RoundPlanEntry = { ref: number; holder_id: number | null; name: string; amount: number | null; currency: string | null };
export type RoundPlanConvertible = ConvertibleLike & { id: number; holder_id: number; name: string };
export type RoundPlanLine = {
  source: "investor" | "convertible";
  // the round entry's id, or the convertible's
  ref: number;
  holder_id: number | null;
  name: string;
  amount: number;
  price: number;
  units: number;
};
export type RoundPlan =
  | { ok: true; price: number; fullyDilutedBefore: number; lines: RoundPlanLine[]; skipped: { name: string; reason: string }[] }
  | { ok: false; error: string };

// The shares a round issues: one line per investor with money in the
// round's currency, and one per convertible that converts with it. Used for
// the issue itself and for the what-if (committed or expected amounts).
// fixedPrice is the price of the round's earlier issue, if it had one.
export function planRoundIssue(args: {
  basis: CapBasis;
  holdings: readonly Holding[];
  preMoney: number | null;
  roundCurrency: string;
  fixedPrice: number | null;
  entries: readonly RoundPlanEntry[];
  convertibles: readonly RoundPlanConvertible[];
  onDate: string;
}): RoundPlan {
  const fd = capTotals(args.holdings).fullyDiluted;
  if (!(fd > 0)) return { ok: false, error: "Set up the cap table first: record the opening holdings." };
  let price = args.fixedPrice;
  if (price === null) {
    if (args.preMoney === null) return { ok: false, error: "Give the round its pre-money valuation first (Edit on the round)." };
    price = roundUnitPrice(args.preMoney, fd);
    if (price === null) return { ok: false, error: "Give the round its pre-money valuation first (Edit on the round)." };
  }
  const lines: RoundPlanLine[] = [];
  const skipped: { name: string; reason: string }[] = [];
  for (const e of args.entries) {
    if (e.amount === null || !(e.amount > 0)) {
      skipped.push({ name: e.name, reason: "No amount" });
      continue;
    }
    if (e.currency !== null && e.currency !== args.roundCurrency) {
      skipped.push({ name: e.name, reason: `The money is in ${e.currency}, the round in ${args.roundCurrency}` });
      continue;
    }
    const units = unitsForAmount(e.amount, price, args.basis);
    if (!(units > 0)) {
      skipped.push({ name: e.name, reason: "Less than one share at the round's price" });
      continue;
    }
    lines.push({ source: "investor", ref: e.ref, holder_id: e.holder_id, name: e.name, amount: e.amount, price, units });
  }
  for (const c of args.convertibles) {
    if (c.currency !== args.roundCurrency) {
      skipped.push({ name: c.name, reason: `The ${CAP_CONVERTIBLE_KIND_LABELS[c.kind]} is in ${c.currency}, the round in ${args.roundCurrency}` });
      continue;
    }
    const amount = convertibleAmountOn(c, args.onDate);
    const cPrice = conversionPrice(c, price, fd);
    const units = unitsForAmount(amount, cPrice, args.basis);
    if (!(units > 0)) {
      skipped.push({ name: c.name, reason: "Less than one share at its conversion price" });
      continue;
    }
    lines.push({ source: "convertible", ref: c.id, holder_id: c.holder_id, name: c.name, amount, price: cPrice, units });
  }
  return { ok: true, price, fullyDilutedBefore: fd, lines, skipped };
}

// The holdings once a plan's shares are in a class. A holder not made yet
// (an investor's first shares) counts as -ref until it is.
export function applyRoundPlan(holdings: readonly Holding[], lines: readonly RoundPlanLine[], classId: number): Holding[] {
  const added: CapLineLike[] = lines.map((l) => ({ holder_id: l.holder_id ?? -l.ref, instrument: "shares", class_id: classId, units: l.units }));
  return holdingsOf([...holdings, ...added]);
}

// ---- The switch to shares ----

export type LineDraft = { holder_id: number; instrument: CapInstrument; class_id: number | null; units: number; amount: number | null };

// Every holding in whole shares out of the total typed, each as close to
// its % as whole shares allow (the largest remainders get the leftovers),
// as the lines that take each holding from its units to its shares.
export function rebaseLines(holdings: readonly Holding[], totalShares: number): { ok: true; lines: LineDraft[] } | { ok: false; error: string } {
  const fd = capTotals(holdings).fullyDiluted;
  if (!(fd > 0)) return { ok: false, error: "There's nothing on the cap table to switch yet." };
  if (!Number.isInteger(totalShares) || totalShares <= 0) return { ok: false, error: "Enter the total number of shares, a whole number." };
  const exact = holdings.map((h) => (h.units / fd) * totalShares);
  const shares = exact.map((x) => Math.floor(x + 1e-9));
  let left = totalShares - shares.reduce((s, n) => s + n, 0);
  const order = exact.map((x, i) => ({ i, frac: x - Math.floor(x + 1e-9) })).sort((a, b) => b.frac - a.frac || a.i - b.i);
  for (const { i } of order) {
    if (left <= 0) break;
    shares[i] += 1;
    left -= 1;
  }
  if (shares.some((n) => n <= 0)) return { ok: false, error: "A holding would be less than one share: enter a larger total." };
  const lines: LineDraft[] = [];
  holdings.forEach((h, i) => {
    const delta = round6(shares[i] - h.units);
    if (Math.abs(delta) > EPS) lines.push({ holder_id: h.holder_id, instrument: h.instrument, class_id: h.class_id, units: delta, amount: null });
  });
  return { ok: true, lines };
}

// ---- Entries typed in the forms ----

// An opening line names a holder already on the list, or a new one to add
// with it (newHolder), so the opening is one step.
export type CapOpeningLine = {
  holderId: number | null;
  newHolder: { name: string; kind: Exclude<CapHolderKind, "pool"> } | null;
  instrument: "shares" | "pool";
  classId: number | null;
  quantity: number;
};

export type CapEventInput =
  | { kind: "opening"; basis: CapBasis; happenedOn: string; note: string; lines: CapOpeningLine[] }
  | { kind: "issue"; happenedOn: string; note: string; holderId: number; classId: number; quantity: number; paid: number | null; currency: string }
  | {
      kind: "transfer";
      happenedOn: string;
      note: string;
      fromHolderId: number;
      toHolderId: number;
      classId: number;
      quantity: number;
      paid: number | null;
      currency: string;
    }
  | { kind: "pool"; happenedOn: string; note: string; quantity: number }
  | { kind: "grant"; happenedOn: string; note: string; holderId: number; quantity: number; strike: number | null; currency: string }
  | { kind: "exercise"; happenedOn: string; note: string; holderId: number; classId: number; quantity: number; paid: number | null; currency: string }
  | { kind: "forfeit"; happenedOn: string; note: string; holderId: number; quantity: number }
  | { kind: "rebase"; happenedOn: string; note: string; totalShares: number };

export const CAP_FORM_KINDS = ["opening", "issue", "transfer", "pool", "grant", "exercise", "forfeit", "rebase"] as const;
export type CapFormKind = (typeof CAP_FORM_KINDS)[number];

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function isIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

function id(value: unknown): number | null {
  const n = typeof value === "number" ? value : Number(value);
  return Number.isInteger(n) && n > 0 ? n : null;
}

function num(value: unknown): number | null {
  if (value === undefined || value === null || value === "") return null;
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) ? n : NaN;
}

function money(value: unknown): number | null | "bad" {
  const n = num(value);
  if (n === null) return null;
  return n > 0 ? n : "bad";
}

function hasPctDecimals(n: number): boolean {
  return Math.abs(n * 1000 - Math.round(n * 1000)) < 1e-6;
}

// A quantity as the basis has it: a % (more than 0, under 100, 3 decimals;
// an opening line may be all 100) or whole shares (more than 0).
function quantity(
  value: unknown,
  basis: CapBasis,
  label: string,
  allowAll = false
): { ok: true; value: number } | { ok: false; error: string } {
  const n = num(value);
  if (n === null || Number.isNaN(n)) return { ok: false, error: basis === "percent" ? `Enter the ${label} %` : `Enter the number of ${label}` };
  if (basis === "percent") {
    if (!(n > 0) || n > 100 || (n === 100 && !allowAll)) {
      return { ok: false, error: `The ${label} % is more than 0 and ${allowAll ? "at most" : "under"} 100` };
    }
    if (!hasPctDecimals(n)) return { ok: false, error: `The ${label} % can have at most ${PCT_DECIMALS} decimals` };
    return { ok: true, value: n };
  }
  if (!Number.isInteger(n) || n <= 0) return { ok: false, error: `The number of ${label} is a whole number more than zero` };
  return { ok: true, value: n };
}

function currencyOf(value: unknown): string | null {
  const c = text(value).toUpperCase() || "OMR";
  return /^[A-Z]{3}$/.test(c) ? c : null;
}

// An entry a form sends, or the reason it can't be saved. `basis` is the
// cap table's now (the opening picks its own).
export function parseCapEventInput(body: unknown, basis: CapBasis, today: string): { ok: true; value: CapEventInput } | { ok: false; error: string } {
  const b = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
  const kind = b.kind;
  if (!CAP_FORM_KINDS.includes(kind as CapFormKind)) return { ok: false, error: "Pick what to record" };
  const happenedOn = text(b.happenedOn) || today;
  if (!isIsoDate(happenedOn)) return { ok: false, error: "The date isn't a valid date" };
  if (happenedOn > today) return { ok: false, error: "The date can't be in the future" };
  const note = text(b.note);
  if (note.length > 1000) return { ok: false, error: "Keep the note under 1,000 characters" };

  if (kind === "opening") {
    const openingBasis = b.basis === "shares" ? "shares" : b.basis === "percent" ? "percent" : null;
    if (!openingBasis) return { ok: false, error: "Pick percent-based or share-based" };
    const raw = Array.isArray(b.lines) ? b.lines : [];
    if (raw.length === 0) return { ok: false, error: "Add the holders and what each holds" };
    if (raw.length > 200) return { ok: false, error: "At most 200 lines" };
    const lines: CapOpeningLine[] = [];
    let pools = 0;
    for (const item of raw) {
      const r = (item && typeof item === "object" ? item : {}) as Record<string, unknown>;
      const instrument = r.instrument === "pool" ? "pool" : "shares";
      const q = quantity(r.quantity, openingBasis, instrument === "pool" ? "option pool" : "shares", instrument === "shares");
      if (!q.ok) return q;
      if (instrument === "pool") {
        pools += 1;
        lines.push({ holderId: null, newHolder: null, instrument, classId: null, quantity: q.value });
        continue;
      }
      const holderId = id(r.holderId);
      const classId = id(r.classId);
      let newHolder: CapOpeningLine["newHolder"] = null;
      if (!holderId) {
        const newName = text(r.newName);
        if (!newName) return { ok: false, error: "Pick or name the holder on every line" };
        if (newName.length > 120) return { ok: false, error: "Keep each holder's name under 120 characters" };
        if (!CAP_HOLDER_KINDS.includes(r.newKind as Exclude<CapHolderKind, "pool">)) return { ok: false, error: `Pick what kind of holder ${newName} is` };
        if (lines.some((l) => l.newHolder?.name.toLowerCase() === newName.toLowerCase())) {
          return { ok: false, error: `${newName} is listed twice: put them on one line, or give them one line per class from the holder list` };
        }
        newHolder = { name: newName, kind: r.newKind as Exclude<CapHolderKind, "pool"> };
      }
      if (!classId) return { ok: false, error: "Pick the class on every line" };
      if (holderId && lines.some((l) => l.instrument === "shares" && l.holderId === holderId && l.classId === classId)) {
        return { ok: false, error: "A holder is listed twice in the same class: put it on one line" };
      }
      lines.push({ holderId, newHolder, instrument, classId, quantity: q.value });
    }
    if (pools > 1) return { ok: false, error: "The option pool goes on one line" };
    if (!lines.some((l) => l.instrument === "shares")) return { ok: false, error: "Add at least one holder with shares" };
    if (openingBasis === "percent") {
      const sum = lines.reduce((s, l) => s + Math.round(l.quantity * 1000), 0);
      if (sum !== 100_000) return { ok: false, error: `The lines add up to ${formatPct(sum / 1000)}: they must add up to 100.000%` };
    }
    return { ok: true, value: { kind, basis: openingBasis, happenedOn, note, lines } };
  }

  if (kind === "rebase") {
    if (basis === "shares") return { ok: false, error: "The cap table is already share-based" };
    const total = num(b.totalShares);
    if (total === null || Number.isNaN(total) || !Number.isInteger(total) || total <= 0) {
      return { ok: false, error: "Enter the total number of shares, fully diluted (a whole number)" };
    }
    if (total > 1e12) return { ok: false, error: "That's more shares than the cap table can hold" };
    return { ok: true, value: { kind, happenedOn, note, totalShares: total } };
  }

  if (kind === "pool") {
    const n = num(b.quantity);
    if (basis === "percent") {
      if (n === null || Number.isNaN(n) || n < 0 || n >= 100) return { ok: false, error: "The pool's new % is 0 or more and under 100" };
      if (!hasPctDecimals(n)) return { ok: false, error: `The pool's % can have at most ${PCT_DECIMALS} decimals` };
    } else if (n === null || Number.isNaN(n) || !Number.isInteger(n) || n === 0) {
      return { ok: false, error: "Enter the shares to add to the pool (a whole number; negative takes them off)" };
    }
    return { ok: true, value: { kind, happenedOn, note, quantity: n as number } };
  }

  const currency = currencyOf(b.currency);
  if (!currency) return { ok: false, error: "Pick the currency" };
  const paid = money(b.paid);
  if (paid === "bad") return { ok: false, error: "The amount paid must be more than zero" };
  const decimals = moneyDecimalsError(currency, { "The amount paid": paid });
  if (decimals) return { ok: false, error: decimals };

  if (kind === "issue") {
    const holderId = id(b.holderId);
    const classId = id(b.classId);
    if (!holderId) return { ok: false, error: "Pick who gets the shares" };
    if (!classId) return { ok: false, error: "Pick the class" };
    const q = quantity(b.quantity, basis, "shares");
    if (!q.ok) return q;
    return { ok: true, value: { kind, happenedOn, note, holderId, classId, quantity: q.value, paid, currency } };
  }
  if (kind === "transfer") {
    const fromHolderId = id(b.fromHolderId);
    const toHolderId = id(b.toHolderId);
    const classId = id(b.classId);
    if (!fromHolderId) return { ok: false, error: "Pick who transfers the shares" };
    if (!toHolderId) return { ok: false, error: "Pick who receives them" };
    if (fromHolderId === toHolderId) return { ok: false, error: "A holder can't transfer to themselves" };
    if (!classId) return { ok: false, error: "Pick the class" };
    const q = quantity(b.quantity, basis, "shares");
    if (!q.ok) return q;
    return { ok: true, value: { kind, happenedOn, note, fromHolderId, toHolderId, classId, quantity: q.value, paid, currency } };
  }
  if (kind === "grant") {
    const holderId = id(b.holderId);
    if (!holderId) return { ok: false, error: "Pick who gets the options" };
    const q = quantity(b.quantity, basis, "options");
    if (!q.ok) return q;
    const strike = money(b.strike);
    if (strike === "bad") return { ok: false, error: "The exercise price must be more than zero" };
    if (strike !== null && basis === "percent") return { ok: false, error: "An exercise price per share needs the cap table in shares" };
    const strikeDecimals = moneyDecimalsError(currency, { "The exercise price": strike });
    if (strikeDecimals) return { ok: false, error: strikeDecimals };
    return { ok: true, value: { kind, happenedOn, note, holderId, quantity: q.value, strike, currency } };
  }
  if (kind === "exercise") {
    const holderId = id(b.holderId);
    const classId = id(b.classId);
    if (!holderId) return { ok: false, error: "Pick whose options" };
    if (!classId) return { ok: false, error: "Pick the class the shares go into" };
    const q = quantity(b.quantity, basis, "options");
    if (!q.ok) return q;
    return { ok: true, value: { kind, happenedOn, note, holderId, classId, quantity: q.value, paid, currency } };
  }
  // forfeit
  const holderId = id(b.holderId);
  if (!holderId) return { ok: false, error: "Pick whose options" };
  const q = quantity(b.quantity, basis, "options");
  if (!q.ok) return q;
  return { ok: true, value: { kind: "forfeit", happenedOn, note, holderId, quantity: q.value } };
}

export type CapPlanContext = {
  basis: CapBasis;
  holdings: readonly Holding[];
  // every holder's kind and name, by id
  holders: ReadonlyMap<number, { kind: CapHolderKind; name: string }>;
  classIds: ReadonlySet<number>;
  poolHolderId: number | null;
};

export type CapEventPlan = { ok: true; lines: LineDraft[]; unitPrice: number | null; currency: string | null } | { ok: false; error: string };

// The lines an entry makes, worked out from the holdings now, or the reason
// it can't be recorded. While percent-based:
//   - new shares: the holder ends with that % of the fully diluted total,
//     everyone else diluted (units = total × % ÷ (100 − %));
//   - a transfer, a grant, an exercise or options returned: that many
//     percentage points of the fully diluted total change hands;
//   - the option pool: the pool's new % of the fully diluted total.
// Taking (nearly) all of a holding takes exactly all of it.
export function planCapEvent(input: CapEventInput, ctx: CapPlanContext): CapEventPlan {
  const { basis, holdings } = ctx;
  const totals = capTotals(holdings);
  const fd = totals.fullyDiluted;
  const name = (holderId: number) => ctx.holders.get(holderId)?.name ?? "That holder";
  const needHolder = (holderId: number, allowPool = false): string | null => {
    const h = ctx.holders.get(holderId);
    if (!h) return "That holder no longer exists: reload the page.";
    if (h.kind === "pool" && !allowPool) return "The option pool can't hold shares or options itself.";
    return null;
  };
  const needClass = (classId: number): string | null => (ctx.classIds.has(classId) ? null : "That class no longer exists: reload the page.");
  const fail = (error: string): CapEventPlan => ({ ok: false, error });
  const shown = (units: number) => (basis === "percent" ? formatPct(pctOf(units, fd)) : `${formatShares(units)} shares`);
  // Units out of a holding: a % in points of the fully diluted total, or shares.
  const takeFrom = (held: number, q: number, what: string): number | string => {
    const want = basis === "percent" ? round6((fd * q) / 100) : q;
    const slack = basis === "percent" ? (fd * 0.0005) / 100 : 0;
    if (want > held + slack + EPS) return `${what} ${held > EPS ? `is only ${shown(held)}` : "is nothing"}.`;
    return want >= held - slack ? held : want;
  };

  if (input.kind === "opening") {
    if (fd > 0) return fail("The cap table already has its opening holdings.");
    const lines: LineDraft[] = [];
    for (const l of input.lines) {
      const units = input.basis === "percent" ? Math.round(l.quantity * 1000) * (PERCENT_UNITS / 100_000) : l.quantity;
      if (l.instrument === "pool") {
        if (ctx.poolHolderId === null) return fail("The option pool isn't ready: try again.");
        lines.push({ holder_id: ctx.poolHolderId, instrument: "pool", class_id: null, units, amount: null });
        continue;
      }
      const holderErr = needHolder(l.holderId as number) ?? needClass(l.classId as number);
      if (holderErr) return fail(holderErr);
      lines.push({ holder_id: l.holderId as number, instrument: "shares", class_id: l.classId, units, amount: null });
    }
    return { ok: true, lines, unitPrice: null, currency: null };
  }

  if (!(fd > 0)) return fail("Record the opening holdings first.");

  if (input.kind === "rebase") {
    const r = rebaseLines(holdings, input.totalShares);
    return r.ok ? { ok: true, lines: r.lines, unitPrice: null, currency: null } : r;
  }

  if (input.kind === "issue") {
    const err = needHolder(input.holderId) ?? needClass(input.classId);
    if (err) return fail(err);
    const units = basis === "percent" ? round6((fd * input.quantity) / (100 - input.quantity)) : input.quantity;
    return {
      ok: true,
      lines: [{ holder_id: input.holderId, instrument: "shares", class_id: input.classId, units, amount: input.paid }],
      unitPrice: null,
      currency: input.paid !== null ? input.currency : null,
    };
  }

  if (input.kind === "transfer") {
    const err = needHolder(input.fromHolderId) ?? needHolder(input.toHolderId) ?? needClass(input.classId);
    if (err) return fail(err);
    const held = heldUnits(holdings, input.fromHolderId, "shares", input.classId);
    const units = takeFrom(held, input.quantity, `${name(input.fromHolderId)}'s holding in that class`);
    if (typeof units === "string") return fail(units);
    return {
      ok: true,
      lines: [
        { holder_id: input.fromHolderId, instrument: "shares", class_id: input.classId, units: -units, amount: null },
        { holder_id: input.toHolderId, instrument: "shares", class_id: input.classId, units, amount: input.paid },
      ],
      unitPrice: null,
      currency: input.paid !== null ? input.currency : null,
    };
  }

  if (input.kind === "pool") {
    if (ctx.poolHolderId === null) return fail("The option pool isn't ready: try again.");
    let units: number;
    if (basis === "percent") {
      const target = input.quantity;
      units = round6((target * fd - 100 * totals.pool) / (100 - target));
      if (Math.abs(units) <= EPS) return fail(`The pool is already ${formatPct(target)}.`);
      if (totals.pool + units < -EPS) return fail("The pool can't go below nothing.");
      if (totals.pool + units < EPS) units = -totals.pool;
    } else {
      units = input.quantity;
      if (totals.pool + units < 0) return fail(`The pool has only ${formatShares(totals.pool)} shares not granted.`);
    }
    return { ok: true, lines: [{ holder_id: ctx.poolHolderId, instrument: "pool", class_id: null, units, amount: null }], unitPrice: null, currency: null };
  }

  if (input.kind === "grant") {
    const err = needHolder(input.holderId);
    if (err) return fail(err);
    if (ctx.poolHolderId === null || totals.pool <= EPS) return fail("There's no option pool to grant from: set the pool first.");
    const units = takeFrom(totals.pool, input.quantity, "The pool not yet granted");
    if (typeof units === "string") return fail(units);
    return {
      ok: true,
      lines: [
        { holder_id: ctx.poolHolderId, instrument: "pool", class_id: null, units: -units, amount: null },
        { holder_id: input.holderId, instrument: "options", class_id: null, units, amount: null },
      ],
      unitPrice: input.strike,
      currency: input.strike !== null ? input.currency : null,
    };
  }

  if (input.kind === "exercise") {
    const err = needHolder(input.holderId) ?? needClass(input.classId);
    if (err) return fail(err);
    const held = heldUnits(holdings, input.holderId, "options");
    const units = takeFrom(held, input.quantity, `${name(input.holderId)}'s options`);
    if (typeof units === "string") return fail(units);
    return {
      ok: true,
      lines: [
        { holder_id: input.holderId, instrument: "options", class_id: null, units: -units, amount: null },
        { holder_id: input.holderId, instrument: "shares", class_id: input.classId, units, amount: input.paid },
      ],
      unitPrice: null,
      currency: input.paid !== null ? input.currency : null,
    };
  }

  // forfeit: options back to the pool
  const err = needHolder(input.holderId);
  if (err) return fail(err);
  if (ctx.poolHolderId === null) return fail("The option pool isn't ready: try again.");
  const held = heldUnits(holdings, input.holderId, "options");
  const units = takeFrom(held, input.quantity, `${name(input.holderId)}'s options`);
  if (typeof units === "string") return fail(units);
  return {
    ok: true,
    lines: [
      { holder_id: input.holderId, instrument: "options", class_id: null, units: -units, amount: null },
      { holder_id: ctx.poolHolderId, instrument: "pool", class_id: null, units, amount: null },
    ],
    unitPrice: null,
    currency: null,
  };
}

// ---- Holders, classes and convertibles ----

export type CapHolderInput = { name: string; kind: Exclude<CapHolderKind, "pool">; orgId: number | null; notes: string };

export function parseCapHolderInput(body: unknown): { ok: true; value: CapHolderInput } | { ok: false; error: string } {
  const b = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
  const name = text(b.name);
  if (!name) return { ok: false, error: "Enter the holder's name" };
  if (name.length > 120) return { ok: false, error: "Keep the name under 120 characters" };
  if (!CAP_HOLDER_KINDS.includes(b.kind as Exclude<CapHolderKind, "pool">)) return { ok: false, error: "Pick the kind of holder" };
  const kind = b.kind as Exclude<CapHolderKind, "pool">;
  const orgId = b.orgId === undefined || b.orgId === null || b.orgId === "" ? null : id(b.orgId);
  if (b.orgId !== undefined && b.orgId !== null && b.orgId !== "" && orgId === null) return { ok: false, error: "Pick the investor again" };
  if (orgId !== null && kind !== "investor") return { ok: false, error: "Only an investor holder links to an investor in Relations" };
  const notes = text(b.notes);
  if (notes.length > 2000) return { ok: false, error: "Keep the notes under 2,000 characters" };
  return { ok: true, value: { name, kind, orgId, notes } };
}

export type CapClassInput = { name: string; kind: CapClassKind; liquidationMultiple: number | null; participating: boolean; notes: string };

export function parseCapClassInput(body: unknown): { ok: true; value: CapClassInput } | { ok: false; error: string } {
  const b = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
  const name = text(b.name);
  if (!name) return { ok: false, error: "Name the class (e.g. Series A preferred)" };
  if (name.length > 60) return { ok: false, error: "Keep the name under 60 characters" };
  if (!CAP_CLASS_KINDS.includes(b.kind as CapClassKind)) return { ok: false, error: "Pick ordinary or preferred" };
  const kind = b.kind as CapClassKind;
  const notes = text(b.notes);
  if (notes.length > 2000) return { ok: false, error: "Keep the notes under 2,000 characters" };
  if (kind === "ordinary") return { ok: true, value: { name, kind, liquidationMultiple: null, participating: false, notes } };
  const m = num(b.liquidationMultiple);
  if (m === null || Number.isNaN(m) || !(m > 0) || m > 100) return { ok: false, error: "The liquidation preference is a multiple more than 0 (1 = the money back)" };
  if (Math.abs(m * 100 - Math.round(m * 100)) > 1e-6) return { ok: false, error: "The liquidation preference can have at most 2 decimals" };
  return { ok: true, value: { name, kind, liquidationMultiple: m, participating: b.participating === true, notes } };
}

export type CapConvertibleInput = {
  holderId: number;
  kind: CapConvertibleKind;
  currency: string;
  amount: number;
  valuationCap: number | null;
  discountPct: number | null;
  interestPct: number | null;
  issuedOn: string;
  maturityOn: string | null;
  cancelled: boolean;
  notes: string;
};

export function parseCapConvertibleInput(body: unknown, today: string): { ok: true; value: CapConvertibleInput } | { ok: false; error: string } {
  const b = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
  const holderId = id(b.holderId);
  if (!holderId) return { ok: false, error: "Pick the holder" };
  if (!CAP_CONVERTIBLE_KINDS.includes(b.kind as CapConvertibleKind)) return { ok: false, error: "Pick SAFE or convertible note" };
  const kind = b.kind as CapConvertibleKind;
  const currency = currencyOf(b.currency);
  if (!currency) return { ok: false, error: "Pick the currency" };
  const amount = money(b.amount);
  if (amount === null || amount === "bad") return { ok: false, error: "The amount must be more than zero" };
  const cap = money(b.valuationCap);
  if (cap === "bad") return { ok: false, error: "The valuation cap must be more than zero" };
  const decimals = moneyDecimalsError(currency, { "The amount": amount, "The valuation cap": cap });
  if (decimals) return { ok: false, error: decimals };
  const pct = (v: unknown, label: string, max: number): number | null | string => {
    const n = num(v);
    if (n === null) return null;
    if (Number.isNaN(n) || !(n > 0) || n > max) return `The ${label} is more than 0 and ${max === 100 ? "at most 100" : `under ${max + 1}`}%`;
    if (!hasPctDecimals(n)) return `The ${label} can have at most ${PCT_DECIMALS} decimals`;
    return n;
  };
  const discount = pct(b.discountPct, "discount", 99);
  if (typeof discount === "string") return { ok: false, error: discount };
  const interest = kind === "note" ? pct(b.interestPct, "interest rate", 100) : null;
  if (typeof interest === "string") return { ok: false, error: interest };
  const issuedOn = text(b.issuedOn) || today;
  if (!isIsoDate(issuedOn)) return { ok: false, error: "The date signed isn't a valid date" };
  const maturity = text(b.maturityOn);
  if (maturity && !isIsoDate(maturity)) return { ok: false, error: "The maturity date isn't a valid date" };
  if (maturity && maturity < issuedOn) return { ok: false, error: "The maturity date is before the date signed" };
  const notes = text(b.notes);
  if (notes.length > 2000) return { ok: false, error: "Keep the notes under 2,000 characters" };
  return {
    ok: true,
    value: {
      holderId,
      kind,
      currency,
      amount,
      valuationCap: cap,
      discountPct: discount,
      interestPct: interest,
      issuedOn,
      maturityOn: maturity || null,
      cancelled: b.cancelled === true,
      notes,
    },
  };
}

// A convertible's terms in one line: "SAFE · cap 2,000,000 OMR · 20% discount".
export function convertibleTermsLabel(c: ConvertibleLike, grouped: (v: number | string, currency: string) => string): string {
  const parts: string[] = [CAP_CONVERTIBLE_KIND_LABELS[c.kind]];
  if (c.valuation_cap !== null) parts.push(`cap ${grouped(c.valuation_cap, c.currency)} ${c.currency}`);
  if (c.discount_pct !== null) parts.push(`${Number(c.discount_pct)}% discount`);
  if (c.kind === "note" && c.interest_pct !== null) parts.push(`${Number(c.interest_pct)}% a year`);
  if (c.valuation_cap === null && c.discount_pct === null) parts.push("no cap or discount");
  return parts.join(" · ");
}

export type RoundIssueForm = { classId: number; convertibleIds: number[]; happenedOn: string; note: string };

// The "Issue shares" form of a funding round.
export function parseRoundIssueInput(body: unknown, today: string): { ok: true; value: RoundIssueForm } | { ok: false; error: string } {
  const b = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
  const classId = id(b.classId);
  if (!classId) return { ok: false, error: "Pick the class the shares go into" };
  const raw = Array.isArray(b.convertibleIds) ? b.convertibleIds : [];
  const convertibleIds: number[] = [];
  for (const v of raw) {
    const n = id(v);
    if (!n) return { ok: false, error: "Pick the SAFEs and notes again" };
    if (!convertibleIds.includes(n)) convertibleIds.push(n);
  }
  const happenedOn = text(b.happenedOn) || today;
  if (!isIsoDate(happenedOn)) return { ok: false, error: "The date isn't a valid date" };
  if (happenedOn > today) return { ok: false, error: "The date can't be in the future" };
  const note = text(b.note);
  if (note.length > 1000) return { ok: false, error: "Keep the note under 1,000 characters" };
  return { ok: true, value: { classId, convertibleIds, happenedOn, note } };
}

// ---- The entries list ----

// Each entry's fully diluted total once it was made (the % its lines show).
export function fullyDilutedAfterEach(events: readonly { id: number; lines: readonly CapLineLike[] }[]): Map<number, number> {
  const out = new Map<number, number>();
  let running = 0;
  for (const e of [...events].sort((a, b) => a.id - b.id)) {
    running += e.lines.reduce((s, l) => s + Number(l.units), 0);
    out.set(e.id, round6(running));
  }
  return out;
}

// What an entry changed, in one line: "Founder A -10.000% Ordinary ·
// Investor C +10.000% Ordinary for 50,000.000 OMR". A percent-based entry
// shows each line as a % of the fully diluted total just after it. A plain
// hyphen for minus: the PDF font has no "−".
export function entryChangeText(
  e: { kind: CapEventKind; basis: CapBasis; currency: string | null; lines: readonly (CapLineLike & { amount?: string | number | null })[] },
  fullyDilutedAfter: number,
  holderName: (id: number) => string,
  className: (id: number | null) => string,
  grouped: (v: number | string, currency: string) => string
): string {
  if (e.kind === "rebase") return `Every holding in whole shares: ${formatShares(fullyDilutedAfter)} shares, fully diluted`;
  return e.lines
    .map((l) => {
      const units = Number(l.units);
      const size = e.basis === "percent" ? formatPct(pctOf(Math.abs(units), fullyDilutedAfter)) : formatShares(Math.abs(units));
      // the pool's own line needs no word after it: "Option pool +10.000%"
      const what =
        l.instrument === "shares" ? ` ${className(l.class_id)}${e.basis === "shares" ? " shares" : ""}` : l.instrument === "options" ? " options" : "";
      const paid = l.amount && e.currency ? ` for ${grouped(l.amount, e.currency)} ${e.currency}` : "";
      return `${holderName(l.holder_id)} ${units > 0 ? "+" : "-"}${size}${what}${paid}`;
    })
    .join(" · ");
}
