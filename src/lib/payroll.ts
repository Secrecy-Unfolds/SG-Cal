import { query, withTransaction } from "@/lib/db";
import { insertAuditLog } from "@/lib/auditLog";
import { canModule, moduleLevel } from "@/lib/orgModules";
import { approverIdentity } from "@/lib/approvals";
import type { UserRole } from "@/lib/users";
import { DEFAULT_PAY_RATES, normalizeIban, type PayRates } from "@/lib/payrollDisplay";

// Payroll (0.5.92+, phase e; docs/erp-v6-roadmap.md "Phase (e): the payroll
// flow"; the user's answers 2026-12-06 "1 1 1 1 1"). Part 1: who does what,
// the Social Protection Fund rates, and each person's pay details (bank
// account, fixed monthly allowances), kept apart from the HR record so they
// reach only HR, the accountant and the releaser.

type Session = { uid: number; role: UserRole; username: string };

// HR prepares (Admin-level, or Edit on HR), the accountant verifies (Approve
// on Accounting), the CEO or the Super Admin releases.
export async function payrollRoles(session: Session): Promise<{ isHr: boolean; isAccountant: boolean; isReleaser: boolean }> {
  const [hr, accounting, who] = await Promise.all([canModule(session, "hr", "edit"), moduleLevel(session, "accounting"), approverIdentity(session)]);
  return { isHr: hr, isAccountant: accounting === "approve", isReleaser: who.isSuperAdmin || who.isCeo };
}

const RATE_KEYS = {
  omaniEmployee: "payroll_spf_omani_employee",
  omaniEmployer: "payroll_spf_omani_employer",
  expatEmployer: "payroll_spf_expat_employer",
  wageCap: "payroll_spf_wage_cap",
} as const;
const CONFIRMED_KEY = "payroll_spf_confirmed";

// The rates from Settings, else the pre-filled defaults; `confirmed` is
// false until the Super Admin has saved them once.
export async function getPayRates(): Promise<PayRates & { confirmed: boolean }> {
  const res = await query<{ key: string; value: string }>(`SELECT key, value FROM app_settings WHERE key = ANY($1::text[])`, [
    [...Object.values(RATE_KEYS), CONFIRMED_KEY],
  ]);
  const read = (k: keyof typeof RATE_KEYS): number | null => {
    const v = res.rows.find((r) => r.key === RATE_KEYS[k])?.value;
    if (v === undefined) return DEFAULT_PAY_RATES[k];
    if (v === "none") return null;
    const n = Number(v);
    return Number.isFinite(n) && n >= 0 ? n : DEFAULT_PAY_RATES[k];
  };
  return {
    omaniEmployee: read("omaniEmployee") ?? 0,
    omaniEmployer: read("omaniEmployer") ?? 0,
    expatEmployer: read("expatEmployer") ?? 0,
    wageCap: read("wageCap"),
    confirmed: res.rows.some((r) => r.key === CONFIRMED_KEY && r.value === "yes"),
  };
}

export async function setPayRates(rates: PayRates): Promise<void> {
  const set = (key: string, value: string) =>
    query(
      `INSERT INTO app_settings (key, value, updated_at) VALUES ($1, $2, now())
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`,
      [key, value]
    );
  await set(RATE_KEYS.omaniEmployee, String(rates.omaniEmployee));
  await set(RATE_KEYS.omaniEmployer, String(rates.omaniEmployer));
  await set(RATE_KEYS.expatEmployer, String(rates.expatEmployer));
  await set(RATE_KEYS.wageCap, rates.wageCap === null ? "none" : String(rates.wageCap));
  await set(CONFIRMED_KEY, "yes");
}

export type PayDetails = { bank_name: string; iban: string; allowances: { id: number; label: string; amount: string }[] };

export async function getPayDetails(userId: number): Promise<PayDetails> {
  const [d, a] = await Promise.all([
    query<{ bank_name: string; iban: string }>(`SELECT bank_name, iban FROM employee_pay_details WHERE user_id = $1`, [userId]),
    query<{ id: number; label: string; amount: string }>(`SELECT id, label, amount::text FROM employee_allowances WHERE user_id = $1 ORDER BY id`, [userId]),
  ]);
  return { bank_name: d.rows[0]?.bank_name ?? "", iban: d.rows[0]?.iban ?? "", allowances: a.rows };
}

// Saves a person's bank account and fixed allowances (replacing the list).
// One audit row on the person, the IBAN shown by its last 4 only.
export async function setPayDetails(
  userId: number,
  input: { bankName: string; iban: string; allowances: { label: string; amount: number }[] },
  actor: { id: number; username: string }
): Promise<{ ok: true } | { ok: false; error: string }> {
  const iban = normalizeIban(input.iban);
  if (iban === null) return { ok: false, error: "That IBAN doesn't look right (2 letters, 2 digits, then 11–30 letters or digits)." };
  for (const a of input.allowances) {
    if (!a.label.trim()) return { ok: false, error: "Name each allowance." };
    if (!Number.isFinite(a.amount) || a.amount <= 0) return { ok: false, error: `Enter a positive amount for ${a.label}.` };
  }
  const before = await getPayDetails(userId);
  await withTransaction(async (client) => {
    await client.query(
      `INSERT INTO employee_pay_details (user_id, bank_name, iban, updated_by, updated_at) VALUES ($1, $2, $3, $4, now())
       ON CONFLICT (user_id) DO UPDATE SET bank_name = EXCLUDED.bank_name, iban = EXCLUDED.iban, updated_by = EXCLUDED.updated_by, updated_at = now()`,
      [userId, input.bankName.trim().slice(0, 120), iban, actor.id]
    );
    await client.query(`DELETE FROM employee_allowances WHERE user_id = $1`, [userId]);
    for (const a of input.allowances) {
      await client.query(`INSERT INTO employee_allowances (user_id, label, amount) VALUES ($1, $2, $3)`, [userId, a.label.trim().slice(0, 80), Math.round(a.amount * 1000) / 1000]);
    }
  });
  const describe = (d: { bank_name: string; iban: string; allowances: { label: string; amount: string | number }[] }) =>
    `bank=${d.bank_name || "—"}; iban=${d.iban ? `…${d.iban.slice(-4)}` : "—"}; allowances=${d.allowances.map((a) => `${a.label} ${a.amount}`).join(", ") || "none"}`;
  await insertAuditLog({
    entityType: "user",
    entityId: userId,
    field: "pay_details",
    oldValue: describe(before),
    newValue: describe({ bank_name: input.bankName.trim(), iban, allowances: input.allowances }),
    actorId: actor.id,
    actorUsername: actor.username,
  });
  return { ok: true };
}
