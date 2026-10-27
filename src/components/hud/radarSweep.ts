// Keeps the radar's sweep and its dots on one clock, so a dot lights up
// exactly as the sweep's bright edge passes over it. Must match the 8s of
// `.radar-sweep` / `.radar-blip` in globals.css.
export const SWEEP_MS = 8000;

// A point's angle around the scope's centre — clockwise from 12 o'clock,
// the way the sweep turns — as a fraction of one turn. `leftPct`/`topPct`
// are the point's CSS left/top inside a square centred on the sweep.
export function sweepPhase(leftPct: number, topPct: number): number {
  const deg = (Math.atan2(leftPct - 50, 50 - topPct) * 180) / Math.PI;
  return (((deg % 360) + 360) % 360) / 360;
}

// Sets every `[data-sweep-phase]` element's CSS animation under `root` to
// where it should be right now by the wall clock: the sweep (phase 0) is
// at 12 o'clock when `Date.now() % SWEEP_MS === 0`, and a dot's animation
// restarts (its bright 0% keyframe) when the sweep reaches its angle.
// Wall-clock rather than relative to mount, so a dot added later and a
// freshly opened page land on the same phase as everything already running.
export function alignToSweep(root: HTMLElement) {
  const now = Date.now();
  root.querySelectorAll<HTMLElement>("[data-sweep-phase]").forEach((el) => {
    const offset = Number(el.dataset.sweepPhase) * SWEEP_MS;
    for (const anim of el.getAnimations()) {
      anim.currentTime = (((now - offset) % SWEEP_MS) + SWEEP_MS) % SWEEP_MS;
    }
  });
}
