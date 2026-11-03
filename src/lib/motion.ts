// Motion tokens (docs/erp-v5-roadmap.md, "Motion" ground rules): every
// animation in the app takes its timing from here. The CSS keyframes in
// globals.css (.hud-enter) use the same numbers — keep the two in step.

// Seconds, as Motion takes them.
export const DURATION = {
  fast: 0.12,
  base: 0.18,
  slow: 0.28,
} as const;

// Quick start, long soft landing — the one curve for things arriving.
export const EASE_OUT = [0.16, 1, 0.3, 1] as const;

// Dropdown panels (account menu, Department switcher): a quick fade and
// grow from the corner they hang off — give the element a matching
// `transformOrigin`. Spread onto an `m.*` inside <AnimatePresence>.
export const POPOVER = {
  initial: { opacity: 0, scale: 0.96, y: -4 },
  animate: { opacity: 1, scale: 1, y: 0, transition: { duration: DURATION.fast, ease: EASE_OUT } },
  exit: { opacity: 0, scale: 0.96, y: -4, transition: { duration: DURATION.fast, ease: "easeIn" } },
} as const;

// The sliding highlight in FolderTabs / SegmentedToggle (a layoutId move).
export const SLIDE = { duration: DURATION.base, ease: EASE_OUT } as const;

// StatTile's count-up (hud/CountUp.tsx, eased by EASE_OUT): long enough to
// read as counting, short enough not to hold the number back. In ms — it
// runs on requestAnimationFrame, not Motion.
export const COUNT_UP_MS = 600;

// Toasts (hud/Toaster.tsx): rise in from below, fade out where they are;
// the rest of the stack slides into place (`layout`, timed by SLIDE).
export const TOAST = {
  initial: { opacity: 0, y: 12, scale: 0.98 },
  animate: { opacity: 1, y: 0, scale: 1, transition: { duration: DURATION.base, ease: EASE_OUT } },
  exit: { opacity: 0, scale: 0.96, transition: { duration: DURATION.fast, ease: "easeIn" } },
} as const;
