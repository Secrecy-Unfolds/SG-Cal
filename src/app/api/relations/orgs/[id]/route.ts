import { NextRequest, NextResponse } from "next/server";
import { deleteRelationOrg, getRelationOrg, updateRelationOrg } from "@/lib/relations";
import { parseRelationOrgInput } from "@/lib/relationsDisplay";
import { isSupporterType } from "@/lib/governmentSupportDisplay";
import { parseId, relationsAccess, relationsConflict } from "@/lib/relationsRoute";
import { goneMessage } from "@/lib/notFound";

export const runtime = "nodejs";

const GONE = goneMessage("organization");

export async function GET(_req: NextRequest, { params }: { params: { id: string } }) {
  const access = await relationsAccess("view");
  if (!access.ok) return access.response;
  const id = parseId(params.id);
  if (!id) return NextResponse.json({ error: "Invalid id" }, { status: 400 });
  const org = await getRelationOrg(id);
  if (!org) return NextResponse.json({ error: GONE }, { status: 404 });
  return NextResponse.json({ org });
}

export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
  const access = await relationsAccess("edit");
  if (!access.ok) return access.response;
  const id = parseId(params.id);
  if (!id) return NextResponse.json({ error: "Invalid id" }, { status: 400 });
  const current = await getRelationOrg(id);
  if (!current) return NextResponse.json({ error: GONE }, { status: 404 });
  const body = await req.json().catch(() => null);
  const parsed = parseRelationOrgInput(current.kind, body, isSupporterType);
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });
  // The shared list's contact line is Accounting's field; the Relations form
  // doesn't show it, so an edit that doesn't send it keeps it.
  if (typeof body?.contact !== "string") parsed.value.contact = current.contact;
  try {
    const org = await updateRelationOrg(id, parsed.value);
    if (!org) return NextResponse.json({ error: GONE }, { status: 404 });
    return NextResponse.json({ org });
  } catch (err) {
    const conflict = relationsConflict(err);
    if (conflict) return conflict;
    throw err;
  }
}

// Edit can delete one Accounting doesn't have. One handed to Accounting is
// Admin-level only, the same as Accounting's own delete, and refused while
// money is recorded under it.
export async function DELETE(_req: NextRequest, { params }: { params: { id: string } }) {
  const access = await relationsAccess("edit");
  if (!access.ok) return access.response;
  const id = parseId(params.id);
  if (!id) return NextResponse.json({ error: "Invalid id" }, { status: 400 });
  const current = await getRelationOrg(id);
  if (!current) return NextResponse.json({ error: GONE }, { status: 404 });
  if (current.in_accounting && !access.isAdmin) {
    return NextResponse.json(
      { error: "This one is in Accounting too, so only an Admin or the Super Admin can delete it" },
      { status: 403 }
    );
  }
  try {
    if (!(await deleteRelationOrg(id))) return NextResponse.json({ error: GONE }, { status: 404 });
  } catch (err) {
    const conflict = relationsConflict(err);
    if (conflict) return conflict;
    throw err;
  }
  return NextResponse.json({ ok: true });
}
