import { NextRequest, NextResponse } from "next/server";
import { withSaveKey } from "@/lib/saveKeyServer";
import { createCrmAccount, listCrmAccounts } from "@/lib/crm";
import { isCrmOrgType, isCrmStatus, parseCrmAccountInput } from "@/lib/crmDisplay";
import { crmAccess, crmConflict, parseCrmId } from "@/lib/crmRoute";
import { DEFAULT_PAGE_SIZE } from "@/lib/pagination";

export const runtime = "nodejs";

// Customer Relations (0.5.113): customers and prospects, a page at a time,
// with the list's search and filters.
export async function GET(req: NextRequest) {
  const access = await crmAccess("view");
  if (!access.ok) return access.response;
  const sp = new URL(req.url).searchParams;
  const status = sp.get("status");
  const orgType = sp.get("type");
  const { rows, total } = await listCrmAccounts(
    {
      search: sp.get("search") ?? "",
      status: isCrmStatus(status) ? status : null,
      orgType: isCrmOrgType(orgType) ? orgType : null,
      ownerId: parseCrmId(sp.get("owner") ?? ""),
    },
    Number(sp.get("page")) || 1,
    Math.min(Number(sp.get("pageSize")) || DEFAULT_PAGE_SIZE, 100)
  );
  return NextResponse.json({ accounts: rows, total });
}

// Added here, it stays out of Accounting until it's handed over.
export const POST = withSaveKey("crm_account", async (req: NextRequest) => {
  const access = await crmAccess("edit");
  if (!access.ok) return access.response;
  const parsed = parseCrmAccountInput(await req.json().catch(() => null));
  if ("error" in parsed) return NextResponse.json({ error: parsed.error }, { status: 400 });
  try {
    const account = await createCrmAccount(parsed.input, access.session.uid);
    return NextResponse.json({ account }, { status: 201 });
  } catch (err) {
    const conflict = crmConflict(err);
    if (conflict) return conflict;
    throw err;
  }
});
