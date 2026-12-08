import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { query } from "@/lib/db";
import { getPayDetails, payrollRoles, setPayDetails } from "@/lib/payroll";
import { goneMessage } from "@/lib/notFound";

export const runtime = "nodejs";

// A person's pay details (0.5.92, payroll phase e): their bank account and
// fixed monthly allowances. Read: HR, the accountant, the releaser (the
// user: "seen only by HR, the accountant and the releaser"). Change: HR.
export async function GET(_req: NextRequest, { params }: { params: { userId: string } }) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const roles = await payrollRoles(session);
  if (!roles.isHr && !roles.isAccountant && !roles.isReleaser) return NextResponse.json({ error: "Only HR, the accountant or the releaser sees pay details" }, { status: 403 });
  const userId = Number(params.userId);
  if (!Number.isInteger(userId) || userId <= 0) return NextResponse.json({ error: "Invalid id" }, { status: 400 });
  const u = await query(`SELECT 1 FROM users WHERE id = $1`, [userId]);
  if (!u.rows[0]) return NextResponse.json({ error: goneMessage("user") }, { status: 404 });
  return NextResponse.json({ pay: await getPayDetails(userId), canEdit: roles.isHr });
}

// { bankName, iban, allowances: [{ label, amount }] }.
export async function PUT(req: NextRequest, { params }: { params: { userId: string } }) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!(await payrollRoles(session)).isHr) return NextResponse.json({ error: "Only HR changes pay details" }, { status: 403 });
  const userId = Number(params.userId);
  if (!Number.isInteger(userId) || userId <= 0) return NextResponse.json({ error: "Invalid id" }, { status: 400 });
  const u = await query(`SELECT 1 FROM users WHERE id = $1`, [userId]);
  if (!u.rows[0]) return NextResponse.json({ error: goneMessage("user") }, { status: 404 });
  const body = await req.json().catch(() => null);
  const allowances = Array.isArray(body?.allowances)
    ? body.allowances.map((a: { label?: unknown; amount?: unknown }) => ({ label: typeof a?.label === "string" ? a.label : "", amount: Number(a?.amount) }))
    : [];
  const result = await setPayDetails(
    userId,
    { bankName: typeof body?.bankName === "string" ? body.bankName : "", iban: typeof body?.iban === "string" ? body.iban : "", allowances },
    { id: session.uid, username: session.username }
  );
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: 400 });
  return NextResponse.json({ pay: await getPayDetails(userId) });
}
