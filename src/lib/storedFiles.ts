// Client-safe: the app's own address for an uploaded file (0.5.31, asked
// for 2026-11-24: "secure data from public access which should not be
// public; data should not be visible without role/authorization check").
//
// The four kinds of sensitive upload: employee documents (passport, visa,
// Civil ID, contract scans), vendor documents, transaction receipts and
// plan deliverables. They are stored in Vercel Blob, whose own links open
// for anyone holding them. The app now never links to those: every link is
// /api/files/<kind>/<id>, which checks the person's permission for that
// record each time (app/api/files/[kind]/[id]/route.ts) and then streams
// the file. A shared or leaked app link is useless without the permission.
// (Profile photos and product pictures, shown all over the app as plain
// images, stay as they are.)

export const FILE_KINDS = ["employee-document", "vendor-document", "transaction-receipt", "deliverable"] as const;
export type FileKind = (typeof FILE_KINDS)[number];

export function isFileKind(v: string): v is FileKind {
  return (FILE_KINDS as readonly string[]).includes(v);
}

export function fileHref(kind: FileKind, id: number): string {
  return `/api/files/${kind}/${id}`;
}

// Opened in the browser tab: PDFs and ordinary pictures only. Anything else
// (Word, Excel, ZIP, text, and SVG or HTML, which could run script on the
// app's own address) is downloaded, never shown in the page.
const INLINE_TYPES = new Set(["application/pdf", "image/png", "image/jpeg", "image/gif", "image/webp"]);

export function servesInline(mimeType: string): boolean {
  return INLINE_TYPES.has(mimeType.trim().toLowerCase());
}
