import { NextRequest, NextResponse } from "next/server";
import { withSaveKey } from "@/lib/saveKeyServer";
import { createRequest, listRequests } from "@/lib/governmentRequests";
import { isRequestStage, parseRequestInput } from "@/lib/relationsDisplay";
import { parseId, relationsAccess, relationsConflict } from "@/lib/relationsRoute";
import { goneMessage } from "@/lib/notFound";

export const runtime = "nodejs";

// Requests to government bodies (0.5.103, Investor & Government Relations
// part 4). ?stage= and ?org= narrow the list.
export async function GET(req: NextRequest) {
  const access = await relationsAccess("view");
  if (!access.ok) return access.response;
  const sp = new URL(req.url).searchParams;
  const stage = sp.get("stage");
  return NextResponse.json({
    requests: await listRequests({ orgId: parseId(sp.get("org") ?? "") ?? undefined, stage: isRequestStage(stage) ? stage : null }),
  });
}

export const POST = withSaveKey("government_request", async (req: NextRequest) => {
  const access = await relationsAccess("edit");
  if (!access.ok) return access.response;
  const body = await req.json().catch(() => null);
  const orgId = parseId(String(body?.orgId ?? ""));
  if (!orgId) return NextResponse.json({ error: "Pick the government body" }, { status: 400 });
  const parsed = parseRequestInput(body);
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });
  try {
    const request = await createRequest(orgId, parsed.value, access.session.uid);
    if (!request) return NextResponse.json({ error: goneMessage("government body") }, { status: 404 });
    return NextResponse.json({ request }, { status: 201 });
  } catch (err) {
    const conflict = relationsConflict(err);
    if (conflict) return conflict;
    throw err;
  }
});
