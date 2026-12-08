import {
  getLeaveBalancesForAll,
  listEmployeesWithDetails,
  listLeaveRequestsOverlapping,
  listPublicHolidays,
} from "@/lib/hr";
import { LEAVE_STATUS_LABELS, countLeaveDays, type LeaveStatus } from "@/lib/hrDisplay";
import { canAccessModule } from "@/lib/orgModules";
import { getDepartmentById } from "@/lib/org";
import { todayMuscat } from "@/lib/planTiming";
import { toMuscatDateInput } from "@/lib/time";
import {
  ReportInputError,
  dateRangeParams,
  describeRange,
  idParam,
  oneOfParam,
  type ReportDefinition,
} from "@/lib/reports/context";
import type { ReportTable } from "@/lib/reports/types";

// "HR: leave" (first batch, 2026-11-17), as two reports because the app
// shows them to different people:
//   - Leave requests: the /hr Leave Requests tab's list, open to Admin-level
//     and department "hr" viewers.
//   - Leave balances: the per-employee allowance / taken / remaining figures,
//     which the /hr page loads for Admin-level only (getLeaveBalancesForAll).
// Days are working days (Fri/Sat and public holidays skipped), the same
// count the leave form and balances already use.

const STATUSES = ["approved", "pending", "rejected"] as const;

export const leaveRequestsReport: ReportDefinition = {
  catalog: {
    key: "leave-requests",
    label: "Leave requests",
    group: "HR",
    description: "Leave requests that overlap a period, with working days counted and their status.",
    fields: [
      { key: "from", label: "From", type: "date", required: true, defaultValue: "yearStart" },
      { key: "to", label: "To", type: "date", required: true, defaultValue: "today" },
      {
        key: "status",
        label: "Status",
        type: "select",
        allLabel: "Any status",
        options: STATUSES.map((s) => ({ value: s, label: LEAVE_STATUS_LABELS[s] })),
      },
      { key: "departmentId", label: "Department", type: "source", source: "departments", allLabel: "All departments" },
    ],
  },

  async canRun(ctx) {
    return ctx.isAdmin || canAccessModule(ctx.session, "hr");
  },

  async build(params) {
    const { from, to } = dateRangeParams(params, true);
    const status = oneOfParam<LeaveStatus>(params, "status", "Status", STATUSES);
    const departmentId = idParam(params, "departmentId", "Department");

    const [requests, employees, holidays, department] = await Promise.all([
      listLeaveRequestsOverlapping(from!, to!),
      listEmployeesWithDetails(),
      listPublicHolidays(),
      departmentId ? getDepartmentById(departmentId) : Promise.resolve(null),
    ]);
    const holidayDates = holidays.map((h) => h.holiday_date);
    const byId = new Map(employees.map((e) => [e.user_id, e]));
    const rows = requests.filter(
      (r) => (!status || r.status === status) && (!departmentId || byId.get(r.user_id)?.department_id === departmentId)
    );

    let approvedDays = 0;
    let pendingDays = 0;
    const table: ReportTable = {
      kind: "table",
      title: "Requests",
      columns: [
        { key: "employee", header: "Employee", type: "text", width: 1.6 },
        { key: "username", header: "Username", type: "text", width: 1.1 },
        { key: "department", header: "Department", type: "text", width: 1.5 },
        { key: "start", header: "From", type: "date", width: 1 },
        { key: "end", header: "To", type: "date", width: 1 },
        { key: "days", header: "Working days", type: "integer", width: 0.8 },
        { key: "status", header: "Status", type: "text", width: 0.8 },
        { key: "reason", header: "Reason", type: "text", width: 2 },
        { key: "decided_by", header: "Decided by", type: "text", width: 1 },
        { key: "decided_on", header: "Decided on", type: "date", width: 1 },
      ],
      rows: rows.map((r) => {
        const person = byId.get(r.user_id);
        const days = countLeaveDays(r.start_date, r.end_date, holidayDates);
        if (r.status === "approved") approvedDays += days;
        if (r.status === "pending") pendingDays += days;
        return {
          employee: person?.name || r.username,
          username: r.username,
          department: person?.department || null,
          start: r.start_date,
          end: r.end_date,
          days,
          status: LEAVE_STATUS_LABELS[r.status],
          reason: r.reason,
          decided_by: r.decided_by_username,
          decided_on: r.decided_at ? toMuscatDateInput(new Date(r.decided_at)) : null,
        };
      }),
      emptyText: "No leave requests in this period.",
    };

    return {
      title: "Leave Requests",
      subtitle: [
        `Overlapping ${describeRange(from, to, "")}`,
        `Status: ${status ? LEAVE_STATUS_LABELS[status] : "Any"}`,
        `Department: ${department?.name ?? "All"}`,
      ].join(" · "),
      filenameBase: `leave-requests-${from}-to-${to}`,
      landscape: true,
      summary: [
        { label: "Requests", value: String(rows.length) },
        { label: "Approved days", value: String(approvedDays) },
        { label: "Pending days", value: String(pendingDays) },
        { label: "Rejected", value: String(rows.filter((r) => r.status === "rejected").length) },
      ],
      sections: [table],
      csv: table,
    };
  },
};

export const leaveBalancesReport: ReportDefinition = {
  // A getter, so the year list is worked out each time the page asks and
  // never goes stale over New Year.
  get catalog() {
    const thisYear = Number(todayMuscat().slice(0, 4));
    return {
      key: "leave-balances",
      label: "Leave balances",
      group: "HR" as const,
      description: "Each employee's annual leave allowance, days taken, days pending and days left for a year.",
      fields: [
        {
          key: "year",
          label: "Year",
          type: "select" as const,
          allLabel: `This year (${thisYear})`,
          options: [thisYear - 1, thisYear - 2, thisYear - 3].map((y) => ({ value: String(y), label: String(y) })),
        },
        { key: "departmentId", label: "Department", type: "source" as const, source: "departments" as const, allLabel: "All departments" },
      ],
    };
  },

  // Balances are on the /hr page for Admin-level only.
  async canRun(ctx) {
    return ctx.isAdmin;
  },

  async build(params) {
    const thisYear = Number(todayMuscat().slice(0, 4));
    const rawYear = params.year?.trim() ?? "";
    const year = rawYear === "" ? thisYear : Number(rawYear);
    if (!Number.isInteger(year) || year < 2000 || year > thisYear + 1) throw new ReportInputError("Year is not valid");
    const departmentId = idParam(params, "departmentId", "Department");

    const [balances, employees, department] = await Promise.all([
      getLeaveBalancesForAll(year),
      listEmployeesWithDetails(),
      departmentId ? getDepartmentById(departmentId) : Promise.resolve(null),
    ]);
    const people = employees
      .filter((e) => (departmentId ? e.department_id === departmentId : e.department_id !== null || e.annual_leave_days !== null))
      .sort((a, b) => (a.name || a.username).localeCompare(b.name || b.username));

    const table: ReportTable = {
      kind: "table",
      title: `Balances ${year}`,
      columns: [
        { key: "employee", header: "Employee", type: "text", width: 1.8 },
        { key: "username", header: "Username", type: "text", width: 1.2 },
        { key: "department", header: "Department", type: "text", width: 1.8 },
        { key: "allowance", header: "Allowance", type: "number" },
        { key: "taken", header: "Taken", type: "number" },
        { key: "pending", header: "Pending", type: "number" },
        { key: "remaining", header: "Left", type: "number" },
      ],
      rows: people.map((e) => {
        const b = balances[e.user_id];
        return {
          employee: e.name || e.username,
          username: e.username,
          department: e.department || null,
          allowance: b?.allowance ?? null,
          taken: b?.used ?? 0,
          pending: b?.pending ?? 0,
          remaining: b?.remaining ?? null,
        };
      }),
      emptyText: "No employees match these filters.",
    };

    return {
      title: "Leave Balances",
      subtitle: `Year ${year} · Department: ${department?.name ?? "All"} · working days`,
      filenameBase: `leave-balances-${year}`,
      summary: [
        { label: "Employees", value: String(people.length) },
        { label: "With an allowance", value: String(people.filter((e) => balances[e.user_id]?.allowance != null).length) },
        { label: "Days taken", value: String(people.reduce((s, e) => s + (balances[e.user_id]?.used ?? 0), 0)) },
        { label: "Days pending", value: String(people.reduce((s, e) => s + (balances[e.user_id]?.pending ?? 0), 0)) },
      ],
      sections: [table],
      csv: table,
    };
  },
};

