import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { isAdminLevel } from "@/lib/users";
import { addPublicHolidays, listPublicHolidays, listPublicHolidaysPage } from "@/lib/hr";
import { withSaveKey } from "@/lib/saveKeyServer";

export const runtime = "nodejs";

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

// Any signed-in user can read the list. No `page` param returns the full
// list (unchanged) — the leave-request form needs it to preview how many
// working days a range counts. With `page`/`pageSize`, it's the /hr Public
// Holidays tab's server-paginated table.
export async function GET(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { searchParams } = new URL(req.url);
  const pageParam = searchParams.get("page");
  if (pageParam === null) {
    return NextResponse.json({ holidays: await listPublicHolidays() });
  }
  const page = Number(pageParam) || 1;
  const pageSize = Number(searchParams.get("pageSize")) || undefined;
  const { rows, total } = await listPublicHolidaysPage(page, pageSize);
  return NextResponse.json({ holidays: rows, total });
}

// Admin-level only. `toDate` is optional (a single day); a range adds one
// row per day, up to 31.
// withSaveKey (0.4.83): a retry from the same form after a lost reply gets the
// first reply back instead of creating a second record (lib/saveKeyServer.ts).
export const POST = withSaveKey("public-holiday", async (req: NextRequest) => {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!isAdminLevel(session.role)) {
    return NextResponse.json({ error: "Only Admins and Super Admins can manage public holidays" }, { status: 403 });
  }

  const body = await req.json().catch(() => null);
  const name = typeof body?.name === "string" ? body.name.trim() : "";
  const fromDate = typeof body?.fromDate === "string" ? body.fromDate : "";
  const toDate = typeof body?.toDate === "string" && body.toDate ? body.toDate : fromDate;

  if (!name) return NextResponse.json({ error: "A name is required" }, { status: 400 });
  if (!DATE_RE.test(fromDate) || !DATE_RE.test(toDate)) {
    return NextResponse.json({ error: "A valid date is required" }, { status: 400 });
  }
  if (toDate < fromDate) {
    return NextResponse.json({ error: "The end date must be on or after the start date" }, { status: 400 });
  }
  const spanDays = (Date.parse(toDate) - Date.parse(fromDate)) / 86_400_000 + 1;
  if (spanDays > 31) {
    return NextResponse.json({ error: "A holiday can span at most 31 days — add it in parts" }, { status: 400 });
  }

  const added = await addPublicHolidays({ fromDate, toDate, name, createdBy: session.uid });
  return NextResponse.json({ added }, { status: 201 });
});
