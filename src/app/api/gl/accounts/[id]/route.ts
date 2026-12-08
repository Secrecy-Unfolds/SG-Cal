import { NextRequest, NextResponse } from "next/server";
import { deleteGlAccount, updateGlAccount } from "@/lib/gl/accounts";
import { glErrorResponse, glWriter } from "@/lib/gl/routeAccess";

export const runtime = "nodejs";

function parseId(value: string): number | null {
  const id = Number(value);
  return Number.isInteger(id) && id > 0 ? id : null;
}

// Rename, re-describe, or make an account (in)active. Super Admin only.
export async function PUT(req: NextRequest, { params }: { params: { id: string } }) {
  const access = await glWriter();
  if ("denied" in access) return access.denied;
  const id = parseId(params.id);
  if (!id) return NextResponse.json({ error: "Invalid id" }, { status: 400 });
  const body = await req.json().catch(() => null);
  try {
    const account = await updateGlAccount(id, {
      name: body?.name,
      description: body?.description,
      isActive: body?.isActive,
      actor: { id: access.session.uid, username: access.session.username },
    });
    return NextResponse.json({ account });
  } catch (err) {
    return glErrorResponse(err);
  }
}

// Only an account nothing depends on (lib/gl/accounts.ts). Super Admin only.
export async function DELETE(_req: NextRequest, { params }: { params: { id: string } }) {
  const access = await glWriter();
  if ("denied" in access) return access.denied;
  const id = parseId(params.id);
  if (!id) return NextResponse.json({ error: "Invalid id" }, { status: 400 });
  try {
    await deleteGlAccount(id, { id: access.session.uid, username: access.session.username });
    return NextResponse.json({ ok: true });
  } catch (err) {
    return glErrorResponse(err);
  }
}
