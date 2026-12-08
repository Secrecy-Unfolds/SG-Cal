import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { arabicFontState } from "@/lib/pdf/fonts";
import { renderFontTestPdf } from "@/lib/pdf/fontTestPdf";
import { pdfStamp } from "@/lib/pdf/stamp";

export const runtime = "nodejs";

// GET /api/settings/pdf-font-test: Settings → PDF font → "Download test
// PDF". Super Admin only, the same as the Settings page. The PDF is drawn
// on whichever server answers; the headers say whether that server has the
// Arabic font on afterwards, so the Settings card can show it.
export async function GET() {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (session.role !== "super_admin") {
    return NextResponse.json({ error: "Only the Super Admin can run this" }, { status: 403 });
  }
  const pdf = await renderFontTestPdf(await pdfStamp(session.uid, session.username));
  const state = arabicFontState();
  return new NextResponse(new Uint8Array(pdf), {
    status: 200,
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="pdf-font-test.pdf"`,
      "Cache-Control": "no-store",
      "X-Arabic-Font": state.on ? "on" : "off",
      // Header values must be plain ASCII; the card decodes it.
      "X-Arabic-Font-Reason": encodeURIComponent(state.reason ?? ""),
    },
  });
}
