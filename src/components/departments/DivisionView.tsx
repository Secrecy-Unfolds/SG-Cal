"use client";

import { useState } from "react";
import Link from "next/link";
import { Boxes, Building2, FolderKanban, Users } from "lucide-react";
import { PROJECT_STATUS_BADGE_CLASS, PROJECT_STATUS_LABELS, type ProjectStatus } from "@/lib/projectDisplay";
import PageHeader from "@/components/hud/PageHeader";
import SectionLabel from "@/components/hud/SectionLabel";
import StatTile from "@/components/hud/StatTile";
import { directorLabel } from "@/lib/orgDisplay";
import { ASSET_TYPE_BADGE_CLASS, ASSET_TYPE_LABELS, type AssetType } from "@/lib/inventoryDisplay";
import { formatMoney } from "@/lib/procurementDisplay";
import type { DivisionMember } from "@/lib/divisions";

export type DivisionDepartmentOption = {
  id: number;
  name: string;
  directorPosition: string | null;
  // Whether this viewer may open the Department's own dashboard.
  canOpen: boolean;
};

// An inventory item tagged to the division (page.tsx builds it from
// lib/inventory.ts's row).
export type DivisionItem = {
  id: number;
  name: string;
  asset_type: AssetType;
  quantity: number;
  quantity_unit: string;
  // Current value (computed live for depreciating assets), else the purchase cost.
  value: string | null;
  currency: string;
  department_id: number | null;
  // "Project › Team", the Project or Team alone, or the Department.
  tagged_to: string;
  location: string;
};

// A Project with its budget vs. approved spend (page.tsx, lib/divisions.ts).
export type DivisionProject = {
  id: number;
  name: string;
  href: string;
  department_id: number;
  department_name: string;
  status: ProjectStatus;
  head: string | null;
  budget: number | null;
  currency: string;
  // Approved expenses in the Project's own currency.
  spent: number;
  // Approved expenses in any other currency, listed as-is, never converted.
  other_spend: { currency: string; amount: number }[];
};

function joinPerCurrency(totals: Map<string, number>): string {
  if (totals.size === 0) return "—";
  return Array.from(totals, ([c, v]) => formatMoney(v, c)).join(" · ");
}

function add(totals: Map<string, number>, currency: string, amount: number) {
  totals.set(currency, (totals.get(currency) ?? 0) + amount);
}

// Sums per currency as "x OMR · y USD", never added across currencies.
function perCurrency(rows: { value: string | null; currency: string }[]): string {
  const totals = new Map<string, number>();
  for (const r of rows) {
    const v = r.value === null ? NaN : parseFloat(r.value);
    if (Number.isFinite(v)) totals.set(r.currency, (totals.get(r.currency) ?? 0) + v);
  }
  if (totals.size === 0) return "—";
  return Array.from(totals, ([c, v]) => formatMoney(v, c)).join(" · ");
}

const selectClass =
  "rounded-lg border border-black/10 dark:border-white/10 bg-transparent px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-accent [color-scheme:light] dark:[color-scheme:dark]";
const optionClass = "bg-white text-ink dark:bg-neutral-900 dark:text-neutral-100";

const cardClass = "rounded-2xl border border-black/5 dark:border-white/10 bg-white dark:bg-neutral-900";
const thClass = "px-4 py-3 font-medium";
const tdClass = "px-4 py-3";

// The one page a division (Engineering, Software & AI) gets in place of its
// Departments' sidebar rows. View-only: it links out to the existing
// Department, Director and Chief Officer dashboards the viewer may open.
export default function DivisionView({
  label,
  chiefOfficer,
  chiefHref,
  departments,
  openDirectorPositions,
  members,
  items,
  inventoryHref,
  projects,
}: {
  label: string;
  chiefOfficer: string;
  chiefHref: string | null;
  departments: DivisionDepartmentOption[];
  openDirectorPositions: string[];
  members: DivisionMember[];
  items: DivisionItem[];
  // The Inventory module, when this viewer may open it.
  inventoryHref: string | null;
  projects: DivisionProject[];
}) {
  // null = every Department.
  const [departmentId, setDepartmentId] = useState<number | null>(null);
  const selected = departments.find((d) => d.id === departmentId) ?? null;

  const visibleMembers = departmentId === null ? members : members.filter((m) => m.department_id === departmentId);
  const visibleItems = departmentId === null ? items : items.filter((i) => i.department_id === departmentId);
  const visibleProjects = departmentId === null ? projects : projects.filter((p) => p.department_id === departmentId);

  // Totals per currency. "Left" only covers Projects that have a budget.
  const budgetTotals = new Map<string, number>();
  const spentTotals = new Map<string, number>();
  const leftTotals = new Map<string, number>();
  const otherSpendTotals = new Map<string, number>();
  for (const p of visibleProjects) {
    if (p.spent !== 0) add(spentTotals, p.currency, p.spent);
    if (p.budget !== null) {
      add(budgetTotals, p.currency, p.budget);
      add(leftTotals, p.currency, p.budget - p.spent);
    }
    for (const o of p.other_spend) add(otherSpendTotals, o.currency, o.amount);
  }

  // The filter's options under their Director, in Director order.
  const groups = new Map<string, DivisionDepartmentOption[]>();
  for (const d of departments) {
    const key = d.directorPosition ?? "";
    groups.set(key, [...(groups.get(key) ?? []), d]);
  }
  const groupKeys = [...groups.keys()].sort();

  return (
    <div>
      <PageHeader label="DIVISION" title={label}>
        {chiefHref && (
          <Link href={chiefHref} className="text-xs text-accent dark:text-blue-300 hover:underline shrink-0">
            {chiefOfficer} dashboard →
          </Link>
        )}
      </PageHeader>

      <div className="flex flex-wrap items-center gap-3 mb-3">
        <label htmlFor="division-department" className="text-sm font-medium">
          Department
        </label>
        <select
          id="division-department"
          className={selectClass}
          value={departmentId ?? ""}
          onChange={(e) => setDepartmentId(e.target.value ? Number(e.target.value) : null)}
        >
          <option className={optionClass} value="">
            All departments ({departments.length})
          </option>
          {groupKeys.map((key) =>
            key === "" ? (
              (groups.get(key) ?? []).map((d) => (
                <option key={d.id} className={optionClass} value={d.id}>
                  {d.name}
                </option>
              ))
            ) : (
              <optgroup key={key} label={directorLabel(key)}>
                {(groups.get(key) ?? []).map((d) => (
                  <option key={d.id} className={optionClass} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </optgroup>
            )
          )}
        </select>
        {selected?.canOpen && (
          <Link href={`/departments/${selected.id}`} className="text-xs text-accent dark:text-blue-300 hover:underline">
            Open {selected.name} dashboard →
          </Link>
        )}
      </div>

      {openDirectorPositions.length > 0 && (
        <p className="text-xs text-black/50 dark:text-white/50 mb-6">
          Director dashboards:{" "}
          {openDirectorPositions.map((position, i) => (
            <span key={position}>
              {i > 0 && " · "}
              <Link
                href={`/directors/${encodeURIComponent(position)}`}
                className="text-accent dark:text-blue-300 hover:underline"
              >
                {directorLabel(position)}
              </Link>
            </span>
          ))}
        </p>
      )}

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-8">
        <StatTile icon={Users} value={visibleMembers.length} label="Team members" />
        <StatTile icon={Boxes} value={visibleItems.length} label="Inventory items" />
        <StatTile icon={FolderKanban} value={visibleProjects.length} label="Projects" />
        <StatTile icon={Building2} value={selected ? 1 : departments.length} label="Departments" />
      </div>

      <section className="mb-8">
        <SectionLabel className="mb-2">Team members ({visibleMembers.length})</SectionLabel>
        {visibleMembers.length === 0 ? (
          <p className="text-sm text-black/50 dark:text-white/50">
            {selected ? `No one in ${selected.name} that you can see.` : "No team members to show yet."}
          </p>
        ) : (
          <div className={`${cardClass} overflow-x-auto`}>
            <table className="w-full text-sm">
              <thead className="text-left text-xs uppercase tracking-wide text-black/40 dark:text-white/40">
                <tr>
                  <th className={thClass}>Name</th>
                  <th className={thClass}>Job title</th>
                  <th className={thClass}>Department</th>
                  <th className={thClass}>Project / Team</th>
                  <th className={thClass}>Email</th>
                </tr>
              </thead>
              <tbody>
                {visibleMembers.map((m) => (
                  <tr key={m.id} className="border-t border-black/5 dark:border-white/10">
                    <td className={tdClass}>
                      <div className="font-medium">{m.display_name}</div>
                      {m.display_name !== m.username && (
                        <div className="text-xs text-black/40 dark:text-white/40">{m.username}</div>
                      )}
                    </td>
                    <td className={`${tdClass} text-black/70 dark:text-white/70`}>{m.job_title || "—"}</td>
                    <td className={`${tdClass} text-black/70 dark:text-white/70`}>{m.department_name ?? "—"}</td>
                    <td className={`${tdClass} text-black/70 dark:text-white/70`}>{m.placement || "—"}</td>
                    <td className={`${tdClass} text-black/70 dark:text-white/70`}>
                      {m.email ? (
                        <a href={`mailto:${m.email}`} className="hover:underline">
                          {m.email}
                        </a>
                      ) : (
                        "—"
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="mb-8">
        <div className="flex items-baseline justify-between gap-3 mb-2">
          <SectionLabel>Inventory ({visibleItems.length})</SectionLabel>
          {inventoryHref && (
            <Link href={inventoryHref} className="text-xs text-accent dark:text-blue-300 hover:underline shrink-0">
              Open Inventory →
            </Link>
          )}
        </div>
        {visibleItems.length === 0 ? (
          <p className="text-sm text-black/50 dark:text-white/50">
            {selected
              ? `No items tagged to ${selected.name} or its projects.`
              : "No items are tagged to these departments, their projects or teams yet."}
          </p>
        ) : (
          <>
            <p className="text-xs text-black/50 dark:text-white/50 mb-2">Total value: {perCurrency(visibleItems)}</p>
            <div className={`${cardClass} overflow-x-auto`}>
              <table className="w-full text-sm">
                <thead className="text-left text-xs uppercase tracking-wide text-black/40 dark:text-white/40">
                  <tr>
                    <th className={thClass}>Item</th>
                    <th className={thClass}>Type</th>
                    <th className={`${thClass} text-right`}>Quantity</th>
                    <th className={`${thClass} text-right`}>Value</th>
                    <th className={thClass}>Assigned to</th>
                    <th className={thClass}>Location</th>
                  </tr>
                </thead>
                <tbody>
                  {visibleItems.map((i) => (
                    <tr key={i.id} className="border-t border-black/5 dark:border-white/10">
                      <td className={`${tdClass} font-medium`}>{i.name}</td>
                      <td className={tdClass}>
                        <span
                          className={`text-[10px] font-semibold uppercase tracking-wide rounded-full px-2 py-0.5 whitespace-nowrap ${ASSET_TYPE_BADGE_CLASS[i.asset_type]}`}
                        >
                          {ASSET_TYPE_LABELS[i.asset_type]}
                        </span>
                      </td>
                      <td className={`${tdClass} text-right tabular-nums whitespace-nowrap`}>
                        {i.quantity} {i.quantity_unit}
                      </td>
                      <td className={`${tdClass} text-right tabular-nums whitespace-nowrap`}>
                        {formatMoney(i.value, i.currency)}
                      </td>
                      <td className={`${tdClass} text-black/70 dark:text-white/70`}>{i.tagged_to || "—"}</td>
                      <td className={`${tdClass} text-black/70 dark:text-white/70`}>{i.location || "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </section>

      <section className="mb-8">
        <SectionLabel className="mb-2">Projects &amp; budgets ({visibleProjects.length})</SectionLabel>
        {visibleProjects.length === 0 ? (
          <p className="text-sm text-black/50 dark:text-white/50">
            {selected ? `No projects in ${selected.name} that you can see.` : "No projects to show yet."}
          </p>
        ) : (
          <>
            <p className="text-xs text-black/50 dark:text-white/50 mb-2">
              Budget: {joinPerCurrency(budgetTotals)} · Spent: {joinPerCurrency(spentTotals)} · Left:{" "}
              {joinPerCurrency(leftTotals)}
              {otherSpendTotals.size > 0 && <> · Also spent in other currencies: {joinPerCurrency(otherSpendTotals)}</>}
            </p>
            <div className={`${cardClass} overflow-x-auto`}>
              <table className="w-full text-sm">
                <thead className="text-left text-xs uppercase tracking-wide text-black/40 dark:text-white/40">
                  <tr>
                    <th className={thClass}>Project</th>
                    <th className={thClass}>Department</th>
                    <th className={thClass}>Status</th>
                    <th className={thClass}>Head</th>
                    <th className={`${thClass} text-right`}>Budget</th>
                    <th className={`${thClass} text-right`}>Spent</th>
                    <th className={`${thClass} text-right`}>Left</th>
                  </tr>
                </thead>
                <tbody>
                  {visibleProjects.map((p) => {
                    const left = p.budget === null ? null : p.budget - p.spent;
                    const usedPct = p.budget !== null && p.budget > 0 ? Math.min(100, (p.spent / p.budget) * 100) : null;
                    return (
                      <tr key={p.id} className="border-t border-black/5 dark:border-white/10 align-top">
                        <td className={tdClass}>
                          <Link href={p.href} className="font-medium text-accent dark:text-blue-300 hover:underline">
                            {p.name}
                          </Link>
                        </td>
                        <td className={`${tdClass} text-black/70 dark:text-white/70`}>{p.department_name}</td>
                        <td className={tdClass}>
                          <span
                            className={`text-[10px] font-semibold uppercase tracking-wide rounded-full px-2 py-0.5 whitespace-nowrap ${PROJECT_STATUS_BADGE_CLASS[p.status]}`}
                          >
                            {PROJECT_STATUS_LABELS[p.status]}
                          </span>
                        </td>
                        <td className={`${tdClass} text-black/70 dark:text-white/70`}>{p.head ?? "—"}</td>
                        <td className={`${tdClass} text-right tabular-nums whitespace-nowrap`}>
                          {p.budget === null ? "—" : formatMoney(p.budget, p.currency)}
                        </td>
                        <td className={`${tdClass} text-right tabular-nums whitespace-nowrap`}>
                          {formatMoney(p.spent, p.currency)}
                          {p.other_spend.map((o) => (
                            <div key={o.currency} className="text-xs text-black/40 dark:text-white/40">
                              + {formatMoney(o.amount, o.currency)}
                            </div>
                          ))}
                          {usedPct !== null && (
                            <div
                              className="mt-1 ml-auto h-1 w-20 rounded-full bg-black/5 dark:bg-white/10 overflow-hidden"
                              title={`${Math.round((p.spent / (p.budget ?? 1)) * 100)}% of budget used`}
                            >
                              <div
                                className={`h-full ${left !== null && left < 0 ? "bg-red-500" : "bg-accent"}`}
                                style={{ width: `${usedPct}%` }}
                              />
                            </div>
                          )}
                        </td>
                        <td
                          className={`${tdClass} text-right tabular-nums whitespace-nowrap ${
                            left !== null && left < 0 ? "text-red-600 dark:text-red-400 font-medium" : ""
                          }`}
                        >
                          {left === null ? "—" : formatMoney(left, p.currency)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}
      </section>
    </div>
  );
}
