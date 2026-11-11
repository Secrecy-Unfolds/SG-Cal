"use client";

import { useState } from "react";
import ModalShell from "@/components/ModalShell";
import BusyLabel from "@/components/hud/BusyLabel";
import { FormError } from "@/components/FormError";

export default function ConfirmModal({
  title,
  message,
  confirmLabel = "Confirm",
  cancelLabel = "Cancel",
  danger = true,
  loading = false,
  error = null,
  onConfirm,
  onCancel,
}: {
  title: string;
  message: string;
  confirmLabel?: string;
  // The back-out button's label (0.4.67). Pass something else when the
  // action itself is a "Cancel …" — "Cancel" beside "Cancel order" reads as
  // two ways to cancel the order.
  cancelLabel?: string;
  danger?: boolean;
  loading?: boolean;
  // Why the confirmed action failed — shown here, inside the dialog, since
  // a page's own error line sits behind this modal's backdrop. Only once
  // Confirm has been clicked: callers pass their page-level error state,
  // which may still hold a message from some earlier action.
  error?: string | null;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const [attempted, setAttempted] = useState(false);

  return (
    <ModalShell
      onClose={() => {
        if (!loading) onCancel();
      }}
      width="max-w-sm"
      layer="z-[60]"
    >
      <h2 className="text-lg font-heading font-semibold uppercase tracking-wide">{title}</h2>
      <p className="text-sm text-black/60 dark:text-white/60">{message}</p>
      <FormError message={attempted && !loading ? error : null} />
      <div className="flex justify-end gap-2 pt-2">
        <span className="btn-glow inline-block">
          {/* Focus starts on Cancel, the safe choice: Enter right after the
              dialog opens backs out instead of confirming a delete. */}
          <button
            type="button"
            autoFocus
            onClick={onCancel}
            disabled={loading}
            className="btn-skew px-4 py-2 text-sm border border-black/10 dark:border-white/10 hover:bg-black/[0.03] dark:hover:bg-white/5 disabled:opacity-50"
          >
            {cancelLabel}
          </button>
        </span>
        <span className={`inline-block ${danger ? "btn-glow-red" : "btn-glow"}`}>
          <button
            type="button"
            onClick={() => {
              setAttempted(true);
              onConfirm();
            }}
            disabled={loading}
            className={`btn-skew px-4 py-2 text-sm font-medium disabled:opacity-50 ${
              danger ? "bg-red-600 text-white" : "bg-accent text-ink"
            }`}
          >
            <BusyLabel busy={loading} label="Working...">{confirmLabel}</BusyLabel>
          </button>
        </span>
      </div>
    </ModalShell>
  );
}
