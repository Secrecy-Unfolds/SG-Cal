import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import type { SessionPayload } from "@/lib/session";

// GET /api/data-access (the Data access page's list): Super Admin only, and
// each filter reaches listDataAccessPage as given, or is left off when it
// isn't valid (the Audit Log route's rule for an unknown entity type).

const session = vi.hoisted(() => ({ current: null as SessionPayload | null }));
const listDataAccessPage = vi.hoisted(() => vi.fn(async () => ({ rows: [{ id: 1 }], total: 1 })));

vi.mock("@/lib/auth", () => ({ getSession: async () => session.current }));
vi.mock("@/lib/dataAccessLog", () => ({
  listDataAccessPage,
  isDataAccessKind: (v: unknown) => v === "file" || v === "report",
}));

import { GET } from "@/app/api/data-access/route";

const as = (role: SessionPayload["role"]) => ({ uid: 1, username: "zz_test", role }) as SessionPayload;
const get = (query = "") => GET(new NextRequest(`http://localhost/api/data-access${query}`));

beforeEach(() => {
  session.current = null;
  listDataAccessPage.mockClear();
});

describe("GET /api/data-access", () => {
  it("needs a session", async () => {
    expect((await get()).status).toBe(401);
    expect(listDataAccessPage).not.toHaveBeenCalled();
  });

  it("refuses an Admin and a plain user", async () => {
    for (const role of ["admin", "user"] as const) {
      session.current = as(role);
      const res = await get();
      expect(res.status).toBe(403);
      expect((await res.json()).error).toBe("Only the Super Admin can view this");
    }
    expect(listDataAccessPage).not.toHaveBeenCalled();
  });

  it("lists for the Super Admin, with no filters by default", async () => {
    session.current = as("super_admin");
    const res = await get();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ rows: [{ id: 1 }], total: 1 });
    expect(listDataAccessPage).toHaveBeenCalledWith(
      { userId: undefined, kind: undefined, from: undefined, to: undefined, refusedOnly: false },
      1,
      20
    );
  });

  it("passes every filter and the page through", async () => {
    session.current = as("super_admin");
    const res = await get("?userId=7&kind=report&from=2026-11-01&to=2026-11-30&refused=1&page=3&pageSize=50");
    expect(res.status).toBe(200);
    expect(listDataAccessPage).toHaveBeenCalledWith(
      { userId: 7, kind: "report", from: "2026-11-01", to: "2026-11-30", refusedOnly: true },
      3,
      50
    );
  });

  it("leaves off a filter that isn't valid", async () => {
    session.current = as("super_admin");
    const res = await get("?userId=abc&kind=everything&from=1%2F11%2F2026&to=2026-02-31&refused=yes");
    expect(res.status).toBe(200);
    expect(listDataAccessPage).toHaveBeenCalledWith(
      { userId: undefined, kind: undefined, from: undefined, to: undefined, refusedOnly: false },
      1,
      20
    );
  });

  it("ignores a zero, negative or fractional person id", async () => {
    session.current = as("super_admin");
    for (const id of ["0", "-4", "2.5"]) {
      listDataAccessPage.mockClear();
      await get(`?userId=${id}`);
      expect(listDataAccessPage).toHaveBeenCalledWith(expect.objectContaining({ userId: undefined }), 1, 20);
    }
  });
});
