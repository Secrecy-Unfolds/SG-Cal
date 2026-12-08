import { describe, expect, it } from "vitest";
import { editDistance, lookalike, normalizeName } from "@/lib/imports/similarity";

describe("normalizeName", () => {
  it("ignores case, spacing and punctuation", () => {
    expect(normalizeName("  Q1 – Growth! ")).toBe("q1 growth");
    expect(normalizeName("خطة  النمو")).toBe("خطة النمو");
  });
});

describe("editDistance", () => {
  it("counts a swap of two neighbouring letters as one edit", () => {
    expect(editDistance("growth", "grwoth", 2)).toBe(1);
    expect(editDistance("growth", "growt", 2)).toBe(1);
    expect(editDistance("growth", "groth", 2)).toBe(1);
    expect(editDistance("abc", "xyz", 1)).toBe(2); // gave up past max
  });
});

describe("lookalike", () => {
  const existing = ["Q1 Growth", "Market Expansion", "Stage 1", "Phase A", "HR", "Customer Onboarding"];

  it("flags likely typos of an existing name", () => {
    expect(lookalike("Q1 Grwoth", existing)).toBe("Q1 Growth");
    expect(lookalike("q1 growth.", existing)).toBe("Q1 Growth");
    expect(lookalike("Market Expanson", existing)).toBe("Market Expansion");
    expect(lookalike("Costumer Onboarding", existing)).toBe("Customer Onboarding");
  });

  it("leaves numbered and lettered series alone", () => {
    expect(lookalike("Stage 2", existing)).toBeNull();
    expect(lookalike("Q2 Growth", existing)).toBeNull();
    expect(lookalike("Phase B", existing)).toBeNull();
  });

  it("leaves genuinely different and very short names alone", () => {
    expect(lookalike("Market Research", existing)).toBeNull();
    expect(lookalike("IT", existing)).toBeNull();
    expect(lookalike("Hiring", existing)).toBeNull();
  });
});
