"use client";

import { useState } from "react";
import type { DeliverableDefRow, DeliverableKind } from "@/lib/planDeliverablesDisplay";

export type NewDeliverableDef = { kind: DeliverableKind; label: string };

// What Done waits for, in a create/edit form — shared by a Strategy step's
// form and the calendar's meeting/task form (0.4.74), so both ask the same
// way. A task: its deliverables (text, image or PDF placeholders, filled
// in later by the assignee). A meeting: its Minutes of Meeting; any
// placeholders on a meeting are optional attachments.
export default function DeliverableRequirementEditor({
  type,
  requiresDeliverable,
  onRequiresDeliverableChange,
  existingDefs,
  newDefs,
  onNewDefsChange,
}: {
  type: "meeting" | "task";
  requiresDeliverable: boolean;
  onRequiresDeliverableChange: (value: boolean) => void;
  existingDefs: Pick<DeliverableDefRow, "id" | "kind" | "label">[];
  newDefs: NewDeliverableDef[];
  onNewDefsChange: (defs: NewDeliverableDef[]) => void;
}) {
  const [defKind, setDefKind] = useState<DeliverableKind>("text");
  const [defLabel, setDefLabel] = useState("");
  const isTask = type === "task";

  function addDef() {
    if (!defLabel.trim()) return;
    onNewDefsChange([...newDefs, { kind: defKind, label: defLabel.trim() }]);
    setDefLabel("");
  }

  return (
    <div className="space-y-2 rounded-lg border border-black/10 dark:border-white/10 p-3">
      <label className="flex items-center gap-2 text-sm cursor-pointer">
        <input type="checkbox" checked={requiresDeliverable} onChange={(e) => onRequiresDeliverableChange(e.target.checked)} />
        {isTask ? "Requires a deliverable to mark Done" : "Minutes of Meeting must be filled to mark Done"}
      </label>
      <p className="text-xs text-black/40 dark:text-white/40">
        {isTask
          ? "A text answer, image, or PDF known only after this happens — add one placeholder per thing needed."
          : "Filling in Minutes of Meeting satisfies this — a text/image/PDF placeholder here is optional and additional."}
      </p>

      {existingDefs.length > 0 && (
        <ul className="text-xs text-black/50 dark:text-white/50 space-y-0.5">
          {existingDefs.map((d) => (
            <li key={d.id}>
              • {d.label} <span className="text-black/30 dark:text-white/30">({d.kind})</span>
            </li>
          ))}
        </ul>
      )}
      {newDefs.length > 0 && (
        <ul className="text-xs space-y-0.5">
          {newDefs.map((d, i) => (
            <li key={i} className="flex items-center justify-between">
              <span>
                • {d.label} <span className="text-black/30 dark:text-white/30">({d.kind})</span>
              </span>
              <button
                type="button"
                onClick={() => onNewDefsChange(newDefs.filter((_, j) => j !== i))}
                className="text-red-600 dark:text-red-400 text-xs"
              >
                Remove
              </button>
            </li>
          ))}
        </ul>
      )}

      <div className="flex gap-1.5">
        <select
          className="rounded-lg border border-black/10 dark:border-white/10 bg-transparent px-2 py-1.5 text-xs [color-scheme:light] dark:[color-scheme:dark]"
          value={defKind}
          onChange={(e) => setDefKind(e.target.value as DeliverableKind)}
          aria-label="Deliverable type"
        >
          <option className="bg-white text-ink dark:bg-neutral-900 dark:text-neutral-100" value="text">
            Text
          </option>
          <option className="bg-white text-ink dark:bg-neutral-900 dark:text-neutral-100" value="image">
            Image
          </option>
          <option className="bg-white text-ink dark:bg-neutral-900 dark:text-neutral-100" value="pdf">
            PDF
          </option>
        </select>
        <input
          className="flex-1 rounded-lg border border-black/10 dark:border-white/10 bg-transparent px-2 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-accent"
          placeholder="Placeholder label, e.g. 'Signed contract'"
          value={defLabel}
          onChange={(e) => setDefLabel(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              addDef();
            }
          }}
          aria-label="Deliverable label"
        />
        <button
          type="button"
          onClick={addDef}
          className="rounded-lg border border-black/10 dark:border-white/10 px-2.5 py-1.5 text-xs hover:bg-black/[0.03] dark:hover:bg-white/5"
        >
          + Add
        </button>
      </div>
    </div>
  );
}
