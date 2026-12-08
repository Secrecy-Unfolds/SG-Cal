import { NextResponse } from "next/server";
import { glErrorResponse, glWriter } from "@/lib/gl/routeAccess";
import { runDueDepreciation } from "@/lib/fixedAssets";

export const runtime = "nodejs";

// Posts every month-end's depreciation that's due now, as the nightly job
// would (0.5.86, A7 part 3). Each month is posted once, so a repeat does
// nothing. Super Admin only.
export async function POST() {
  const access = await glWriter();
  if ("denied" in access) return access.denied;
  try {
    const runs = await runDueDepreciation({ id: access.session.uid, username: access.session.username });
    return NextResponse.json({ runs });
  } catch (err) {
    return glErrorResponse(err);
  }
}
