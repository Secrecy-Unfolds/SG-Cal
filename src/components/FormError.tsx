"use client";

import { useEffect, useRef } from "react";

// Every modal form in this app follows the same shape: a tall
// `max-h-[...vh] overflow-y-auto` form with its error message rendered
// right above the submit button, at the very bottom. If validation fails
// while the user is still scrolled near the top, the error is off-screen
// and Save/Submit just silently appears to do nothing (flagged during a
// QA pass on `StepFormModal.tsx`, confirmed systemic across ~40 other
// modal components — see docs/handover.md's 2026-10-12 entry). Scrolls
// itself into view within its nearest scrollable ancestor (the modal's
// own `overflow-y-auto` form) whenever the message changes to a new,
// non-empty value, so a validation error is always visible without
// moving where it renders in each file.
export function FormError({ message }: { message: string | null }) {
  const ref = useRef<HTMLParagraphElement>(null);

  useEffect(() => {
    if (message) ref.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }, [message]);

  if (!message) return null;
  return (
    <p ref={ref} className="text-sm text-red-600 dark:text-red-400">
      {message}
    </p>
  );
}
