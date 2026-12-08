import { NextRequest, NextResponse } from "next/server";
import { withSaveKey } from "@/lib/saveKeyServer";
import { glErrorResponse, glWriter } from "@/lib/gl/routeAccess";
import { bringIntoBooks } from "@/lib/fixedAssets";

export const runtime = "nodejs";

// Brings one asset into the books after the start: its cost against
// Retained earnings, as at the last month-end (0.5.85, A7 part 2). Super
// Admin only.
export const POST = withSaveKey<{ params: { id: string } }>("fixed-asset-bring-in", async (_req: NextRequest, { params }) => {
  const access = await glWriter();
  if ("denied" in access) return access.denied;
  const id = Number(params.id);
  if (!Number.isInteger(id) || id <= 0) return NextResponse.json({ error: "Invalid id" }, { status: 400 });
  try {
    const entryIds = await bringIntoBooks(id, { id: access.session.uid, username: access.session.username });
    return NextResponse.json({ entryIds }, { status: 201 });
  } catch (err) {
    return glErrorResponse(err);
  }
});
