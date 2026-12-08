import { describe, expect, it, vi } from "vitest";

// Reports → Employee profile (0.5.30): the profile page's figures, and who
// sees what. Made-up data, no database, no download.

const base = {
  department_id: 4,
  department: "Marine Operations",
  job_title: "Operations Engineer",
  job_title_qualified: false,
  position: "Senior",
  join_date: "2021-03-14",
  contract_expiry: "2028-03-13",
  usual_facility_name: "Harbour Yard",
  salary: "1450.000",
  salary_currency: "OMR",
  annual_leave_days: 30,
  civil_id: "1234",
  civil_id_expiry: "2027-06-30",
  passport_number: "P1",
  passport_expiry: "2026-12-20",
  visa_expiry: "2026-11-10",
  father_name: "",
  date_of_birth: "1990-07-02",
  gender: "",
  religion: "",
  country: "",
  education_level: "",
  degree_field: "",
  graduation_date: null,
  years_experience: null,
  recommended_by: "",
  emergency_contact_name: "",
  emergency_contact_phone: "",
};
const zzA = { ...base, user_id: 901, username: "zz_a", name: "ZZ Alpha Person" };
const zzB = { ...base, user_id: 903, username: "zz_b", name: "ZZ Beta" };

vi.mock("@/lib/hr", async (importActual) => ({
  ...(await importActual<typeof import("@/lib/hr")>()),
  listEmployeesWithDetails: async () => [zzA, zzB],
  getEmployeeDetails: async () => zzB,
  listSubordinatesWithDetails: async () => [zzA],
  listEmployeeDocuments: async () => [],
  getLeaveBalancesForAll: async () => ({ 901: { year: 2026, allowance: 30, used: 9, pending: 2, remaining: 21 } }),
  getLeaveBalance: async () => ({ year: 2026, allowance: 30, used: 4, pending: 0, remaining: 26 }),
  // Nov 2026 to the 24th: present on 2, 3 and 4 only (Sun–Tue), nothing else.
  listAttendanceForReport: async () =>
    ["2026-11-02", "2026-11-03", "2026-11-04"].map((d) => ({ user_id: 901, work_date: d, check_in_at: new Date(`${d}T04:00:00Z`), check_out_at: null })),
  listLeaveRequestsOverlapping: async () => [{ user_id: 901, status: "approved", start_date: "2026-11-05", end_date: "2026-11-05" }],
  listPublicHolidays: async () => [],
}));
vi.mock("@/lib/users", async (importActual) => ({
  ...(await importActual<typeof import("@/lib/users")>()),
  listUsers: async () => [
    { id: 901, username: "zz_a", name: "ZZ Alpha Person", email: "a@example.test", phone: "", picture_url: "https://x.public.blob.vercel-storage.com/a.jpg" },
    { id: 902, username: "zz_boss", name: "ZZ Boss", email: "", phone: "", picture_url: null },
    { id: 903, username: "zz_b", name: "ZZ Beta", email: "", phone: "", picture_url: null },
  ],
}));
vi.mock("@/lib/reports/profilePhoto", async (importActual) => ({
  ...(await importActual<typeof import("@/lib/reports/profilePhoto")>()),
  fetchProfilePhoto: vi.fn(async (url: string | null) => (url ? "data:image/jpeg;base64,AAAA" : null)),
}));
const kpiLoads: number[][] = [];
vi.mock("@/lib/reports/profileExtras", async (importActual) => ({
  ...(await importActual<typeof import("@/lib/reports/profileExtras")>()),
  loadKpiHistory: vi.fn(async (ids: number[]) => {
    kpiLoads.push(ids);
    return new Map(ids.map((id) => [id, [{ label: "H1 2026", score: 4.2, goals: 3 }]]));
  }),
  loadChangeLog: async () => new Map(),
  loadNameLookups: async () => ({ titles: new Map(), departments: new Map() }),
  loadAttachments: vi.fn(async (docs: { id: number }[]) => ({
    attachments: [{ title: "ZZ doc", kind: "png", bytes: new Uint8Array([1]) }],
    outcome: new Map(docs.map((d) => [d.id, "attached"])),
  })),
}));
vi.mock("@/lib/planTiming", async (importActual) => ({
  ...(await importActual<typeof import("@/lib/planTiming")>()),
  todayMuscat: () => "2026-11-24",
}));

import { ageOn, employeeProfileReport, expiryTag, initialsOf, serviceLength } from "@/lib/reports/employeeProfileReport";
import type { ReportProfile } from "@/lib/reports/types";

const snapshot = { boss: new Map([[901, 902], [903, 902]]), people: new Map([[902, { username: "zz_boss" }]]) };
const admin = { isAdmin: true, session: { uid: 1, username: "zz_admin", role: "admin" }, snapshot: async () => snapshot } as never;
// zz_b exporting zz_a, the person below them.
const manager = { isAdmin: false, session: { uid: 903, username: "zz_b", role: "user" }, snapshot: async () => snapshot } as never;
const profileOf = async (ctx: never) => (await employeeProfileReport.build({ employeeId: "901" }, ctx)).sections[0] as ReportProfile;
const labels = (p: ReportProfile) => p.groups.flatMap((g) => g.fields.map((f) => f.label));

describe("the profile's figures", () => {
  it("marks expiry dates: expired, within 60 days, valid", () => {
    expect(expiryTag("2026-11-10", "2026-11-24")).toEqual({ text: "Expired 14 days ago", tone: "bad" });
    expect(expiryTag("2026-11-24", "2026-11-24")).toEqual({ text: "Expires today", tone: "bad" });
    expect(expiryTag("2026-11-25", "2026-11-24")).toEqual({ text: "1 day left", tone: "warn" });
    expect(expiryTag("2027-01-23", "2026-11-24")).toEqual({ text: "60 days left", tone: "warn" });
    expect(expiryTag("2027-01-24", "2026-11-24")).toEqual({ text: "Valid", tone: "ok" });
    expect(expiryTag(null, "2026-11-24")).toBeUndefined();
  });

  it("works out length of service, age and initials", () => {
    expect(serviceLength("2021-03-14", "2026-11-24").value).toBe("5 yrs 8 mo");
    expect(serviceLength("2025-11-24", "2026-11-24").value).toBe("1 yr");
    expect(serviceLength("2026-11-25", "2026-11-24").value).toBe("Not yet");
    expect(serviceLength(null, "2026-11-24").value).toBe("—");
    expect(ageOn("1990-11-25", "2026-11-24")).toBe(35);
    expect(ageOn("1990-11-24", "2026-11-24")).toBe(36);
    expect(initialsOf("Fatma Al Harthy")).toBe("FH");
    expect(initialsOf("zz_tester")).toBe("ZZ");
    expect(initialsOf("أحمد البلوشي")).toBe("أا");
  });
});

describe("the Employee profile PDF", () => {
  it("is one profile page per person, its header card being the title", async () => {
    const r = await employeeProfileReport.build({}, admin);
    expect(r.noLetterhead).toBe(true);
    expect(r.sections.map((s) => s.kind)).toEqual(["profile", "table", "profile", "table"]);
    expect(r.sections[2]).toMatchObject({ kind: "profile", breakBefore: true, photo: null, initials: "ZB" });
  });

  it("shows an Admin the photo, leave, attendance and pay", async () => {
    const p = await profileOf(admin);
    expect(p).toMatchObject({ name: "ZZ Alpha Person", photo: "data:image/jpeg;base64,AAAA", headline: "Operations Engineer" });
    expect(p.meta).toContainEqual({ label: "Reports to", value: "ZZ Boss" });
    expect(p.stats.map((s) => [s.label, s.value])).toEqual([
      ["Length of service", "5 yrs 8 mo"],
      ["Leave left 2026", "21 days"],
      // Working days Nov 1–23 (Fri/Sat off): 17; present 3, on leave 1, absent 13.
      ["Attendance Nov 2026", "3 / 17 days"],
      ["Next to expire", "Visa"],
    ]);
    expect(p.stats[2].note).toBe("1 on leave · 13 absent");
    expect(labels(p)).toContain("Salary");
  });

  it("never shows someone's pay, leave or attendance to the person above them", async () => {
    const p = await profileOf(manager);
    expect(p.stats.map((s) => s.label)).toEqual(["Length of service", "Documents on file", "Next to expire"]);
    expect(labels(p)).not.toContain("Salary");
    expect(labels(p)).not.toContain("Annual leave days");
  });

  it("shows passport and visa only for someone not from Oman (0.5.32)", async () => {
    const { showsTravelDocuments } = await import("@/lib/reports/employeeProfileReport");
    const p = { passport_number: "P1", passport_expiry: "2027-01-01", visa_expiry: null };
    expect(showsTravelDocuments({ ...p, country: "Oman" })).toBe(false);
    expect(showsTravelDocuments({ ...p, country: " oman " })).toBe(false);
    expect(showsTravelDocuments({ ...p, country: "Jordan" })).toBe(true);
    // No country on file: shown if there are passport details, so nothing is hidden by a gap.
    expect(showsTravelDocuments({ ...p, country: "" })).toBe(true);
    expect(showsTravelDocuments({ passport_number: "", passport_expiry: null, visa_expiry: null, country: "" })).toBe(false);
  });

  it("shows the KPI chart to Admin-level, the person, or their direct manager only (0.5.32)", async () => {
    expect((await profileOf(admin)).kpi?.points).toEqual([{ label: "H1 2026", score: 4.2, goals: 3 }]);
    // zz_b (903) is above zz_a in the export rule but not their direct manager (zz_boss, 902, is).
    expect((await profileOf(manager)).kpi).toBeUndefined();
    const boss = { isAdmin: false, session: { uid: 902, username: "zz_boss", role: "user" }, snapshot: async () => snapshot } as never;
    kpiLoads.length = 0;
    expect((await profileOf(boss)).kpi?.points).toHaveLength(1);
    // Only the people this viewer may see KPIs for are even read.
    expect(kpiLoads.at(-1)).toEqual([901]);
  });

  it("shows career history to anyone who can see the profile, salary history only under the pay rule (0.5.32)", async () => {
    expect((await profileOf(admin)).history?.map((h) => h.title)).toEqual(["Career history", "Salary history"]);
    expect((await profileOf(manager)).history?.map((h) => h.title)).toEqual(["Career history"]);
  });

  it("attaches documents to a one-person export only (0.5.32)", async () => {
    expect((await employeeProfileReport.build({ employeeId: "901" }, admin)).attachments).toHaveLength(1);
    expect((await employeeProfileReport.build({}, admin)).attachments).toBeUndefined();
  });

  it("keeps the CSV as it was: one row per person, same columns", async () => {
    const r = await employeeProfileReport.build({}, admin);
    expect(r.csv.rows).toHaveLength(2);
    expect(r.csv.columns).toHaveLength(32);
  });
});

// 0.5.55: everyone's PDF in parts of PROFILE_PART_SIZE, one at a time.
describe("everyone, in parts", () => {
  it("offers parts of 15 on the Reports page", () => {
    expect(employeeProfileReport.catalog.pdfParts).toEqual({ field: "employeeId", size: 15 });
  });

  it("builds one part, named for it, and refuses a part past the last", async () => {
    const r = await employeeProfileReport.build({ part: "1" }, admin);
    expect(r.filenameBase).toMatch(/^employee-profile-all-part-1-of-1-/);
    expect(r.subtitle).toMatch(/^Part 1 of 1: 2 people/);
    await expect(employeeProfileReport.build({ part: "2" }, admin)).rejects.toThrow("There are only 1 part");
    await expect(employeeProfileReport.build({ part: "x" }, admin)).rejects.toThrow("Part is not valid");
  });

  it("ignores the part for one person", async () => {
    const r = await employeeProfileReport.build({ employeeId: "901", part: "3" }, admin);
    expect(r.filenameBase).toMatch(/^employee-profile-zz_a-/);
  });
});
