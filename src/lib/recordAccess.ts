import { NextResponse } from "next/server";
import { isAdminLevel, type UserRole } from "@/lib/users";
import { loadOrgSnapshot } from "@/lib/orgHierarchy";
import { getRecordScopeForUser, isRecordInScope } from "@/lib/orgScope";

// v4 Team/Project narrowing for ONE record opened by its id (0.5.31, asked
// for 2026-11-24: "make sure the data is secure and no cross team can access
// data which is not authorized"). The lists already narrow (lib/orgScope.ts's
// scopeWhereClause); without this, someone with the module could open
// another team's purchase order, vendor invoice or customer invoice by
// changing the number in a link. The same rule as the lists: Admin-level
// sees everything; otherwise an untagged record is open to everyone in the
// module, and a tagged one only to people whose scope holds its project or
// team. Callers check module access first, as before.

export type ScopedRow = { project_id: number | null; team_id: number | null };

export async function canViewScopedRecord(session: { uid: number; role: UserRole }, row: ScopedRow): Promise<boolean> {
  if (isAdminLevel(session.role)) return true;
  return isRecordInScope(getRecordScopeForUser(await loadOrgSnapshot(), session.uid), row);
}

// The API answer when it isn't: 403, saying why, without any of the record.
export function outsideYourTeams(what: string): NextResponse {
  return NextResponse.json(
    { error: `This ${what} belongs to a team or project you don't have access to` },
    { status: 403 }
  );
}
