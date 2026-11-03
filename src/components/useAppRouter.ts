"use client";

import { createContext, startTransition, useContext, useMemo, type TransitionStartFunction } from "react";
import { useRouter } from "next/navigation";
import { toast, type ToastTone } from "@/lib/toast";

// AppShell's own useTransition (docs/erp-v5-roadmap.md, "Motion", phase 6).
// A refresh or push started inside it keeps AppShell's isPending true until
// the new server render lands, and that is what shows NavProgress's bar
// while a list reloads after a save. The transition belongs to the
// always-mounted shell, not to the caller, so a modal that closes (and
// unmounts) straight after its save doesn't cut the bar short. Outside
// AppShell (login, change-password) there's no provider, no bar and no
// Toaster: the plain startTransition just runs the navigation.
export const NavTransitionContext = createContext<TransitionStartFunction | null>(null);

export type AppRouter = {
  // Re-runs the current page's server components. A message confirms the
  // user's action with a toast; leave it out for refreshes nobody asked
  // for, or where the page already shows its own success line.
  refresh: (message?: string, tone?: ToastTone) => void;
  // Navigates; a message confirms whatever action led here (e.g. "Project
  // deleted" on the way back to the list). The toast outlives the page.
  push: (href: string, message?: string, tone?: ToastTone) => void;
};

// Use this instead of next/navigation's useRouter for refresh and push.
// The result is stable across renders, like useRouter's.
export function useAppRouter(): AppRouter {
  const router = useRouter();
  const start = useContext(NavTransitionContext) ?? startTransition;
  return useMemo(
    () => ({
      refresh(message, tone) {
        if (message) toast(message, tone);
        start(() => router.refresh());
      },
      push(href, message, tone) {
        if (message) toast(message, tone);
        start(() => router.push(href));
      },
    }),
    [router, start]
  );
}
