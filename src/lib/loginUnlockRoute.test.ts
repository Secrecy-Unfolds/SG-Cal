import { describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

// The login route with the account lockout (0.5.39): a locked account says
// so (so the page can offer an unlock code); a valid unlock pass lifts the
// account lock but the password is still checked; an address lock stays.

const lock = { reason: null as "ip" | "account" | null };
vi.mock("@/lib/loginRateLimit", () => ({
  loginLockReason: async () => lock.reason,
  recordFailedLogin: vi.fn(async () => {}),
  clearLoginAttempts: vi.fn(async () => {}),
}));
vi.mock("@vercel/functions", () => ({ ipAddress: () => "10.0.0.1" }));
const passValid = { v: false };
vi.mock("@/lib/loginUnlock", () => ({ isValidUnlockPass: () => passValid.v }));
vi.mock("@/lib/db", () => ({
  query: async () => ({ rows: [{ id: 9, username: "zz_boss", password_hash: "h", role: "super_admin", must_change_password: false, session_version: 0 }] }),
}));
vi.mock("@/lib/auth", () => ({
  verifyPassword: async (p: string) => p === "right",
  signSession: async () => "token",
  SESSION_COOKIE: "session",
  secondsUntilNextMuscatMidnight: () => 3600,
}));

import { POST } from "@/app/api/auth/login/route";

const login = (password: string, extra: Record<string, unknown> = {}) =>
  POST(new NextRequest("http://localhost/api/auth/login", { method: "POST", body: JSON.stringify({ username: "zz_boss", password, ...extra }) }));

describe("login with the account lockout", () => {
  it("says a locked account is locked, so the page can offer an unlock code", async () => {
    lock.reason = "account";
    passValid.v = false;
    const res = await login("right");
    expect(res.status).toBe(429);
    expect((await res.json()).code).toBe("ACCOUNT_LOCKED");
  });

  it("lets a valid unlock pass through the account lock, but still checks the password", async () => {
    lock.reason = "account";
    passValid.v = true;
    expect((await login("right", { unlockPass: "p" })).status).toBe(200);
    expect((await login("wrong", { unlockPass: "p" })).status).toBe(401);
  });

  it("never lifts an address lock, pass or not", async () => {
    lock.reason = "ip";
    passValid.v = true;
    const res = await login("right", { unlockPass: "p" });
    expect(res.status).toBe(429);
    expect((await res.json()).code).toBeUndefined();
  });
});
