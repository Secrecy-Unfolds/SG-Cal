// Who may use Customer Relations' routes (0.5.113): the Sales module's level
// (lib/orgModules.ts): View to read, Edit to change. Admin-level has full
// access. The Sales Department gets Edit by default (the 0.5.113 schema
// block); the Super Admin can grant it to anyone else. Sales orders keep
// their own Admin-level rule.
import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { moduleLevel } from "@/lib/orgModules";
import { atLeast, type ModuleLevel } from "@/lib/orgModulesDisplay";
import { isAdminLevel } from "@/lib/users";
import type { SessionPayload } from "@/lib/session";
import { isInUseError } from "@/lib/inUse";
import { isCrmConflictError } from "@/lib/crm";

export type CrmAccess =
  | { ok: true; session: SessionPayload; level: ModuleLevel; isAdmin: boolean }
  | { ok: false; response: NextResponse };

// "approve" (0.5.116): a tender's bid / no-bid decision; 0.5.124: a
// partner's due diligence, and approving (or undoing) a partner's commission.
export async function crmAccess(need: "view" | "edit" | "approve"): Promise<CrmAccess> {
  const session = await getSession();
  if (!session) return { ok: false, response: NextResponse.json({ error: "Unauthorized" }, { status: 401 }) };
  const level = await moduleLevel(session, "sales");
  if (!atLeast(level, need)) {
    const error =
      need === "view"
        ? "Only Sales staff can see this"
        : need === "edit"
          ? "You can view Sales, but not change customers"
          : "Only someone who can approve in Sales (Admin-level by default) can do this";
    return { ok: false, response: NextResponse.json({ error }, { status: 403 }) };
  }
  return { ok: true, session, level, isAdmin: isAdminLevel(session.role) };
}

export function parseCrmId(value: string): number | null {
  const id = Number(value);
  return Number.isInteger(id) && id > 0 ? id : null;
}

// A refused write (a duplicate name, a missing owner, records under it) as
// a 409, or null for any other error (rethrow it).
export function crmConflict(err: unknown): NextResponse | null {
  if (isCrmConflictError(err) || isInUseError(err)) {
    return NextResponse.json({ error: (err as Error).message }, { status: 409 });
  }
  return null;
}
