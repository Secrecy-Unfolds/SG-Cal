import { afterEach, describe, expect, it, vi } from "vitest";

// lib/gl/routeAccess.ts (0.5.43): who reaches the general ledger's routes.
// Reading is Admin-level; changing is the Super Admin's (until F1).

const session = vi.fn();
vi.mock("@/lib/auth", () => ({ getSession: () => session() }));

import { glErrorResponse, glReader, glWriter } from "@/lib/gl/routeAccess";
import { GlError } from "@/lib/gl/errors";

afterEach(() => vi.clearAllMocks());

const as = (role: string | null) => session.mockResolvedValue(role ? { uid: 1, username: "zz", role } : null);
const status = async (r: Awaited<ReturnType<typeof glReader>>) => ("denied" in r ? r.denied.status : 200);

describe("glReader", () => {
  it("lets Admin-level in and keeps everyone else out", async () => {
    as(null);
    expect(await status(await glReader())).toBe(401);
    as("user");
    expect(await status(await glReader())).toBe(403);
    as("admin");
    expect(await status(await glReader())).toBe(200);
    as("super_admin");
    expect(await status(await glReader())).toBe(200);
  });
});

describe("glWriter", () => {
  it("lets only the Super Admin change the ledger", async () => {
    as(null);
    expect(await status(await glWriter())).toBe(401);
    as("user");
    expect(await status(await glWriter())).toBe(403);
    as("admin");
    expect(await status(await glWriter())).toBe(403);
    as("super_admin");
    expect(await status(await glWriter())).toBe(200);
  });
});

describe("glErrorResponse", () => {
  it("answers a GlError with its message and status", async () => {
    const res = glErrorResponse(new GlError("That date is inside a closed period.", 409));
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: "That date is inside a closed period." });
  });

  it("re-throws anything else, so the route answers 500", () => {
    expect(() => glErrorResponse(new Error("boom"))).toThrow("boom");
  });
});
