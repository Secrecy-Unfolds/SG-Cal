import { query } from "@/lib/db";
import { addPublicHolidays, listPublicHolidays } from "@/lib/hr";
import { isAdminLevel } from "@/lib/users";
import { ImportRowError, textOf, type AppliedRow, type ImportDefinition } from "@/lib/imports/context";
import type { ImportColumn } from "@/lib/imports/types";
import type { ReportRow } from "@/lib/reports/types";

// Public holidays import (0.5.26). The same rules as HR → Public Holidays'
// form (POST /api/hr/holidays): Admin-level only, a name and a date range
// (To defaults to From) of at most 31 days; one holiday per day, and a day
// that's already a holiday keeps its existing name (addPublicHolidays).
// There's no edit in the app (only delete), so there's nothing to update:
// the page hides the switch, and a row whose days all exist is "No change".
// No email, the same as the form.

const COLUMNS: ImportColumn[] = [
  { key: "name", header: "Name", type: "text", required: "always", note: "e.g. National Day." },
  { key: "from", header: "From", type: "date", required: "always" },
  { key: "to", header: "To", type: "date", note: "The last day, for a holiday of several days. Blank: just the From day." },
];

const HEADER: Record<string, string> = Object.fromEntries(COLUMNS.map((c) => [c.key, c.header]));
const DAY_MS = 86_400_000;

export const holidaysImport: ImportDefinition = {
  catalog: {
    key: "holidays",
    label: "Public holidays",
    group: "HR",
    description:
      "Adds public holidays, one row per holiday (a range for a holiday of several days). Leave and attendance skip them. A day that's already a holiday keeps its name.",
    columns: COLUMNS,
    matchColumn: "from",
    updateNote:
      "Holidays have no edit in the app, so there's nothing to update: a day that's already a holiday is kept as it is. To rename one, delete it on HR → Public Holidays and import it again.",
    supportsUpdate: false,
    canExport: true,
  },

  // Managing public holidays is Admin-level only.
  async canRun(session) {
    return isAdminLevel(session.role);
  },

  async applyRow(row, ctx): Promise<AppliedRow> {
    const name = textOf(row, "name")!;
    const fromDate = textOf(row, "from")!;
    const toDate = textOf(row, "to") ?? fromDate;
    if (toDate < fromDate) throw new ImportRowError("To must be on or after From", HEADER.to);
    const spanDays = (Date.parse(toDate) - Date.parse(fromDate)) / DAY_MS + 1;
    if (spanDays > 31) throw new ImportRowError("A holiday can span at most 31 days; split it into parts", HEADER.to);

    const existing = await query<{ holiday_date: string; name: string }>(
      `SELECT holiday_date, name FROM public_holidays WHERE holiday_date BETWEEN $1 AND $2 ORDER BY holiday_date`,
      [fromDate, toDate]
    );
    const otherNames = Array.from(new Set(existing.rows.filter((h) => h.name.trim() !== name.trim()).map((h) => h.name)));
    if (otherNames.length > 0) {
      const days = existing.rows.filter((h) => h.name.trim() !== name.trim()).map((h) => h.holiday_date);
      ctx.warn(
        HEADER.from,
        `${days.length === 1 ? `${days[0]} is` : `${days.length} of these days are`} already a holiday (${otherNames.join(", ")}) and will keep that name.`
      );
    }
    const added = await addPublicHolidays({ fromDate, toDate, name, createdBy: ctx.session.uid });
    const label = fromDate === toDate ? `${name}: ${fromDate}` : `${name}: ${fromDate} to ${toDate}`;
    if (added === 0) return { action: "unchanged", label, changes: [] };
    return { action: "add", label, changes: added < spanDays ? [`${added} of ${spanDays} days new`] : [] };
  },

  // Every holiday, back as ranges: consecutive days with the same name are
  // one row, as they'd have been entered.
  async exportRows() {
    const rows: ReportRow[] = [];
    let current: { name: string; from: string; to: string } | null = null;
    for (const h of await listPublicHolidays()) {
      const day = String(h.holiday_date).slice(0, 10);
      const dayAfter: string | null = current ? new Date(Date.parse(current.to) + DAY_MS).toISOString().slice(0, 10) : null;
      if (current && h.name === current.name && day === dayAfter) {
        current.to = day;
        continue;
      }
      if (current) rows.push({ name: current.name, from: current.from, to: current.to === current.from ? null : current.to });
      current = { name: h.name, from: day, to: day };
    }
    if (current) rows.push({ name: current.name, from: current.from, to: current.to === current.from ? null : current.to });
    return rows;
  },
};
