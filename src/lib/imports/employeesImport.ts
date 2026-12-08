import { query } from "@/lib/db";
import { generateTempPassword, hashPassword } from "@/lib/auth";
import {
  ROLE_LABELS,
  canAssignRole,
  canEditUserDetails,
  createUser,
  isAdminLevel,
  updateProfile,
  updateUserRole,
  type UserRole,
} from "@/lib/users";
import { getEmployeeDetails, listEmployeesWithDetails, upsertEmployeeDetails, type EmployeeDetails } from "@/lib/hr";
import { listDepartments, listJobTitles } from "@/lib/org";
import { listFacilities } from "@/lib/facilities";
import { listCurrencies } from "@/lib/currencies";
import { ImportRowError, numberOf, textOf, type ImportDefinition, type ImportRow, type ImportRunContext } from "@/lib/imports/context";
import type { ImportColumn } from "@/lib/imports/types";
import type { ReportRow } from "@/lib/reports/types";
import { moneyDecimalsError } from "@/lib/moneyPrecision";

// Employees import (0.5.14): a user account plus its HR record per row.
// The same rules as the two forms it replaces, Manage Users' "Add user"
// (POST /api/users) and the HR record (PUT /api/hr/employees/[userId]):
// Admin-level only, an Admin adds only User accounts, and department /
// job title / position go through the structure rules (lib/org.ts).
// A new person gets a random temporary password, handed to the admin once in
// a result file, and must change it at first login (scoped 2026-11-22).
// With "Update existing records" on, a row whose username exists updates
// that person: filled-in cells replace the current value, blank cells leave
// it alone, and the password is never touched.

const ROLE_CHOICES = [ROLE_LABELS.user, ROLE_LABELS.admin, ROLE_LABELS.super_admin] as const;

const COLUMNS: ImportColumn[] = [
  { key: "username", header: "Username", type: "text", required: "always", note: "Their login name. On update, finds the existing person." },
  { key: "email", header: "Email", type: "text", required: "new" },
  { key: "name", header: "Name", type: "text", note: "Full name as shown in the app." },
  { key: "phone", header: "Phone", type: "text" },
  { key: "role", header: "Role", type: "choice", choices: ROLE_CHOICES, note: "Default User. Only a Super Admin can add an Admin." },
  { key: "department", header: "Department", type: "text", note: "The department's name exactly as in the app." },
  {
    key: "job_title",
    header: "Job title",
    type: "text",
    note: "A job title's name as in the app. Manager, Director, Project Head and Team Lead come from the structure and can't be set here.",
  },
  { key: "position", header: "Position", type: "text" },
  { key: "join_date", header: "Join date", type: "date" },
  { key: "salary", header: "Salary", type: "number", note: "Up to the currency's decimals: 3 for OMR (e.g. 850.500), 2 for USD." },
  { key: "salary_currency", header: "Salary currency", type: "text", note: "A currency code the app knows, e.g. OMR. Default OMR." },
  { key: "annual_leave_days", header: "Annual leave days", type: "number", note: "0 to 366; half days allowed." },
  { key: "emergency_contact_name", header: "Emergency contact name", type: "text" },
  { key: "emergency_contact_phone", header: "Emergency contact phone", type: "text" },
  { key: "civil_id", header: "Civil ID", type: "text" },
  { key: "civil_id_expiry", header: "Civil ID expiry", type: "date" },
  { key: "passport_number", header: "Passport number", type: "text" },
  { key: "passport_expiry", header: "Passport expiry", type: "date" },
  { key: "visa_expiry", header: "Visa expiry", type: "date" },
  { key: "contract_expiry", header: "Contract expiry", type: "date" },
  { key: "father_name", header: "Father's name", type: "text" },
  { key: "religion", header: "Religion", type: "text" },
  { key: "country", header: "Country", type: "text" },
  { key: "date_of_birth", header: "Date of birth", type: "date" },
  { key: "gender", header: "Gender", type: "text" },
  { key: "education_level", header: "Education level", type: "text" },
  { key: "degree_field", header: "Degree / field of study", type: "text" },
  { key: "graduation_date", header: "Graduation date", type: "date" },
  { key: "years_experience", header: "Years of experience", type: "number", note: "0 to 80." },
  { key: "recommended_by", header: "Recommended by", type: "text" },
  { key: "usual_facility", header: "Usual facility", type: "text", note: "A facility's name as in the app; where check-in defaults to." },
];

const HEADER: Record<string, string> = Object.fromEntries(COLUMNS.map((c) => [c.key, c.header]));

// The HR record's fields, as the HR form sends them to upsertEmployeeDetails.
type HrInput = Parameters<typeof upsertEmployeeDetails>[1];

// Row column → HR field. Department, job title and facility are names in
// the file and ids in the record.
const HR_TEXT: [string, keyof HrInput][] = [
  ["position", "position"],
  ["salary_currency", "salaryCurrency"],
  ["emergency_contact_name", "emergencyContactName"],
  ["emergency_contact_phone", "emergencyContactPhone"],
  ["civil_id", "civilId"],
  ["passport_number", "passportNumber"],
  ["father_name", "fatherName"],
  ["religion", "religion"],
  ["country", "country"],
  ["gender", "gender"],
  ["education_level", "educationLevel"],
  ["degree_field", "degreeField"],
  ["recommended_by", "recommendedBy"],
];
const HR_DATE: [string, keyof HrInput][] = [
  ["join_date", "joinDate"],
  ["civil_id_expiry", "civilIdExpiry"],
  ["passport_expiry", "passportExpiry"],
  ["visa_expiry", "visaExpiry"],
  ["contract_expiry", "contractExpiry"],
  ["date_of_birth", "dateOfBirth"],
  ["graduation_date", "graduationDate"],
];
const HR_NUMBER: [string, keyof HrInput][] = [
  ["salary", "salary"],
  ["annual_leave_days", "annualLeaveDays"],
  ["years_experience", "yearsExperience"],
];
const HR_COLUMNS = [
  ...HR_TEXT.map(([k]) => k),
  ...HR_DATE.map(([k]) => k),
  ...HR_NUMBER.map(([k]) => k),
  "department",
  "job_title",
  "usual_facility",
];

function hrFromRecord(e: EmployeeDetails | null): HrInput {
  const num = (v: string | null) => (v === null ? null : Number(v));
  return {
    position: e?.position ?? "",
    departmentId: e?.department_id ?? null,
    jobTitleId: e?.job_title_id ?? null,
    joinDate: e?.join_date ?? null,
    salary: num(e?.salary ?? null),
    salaryCurrency: e?.salary_currency ?? "OMR",
    emergencyContactName: e?.emergency_contact_name ?? "",
    emergencyContactPhone: e?.emergency_contact_phone ?? "",
    annualLeaveDays: num(e?.annual_leave_days ?? null),
    civilId: e?.civil_id ?? "",
    civilIdExpiry: e?.civil_id_expiry ?? null,
    passportNumber: e?.passport_number ?? "",
    passportExpiry: e?.passport_expiry ?? null,
    visaExpiry: e?.visa_expiry ?? null,
    contractExpiry: e?.contract_expiry ?? null,
    fatherName: e?.father_name ?? "",
    religion: e?.religion ?? "",
    country: e?.country ?? "",
    dateOfBirth: e?.date_of_birth ?? null,
    gender: e?.gender ?? "",
    educationLevel: e?.education_level ?? "",
    degreeField: e?.degree_field ?? "",
    graduationDate: e?.graduation_date ?? null,
    yearsExperience: num(e?.years_experience ?? null),
    recommendedBy: e?.recommended_by ?? "",
    usualFacilityId: e?.usual_facility_id ?? null,
  };
}

// A name in the file → that record's id. Names aren't unique in the
// database, so two records with the same name is a problem, not a guess.
async function idByName(
  ctx: ImportRunContext,
  kind: "department" | "job_title" | "usual_facility",
  name: string
): Promise<number> {
  const table = await ctx.memo(`employees:${kind}`, async () => {
    const list =
      kind === "department"
        ? await listDepartments()
        : kind === "job_title"
          ? await listJobTitles()
          : await listFacilities();
    const byName = new Map<string, number[]>();
    for (const item of list) {
      const key = item.name.trim().toLowerCase();
      byName.set(key, [...(byName.get(key) ?? []), item.id]);
    }
    return byName;
  });
  const ids = table.get(name.trim().toLowerCase()) ?? [];
  const what = kind === "department" ? "department" : kind === "job_title" ? "job title" : "facility";
  if (ids.length === 0) throw new ImportRowError(`There's no ${what} called "${name}"`, HEADER[kind]);
  if (ids.length > 1) throw new ImportRowError(`More than one ${what} is called "${name}"; rename one in the app first`, HEADER[kind]);
  return ids[0];
}

// The row's values laid over `base`: a filled-in cell replaces the value, a
// blank one keeps it.
async function hrFromRow(row: ImportRow, base: HrInput, ctx: ImportRunContext): Promise<HrInput> {
  const hr: HrInput = { ...base };
  const set = <K extends keyof HrInput>(key: K, value: HrInput[K]) => {
    hr[key] = value;
  };
  for (const [col, field] of [...HR_TEXT, ...HR_DATE]) {
    const v = textOf(row, col);
    if (v !== null) set(field, v as never);
  }
  for (const [col, field] of HR_NUMBER) {
    const v = numberOf(row, col);
    if (v !== null) set(field, v as never);
  }
  const department = textOf(row, "department");
  if (department !== null) hr.departmentId = await idByName(ctx, "department", department);
  const jobTitle = textOf(row, "job_title");
  if (jobTitle !== null) hr.jobTitleId = await idByName(ctx, "job_title", jobTitle);
  const facility = textOf(row, "usual_facility");
  if (facility !== null) hr.usualFacilityId = await idByName(ctx, "usual_facility", facility);

  // The same checks as the HR form's route.
  if (hr.salary !== null && hr.salary < 0) throw new ImportRowError("Salary can't be negative", HEADER.salary);
  if (hr.annualLeaveDays !== null && !(hr.annualLeaveDays >= 0 && hr.annualLeaveDays <= 366)) {
    throw new ImportRowError("Annual leave allowance must be between 0 and 366 days", HEADER.annual_leave_days);
  }
  if (hr.yearsExperience !== null && !(hr.yearsExperience >= 0 && hr.yearsExperience <= 80)) {
    throw new ImportRowError("Years of experience must be between 0 and 80", HEADER.years_experience);
  }
  hr.salaryCurrency = hr.salaryCurrency.trim().toUpperCase() || "OMR";
  const currencies = await ctx.memo("employees:currencies", listCurrencies);
  if (!currencies.includes(hr.salaryCurrency)) {
    throw new ImportRowError(`"${hr.salaryCurrency}" isn't a currency the app knows; add it in the app first`, HEADER.salary_currency);
  }
  // 0.5.61: no more decimals than the salary's currency has, as on the form.
  const decimalsError = moneyDecimalsError(hr.salaryCurrency, { [HEADER.salary]: hr.salary });
  if (decimalsError) throw new ImportRowError(decimalsError, HEADER.salary);
  return hr;
}

// The HR columns whose value differs (header names, for the preview).
function hrChanges(before: HrInput, after: HrInput): string[] {
  const changed: string[] = [];
  const differs = (a: unknown, b: unknown) => (a ?? null) !== (b ?? null);
  for (const [col, field] of [...HR_TEXT, ...HR_DATE, ...HR_NUMBER]) {
    if (differs(before[field], after[field])) changed.push(HEADER[col]);
  }
  if (differs(before.departmentId, after.departmentId)) changed.push(HEADER.department);
  if (differs(before.jobTitleId, after.jobTitleId)) changed.push(HEADER.job_title);
  if (differs(before.usualFacilityId, after.usualFacilityId)) changed.push(HEADER.usual_facility);
  return changed;
}

function roleFromLabel(label: string | null): UserRole | null {
  if (label === null) return null;
  return (Object.keys(ROLE_LABELS) as UserRole[]).find((r) => ROLE_LABELS[r] === label) ?? null;
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function checkEmail(email: string) {
  if (!EMAIL.test(email)) throw new ImportRowError(`"${email}" isn't an email address`, HEADER.email);
}

function labelFor(username: string, name: string | null) {
  return name ? `${username} (${name})` : username;
}

async function saveHr(userId: number, hr: HrInput, ctx: ImportRunContext) {
  const result = await upsertEmployeeDetails(userId, hr, ctx.actor);
  // The structure rules' messages name what's wrong (lib/org.ts).
  if (!result.ok) throw new ImportRowError(result.error);
}

async function addEmployee(row: ImportRow, username: string, ctx: ImportRunContext) {
  const email = textOf(row, "email");
  if (email === null) throw new ImportRowError("Email is required for a new employee", HEADER.email);
  checkEmail(email);
  const role = roleFromLabel(textOf(row, "role")) ?? "user";
  const roleError = await canAssignRole(ctx.session.role, role);
  if (roleError) throw new ImportRowError(roleError, HEADER.role);
  const name = textOf(row, "name") ?? "";
  const phone = textOf(row, "phone") ?? "";

  // Hashing is slow and the preview is rolled back anyway.
  const tempPassword = ctx.commit ? generateTempPassword() : null;
  const passwordHash = tempPassword ? await hashPassword(tempPassword) : "!preview";
  const user = await createUser({ username, passwordHash, email, role }, ctx.actor);
  await query(`UPDATE users SET name = $1, phone = $2, must_change_password = true WHERE id = $3`, [name, phone, user.id]);

  // An HR record only when the row has HR details, like a person added
  // through the form before anyone fills in their HR record.
  if (HR_COLUMNS.some((c) => row.values[c] !== null)) {
    await saveHr(user.id, await hrFromRow(row, hrFromRecord(null), ctx), ctx);
  }
  if (tempPassword) {
    ctx.addResultRow({ username, name, email, temporary_password: tempPassword });
  }
  return { action: "add" as const, label: labelFor(username, name || null), changes: [] };
}

async function updateEmployee(
  row: ImportRow,
  target: { id: number; username: string; email: string; name: string; phone: string; role: UserRole },
  ctx: ImportRunContext
) {
  const isSelf = target.id === ctx.session.uid;
  const changes: string[] = [];

  // Name, email, phone: as Manage Users' edit (PUT /api/users/[id]/profile).
  const profile = {
    name: textOf(row, "name") ?? target.name,
    email: textOf(row, "email") ?? target.email,
    phone: textOf(row, "phone") ?? target.phone,
  };
  const profileChanged = (["name", "email", "phone"] as const).filter((k) => profile[k] !== target[k]);
  if (profileChanged.length > 0) {
    if (isSelf) throw new ImportRowError("Change your own name, email or phone on your Profile page");
    if (!canEditUserDetails(ctx.session.role, target.role)) {
      throw new ImportRowError(`You can't edit a ${ROLE_LABELS[target.role]} account's details`);
    }
    if (profile.email !== target.email) checkEmail(profile.email);
    changes.push(...profileChanged.map((k) => HEADER[k]));
  }

  // Role: as Manage Users' role change (PUT /api/users/[id]).
  const role = roleFromLabel(textOf(row, "role")) ?? target.role;
  if (role !== target.role) {
    if (isSelf) throw new ImportRowError("You can't change your own role", HEADER.role);
    if (target.role === "super_admin") throw new ImportRowError("The Super Admin's role can't be changed here", HEADER.role);
    const roleError = await canAssignRole(ctx.session.role, role);
    if (roleError) throw new ImportRowError(roleError, HEADER.role);
    changes.push(HEADER.role);
  }

  // HR record: as the HR form (PUT /api/hr/employees/[userId]).
  const before = hrFromRecord(await getEmployeeDetails(target.id));
  const after = await hrFromRow(row, before, ctx);
  const hrChanged = hrChanges(before, after);
  changes.push(...hrChanged);

  const label = labelFor(target.username, profile.name || null);
  if (changes.length === 0) return { action: "unchanged" as const, label, changes };

  if (profileChanged.length > 0) {
    await updateProfile(target.id, { name: profile.name, username: target.username, email: profile.email, phone: profile.phone });
  }
  if (role !== target.role) await updateUserRole(target.id, role, ctx.actor);
  if (hrChanged.length > 0) await saveHr(target.id, after, ctx);
  return { action: "update" as const, label, changes };
}

export const employeesImport: ImportDefinition = {
  catalog: {
    key: "employees",
    label: "Employees",
    group: "HR",
    description:
      "Adds people: an account plus their HR record. Each new person gets a temporary password (handed to you once after the import) and must change it at first login.",
    columns: COLUMNS,
    matchColumn: "username",
    updateNote:
      "A row whose username already exists updates that person. Filled-in cells replace the current value; blank cells leave it as it is. Passwords are never changed.",
    canExport: true,
  },

  async canRun(session) {
    return isAdminLevel(session.role);
  },

  async applyRow(row, ctx) {
    const username = textOf(row, "username")!;
    const res = await query<{ id: number; username: string; email: string; name: string; phone: string; role: UserRole }>(
      `SELECT id, username, email, name, phone, role FROM users WHERE username = $1`,
      [username]
    );
    const target = res.rows[0];
    if (!target) return addEmployee(row, username, ctx);
    if (!ctx.update) {
      throw new ImportRowError(
        `Username "${username}" already exists. Turn on "Update existing records" to update this person.`,
        HEADER.username
      );
    }
    return updateEmployee(row, target, ctx);
  },

  resultFile: {
    fileName: "new-employees-temporary-passwords.csv",
    note: "Each new person's temporary password. This is the only time it's shown; they must change it at first login.",
    columns: [
      { key: "username", header: "Username", type: "text" },
      { key: "name", header: "Name", type: "text" },
      { key: "email", header: "Email", type: "text" },
      { key: "temporary_password", header: "Temporary password", type: "text" },
    ],
  },

  // Everyone, in this template's columns: edit and import back with
  // "Update existing records" on.
  async exportRows() {
    const [employees, users] = await Promise.all([
      listEmployeesWithDetails(),
      query<{ id: number; email: string; phone: string; role: UserRole }>(`SELECT id, email, phone, role FROM users`),
    ]);
    const byId = new Map(users.rows.map((u) => [u.id, u]));
    return employees.map((e): ReportRow => {
      const u = byId.get(e.user_id);
      return {
        username: e.username,
        email: u?.email ?? "",
        name: e.name,
        phone: u?.phone ?? "",
        role: u ? ROLE_LABELS[u.role] : "",
        department: e.department,
        job_title: e.job_title,
        position: e.position,
        join_date: e.join_date,
        salary: e.salary,
        salary_currency: e.salary_currency,
        annual_leave_days: e.annual_leave_days,
        emergency_contact_name: e.emergency_contact_name,
        emergency_contact_phone: e.emergency_contact_phone,
        civil_id: e.civil_id,
        civil_id_expiry: e.civil_id_expiry,
        passport_number: e.passport_number,
        passport_expiry: e.passport_expiry,
        visa_expiry: e.visa_expiry,
        contract_expiry: e.contract_expiry,
        father_name: e.father_name,
        religion: e.religion,
        country: e.country,
        date_of_birth: e.date_of_birth,
        gender: e.gender,
        education_level: e.education_level,
        degree_field: e.degree_field,
        graduation_date: e.graduation_date,
        years_experience: e.years_experience,
        recommended_by: e.recommended_by,
        usual_facility: e.usual_facility_name,
      };
    });
  },
};
