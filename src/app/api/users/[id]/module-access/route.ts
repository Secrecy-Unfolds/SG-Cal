import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { isAdminLevel } from "@/lib/users";
import { query } from "@/lib/db";
import { getModuleAccessForUser, setModuleGrants } from "@/lib/orgModules";
import { MODULE_KEYS, isGrantLevel, isModuleKey, type GrantLevel, type ModuleKey } from "@/lib/orgModulesDisplay";
import { goneMessage } from "@/lib/notFound";

export const runtime = "nodejs";

const parseId = (raw: string) => {
  const id = Number(raw);
  return Number.isInteger(id) && id > 0 ? id : null;
};

// A person's module access (0.5.87, F1 phase a): per module, what their
// Departments give and their own grant. Super Admin only, as is changing it
// (the user, 2026-12-06: the Department sets the default, the Super Admin
// grants a person more on top).
export async function GET(_req: NextRequest, { params }: { params: { id: string } }) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (session.role !== "super_admin") return NextResponse.json({ error: "Only a Super Admin can see or change module access" }, { status: 403 });
  const id = parseId(params.id);
  if (!id) return NextResponse.json({ error: "Invalid id" }, { status: 400 });
  const user = await query<{ role: string }>(`SELECT role FROM users WHERE id = $1`, [id]);
  if (!user.rows[0]) return NextResponse.json({ error: goneMessage("user") }, { status: 404 });
  return NextResponse.json({ adminLevel: isAdminLevel(user.rows[0].role as never), modules: await getModuleAccessForUser(id) });
}

// { grants: { moduleKey: "view" | "edit" | "approve" | null } }: null
// removes the person's own grant (their Departments' level stays).
export async function PUT(req: NextRequest, { params }: { params: { id: string } }) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (session.role !== "super_admin") return NextResponse.json({ error: "Only a Super Admin can see or change module access" }, { status: 403 });
  const id = parseId(params.id);
  if (!id) return NextResponse.json({ error: "Invalid id" }, { status: 400 });
  const user = await query<{ role: string }>(`SELECT role FROM users WHERE id = $1`, [id]);
  if (!user.rows[0]) return NextResponse.json({ error: goneMessage("user") }, { status: 404 });
  const body = await req.json().catch(() => null);
  const raw = body?.grants;
  if (!raw || typeof raw !== "object") return NextResponse.json({ error: "Send the grants to set" }, { status: 400 });
  const grants: Partial<Record<ModuleKey, GrantLevel | null>> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (!isModuleKey(k)) continue;
    if (v === null || v === "none") grants[k] = null;
    else if (isGrantLevel(v)) grants[k] = v;
    else return NextResponse.json({ error: `Unknown level for ${k}` }, { status: 400 });
  }
  await setModuleGrants(id, grants, { id: session.uid, username: session.username });
  return NextResponse.json({ modules: await getModuleAccessForUser(id), keys: MODULE_KEYS });
}
