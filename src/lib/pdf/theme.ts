// Shared PDF theme — mirrors the brand colors used in lib/emailShell.ts
// (the HTML email shell) so a generated PDF and a notification email look
// like the same product.

export const PDF_ACCENT = "#0d1b2a";
export const PDF_ACCENT_LINE = "#00e676";
export const PDF_TEXT = "#111827";
export const PDF_MUTED = "#6b7280";
export const PDF_BORDER = "#e5e7eb";

// The app's own theme in light mode (0.5.51, for the HUD-style PDFs): its
// light-mode accent green (globals.css --accent-rgb 8 122 64), its ink
// (tailwind.config's ink), and a monospace face for "// LABEL" tags, which
// the app sets in JetBrains Mono (Courier is the PDF's built-in monospace).
export const PDF_HUD = "#087a40";
export const PDF_HUD_INK = "#0b1220";
export const PDF_MONO = "Courier";

export function brandName(): string {
  return process.env.EMAIL_SENDER_NAME?.trim() || "SG-ERP";
}
