"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { usePathname, useSearchParams } from "next/navigation";

// A navigation faster than this never shows the bar — it would only flash.
const SHOW_AFTER_MS = 120;
// One that never lands (the request failed, the link led nowhere new)
// mustn't leave the bar up for good.
const GIVE_UP_MS = 15000;

type Phase = "idle" | "start" | "creep" | "done";

// The thin scan bar across the top while the next page is on its way
// (docs/erp-v5-roadmap.md, "Motion", phases 2 and 6). Two things start it:
// - a click on an in-app link. Next's <Link> has no navigation events, so
//   that one finishes when the URL changes, which is also the moment a
//   page's loading.tsx skeleton appears, so the two never overlap;
// - `busy`: AppShell's transition, held by every useAppRouter refresh() or
//   push() (a list reloading after a save, a push after a delete) until the
//   new server render is in.
// It runs while either is pending.
// Deliberately CSS transitions (.hud-navbar in globals.css), not Motion:
// a Motion animate() here, in the always-mounted shell, put Motion's whole
// animation engine — and with it the lazily-loaded feature chunk — on
// every page's first load. A CSS transition also picks up from wherever
// the bar is when the next phase arrives, which is all this needs.
export default function NavProgress({ busy = false }: { busy?: boolean }) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [phase, setPhase] = useState<Phase>("idle");
  const barRef = useRef<HTMLDivElement>(null);
  const timers = useRef({ show: 0, giveUp: 0, idle: 0 });
  // What's pending, and whether the bar is in a run for it.
  const linkPending = useRef(false);
  const busyPending = useRef(false);
  const running = useRef(false);

  // Start a run when something becomes pending, finish it when nothing is.
  // Only refs and setPhase inside, so it never changes.
  const sync = useCallback(() => {
    const t = timers.current;
    const pending = linkPending.current || busyPending.current;
    if (pending && !running.current) {
      running.current = true;
      window.clearTimeout(t.idle);
      t.show = window.setTimeout(() => setPhase("start"), SHOW_AFTER_MS);
      t.giveUp = window.setTimeout(() => {
        // Give up on both; a later change of `busy` starts afresh.
        linkPending.current = false;
        busyPending.current = false;
        running.current = false;
        setPhase((p) => (p === "idle" ? p : "done"));
      }, GIVE_UP_MS);
    } else if (!pending && running.current) {
      running.current = false;
      window.clearTimeout(t.show);
      window.clearTimeout(t.giveUp);
      setPhase((p) => (p === "idle" ? p : "done"));
    }
  }, []);

  useEffect(() => {
    const t = timers.current;

    function onClick(e: MouseEvent) {
      if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const link = (e.target as Element | null)?.closest?.("a[href]");
      if (!(link instanceof HTMLAnchorElement)) return;
      if ((link.target && link.target !== "_self") || link.hasAttribute("download")) return;
      const url = new URL(link.href, window.location.href);
      if (url.origin !== window.location.origin) return;
      // Same page (incl. a #hash on it): nothing will load.
      if (url.pathname === window.location.pathname && url.search === window.location.search) return;
      linkPending.current = true;
      sync();
    }

    document.addEventListener("click", onClick, true);
    return () => {
      document.removeEventListener("click", onClick, true);
      window.clearTimeout(t.show);
      window.clearTimeout(t.giveUp);
      window.clearTimeout(t.idle);
    };
  }, [sync]);

  // The URL changed: a pending link click has landed.
  useEffect(() => {
    linkPending.current = false;
    sync();
  }, [pathname, searchParams, sync]);

  useEffect(() => {
    busyPending.current = busy;
    sync();
  }, [busy, sync]);

  useEffect(() => {
    const t = timers.current;
    if (phase === "start") {
      // Let the browser take the start position first, so the creep is a
      // transition from it rather than a jump.
      barRef.current?.getBoundingClientRect();
      setPhase("creep");
    } else if (phase === "done") {
      // Normally transitionend gets here first; this covers a hidden tab,
      // where transitions don't run.
      t.idle = window.setTimeout(() => setPhase("idle"), 600);
    }
  }, [phase]);

  return (
    <div
      ref={barRef}
      aria-hidden="true"
      data-phase={phase}
      onTransitionEnd={(e) => {
        if (phase === "done" && e.propertyName === "opacity") setPhase("idle");
      }}
      className="hud-navbar pointer-events-none fixed inset-x-0 top-0 z-[70] h-0.5 bg-accent"
    >
      <span className="absolute right-0 top-1/2 h-[3px] w-20 -translate-y-1/2 rounded-full bg-accent shadow-[0_0_10px_2px_rgb(var(--accent-rgb)/0.7)]" />
    </div>
  );
}
