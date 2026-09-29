import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { isAdminLevel } from "@/lib/users";
import { createProject, listProjects, listProjectsPage } from "@/lib/projects";
import { isProjectStatus } from "@/lib/projectDisplay";
import { parseProjectBody } from "@/lib/projectInput";

export const runtime = "nodejs";

// Two callers share this route: the department/plan/product pickers fetch
// it with no `page` param and need every project (unchanged, full list);
// the Projects list page passes `page`/`pageSize`/`status` for its
// server-paginated table. Keeping both on one route (rather than adding a
// second) is strictly additive — the picker callers are unaffected.
export async function GET(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!isAdminLevel(session.role)) {
    return NextResponse.json({ error: "Only Admins and Super Admins can view this" }, { status: 403 });
  }

  const { searchParams } = new URL(req.url);
  const pageParam = searchParams.get("page");
  if (pageParam === null) {
    return NextResponse.json({ projects: await listProjects() });
  }
  const statusParam = searchParams.get("status");
  const status = isProjectStatus(statusParam) ? statusParam : undefined;
  const page = Number(pageParam) || 1;
  const pageSize = Number(searchParams.get("pageSize")) || undefined;
  const { rows, total } = await listProjectsPage(status, page, pageSize);
  return NextResponse.json({ projects: rows, total });
}

// Admin-level only for now (confirmed): Admins and Super Admins manage the
// org structure; Project Heads editing their own project comes with the
// visibility phase.
export async function POST(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!isAdminLevel(session.role)) {
    return NextResponse.json({ error: "Only Admins and Super Admins can create projects" }, { status: 403 });
  }

  const parsed = await parseProjectBody(await req.json().catch(() => null));
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });

  const result = await createProject(parsed.input, session.uid);
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: 400 });
  return NextResponse.json({ project: result.project }, { status: 201 });
}
