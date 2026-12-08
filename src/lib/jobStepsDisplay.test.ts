import { describe, expect, it } from "vitest";
import { JOB_STEPS, JOBS, errorText, isStale, runKey, stepInfo, stepState } from "@/lib/jobStepsDisplay";

// 0.5.99: scheduled jobs watched.
const at = (iso: string) => new Date(iso);

describe("isStale", () => {
  const now = at("2026-12-06T20:00:00Z");
  it("the sweep: more than 2 hours since it ran", () => {
    expect(isStale(at("2026-12-06T18:30:00Z"), now, JOBS.sweep.staleAfterMinutes)).toBe(false);
    expect(isStale(at("2026-12-06T17:59:00Z"), now, JOBS.sweep.staleAfterMinutes)).toBe(true);
  });
  it("a nightly job: more than 26 hours", () => {
    expect(isStale(at("2026-12-05T20:00:00Z"), now, JOBS.nightly.staleAfterMinutes)).toBe(false);
    expect(isStale(at("2026-12-05T17:59:00Z"), now, JOBS.nightly.staleAfterMinutes)).toBe(true);
  });
  it("never run counts only when asked", () => {
    expect(isStale(null, now, 120)).toBe(false);
    expect(isStale(null, now, 120, true)).toBe(true);
  });
});

describe("stepState", () => {
  it("never, ok, failing, recovered", () => {
    expect(stepState(null)).toBe("never");
    expect(stepState({ last_ok_at: null, last_error: null, last_error_at: null })).toBe("never");
    expect(stepState({ last_ok_at: at("2026-12-06T10:00:00Z"), last_error: null, last_error_at: null })).toBe("ok");
    expect(stepState({ last_ok_at: null, last_error: "boom", last_error_at: at("2026-12-06T10:00:00Z") })).toBe("failing");
    expect(stepState({ last_ok_at: at("2026-12-06T09:00:00Z"), last_error: "boom", last_error_at: at("2026-12-06T10:00:00Z") })).toBe("failing");
    expect(stepState({ last_ok_at: at("2026-12-06T11:00:00Z"), last_error: "boom", last_error_at: at("2026-12-06T10:00:00Z") })).toBe("ok");
  });
});

describe("the catalog", () => {
  it("every step belongs to a job, keys are unique, run rows don't clash", () => {
    const keys = JOB_STEPS.map((s) => s.key);
    expect(new Set(keys).size).toBe(keys.length);
    for (const s of JOB_STEPS) expect(s.key.startsWith(`${s.job}.`)).toBe(true);
    for (const job of Object.keys(JOBS) as (keyof typeof JOBS)[]) expect(keys).not.toContain(runKey(job));
    expect(stepInfo("sweep.gl")?.label).toBe("Ledger posting");
    expect(stepInfo("nope")).toBeNull();
  });
});

describe("errorText", () => {
  it("the message, shortened", () => {
    expect(errorText(new Error("connection refused"))).toBe("connection refused");
    expect(errorText("plain")).toBe("plain");
    expect(errorText(new Error("x".repeat(600))).length).toBe(500);
  });
});
