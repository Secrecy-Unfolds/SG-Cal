import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { isAdminLevel } from "@/lib/users";
import { canAccessModule } from "@/lib/orgModules";
import { createFinancialAccount, listFinancialAccountsPage } from "@/lib/financialAccounts";
import { DEFAULT_PAGE_SIZE } from "@/lib/pagination";
import { isFinancialAccountType } from "@/lib/accountingDisplay";
import { withSaveKey } from "@/lib/saveKeyServer";

export const runtime = "nodejs";

export async function GET(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!isAdminLevel(session.role) && !(await canAccessModule(session, "accounting"))) {
    return NextResponse.json({ error: "Only Admins and Super Admins can view this" }, { status: 403 });
  }

  const { searchParams } = new URL(req.url);
  const page = Number(searchParams.get("page")) || 1;
  const pageSize = Number(searchParams.get("pageSize")) || DEFAULT_PAGE_SIZE;
  const { rows, total } = await listFinancialAccountsPage(page, pageSize);
  return NextResponse.json({ accounts: rows, total });
}

// withSaveKey (0.4.83): a retry from the same form after a lost reply gets the
// first reply back instead of creating a second record (lib/saveKeyServer.ts).
export const POST = withSaveKey("financial-account", async (req: NextRequest) => {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!isAdminLevel(session.role)) {
    return NextResponse.json({ error: "Only Admins and Super Admins can add accounts" }, { status: 403 });
  }

  const body = await req.json().catch(() => null);
  const name = typeof body?.name === "string" ? body.name.trim() : "";
  const accountType = isFinancialAccountType(body?.accountType) ? body.accountType : "bank";
  const currency = typeof body?.currency === "string" && body.currency.trim() ? body.currency.trim() : "OMR";

  if (!name) return NextResponse.json({ error: "Name is required" }, { status: 400 });

  let account;
  try {
    account = await createFinancialAccount({
      name,
      accountType,
      currency,
      createdBy: session.uid,
      createdByUsername: session.username,
    });
  } catch (err) {
    // Each account gets a ledger account coded 1130-1189 (0.5.45).
    if (err instanceof Error && err.message === "NO_LEDGER_CODE") {
      return NextResponse.json(
        { error: "Every ledger code for bank and cash accounts (1130-1189) is in use. Delete an unused account first." },
        { status: 409 }
      );
    }
    throw err;
  }
  return NextResponse.json({ account }, { status: 201 });
});
