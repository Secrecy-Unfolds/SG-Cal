import { describe, expect, it } from "vitest";
import { isStaleWrite } from "@/lib/staleWrite";

const ORIGIN = "http://localhost:3000";

describe("isStaleWrite", () => {
  it("is true for a change to /api/ answered 409 or 404", () => {
    expect(isStaleWrite("/api/procurement/requisitions/5", { method: "DELETE" }, 409, ORIGIN)).toBe(true);
    expect(isStaleWrite("/api/hr/leave-requests/3", { method: "PUT" }, 404, ORIGIN)).toBe(true);
    expect(isStaleWrite("/api/invoices/9/mark-paid", { method: "post" }, 409, ORIGIN)).toBe(true);
  });

  it("ignores reads", () => {
    expect(isStaleWrite("/api/kpis", undefined, 404, ORIGIN)).toBe(false);
    expect(isStaleWrite("/api/kpis", { method: "GET" }, 409, ORIGIN)).toBe(false);
  });

  it("ignores other statuses — 400 is bad input, which a reload can't fix", () => {
    expect(isStaleWrite("/api/customers", { method: "POST" }, 400, ORIGIN)).toBe(false);
    expect(isStaleWrite("/api/customers", { method: "POST" }, 500, ORIGIN)).toBe(false);
    expect(isStaleWrite("/api/customers", { method: "POST" }, 200, ORIGIN)).toBe(false);
  });

  it("only counts the app's own /api/", () => {
    expect(isStaleWrite("https://example.com/api/x", { method: "POST" }, 409, ORIGIN)).toBe(false);
    expect(isStaleWrite("/plans/3", { method: "POST" }, 404, ORIGIN)).toBe(false);
  });

  it("reads URL objects and Requests (Next's router passes a URL)", () => {
    expect(isStaleWrite(new URL("/api/teams/2", ORIGIN), { method: "DELETE" }, 404, ORIGIN)).toBe(true);
    expect(isStaleWrite(new Request(`${ORIGIN}/api/teams/2`, { method: "DELETE" }), undefined, 404, ORIGIN)).toBe(true);
    expect(isStaleWrite(new Request(`${ORIGIN}/api/teams/2`), undefined, 404, ORIGIN)).toBe(false);
  });
});
