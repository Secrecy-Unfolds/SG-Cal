// Count-up numbers for StatTile (docs/erp-v5-roadmap.md, "Motion", phase
// 7). A tile's value is a display string — "12", "12 / 20", "1,234.500
// OMR", "—" — so this finds the numbers inside it, keeps everything around
// them, and writes each one back at a fraction of its value with the same
// decimals and thousands separators. Pure, so it's unit-tested; the
// animation loop is hud/CountUp.tsx.
import { EASE_OUT } from "@/lib/motion";

export type CountUpNumber = { target: number; decimals: number; grouped: boolean };
export type CountUpPart = string | CountUpNumber;

// A grouped number ("1,234,567") or a plain run of digits, with an optional
// sign and fraction.
const NUMBER_RE = /-?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?/g;

export function formatCountUpNumber(value: number, decimals: number, grouped: boolean): string {
  const fixed = Math.abs(value).toFixed(decimals);
  const [int, frac] = fixed.split(".");
  const intText = grouped ? int.replace(/\B(?=(\d{3})+(?!\d))/g, ",") : int;
  // No "-0.00" on the way up from zero.
  const negative = value < 0 && /[1-9]/.test(fixed);
  return `${negative ? "-" : ""}${intText}${frac === undefined ? "" : `.${frac}`}`;
}

export function parseCountUp(text: string): CountUpPart[] {
  const parts: CountUpPart[] = [];
  let last = 0;
  for (const match of Array.from(text.matchAll(NUMBER_RE))) {
    let raw = match[0];
    let start = match.index ?? 0;
    // A hyphen straight after a letter or digit ("PO-12") is text, not a
    // minus sign.
    if (raw.startsWith("-") && start > 0 && /[A-Za-z0-9]/.test(text[start - 1])) {
      raw = raw.slice(1);
      start += 1;
    }
    const unsigned = raw.startsWith("-") ? raw.slice(1) : raw;
    const dot = unsigned.indexOf(".");
    const decimals = dot === -1 ? 0 : unsigned.length - dot - 1;
    const grouped = unsigned.includes(",");
    const target = Number(raw.replace(/,/g, ""));
    // Only numbers that can be written back exactly as they were ("007",
    // another locale's separators) animate; the rest stay as text.
    if (!Number.isFinite(target) || formatCountUpNumber(target, decimals, grouped) !== raw) continue;
    if (start > last) parts.push(text.slice(last, start));
    parts.push({ target, decimals, grouped });
    last = start + raw.length;
  }
  if (last < text.length) parts.push(text.slice(last));
  return parts;
}

export function hasCountUpNumbers(parts: CountUpPart[]): boolean {
  return parts.some((p) => typeof p !== "string");
}

// The string at `progress` (0 → every number at zero, 1 → the original).
export function countUpFrame(parts: CountUpPart[], progress: number): string {
  return parts
    .map((p) => (typeof p === "string" ? p : formatCountUpNumber(p.target * progress, p.decimals, p.grouped)))
    .join("");
}

// CSS's cubic-bezier() as a function of time 0..1, solved by bisection
// (x(t) only rises for control points inside 0..1).
export function cubicBezier(x1: number, y1: number, x2: number, y2: number): (x: number) => number {
  const curve = (t: number, a: number, b: number) => 3 * a * t * (1 - t) ** 2 + 3 * b * t * t * (1 - t) + t ** 3;
  return (x) => {
    if (x <= 0) return 0;
    if (x >= 1) return 1;
    let lo = 0;
    let hi = 1;
    let t = x;
    for (let i = 0; i < 24; i++) {
      t = (lo + hi) / 2;
      if (curve(t, x1, x2) < x) lo = t;
      else hi = t;
    }
    return curve(t, y1, y2);
  };
}

// The app's one arrival curve (lib/motion.ts), for the count-up.
export const easeOut = cubicBezier(...EASE_OUT);
