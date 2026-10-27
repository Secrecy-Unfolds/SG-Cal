"use client";

import { useEffect, useRef } from "react";
import { alignToSweep, sweepPhase } from "@/components/hud/radarSweep";
import type { RadarContact } from "@/lib/radar";

// Ambient HUD backdrop — a faint radar scope sitting behind page content.
// Positioned fixed + very low z-index, so the sidebar/topbar's own opaque
// backgrounds naturally mask it there without any width/offset math, and
// opaque cards in the page content mask it too; it only ever shows through
// in the whitespace/gaps of a page. `contacts` renders one dot per
// employee checked in today, placed by hierarchy (lib/radarLayout.ts), each
// lighting up as the sweep passes over it and fading until the next pass
// (radarSweep.ts keeps the two in step).
// `prominent` turns up the scope's opacity for the rare page that has
// nothing else competing for attention (the 404/error pages) — everywhere
// else (AppShell) stays at the default faint-texture level.

// The scope itself — rings, crosshair and sweep — oversized (130vmax) so it
// reads as a backdrop rather than a framed circle. Shared with the Radar
// page (RadarScreen.tsx), which is this same radar minus the page around it.
export function RadarScope({ prominent = false }: { prominent?: boolean }) {
  return (
    <div className="absolute left-1/2 top-1/2 h-[130vmax] w-[130vmax] -translate-x-1/2 -translate-y-1/2">
      {/* Scope (rings/crosshair/sweep) stays very faint — pure ambient texture — unless `prominent`. */}
      <div className={`absolute inset-0 ${prominent ? "opacity-[0.3] dark:opacity-[0.45]" : "opacity-[0.08] dark:opacity-[0.14]"}`}>
        <div className="absolute inset-0 rounded-full border border-radar" />
        <div className="absolute inset-[12.5%] rounded-full border border-radar" />
        <div className="absolute inset-[25%] rounded-full border border-radar" />
        <div className="absolute inset-[37.5%] rounded-full border border-radar" />
        <div className="absolute left-1/2 top-0 bottom-0 w-px -translate-x-1/2 bg-radar" />
        <div className="absolute top-1/2 left-0 right-0 h-px -translate-y-1/2 bg-radar" />
        <div data-sweep-phase="0" className="radar-sweep absolute inset-0 rounded-full" />
      </div>
    </div>
  );
}

// Where the dots go: sized to the screen rather than the oversized scope,
// sharing its centre — so every dot stays on screen and the sweep still
// crosses each one at its own angle. A contact at (x, y) sits at
// left 50 + 50x %, top 50 + 50y % of this layer.
export const RADAR_DOT_LAYER = "absolute left-1/2 top-1/2 h-[92vmin] w-[92vmin] -translate-x-1/2 -translate-y-1/2";

export default function RadarBackground({
  contacts = [],
  prominent = false,
}: {
  contacts?: RadarContact[];
  prominent?: boolean;
}) {
  const rootRef = useRef<HTMLDivElement>(null);
  const dots = contacts.map((c) => {
    const left = 50 + c.x * 50;
    const top = 50 + c.y * 50;
    return { key: c.id, left, top, phase: sweepPhase(left, top) };
  });

  // Re-align whenever the set of dots changes: a newly mounted dot's
  // animation starts from 0, out of step until this runs.
  const dotsKey = contacts.map((c) => c.id).join(",");
  useEffect(() => {
    if (rootRef.current) alignToSweep(rootRef.current);
  }, [dotsKey]);

  return (
    <div ref={rootRef} aria-hidden="true" className="pointer-events-none fixed inset-0 -z-10 overflow-hidden">
      <RadarScope prominent={prominent} />

      {/* Blips ("contacts") sit above the faint scope, with their own
          opacity, so they actually read as detected points. */}
      <div className={RADAR_DOT_LAYER}>
        {dots.map((d) => (
          <span
            key={d.key}
            data-sweep-phase={d.phase}
            className="radar-blip absolute h-2 w-2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-radar"
            style={{ left: `${d.left}%`, top: `${d.top}%` }}
          />
        ))}
      </div>
    </div>
  );
}
