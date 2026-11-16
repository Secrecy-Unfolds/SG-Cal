import { describe, expect, it } from "vitest";
import { ITEM_STATUSES, canFillWork, isFinishedStatus, statusChoicesFor, type ItemStatus, type StatusItem } from "@/lib/itemStatus";

const ADMIN = { uid: 1, isAdmin: true };
const MANAGER = { uid: 2, isAdmin: false };
const ASSIGNEE = { uid: 3, isAdmin: false };
const STRANGER = { uid: 4, isAdmin: false };
const managersTeam = new Set([3]);
const none = new Set<number>();

const task = (status: ItemStatus, assignee_id: number | null = 3): StatusItem => ({
  type: "task",
  status,
  assignee_id,
  created_by: 2,
  attendees: [],
});
const meeting = (status: ItemStatus = "pending"): StatusItem => ({
  type: "meeting",
  status,
  assignee_id: null,
  created_by: 2,
  attendees: [{ id: 3 }],
});
const UNFINISHED = ["backlog", "pending", "in_progress", "review_needed", "blocked"];

describe("statusChoicesFor — tasks", () => {
  it("lets an Admin set any status", () => {
    expect(statusChoicesFor(ADMIN, task("done"), none)).toEqual(ITEM_STATUSES);
  });

  it("lets the assignee's manager set any status, including Done and reopening", () => {
    expect(statusChoicesFor(MANAGER, task("review_needed"), managersTeam)).toEqual(ITEM_STATUSES);
    expect(statusChoicesFor(MANAGER, task("done"), managersTeam)).toEqual(ITEM_STATUSES);
  });

  it("lets the assignee work up to Review Needed / Blocked but not finish", () => {
    expect(statusChoicesFor(ASSIGNEE, task("in_progress"), none)).toEqual(UNFINISHED);
  });

  it("doesn't let the assignee reopen a finished task", () => {
    expect(statusChoicesFor(ASSIGNEE, task("done"), none)).toEqual([]);
    expect(statusChoicesFor(ASSIGNEE, task("skipped"), none)).toEqual([]);
  });

  it("lets anyone move an unassigned task, but not finish it", () => {
    expect(statusChoicesFor(STRANGER, task("backlog", null), none)).toEqual(UNFINISHED);
  });

  it("gives someone unrelated nothing", () => {
    expect(statusChoicesFor(STRANGER, task("pending"), none)).toEqual([]);
  });

  it("doesn't treat the task's creator as involved", () => {
    expect(statusChoicesFor(MANAGER, task("pending", 4), none)).toEqual([]);
  });
});

describe("statusChoicesFor — meetings", () => {
  it("lets the organizer and attendees set any status", () => {
    expect(statusChoicesFor(MANAGER, meeting(), none)).toEqual(ITEM_STATUSES);
    expect(statusChoicesFor(ASSIGNEE, meeting("done"), none)).toEqual(ITEM_STATUSES);
  });

  it("gives someone not invited nothing", () => {
    expect(statusChoicesFor(STRANGER, meeting(), none)).toEqual([]);
  });
});

describe("isFinishedStatus", () => {
  it("is Done, Skipped and N/A only", () => {
    expect(ITEM_STATUSES.filter(isFinishedStatus)).toEqual(["done", "skipped", "na"]);
  });
});

describe("canFillWork", () => {
  const taskItem = { type: "task" as const, assignee_id: 3, created_by: 2, attendees: [] };
  const meetingItem = { type: "meeting" as const, assignee_id: null, created_by: 2, attendees: [{ id: 3 }] };

  it("lets a task's assignee and Admins fill its deliverables — not its manager or creator", () => {
    expect(canFillWork(ASSIGNEE, taskItem)).toBe(true);
    expect(canFillWork(ADMIN, taskItem)).toBe(true);
    expect(canFillWork(MANAGER, taskItem)).toBe(false);
    expect(canFillWork(STRANGER, taskItem)).toBe(false);
  });

  it("lets a meeting's organizer and attendees fill its minutes", () => {
    expect(canFillWork(MANAGER, meetingItem)).toBe(true);
    expect(canFillWork(ASSIGNEE, meetingItem)).toBe(true);
    expect(canFillWork(STRANGER, meetingItem)).toBe(false);
  });
});
