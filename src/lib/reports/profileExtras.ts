import { query } from "@/lib/db";
import { formatDateOnly, formatMoney } from "@/lib/procurementDisplay";
import { toMuscatDateInput } from "@/lib/time";
import { readStoredFileBytes } from "@/lib/blobRead";
import { EMPLOYEE_DOCUMENT_TYPE_LABELS, type EmployeeDocumentRow } from "@/lib/hrDisplay";
import type { ReportAttachment, ReportTimeline } from "@/lib/reports/types";

// The Employee profile's extra parts (0.5.32, asked for 2026-11-24): the KPI
// chart, the career and salary timelines, and the documents attached after
// the profile. Who sees each is decided by the caller
// (employeeProfileReport.ts); everything here is data shaping, the pure
// parts tested in profileExtras.test.ts.

// ---- KPIs ----

export type KpiPoint = { label: string; score: number | null; goals: number };

// A period's score: the weighted average of its scored goals (1–5). A goal
// with no weight counts as weight 1, as on the KPI page.
export function kpiScore(goals: { score: number | null; weight: number | null }[]): number | null {
  const scored = goals.filter((g) => g.score !== null);
  if (scored.length === 0) return null;
  const weightOf = (w: number | null) => (w === null || !(w > 0) ? 1 : w);
  const total = scored.reduce((s, g) => s + weightOf(g.weight), 0);
  const value = scored.reduce((s, g) => s + (g.score as number) * weightOf(g.weight), 0) / total;
  return Math.round(value * 100) / 100;
}

// The last `limit` KPI periods each person has goals in, oldest first.
export async function loadKpiHistory(userIds: number[], limit = 8): Promise<Map<number, KpiPoint[]>> {
  const out = new Map<number, KpiPoint[]>();
  if (userIds.length === 0) return out;
  const res = await query<{ employee_id: number; period_id: number; name: string; score: string | null; weight: string | null }>(
    `SELECT k.employee_id, p.id AS period_id, p.name, k.score, k.weight
       FROM kpis k JOIN kpi_periods p ON p.id = k.period_id
      WHERE k.employee_id = ANY($1::int[])
      ORDER BY p.start_date, p.id`,
    [userIds]
  );
  const byPerson = new Map<number, Map<number, { name: string; goals: { score: number | null; weight: number | null }[] }>>();
  for (const r of res.rows) {
    const periods = byPerson.get(r.employee_id) ?? new Map();
    const p = periods.get(r.period_id) ?? { name: r.name, goals: [] };
    p.goals.push({ score: r.score === null ? null : Number(r.score), weight: r.weight === null ? null : Number(r.weight) });
    periods.set(r.period_id, p);
    byPerson.set(r.employee_id, periods);
  }
  for (const [id, periods] of byPerson) {
    out.set(
      id,
      [...periods.values()].slice(-limit).map((p) => ({ label: p.name, score: kpiScore(p.goals), goals: p.goals.length }))
    );
  }
  return out;
}

// ---- Career and salary timelines, from the change log ----

// The app's change log (audit_log) has recorded every saved change to an
// employee's record since 13 Oct 2026, with the date it was SAVED (not the
// date it took effect; user's choice 2026-11-24: "change log now, dates
// added later"). Joining values are worked out backwards from today's
// values and the earliest logged change of each field.

export type ChangeRow = {
  field: string;
  old_value: string | null;
  new_value: string | null;
  changed_at: Date;
  // When the change took effect, as HR entered it (0.5.38); null on older rows.
  effective_date?: string | null;
};

const CAREER_FIELDS = ["job_title_id", "position", "department_id"] as const;
const SALARY_FIELDS = ["salary", "salary_currency"] as const;
export const HISTORY_NOTE =
  "Dates are when each change took effect, as HR entered it; older changes show the date they were saved (the change log started 13 Oct 2026).";

export async function loadChangeLog(userIds: number[]): Promise<Map<number, ChangeRow[]>> {
  const out = new Map<number, ChangeRow[]>();
  if (userIds.length === 0) return out;
  const res = await query<ChangeRow & { entity_id: number }>(
    `SELECT entity_id, field, old_value, new_value, changed_at, effective_date::text AS effective_date FROM audit_log
      WHERE entity_type = 'employee_details' AND entity_id = ANY($1::int[])
        AND field = ANY($2::text[])
      ORDER BY changed_at, id`,
    [userIds, [...CAREER_FIELDS, ...SALARY_FIELDS]]
  );
  for (const r of res.rows) out.set(r.entity_id, [...(out.get(r.entity_id) ?? []), r]);
  return out;
}

export type NameLookups = { titles: Map<number, string>; departments: Map<number, string> };

export async function loadNameLookups(): Promise<NameLookups> {
  const [t, d] = await Promise.all([
    query<{ id: number; name: string }>(`SELECT id, name FROM job_titles`),
    query<{ id: number; name: string }>(`SELECT id, name FROM departments`),
  ]);
  return { titles: new Map(t.rows.map((r) => [r.id, r.name])), departments: new Map(d.rows.map((r) => [r.id, r.name])) };
}

type State = Record<string, string | null>;

// Today's values with each field put back to before its first logged
// change: the values the person joined with.
function joiningState(current: State, rows: ChangeRow[], fields: readonly string[]): State {
  const state: State = { ...current };
  for (const f of fields) {
    const first = rows.find((r) => r.field === f);
    if (first) state[f] = first.old_value;
  }
  return state;
}

// Rows saved together (same second) are one change.
function groupBySave(rows: ChangeRow[]): ChangeRow[][] {
  const groups: ChangeRow[][] = [];
  for (const r of rows) {
    const last = groups[groups.length - 1];
    const sameSave = last && Math.abs(new Date(last[0].changed_at).getTime() - new Date(r.changed_at).getTime()) < 1000;
    if (sameSave) last.push(r);
    else groups.push([r]);
  }
  return groups;
}

const savedOn = (d: Date) => formatDateOnly(toMuscatDateInput(new Date(d)));
// A change's date: when it took effect if HR entered one (0.5.38), else when
// it was saved.
const changeDate = (group: ChangeRow[]) => {
  const effective = group.find((r) => r.effective_date)?.effective_date;
  return effective ? formatDateOnly(effective) : savedOn(group[0].changed_at);
};
const isBlank = (v: string | null | undefined) => v === null || v === undefined || v.trim() === "";

export function careerTimeline(
  current: { job_title_id: number | null; position: string; department_id: number | null; join_date: string | null },
  allRows: ChangeRow[],
  names: NameLookups
): ReportTimeline {
  const rows = allRows.filter((r) => (CAREER_FIELDS as readonly string[]).includes(r.field));
  const now: State = {
    job_title_id: current.job_title_id === null ? null : String(current.job_title_id),
    position: current.position || null,
    department_id: current.department_id === null ? null : String(current.department_id),
  };
  const titleOf = (id: string | null) => (isBlank(id) ? "" : names.titles.get(Number(id)) ?? `Title #${id} (since removed)`);
  const deptOf = (id: string | null) => (isBlank(id) ? "" : names.departments.get(Number(id)) ?? `Department #${id} (since removed)`);
  const describe = (s: State) => [titleOf(s.job_title_id), s.position ?? "", deptOf(s.department_id)].filter(Boolean).join(" · ");
  const joined = current.join_date ? formatDateOnly(current.join_date) : "—";

  const entries: ReportTimeline["entries"] = [];
  let state = joiningState(now, rows, CAREER_FIELDS);
  if (describe(state)) entries.push({ date: joined, label: "Joined as", detail: describe(state) });
  for (const group of groupBySave(rows)) {
    const before = state;
    state = { ...state };
    for (const r of group) state[r.field] = r.new_value;
    if (describe(state) === describe(before)) continue;
    // A record's first save: its starting values are the joining ones.
    if (entries.length === 0) {
      entries.push({ date: joined, label: "Joined as", detail: describe(state) });
      continue;
    }
    const changes: string[] = [];
    if (titleOf(before.job_title_id) !== titleOf(state.job_title_id)) changes.push(`Title: ${titleOf(before.job_title_id) || "—"} » ${titleOf(state.job_title_id) || "—"}`);
    if ((before.position ?? "") !== (state.position ?? "")) changes.push(`Position: ${before.position || "—"} » ${state.position || "—"}`);
    if (deptOf(before.department_id) !== deptOf(state.department_id)) changes.push(`Department: ${deptOf(before.department_id) || "—"} » ${deptOf(state.department_id) || "—"}`);
    entries.push({ date: changeDate(group), label: describe(state), detail: changes.join(" · ") });
  }
  if (entries.length === 0) entries.push({ date: joined, label: "Joined as", detail: describe(now) || "No job on file" });
  return { title: "Career history", note: HISTORY_NOTE, entries };
}

export function salaryTimeline(
  current: { salary: string | null; salary_currency: string; join_date: string | null },
  allRows: ChangeRow[]
): ReportTimeline {
  const rows = allRows.filter((r) => (SALARY_FIELDS as readonly string[]).includes(r.field));
  const now: State = { salary: current.salary, salary_currency: current.salary_currency || null };
  const joined = current.join_date ? formatDateOnly(current.join_date) : "—";
  const money = (s: State) => (isBlank(s.salary) ? "" : formatMoney(Number(s.salary), s.salary_currency ?? ""));

  const entries: ReportTimeline["entries"] = [];
  let state = joiningState(now, rows, SALARY_FIELDS);
  if (money(state)) entries.push({ date: joined, label: "Starting salary", detail: money(state) });
  for (const group of groupBySave(rows)) {
    const before = state;
    state = { ...state };
    for (const r of group) state[r.field] = r.new_value;
    if (money(state) === money(before)) continue;
    if (entries.length === 0) {
      entries.push({ date: joined, label: "Starting salary", detail: money(state) });
      continue;
    }
    const was = Number(before.salary);
    const is = Number(state.salary);
    const sameCurrency = (before.salary_currency ?? "") === (state.salary_currency ?? "");
    if (!isBlank(before.salary) && !isBlank(state.salary) && sameCurrency && Number.isFinite(was) && Number.isFinite(is) && was > 0) {
      const diff = is - was;
      const pct = Math.round((diff / was) * 1000) / 10;
      entries.push({
        date: changeDate(group),
        label: diff > 0 ? "Increment" : diff < 0 ? "Decrease" : "Salary changed",
        detail: `${money(before)} » ${money(state)}`,
        tag: {
          text: `${diff > 0 ? "+" : ""}${formatMoney(diff, state.salary_currency ?? "")} (${diff > 0 ? "+" : ""}${pct}%)`,
          tone: diff >= 0 ? "ok" : "bad",
        },
      });
    } else {
      entries.push({ date: changeDate(group), label: "Salary changed", detail: `${money(before) || "—"} » ${money(state) || "—"}` });
    }
  }
  if (entries.length === 0) entries.push({ date: joined, label: "Salary", detail: money(now) || "No salary on file" });
  return { title: "Salary history", note: HISTORY_NOTE, entries };
}

// ---- Documents attached after the profile ----

// Each file at most 2.5 MB, all together at most 3 MB, so the whole PDF
// stays under the 4.5 MB a download can be on the live site.
export const MAX_ATTACHMENT_BYTES = 2_500_000;
export const ATTACHMENT_BUDGET_BYTES = 3_000_000;

export type AttachmentOutcome = "attached" | "not-a-pdf-or-picture" | "too-large" | "unavailable";

export function attachmentKind(bytes: Uint8Array): ReportAttachment["kind"] | null {
  if (bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46) return "pdf";
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "jpeg";
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return "png";
  return null;
}

const ATTACHABLE_TYPES = ["application/pdf", "image/jpeg", "image/png"];

// One person's current documents, read one at a time inside the budget.
// Returns what to attach and, per document id, what happened.
export async function loadAttachments(
  docs: EmployeeDocumentRow[],
  fetchImpl: typeof fetch = fetch
): Promise<{ attachments: ReportAttachment[]; outcome: Map<number, AttachmentOutcome> }> {
  const attachments: ReportAttachment[] = [];
  const outcome = new Map<number, AttachmentOutcome>();
  let left = ATTACHMENT_BUDGET_BYTES;
  for (const d of docs) {
    if (!ATTACHABLE_TYPES.includes(d.mime_type.toLowerCase())) {
      outcome.set(d.id, "not-a-pdf-or-picture");
      continue;
    }
    if (d.size_bytes > Math.min(MAX_ATTACHMENT_BYTES, left)) {
      outcome.set(d.id, "too-large");
      continue;
    }
    const file = await readStoredFileBytes(d.blob_url, Math.min(MAX_ATTACHMENT_BYTES, left), fetchImpl);
    const kind = file ? attachmentKind(file.bytes) : null;
    if (!file || !kind) {
      outcome.set(d.id, "unavailable");
      continue;
    }
    left -= file.bytes.length;
    attachments.push({ title: `${EMPLOYEE_DOCUMENT_TYPE_LABELS[d.doc_type]} (v${d.version_number}) · ${d.file_name}`, kind, bytes: file.bytes });
    outcome.set(d.id, "attached");
  }
  return { attachments, outcome };
}

export const ATTACHMENT_OUTCOME_TEXT: Record<AttachmentOutcome, string> = {
  attached: "Attached after the profile",
  "not-a-pdf-or-picture": "Open in the app",
  "too-large": "Too large to attach; open in the app",
  unavailable: "Couldn't be read; open in the app",
};
