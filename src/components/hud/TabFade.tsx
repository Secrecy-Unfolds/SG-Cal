"use client";

import { useState, type ReactNode } from "react";

// Wraps whatever a tab bar / toggle switches between: when `tabKey`
// changes, the new content fades and rises in — the same .hud-enter
// arrival a page gets (docs/erp-v5-roadmap.md, "Motion", phase 4). Never
// on the first render, which is server-rendered with the page and already
// arrives with it. CSS, not Motion: an enter-only fade needs no exit, and
// a Motion `initial` would hide content until the lazy features load.
export default function TabFade({ tabKey, children }: { tabKey: string; children: ReactNode }) {
  const [shown, setShown] = useState(tabKey);
  const [switched, setSwitched] = useState(false);
  if (shown !== tabKey) {
    setShown(tabKey);
    setSwitched(true);
  }

  return (
    <div key={tabKey} className={switched ? "hud-enter" : undefined}>
      {children}
    </div>
  );
}
