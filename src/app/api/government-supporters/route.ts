import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { isAdminLevel } from "@/lib/users";
import { canAccessModule } from "@/lib/orgModules";
import { createGovernmentSupporter, listGovernmentSupporters } from "@/lib/governmentSupport";
import { DEFAULT_PAGE_SIZE } from "@/lib/pagination";
import { isSupporterType } from "@/lib/governmentSupportDisplay";
import { withSaveKey } from "@/lib/saveKeyServer";

export const runtime = "nodejs";

export async function GET(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!isAdminLevel(session.role) && !(await canAccessModule(session, "accounting"))) {
    return NextResponse.json({ error: "Only Admins and Super Admins can view this" }, { status: 403 });
  }

  const { searchParams } = new URL(req.url);
  const page = Number(searchParams.get("page")) || 1;
  const pageSize = Number(searchParams.get("pageSize")) || DEFAULT_PAGE_SIZE;
  const { rows, total } = await listGovernmentSupporters(page, pageSize);
  return NextResponse.json({ supporters: rows, total });
}

// withSaveKey (0.4.83): a retry from the same form after a lost reply gets the
// first reply back instead of creating a second record (lib/saveKeyServer.ts).
export const POST = withSaveKey("government-supporter", async (req: NextRequest) => {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!isAdminLevel(session.role)) {
    return NextResponse.json({ error: "Only Admins and Super Admins can add supporters" }, { status: 403 });
  }

  const body = await req.json().catch(() => null);
  const name = typeof body?.name === "string" ? body.name.trim() : "";
  const supporterType = isSupporterType(body?.supporterType) ? body.supporterType : "other";
  const contact = typeof body?.contact === "string" ? body.contact.trim() : "";

  if (!name) return NextResponse.json({ error: "Name is required" }, { status: 400 });

  const supporter = await createGovernmentSupporter({ name, supporterType, contact });
  return NextResponse.json({ supporter }, { status: 201 });
});
