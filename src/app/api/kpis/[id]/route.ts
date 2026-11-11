import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { canManageEmployeeKpis, deleteKpi, getKpiById, getKpiPeriodById, updateKpiGoal } from "@/lib/kpi";
import { goneMessage } from "@/lib/notFound";

export const runtime = "nodejs";

function parseId(raw: string): number | null {
  const id = Number(raw);
  return Number.isInteger(id) && id > 0 ? id : null;
}

export async function PUT(req: NextRequest, { params }: { params: { id: string } }) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const id = parseId(params.id);
  if (!id) return NextResponse.json({ error: "Invalid id" }, { status: 400 });

  const existing = await getKpiById(id);
  if (!existing) return NextResponse.json({ error: goneMessage("KPI") }, { status: 404 });

  if (!(await canManageEmployeeKpis(session, existing.employee_id))) {
    return NextResponse.json({ error: "You can only edit goals for your own direct reports" }, { status: 403 });
  }

  const period = await getKpiPeriodById(existing.period_id);
  if (!period || period.status !== "open") return NextResponse.json({ error: "This period is closed" }, { status: 409 });
  if (existing.status !== "pending") return NextResponse.json({ error: "Already scored" }, { status: 409 });

  const body = await req.json().catch(() => null);
  const title = typeof body?.title === "string" ? body.title.trim() : "";
  const description = typeof body?.description === "string" ? body.description.trim() : "";
  const target = typeof body?.target === "string" ? body.target.trim() : "";
  const weight = body?.weight === null || body?.weight === undefined || body?.weight === "" ? null : Number(body.weight);
  if (!title) return NextResponse.json({ error: "Title is required" }, { status: 400 });
  if (weight !== null && (!Number.isFinite(weight) || weight < 0)) {
    return NextResponse.json({ error: "Weight must be zero or more" }, { status: 400 });
  }

  const ok = await updateKpiGoal(id, { title, description, target, weight });
  if (!ok) return NextResponse.json({ error: "Could not save — it may have just been scored" }, { status: 409 });
  return NextResponse.json({ ok: true });
}

export async function DELETE(_req: NextRequest, { params }: { params: { id: string } }) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const id = parseId(params.id);
  if (!id) return NextResponse.json({ error: "Invalid id" }, { status: 400 });

  const existing = await getKpiById(id);
  if (!existing) return NextResponse.json({ error: goneMessage("KPI") }, { status: 404 });

  if (!(await canManageEmployeeKpis(session, existing.employee_id))) {
    return NextResponse.json({ error: "You can only edit goals for your own direct reports" }, { status: 403 });
  }

  const period = await getKpiPeriodById(existing.period_id);
  if (!period || period.status !== "open") return NextResponse.json({ error: "This period is closed" }, { status: 409 });

  await deleteKpi(id);
  return NextResponse.json({ ok: true });
}
