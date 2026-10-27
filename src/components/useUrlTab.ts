"use client";

import { useSearchParams } from "next/navigation";

// A module page's open section, read from the URL's `?tab=`. The page has
// no tab strip of its own — the sidebar (AppShell.tsx's ModuleNavLinks) is
// how you move between a module's sections, each a link to
// `<module href>?tab=<key>`. An unknown/missing/not-allowed `?tab=` falls
// back to `fallback`.
export function useUrlTab<T extends string>(keys: readonly T[], fallback: T): T {
  const requested = useSearchParams().get("tab");
  return keys.includes(requested as T) ? (requested as T) : fallback;
}
