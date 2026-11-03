"use client";

import type { ReactNode } from "react";
import { LazyMotion, MotionConfig } from "motion/react";

const loadFeatures = () => import("./motionFeatures").then((res) => res.default);

// Wraps the whole app (root layout). `strict` makes a stray `motion.*`
// component throw instead of quietly pulling the full bundle in — use
// `m.*`. reducedMotion="user": with the OS "reduce motion" setting on,
// Motion drops movement and keeps fades.
export default function MotionProvider({ children }: { children: ReactNode }) {
  return (
    <LazyMotion features={loadFeatures} strict>
      <MotionConfig reducedMotion="user">{children}</MotionConfig>
    </LazyMotion>
  );
}
