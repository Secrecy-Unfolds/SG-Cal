"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { COUNT_UP_MS } from "@/lib/motion";
import { countUpFrame, easeOut, hasCountUpNumbers, parseCountUp } from "@/lib/countUp";

const subscribeNothing = () => () => {};

function prefersReducedMotion() {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

// StatTile's value, its numbers counting up from 0 when the tile appears
// (docs/erp-v5-roadmap.md, "Motion", phase 7; the formatting is
// lib/countUp.ts). requestAnimationFrame, not Motion's animate(), which
// would pull the animation engine onto first load (ground rules).
// - Once per mount. A later value (a refresh) shows at once.
// - Only when the tile mounts in the browser, i.e. a page reached by
//   in-app navigation. Server HTML from a full page load is already on
//   screen with the real numbers; resetting it to 0 would flash them.
// - Reduced motion: the final value, no counting.
// - Screen readers get the real text the whole time; the counting copy is
//   aria-hidden.
export default function CountUp({ value }: { value: string }) {
  // The server snapshot is what React uses on the server and while
  // hydrating; a component mounted fresh in the browser gets `false`.
  const fromServer = useSyncExternalStore(subscribeNothing, () => false, () => true);
  const [parts] = useState(() => parseCountUp(value));
  const [animating] = useState(() => !fromServer && hasCountUpNumbers(parts) && !prefersReducedMotion());
  // The first frame (all zeros) is rendered before the browser paints, so
  // the real number never shows first.
  const [frame, setFrame] = useState<string | null>(() => (animating ? countUpFrame(parts, 0) : null));
  const mountValue = useRef(value);

  useEffect(() => {
    if (!animating) return;
    let raf = 0;
    let start: number | null = null;
    const tick = (now: number) => {
      if (start === null) start = now;
      const t = (now - start) / COUNT_UP_MS;
      if (t >= 1) {
        setFrame(null);
        return;
      }
      setFrame(countUpFrame(parts, easeOut(t)));
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [animating, parts]);

  if (frame === null || value !== mountValue.current) return <>{value}</>;
  return (
    <>
      <span aria-hidden="true">{frame}</span>
      <span className="sr-only">{value}</span>
    </>
  );
}
