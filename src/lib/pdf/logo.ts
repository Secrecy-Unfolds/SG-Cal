import { PDF_LOGO_WIDE_PNG, PDF_WATERMARK_PNG } from "@/lib/pdf/logo/logoData";

// The wide Seaguard logo at the top left of every PDF page (0.5.27). It is
// embedded in the code (scripts/embed-pdf-logo.cjs), for the same reason as
// the Arabic font: a file read from disk at run time can be missing on the
// live site. Checked once when the server starts; if the data were ever
// damaged, the header prints the brand name instead, so the logo can never
// break a PDF.

export type PngCheck = { ok: true; width: number; height: number } | { ok: false; reason: string };

const SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

// A whole PNG: the signature, an IHDR chunk with a size, and the IEND chunk
// at the very end (so a file cut short is caught). Never throws.
export function checkPng(base64: string): PngCheck {
  let bytes: Buffer;
  try {
    bytes = Buffer.from(base64, "base64");
  } catch {
    return { ok: false, reason: "the logo isn't base64 text" };
  }
  if (bytes.length < 45) return { ok: false, reason: "the logo is too short to be a PNG" };
  if (!bytes.subarray(0, 8).equals(SIGNATURE)) return { ok: false, reason: "the logo isn't a PNG" };
  if (bytes.subarray(12, 16).toString("latin1") !== "IHDR") return { ok: false, reason: "the logo has no PNG header" };
  const width = bytes.readUInt32BE(16);
  const height = bytes.readUInt32BE(20);
  if (width === 0 || height === 0) return { ok: false, reason: "the logo has no size" };
  if (bytes.subarray(bytes.length - 8, bytes.length - 4).toString("latin1") !== "IEND") {
    return { ok: false, reason: "the logo is cut short" };
  }
  return { ok: true, width, height };
}

// Printed this wide (pt); the height follows the image's own shape.
export const PDF_LOGO_WIDTH = 132;

export type PdfLogo = { src: string; width: number; height: number };

export function resolvePdfLogo(base64: string): { logo: PdfLogo | null; reason: string | null } {
  const check = checkPng(base64);
  if (!check.ok) return { logo: null, reason: check.reason };
  return {
    logo: {
      src: `data:image/png;base64,${base64}`,
      width: PDF_LOGO_WIDTH,
      height: Math.round(((PDF_LOGO_WIDTH * check.height) / check.width) * 100) / 100,
    },
    reason: null,
  };
}

const resolved = resolvePdfLogo(PDF_LOGO_WIDE_PNG);
if (resolved.reason) console.error(`[pdf] logo off: ${resolved.reason}; PDFs print the brand name instead`);

export const PDF_LOGO: PdfLogo | null = resolved.logo;

// The watermark in the centre of every report page (0.5.30, asked for
// 2026-11-24: "the black and white square one"): the square logo in grey,
// already faint in the image itself (8% opacity), so nothing in the PDF
// has to fade it. Checked the same way; if damaged, reports print without
// it.
export const PDF_WATERMARK_SIZE = 300;

const watermarkCheck = checkPng(PDF_WATERMARK_PNG);
if (!watermarkCheck.ok) console.error(`[pdf] watermark off: ${watermarkCheck.reason.replace("the logo", "the watermark")}`);

export const PDF_WATERMARK: string | null = watermarkCheck.ok ? `data:image/png;base64,${PDF_WATERMARK_PNG}` : null;
