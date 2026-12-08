// Client-safe types for CSV imports (docs/erp-v6-roadmap.md, "Imports: CSV
// templates and bulk upload"). Scoped 2026-11-22: one /imports page plus an
// Import button on each page; people named by username; a preview first,
// then all rows saved or none; an optional "Update existing records" switch;
// the same permission checks as each form; a history of who imported what.

// How a cell is read:
//   text      as typed (trimmed)
//   integer   a whole number
//   number    a number; "1,200.50" is accepted (Excel's thousands separator)
//   date      YYYY-MM-DD
//   datetime  YYYY-MM-DD HH:MM, Asia/Muscat time
//   boolean   yes/no, true/false or 1/0
//   choice    one of `choices` (any letter case)
//   username  one person's username
//   usernames several usernames separated by ";"
export type ImportColumnType =
  | "text"
  | "integer"
  | "number"
  | "date"
  | "datetime"
  | "boolean"
  | "choice"
  | "username"
  | "usernames";

export type ImportColumn = {
  key: string;
  header: string;
  type: ImportColumnType;
  // "always": every row needs it (the column that finds an existing record
  // is always this). "new": only a row that adds a new record needs it.
  required?: "always" | "new";
  choices?: readonly string[];
  // Shown in the column guide on the Import page.
  note?: string;
};

export type ImportCatalogEntry = {
  key: string;
  label: string;
  group: string;
  description: string;
  columns: ImportColumn[];
  // The column that matches a row to an existing record (e.g. username).
  matchColumn: string;
  // What happens with "Update existing records" on, in a sentence.
  updateNote: string;
  // false: there's nothing to update (e.g. public holidays have no edit),
  // so the page hides the switch. Default true.
  supportsUpdate?: boolean;
  // Whether "Download current records" is offered.
  canExport: boolean;
};

export type ImportProblem = { row: number | null; column: string | null; message: string };

export type ImportRowOutcome = {
  row: number;
  action: "add" | "update" | "unchanged";
  // What the row is, e.g. "ali (Ali Al Balushi)".
  label: string;
  // Update: the columns whose values change.
  changes: string[];
};

// The shape of what a Strategy / Process / Idea import will build (0.5.20,
// the user: "give a preview of the graph before creating it"), drawn with
// the plan pages' own graph. Only the plans, milestones and stages the file
// touches; "isNew" ones don't exist yet and the import would create them.
export type PreviewStep = {
  row: number;
  title: string;
  stepType: "task" | "meeting";
  action: "add" | "update" | "unchanged";
  dueAt: string; // ISO: a task's due time, a meeting's start
  who: string; // assignee, or attendees
};
export type PreviewStage = { key: string; name: string; isNew: boolean; similarTo: string | null; steps: PreviewStep[] };
export type PreviewMilestone = { key: string; name: string; isNew: boolean; similarTo: string | null; stages: PreviewStage[] };
export type PreviewPlan = {
  key: string;
  planType: "strategy" | "process" | "idea";
  name: string;
  isNew: boolean;
  similarTo: string | null;
  milestones: PreviewMilestone[]; // a Strategy's
  steps: PreviewStep[]; // a Process's or Idea's
};
export type ImportPreview = { kind: "plans"; plans: PreviewPlan[] };

// What the preview (and the real import) reports back.
export type ImportOutcome = {
  committed: boolean;
  fileName: string;
  totalRows: number;
  added: number;
  updated: number;
  unchanged: number;
  problems: ImportProblem[];
  // Things that will import but deserve a look first, e.g. a new milestone
  // whose name looks like an existing one (a likely typo). The page asks
  // for a tick before importing when there are any.
  warnings: ImportProblem[];
  // What the import will build, for imports that have a shape to show.
  preview: ImportPreview | null;
  // Capped for the page; the counts above are exact.
  outcomes: ImportRowOutcome[];
  // A file to hand over once, after a real import (e.g. new employees'
  // temporary passwords). Never stored.
  resultFile: { fileName: string; csv: string; note: string } | null;
};

export type ImportHistoryRow = {
  id: number;
  import_type: string;
  file_name: string;
  update_existing: boolean;
  row_count: number;
  added_count: number;
  updated_count: number;
  imported_by_username: string;
  imported_at: string;
};

export const IMPORT_MAX_ROWS = 1000;
// Under Vercel's 4.5 MB request limit.
export const IMPORT_MAX_BYTES = 4 * 1024 * 1024;
