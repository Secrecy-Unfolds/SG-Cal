import { createElement } from "react";
import { describe, expect, it, vi } from "vitest";
import { Document, Font, Page, Text } from "@react-pdf/renderer";
import { arabicFontState, pdfFontFamily, renderPdfSafely } from "@/lib/pdf/fonts";
import { renderEveryPdf } from "@/lib/pdf/pdfSamples";

// Step 3 of "The Arabic PDF font must never break a PDF" (0.5.19): a PDF
// that fails with the Arabic font on is drawn once more in Helvetica only.
// The tests run in order and share this file's font state.

// A "font" that passes nothing: registered here only to make a render fail
// the way a bad font would (react-pdf opens every font in the stack first).
const notAFont = Buffer.from("version https://git-lfs.github.com/spec/v1\n").toString("base64");
Font.register({ family: "BrokenForTest", src: `data:font/woff;base64,${notAFont}` });

const page = (fontFamily: string[]) =>
  createElement(Document, null, createElement(Page, { style: { fontFamily } }, createElement(Text, null, "Invoice INV-1")));

describe("renderPdfSafely", () => {
  it("starts with the Arabic font on", () => {
    expect(arabicFontState()).toEqual({ on: true, reason: null });
  });

  it("a failure that isn't the font: the original error, and the font stays on", async () => {
    // Fails with or without the Arabic font, so the font isn't to blame.
    const build = () => page(["Helvetica", "BrokenForTest"]);
    await expect(renderPdfSafely(build)).rejects.toThrow();
    expect(arabicFontState()).toEqual({ on: true, reason: null });
  });

  it("a failure only with the Arabic font on: drawn again in Helvetica, font switched off", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    // Stands in for the Arabic font failing: the stack only breaks while
    // it includes the Arabic font.
    const build = () => page(pdfFontFamily().length > 1 ? ["Helvetica", "BrokenForTest"] : ["Helvetica"]);
    const pdf = await renderPdfSafely(build);
    expect(pdf.subarray(0, 5).toString("latin1")).toBe("%PDF-");
    const state = arabicFontState();
    expect(state.on).toBe(false);
    expect(state.reason).toMatch(/switched off on this server until it restarts/);
    expect(logged).toHaveBeenCalledTimes(1);
    logged.mockRestore();
  });

  it("after that, every PDF type comes out in Helvetica only", async () => {
    expect(pdfFontFamily()).toEqual(["Helvetica"]);
    for (const p of await renderEveryPdf("أحمد البلوشي (Ahmed)")) {
      expect(p.pdf.subarray(0, 5).toString("latin1"), p.kind).toBe("%PDF-");
      expect(p.pdf.toString("latin1").includes("IBMPlexSansArabic"), p.kind).toBe(false);
    }
  });
});
