import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { isAdminLevel } from "@/lib/users";
import { deleteFinancialAccount, updateFinancialAccount } from "@/lib/financialAccounts";
import { isGlError } from "@/lib/gl/errors";
import { isFinancialAccountType } from "@/lib/accountingDisplay";
import { goneMessage } from "@/lib/notFound";

export const runtime = "nodejs";

function parseId(idParam: string): number | null {
  const id = Number(idParam);
  return Number.isInteger(id) && id > 0 ? id : null;
}

export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!isAdminLevel(session.role)) {
    return NextResponse.json({ error: "Only Admins and Super Admins can edit accounts" }, { status: 403 });
  }

  const id = parseId(params.id);
  if (!id) return NextResponse.json({ error: "Invalid id" }, { status: 400 });

  const body = await req.json().catch(() => null);
  const name = typeof body?.name === "string" ? body.name.trim() : "";
  const accountType = isFinancialAccountType(body?.accountType) ? body.accountType : "bank";
  const currency = typeof body?.currency === "string" && body.currency.trim() ? body.currency.trim() : "OMR";

  if (!name) return NextResponse.json({ error: "Name is required" }, { status: 400 });

  const account = await updateFinancialAccount(id, { name, accountType, currency }, { id: session.uid, username: session.username });
  if (!account) return NextResponse.json({ error: goneMessage("account") }, { status: 404 });
  return NextResponse.json({ account });
}

export async function DELETE(_req: NextRequest, { params }: { params: { id: string } }) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!isAdminLevel(session.role)) {
    return NextResponse.json({ error: "Only Admins and Super Admins can delete accounts" }, { status: 403 });
  }

  const id = parseId(params.id);
  if (!id) return NextResponse.json({ error: "Invalid id" }, { status: 400 });

  try {
    await deleteFinancialAccount(id, { id: session.uid, username: session.username });
  } catch (err) {
    // Its ledger account has postings (0.5.45).
    if (isGlError(err)) return NextResponse.json({ error: err.message }, { status: err.status });
    throw err;
  }
  return NextResponse.json({ ok: true });
}
