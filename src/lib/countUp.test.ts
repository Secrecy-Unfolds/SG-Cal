import { describe, expect, it } from "vitest";
import { countUpFrame, cubicBezier, easeOut, hasCountUpNumbers, parseCountUp } from "@/lib/countUp";

const frame = (text: string, progress: number) => countUpFrame(parseCountUp(text), progress);

describe("parseCountUp / countUpFrame", () => {
  it("counts every number in the string and keeps the text around them", () => {
    expect(frame("12 / 20", 0)).toBe("0 / 0");
    expect(frame("12 / 20", 0.5)).toBe("6 / 10");
    expect(frame("12 / 20", 1)).toBe("12 / 20");
  });

  it("keeps decimals and thousands separators", () => {
    expect(frame("1,234.500 OMR", 0)).toBe("0.000 OMR");
    expect(frame("1,234.500 OMR", 0.25)).toBe("308.625 OMR");
    expect(frame("1,234,567 units", 0.9)).toBe("1,111,110 units");
    expect(frame("1,234.500 OMR", 1)).toBe("1,234.500 OMR");
  });

  it("handles negatives without a -0 on the way up", () => {
    expect(frame("-1,234.50 OMR", 0)).toBe("0.00 OMR");
    expect(frame("-1,234.50 OMR", 0.5)).toBe("-617.25 OMR");
    expect(frame("-1,234.50 OMR", 1)).toBe("-1,234.50 OMR");
  });

  it("treats a hyphen after a letter or digit as text", () => {
    expect(frame("PO-12", 0)).toBe("PO-0");
    expect(frame("PO-12", 1)).toBe("PO-12");
  });

  it("leaves strings with no countable number alone", () => {
    expect(hasCountUpNumbers(parseCountUp("—"))).toBe(false);
    expect(frame("—", 0)).toBe("—");
    // Leading zeros can't be written back exactly, so they don't count.
    expect(hasCountUpNumbers(parseCountUp("007"))).toBe(false);
    expect(frame("007", 0)).toBe("007");
  });

  it("ends on exactly the original string", () => {
    for (const s of ["0", "3", "42", "1,000", "999.99 USD", "12 / 20", "-0.50 EUR", "1234"]) {
      expect(frame(s, 1)).toBe(s);
    }
  });
});

describe("cubicBezier / easeOut", () => {
  it("runs 0 → 1, only rising", () => {
    expect(easeOut(0)).toBe(0);
    expect(easeOut(1)).toBe(1);
    let prev = 0;
    for (let x = 0.05; x < 1; x += 0.05) {
      const y = easeOut(x);
      expect(y).toBeGreaterThanOrEqual(prev);
      prev = y;
    }
  });

  it("is an ease-out: well past halfway at half time", () => {
    expect(easeOut(0.5)).toBeGreaterThan(0.8);
  });

  it("matches the linear curve when the control points are on the diagonal", () => {
    const linear = cubicBezier(0.25, 0.25, 0.75, 0.75);
    expect(linear(0.3)).toBeCloseTo(0.3, 5);
  });
});
