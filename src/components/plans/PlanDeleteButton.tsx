"use client";

import { useState } from "react";
import { AnimatePresence } from "motion/react";
import PlanDeleteDialog from "@/components/plans/PlanDeleteDialog";
import { planDeleteTitle, type PlanDeleteTarget } from "@/lib/planDisplay";

// Delete a plan (process / strategy / idea / stage) or a milestone without
// opening its Edit dialog (0.5.110). Opens PlanDeleteDialog, which asks for
// the name and the number of steps first (0.5.112). Admin-level on the
// server; callers only render this for Admin-level viewers. "card" is the
// small one on a Plans & Strategy list card, "header" sits with a page's
// Edit button.
export default function PlanDeleteButton({
  id,
  target,
  onDeleted,
  variant = "header",
}: {
  id: number;
  target: PlanDeleteTarget;
  onDeleted: () => void;
  variant?: "header" | "card";
}) {
  const [open, setOpen] = useState(false);

  const button =
    variant === "card" ? (
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label={`${planDeleteTitle(target)} ${target.name}`}
        className="text-xs text-red-600 dark:text-red-400 px-2 py-1 rounded-md hover:bg-red-50 dark:hover:bg-red-950/40"
      >
        Delete
      </button>
    ) : (
      <span className="btn-glow-red inline-block">
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="btn-skew border border-red-200 dark:border-red-900 text-red-600 dark:text-red-400 px-4 py-2 text-sm"
        >
          Delete
        </button>
      </span>
    );

  return (
    <>
      {button}
      <AnimatePresence>
        {open && (
          <PlanDeleteDialog
            id={id}
            target={target}
            onCancel={() => setOpen(false)}
            onDeleted={() => {
              setOpen(false);
              onDeleted();
            }}
          />
        )}
      </AnimatePresence>
    </>
  );
}
