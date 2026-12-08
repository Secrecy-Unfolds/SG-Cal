import { NextResponse } from "next/server";
import { CSP_REPORT_MAX_BYTES, CSP_REPORT_TYPES, cspViolationLines, logCspViolations, mediaType } from "@/lib/cspReport";

export const runtime = "nodejs";

// Where browsers send reports for the strict content policy, which is
// report-only since 0.5.37 (lib/cspPolicy.ts, middleware.ts). Browsers don't
// reliably include the session cookie with a report, so this is the one API
// the middleware lets through without a session. It's kept harmless for
// that:
// - POST only (Next.js answers anything else with 405);
// - only the three report content types, anything else is a 400;
// - a body over 8 KB is refused with 413, by its stated length and again
//   while reading, so a larger one is never held in memory;
// - nothing is stored: no database, no files. Each violation becomes one
//   condensed console.warn line (lib/cspReport.ts): the page's path, the
//   directive, the blocked source's origin; no query strings or tokens;
// - otherwise always 204 with no body, even for a report it can't read, so
//   it tells the sender nothing.
// Next step: watch the "[csp-report]" lines in the server log for a week,
// then switch the policy to enforcing.
export async function POST(req: Request) {
  if (!CSP_REPORT_TYPES.includes(mediaType(req.headers.get("content-type")))) {
    return new NextResponse(null, { status: 400 });
  }

  const declared = Number(req.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > CSP_REPORT_MAX_BYTES) {
    return new NextResponse(null, { status: 413 });
  }

  const text = await readUpTo(req, CSP_REPORT_MAX_BYTES);
  if (text === null) return new NextResponse(null, { status: 413 });

  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return new NextResponse(null, { status: 204 });
  }
  logCspViolations(cspViolationLines(body));
  return new NextResponse(null, { status: 204 });
}

// The body as text, or null as soon as it passes the limit (the stated
// length can be missing or wrong). A body that can't be read counts as empty.
async function readUpTo(req: Request, limit: number): Promise<string | null> {
  if (!req.body) return "";
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > limit) {
        await reader.cancel().catch(() => {});
        return null;
      }
      chunks.push(value);
    }
  } catch {
    return "";
  }
  return Buffer.concat(chunks).toString("utf8");
}
