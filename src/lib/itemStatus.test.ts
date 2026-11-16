import { describe, expect, it } from "vitest";
import {
  ITEM_STATUSES,
  MEETING_STATUS_LIST,
  TASK_STATUS_LIST,
  canEditMinutesInStatus,
  canFillWork,
  doneStatusFor,
  isDoneStatus,
  isDroppedStatus,
  isFinishedStatus,
  isStatusForType,
  statusChoicesFor,
  type ItemStatus,
  type StatusItem,
} from "@/lib/itemStatus";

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
    expect(statusChoicesFor(ADMIN, task("done"), none)).toEqual(TASK_STATUS_LIST);
  });

  it("lets the assignee's manager set any status, including Done and reopening", () => {
    expect(statusChoicesFor(MANAGER, task("review_needed"), managersTeam)).toEqual(TASK_STATUS_LIST);
    expect(statusChoicesFor(MANAGER, task("done"), managersTeam)).toEqual(TASK_STATUS_LIST);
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
  it("lets the organizer and attendees set any meeting status", () => {
    expect(statusChoicesFor(MANAGER, meeting(), none)).toEqual(MEETING_STATUS_LIST);
    expect(statusChoicesFor(ASSIGNEE, meeting("attended"), none)).toEqual(MEETING_STATUS_LIST);
  });

  it("only ever offers a meeting its own four statuses — Admins included", () => {
    expect(MEETING_STATUS_LIST).toEqual(["pending", "attending", "attended", "cancelled"]);
    expect(statusChoicesFor(ADMIN, meeting(), none)).toEqual(MEETING_STATUS_LIST);
  });

  it("gives someone not invited nothing", () => {
    expect(statusChoicesFor(STRANGER, meeting(), none)).toEqual([]);
  });
});

describe("isFinishedStatus", () => {
  it("is Done/Skipped/N/A for a task and Attended/Cancelled for a meeting", () => {
    expect(ITEM_STATUSES.filter(isFinishedStatus)).toEqual(["done", "skipped", "na", "attended", "cancelled"]);
  });
});

describe("a meeting's statuses vs a task's", () => {
  it("keeps the two lists apart", () => {
    expect(isStatusForType("attending", "meeting")).toBe(true);
    expect(isStatusForType("attending", "task")).toBe(false);
    expect(isStatusForType("review_needed", "meeting")).toBe(false);
    expect(isStatusForType("pending", "meeting")).toBe(true);
    expect(isStatusForType("pending", "task")).toBe(true);
  });

  it("treats Attended as a meeting's Done and Cancelled as dropped", () => {
    expect(doneStatusFor("meeting")).toBe("attended");
    expect(doneStatusFor("task")).toBe("done");
    expect(isDoneStatus("attended")).toBe(true);
    expect(isDroppedStatus("cancelled")).toBe(true);
    expect(isDoneStatus("cancelled")).toBe(false);
  });

  it("opens the minutes only while Attending Now or Attended", () => {
    expect(MEETING_STATUS_LIST.filter(canEditMinutesInStatus)).toEqual(["attending", "attended"]);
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
