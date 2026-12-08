import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { isAdminLevel } from "@/lib/users";
import { isGlError } from "@/lib/gl/errors";

// Who reaches the general ledger's routes (0.5.43):
// - reading (the journal, the chart, the trial balance): Admin-level. Not
//   the Accounting Department's view-only members yet: the ledger shows
//   every amount unfiltered, and a Team/Project-scoped viewer may not see
//   all of them (Data security rule 3). F1's accountant role opens it up.
// - changing (manual entries, reversals, the chart): the Super Admin only,
//   the user's choice on 2026-11-28 until F1.

type Session = NonNullable<Awaited<ReturnType<typeof getSession>>>;

export async function glReader(): Promise<{ session: Session } | { denied: NextResponse }> {
  const session = await getSession();
  if (!session) return { denied: NextResponse.json({ error: "Unauthorized" }, { status: 401 }) };
  if (!isAdminLevel(session.role)) {
    return { denied: NextResponse.json({ error: "Only Admins and Super Admins can view the general ledger" }, { status: 403 }) };
  }
  return { session };
}

export async function glWriter(): Promise<{ session: Session } | { denied: NextResponse }> {
  const session = await getSession();
  if (!session) return { denied: NextResponse.json({ error: "Unauthorized" }, { status: 401 }) };
  if (session.role !== "super_admin") {
    return { denied: NextResponse.json({ error: "Only a Super Admin can change the general ledger" }, { status: 403 }) };
  }
  return { session };
}

// A GlError answers with its own message and status; anything else is
// re-thrown, so the route answers 500 and the error is logged.
export function glErrorResponse(err: unknown): NextResponse {
  if (isGlError(err)) return NextResponse.json({ error: err.message }, { status: err.status });
  throw err;
}
