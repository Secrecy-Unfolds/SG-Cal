import {
  getEmployeeDetails,
  getLeaveBalance,
  getLeaveBalancesForAll,
  listAttendanceForReport,
  listEmployeeDocuments,
  listEmployeesWithDetails,
  listLeaveRequestsOverlapping,
  listPublicHolidays,
  listSubordinatesWithDetails,
  type EmployeeDetails,
} from "@/lib/hr";
import {
  EMPLOYEE_DOCUMENT_TYPE_LABELS,
  countLeaveDays,
  isExpatCountry,
  type EmployeeDocumentRow,
  type LeaveBalance,
} from "@/lib/hrDisplay";
import { getDirectReportIds } from "@/lib/kpi";
import {
  ATTACHMENT_OUTCOME_TEXT,
  careerTimeline,
  loadAttachments,
  loadChangeLog,
  loadKpiHistory,
  loadNameLookups,
  salaryTimeline,
  type AttachmentOutcome,
} from "@/lib/reports/profileExtras";
import { listUsers, type UserSummary } from "@/lib/users";
import { formatJobTitle } from "@/lib/orgDisplay";
import { formatDateOnly, formatMoney } from "@/lib/procurementDisplay";
import { todayMuscat } from "@/lib/planTiming";
import { toMuscatDateInput } from "@/lib/time";
import { ReportInputError, idParam, type ReportContext, type ReportDefinition } from "@/lib/reports/context";
import { tallyAttendance } from "@/lib/reports/attendanceReport";
import { fetchProfilePhoto, newPhotoBudget } from "@/lib/reports/profilePhoto";
import type {
  ReportColumn,
  ReportProfile,
  ReportProfileField,
  ReportRow,
  ReportSection,
  ReportTable,
  ReportTone,
} from "@/lib/reports/types";

// "Employee Profile (complete)" — the user's own addition to the first batch,
// 2026-11-17: every field of an employee's HR record, as a PDF per person
// (or everyone, a page each) and a CSV with one row per person.
//
// Who can be exported is exactly who the app shows (lib/hr.ts,
// getEmployeeDetailsForViewer): Admin-level, everyone in full; anyone else,
// themselves in full plus the people below them in the reporting chain,
// with salary and leave allowance left out (redactForHierarchicalView).
//
// The PDF (0.5.30, asked for 2026-11-24: "include his picture and other
// stuff, like a proper high tech modern report") is a profile page per
// person (lib/pdf/profileSection.tsx): photo, name, job and tags; tiles for
// length of service, leave left this year, attendance this month and the
// next date to expire; then the record as cards, with every expiry date
// marked valid / within 60 days / expired. Leave and attendance follow the
// pay rule above: only for Admin-level viewers and for the person
// themselves, never for someone below you. The CSV is unchanged.
//
// 0.5.32 (asked for 2026-11-24): a light glass design; a KPI chart (Admin-
// level, the person, or their direct manager: the KPI report's rule); career
// history for everyone who can see the profile and salary history under the
// pay rule (both from the change log, lib/reports/profileExtras.ts);
// passport and visa only for someone not from Oman (hrDisplay.ts's
// isExpatCountry, the HR form's rule); and, for a one-person export, the
// documents on file attached after the profile.

type Reportable = { employee: EmployeeDetails; payHidden: boolean };

// People per part when everyone's profiles are exported (0.5.55).
export const PROFILE_PART_SIZE = 15;

export async function listReportableEmployees(ctx: ReportContext): Promise<Reportable[]> {
  if (ctx.isAdmin) return (await listEmployeesWithDetails()).map((employee) => ({ employee, payHidden: false }));
  const [self, below] = await Promise.all([getEmployeeDetails(ctx.session.uid), listSubordinatesWithDetails(ctx.session.uid)]);
  return [
    ...(self ? [{ employee: self, payHidden: false }] : []),
    ...below.filter((e) => e.user_id !== ctx.session.uid).map((employee) => ({ employee, payHidden: true })),
  ];
}

export function employeeOptionLabel(e: EmployeeDetails): string {
  return e.name && e.name !== e.username ? `${e.name} (${e.username})` : e.username;
}

const date = (v: string | null) => (v ? formatDateOnly(v) : "");

const DAY_MS = 86_400_000;
const daysFrom = (fromIso: string, toIso: string) =>
  Math.round((Date.parse(`${toIso}T00:00:00Z`) - Date.parse(`${fromIso}T00:00:00Z`)) / DAY_MS);
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

// An expiry date at a glance: expired (red), within 60 days (amber), valid.
export function expiryTag(dateIso: string | null, today: string): { text: string; tone: ReportTone } | undefined {
  if (!dateIso) return undefined;
  const days = daysFrom(today, dateIso);
  if (days < 0) return { text: `Expired ${plural(-days, "day")} ago`, tone: "bad" };
  if (days === 0) return { text: "Expires today", tone: "bad" };
  if (days <= 60) return { text: `${plural(days, "day")} left`, tone: "warn" };
  return { text: "Valid", tone: "ok" };
}

// Whole months from a to b ("YYYY-MM-DD"), not counting a part month.
function monthsBetween(a: string, b: string): number {
  const [ay, am, ad] = a.split("-").map(Number);
  const [by, bm, bd] = b.split("-").map(Number);
  return (by - ay) * 12 + (bm - am) - (bd < ad ? 1 : 0);
}

export function serviceLength(joinIso: string | null, today: string): { value: string; note: string } {
  if (!joinIso) return { value: "—", note: "No join date on file" };
  if (joinIso > today) return { value: "Not yet", note: `Joins ${formatDateOnly(joinIso)}` };
  const months = monthsBetween(joinIso, today);
  const years = Math.floor(months / 12);
  const rest = months % 12;
  const yrs = `${years} yr${years === 1 ? "" : "s"}`;
  const value = years === 0 ? `${rest} mo` : rest === 0 ? yrs : `${yrs} ${rest} mo`;
  return { value, note: `Since ${formatDateOnly(joinIso)}` };
}

export function ageOn(dobIso: string | null, today: string): number | null {
  if (!dobIso || dobIso > today) return null;
  return Math.floor(monthsBetween(dobIso, today) / 12);
}

// "Fatma Al Harthy" -> "FH"; one word -> its first two letters.
export function initialsOf(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return "?";
  const first = Array.from(words[0])[0] ?? "";
  const second = words.length > 1 ? (Array.from(words[words.length - 1])[0] ?? "") : (Array.from(words[0])[1] ?? "");
  return (first + second).toUpperCase();
}

// Passport and visa only matter for someone not from Oman. A blank country
// with passport details on file still shows them, so nothing is hidden by
// a missing country.
export function showsTravelDocuments(e: Pick<EmployeeDetails, "country" | "passport_number" | "passport_expiry" | "visa_expiry">): boolean {
  if (isExpatCountry(e.country)) return true;
  return e.country.trim() === "" && !!(e.passport_number || e.passport_expiry || e.visa_expiry);
}

// The dates that run out, soonest (or longest expired) first.
function expiries(e: EmployeeDetails): { label: string; date: string }[] {
  const travel = showsTravelDocuments(e);
  const all: [string, string | null][] = [
    ["Contract", e.contract_expiry],
    ["Civil ID", e.civil_id_expiry],
    ["Passport", travel ? e.passport_expiry : null],
    ["Visa", travel ? e.visa_expiry : null],
  ];
  return all
    .filter((x): x is [string, string] => !!x[1])
    .map(([label, d]) => ({ label, date: d }))
    .sort((a, b) => a.date.localeCompare(b.date));
}

// Each document type's current (highest) version.
function currentDocuments(docs: EmployeeDocumentRow[]): EmployeeDocumentRow[] {
  const latest = new Map<string, EmployeeDocumentRow>();
  for (const d of docs) {
    const seen = latest.get(d.doc_type);
    if (!seen || d.version_number > seen.version_number) latest.set(d.doc_type, d);
  }
  return [...latest.values()];
}

// A number as people write it: "30", "9.5" (numeric columns come back as
// "30.0", 0.5.54).
const plainNumber = (value: string | number | null): string | null => {
  if (value === null || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? String(n) : String(value);
};

const field = (label: string, value: string | number | null, tag?: ReportProfileField["tag"]): ReportProfileField => ({
  label,
  value: value === null ? "" : String(value),
  ...(tag ? { tag } : {}),
});

const CSV_COLUMNS: ReportColumn[] = [
  { key: "name", header: "Name", type: "text" },
  { key: "username", header: "Username", type: "text" },
  { key: "email", header: "Email", type: "text" },
  { key: "phone", header: "Phone", type: "text" },
  { key: "department", header: "Department", type: "text" },
  { key: "job_title", header: "Job title", type: "text" },
  { key: "position", header: "Position", type: "text" },
  { key: "reports_to", header: "Reports to", type: "text" },
  { key: "join_date", header: "Join date", type: "date" },
  { key: "contract_expiry", header: "Contract expiry", type: "date" },
  { key: "usual_facility", header: "Usual facility", type: "text" },
  { key: "salary", header: "Salary", type: "money", currencyKey: "salary_currency" },
  { key: "salary_currency", header: "Salary currency", type: "text" },
  { key: "annual_leave_days", header: "Annual leave days", type: "number" },
  { key: "civil_id", header: "Civil ID", type: "text" },
  { key: "civil_id_expiry", header: "Civil ID expiry", type: "date" },
  { key: "passport_number", header: "Passport number", type: "text" },
  { key: "passport_expiry", header: "Passport expiry", type: "date" },
  { key: "visa_expiry", header: "Visa expiry", type: "date" },
  { key: "father_name", header: "Father's name", type: "text" },
  { key: "date_of_birth", header: "Date of birth", type: "date" },
  { key: "gender", header: "Gender", type: "text" },
  { key: "religion", header: "Religion", type: "text" },
  { key: "country", header: "Country", type: "text" },
  { key: "education_level", header: "Education level", type: "text" },
  { key: "degree_field", header: "Degree field", type: "text" },
  { key: "graduation_date", header: "Graduation date", type: "date" },
  { key: "years_experience", header: "Years of experience", type: "number" },
  { key: "recommended_by", header: "Recommended by", type: "text" },
  { key: "emergency_contact_name", header: "Emergency contact", type: "text" },
  { key: "emergency_contact_phone", header: "Emergency contact phone", type: "text" },
  { key: "documents", header: "Documents on file", type: "text" },
];

export const employeeProfileReport: ReportDefinition = {
  catalog: {
    key: "employee-profile",
    label: "Employee profile (complete)",
    group: "HR",
    description:
      "A profile page per person with their photo: job, length of service, leave and attendance (yours, or everyone's for Admins), identity documents with expiry warnings, education, emergency contact and documents on file. Pick one person, or everyone you can see.",
    fields: [{ key: "employeeId", label: "Employee", type: "source", source: "employees", allLabel: "Everyone I can see" }],
    // Everyone's profiles come in parts of 15 (0.5.55, asked for
    // 2026-12-01: "break it in smaller and do one at a time to keep it from
    // breaking"). 15 profiles with photos is about 3.5 MB at most.
    pdfParts: { field: "employeeId", size: PROFILE_PART_SIZE },
  },

  // Everyone has at least their own profile.
  async canRun() {
    return true;
  },

  async build(params, ctx) {
    const employeeId = idParam(params, "employeeId", "Employee");
    const reportable = await listReportableEmployees(ctx);
    const chosen = employeeId ? reportable.filter((r) => r.employee.user_id === employeeId) : reportable;
    if (employeeId && chosen.length === 0) throw new ReportInputError("You can't export that employee's profile");
    chosen.sort((a, b) => (a.employee.name || a.employee.username).localeCompare(b.employee.name || b.employee.username));

    // One part of everyone (0.5.55): people (part-1)×size+1 to part×size, in
    // the same order as the whole list.
    const part = employeeId ? null : idParam(params, "part", "Part");
    const parts = Math.max(1, Math.ceil(chosen.length / PROFILE_PART_SIZE));
    if (part !== null) {
      if (part > parts) throw new ReportInputError(`There are only ${parts} ${parts === 1 ? "part" : "parts"}. Reload the page and try again.`);
      chosen.splice(0, chosen.length, ...chosen.slice((part - 1) * PROFILE_PART_SIZE, part * PROFILE_PART_SIZE));
    }

    const today = todayMuscat();
    const year = Number(today.slice(0, 4));
    const monthStart = `${today.slice(0, 7)}-01`;
    const monthLabel = new Intl.DateTimeFormat("en-GB", { month: "short", year: "numeric", timeZone: "UTC" }).format(
      new Date(`${monthStart}T00:00:00Z`)
    );
    // Leave and attendance only for people whose pay this viewer may see.
    const showPersonal = chosen.some((r) => !r.payHidden);

    const [users, snapshot, documents, balances, monthRecords, monthLeaves, holidays] = await Promise.all([
      listUsers(),
      ctx.snapshot(),
      Promise.all(chosen.map((r) => listEmployeeDocuments(r.employee.user_id))),
      !showPersonal
        ? Promise.resolve<Record<number, LeaveBalance>>({})
        : ctx.isAdmin
          ? getLeaveBalancesForAll(year)
          : getLeaveBalance(ctx.session.uid, year).then((b): Record<number, LeaveBalance> => ({ [ctx.session.uid]: b })),
      showPersonal ? listAttendanceForReport(monthStart, today) : Promise.resolve([]),
      showPersonal ? listLeaveRequestsOverlapping(monthStart, today) : Promise.resolve([]),
      showPersonal ? listPublicHolidays() : Promise.resolve([]),
    ]);
    const userById = new Map<number, UserSummary>(users.map((u) => [u.id, u]));
    const holidayDates = holidays.map((h) => h.holiday_date);

    // KPIs: Admin-level, the person themselves, or their direct manager.
    const directReports = new Set(getDirectReportIds(snapshot, ctx.session.uid));
    const seesKpis = (uid: number) => ctx.isAdmin || uid === ctx.session.uid || directReports.has(uid);
    const ids = chosen.map((r) => r.employee.user_id);
    const [kpis, changeLog, names] = await Promise.all([
      loadKpiHistory(ids.filter(seesKpis)),
      loadChangeLog(ids),
      loadNameLookups(),
    ]);
    // A one-person export carries that person's documents after the profile.
    const attached = employeeId && chosen.length === 1 ? await loadAttachments(currentDocuments(documents[0])) : null;
    const isWorkingDay = (d: string) => countLeaveDays(d, d, holidayDates) === 1;

    // One at a time, so the whole PDF stays inside the photo budget.
    const budget = newPhotoBudget();
    const photos: (string | null)[] = [];
    for (const r of chosen) photos.push(await fetchProfilePhoto(userById.get(r.employee.user_id)?.picture_url ?? null, budget));

    const sections: ReportSection[] = [];
    const csvRows: ReportRow[] = [];
    chosen.forEach(({ employee: e, payHidden }, i) => {
      const user = userById.get(e.user_id);
      const bossId = snapshot.boss.get(e.user_id) ?? null;
      const reportsTo = bossId === null ? "" : snapshot.people.get(bossId)?.username ?? "";
      const bossName = bossId === null ? "" : userById.get(bossId)?.name || reportsTo;
      const jobTitle = formatJobTitle(
        e.job_title ? { name: e.job_title, qualified_by_department: e.job_title_qualified } : null,
        e.department || null
      );
      const docs = currentDocuments(documents[i]);
      const docSummary = docs.map((d) => `${EMPLOYEE_DOCUMENT_TYPE_LABELS[d.doc_type]} v${d.version_number}`).join("; ");
      const name = e.name || e.username;

      // Key-figure tiles.
      const service = serviceLength(e.join_date, today);
      const stats: ReportProfile["stats"] = [{ label: "Length of service", value: service.value, note: service.note }];
      if (!payHidden) {
        const b = balances[e.user_id];
        stats.push(
          !b || b.allowance === null
            ? { label: `Leave left ${year}`, value: "—", note: "No allowance set", tone: "muted" }
            : {
                label: `Leave left ${year}`,
                value: plural(b.remaining ?? 0, "day"),
                note: `of ${b.allowance} · ${b.used} taken · ${b.pending} pending`,
                tone: (b.remaining ?? 0) <= 0 ? "warn" : "ok",
              }
        );
        const tally = tallyAttendance({
          userId: e.user_id,
          joinDate: e.join_date,
          from: monthStart,
          to: today,
          today,
          records: monthRecords,
          leaves: monthLeaves,
          isWorkingDay,
        });
        stats.push({
          label: `Attendance ${monthLabel}`,
          value: tally.working === 0 ? "—" : `${tally.present} / ${tally.working} days`,
          note: tally.working === 0 ? "No working days counted yet" : `${tally.onLeave} on leave · ${tally.absent} absent`,
          tone: tally.absent === 0 ? "ok" : "warn",
        });
      } else {
        stats.push({
          label: "Documents on file",
          value: String(docs.length),
          note: docs.length ? "current versions" : "none uploaded",
          tone: "muted",
        });
      }
      const next = expiries(e)[0];
      const nextTag = next ? expiryTag(next.date, today) : undefined;
      stats.push(
        next && nextTag
          ? { label: "Next to expire", value: next.label, note: `${formatDateOnly(next.date)} · ${nextTag.text}`, tone: nextTag.tone }
          : { label: "Next to expire", value: "—", note: "No expiry dates on file", tone: "muted" }
      );

      const age = ageOn(e.date_of_birth, today);
      const travel = showsTravelDocuments(e);
      const kpiPoints = seesKpis(e.user_id) ? kpis.get(e.user_id) ?? [] : null;
      const rows = changeLog.get(e.user_id) ?? [];
      const history = [careerTimeline(e, rows, names), ...(payHidden ? [] : [salaryTimeline(e, rows)])];
      const profile: ReportProfile = {
        kind: "profile",
        breakBefore: i > 0,
        photo: photos[i],
        initials: initialsOf(name),
        name,
        headline: jobTitle || e.position,
        tags: [e.department, jobTitle && e.position ? e.position : "", e.usual_facility_name ?? ""].filter((x) => !!x),
        meta: [
          { label: "Username", value: `@${e.username}` },
          { label: "Reports to", value: bossName },
          { label: "Joined", value: date(e.join_date) },
          { label: "As of", value: formatDateOnly(today) },
        ],
        stats,
        groups: [
          {
            title: "Employment",
            fields: [
              field("Department", e.department),
              field("Job title", jobTitle),
              field("Position", e.position),
              field("Reports to", bossName),
              field("Join date", date(e.join_date)),
              field("Contract expiry", date(e.contract_expiry), expiryTag(e.contract_expiry, today)),
              field("Usual facility", e.usual_facility_name),
              ...(payHidden
                ? []
                : [
                    field("Salary", e.salary === null ? "" : formatMoney(e.salary, e.salary_currency)),
                    field("Annual leave days", plainNumber(e.annual_leave_days)),
                  ]),
            ],
          },
          {
            title: "Identity documents",
            fields: [
              field("Civil ID", e.civil_id),
              field("Civil ID expiry", date(e.civil_id_expiry), expiryTag(e.civil_id_expiry, today)),
              ...(travel
                ? [
                    field("Passport number", e.passport_number),
                    field("Passport expiry", date(e.passport_expiry), expiryTag(e.passport_expiry, today)),
                    field("Visa expiry", date(e.visa_expiry), expiryTag(e.visa_expiry, today)),
                  ]
                : []),
            ],
          },
          {
            title: "Personal",
            fields: [
              field("Father's name", e.father_name),
              field("Date of birth", date(e.date_of_birth), age === null ? undefined : { text: `Age ${age}`, tone: "muted" }),
              field("Gender", e.gender),
              field("Religion", e.religion),
              field("Country", e.country),
            ],
          },
          {
            title: "Education & experience",
            fields: [
              field("Education level", e.education_level),
              field("Degree field", e.degree_field),
              field("Graduation date", date(e.graduation_date)),
              field("Years of experience", plainNumber(e.years_experience)),
              field("Recommended by", e.recommended_by),
            ],
          },
          {
            title: "Contact",
            fields: [field("Email", user?.email ?? ""), field("Phone", user?.phone ?? "")],
          },
          {
            title: "Emergency contact",
            fields: [field("Name", e.emergency_contact_name), field("Phone", e.emergency_contact_phone)],
          },
        ],
        ...(kpiPoints
          ? {
              kpi: {
                // Empty with no goals: the card's own line says so (0.5.52,
                // it was said twice).
                note: kpiPoints.length ? "Weighted average of each period's scored goals (1–5)" : "",
                points: kpiPoints,
              },
            }
          : {}),
        history,
      };
      const outcomeOf = (id: number): AttachmentOutcome | null => attached?.outcome.get(id) ?? null;

      sections.push(profile, {
        kind: "table",
        title: "Documents on file",
        breakBefore: false,
        columns: [
          // 0.5.54: "By" is a username, which never breaks (lib/pdf/fonts.ts
          // doesn't hyphenate one), so it has room for a long one.
          { key: "type", header: "Document", type: "text", width: 1 },
          { key: "version", header: "Version", type: "integer", width: 0.8 },
          { key: "file", header: "File", type: "text", width: 1.5 },
          { key: "uploaded", header: "Uploaded", type: "date", width: 0.9 },
          { key: "by", header: "By", type: "text", width: 1.4 },
          ...(attached ? [{ key: "in_pdf", header: "In this PDF", type: "text" as const, width: 1.4 }] : []),
        ],
        rows: docs.map((d) => {
          const outcome = outcomeOf(d.id);
          return {
            type: EMPLOYEE_DOCUMENT_TYPE_LABELS[d.doc_type],
            version: d.version_number,
            file: d.file_name,
            // Typed as an ISO string, but a TIMESTAMPTZ arrives as a Date from pg.
            uploaded: toMuscatDateInput(new Date(d.uploaded_at)),
            by: d.uploaded_by_username,
            ...(attached ? { in_pdf: outcome ? ATTACHMENT_OUTCOME_TEXT[outcome] : "" } : {}),
          };
        }),
        emptyText: "No documents uploaded.",
      });

      csvRows.push({
        name,
        username: e.username,
        email: user?.email ?? null,
        phone: user?.phone || null,
        department: e.department || null,
        job_title: jobTitle || null,
        position: e.position || null,
        reports_to: reportsTo || null,
        join_date: e.join_date,
        contract_expiry: e.contract_expiry,
        usual_facility: e.usual_facility_name,
        salary: payHidden ? null : e.salary,
        salary_currency: payHidden || e.salary === null ? null : e.salary_currency,
        annual_leave_days: payHidden ? null : e.annual_leave_days,
        civil_id: e.civil_id || null,
        civil_id_expiry: e.civil_id_expiry,
        passport_number: e.passport_number || null,
        passport_expiry: e.passport_expiry,
        visa_expiry: e.visa_expiry,
        father_name: e.father_name || null,
        date_of_birth: e.date_of_birth,
        gender: e.gender || null,
        religion: e.religion || null,
        country: e.country || null,
        education_level: e.education_level || null,
        degree_field: e.degree_field || null,
        graduation_date: e.graduation_date,
        years_experience: e.years_experience,
        recommended_by: e.recommended_by || null,
        emergency_contact_name: e.emergency_contact_name || null,
        emergency_contact_phone: e.emergency_contact_phone || null,
        documents: docSummary || null,
      });
    });

    const csv: ReportTable = { kind: "table", columns: CSV_COLUMNS, rows: csvRows };
    const single = employeeId ? chosen[0].employee : null;
    const slug = single ? single.username.replace(/[^A-Za-z0-9_-]/g, "-") : part !== null ? `all-part-${part}-of-${parts}` : "all";
    return {
      title: single ? "Employee Profile" : "Employee Profiles",
      subtitle: single
        ? `${employeeOptionLabel(single)} · as of ${formatDateOnly(today)}`
        : `${part !== null ? `Part ${part} of ${parts}: ` : ""}${chosen.length} ${chosen.length === 1 ? "person" : "people"} · as of ${formatDateOnly(today)}`,
      filenameBase: `employee-profile-${slug}-${today}`,
      // Each profile's header card is its title.
      noLetterhead: chosen.length > 0,
      ...(attached?.attachments.length ? { attachments: attached.attachments } : {}),
      summary: [],
      sections: sections.length ? sections : [{ kind: "fields", fields: [{ label: "Employees", value: "Nobody to show." }] }],
      csv,
    };
  },
};
