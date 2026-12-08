import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import type { ReportAttachment } from "@/lib/reports/types";

// Adds files after a PDF's own pages (0.5.32; asked for 2026-11-24: "with
// profile export also attach the documents page after the profile is
// finished"). Used for the Employee profile's documents on file.
// 0.5.54: no blank title pages any more ("1 page follow, as uploaded." on a
// page of its own, once per document). Every attached page is an A4 page
// with the heading at the top, in the profile's HUD style ("// ATTACHED
// DOCUMENT 2 OF 3", the title, a green rule), and below it:
//   - a PDF: each of its pages, whole, scaled to fit ("page 2 of 3" in the
//     title when it has more than one);
//   - a JPEG or PNG: the picture, scaled to fit.
// A landscape page or picture gets a landscape A4 page. A file that can't
// be read (damaged, or a password-protected PDF) gets a page saying so, and
// never stops the rest. pdf-lib's built-in fonts only have Latin letters, so
// other characters in a title print as "?".

const A4 = { width: 595.28, height: 841.89 };
const MARGIN = 40;
const NAVY = rgb(0.043, 0.071, 0.125); // the app's ink, #0b1220
const MUTED = rgb(0.42, 0.45, 0.5);
const HUD = rgb(0.031, 0.478, 0.251); // the app's light-mode green, #087a40
const FRAME = rgb(0.84, 0.87, 0.91);
// Room the heading takes at the top of a page.
const HEAD = 56;

type Fonts = { regular: PDFFont; bold: PDFFont; mono: PDFFont };
type Size = { width: number; height: number };

// Only characters the built-in Helvetica can draw (WinAnsi), else "?".
export function latinOnly(text: string): string {
  return Array.from(text)
    .map((ch) => {
      const c = ch.codePointAt(0) ?? 0;
      return (c >= 0x20 && c <= 0x7e) || (c >= 0xa0 && c <= 0xff) ? ch : "?";
    })
    .join("");
}

// An A4 page, turned to landscape for wide content.
function a4For(content: Size): [number, number] {
  return content.width > content.height ? [A4.height, A4.width] : [A4.width, A4.height];
}

function heading(page: PDFPage, fonts: Fonts, index: number, total: number, title: string) {
  const { width, height } = page.getSize();
  const top = height - MARGIN;
  page.drawText(`// ATTACHED DOCUMENT ${index} OF ${total}`, { x: MARGIN, y: top, size: 7.5, font: fonts.mono, color: HUD });
  page.drawText(latinOnly(title), { x: MARGIN, y: top - 18, size: 13, font: fonts.bold, color: NAVY, maxWidth: width - MARGIN * 2 });
  page.drawRectangle({ x: MARGIN, y: top - 28, width: width - MARGIN * 2, height: 0.6, color: FRAME });
  page.drawRectangle({ x: MARGIN, y: top - 28.5, width: 34, height: 1.6, color: HUD });
}

// Draws `content` scaled to fit the page below the heading, centred, with a
// thin frame so a white page's edges show.
function fitBelowHeading(page: PDFPage, content: Size, draw: (box: { x: number; y: number; width: number; height: number }) => void) {
  const { width, height } = page.getSize();
  const box = { width: width - MARGIN * 2, height: height - MARGIN * 2 - HEAD };
  const scale = Math.min(box.width / content.width, box.height / content.height, 1);
  const w = content.width * scale;
  const h = content.height * scale;
  const x = MARGIN + (box.width - w) / 2;
  const y = height - MARGIN - HEAD - h;
  draw({ x, y, width: w, height: h });
  page.drawRectangle({ x, y, width: w, height: h, borderColor: FRAME, borderWidth: 0.6 });
}

function notice(out: PDFDocument, fonts: Fonts, index: number, total: number, title: string, text: string) {
  const page = out.addPage([A4.width, A4.height]);
  heading(page, fonts, index, total, title);
  page.drawText(text, { x: MARGIN, y: A4.height - MARGIN - HEAD, size: 10, font: fonts.regular, color: MUTED, maxWidth: A4.width - MARGIN * 2 });
}

// Every attachment as "pdf pages under a heading" (0.5.54). If the file
// can't be saved that way (pdf-lib embeds the pages only when it saves, so a
// page it can't embed fails the whole file), it's built again the plain way:
// each PDF's pages exactly as uploaded after a title page. An export never
// fails because of an attachment.
export async function attachDocuments(main: Uint8Array, attachments: ReportAttachment[]): Promise<Buffer> {
  if (attachments.length === 0) return Buffer.from(main);
  try {
    return await build(main, attachments, "headed");
  } catch (err) {
    console.warn("[pdf] attached documents couldn't be drawn under headings; attached as uploaded instead", err);
    return build(main, attachments, "plain");
  }
}

async function build(main: Uint8Array, attachments: ReportAttachment[], mode: "headed" | "plain"): Promise<Buffer> {
  const out = await PDFDocument.load(main);
  const fonts: Fonts = {
    regular: await out.embedFont(StandardFonts.Helvetica),
    bold: await out.embedFont(StandardFonts.HelveticaBold),
    mono: await out.embedFont(StandardFonts.CourierBold),
  };
  const total = attachments.length;

  for (const [i, a] of attachments.entries()) {
    const index = i + 1;
    try {
      if (a.kind === "pdf") {
        const src = await PDFDocument.load(a.bytes);
        const indices = src.getPageIndices();
        if (mode === "plain") {
          const count = indices.length;
          notice(out, fonts, index, total, a.title, `${count === 1 ? "1 page follows" : `${count} pages follow`}, as uploaded.`);
          for (const copied of await out.copyPages(src, indices)) out.addPage(copied);
          continue;
        }
        // A page with no content stream is blank, and pdf-lib can't embed
        // one: it gets its frame and heading only.
        const drawable = indices.filter((pi) => src.getPage(pi).node.Contents() !== undefined);
        const embedded = drawable.length > 0 ? await out.embedPdf(src, drawable) : [];
        for (const pi of indices) {
          const at = drawable.indexOf(pi);
          const content = at >= 0 ? embedded[at] : src.getPage(pi).getSize();
          const page = out.addPage(a4For(content));
          heading(page, fonts, index, total, indices.length > 1 ? `${a.title} · page ${pi + 1} of ${indices.length}` : a.title);
          fitBelowHeading(page, content, (box) => {
            if (at >= 0) page.drawPage(embedded[at], box);
          });
        }
      } else {
        const image = a.kind === "jpeg" ? await out.embedJpg(a.bytes) : await out.embedPng(a.bytes);
        const page = out.addPage(a4For(image));
        heading(page, fonts, index, total, a.title);
        fitBelowHeading(page, image, (box) => page.drawImage(image, box));
      }
    } catch {
      notice(out, fonts, index, total, a.title, "This file couldn't be added (it may be damaged or password-protected). Open it from the employee's record in the app.");
    }
  }
  return Buffer.from(await out.save());
}
