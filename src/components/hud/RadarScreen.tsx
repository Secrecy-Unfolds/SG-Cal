"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { User } from "lucide-react";
import { useCloseOnEscape } from "@/components/useCloseOnEscape";
import { SWEEP_MS, alignToSweep, sweepPhase } from "@/components/hud/radarSweep";
import { RADAR_DOT_LAYER, RadarScope } from "@/components/hud/RadarBackground";
import type { RadarPerson } from "@/lib/radar";

const LABEL_GAP = 6; // px between a dot and its name

// A name sits above its dot unless that would overlap a name already
// placed — then below, right, then left (first that's clear; above if none
// is). Names are placed centre-outwards, so leaders get first pick. Done on
// the DOM after layout, since it needs each name's rendered width.
function placeLabels(root: HTMLElement) {
  const placed: { left: number; top: number; right: number; bottom: number }[] = [];
  root.querySelectorAll<HTMLElement>("[data-radar-label]").forEach((label) => {
    const at = label.parentElement!.getBoundingClientRect(); // the 0×0 point at the dot
    const w = label.offsetWidth;
    const h = label.offsetHeight;
    const candidates = [
      { x: -w / 2, y: -LABEL_GAP - h }, // above
      { x: -w / 2, y: LABEL_GAP }, // below
      { x: LABEL_GAP + 2, y: -h / 2 }, // right
      { x: -LABEL_GAP - 2 - w, y: -h / 2 }, // left
    ];
    const rectOf = (c: { x: number; y: number }) => ({
      left: at.left + c.x,
      top: at.top + c.y,
      right: at.left + c.x + w,
      bottom: at.top + c.y + h,
    });
    const chosen =
      candidates.find((c) => {
        const r = rectOf(c);
        return !placed.some((p) => r.left < p.right + 4 && r.right > p.left - 4 && r.top < p.bottom + 1 && r.bottom > p.top - 1);
      }) ?? candidates[0];
    label.style.transform = `translate(${chosen.x}px, ${chosen.y}px)`;
    placed.push(rectOf(chosen));
  });
}

// Hovering a dot (or its name): who it is and when they checked in. Opens
// towards the scope's centre — to the right of a dot on the left half, and
// so on — so it never runs off screen.
function ContactCard({ person }: { person: RadarPerson }) {
  const structure = [
    ["Department", person.department],
    ["Project", person.project],
    ["Team", person.team],
  ].filter((row): row is [string, string] => !!row[1]);
  return (
    <div
      className="pointer-events-none absolute z-10 w-60 rounded-xl border border-black/10 dark:border-white/10 bg-white dark:bg-neutral-900 shadow-lg p-3 text-xs"
      style={{
        left: `${50 + person.x * 50}%`,
        top: `${50 + person.y * 50}%`,
        transform: `translate(${person.x > 0 ? "calc(-100% - 14px)" : "14px"}, ${person.y > 0 ? "calc(-100% + 8px)" : "-8px"})`,
      }}
    >
      <div className="flex items-center gap-2.5">
        <div className="h-8 w-8 rounded-full overflow-hidden bg-black/5 dark:bg-white/10 flex items-center justify-center shrink-0">
          {person.pictureUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={person.pictureUrl} alt="" className="h-full w-full object-cover" />
          ) : (
            <User size={18} className="text-black/30 dark:text-white/30" />
          )}
        </div>
        <div className="min-w-0">
          <div className="font-medium text-sm truncate">{person.name}</div>
          <div className="text-black/50 dark:text-white/50 truncate">{person.jobTitle || `@${person.username}`}</div>
        </div>
      </div>
      {structure.length > 0 && (
        <dl className="mt-2.5 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
          {structure.map(([label, value]) => (
            <div key={label} className="contents">
              <dt className="text-black/40 dark:text-white/40">{label}</dt>
              <dd className="truncate">{value}</dd>
            </div>
          ))}
        </dl>
      )}
      <div className="mt-2.5 pt-2.5 border-t border-black/5 dark:border-white/10 flex justify-between font-mono">
        <span>
          <span className="text-black/40 dark:text-white/40">In </span>
          {person.checkIn}
        </span>
        <span>
          <span className="text-black/40 dark:text-white/40">Out </span>
          {person.checkOut ?? "—"}
        </span>
      </div>
    </div>
  );
}

// The full-screen Radar page (app/radar): the same radar as behind every
// page (RadarBackground's RadarScope and dot layer, same faintness), minus
// the page around it, with every checked-in person's name above their dot. Dots
// and names light up as the sweep crosses them (radarSweep.ts) and fade to
// faint between passes; hovering one holds it lit and shows ContactCard.
// Live — refreshed each time the sweep passes 12 o'clock. Esc goes back to wherever the viewer came from, or the Dashboard if this
// tab was opened straight onto the radar.
export default function RadarScreen({ people }: { people: RadarPerson[] }) {
  const router = useRouter();
  const rootRef = useRef<HTMLElement>(null);
  const [hoveredId, setHoveredId] = useState<number | null>(null);
  const hovered = people.find((p) => p.id === hoveredId) ?? null;

  // Reached by an in-app link (the document first loaded on another page),
  // or by a full page load from another page of this app: go back to it.
  // Opened straight onto the radar (a new tab, a typed URL): the previous
  // history entry isn't an app page — a blank tab, another site — so go to
  // the Dashboard instead. `history.length` can't tell these apart: a new
  // tab's own blank page already counts as one entry.
  const goBack = useCallback(() => {
    const nav = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming | undefined;
    const loadedHere = !nav || new URL(nav.name).pathname === "/radar";
    const fromThisApp = document.referrer.startsWith(window.location.origin);
    if (!loadedHere || fromThisApp) router.back();
    else router.push("/");
  }, [router]);
  useCloseOnEscape(goBack);

  // Live: re-fetch who's checked in every time the sweep reaches 12 o'clock
  // (once a turn, SWEEP_MS), so a new check-in appears, a check-out shows on
  // the card, and midnight rolls over to the new day's people. Re-run on the
  // server via router.refresh() — page.tsx's own gate and query, no extra
  // API route; dots already showing keep their animations (stable keys).
  // Skipped while the tab is hidden, or while the previous refresh hasn't
  // come back yet (a new `people` prop marks it done) — unless that was
  // several turns ago, so one lost request can't stop it for good.
  const refreshStartedAt = useRef<number | null>(null);
  useEffect(() => {
    refreshStartedAt.current = null;
  }, [people]);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const atNextTop = () => {
      timer = setTimeout(() => {
        const started = refreshStartedAt.current;
        if (document.visibilityState === "visible" && (started === null || Date.now() - started > 4 * SWEEP_MS)) {
          refreshStartedAt.current = Date.now();
          router.refresh();
        }
        atNextTop();
      }, SWEEP_MS - (Date.now() % SWEEP_MS));
    };
    atNextTop();
    return () => clearTimeout(timer);
  }, [router]);

  const ordered = [...people].sort((a, b) => Math.hypot(a.x, a.y) - Math.hypot(b.x, b.y));
  const peopleKey = ordered.map((p) => p.id).join(",");
  useEffect(() => {
    if (rootRef.current) alignToSweep(rootRef.current);
  }, [peopleKey]);

  // Re-placed when the scope resizes with the window, once the mono font has
  // loaded (it changes every name's width), and when a refresh brings a new
  // person, name or position.
  const labelsKey = ordered.map((p) => `${p.id}:${p.name}:${p.x}:${p.y}`).join(",");
  useLayoutEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const place = () => placeLabels(root);
    place();
    document.fonts?.ready.then(place);
    window.addEventListener("resize", place);
    return () => window.removeEventListener("resize", place);
  }, [labelsKey]);

  return (
    <main ref={rootRef} aria-label="Radar" className="fixed inset-0 overflow-hidden">
      <div aria-hidden="true" className="pointer-events-none">
        <RadarScope />
      </div>

      <div className={RADAR_DOT_LAYER}>
        {ordered.map((p) => {
          const left = 50 + p.x * 50;
          const top = 50 + p.y * 50;
          const phase = sweepPhase(left, top);
          // Held at full brightness while hovered (!important beats the
          // running animation's opacity).
          const lit = p.id === hoveredId ? "!opacity-100" : "";
          const hover = { onMouseEnter: () => setHoveredId(p.id), onMouseLeave: () => setHoveredId(null) };
          return (
            <div key={p.id} className="absolute" style={{ left: `${left}%`, top: `${top}%` }}>
              <span data-sweep-phase={phase} className={`radar-blip absolute left-0 top-0 h-2 w-2 rounded-full bg-radar ${lit}`} />
              {/* A bigger hit area than the 8px dot itself. */}
              <span {...hover} className="absolute -left-2.5 -top-2.5 h-5 w-5 rounded-full cursor-default" />
              {/* Above the dot until placeLabels() runs. */}
              <span
                {...hover}
                data-radar-label
                data-sweep-phase={phase}
                className={`radar-label absolute left-0 top-0 whitespace-nowrap font-mono text-[10px] leading-none text-neutral-700 dark:text-radar cursor-default ${lit}`}
                style={{ transform: `translate(-50%, calc(-100% - ${LABEL_GAP}px))` }}
              >
                {p.name}
              </span>
            </div>
          );
        })}

        {hovered && <ContactCard person={hovered} />}
      </div>
    </main>
  );
}
