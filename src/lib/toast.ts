// Toast confirmations (docs/erp-v5-roadmap.md, "Motion", phase 6): a tiny
// module-level store, so anything can confirm an action — useAppRouter's
// refresh()/push(), a panel's own handler, a modal about to unmount — and
// the one <Toaster /> in AppShell shows it. Success only: errors stay
// inline (FormError). No React here, so it's unit-testable.

// "success" for something made or changed (accent), "neutral" for
// something taken away — deleted, removed, rejected, withdrawn (muted).
export type ToastTone = "success" | "neutral";

export type Toast = { id: number; message: string; tone: ToastTone };

// More than this and the oldest goes, so the corner never fills up.
export const MAX_TOASTS = 3;

const EMPTY: readonly Toast[] = [];
let toasts: readonly Toast[] = EMPTY;
let nextId = 1;
const listeners = new Set<() => void>();

function emit() {
  listeners.forEach((listener) => listener());
}

export function toast(message: string, tone: ToastTone = "success"): number {
  const id = nextId++;
  toasts = [...toasts, { id, message, tone }].slice(-MAX_TOASTS);
  emit();
  return id;
}

export function dismissToast(id: number) {
  if (!toasts.some((t) => t.id === id)) return;
  toasts = toasts.filter((t) => t.id !== id);
  emit();
}

// The three useSyncExternalStore arguments. The snapshot is a new array
// only when something changed, as that hook requires.
export function subscribeToasts(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getToasts(): readonly Toast[] {
  return toasts;
}

export function getServerToasts(): readonly Toast[] {
  return EMPTY;
}
