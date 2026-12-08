import { afterEach, describe, expect, it, vi } from "vitest";

// getSession() (lib/auth.ts): the login token is a snapshot, so the
// username, the "must change password" flag and (0.5.35) the role are read
// fresh from the database on every request. A demoted Admin loses Admin
// rights on their next request, not at the next midnight.

vi.mock("next/headers", () => ({ cookies: () => ({ get: () => ({ value: "zz-token" }) }) }));
const token = vi.fn();
vi.mock("@/lib/session", () => ({ SESSION_COOKIE: "session", verifySessionToken: (...a: unknown[]) => token(...a) }));
const query = vi.fn();
vi.mock("@/lib/db", () => ({ query: (...a: unknown[]) => query(...a) }));

import { getSession } from "@/lib/auth";

const adminToken = { uid: 7, username: "zz_old_name", role: "admin" };
const row = (r: Record<string, unknown>) => ({
  rows: [{ username: "zz_old_name", must_change_password: false, role: "admin", session_version: 0, ...r }],
});

afterEach(() => vi.clearAllMocks());

describe("getSession", () => {
  it("takes the role from the database, so a demotion applies on the next request", async () => {
    token.mockResolvedValue(adminToken);
    query.mockResolvedValue(row({ role: "user" }));
    expect(await getSession()).toEqual({ uid: 7, username: "zz_old_name", role: "user" });
    expect(query.mock.calls[0][0]).toContain("role");
  });

  it("applies a promotion straight away too", async () => {
    token.mockResolvedValue({ ...adminToken, role: "user" });
    query.mockResolvedValue(row({ role: "super_admin" }));
    expect((await getSession())?.role).toBe("super_admin");
  });

  it("still refreshes the username and the must-change-password flag", async () => {
    token.mockResolvedValue({ ...adminToken, mcp: true });
    query.mockResolvedValue(row({ username: "zz_new_name", must_change_password: false }));
    expect(await getSession()).toEqual({ uid: 7, username: "zz_new_name", role: "admin" });
    query.mockResolvedValue(row({ must_change_password: true }));
    expect((await getSession())?.mcp).toBe(true);
  });

  it("signs out a session signed before the account's last password change or reset (0.5.37)", async () => {
    // The token was signed at version 2; a password change has moved the account to 3.
    token.mockResolvedValue({ ...adminToken, sv: 2 });
    query.mockResolvedValue(row({ session_version: 3 }));
    expect(await getSession()).toBeNull();
    // The session re-signed by that change carries 3 and stays signed in.
    token.mockResolvedValue({ ...adminToken, sv: 3 });
    expect(await getSession()).toEqual({ ...adminToken, sv: 3 });
  });

  it("keeps a token from before 0.5.37 (no version) working until the account's first change", async () => {
    token.mockResolvedValue(adminToken);
    query.mockResolvedValue(row({ session_version: 0 }));
    expect(await getSession()).toEqual(adminToken);
    query.mockResolvedValue(row({ session_version: 1 }));
    expect(await getSession()).toBeNull();
  });

  it("signs out an account whose record is gone", async () => {
    token.mockResolvedValue(adminToken);
    query.mockResolvedValue({ rows: [] });
    expect(await getSession()).toBeNull();
  });

  it("falls back to the token only if the lookup itself fails", async () => {
    token.mockResolvedValue(adminToken);
    query.mockRejectedValue(new Error("database down"));
    expect(await getSession()).toEqual(adminToken);
  });

  it("has no session without a valid token", async () => {
    token.mockResolvedValue(null);
    expect(await getSession()).toBeNull();
    expect(query).not.toHaveBeenCalled();
  });
});
