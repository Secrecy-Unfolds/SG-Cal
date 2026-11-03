import { readFile } from "fs/promises";
import path from "path";
import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { isCeo } from "@/lib/radar";

export const runtime = "nodejs";

// docs/company-hierarchy-chart.html served as-is, so the docs copy stays
// the one to edit. Super Admin or the CEO only for now — the same gate as
// /radar; anyone else is sent to the Dashboard. next.config.js ships the
// file with this route (outputFileTracingIncludes), since it's read at
// request time rather than imported.
export async function GET(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.redirect(new URL("/login", req.url));
  if (session.mcp) return NextResponse.redirect(new URL("/change-password", req.url));
  if (session.role !== "super_admin" && !(await isCeo(session.uid))) {
    return NextResponse.redirect(new URL("/", req.url));
  }

  const html = await readFile(path.join(process.cwd(), "docs", "company-hierarchy-chart.html"), "utf8");
  return new NextResponse(html, {
    status: 200,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "private, no-store",
    },
  });
}
