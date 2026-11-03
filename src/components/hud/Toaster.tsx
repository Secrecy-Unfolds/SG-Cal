"use client";

import { forwardRef, useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { AnimatePresence } from "motion/react";
import * as m from "motion/react-m";
import { Check, Minus, X } from "lucide-react";
import { SLIDE, TOAST } from "@/lib/motion";
import { dismissToast, getServerToasts, getToasts, subscribeToasts, type Toast } from "@/lib/toast";

// How long a toast stays up, not counting time spent paused.
const SHOW_MS = 3500;

function subscribeVisibility(onChange: () => void) {
  document.addEventListener("visibilitychange", onChange);
  return () => document.removeEventListener("visibilitychange", onChange);
}

// The confirmations from lib/toast.ts (docs/erp-v5-roadmap.md, "Motion",
// phase 6), mounted once in AppShell. Bottom-right, full width along the
// bottom on phones; above modals (z-50/60) and VersionCorner (z-40),
// below NavProgress (z-70). Newest at the bottom, max three (the store
// drops the oldest). A hovered or focused toast pauses every timer, and
// so does a hidden tab, so a confirmation isn't missed.
export default function Toaster() {
  const toasts = useSyncExternalStore(subscribeToasts, getToasts, getServerToasts);
  const visible = useSyncExternalStore(
    subscribeVisibility,
    () => document.visibilityState === "visible",
    () => true
  );
  // How many cards are hovered or focused right now. Counted per card, and
  // released when a card unmounts, because a card dismissed under the
  // pointer never gets its mouseleave/blur — a single flag on the stack
  // would then stay stuck and freeze every later toast.
  const [holds, setHolds] = useState(0);
  const hold = useCallback((delta: number) => setHolds((h) => h + delta), []);
  const paused = holds > 0 || !visible;

  return (
    <div
      role="status"
      aria-live="polite"
      className="pointer-events-none fixed inset-x-4 bottom-4 z-[65] flex flex-col gap-2 sm:inset-x-auto sm:bottom-6 sm:right-6 sm:w-80"
    >
      {/* popLayout: a toast on its way out leaves the flow at once, so the
          others slide into its place while it fades. */}
      <AnimatePresence mode="popLayout">
        {toasts.map((t) => (
          <ToastCard key={t.id} toast={t} paused={paused} onHold={hold} />
        ))}
      </AnimatePresence>
    </div>
  );
}

type ToastCardProps = { toast: Toast; paused: boolean; onHold: (delta: number) => void };

// forwardRef: AnimatePresence's popLayout hands each direct child a ref to
// measure it and lift it out of the flow on exit; without it (a plain
// function component) the ref is dropped, React warns, and the closing
// toast holds its slot until it has faded instead of letting the rest
// slide over.
const ToastCard = forwardRef<HTMLDivElement, ToastCardProps>(function ToastCard({ toast, paused, onHold }, ref) {
  const remaining = useRef(SHOW_MS);
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const engaged = hovered || focused;

  useEffect(() => {
    if (!engaged) return;
    onHold(1);
    return () => onHold(-1);
  }, [engaged, onHold]);

  useEffect(() => {
    if (paused) return;
    const startedAt = Date.now();
    const timer = window.setTimeout(() => dismissToast(toast.id), remaining.current);
    return () => {
      window.clearTimeout(timer);
      remaining.current -= Date.now() - startedAt;
    };
  }, [paused, toast.id]);

  const success = toast.tone === "success";

  return (
    <m.div
      ref={ref}
      layout
      initial={TOAST.initial}
      animate={TOAST.animate}
      exit={TOAST.exit}
      transition={SLIDE}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onFocus={() => setFocused(true)}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setFocused(false);
      }}
      className="pointer-events-auto relative flex items-start gap-3 overflow-hidden rounded-xl border border-black/10 dark:border-white/10 bg-white dark:bg-neutral-900 py-3 pl-4 pr-2 shadow-lg"
    >
      <span
        aria-hidden="true"
        className={`absolute inset-y-0 left-0 w-0.5 ${success ? "bg-accent" : "bg-black/20 dark:bg-white/25"}`}
      />
      <span
        aria-hidden="true"
        className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full ${
          success ? "bg-accent/15 text-accent" : "bg-black/5 dark:bg-white/10 text-black/50 dark:text-white/60"
        }`}
      >
        {success ? <Check size={12} strokeWidth={3} /> : <Minus size={12} strokeWidth={3} />}
      </span>
      <div className="min-w-0 flex-1">
        <p
          aria-hidden="true"
          className={`font-mono text-[10px] font-semibold uppercase tracking-[0.2em] ${
            success ? "text-accent" : "text-black/40 dark:text-white/45"
          }`}
        >
          {"// "}
          {success ? "Confirmed" : "Logged"}
        </p>
        <p className="mt-0.5 text-sm text-black/80 dark:text-white/85 break-words">{toast.message}</p>
      </div>
      <button
        type="button"
        onClick={() => dismissToast(toast.id)}
        aria-label="Dismiss"
        title="Dismiss"
        className="shrink-0 rounded-md p-1 text-black/35 dark:text-white/35 hover:text-black/70 dark:hover:text-white/70 hover:bg-black/[0.04] dark:hover:bg-white/5"
      >
        <X size={14} />
      </button>
    </m.div>
  );
});
