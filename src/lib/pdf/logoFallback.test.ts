import { describe, expect, it, vi } from "vitest";

// What happens if the embedded logos are ever damaged (e.g. a bad edit, or the
// .png committed as a Git LFS pointer before `npm run logo:embed`): the
// start-up check turns the logo off and every PDF still prints, with the
// brand name in the header instead.
vi.mock("@/lib/pdf/logo/logoData", async () => {
  const real = await vi.importActual<typeof import("@/lib/pdf/logo/logoData")>("@/lib/pdf/logo/logoData");
  const bytes = Buffer.from(real.PDF_LOGO_WIDE_PNG, "base64");
  const watermark = Buffer.from(real.PDF_WATERMARK_PNG, "base64");
  return {
    PDF_LOGO_WIDE_PNG: bytes.subarray(0, bytes.length - 500).toString("base64"),
    PDF_WATERMARK_PNG: watermark.subarray(0, watermark.length - 500).toString("base64"),
  };
});

import { PDF_LOGO, PDF_WATERMARK } from "@/lib/pdf/logo";
import { SAMPLE_STAMP, renderEveryPdf } from "@/lib/pdf/pdfSamples";
import { renderFontTestPdf } from "@/lib/pdf/fontTestPdf";

describe("PDFs with a damaged logo", () => {
  it("the logo and the watermark are off", () => {
    expect(PDF_LOGO).toBeNull();
    expect(PDF_WATERMARK).toBeNull();
  });

  it("every PDF type still renders, with no image in it", async () => {
    const pdfs = [...(await renderEveryPdf("Ahmed Al Balushi")), { kind: "font test", pdf: await renderFontTestPdf(SAMPLE_STAMP) }];
    expect(pdfs).toHaveLength(7);
    for (const p of pdfs) {
      expect(p.pdf.subarray(0, 5).toString("latin1"), p.kind).toBe("%PDF-");
      expect(p.pdf.toString("latin1").includes("/Subtype /Image"), p.kind).toBe(false);
    }
  });
});
