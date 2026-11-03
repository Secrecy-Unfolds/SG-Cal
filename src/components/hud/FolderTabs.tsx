"use client";

import { useId } from "react";
import * as m from "motion/react-m";
import { SLIDE } from "@/lib/motion";

export default function FolderTabs<T extends string>({
  tabs,
  active,
  onChange,
}: {
  tabs: { key: T; label: string }[];
  active: T;
  onChange: (key: T) => void;
}) {
  // The accent block behind the active tab is one shared element that
  // slides to whichever tab is picked (Motion layoutId); the id keeps two
  // tab bars on one page from sliding into each other.
  const highlightId = useId();

  return (
    <div className="flex items-end border-b-2 border-black/10 dark:border-white/10 mb-4 overflow-x-auto">
      {tabs.map((t) => {
        const isActive = t.key === active;
        return (
          <button
            key={t.key}
            type="button"
            onClick={() => onChange(t.key)}
            className={`relative shrink-0 whitespace-nowrap px-4 sm:px-6 pt-2 font-mono text-xs font-semibold uppercase tracking-wide transition-all ${
              isActive
                ? "z-10 -mb-[2px] text-ink pb-[calc(0.5rem+2px)]"
                : "translate-y-[3px] bg-black/5 dark:bg-white/5 text-black/50 dark:text-white/50 pb-2"
            }`}
          >
            {isActive && (
              <m.span aria-hidden="true" layoutId={`folder-tab-${highlightId}`} transition={SLIDE} className="absolute inset-0 bg-accent" />
            )}
            <span className="relative">{t.label}</span>
          </button>
        );
      })}
    </div>
  );
}
