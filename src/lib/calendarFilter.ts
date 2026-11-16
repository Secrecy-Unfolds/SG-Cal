// The calendar's people filter (docs/erp-v5-roadmap.md, "Calendar ↔
// Strategy", phase 1). Only people who can see someone else's items get it
// (Admin-level, or anyone with a subordinate); it narrows the items the
// server already allowed (GET /api/events), never widens them. Client-safe
// (no imports).

export type FilterPerson = { id: number; username: string };

// The `?people=` URL value → the picked ids, in order, keeping only people
// the viewer can actually filter by (a stale or hand-edited URL can't add
// anyone). Empty means everyone.
export function parsePeopleParam(value: string | null, allowed: readonly FilterPerson[]): number[] {
  if (!value) return [];
  const allowedIds = new Set(allowed.map((p) => p.id));
  const picked: number[] = [];
  for (const part of value.split(",")) {
    const id = Number(part.trim());
    if (Number.isInteger(id) && allowedIds.has(id) && !picked.includes(id)) picked.push(id);
  }
  return picked;
}

// Same rule as the server's isEventVisibleToViewer (lib/events.ts): a task
// belongs to its assignee, a meeting to its attendees. Nobody picked =
// everything shows.
export function matchesPeopleFilter(
  event: { type: "meeting" | "task"; assignee_id: number | null; attendees: { id: number }[] },
  picked: ReadonlySet<number>
): boolean {
  if (picked.size === 0) return true;
  if (event.type === "meeting") return event.attendees.some((a) => picked.has(a.id));
  return event.assignee_id !== null && picked.has(event.assignee_id);
}
