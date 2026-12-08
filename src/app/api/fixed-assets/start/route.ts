import { NextRequest, NextResponse } from "next/server";
import { withSaveKey } from "@/lib/saveKeyServer";
import { glErrorResponse, glWriter } from "@/lib/gl/routeAccess";
import { startDepreciation } from "@/lib/fixedAssets";

export const runtime = "nodejs";

// Starts depreciation: { date } a month-end; the opening entry for every
// asset bought by then, and monthly depreciation after it (0.5.85, A7 part
// 2). Super Admin only, like any change to the ledger.
export const POST = withSaveKey("fixed-assets-start", async (req: NextRequest) => {
  const access = await glWriter();
  if ("denied" in access) return access.denied;
  const body = await req.json().catch(() => null);
  const date = typeof body?.date === "string" ? body.date : "";
  try {
    const result = await startDepreciation(date, { id: access.session.uid, username: access.session.username });
    return NextResponse.json(result, { status: 201 });
  } catch (err) {
    return glErrorResponse(err);
  }
});
