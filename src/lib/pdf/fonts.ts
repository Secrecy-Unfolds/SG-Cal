import { Font, renderToBuffer } from "@react-pdf/renderer";
import { create as openFont } from "fontkit";
import { IBM_PLEX_SANS_ARABIC_BOLD, IBM_PLEX_SANS_ARABIC_REGULAR } from "@/lib/pdf/fonts/arabicFontData";

// The PDF font stack (added 2026-11-18). Every document in lib/pdf/ sets
// `fontFamily: PDF_FONT_FAMILY` on its <Page>, and text inherits it.
//
// Helvetica is react-pdf's built-in font and has no Arabic glyphs, so an
// Arabic name came out as blanks. react-pdf picks a font per character from
// the stack: Latin text stays in Helvetica (the look every PDF already had),
// and only Arabic letters switch to IBM Plex Sans Arabic, which react-pdf
// joins and orders right-to-left.
//
// Why this font: react-pdf 4.x (@react-pdf/textkit's resolveRunYOffset)
// drops each glyph's vertical offset, so a font that draws a letter's dots or
// hamza as separate marks (Noto Sans/Naskh Arabic) prints them out of place.
// IBM Plex Sans Arabic draws every letter with its dots included. Tashkeel
// (vowel marks) are still separate marks and may sit slightly off.
//
// It must never break a PDF (0.5.18, docs/erp-v6-roadmap.md "The Arabic PDF
// font must never break a PDF"). react-pdf loads every font in a stack
// before drawing anything, even for a PDF with no Arabic in it, so a font
// that fails to load fails EVERY PDF: invoices, POs emailed to vendors, ...
//   - The font is embedded in the code (fonts/arabicFontData.ts, generated
//     by `npm run fonts:embed` from the .woff files), not read from disk:
//     it ships with every build, or the build fails.
//   - It's checked once at start-up (a real WOFF font with Arabic letters).
//     If anything is wrong, it isn't registered: PDFs come out in Helvetica
//     only (Arabic blank, as before 0.5.13) and the reason is logged.
//
// Source: the Arabic subset of IBM Plex Sans Arabic
// (@fontsource/ibm-plex-sans-arabic 5.3.0, SIL Open Font License 1.1: see
// ./fonts/OFL.txt).

const ARABIC_FAMILY = "IBMPlexSansArabic";
const WOFF_SIGNATURE = 0x774f4646; // "wOFF"
const ARABIC_ALEF = 0x0627;

// What's wrong with this base64 WOFF font, or null if it's usable. Never
// throws.
export function checkWoffFont(base64: string): string | null {
  const bytes = Buffer.from(base64, "base64");
  if (bytes.length < 44) return "is too short to be a font";
  if (bytes.readUInt32BE(0) !== WOFF_SIGNATURE) return "isn't a WOFF font";
  if (bytes.readUInt32BE(8) !== bytes.length) {
    return `is cut short or damaged (${bytes.length} bytes; the font says ${bytes.readUInt32BE(8)})`;
  }
  try {
    const font = openFont(bytes);
    if ("fonts" in font) return "is a font collection, not one font";
    if (!font.hasGlyphForCodePoint(ARABIC_ALEF)) return "has no Arabic letters";
  } catch (err) {
    return `couldn't be opened (${err instanceof Error ? err.message : String(err)})`;
  }
  return null;
}

export type ArabicFontStatus = { ok: true } | { ok: false; reason: string };

export function resolveArabicFont(data: { regular: string; bold: string }): ArabicFontStatus {
  for (const [weight, base64] of [
    ["regular", data.regular],
    ["bold", data.bold],
  ] as const) {
    const problem = checkWoffFont(base64);
    if (problem) return { ok: false, reason: `the ${weight} Arabic font ${problem}` };
  }
  return { ok: true };
}

// Checked once, when the first PDF module loads on this server.
export const ARABIC_FONT_STATUS = resolveArabicFont({ regular: IBM_PLEX_SANS_ARABIC_REGULAR, bold: IBM_PLEX_SANS_ARABIC_BOLD });

if (ARABIC_FONT_STATUS.ok) {
  Font.register({
    family: ARABIC_FAMILY,
    fonts: [
      { src: `data:font/woff;base64,${IBM_PLEX_SANS_ARABIC_REGULAR}`, fontWeight: 400 },
      { src: `data:font/woff;base64,${IBM_PLEX_SANS_ARABIC_BOLD}`, fontWeight: 700 },
    ],
  });
} else {
  console.warn(`[pdf] Arabic font off: ${ARABIC_FONT_STATUS.reason}. PDFs use Helvetica only, so Arabic text won't show.`);
}

// Hyphenation (0.5.52): words are split at line ends as before, except
// "words" that aren't: an email, a link, a file name, an id. Split, they
// read as a different value ("…336+sea-" / "guard@gmail.com"). react-pdf
// passes its own hyphenator as the second argument.
Font.registerHyphenationCallback((word: string, hyphenate?: (w: string) => string[]) =>
  /[@/\\:_]|\d|\.\w/.test(word) || !hyphenate ? [word] : hyphenate(word)
);

// Set when a PDF failed with the Arabic font and then worked without it
// (renderPdfSafely below): the font stays off on this server until it
// restarts. Each server instance keeps its own.
let switchedOffBecause: string | null = null;

// The font stack a PDF uses, read each time one is drawn (lib/pdf/
// primitives.tsx's PdfPage), so switching the font off takes effect at once.
export function pdfFontFamily(): string[] {
  return ARABIC_FONT_STATUS.ok && switchedOffBecause === null ? ["Helvetica", ARABIC_FAMILY] : ["Helvetica"];
}

// For Settings → PDF font (Super Admin): is Arabic on for this server, and
// if not, why.
export function arabicFontState(): { on: boolean; reason: string | null } {
  if (!ARABIC_FONT_STATUS.ok) return { on: false, reason: ARABIC_FONT_STATUS.reason };
  if (switchedOffBecause !== null) return { on: false, reason: switchedOffBecause };
  return { on: true, reason: null };
}

type PdfDocument = Parameters<typeof renderToBuffer>[0];

// Every PDF in the app is drawn through this (0.5.19, step 3 of "The Arabic
// PDF font must never break a PDF"). If drawing fails while the Arabic font
// is on, it's drawn once more with Helvetica only:
//   - that works: the font was the problem. It stays off on this server
//     (logged, and shown in Settings), and the person gets their PDF,
//     without Arabic.
//   - that fails too: it wasn't the font. The font stays on and the
//     original error is thrown, the same as before.
export async function renderPdfSafely(build: () => PdfDocument): Promise<Buffer> {
  try {
    return await renderToBuffer(build());
  } catch (err) {
    if (pdfFontFamily().length === 1) throw err;
    const message = err instanceof Error ? err.message : String(err);
    switchedOffBecause = `a PDF failed with it on (${message.slice(0, 200)}), so it was switched off on this server until it restarts`;
    try {
      const pdf = await renderToBuffer(build());
      console.error(`[pdf] Arabic font off: ${switchedOffBecause}. That PDF was made with Helvetica only.`, err);
      return pdf;
    } catch {
      switchedOffBecause = null;
      throw err;
    }
  }
}
