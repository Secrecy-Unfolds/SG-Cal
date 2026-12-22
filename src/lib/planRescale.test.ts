import { describe, expect, it } from "vitest";
import { atMuscat, fixTimes, isWorkingDay, muscatDay, muscatTime, rescaleDay, rescaleStep, spanStartOf, toWorkingDay } from "@/lib/planRescale";

// The one-off squeeze of a plan into 2027 (0.5.122).

const NONE = new Set<string>();

describe("the day mapping", () => {
  it("puts the plan's start on 1 Jan 2027, keeps 31 Dec 2027, and squeezes the rest in proportion", () => {
    expect(rescaleDay("2026-10-01", "2026-10-01")).toBe("2027-01-01");
    expect(rescaleDay("2027-12-31", "2026-10-01")).toBe("2027-12-31");
    // 151 of 456 days in, × 364 → day 121 of 2027.
    expect(rescaleDay("2027-03-01", "2026-10-01")).toBe("2027-05-02");
    expect(rescaleDay("2028-02-01", "2026-10-01")).toBe("2028-02-01");
  });

  it("never swaps two days", () => {
    let prev = "";
    for (let n = 0; n <= 456; n++) {
      const day = new Date(Date.parse("2026-10-01T00:00:00Z") + n * 86_400_000).toISOString().slice(0, 10);
      const mapped = rescaleDay(day, "2026-10-01");
      expect(mapped >= prev).toBe(true);
      expect(mapped >= "2027-01-01" && mapped <= "2027-12-31").toBe(true);
      prev = mapped;
    }
  });

  it("starts the span at the earliest date up to the end of 2027", () => {
    expect(spanStartOf(["2026-11-03", null, "2026-10-14", "2028-01-01", undefined])).toBe("2026-10-14");
    expect(spanStartOf([null, "2028-01-01"])).toBeNull();
  });
});

describe("working days", () => {
  it("skips Friday, Saturday and public holidays", () => {
    // 1 Jan 2027 is a Friday.
    expect(isWorkingDay("2027-01-01", NONE)).toBe(false);
    expect(toWorkingDay("2027-01-01", NONE)).toBe("2027-01-03");
    expect(toWorkingDay("2027-01-01", new Set(["2027-01-03"]))).toBe("2027-01-04");
    expect(toWorkingDay("2027-01-12", NONE)).toBe("2027-01-12");
  });

  it("never goes past the end of 2027: 31 Dec 2027 (a Friday) becomes Thursday the 30th", () => {
    expect(toWorkingDay("2027-12-31", NONE)).toBe("2027-12-30");
  });
});

describe("the AM/PM fix", () => {
  it("reads a time between 00:00 and 06:59 as 12 hours later", () => {
    expect(fixTimes("01:30", "02:30")).toEqual({ start: "13:30", end: "14:30", notes: ["start 01:30 read as 13:30", "end 02:30 read as 14:30"] });
    expect(fixTimes("10:00", "01:00")).toMatchObject({ start: "10:00", end: "13:00" });
    expect(fixTimes("06:00", null)).toMatchObject({ start: "18:00", end: null });
  });

  it("mends an end before the start: 12 hours later when that's a working day's length, else an hour after the start", () => {
    expect(fixTimes("14:00", "11:00")).toMatchObject({ end: "15:00" });
    expect(fixTimes("15:00", "08:30")).toMatchObject({ end: "20:30" });
    expect(fixTimes("10:00", "09:00")).toMatchObject({ end: "11:00" });
    expect(fixTimes("23:30", "22:00")).toMatchObject({ end: "23:59" });
  });

  it("leaves good times alone", () => {
    expect(fixTimes("09:00", "17:00")).toEqual({ start: "09:00", end: "17:00", notes: [] });
  });
});

describe("one step", () => {
  it("moves a task's day and fixes its times", () => {
    const out = rescaleStep({ isTentative: false, startAt: atMuscat("2026-10-15", "01:30"), endAt: atMuscat("2026-10-15", "02:00") }, "2026-10-01", NONE);
    expect([muscatDay(out.startAt), muscatTime(out.startAt), muscatTime(out.endAt!)]).toEqual(["2027-01-12", "13:30", "14:00"]);
    expect(out.changed).toBe(true);
  });

  it("moves a step that lands on the weekend to the next working day", () => {
    const out = rescaleStep({ isTentative: false, startAt: atMuscat("2026-10-01", "10:00"), endAt: atMuscat("2026-10-01", "11:00") }, "2026-10-01", NONE);
    expect([muscatDay(out.startAt), muscatTime(out.startAt), muscatDay(out.endAt!), muscatTime(out.endAt!)]).toEqual(["2027-01-03", "10:00", "2027-01-03", "11:00"]);
    expect(out.notes[0]).toMatch(/moved off Friday 2027-01-01/);
  });

  it("moves a tentative span's days and keeps it whole-day", () => {
    const out = rescaleStep({ isTentative: true, startAt: atMuscat("2026-10-01", "00:00"), endAt: atMuscat("2026-10-05", "23:59") }, "2026-10-01", NONE);
    expect([muscatDay(out.startAt), muscatTime(out.startAt), muscatDay(out.endAt!), muscatTime(out.endAt!)]).toEqual(["2027-01-03", "00:00", "2027-01-04", "23:59"]);
  });

  it("leaves a step after 2027 alone", () => {
    const step = { isTentative: false, startAt: atMuscat("2028-03-01", "01:00"), endAt: null };
    expect(rescaleStep(step, "2026-10-01", NONE)).toEqual({ startAt: step.startAt, endAt: null, notes: [], changed: false });
  });
});
