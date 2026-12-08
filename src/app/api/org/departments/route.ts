import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { isAdminLevel } from "@/lib/users";
import { createDepartment, listDepartments, listDepartmentsPage } from "@/lib/org";
import { isModuleKey, parseModuleLevels, type ModuleKey } from "@/lib/orgModulesDisplay";
import { withSaveKey } from "@/lib/saveKeyServer";

export const runtime = "nodejs";

// Two callers share this route: EmployeeDetailsModal's department picker
// fetches it with no `page` param and needs every department (unchanged,
// full list); organization/page.tsx's admin Departments table passes
// `page`/`pageSize` for its server-paginated view.
export async function GET(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!isAdminLevel(session.role)) {
    return NextResponse.json({ error: "Only Admins and Super Admins can view this" }, { status: 403 });
  }

  const { searchParams } = new URL(req.url);
  const pageParam = searchParams.get("page");
  if (pageParam === null) {
    return NextResponse.json({ departments: await listDepartments() });
  }
  const page = Number(pageParam) || 1;
  const pageSize = Number(searchParams.get("pageSize")) || undefined;
  const { rows, total } = await listDepartmentsPage(page, pageSize);
  return NextResponse.json({ departments: rows, total });
}

function parseDepartmentBody(body: any, superAdmin: boolean) {
  const moduleKeys: ModuleKey[] = Array.isArray(body?.moduleKeys) ? body.moduleKeys.filter(isModuleKey) : [];
  return {
    name: typeof body?.name === "string" ? body.name.trim() : "",
    description: typeof body?.description === "string" ? body.description.trim() : "",
    managerId: typeof body?.managerId === "number" ? body.managerId : null,
    directorId: typeof body?.directorId === "number" ? body.directorId : null,
    moduleKeys,
    // 0.5.87 (F1): only the Super Admin gives a Department more than view
    // (the user: the Super Admin designates the accountant).
    moduleLevels: superAdmin ? parseModuleLevels(body?.moduleLevels) : {},
  };
}

// Admin-level only (confirmed): Admins and Super Admins manage the structure.
// withSaveKey (0.4.83): a retry from the same form after a lost reply gets the
// first reply back instead of creating a second record (lib/saveKeyServer.ts).
export const POST = withSaveKey("department", async (req: NextRequest) => {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!isAdminLevel(session.role)) {
    return NextResponse.json({ error: "Only Admins and Super Admins can manage departments" }, { status: 403 });
  }

  const input = parseDepartmentBody(await req.json().catch(() => null), session.role === "super_admin");
  if (!input.name) return NextResponse.json({ error: "A department name is required" }, { status: 400 });

  const result = await createDepartment(input);
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: 400 });
  return NextResponse.json({ department: result.department }, { status: 201 });
});
