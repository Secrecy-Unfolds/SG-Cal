import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { isAdminLevel } from "@/lib/users";
import { canAccessModule } from "@/lib/orgModules";
import { listVendors, searchVendors } from "@/lib/procurement";
import { DEFAULT_PAGE_SIZE } from "@/lib/pagination";

export const runtime = "nodejs";

// `page` param present → the Procurement page's paginated Vendors table
// (listVendors, converted in place — no hidden non-UI consumer found).
// Otherwise unchanged: VendorFormModal's `q` typeahead search, or `{vendors:
// []}` when neither is given.
export async function GET(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!isAdminLevel(session.role) && !(await canAccessModule(session, "procurement"))) {
    return NextResponse.json({ error: "Only Admin-level accounts can view vendors" }, { status: 403 });
  }

  const { searchParams } = new URL(req.url);
  const pageParam = searchParams.get("page");
  if (pageParam !== null) {
    const page = Number(pageParam) || 1;
    const pageSize = Number(searchParams.get("pageSize")) || DEFAULT_PAGE_SIZE;
    const { rows, total } = await listVendors(page, pageSize);
    return NextResponse.json({ vendors: rows, total });
  }

  const q = req.nextUrl.searchParams.get("q")?.trim() ?? "";
  if (!q) return NextResponse.json({ vendors: [] });

  const vendors = await searchVendors(q);
  return NextResponse.json({ vendors });
}
