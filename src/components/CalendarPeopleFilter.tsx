"use client";

import { useMemo, useState } from "react";
import SegmentedToggle from "@/components/plans/SegmentedToggle";
import type { FilterPerson } from "@/lib/calendarFilter";

type Mode = "all" | "me" | "some";

// The calendar's people filter (lib/calendarFilter.ts): Everyone / Only me,
// or any mix picked by search, shown as removable chips — the same search
// and chip pattern EventModal's attendee picker uses.
export default function CalendarPeopleFilter({
  people,
  selfId,
  picked,
  onChange,
}: {
  people: FilterPerson[];
  selfId: number;
  picked: number[];
  onChange: (ids: number[]) => void;
}) {
  const [query, setQuery] = useState("");

  const mode: Mode = picked.length === 0 ? "all" : picked.length === 1 && picked[0] === selfId ? "me" : "some";
  const byId = useMemo(() => new Map(people.map((p) => [p.id, p])), [people]);

  const suggestions = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    return people.filter((p) => !picked.includes(p.id) && p.username.toLowerCase().includes(q)).slice(0, 8);
  }, [people, picked, query]);

  const options: { value: Mode; label: string }[] = [
    { value: "all", label: "Everyone" },
    { value: "me", label: "Only me" },
  ];
  if (mode === "some") options.push({ value: "some", label: `${picked.length} picked` });

  function pick(id: number) {
    onChange([...picked, id]);
    setQuery("");
  }

  return (
    <div className="flex flex-wrap items-center gap-2 mb-4">
      <span className="font-mono text-[11px] font-semibold uppercase tracking-[0.15em] text-accent">{"// "}People</span>
      <SegmentedToggle<Mode>
        options={options}
        value={mode}
        onChange={(m) => {
          if (m === "all") onChange([]);
          else if (m === "me") onChange([selfId]);
        }}
      />
      {mode === "some" &&
        picked.map((id) => (
          <span
            key={id}
            className="inline-flex items-center gap-1.5 rounded-full bg-accent/10 dark:bg-accent/20 text-accent dark:text-blue-300 text-xs font-medium pl-2.5 pr-1.5 py-1"
          >
            {byId.get(id)?.username ?? "Unknown"}
            {id === selfId && <span className="text-accent/60 dark:text-blue-300/60">(you)</span>}
            <button
              type="button"
              onClick={() => onChange(picked.filter((p) => p !== id))}
              aria-label={`Stop showing ${byId.get(id)?.username ?? "this person"}`}
              className="text-accent/60 hover:text-red-600 dark:text-blue-300/60 dark:hover:text-red-400"
            >
              ✕
            </button>
          </span>
        ))}
      <div className="relative w-full sm:w-56">
        <input
          className="w-full rounded-lg border border-black/10 dark:border-white/10 bg-transparent px-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-accent"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Escape") setQuery("");
            if (e.key === "Enter" && suggestions[0]) {
              e.preventDefault();
              pick(suggestions[0].id);
            }
          }}
          placeholder="Show someone's items..."
          aria-label="Search people to show"
        />
        {query.trim() && (
          <div className="absolute z-10 mt-1 w-full rounded-lg border border-black/10 dark:border-white/10 bg-white dark:bg-neutral-900 shadow-lg max-h-48 overflow-y-auto">
            {suggestions.length > 0 ? (
              suggestions.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => pick(p.id)}
                  className="block w-full text-left px-3 py-2 text-sm hover:bg-black/[0.03] dark:hover:bg-white/5"
                >
                  {p.username}
                  {p.id === selfId && <span className="text-black/40 dark:text-white/40"> (you)</span>}
                </button>
              ))
            ) : (
              <div className="px-3 py-2 text-sm text-black/40 dark:text-white/40">No one you can see matches</div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
