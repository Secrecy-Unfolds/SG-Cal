import type { ReactNode } from "react";
import { HudFrame } from "./HudFrame";
import { HudLoader } from "./Spinner";

// Page skeletons for loading.tsx (docs/erp-v5-roadmap.md, "Motion", phase
// 1). Built from the same card classes and corner brackets as the real
// pages, so the swap from skeleton to page doesn't jump. Plain server
// components with CSS-only animation: a loading.tsx stays static HTML,
// which is what lets <Link> prefetch it.

const CARD = "bg-white dark:bg-neutral-900 border border-black/5 dark:border-white/10";

// Varied line widths so a column of rows doesn't look stamped out.
const TITLE_WIDTHS = ["w-2/5", "w-1/3", "w-1/2", "w-1/4", "w-5/12", "w-1/3"];
const META_WIDTHS = ["w-3/5", "w-1/2", "w-2/3", "w-2/5", "w-7/12", "w-1/2"];

export function SkeletonBlock({ className = "" }: { className?: string }) {
  return <span aria-hidden="true" className={`hud-shimmer block rounded-md bg-black/[0.06] dark:bg-white/[0.06] ${className}`} />;
}

// PageHeader's shape (section label + title), with the loader where a
// page's own header buttons usually sit.
export function SkeletonHeader() {
  return (
    <div className="flex items-center justify-between gap-4 mb-4">
      <div className="min-w-0 space-y-2">
        <SkeletonBlock className="h-2.5 w-20" />
        <SkeletonBlock className="h-6 w-28 sm:w-64" />
      </div>
      <HudLoader className="shrink-0" />
    </div>
  );
}

// FolderTabs' shape: the first tab raised, the rest sunk.
export function SkeletonTabs({ count = 3 }: { count?: number }) {
  return (
    <div aria-hidden="true" className="flex items-end border-b-2 border-black/10 dark:border-white/10 mb-4 overflow-hidden">
      {Array.from({ length: count }, (_, i) => (
        <span
          key={i}
          className={`shrink-0 hud-shimmer block w-24 sm:w-28 ${
            i === 0 ? "relative z-10 -mb-[2px] h-[calc(1.75rem+2px)] bg-accent/25" : "h-7 translate-y-[3px] bg-black/5 dark:bg-white/5"
          }`}
        />
      ))}
    </div>
  );
}

// StatTile's shape: icon square, value, label.
export function SkeletonTile() {
  return (
    <HudFrame corners="tl-br" className={`${CARD} rounded-2xl p-4 flex items-center gap-3`}>
      <span aria-hidden="true" className="hud-shimmer block w-9 h-9 rounded-lg bg-accent/10 dark:bg-accent/20 shrink-0" />
      <div className="min-w-0 flex-1 space-y-1.5">
        <SkeletonBlock className="h-5 w-16" />
        <SkeletonBlock className="h-3 w-24 max-w-full" />
      </div>
    </HudFrame>
  );
}

// A list row card (the HudFrameButton rows every module list uses).
export function SkeletonRow({ index = 0 }: { index?: number }) {
  return (
    <HudFrame corners="tl-br" className={`${CARD} rounded-xl p-4 space-y-2.5`}>
      <SkeletonBlock className={`h-3.5 ${TITLE_WIDTHS[index % TITLE_WIDTHS.length]}`} />
      <SkeletonBlock className={`h-2.5 ${META_WIDTHS[index % META_WIDTHS.length]}`} />
    </HudFrame>
  );
}

export function SkeletonRows({ count = 6 }: { count?: number }) {
  return (
    <div className="space-y-2">
      {Array.from({ length: count }, (_, i) => (
        <SkeletonRow key={i} index={i} />
      ))}
    </div>
  );
}

// A HudFrame panel holding a few lines of content.
export function SkeletonPanel({ lines = 4, className = "" }: { lines?: number; className?: string }) {
  return (
    <HudFrame corners="tl-br" className={`${CARD} rounded-2xl p-4 space-y-3 ${className}`}>
      {Array.from({ length: lines }, (_, i) => (
        <div key={i} className="space-y-1.5">
          <SkeletonBlock className={`h-3 ${TITLE_WIDTHS[i % TITLE_WIDTHS.length]}`} />
          <SkeletonBlock className={`h-2.5 ${META_WIDTHS[i % META_WIDTHS.length]}`} />
        </div>
      ))}
    </HudFrame>
  );
}

function SkeletonSectionLabel({ className = "" }: { className?: string }) {
  return <SkeletonBlock className={`h-2.5 w-24 mb-2 ${className}`} />;
}

function Loading({ children, className = "" }: { children: ReactNode; className?: string }) {
  return (
    <div aria-busy="true" className={className}>
      {children}
    </div>
  );
}

// ---- Page families: each loading.tsx renders exactly one of these. ----

// Dashboard, CEO / Chief Officer / Director overviews, Department /
// Project / Team dashboards, the Sales dashboard.
export function DashboardSkeleton({ tiles = 6 }: { tiles?: number }) {
  return (
    <Loading>
      <SkeletonHeader />
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 mb-8">
        {Array.from({ length: tiles }, (_, i) => (
          <SkeletonTile key={i} />
        ))}
      </div>
      <SkeletonSectionLabel />
      <SkeletonPanel lines={4} />
    </Loading>
  );
}

// Module lists (HR, Accounting, Procurement, Inventory, Sales, Audit,
// Projects); `tabs` for the pages with FolderTabs on top, `cards` for the
// grid of cards Plans uses instead of rows.
export function ListSkeleton({
  tabs = 0,
  rows = 6,
  layout = "rows",
}: {
  tabs?: number;
  rows?: number;
  layout?: "rows" | "cards";
}) {
  return (
    <Loading>
      <SkeletonHeader />
      {tabs > 0 && <SkeletonTabs count={tabs} />}
      {layout === "cards" ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {Array.from({ length: rows }, (_, i) => (
            <SkeletonPanel key={i} lines={2} />
          ))}
        </div>
      ) : (
        <SkeletonRows count={rows} />
      )}
    </Loading>
  );
}

// Record pages: a back link, the header, two side-by-side panels, then a
// full-width one.
export function DetailSkeleton() {
  return (
    <Loading>
      <SkeletonBlock className="h-3 w-32 mb-4" />
      <SkeletonHeader />
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-4">
        <SkeletonPanel lines={3} />
        <SkeletonPanel lines={3} />
      </div>
      <SkeletonSectionLabel />
      <SkeletonRows count={3} />
    </Loading>
  );
}

// Settings and Profile: a narrow column of form cards.
export function FormSkeleton({ cards = 3 }: { cards?: number }) {
  return (
    <Loading className="max-w-2xl space-y-6">
      <SkeletonHeader />
      {Array.from({ length: cards }, (_, i) => (
        <HudFrame key={i} corners="tl-br" className={`${CARD} rounded-2xl p-6 space-y-4`}>
          <SkeletonBlock className="h-4 w-40" />
          {Array.from({ length: 3 }, (_, j) => (
            <div key={j} className="space-y-1.5">
              <SkeletonBlock className="h-2.5 w-24" />
              <SkeletonBlock className="h-9 w-full rounded-lg" />
            </div>
          ))}
        </HudFrame>
      ))}
    </Loading>
  );
}

// Calendar: the month toolbar and a 7 × 5 grid of day cells.
export function CalendarSkeleton() {
  return (
    <Loading>
      <SkeletonHeader />
      <div className="flex items-center justify-between gap-3 mb-3">
        <SkeletonBlock className="h-5 w-36" />
        <div className="flex gap-2">
          <SkeletonBlock className="h-8 w-8" />
          <SkeletonBlock className="h-8 w-16" />
          <SkeletonBlock className="h-8 w-8" />
        </div>
      </div>
      <HudFrame corners="tl-br" className={`${CARD} rounded-2xl p-3`}>
        <div className="grid grid-cols-7 gap-1.5 mb-1.5">
          {Array.from({ length: 7 }, (_, i) => (
            <SkeletonBlock key={i} className="h-2.5 w-8 mx-auto" />
          ))}
        </div>
        <div className="grid grid-cols-7 gap-1.5">
          {Array.from({ length: 35 }, (_, i) => (
            <SkeletonBlock key={i} className="h-14 sm:h-20 rounded-lg" />
          ))}
        </div>
      </HudFrame>
    </Loading>
  );
}
