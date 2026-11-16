import { describe, expect, it } from "vitest";
import { matchesPeopleFilter, parsePeopleParam } from "@/lib/calendarFilter";

const people = [
  { id: 1, username: "manager" },
  { id: 2, username: "alice" },
  { id: 3, username: "bob" },
];

describe("parsePeopleParam", () => {
  it("is everyone when the param is missing or empty", () => {
    expect(parsePeopleParam(null, people)).toEqual([]);
    expect(parsePeopleParam("", people)).toEqual([]);
  });

  it("keeps picked ids in order", () => {
    expect(parsePeopleParam("3,1", people)).toEqual([3, 1]);
  });

  it("drops people the viewer can't filter by, junk and repeats", () => {
    expect(parsePeopleParam("2,99,abc,2,1.5, 3", people)).toEqual([2, 3]);
  });

  it("is everyone when nothing in the param is allowed", () => {
    expect(parsePeopleParam("99", people)).toEqual([]);
  });
});

describe("matchesPeopleFilter", () => {
  const task = (assignee_id: number | null) => ({ type: "task" as const, assignee_id, attendees: [] });
  const meeting = (...ids: number[]) => ({ type: "meeting" as const, assignee_id: null, attendees: ids.map((id) => ({ id })) });

  it("shows everything when nobody is picked", () => {
    expect(matchesPeopleFilter(task(null), new Set())).toBe(true);
    expect(matchesPeopleFilter(meeting(), new Set())).toBe(true);
  });

  it("shows a task only when its assignee is picked", () => {
    expect(matchesPeopleFilter(task(2), new Set([2]))).toBe(true);
    expect(matchesPeopleFilter(task(3), new Set([2]))).toBe(false);
    expect(matchesPeopleFilter(task(null), new Set([2]))).toBe(false);
  });

  it("shows a meeting when any attendee is picked", () => {
    expect(matchesPeopleFilter(meeting(1, 3), new Set([3]))).toBe(true);
    expect(matchesPeopleFilter(meeting(1, 3), new Set([2]))).toBe(false);
    expect(matchesPeopleFilter(meeting(), new Set([2]))).toBe(false);
  });
});
