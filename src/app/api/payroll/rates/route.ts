import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { getPayRates, setPayRates } from "@/lib/payroll";

export const runtime = "nodejs";

// The Social Protection Fund rates for payroll (0.5.92, phase e). Super
// Admin only, like the rest of Settings. Pre-filled; saving confirms them.
export async function GET() {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (session.role !== "super_admin") return NextResponse.json({ error: "Only the Super Admin can do this" }, { status: 403 });
  return NextResponse.json({ rates: await getPayRates() });
}

// { omaniEmployee, omaniEmployer, expatEmployer } percents (0–50), wageCap an
// amount or null for none.
export async function PUT(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (session.role !== "super_admin") return NextResponse.json({ error: "Only the Super Admin can do this" }, { status: 403 });
  const body = await req.json().catch(() => null);
  const pctOf = (v: unknown) => (typeof v === "number" && v >= 0 && v <= 50 ? Math.round(v * 1000) / 1000 : null);
  const omaniEmployee = pctOf(body?.omaniEmployee);
  const omaniEmployer = pctOf(body?.omaniEmployer);
  const expatEmployer = pctOf(body?.expatEmployer);
  if (omaniEmployee === null || omaniEmployer === null || expatEmployer === null) {
    return NextResponse.json({ error: "Enter each rate as a percent from 0 to 50" }, { status: 400 });
  }
  const capRaw = body?.wageCap;
  const wageCap = capRaw === null || capRaw === "" ? null : typeof capRaw === "number" && capRaw > 0 ? Math.round(capRaw * 1000) / 1000 : NaN;
  if (wageCap !== null && !Number.isFinite(wageCap)) return NextResponse.json({ error: "Enter the wage cap as an amount, or leave it empty for none" }, { status: 400 });
  await setPayRates({ omaniEmployee, omaniEmployer, expatEmployer, wageCap });
  return NextResponse.json({ rates: await getPayRates() });
}
