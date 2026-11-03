"use client";

import { useEffect, useId, useRef, useState, type FormEventHandler, type ReactNode } from "react";
import { useIsPresent } from "motion/react";
import * as m from "motion/react-m";
import { DURATION, EASE_OUT } from "@/lib/motion";

const PANEL_IN = { opacity: 1, scale: 1, y: 0, transition: { duration: DURATION.base, ease: EASE_OUT } };
const PANEL_OUT = { opacity: 0, scale: 0.97, y: 8, transition: { duration: DURATION.fast, ease: "easeIn" as const } };

// Open modals' panels, oldest first. Only the last one — the one on top —
// answers Escape and keeps Tab inside itself. Without this every open
// modal listened on its own, so Escape on a confirm opened over an edit
// form closed both and threw the form away.
const openPanels: HTMLElement[] = [];

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

function focusables(panel: HTMLElement): HTMLElement[] {
  return Array.from(panel.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
    (el) => el.tabIndex >= 0 && el.getClientRects().length > 0
  );
}

// The backdrop + panel every modal shares (docs/erp-v5-roadmap.md,
// "Motion", phase 3): the backdrop fades, the panel rises and scales in,
// and on close both play out, faster. The way out only runs when whatever
// renders the modal wraps its `{open && <XModal />}` in <AnimatePresence>,
// which keeps it mounted for the exit — so every such site does.
// Clicking the backdrop doesn't close it — a stray click mustn't throw
// away a half-filled form.
// Keyboard (0.4.48): Escape closes the top modal only; focus moves in on
// open (a field's own autoFocus wins, else the dialog itself), Tab and
// Shift+Tab stay inside, and on close focus goes back to whatever opened
// it. The dialog is named by its first heading (aria-labelledby).
export default function ModalShell({
  onClose,
  onSubmit,
  width = "max-w-md",
  scroll = true,
  layer = "z-50",
  children,
}: {
  onClose: () => void;
  // Given → the panel is a <form> with this submit handler.
  onSubmit?: FormEventHandler<HTMLFormElement>;
  width?: string;
  // The `max-h-[90vh] overflow-y-auto` almost every panel has; the few
  // that never had it keep it off.
  scroll?: boolean;
  // ConfirmModal sits one layer up, so it can open over another modal.
  layer?: "z-50" | "z-[60]";
  children: ReactNode;
}) {
  // False while the exit plays: the modal is still on screen but already
  // closed, so it ignores keys and clicks and hands focus back.
  const isPresent = useIsPresent();
  const panelRef = useRef<HTMLElement | null>(null);
  const titleId = useId();
  // Read during the first render — before any autoFocus inside has moved
  // focus — so it's the button (or whatever) that opened this modal.
  const [returnTo] = useState<Element | null>(() => (typeof document === "undefined" ? null : document.activeElement));
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  });

  useEffect(() => {
    const panel = panelRef.current;
    if (!panel) return;

    if (!isPresent) {
      // Closing: give focus back, unless something else (another modal
      // that opened as this one closed) already has it.
      const active = document.activeElement;
      const free = !active || active === document.body || panel.contains(active);
      if (free && returnTo instanceof HTMLElement && returnTo.isConnected) returnTo.focus();
      return;
    }

    openPanels.push(panel);

    const heading = panel.querySelector("h1, h2, h3");
    if (heading) {
      if (!heading.id) heading.id = titleId;
      panel.setAttribute("aria-labelledby", heading.id);
    }

    // A field with autoFocus has already taken focus by now; otherwise the
    // dialog itself takes it (announced by its title; the next Tab goes to
    // its first control).
    if (!panel.contains(document.activeElement)) panel.focus();

    function onKeyDown(e: KeyboardEvent) {
      if (openPanels[openPanels.length - 1] !== panel || e.defaultPrevented) return;
      if (e.key === "Escape") {
        onCloseRef.current();
        return;
      }
      if (e.key !== "Tab") return;
      const items = focusables(panel!);
      const active = document.activeElement;
      if (items.length === 0) {
        e.preventDefault();
        panel!.focus();
        return;
      }
      const first = items[0];
      const last = items[items.length - 1];
      if (!panel!.contains(active)) {
        // e.g. after a click on the backdrop left focus on <body>.
        e.preventDefault();
        (e.shiftKey ? last : first).focus();
      } else if (e.shiftKey && (active === first || active === panel)) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && active === last) {
        e.preventDefault();
        first.focus();
      }
    }

    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      const i = openPanels.lastIndexOf(panel);
      if (i >= 0) openPanels.splice(i, 1);
    };
    // Runs on open and again when the exit starts; returnTo/titleId never change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isPresent]);

  // `relative` keeps the panel painted above the backdrop layer, its
  // earlier sibling.
  const panelClass = `relative w-full ${width} bg-white dark:bg-neutral-900 rounded-2xl shadow-lg p-6 space-y-4 focus:outline-none${
    scroll ? " max-h-[90vh] overflow-y-auto" : ""
  }`;

  return (
    <div
      className={`fixed inset-0 flex items-center justify-center px-4 ${layer}`}
      style={isPresent ? undefined : { pointerEvents: "none" }}
    >
      <m.div
        aria-hidden="true"
        className="absolute inset-0 bg-black/40"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1, transition: { duration: DURATION.base } }}
        exit={{ opacity: 0, transition: { duration: DURATION.fast } }}
      />
      {onSubmit ? (
        <m.form
          ref={(el: HTMLFormElement | null) => {
            panelRef.current = el;
          }}
          role="dialog"
          aria-modal="true"
          tabIndex={-1}
          onSubmit={onSubmit}
          className={panelClass}
          initial={PANEL_OUT}
          animate={PANEL_IN}
          exit={PANEL_OUT}
        >
          {children}
        </m.form>
      ) : (
        <m.div
          ref={(el: HTMLDivElement | null) => {
            panelRef.current = el;
          }}
          role="dialog"
          aria-modal="true"
          tabIndex={-1}
          className={panelClass}
          initial={PANEL_OUT}
          animate={PANEL_IN}
          exit={PANEL_OUT}
        >
          {children}
        </m.div>
      )}
    </div>
  );
}
