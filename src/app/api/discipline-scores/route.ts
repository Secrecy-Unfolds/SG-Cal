import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { canManageEmployeeKpis, getKpiPeriodById } from "@/lib/kpi";
import {
  computeAutoDisciplineMetrics,
  getDisciplineScores,
  listDisciplineDimensions,
  upsertDisciplineScore,
} from "@/lib/disciplineKpi";
import { goneMessage } from "@/lib/notFound";

export const runtime = "nodejs";

// Returns every dimension for one employee/period: "auto" ones carry a
// live-computed `value` (never stored — see disciplineKpi.ts), "rated"
// ones carry whatever's been saved in discipline_scores (null fields if
// never scored yet). Same visibility rule as Goals: Admin-level, or
// whoever currently manages this employee in the reporting chain.
export async function GET(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { searchParams } = new URL(req.url);
  const periodId = Number(searchParams.get("periodId"));
  const employeeId = Number(searchParams.get("employeeId"));
  if (!Number.isInteger(periodId) || periodId <= 0) return NextResponse.json({ error: "Invalid periodId" }, { status: 400 });
  if (!Number.isInteger(employeeId) || employeeId <= 0) return NextResponse.json({ error: "Invalid employeeId" }, { status: 400 });

  if (!(await canManageEmployeeKpis(session, employeeId))) {
    return NextResponse.json({ error: "Not available" }, { status: 403 });
  }

  const period = await getKpiPeriodById(periodId);
  if (!period || period.kind !== "discipline") return NextResponse.json({ error: goneMessage("discipline period") }, { status: 404 });

  const [dimensions, scores, auto] = await Promise.all([
    listDisciplineDimensions(),
    getDisciplineScores(periodId, employeeId),
    computeAutoDisciplineMetrics(employeeId, period.start_date, period.end_date),
  ]);
  const scoresByDimension = new Map(scores.map((s) => [s.dimension_id, s]));

  const result = dimensions.map((d) => ({
    dimension: d,
    value: d.category === "auto" ? auto[d.key as keyof typeof auto] : (scoresByDimension.get(d.id)?.score ?? null),
    comment: scoresByDimension.get(d.id)?.comment ?? "",
    scored_by_username: scoresByDimension.get(d.id)?.scored_by_username ?? null,
    scored_at: scoresByDimension.get(d.id)?.scored_at ?? null,
  }));

  return NextResponse.json({ dimensions: result });
}

// Saves one "rated" dimension's score. "auto" dimensions can't be scored
// here — they're always computed, never hand-entered (checked against the
// real dimension row, not trusted from the client).
export async function POST(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const body = await req.json().catch(() => null);
  const periodId = Number(body?.periodId);
  const employeeId = Number(body?.employeeId);
  const dimensionId = Number(body?.dimensionId);
  const score = Number(body?.score);
  const comment = typeof body?.comment === "string" ? body.comment.trim() : "";
  if (!Number.isInteger(periodId) || periodId <= 0) return NextResponse.json({ error: "Invalid periodId" }, { status: 400 });
  if (!Number.isInteger(employeeId) || employeeId <= 0) return NextResponse.json({ error: "Invalid employeeId" }, { status: 400 });
  if (!Number.isInteger(dimensionId) || dimensionId <= 0) return NextResponse.json({ error: "Invalid dimensionId" }, { status: 400 });
  if (!Number.isFinite(score)) return NextResponse.json({ error: "Invalid score" }, { status: 400 });

  if (!(await canManageEmployeeKpis(session, employeeId))) {
    return NextResponse.json({ error: "Not available" }, { status: 403 });
  }

  const period = await getKpiPeriodById(periodId);
  if (!period || period.kind !== "discipline") return NextResponse.json({ error: goneMessage("discipline period") }, { status: 404 });
  if (period.status !== "open") return NextResponse.json({ error: "This period is closed" }, { status: 409 });

  const dimensions = await listDisciplineDimensions();
  const dimension = dimensions.find((d) => d.id === dimensionId);
  if (!dimension) return NextResponse.json({ error: goneMessage("discipline dimension") }, { status: 404 });
  if (dimension.category !== "rated") {
    return NextResponse.json({ error: `"${dimension.label}" is computed automatically — it can't be scored by hand` }, { status: 400 });
  }
  if (score < 1 || score > 5) return NextResponse.json({ error: "Score must be between 1 and 5" }, { status: 400 });

  const saved = await upsertDisciplineScore({ periodId, employeeId, dimensionId, score, comment, scoredBy: session.uid });
  return NextResponse.json({ score: saved });
}
