import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { isAdminLevel } from "@/lib/users";
import { createFacility, listFacilities, isFacilityType } from "@/lib/facilities";
import { withSaveKey } from "@/lib/saveKeyServer";

export const runtime = "nodejs";

// GET is open to any signed-in user (not Admin-gated like job-titles') —
// every employee needs the Facility list to check in, not just Admins
// managing it. POST stays Admin-level-only, below.
export async function GET() {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  return NextResponse.json({ facilities: await listFacilities() });
}

// withSaveKey (0.4.83): a retry from the same form after a lost reply gets the
// first reply back instead of creating a second record (lib/saveKeyServer.ts).
export const POST = withSaveKey("facility", async (req: NextRequest) => {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!isAdminLevel(session.role)) {
    return NextResponse.json({ error: "Only Admins and Super Admins can manage facilities" }, { status: 403 });
  }

  const body = await req.json().catch(() => null);
  const name = typeof body?.name === "string" ? body.name.trim() : "";
  const address = typeof body?.address === "string" ? body.address.trim() : "";
  const facilityType = typeof body?.facilityType === "string" ? body.facilityType : "";
  if (!name) return NextResponse.json({ error: "A facility name is required" }, { status: 400 });
  if (!isFacilityType(facilityType)) {
    return NextResponse.json({ error: "Type must be office, warehouse, or vessel" }, { status: 400 });
  }

  const result = await createFacility({ name, address, facilityType });
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: 400 });
  return NextResponse.json({ facility: result.facility }, { status: 201 });
});
