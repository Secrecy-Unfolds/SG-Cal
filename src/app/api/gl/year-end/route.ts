import { NextResponse } from "next/server";
import { glReader } from "@/lib/gl/routeAccess";
import { listYearClosings } from "@/lib/gl/yearEnd";

export const runtime = "nodejs";

// Every year-end close, reopened ones too (0.5.82). Admin-level to read.
export async function GET() {
  const access = await glReader();
  if ("denied" in access) return access.denied;
  return NextResponse.json({ closings: await listYearClosings() });
}
