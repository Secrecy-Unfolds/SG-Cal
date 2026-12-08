import { NextRequest, NextResponse } from "next/server";
import { withSaveKey } from "@/lib/saveKeyServer";
import { createGlAccount, listGlAccounts } from "@/lib/gl/accounts";
import { glErrorResponse, glReader, glWriter } from "@/lib/gl/routeAccess";
import { getSession } from "@/lib/auth";
import { canModule } from "@/lib/orgModules";

export const runtime = "nodejs";

// The chart of accounts (0.5.43). Read: Admin-level, and (0.5.89, A2)
// staff with Edit on Accounting, whose expense-claim form chooses the
// expense account from it (codes and names only; no balances). Add: Super
// Admin.
export async function GET() {
  const access = await glReader();
  if ("denied" in access) {
    const session = await getSession();
    if (!session || !(await canModule(session, "accounting", "edit"))) return access.denied;
  }
  return NextResponse.json({ accounts: await listGlAccounts() });
}

export const POST = withSaveKey("gl-account", async (req: NextRequest) => {
  const access = await glWriter();
  if ("denied" in access) return access.denied;
  const body = await req.json().catch(() => null);
  try {
    const account = await createGlAccount({
      code: body?.code,
      name: body?.name,
      parentId: body?.parentId,
      description: body?.description,
      actor: { id: access.session.uid, username: access.session.username },
    });
    return NextResponse.json({ account }, { status: 201 });
  } catch (err) {
    return glErrorResponse(err);
  }
});
