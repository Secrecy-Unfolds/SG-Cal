import { headers } from "next/headers";
import { getSession } from "@/lib/auth";
import { isCeo } from "@/lib/radar";
import { withScriptNonce } from "@/lib/cspPolicy";
import { BRIEFS_FILE, readStaticPage } from "@/lib/staticPages";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// The SeaGuard briefings document itself (static-pages/SG-Briefs-Bilingual.html),
// framed by /sg-briefs. Super Admin or the CEO only, the same gate as the page.
//
// Served on its own address rather than as the page's srcdoc (the way
// /company-hierarchy does it) because the file is 2.6 MB, with a 3D model
// inside it. As a srcdoc it would be sent twice (the HTML attribute and the
// page's hydration data), over 5 MB in all, past the 4.5 MB a Vercel
// function may answer with.
//
// The middleware gives this request its own nonce and report-only content
// policy (lib/cspPolicy.ts), so the document's scripts carry that nonce:
// its import map, the three.js module it loads from cdn.jsdelivr.net, and
// its own scripts.
export async function GET() {
  const session = await getSession();
  if (!session) return new Response("Sign in to view this page.", { status: 401 });
  if (session.role !== "super_admin" && !(await isCeo(session.uid))) {
    return new Response("Only the CEO and the Super Admin can open the briefings.", { status: 403 });
  }

  const html = await readStaticPage(BRIEFS_FILE);
  if (html === null) {
    console.error(`/sg-briefs/document: ${BRIEFS_FILE} is missing from this deployment`);
    return new Response("The briefings file isn't on this deployment.", { status: 404 });
  }

  return new Response(withScriptNonce(html, headers().get("x-nonce")), {
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      // Confidential: never kept by a shared cache or the browser's.
      "Cache-Control": "private, no-store",
    },
  });
}
