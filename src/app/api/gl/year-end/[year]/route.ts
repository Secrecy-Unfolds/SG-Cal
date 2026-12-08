import { NextRequest, NextResponse } from "next/server";
import { withSaveKey } from "@/lib/saveKeyServer";
import { glErrorResponse, glReader, glWriter } from "@/lib/gl/routeAccess";
import { closeYear, reopenYear, yearEndStatus } from "@/lib/gl/yearEnd";

export const runtime = "nodejs";

const parseYear = (raw: string) => {
  const year = Number(raw);
  return Number.isInteger(year) && year >= 1900 && year <= 2200 ? year : null;
};

// A year's close: what it would post (or did), what blocks it, warnings
// (0.5.82). Admin-level to read.
export async function GET(_req: NextRequest, { params }: { params: { year: string } }) {
  const access = await glReader();
  if ("denied" in access) return access.denied;
  const year = parseYear(params.year);
  if (!year) return NextResponse.json({ error: "Choose a year" }, { status: 400 });
  return NextResponse.json({ status: await yearEndStatus(year) });
}

// Closes the year: the closing entry and the closed period, refused while
// anything is unfinished. Super Admin only (the user's choice, 2026-12-06).
export const POST = withSaveKey<{ params: { year: string } }>("gl-year-end", async (_req: NextRequest, { params }) => {
  const access = await glWriter();
  if ("denied" in access) return access.denied;
  const year = parseYear(params.year);
  if (!year) return NextResponse.json({ error: "Choose a year" }, { status: 400 });
  try {
    const closing = await closeYear(year, { id: access.session.uid, username: access.session.username });
    return NextResponse.json({ closing }, { status: 201 });
  } catch (err) {
    return glErrorResponse(err);
  }
});

// Reopens it: reverses the closing entry and reopens the period. Super
// Admin only; a later closed year has to be reopened first.
export async function DELETE(_req: NextRequest, { params }: { params: { year: string } }) {
  const access = await glWriter();
  if ("denied" in access) return access.denied;
  const year = parseYear(params.year);
  if (!year) return NextResponse.json({ error: "Choose a year" }, { status: 400 });
  try {
    await reopenYear(year, { id: access.session.uid, username: access.session.username });
    return NextResponse.json({ ok: true });
  } catch (err) {
    return glErrorResponse(err);
  }
}
