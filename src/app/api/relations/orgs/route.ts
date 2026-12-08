import { NextRequest, NextResponse } from "next/server";
import { withSaveKey } from "@/lib/saveKeyServer";
import { createRelationOrg, listRelationOrgs } from "@/lib/relations";
import { isRelationKind, isRelationPriority, isRelationStatus, parseRelationOrgInput } from "@/lib/relationsDisplay";
import { isSupporterType } from "@/lib/governmentSupportDisplay";
import { parseId, relationsAccess, relationsConflict } from "@/lib/relationsRoute";
import { DEFAULT_PAGE_SIZE } from "@/lib/pagination";

export const runtime = "nodejs";

// Investor & Government Relations (0.5.100): one kind's organizations, a
// page at a time, with the list's search and filters.
export async function GET(req: NextRequest) {
  const access = await relationsAccess("view");
  if (!access.ok) return access.response;
  const sp = new URL(req.url).searchParams;
  const kind = sp.get("kind");
  if (!isRelationKind(kind)) return NextResponse.json({ error: "Unknown kind" }, { status: 400 });
  const status = sp.get("status");
  const priority = sp.get("priority");
  const { rows, total } = await listRelationOrgs(
    kind,
    {
      search: sp.get("search") ?? "",
      status: isRelationStatus(status) ? status : null,
      priority: isRelationPriority(priority) ? priority : null,
      ownerId: parseId(sp.get("owner") ?? ""),
    },
    Number(sp.get("page")) || 1,
    Math.min(Number(sp.get("pageSize")) || DEFAULT_PAGE_SIZE, 100)
  );
  return NextResponse.json({ orgs: rows, total });
}

// Added here, it stays out of Accounting until it's handed over.
export const POST = withSaveKey("relation_org", async (req: NextRequest) => {
  const access = await relationsAccess("edit");
  if (!access.ok) return access.response;
  const body = await req.json().catch(() => null);
  const kind = body?.kind;
  if (!isRelationKind(kind)) return NextResponse.json({ error: "Pick investor or government body" }, { status: 400 });
  const parsed = parseRelationOrgInput(kind, body, isSupporterType);
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });
  try {
    const org = await createRelationOrg(kind, parsed.value, access.session.uid);
    return NextResponse.json({ org }, { status: 201 });
  } catch (err) {
    const conflict = relationsConflict(err);
    if (conflict) return conflict;
    throw err;
  }
});
