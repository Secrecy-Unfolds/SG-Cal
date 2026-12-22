// Money precision (0.5.57). The Omani rial has 1,000 baisa, so 12.345 OMR is
// an everyday price: money columns hold 3 decimal places (db/schema.sql's
// 0.5.57 block), and the General Ledger counts in whole thousandths.
// Other currencies keep their own minor units (ISO 4217): 2 for most, none
// for a few, 3 for the rial and the dinars. Pure, so the browser can use it
// too.

// What a money column can hold: NUMERIC(…, 3).
export const MONEY_DECIMALS = 3;

const THREE_DECIMALS = new Set(["OMR", "BHD", "KWD", "JOD", "IQD", "LYD", "TND"]);
const NO_DECIMALS = new Set([
  "BIF", "CLP", "DJF", "GNF", "ISK", "JPY", "KMF", "KRW", "PYG", "RWF", "UGX", "VND", "VUV", "XAF", "XOF", "XPF",
]);

// How many decimals the currency is written with. A code the list doesn't
// know (Settings lets anyone add one) gets 2, like most currencies.
export function currencyDecimals(currency: string | null | undefined): number {
  const code = (currency ?? "").trim().toUpperCase();
  if (THREE_DECIMALS.has(code)) return 3;
  if (NO_DECIMALS.has(code)) return 0;
  return 2;
}

// A money value in whole thousandths (baisa, for the rial), the unit the
// ledger adds up in: "12.345" → 12345. Anything that isn't a number → 0.
export function thousandths(value: string | number | null | undefined): number {
  const n = typeof value === "number" ? value : parseFloat(value ?? "");
  return Number.isFinite(n) ? Math.round(n * 1000) : 0;
}

// Rounded to the currency's own decimals, halves away from zero as
// Postgres's NUMERIC rounds: 1.6665 OMR → 1.667, 10.005 USD → 10.01. The
// toFixed step drops float noise (1.005 * 100 is 100.49999…).
export function roundMoney(amount: number, currency: string | null | undefined): number {
  if (!Number.isFinite(amount)) return 0;
  const factor = 10 ** currencyDecimals(currency);
  const scaled = Math.round(Number((Math.abs(amount) * factor).toFixed(6)));
  return (Math.sign(amount) * scaled) / factor || 0;
}

// Whether a typed amount has no more decimals than its currency is written
// with ("12.345" OMR yes, "10.005" USD no).
export function hasAllowedDecimals(amount: number, currency: string | null | undefined): boolean {
  if (!Number.isFinite(amount)) return false;
  return roundMoney(amount, currency) === amount;
}

// An amount written with its currency's decimals and no grouping, for
// tables that show the currency elsewhere: 12.345 (OMR), 12.35 (USD).
export function formatAmount(value: number | string, currency: string | null | undefined): string {
  const n = typeof value === "string" ? parseFloat(value) : value;
  if (!Number.isFinite(n)) return "—";
  return roundMoney(n, currency).toFixed(currencyDecimals(currency));
}

// The same with thousands separators, for figures read at a glance
// (dashboards): 12,345.678 (OMR).
export function formatGroupedAmount(value: number | string, currency: string | null | undefined): string {
  const n = typeof value === "string" ? parseFloat(value) : value;
  if (!Number.isFinite(n)) return "—";
  const d = currencyDecimals(currency);
  return roundMoney(n, currency).toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d });
}

// A money input's step, so the browser accepts the currency's decimals and
// no more (0.5.60): "0.001" for the rial, "0.01" for the dollar, "1" for the
// yen.
export function moneyStep(currency: string | null | undefined): string {
  const decimals = currencyDecimals(currency);
  return decimals === 0 ? "1" : (1 / 10 ** decimals).toFixed(decimals);
}

// Why typed amounts can't be saved in this currency, or null (0.5.60): an
// amount may have no more decimals than its currency is written with
// (12.345 OMR yes, 10.005 USD no). The keys name the fields in the message.
// The API routes check it; the form inputs' step (moneyStep) stops it first.
export function moneyDecimalsError(
  currency: string | null | undefined,
  amounts: Record<string, number | null | undefined>
): string | null {
  for (const [label, value] of Object.entries(amounts)) {
    if (typeof value !== "number" || !Number.isFinite(value)) continue;
    if (hasAllowedDecimals(value, currency)) continue;
    const decimals = currencyDecimals(currency);
    const code = (currency ?? "").trim().toUpperCase() || "this currency";
    return decimals === 0
      ? `${label} must be a whole number in ${code}.`
      : `${label} can have at most ${decimals} decimal${decimals === 1 ? "" : "s"} in ${code}.`;
  }
  return null;
}
