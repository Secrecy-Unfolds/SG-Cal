import { describe, expect, it } from "vitest";
import { normalizeVatin } from "@/lib/settings";

// 0.5.75 (A6 part 4): a VAT registration number as typed.
describe("normalizeVatin", () => {
  it("trims and upper-cases a valid number", () => {
    expect(normalizeVatin(" om1100030214 ")).toBe("OM1100030214");
    expect(normalizeVatin("OM 110-003")).toBe("OM 110-003");
  });

  it("treats blank or missing as none", () => {
    expect(normalizeVatin("")).toBe("");
    expect(normalizeVatin(undefined)).toBe("");
    expect(normalizeVatin(null)).toBe("");
  });

  it("refuses other characters or more than 30", () => {
    expect(normalizeVatin("OM<script>")).toBeNull();
    expect(normalizeVatin("OM" + "1".repeat(29))).toBeNull();
  });
});
