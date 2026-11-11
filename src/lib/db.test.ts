import { describe, expect, it } from "vitest";
import { connectTimeoutMs, idleTimeoutMs } from "@/lib/db";

// 0.4.68: 10 s to open a connection in production, longer for the dev
// branch (`next dev`, scripts, tests).
describe("connectTimeoutMs", () => {
  it("is 10 s in production", () => {
    expect(connectTimeoutMs("production")).toBe(10_000);
  });

  it("is longer everywhere else", () => {
    for (const env of ["development", "test", undefined]) {
      expect(connectTimeoutMs(env)).toBe(30_000);
    }
  });
});

// 0.4.69: idle connections kept 60 s off production, pg-pool's 10 s default
// in production.
describe("idleTimeoutMs", () => {
  it("keeps the 10 s default in production", () => {
    expect(idleTimeoutMs("production")).toBe(10_000);
  });

  it("is 60 s everywhere else", () => {
    for (const env of ["development", "test", undefined]) {
      expect(idleTimeoutMs(env)).toBe(60_000);
    }
  });
});
