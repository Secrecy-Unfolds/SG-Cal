"use client";

import { useCallback, useState } from "react";
import { useAppRouter } from "@/components/useAppRouter";
import InventoryItemModal from "@/components/inventory/InventoryItemModal";
import ImportButton from "@/components/imports/ImportButton";
import type { InventoryItemRow } from "@/lib/inventory";
import type { ProjectWithTeams } from "@/lib/projects";
import type { DepartmentOption } from "@/components/organization/DepartmentPicker";
import type { FacilityRow } from "@/lib/orgDisplay";
import { ASSET_TYPE_BADGE_CLASS, ASSET_TYPE_LABELS } from "@/lib/inventoryDisplay";
import { formatDateOnly, formatMoney } from "@/lib/procurementDisplay";
import PageHeader from "@/components/hud/PageHeader";
import { HudFrameButton } from "@/components/hud/HudFrame";
import { PaginationControls, useServerPagination } from "@/components/Pagination";
import type { PaginatedResult } from "@/lib/pagination";
import SiblingTeamsSummaryCard from "@/components/organization/SiblingTeamsSummaryCard";
import { AnimatePresence } from "motion/react";
import type { ToastTone } from "@/lib/toast";

export default function InventoryListClient({
  initial,
  projects,
  departments,
  myDepartmentId,
  facilities,
  siblingTeams,
  isAdmin,
}: {
  initial: PaginatedResult<InventoryItemRow>;
  // v4 per-record narrowing — feeds InventoryItemModal's optional
  // Team/Project picker (create only).
  projects: ProjectWithTeams[];
  // Org-hierarchy dashboard redesign — feeds InventoryItemModal's new
  // Department field (create only).
  departments: DepartmentOption[];
  myDepartmentId: number | null;
  // Facilities scoping (2026-10-12) — feeds InventoryItemModal's optional
  // Facility select, alongside the existing free-text Location field.
  facilities: FacilityRow[];
  // v4 per-record narrowing — a Team Lead's aggregate-only summary of
  // sibling Teams' Inventory item counts (empty for anyone else). See
  // lib/orgScope.ts's getSiblingTeamIds/getSiblingTeamCounts.
  siblingTeams: { name: string; count: number }[];
  // Organization structure Phase 4: false for a department-module
  // "inventory" viewer — no add/edit/delete. This module has no separate
  // read-only detail view (unlike Procurement's), so a viewer sees the
  // list's own summary line only, not the full edit form.
  isAdmin: boolean;
}) {
  const router = useAppRouter();
  const [showCreate, setShowCreate] = useState(false);
  const [editing, setEditing] = useState<InventoryItemRow | null>(null);

  const fetchPage = useCallback(async (page: number, pageSize: number) => {
    const params = new URLSearchParams({ page: String(page), pageSize: String(pageSize) });
    const res = await fetch(`/api/inventory?${params}`);
    if (!res.ok) throw new Error("fetch failed");
    const data = await res.json();
    return { rows: data.items as InventoryItemRow[], total: data.total as number };
  }, []);

  const { pageItems, page, setPage, totalPages, totalCount, loading, error } = useServerPagination(initial, fetchPage);

  function afterChange(message: string, tone?: ToastTone) {
    setShowCreate(false);
    setEditing(null);
    router.refresh(message, tone);
  }

  return (
    <div>
      <PageHeader label="INVENTORY" title="Inventory">
        {isAdmin && (
          <div className="flex flex-wrap items-center gap-2">
            {/* Items are Admin-level only, the same as the import. */}
            <ImportButton type="inventory" />
            <span className="btn-glow inline-block">
              <button
                onClick={() => setShowCreate(true)}
                className="bg-accent text-ink btn-skew px-4 py-2 text-sm font-medium"
              >
                + Add Item
              </button>
            </span>
          </div>
        )}
      </PageHeader>

      <SiblingTeamsSummaryCard teams={siblingTeams} />

      {error && <p className="text-sm text-red-600 dark:text-red-400 mb-3">{error}</p>}

      {totalCount === 0 ? (
        <p className="text-sm text-black/50 dark:text-white/50">
          No inventory yet — items also appear automatically here once a Purchase Order is marked Received.
        </p>
      ) : (
        <div className="space-y-2">
          {pageItems.map((item) => (
            <HudFrameButton
              key={item.id}
              corners="tl-br"
              onClick={() => isAdmin && setEditing(item)}
              className={`w-full text-left flex flex-wrap items-center justify-between gap-3 bg-white dark:bg-neutral-900 border border-black/5 dark:border-white/10 rounded-xl p-4 ${
                isAdmin ? "hover:border-accent/40 card-glow cursor-pointer" : "cursor-default"
              }`}
            >
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2 mb-1">
                  <span className="text-sm font-medium truncate min-w-0">{item.name}</span>
                  <span
                    className={`shrink-0 inline-block text-[10px] font-semibold uppercase tracking-wide rounded-full px-2 py-0.5 ${ASSET_TYPE_BADGE_CLASS[item.asset_type]}`}
                  >
                    {ASSET_TYPE_LABELS[item.asset_type]}
                  </span>
                </div>
                <div className="text-xs text-black/50 dark:text-white/50">
                  {item.quantity} {item.quantity_unit}
                  {item.location ? ` · ${item.location}` : ""}
                  {item.facility_name ? ` · ${item.facility_name}` : ""}
                </div>
                <div className="text-xs text-black/40 dark:text-white/40 mt-0.5">
                  Purchased {formatDateOnly(item.purchase_date)} · Current value{" "}
                  {formatMoney(item.current_value, item.currency)}
                </div>
              </div>
            </HudFrameButton>
          ))}
        </div>
      )}
      <PaginationControls page={page} totalPages={totalPages} onChange={setPage} loading={loading} />

      <AnimatePresence>
        {isAdmin && showCreate && (
          <InventoryItemModal
            projects={projects}
            departments={departments}
            myDepartmentId={myDepartmentId}
            facilities={facilities}
            onClose={() => setShowCreate(false)}
            onSaved={() => afterChange("Item added")}
            onDeleted={() => afterChange("Item deleted", "neutral")}
          />
        )}
      </AnimatePresence>
      <AnimatePresence>
        {isAdmin && editing && (
          <InventoryItemModal
            item={editing}
            projects={projects}
            departments={departments}
            myDepartmentId={myDepartmentId}
            facilities={facilities}
            onClose={() => setEditing(null)}
            onSaved={() => afterChange("Item saved")}
            onDeleted={() => afterChange("Item deleted", "neutral")}
          />
        )}
      </AnimatePresence>
    </div>
  );
}
