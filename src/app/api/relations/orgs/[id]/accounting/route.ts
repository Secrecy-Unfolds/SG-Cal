import { NextRequest, NextResponse } from "next/server";
import { getRelationOrg, sendRelationOrgToAccounting } from "@/lib/relations";
import { parseId, relationsAccess } from "@/lib/relationsRoute";
import { goneMessage } from "@/lib/notFound";

export const runtime = "nodejs";

// Hands an investor or government body to Accounting (0.5.100), which can
// then record investments or support against it. Accounting sees its name,
// type and contact line; nothing else from here.
export async function POST(_req: NextRequest, { params }: { params: { id: string } }) {
  const access = await relationsAccess("edit");
  if (!access.ok) return access.response;
  const id = parseId(params.id);
  if (!id) return NextResponse.json({ error: "Invalid id" }, { status: 400 });
  const current = await getRelationOrg(id);
  if (!current) return NextResponse.json({ error: goneMessage("organization") }, { status: 404 });
  if (current.in_accounting) return NextResponse.json({ org: current });
  const org = await sendRelationOrgToAccounting(id);
  if (!org) return NextResponse.json({ error: goneMessage("organization") }, { status: 404 });
  return NextResponse.json({ org });
}
