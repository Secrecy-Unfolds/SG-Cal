// Who may use Investor & Government Relations' routes (0.5.100): the module's
// level (lib/orgModules.ts): View to read, Edit to change. Admin-level has
// full access. The IGR Department gets Edit by default (the 0.5.100 schema
// block); the Super Admin can grant it to anyone else (HR → Users → Module
// access). Nobody else learns anything here, not even that a record exists.
import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { moduleLevel } from "@/lib/orgModules";
import { atLeast, type ModuleLevel } from "@/lib/orgModulesDisplay";
import { isAdminLevel } from "@/lib/users";
import type { SessionPayload } from "@/lib/session";
import { isInUseError } from "@/lib/inUse";
import { isRelationConflictError } from "@/lib/relations";

export type RelationsAccess =
  | { ok: true; session: SessionPayload; level: ModuleLevel; isAdmin: boolean }
  | { ok: false; response: NextResponse };

export async function relationsAccess(need: "view" | "edit"): Promise<RelationsAccess> {
  const session = await getSession();
  if (!session) return { ok: false, response: NextResponse.json({ error: "Unauthorized" }, { status: 401 }) };
  const level = await moduleLevel(session, "relations");
  if (!atLeast(level, need)) {
    const error =
      need === "view"
        ? "Only Investor & Government Relations staff can see this"
        : "You can view Investor & Government Relations, but not change it";
    return { ok: false, response: NextResponse.json({ error }, { status: 403 }) };
  }
  return { ok: true, session, level, isAdmin: isAdminLevel(session.role) };
}

export function parseId(value: string): number | null {
  const id = Number(value);
  return Number.isInteger(id) && id > 0 ? id : null;
}

// A refused write (a duplicate name, a missing owner, money recorded under
// it) as a 409, or null for any other error (rethrow it).
export function relationsConflict(err: unknown): NextResponse | null {
  if (isRelationConflictError(err) || isInUseError(err)) {
    return NextResponse.json({ error: (err as Error).message }, { status: 409 });
  }
  return null;
}
