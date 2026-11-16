"use client";

import { ITEM_STATUS_BADGE_CLASS, ITEM_STATUS_LABELS, statusesFor, type ItemStatus } from "@/lib/itemStatus";

// An item's status list (lib/itemStatus.ts — a task's or a meeting's) as a
// row of buttons — the shared form and the calendar's item view. Every
// status of that list shows; the ones this
// person can't pick are disabled with the reason on hover (`deniedTitle`,
// e.g. an assignee can't finish their own task). `choices` empty = they
// can't change it at all: just the current status and `readOnlyNote`.
export default function StatusButtons({
  type,
  value,
  choices,
  onPick,
  deniedTitle,
  readOnlyNote,
  busy = false,
}: {
  type: "meeting" | "task";
  value: ItemStatus;
  choices: readonly ItemStatus[];
  onPick: (status: ItemStatus) => void;
  deniedTitle?: (status: ItemStatus) => string | undefined;
  readOnlyNote?: string;
  busy?: boolean;
}) {
  if (choices.length === 0) {
    return (
      <div className="flex flex-wrap items-center gap-2">
        <span
          className={`inline-block text-[10px] font-semibold uppercase tracking-wide rounded-full px-2 py-0.5 ${ITEM_STATUS_BADGE_CLASS[value]}`}
        >
          {ITEM_STATUS_LABELS[value]}
        </span>
        {readOnlyNote && <span className="text-xs text-black/40 dark:text-white/40">{readOnlyNote}</span>}
      </div>
    );
  }

  return (
    <div className="flex flex-wrap gap-1.5" role="group" aria-label="Status">
      {statusesFor(type).map((s) => {
        const allowed = choices.includes(s);
        return (
          <span key={s} className="btn-glow inline-block">
            <button
              type="button"
              disabled={!allowed || busy}
              aria-pressed={value === s}
              title={allowed ? undefined : deniedTitle?.(s)}
              onClick={() => onPick(s)}
              className={`btn-skew px-3 py-1 text-xs font-medium border transition-colors ${
                value === s
                  ? "bg-accent text-ink border-accent"
                  : "border-black/10 dark:border-white/10 text-black/60 dark:text-white/60 hover:bg-black/[0.03] dark:hover:bg-white/5"
              } ${!allowed ? "opacity-40 cursor-not-allowed" : ""}`}
            >
              {ITEM_STATUS_LABELS[s]}
            </button>
          </span>
        );
      })}
    </div>
  );
}
