import { NextResponse } from "next/server";
import { glReader } from "@/lib/gl/routeAccess";
import { previewHistoryConversion } from "@/lib/gl/history";

export const runtime = "nodejs";

// What converting history would post, without posting (0.5.47, F4 slice 3).
// Admin-level, like reading the ledger.
export async function GET() {
  const access = await glReader();
  if ("denied" in access) return access.denied;
  return NextResponse.json(await previewHistoryConversion());
}
