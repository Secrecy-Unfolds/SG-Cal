import { NextResponse } from "next/server";
import { glReader, glWriter } from "@/lib/gl/routeAccess";
import { glActor } from "@/lib/gl/postings";
import { historyStatus, runHistoryBatch } from "@/lib/gl/history";

export const runtime = "nodejs";

// Converting history (0.5.47, F4 slice 3): posts the next batch of records
// from before automatic posting started. The Super Admin's, like posting
// manual entries. The page calls it again with `next` until it's null.
export async function GET() {
  const access = await glReader();
  if ("denied" in access) return access.denied;
  return NextResponse.json(await historyStatus());
}

export async function POST(request: Request) {
  const access = await glWriter();
  if ("denied" in access) return access.denied;
  const body = await request.json().catch(() => ({}));
  const after = typeof body?.after === "string" && /^\d+:\d{12}$/.test(body.after) ? body.after : null;
  const result = await runHistoryBatch({ after, actor: glActor(access.session) });
  return NextResponse.json({ ...result, status: await historyStatus() });
}
