// Client-safe deliverable types/helpers — no server-only imports (mirrors
// events.ts's split into eventDisplay.ts). lib/planDeliverables.ts
// re-exports everything here and adds the `query`-based (pg-dependent)
// CRUD functions — client components must import from THIS file, not
// planDeliverables.ts, or they'll pull `pg` into the browser bundle.

export type DeliverableKind = "text" | "image" | "pdf";

export function isDeliverableKind(value: unknown): value is DeliverableKind {
  return value === "text" || value === "image" || value === "pdf";
}

export type DeliverableFileRow = {
  id: number;
  deliverable_def_id: number;
  version_number: number;
  // Always "" (0.5.37): the storage address never leaves the server — link
  // with fileHref("deliverable", id) from lib/storedFiles.ts instead.
  blob_url: string;
  file_name: string;
  mime_type: string;
  size_bytes: number | null;
  uploaded_by: number | null;
  uploaded_by_username: string | null;
  uploaded_at: Date;
};

// Since 0.4.74 a deliverable belongs to the calendar item (event), so a
// plain Calendar task can have one too, not only a Strategy step.
export type DeliverableDefRow = {
  id: number;
  event_id: number;
  kind: DeliverableKind;
  label: string;
  sort_order: number;
  text_value: string | null;
  filled_by: number | null;
  filled_by_username: string | null;
  filled_at: Date | null;
  created_at: Date;
  // Newest version first — files[0] is "current".
  files: DeliverableFileRow[];
};

// A deliverable def is satisfied once it has real content: a non-empty
// text answer, or at least one uploaded file version.
export function isDeliverableDefFilled(def: Pick<DeliverableDefRow, "kind" | "text_value" | "files">): boolean {
  if (def.kind === "text") return !!def.text_value && def.text_value.trim().length > 0;
  return def.files.length > 0;
}

// The deliverable part of the Done gate, the same for a Strategy step and a
// plain Calendar item. Nothing required → nothing to wait for. A meeting's
// deliverable is its Minutes of Meeting (only `discussion` is required);
// any defs it also has are optional attachments. A task needs every def
// filled — a task marked as requiring a deliverable but with no defs
// defined passes (an authoring gap, not a real workflow state).
export function isDeliverableGateSatisfied(item: {
  type: "meeting" | "task";
  requires_deliverable: boolean;
  deliverable_defs: Pick<DeliverableDefRow, "kind" | "text_value" | "files">[];
  minutes_of_meeting: { discussion: string } | null;
}): boolean {
  if (!item.requires_deliverable) return true;
  if (item.type === "meeting") return !!item.minutes_of_meeting && item.minutes_of_meeting.discussion.trim().length > 0;
  return item.deliverable_defs.every((def) => isDeliverableDefFilled(def));
}
