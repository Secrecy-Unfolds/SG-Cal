import { afterEach, describe, expect, it, vi } from "vitest";

// lib/loginRateLimit.ts (0.5.37): failed sign-ins are counted in the database
// per address (10) and per account (20) over 15 minutes, shared by every
// server copy, with the old in-memory count as a fallback.

const query = vi.fn();
vi.mock("@/lib/db", () => ({ query: (...a: unknown[]) => query(...a) }));

import { MAX_FAILURES_PER_ACCOUNT, MAX_FAILURES_PER_IP, clearLoginAttempts, isLoginRateLimited, recordFailedLogin } from "@/lib/loginRateLimit";

afterEach(() => vi.clearAllMocks());

describe("isLoginRateLimited", () => {
  it("checks the address and the account in one shared lookup", async () => {
    query.mockResolvedValue({ rows: [] });
    expect(await isLoginRateLimited("10.0.0.1", " ZZ_User ")).toBe(false);
    expect(query.mock.calls[0][1]).toEqual([["ip:10.0.0.1", "user:zz_user"], "15"]);
  });

  it("locks an address at 10 failures and an account at 20", async () => {
    query.mockResolvedValue({ rows: [{ key: "ip:10.0.0.1", failures: MAX_FAILURES_PER_IP }] });
    expect(await isLoginRateLimited("10.0.0.1", "zz_user")).toBe(true);
    query.mockResolvedValue({ rows: [{ key: "user:zz_user", failures: MAX_FAILURES_PER_IP }] });
    expect(await isLoginRateLimited("10.0.0.2", "zz_user")).toBe(false);
    query.mockResolvedValue({ rows: [{ key: "user:zz_user", failures: MAX_FAILURES_PER_ACCOUNT }] });
    expect(await isLoginRateLimited("10.0.0.3", "zz_user")).toBe(true);
  });
});

describe("recordFailedLogin / clearLoginAttempts", () => {
  it("count both keys in the database, and clear both on success", async () => {
    query.mockResolvedValue({ rows: [] });
    await recordFailedLogin("10.0.0.9", "ZZ_Someone");
    expect(query.mock.calls[0][0]).toContain("ON CONFLICT (key) DO UPDATE");
    expect(query.mock.calls[0][1]).toEqual([["ip:10.0.0.9", "user:zz_someone"], "15"]);
    await clearLoginAttempts("10.0.0.9", "ZZ_Someone");
    expect(query.mock.calls[1]).toEqual([expect.stringContaining("DELETE FROM login_attempts"), [["ip:10.0.0.9", "user:zz_someone"]]]);
  });

  it("still limits from memory when the database can't be reached", async () => {
    query.mockRejectedValue(new Error("database down"));
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    for (let i = 0; i < MAX_FAILURES_PER_IP; i++) await recordFailedLogin("10.9.9.9", "zz_x");
    expect(await isLoginRateLimited("10.9.9.9", "zz_x")).toBe(true);
    expect(await isLoginRateLimited("10.9.9.8", "zz_other")).toBe(false);
    await clearLoginAttempts("10.9.9.9", "zz_x");
    expect(await isLoginRateLimited("10.9.9.9", "zz_x")).toBe(false);
    errors.mockRestore();
  });
});
