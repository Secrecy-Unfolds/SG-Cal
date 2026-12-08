import {
  canEditTask,
  canManageAttendees,
  createEvent,
  getEventById,
  getEventWork,
  isEventVisibleToViewer,
  queryEvents,
  resolveTaskAssignment,
  setAttendees,
  updateEvent,
  validateEventTiming,
  type EventRow,
  type EventType,
} from "@/lib/events";
import { ITEM_STATUS_LABELS, ITEM_STATUSES, initialItemStatus, type ItemStatus } from "@/lib/itemStatus";
import { checkStatusChange } from "@/lib/itemStatusServer";
import { getSubordinateIds, loadOrgSnapshot } from "@/lib/orgHierarchy";
import { getEmailsByIds, isAdminLevel } from "@/lib/users";
import { sendMail } from "@/lib/mailer";
import { importedEventsEmail, type ImportedEventNotice } from "@/lib/emailTemplates";
import { muscatTodayRangeUTC } from "@/lib/time";
import { muscatCellToDate, toMuscatCell } from "@/lib/imports/cells";
import {
  ImportRowError,
  booleanOf,
  listOf,
  numberOf,
  textOf,
  userIdByUsername,
  type AppliedRow,
  type ImportDefinition,
  type ImportRow,
  type ImportRunContext,
} from "@/lib/imports/context";
import { IMPORT_MAX_ROWS, type ImportColumn } from "@/lib/imports/types";
import type { ReportRow } from "@/lib/reports/types";

// Calendar tasks & meetings import (0.5.15). The same rules as the
// Calendar's new-item form (POST /api/events) and its edit (PUT
// /api/events/[id]):
//   - anyone can import; a plain user can only assign a task to themselves
//   - timing: a task needs a due time; only a meeting can be tentative
//   - a status other than the starting one is checked like any status change
//   - an edit: a task only by its assignee or an Admin; a meeting's
//     attendees only by its creator or an Admin; a plan step's type is fixed
// Rows are matched by ID, which "Download current records" fills in; a row
// without an ID is a new item. Emails (scoped 2026-11-22): instead of one
// per item, everyone the import adds, changes or removes gets ONE email
// listing all of their items, after the import is saved.

const TYPE_LABELS: Record<EventType, string> = { meeting: "Meeting", task: "Task" };
const STATUS_CHOICES = ITEM_STATUSES.map((s) => ITEM_STATUS_LABELS[s]);

const COLUMNS: ImportColumn[] = [
  {
    key: "id",
    header: "ID",
    type: "integer",
    note: "Leave blank for a new item. Filled in by Download current records; with Update existing records on, finds that item.",
  },
  { key: "type", header: "Type", type: "choice", choices: ["Meeting", "Task"], required: "always" },
  { key: "title", header: "Title", type: "text", required: "new" },
  { key: "start", header: "Start", type: "datetime", required: "new", note: "Oman time." },
  { key: "end", header: "End", type: "datetime", note: "A task's due time (required for a task). Oman time." },
  {
    key: "tentative",
    header: "Tentative",
    type: "boolean",
    note: "Meetings only: yes means it may happen any time between Start and End.",
  },
  { key: "description", header: "Description", type: "text" },
  { key: "assignee", header: "Assignee", type: "username", note: "Tasks only. A User can only assign tasks to themselves." },
  { key: "attendees", header: "Attendees", type: "usernames", note: "Meetings only. Usernames separated by ;" },
  {
    key: "status",
    header: "Status",
    type: "choice",
    choices: STATUS_CHOICES,
    note: "Blank: a new task starts in Backlog (Pending once assigned), a meeting in Pending. Same rules as changing it in the app.",
  },
];

const HEADER: Record<string, string> = Object.fromEntries(COLUMNS.map((c) => [c.key, c.header]));

function statusFromLabel(label: string | null): ItemStatus | null {
  if (label === null) return null;
  return ITEM_STATUSES.find((s) => ITEM_STATUS_LABELS[s] === label) ?? null;
}

const muscatToDate = muscatCellToDate;
const muscatText = toMuscatCell;
const userIdFor = userIdByUsername;

async function userIdsFor(ctx: ImportRunContext, usernames: string[]): Promise<number[]> {
  const ids: number[] = [];
  for (const u of usernames) ids.push(await userIdFor(ctx, u, HEADER.attendees));
  return Array.from(new Set(ids));
}

function labelFor(type: EventType, title: string, start: Date): string {
  return `${TYPE_LABELS[type]}: ${title} (${muscatText(start)})`;
}

function notifyAll(ctx: ImportRunContext, ids: Iterable<number>, notice: ImportedEventNotice) {
  for (const id of new Set(ids)) ctx.notify(id, notice);
}

// Everyone the item is for: a meeting's attendees, a task's assignee.
function peopleOf(e: EventRow): number[] {
  return e.type === "meeting" ? e.attendees.map((a) => a.id) : e.assignee_id !== null ? [e.assignee_id] : [];
}

function checkTiming(type: EventType, isTentative: boolean, startAt: Date, endAt: Date | null) {
  const error = validateEventTiming({ type, isTentative, startAt, endAt });
  if (!error) return;
  const column = isTentative && type !== "meeting" ? HEADER.tentative : HEADER.end;
  throw new ImportRowError(error, column);
}

async function checkAssignment(type: EventType, assigneeId: number | null, ctx: ImportRunContext) {
  const result = await resolveTaskAssignment({
    type,
    actorUid: ctx.session.uid,
    actorRole: ctx.session.role,
    requestedAssigneeId: assigneeId,
  });
  if (!result.ok) throw new ImportRowError(result.error, HEADER.assignee);
}

// Assignee only on a task, attendees only on a meeting.
function checkPeopleColumns(row: ImportRow, type: EventType) {
  if (type === "meeting" && textOf(row, "assignee") !== null) {
    throw new ImportRowError("Only a task has an assignee; list a meeting's people under Attendees", HEADER.assignee);
  }
  if (type === "task" && listOf(row, "attendees") !== null) {
    throw new ImportRowError("Only a meeting has attendees; give a task an Assignee", HEADER.attendees);
  }
}

async function addItem(row: ImportRow, type: EventType, ctx: ImportRunContext): Promise<AppliedRow> {
  const title = textOf(row, "title");
  const start = textOf(row, "start");
  if (title === null) throw new ImportRowError("Title is required for a new item", HEADER.title);
  if (start === null) throw new ImportRowError("Start is required for a new item", HEADER.start);
  checkPeopleColumns(row, type);
  const startAt = muscatToDate(start);
  const end = textOf(row, "end");
  const endAt = end !== null ? muscatToDate(end) : null;
  const isTentative = booleanOf(row, "tentative") ?? false;
  checkTiming(type, isTentative, startAt, endAt);

  const assigneeName = textOf(row, "assignee");
  const assigneeId = type === "task" && assigneeName !== null ? await userIdFor(ctx, assigneeName, HEADER.assignee) : null;
  await checkAssignment(type, assigneeId, ctx);
  const attendeeIds = type === "meeting" ? await userIdsFor(ctx, listOf(row, "attendees") ?? []) : [];

  const initial = initialItemStatus(type, assigneeId);
  const status = statusFromLabel(textOf(row, "status")) ?? initial;
  const statusCheck = await checkStatusChange(
    { uid: ctx.session.uid, role: ctx.session.role },
    null,
    { type, status: initial, assignee_id: assigneeId, created_by: ctx.session.uid, attendees: attendeeIds.map((id) => ({ id })) },
    status
  );
  if (!statusCheck.ok) throw new ImportRowError(statusCheck.error, HEADER.status);

  const result = await createEvent({
    title,
    description: textOf(row, "description") ?? "",
    type,
    isTentative,
    startAt,
    endAt,
    createdBy: ctx.session.uid,
    assigneeId,
    status,
    attendeeIds,
  });
  if (!result) throw new ImportRowError("Couldn't save this item");
  notifyAll(ctx, peopleOf(result.event), { event: result.event, change: "added" });
  return { action: "add", label: labelFor(type, title, startAt), changes: [] };
}

async function updateItem(row: ImportRow, existing: EventRow, type: EventType, ctx: ImportRunContext): Promise<AppliedRow> {
  if (type !== existing.type) {
    throw new ImportRowError(`This item is a ${existing.type}; its type can't be changed by import`, HEADER.type);
  }
  checkPeopleColumns(row, type);
  const actor = { uid: ctx.session.uid, role: ctx.session.role };

  // A filled-in cell replaces the value; a blank one keeps it.
  const title = textOf(row, "title") ?? existing.title;
  const description = textOf(row, "description") ?? existing.description;
  const start = textOf(row, "start");
  const end = textOf(row, "end");
  const startAt = start !== null ? muscatToDate(start) : new Date(existing.start_at);
  const endAt = end !== null ? muscatToDate(end) : existing.end_at ? new Date(existing.end_at) : null;
  const isTentative = booleanOf(row, "tentative") ?? existing.is_tentative;
  const assigneeName = textOf(row, "assignee");
  const assigneeId = assigneeName !== null ? await userIdFor(ctx, assigneeName, HEADER.assignee) : existing.assignee_id;
  const attendeeNames = listOf(row, "attendees");
  const beforeAttendees = existing.attendees.map((a) => a.id).sort((a, b) => a - b);
  const attendeeIds = attendeeNames !== null ? (await userIdsFor(ctx, attendeeNames)).sort((a, b) => a - b) : beforeAttendees;
  const requestedStatus = statusFromLabel(textOf(row, "status"));
  // As the edit form: a backlog task that gets an assignee moves to Pending.
  const status =
    requestedStatus ??
    (existing.status === "backlog" && type === "task" && assigneeId !== null ? "pending" : existing.status);

  const changes: string[] = [];
  if (title !== existing.title) changes.push(HEADER.title);
  if (description !== existing.description) changes.push(HEADER.description);
  if (startAt.getTime() !== new Date(existing.start_at).getTime()) changes.push(HEADER.start);
  if ((endAt?.getTime() ?? null) !== (existing.end_at ? new Date(existing.end_at).getTime() : null)) changes.push(HEADER.end);
  if (isTentative !== existing.is_tentative) changes.push(HEADER.tentative);
  if (assigneeId !== existing.assignee_id) changes.push(HEADER.assignee);
  const attendeesChanged = attendeeIds.join(",") !== beforeAttendees.join(",");
  if (attendeesChanged) changes.push(HEADER.attendees);
  if (status !== existing.status) changes.push(HEADER.status);
  const label = labelFor(type, title, startAt);
  if (changes.length === 0) return { action: "unchanged", label, changes };

  // Only now the edit rules, so an unchanged row of someone else's task in
  // an exported file isn't a problem.
  if (!canEditTask(actor, existing)) throw new ImportRowError("Only the assignee or an Admin can edit this task");
  const isStep = (await getEventWork(existing.id))?.step != null;
  if (isStep && isTentative) throw new ImportRowError("A Strategy step can't be tentative", HEADER.tentative);
  checkTiming(type, isTentative, startAt, endAt);
  if (assigneeId !== existing.assignee_id) await checkAssignment(type, assigneeId, ctx);
  if (attendeesChanged && !canManageAttendees(actor, existing)) {
    throw new ImportRowError("Only the meeting's creator or an Admin can change who's invited", HEADER.attendees);
  }
  if (status !== existing.status) {
    const statusCheck = await checkStatusChange(actor, existing.id, existing, status);
    if (!statusCheck.ok) throw new ImportRowError(statusCheck.error, HEADER.status);
  }

  let event = await updateEvent(existing.id, {
    title,
    description,
    type,
    isTentative,
    startAt,
    endAt,
    assigneeId,
    status,
    actorUid: ctx.session.uid,
  });
  if (!event) throw new ImportRowError("This item no longer exists", HEADER.id);
  let removed: number[] = [];
  if (type === "meeting" && attendeesChanged) {
    removed = (await setAttendees(existing.id, attendeeIds)).removed;
    event = (await getEventById(existing.id)) ?? event;
  }

  // Everyone on it now hears it changed (a new assignee: added); anyone
  // taken off hears that.
  const now = peopleOf(event);
  const before = new Set(peopleOf(existing));
  for (const id of now) ctx.notify(id, { event, change: before.has(id) ? "updated" : "added" } satisfies ImportedEventNotice);
  notifyAll(ctx, removed, { event, change: "removed" });
  if (type === "task" && existing.assignee_id !== null && existing.assignee_id !== assigneeId) {
    ctx.notify(existing.assignee_id, { event, change: "removed" } satisfies ImportedEventNotice);
  }
  return { action: "update", label, changes };
}

export const calendarImport: ImportDefinition = {
  catalog: {
    key: "calendar",
    label: "Tasks & meetings",
    group: "Calendar",
    description:
      "Adds meetings and tasks to the calendar. Everyone involved gets one email listing all of their items from the file, instead of one email per item.",
    columns: COLUMNS,
    matchColumn: "id",
    updateNote:
      "A row with an ID updates that item (Download current records fills IDs in). Filled-in cells replace the current value; blank cells leave it as it is. The type can't change.",
    canExport: true,
  },

  // The Calendar's new-item form is open to everyone.
  async canRun() {
    return true;
  },

  async applyRow(row, ctx) {
    const type: EventType = textOf(row, "type") === "Task" ? "task" : "meeting";
    const id = numberOf(row, "id");
    if (id === null) return addItem(row, type, ctx);
    const existing = await getEventById(id);
    if (!existing) throw new ImportRowError(`There's no calendar item with ID ${id}`, HEADER.id);
    if (!ctx.update) {
      throw new ImportRowError(
        `ID ${id} is an existing item. Turn on "Update existing records" to update it, or clear the ID to add a new one.`,
        HEADER.id
      );
    }
    return updateItem(row, existing, type, ctx);
  },

  // One email per person, after the import is saved.
  async afterCommit(ctx) {
    const ids = Array.from(ctx.notifications.keys());
    await Promise.all(
      ids.map(async (userId) => {
        const [email] = await getEmailsByIds([userId]);
        if (!email) return;
        const notices = ctx.notifications.get(userId) as ImportedEventNotice[];
        const { subject, html } = importedEventsEmail(ctx.actor.username, notices);
        await sendMail({ to: [email], subject, html }).catch((err) =>
          console.error(`calendar import: summary email to user ${userId} failed`, err)
        );
      })
    );
  },

  // Today's and later items this person can see on the Calendar (Admin-level:
  // all), in this template's columns. Capped at one file's row limit.
  async exportRows(session) {
    const { start } = muscatTodayRangeUTC();
    const events = await queryEvents(
      `WHERE e.start_at >= $1 OR (e.is_tentative AND e.end_at >= $1) ORDER BY e.start_at ASC, e.id ASC`,
      [start]
    );
    let visible = events;
    if (!isAdminLevel(session.role)) {
      const subordinateIds = new Set(getSubordinateIds(await loadOrgSnapshot(), session.uid));
      visible = events.filter((e) => isEventVisibleToViewer(e, session.uid, subordinateIds));
    }
    return visible.slice(0, IMPORT_MAX_ROWS).map(
      (e): ReportRow => ({
        id: e.id,
        type: TYPE_LABELS[e.type],
        title: e.title,
        start: muscatText(new Date(e.start_at)),
        end: e.end_at ? muscatText(new Date(e.end_at)) : null,
        tentative: e.type === "meeting" ? (e.is_tentative ? "yes" : "no") : null,
        description: e.description,
        assignee: e.assignee_username,
        attendees: e.attendees.map((a) => a.username).join(";"),
        status: ITEM_STATUS_LABELS[e.status],
      })
    );
  },
};
