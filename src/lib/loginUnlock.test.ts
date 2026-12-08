import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

// lib/loginUnlock.ts (0.5.39): a locked Super Admin account can be unlocked
// with a one-time code emailed to it. Database, mail and lockout are faked.

const SUPER = { id: 9, username: "zz_boss", email: "zz_boss@example.test", role: "super_admin" };
const state = { user: SUPER as typeof SUPER | null, recentCodes: 0, code: null as null | { id: number; code_hash: string; attempts: number } };
const query = vi.fn(async (sql: string, params: unknown[] = []) => {
  if (sql.includes("FROM users WHERE username")) return { rows: state.user ? [state.user] : [] };
  if (sql.includes("count(*)::int AS n FROM login_unlock_codes")) return { rows: [{ n: state.recentCodes }] };
  if (sql.startsWith("INSERT INTO login_unlock_codes")) {
    state.code = { id: 1, code_hash: params[1] as string, attempts: 0 };
    return { rows: [] };
  }
  if (sql.includes("FROM login_unlock_codes") && sql.includes("ORDER BY")) return { rows: state.code ? [state.code] : [] };
  if (sql.includes("SET attempts = attempts + 1")) {
    if (state.code) state.code.attempts += 1;
    return { rows: [], rowCount: 1 };
  }
  if (sql.includes("SET used_at = now()")) {
    const ok = !!state.code;
    state.code = null;
    return { rows: [], rowCount: ok ? 1 : 0 };
  }
  return { rows: [] };
});
vi.mock("@/lib/db", () => ({ query: (sql: string, params?: unknown[]) => query(sql, params) }));
const sent: { to: string[]; html: string }[] = [];
vi.mock("@/lib/mailer", () => ({ sendMail: async (m: { to: string[]; html: string }) => void sent.push(m) }));
const lock = { reason: "account" as "ip" | "account" | null };
const cleared: string[] = [];
vi.mock("@/lib/loginRateLimit", () => ({
  loginLockReason: async () => lock.reason,
  clearAccountLock: async (u: string) => void cleared.push(u),
}));

import { MAX_CODE_ATTEMPTS, isValidUnlockPass, makeUnlockPass, requestUnlockCode, verifyUnlockCode } from "@/lib/loginUnlock";

beforeAll(() => {
  process.env.SESSION_SECRET = "zz-throwaway-test-secret-0123456789abcdef";
});
afterEach(() => {
  Object.assign(state, { user: SUPER, recentCodes: 0, code: null });
  lock.reason = "account";
  sent.length = 0;
  cleared.length = 0;
  query.mockClear();
});

const codeFromEmail = () => sent[0].html.match(/>(\d{6})</)?.[1] ?? "";

describe("requestUnlockCode", () => {
  it("emails a 6-digit code to a locked Super Admin, stored only as a hash", async () => {
    await requestUnlockCode("zz_boss", "10.0.0.1");
    expect(sent).toHaveLength(1);
    expect(sent[0].to).toEqual([SUPER.email]);
    const code = codeFromEmail();
    expect(code).toMatch(/^\d{6}$/);
    expect(state.code?.code_hash).not.toContain(code);
  });

  it("sends nothing for anyone else, an unlocked account, or past 3 codes in 15 minutes", async () => {
    state.user = { ...SUPER, role: "admin" };
    await requestUnlockCode("zz_boss", "10.0.0.1");
    state.user = SUPER;
    lock.reason = null;
    await requestUnlockCode("zz_boss", "10.0.0.1");
    lock.reason = "account";
    state.recentCodes = 3;
    await requestUnlockCode("zz_boss", "10.0.0.1");
    state.user = null;
    await requestUnlockCode("zz_nobody", "10.0.0.1");
    expect(sent).toHaveLength(0);
  });
});

describe("verifyUnlockCode", () => {
  it("a right code lifts the account lock and gives a pass, once", async () => {
    await requestUnlockCode("zz_boss", "10.0.0.1");
    const pass = await verifyUnlockCode("zz_boss", codeFromEmail());
    expect(pass).not.toBeNull();
    expect(cleared).toEqual(["zz_boss"]);
    expect(isValidUnlockPass(pass, "zz_boss")).toBe(true);
    expect(await verifyUnlockCode("zz_boss", codeFromEmail())).toBeNull();
  });

  it("a wrong code uses up a try, and after 5 even the right code is refused", async () => {
    await requestUnlockCode("zz_boss", "10.0.0.1");
    const right = codeFromEmail();
    const wrong = right === "000000" ? "111111" : "000000";
    for (let i = 0; i < MAX_CODE_ATTEMPTS; i++) expect(await verifyUnlockCode("zz_boss", wrong)).toBeNull();
    expect(await verifyUnlockCode("zz_boss", right)).toBeNull();
    expect(cleared).toEqual([]);
  });

  it("refuses something that isn't 6 digits without looking it up", async () => {
    expect(await verifyUnlockCode("zz_boss", "12ab56")).toBeNull();
    expect(query).not.toHaveBeenCalled();
  });
});

describe("the unlock pass", () => {
  it("is for one username, for 15 minutes, and can't be altered", () => {
    const now = Date.now();
    const pass = makeUnlockPass("ZZ_Boss", now);
    expect(isValidUnlockPass(pass, "zz_boss", now)).toBe(true);
    expect(isValidUnlockPass(pass, "zz_other", now)).toBe(false);
    expect(isValidUnlockPass(pass, "zz_boss", now + 16 * 60_000)).toBe(false);
    const [exp, sig] = pass.split(".");
    expect(isValidUnlockPass(`${Number(exp) + 3600}.${sig}`, "zz_boss", now)).toBe(false);
    expect(isValidUnlockPass(undefined, "zz_boss", now)).toBe(false);
  });
});
