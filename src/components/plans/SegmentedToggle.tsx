"use client";

import { useId } from "react";
import * as m from "motion/react-m";
import { SLIDE } from "@/lib/motion";

// Small pill-style segmented control — the same look the List/Graph toggle
// on a plan's detail page already used, factored out so the graph-depth
// pickers (Milestones / + Stages / + Steps) reuse it.
// The accent parallelogram is one shared element that slides to the picked
// option (Motion layoutId). It carries the .btn-skew cut itself, not the
// buttons: a clip-path on the button would hide the highlight everywhere
// outside that button while it slides in.
export default function SegmentedToggle<T extends string>({
  options,
  value,
  onChange,
  className = "",
}: {
  options: { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
  className?: string;
}) {
  const highlightId = useId();

  return (
    <div className={`flex rounded-lg border border-black/10 dark:border-white/10 p-1 text-sm w-fit ${className}`}>
      {options.map((opt) => {
        const isActive = value === opt.value;
        return (
          <button
            key={opt.value}
            type="button"
            onClick={() => onChange(opt.value)}
            className={`relative px-3 py-1 font-medium transition-colors ${
              isActive ? "text-ink" : "text-black/50 dark:text-white/50"
            }`}
          >
            {isActive && (
              <m.span aria-hidden="true" layoutId={`segment-${highlightId}`} transition={SLIDE} className="absolute inset-0 btn-skew bg-accent" />
            )}
            <span className="relative">{opt.label}</span>
          </button>
        );
      })}
    </div>
  );
}
