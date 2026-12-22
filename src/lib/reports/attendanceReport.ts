import {
  listAttendanceForReport,
  listEmployeesWithDetails,
  listLeaveRequestsOverlapping,
  listPublicHolidays,
  type AttendanceRecordRow,
  type LeaveRequestRow,
} from "@/lib/hr";
import { countLeaveDays, countedPeriodEnd } from "@/lib/hrDisplay";
import { canAccessModule } from "@/lib/orgModules";
import { getDepartmentById } from "@/lib/org";
import { getFacilityById } from "@/lib/facilities";
import { todayMuscat } from "@/lib/planTiming";
import { toMuscatTimeInput } from "@/lib/time";
import {
  dateRangeParams,
  describeRange,
  idParam,
  oneOfParam,
  type ReportDefinition,
} from "@/lib/reports/context";
import type { ReportColumn, ReportRow, ReportTable } from "@/lib/reports/types";

// "HR: attendance" (first batch, 2026-11-17): per employee for a period,
// working days, days present, on approved leave and absent, hours worked,
// plus (in the "daily" view) every check-in. Access is the /hr Attendance
// tab's: Admin-level, or a department "hr" viewer (lib/orgModules.ts).
//
// Counting follows the app's existing rules: working days skip Friday,
// Saturday and public holidays (hrDisplay.ts's countLeaveDays); days that
// haven't finished yet never count as absent (countedPeriodEnd, the same
// rule the Discipline KPIs use); and nobody is absent before their join date.
// People listed: everyone with a Department, plus anyone else who checked in.

const VIEWS = ["summary", "daily"] as const;
type View = (typeof VIEWS)[number];

const DAY_MS = 86_400_000;

function eachDate(from: string, to: string): string[] {
  const out: string[] = [];
  for (let t = Date.parse(`${from}T00:00:00Z`), end = Date.parse(`${to}T00:00:00Z`); t <= end && out.length < 3700; t += DAY_MS) {
    out.push(new Date(t).toISOString().slice(0, 10));
  }
  return out;
}

// One person's attendance over [from, to], by the rules above. Shared by
// this report and the Employee profile PDF's "Attendance this month" tile
// (0.5.30), so the two always agree.
export type AttendanceTally = {
  working: number;
  present: number;
  onLeave: number;
  absent: number;
  hours: number;
  missingCheckout: number;
  autoCheckout: number;
};

export function tallyAttendance(input: {
  userId: number;
  joinDate: string | null;
  from: string;
  to: string;
  today: string;
  records: AttendanceRecordRow[];
  leaves: LeaveRequestRow[];
  isWorkingDay: (date: string) => boolean;
}): AttendanceTally {
  const { userId, joinDate, from, to, today, records, leaves, isWorkingDay } = input;
  const countedEnd = countedPeriodEnd(from, to, today);
  const mine = records.filter((r) => r.user_id === userId);
  const presentDates = new Set(mine.map((r) => r.work_date));
  const leaveDates = new Set<string>();
  for (const l of leaves) {
    if (l.user_id !== userId || l.status !== "approved") continue;
    const start = l.start_date > from ? l.start_date : from;
    const end = l.end_date < to ? l.end_date : to;
    for (const d of eachDate(start, end)) leaveDates.add(d);
  }
  const start = joinDate && joinDate > from ? joinDate : from;
  let working = 0;
  let present = 0;
  let onLeave = 0;
  let absent = 0;
  if (countedEnd && start <= countedEnd) {
    for (const d of eachDate(start, countedEnd)) {
      if (!isWorkingDay(d)) continue;
      working += 1;
      if (presentDates.has(d)) present += 1;
      else if (leaveDates.has(d)) onLeave += 1;
      else absent += 1;
    }
  }
  let hours = 0;
  for (const r of mine) {
    if (r.check_out_at) hours += (new Date(r.check_out_at).getTime() - new Date(r.check_in_at).getTime()) / 3_600_000;
  }
  return {
    working,
    present,
    onLeave,
    absent,
    hours: Math.round(hours * 100) / 100,
    missingCheckout: mine.filter((r) => !r.check_out_at && r.work_date < today).length,
    // 0.5.111: days closed by the automatic check-out (no check-out that day).
    autoCheckout: mine.filter((r) => r.auto_checked_out).length,
  };
}

const SUMMARY_COLUMNS: ReportColumn[] = [
  { key: "employee", header: "Employee", type: "text", width: 1.8 },
  { key: "username", header: "Username", type: "text", width: 1.2 },
  { key: "department", header: "Department", type: "text", width: 1.8 },
  { key: "working_days", header: "Working days", type: "integer" },
  { key: "present", header: "Present", type: "integer" },
  { key: "on_leave", header: "On leave", type: "integer" },
  { key: "absent", header: "Absent", type: "integer" },
  { key: "hours", header: "Hours worked", type: "number" },
  { key: "missing_checkout", header: "No check-out", type: "integer" },
  { key: "auto_checkout", header: "Auto check-out", type: "integer" },
];

const DAILY_COLUMNS: ReportColumn[] = [
  { key: "date", header: "Date", type: "date", width: 1 },
  { key: "employee", header: "Employee", type: "text", width: 1.6 },
  { key: "username", header: "Username", type: "text", width: 1.1 },
  { key: "department", header: "Department", type: "text", width: 1.6 },
  { key: "check_in", header: "Check-in", type: "text", width: 0.8 },
  { key: "check_out", header: "Check-out", type: "text", width: 0.8 },
  { key: "hours", header: "Hours", type: "number", width: 0.7 },
  { key: "facility", header: "Facility", type: "text", width: 1.2 },
  { key: "edited_by", header: "Edited by (admin)", type: "text", width: 1.1 },
];

export const attendanceReport: ReportDefinition = {
  catalog: {
    key: "attendance",
    label: "Attendance",
    group: "HR",
    description:
      "Per employee for a period: working days, present, on leave, absent and hours worked. The daily view adds every check-in and check-out.",
    fields: [
      { key: "from", label: "From", type: "date", required: true, defaultValue: "monthStart" },
      { key: "to", label: "To", type: "date", required: true, defaultValue: "today" },
      { key: "departmentId", label: "Department", type: "source", source: "departments", allLabel: "All departments" },
      { key: "facilityId", label: "Facility (check-ins)", type: "source", source: "facilities", allLabel: "All facilities" },
      {
        key: "view",
        label: "Detail",
        type: "select",
        allLabel: "Summary per employee",
        options: [{ value: "daily", label: "Summary + daily check-ins" }],
      },
    ],
  },

  async canRun(ctx) {
    return ctx.isAdmin || canAccessModule(ctx.session, "hr");
  },

  async build(params) {
    const { from, to } = dateRangeParams(params, true);
    const departmentId = idParam(params, "departmentId", "Department");
    const facilityId = idParam(params, "facilityId", "Facility");
    const view: View = oneOfParam<View>(params, "view", "Detail", VIEWS) ?? "summary";

    const [employees, allRecords, leaves, holidays, department, facility] = await Promise.all([
      listEmployeesWithDetails(),
      listAttendanceForReport(from!, to!),
      listLeaveRequestsOverlapping(from!, to!),
      listPublicHolidays(),
      departmentId ? getDepartmentById(departmentId) : Promise.resolve(null),
      facilityId ? getFacilityById(facilityId) : Promise.resolve(null),
    ]);
    const holidayDates = holidays.map((h) => h.holiday_date);
    const isWorkingDay = (date: string) => countLeaveDays(date, date, holidayDates) === 1;
    const records = facilityId ? allRecords.filter((r) => r.facility_id === facilityId) : allRecords;
    const today = todayMuscat();
    const countedEnd = countedPeriodEnd(from!, to!, today);

    const withRecords = new Set(records.map((r) => r.user_id));
    const people = employees
      .filter((e) => (departmentId ? e.department_id === departmentId : e.department_id !== null || withRecords.has(e.user_id)))
      .sort((a, b) => (a.name || a.username).localeCompare(b.name || b.username));
    const personById = new Map(people.map((p) => [p.user_id, p]));

    const summaryRows: ReportRow[] = people.map((e) => {
      const tally = tallyAttendance({
        userId: e.user_id,
        joinDate: e.join_date,
        from: from!,
        to: to!,
        today,
        records,
        leaves,
        isWorkingDay,
      });
      return {
        employee: e.name || e.username,
        username: e.username,
        department: e.department || null,
        working_days: tally.working,
        present: tally.present,
        on_leave: tally.onLeave,
        absent: tally.absent,
        hours: tally.hours,
        missing_checkout: tally.missingCheckout,
        auto_checkout: tally.autoCheckout,
      };
    });

    const summaryTable: ReportTable = {
      kind: "table",
      title: "Per employee",
      columns: SUMMARY_COLUMNS,
      rows: summaryRows,
      emptyText: "No employees match these filters.",
    };
    const dailyTable: ReportTable = {
      kind: "table",
      title: "Daily check-ins",
      columns: DAILY_COLUMNS,
      rows: records
        .filter((r) => personById.has(r.user_id))
        .map((r) => {
          const person = personById.get(r.user_id);
          const checkIn = new Date(r.check_in_at);
          const checkOut = r.check_out_at ? new Date(r.check_out_at) : null;
          return {
            date: r.work_date,
            employee: person ? person.name || person.username : r.username,
            username: r.username,
            department: person?.department || null,
            check_in: toMuscatTimeInput(checkIn),
            check_out: checkOut ? `${toMuscatTimeInput(checkOut)}${r.auto_checked_out ? " (auto)" : ""}` : null,
            hours: checkOut ? Math.round(((checkOut.getTime() - checkIn.getTime()) / 3_600_000) * 100) / 100 : null,
            facility: r.facility_name,
            edited_by: r.edited_by_username,
          };
        }),
      emptyText: "No check-ins in this period.",
    };

    const total = (key: string) => summaryRows.reduce((sum, r) => sum + Number(r[key] ?? 0), 0);
    return {
      title: "Attendance",
      subtitle: [
        describeRange(from, to, ""),
        `Department: ${department?.name ?? "All"}`,
        `Facility: ${facility?.name ?? "All"}`,
        countedEnd && countedEnd < to! ? `absences counted up to ${countedEnd}` : null,
      ]
        .filter(Boolean)
        .join(" · "),
      filenameBase: `attendance-${from}-to-${to}`,
      landscape: view === "daily",
      summary: [
        { label: "Employees", value: String(people.length) },
        { label: "Days present", value: String(total("present")) },
        { label: "Days on leave", value: String(total("on_leave")) },
        { label: "Days absent", value: String(total("absent")) },
      ],
      sections: view === "daily" ? [summaryTable, dailyTable] : [summaryTable],
      csv: view === "daily" ? dailyTable : summaryTable,
    };
  },
};
