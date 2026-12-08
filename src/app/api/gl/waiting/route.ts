import { NextResponse } from "next/server";
import { glReader } from "@/lib/gl/routeAccess";
import { listGlWaiting, processGlOutbox } from "@/lib/gl/postings";

export const runtime = "nodejs";

// The General Ledger's "Waiting to post" list (0.5.45): changes that
// couldn't post yet, with the reason. Admin-level, like the rest of the
// ledger's reading. Trying again only runs the posting rules, the same as
// the scheduled sweeps do, so anyone who can see the list may ask for it.
export async function GET() {
  const access = await glReader();
  if ("denied" in access) return access.denied;
  return NextResponse.json({ rows: await listGlWaiting() });
}

export async function POST() {
  const access = await glReader();
  if ("denied" in access) return access.denied;
  const result = await processGlOutbox({
    limit: 200,
    actor: { id: access.session.uid, username: access.session.username },
  });
  return NextResponse.json({ ...result, rows: await listGlWaiting() });
}
