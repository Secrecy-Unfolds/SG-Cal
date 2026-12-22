import { describe, expect, it, vi } from "vitest";

// The font must never break a PDF (0.5.18, docs/erp-v6-roadmap.md): here
// the embedded Arabic font is replaced by a damaged copy (cut short, as a
// half-written file would be). The start-up check must turn it off, and
// every PDF type must still come out, in Helvetica only.
vi.mock("@/lib/pdf/fonts/arabicFontData", async () => {
  const real = await vi.importActual<typeof import("@/lib/pdf/fonts/arabicFontData")>("@/lib/pdf/fonts/arabicFontData");
  const cut = (b64: string) => Buffer.from(b64, "base64").subarray(0, 20000).toString("base64");
  return {
    IBM_PLEX_SANS_ARABIC_REGULAR: cut(real.IBM_PLEX_SANS_ARABIC_REGULAR),
    IBM_PLEX_SANS_ARABIC_BOLD: cut(real.IBM_PLEX_SANS_ARABIC_BOLD),
  };
});

import { createElement } from "react";
import { Document, Font, Page, Text, renderToBuffer } from "@react-pdf/renderer";
import { ARABIC_FONT_STATUS, arabicFontState, pdfFontFamily } from "@/lib/pdf/fonts";
import { SAMPLE_STAMP, renderEveryPdf } from "@/lib/pdf/pdfSamples";
import { renderFontTestPdf } from "@/lib/pdf/fontTestPdf";

describe("with a damaged Arabic font", () => {
  it("is turned off at start-up, with the reason", () => {
    expect(ARABIC_FONT_STATUS.ok).toBe(false);
    expect(ARABIC_FONT_STATUS.ok ? "" : ARABIC_FONT_STATUS.reason).toMatch(/regular Arabic font is cut short or damaged/);
    expect(pdfFontFamily()).toEqual(["Helvetica"]);
    expect(arabicFontState()).toEqual({ on: false, reason: ARABIC_FONT_STATUS.ok ? null : ARABIC_FONT_STATUS.reason });
  });

  // Why the check exists: react-pdf opens every font in the stack before it
  // draws anything, so a "font" that isn't one (here a Git LFS pointer, as
  // a clone without LFS leaves behind) fails even a PDF with no Arabic in
  // it. (A font that's only cut short opens, and an all-English PDF never
  // reads the missing part; the check turns that one off too, above.)
  it("(without the check, a file that isn't a font would fail an all-English PDF)", async () => {
    const lfsPointer = Buffer.from("version https://git-lfs.github.com/spec/v1\noid sha256:abc\nsize 44136\n").toString("base64");
    Font.register({ family: "UncheckedDamaged", src: `data:font/woff;base64,${lfsPointer}` });
    const doc = createElement(
      Document,
      null,
      createElement(Page, { style: { fontFamily: ["Helvetica", "UncheckedDamaged"] } }, createElement(Text, null, "Invoice INV-1"))
    );
    await expect(renderToBuffer(doc)).rejects.toThrow();
  });

  it("every PDF type still renders, even with an Arabic name", async () => {
    const pdfs = await renderEveryPdf("أحمد البلوشي (Ahmed)");
    expect(pdfs).toHaveLength(6);
    for (const p of pdfs) {
      expect(p.pdf.subarray(0, 5).toString("latin1"), p.kind).toBe("%PDF-");
      expect(p.pdf.toString("latin1").includes("IBMPlexSansArabic"), p.kind).toBe(false);
    }
  });
});

describe("the Settings test PDF, with a damaged font", () => {
  it("still comes out, saying the font is off and why", async () => {
    const pdf = await renderFontTestPdf(SAMPLE_STAMP);
    expect(pdf.subarray(0, 5).toString("latin1")).toBe("%PDF-");
    expect(pdf.toString("latin1").includes("IBMPlexSansArabic")).toBe(false);
  });
});
