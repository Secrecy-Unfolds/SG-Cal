import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { getApprovalRule, setApprovalRule } from "@/lib/approvals";
import { getBaseCurrency } from "@/lib/settings";

export const runtime = "nodejs";

// The approval thresholds (0.5.88, F6 phase b; the user: "thresholds set
// in Settings"). Super Admin only, like the rest of Settings.
export async function GET() {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (session.role !== "super_admin") return NextResponse.json({ error: "Only the Super Admin can do this" }, { status: 403 });
  return NextResponse.json({ expense: await getApprovalRule("expense"), baseCurrency: await getBaseCurrency() });
}

// { expense: { managerAbove, executiveAbove } }, each an amount in the base
// currency or null for never.
export async function PUT(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (session.role !== "super_admin") return NextResponse.json({ error: "Only the Super Admin can do this" }, { status: 403 });
  const body = await req.json().catch(() => null);
  const read = (v: unknown): number | null | "bad" => {
    if (v === null || v === "") return null;
    const n = typeof v === "number" ? v : typeof v === "string" ? Number(v) : NaN;
    return Number.isFinite(n) && n >= 0 && n <= 1e12 ? Math.round(n * 1000) / 1000 : "bad";
  };
  const managerAbove = read(body?.expense?.managerAbove);
  const executiveAbove = read(body?.expense?.executiveAbove);
  if (managerAbove === "bad" || executiveAbove === "bad") return NextResponse.json({ error: "Enter each threshold as an amount, or leave it empty for never" }, { status: 400 });
  if (managerAbove !== null && executiveAbove !== null && executiveAbove < managerAbove) {
    return NextResponse.json({ error: "The CEO / Super Admin threshold can't be below the manager's" }, { status: 400 });
  }
  await setApprovalRule("expense", { managerAbove, executiveAbove });
  return NextResponse.json({ expense: await getApprovalRule("expense") });
}
