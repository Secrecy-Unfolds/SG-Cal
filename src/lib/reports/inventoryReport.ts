import { ASSET_TYPES, ASSET_TYPE_LABELS, listInventoryItemsForReport, type AssetType } from "@/lib/inventory";
import { canAccessModule } from "@/lib/orgModules";
import { getDepartmentById } from "@/lib/org";
import { getFacilityById } from "@/lib/facilities";
import { formatMoney } from "@/lib/procurementDisplay";
import { todayMuscat } from "@/lib/planTiming";
import {
  addTo,
  dateRangeParams,
  describeRange,
  idParam,
  oneOfParam,
  type ReportDefinition,
} from "@/lib/reports/context";
import type { ReportColumn, ReportRow } from "@/lib/reports/types";
import { formatAmount, roundMoney } from "@/lib/moneyPrecision";

// "Inventory categories (fixed, depereciating with filters)" — the user's own
// addition to the first batch, 2026-11-17. The items this viewer's Inventory
// page lists (same module access, same Team/Project narrowing), grouped by
// category, with cost, current value (computed live for depreciating assets)
// and depreciation so far.

// A summary figure, per currency. A currency only gets an entry once an item
// in it has that figure recorded, so "—" means nothing was recorded at all.
function perCurrency(totals: Map<string, number>): string {
  if (totals.size === 0) return "—";
  return Array.from(totals, ([c, v]) => formatMoney(v, c)).join(" · ");
}

// pg NUMERIC (a string) to a number. Null, meaning nothing recorded, stays
// null and never becomes 0.
function amount(raw: string | null): number | null {
  if (raw === null) return null;
  const n = parseFloat(raw);
  return Number.isFinite(n) ? n : null;
}

// Adds an item's figure to a sum that stays null until some item has one.
function plus(sum: number | null, value: number | null): number | null {
  return value === null ? sum : (sum ?? 0) + value;
}

// 0.5.61: in the currency's decimals (12.345 OMR), where it was always 2.
const toCell = (n: number | null, currency: string) => (n === null ? null : formatAmount(n, currency));

// One "By category" row (a category in one currency) while it's added up.
// 0.5.38: before this, the sums started at 0 and an item with no cost added
// 0, so a category whose items had no cost showed "0.00 OMR" while the
// summary above said "—". Now each sum starts as null and only items with
// that figure recorded are added. A category with no costs at all shows "—"
// (the PDF's null cell), like the summary. The missing* counts are for the
// "Not recorded" column.
type CategoryTotals = {
  category: AssetType;
  currency: string;
  items: number;
  cost: number | null;
  value: number | null;
  depreciation: number | null;
  missingCost: number;
  missingValue: number;
  missingDepreciation: number;
};

// The "Not recorded" column (0.5.38). When only some of a category's items
// have a cost, the sum adds just those. That is the right figure, and the
// summary adds the same items. This column says how many items were left
// out ("Purchase cost: 1 of 3"), so the sum isn't taken for the whole
// category's total. Chosen over two other options: leaving the sum
// unexplained, which reads as a full total, or a count column for each
// figure, which adds three columns that are usually empty. Depreciation is
// counted for depreciating assets only, the one category it applies to. It
// needs both a cost and a current value, so an item missing either one is
// left out of it. Null ("—") when every item has every figure.
function notRecordedNote(g: CategoryTotals): string | null {
  const parts: string[] = [];
  const add = (label: string, missing: number) => {
    if (missing > 0) parts.push(`${label}: ${missing} of ${g.items}`);
  };
  add("Purchase cost", g.missingCost);
  add("Current value", g.missingValue);
  if (g.category === "depreciating") add("Depreciation", g.missingDepreciation);
  return parts.length > 0 ? parts.join(" · ") : null;
}

const ITEM_COLUMNS: ReportColumn[] = [
  { key: "name", header: "Item", type: "text", width: 2.2 },
  { key: "category", header: "Category", type: "text", width: 1.4 },
  { key: "quantity", header: "Qty", type: "integer", width: 0.6 },
  { key: "unit", header: "Unit", type: "text", width: 0.6 },
  { key: "purchase_date", header: "Purchased", type: "date", width: 1.1 },
  { key: "purchase_cost", header: "Purchase cost", type: "money", currencyKey: "currency", width: 1.3 },
  { key: "current_value", header: "Current value", type: "money", currencyKey: "currency", width: 1.3 },
  { key: "depreciation", header: "Depreciation", type: "money", currencyKey: "currency", width: 1.3 },
  { key: "useful_life_months", header: "Useful life (months)", type: "integer", width: 0.9 },
  { key: "currency", header: "Currency", type: "text", width: 0.7 },
  { key: "department", header: "Department", type: "text", width: 1.5 },
  { key: "project", header: "Project", type: "text", width: 1.2 },
  { key: "team", header: "Team", type: "text", width: 1 },
  { key: "location", header: "Facility / location", type: "text", width: 1.4 },
];

export const inventoryReport: ReportDefinition = {
  catalog: {
    key: "inventory",
    label: "Inventory by category",
    group: "Inventory",
    description:
      "Items grouped by category (fixed, depreciating, consumable) with purchase cost, current value and depreciation so far.",
    fields: [
      {
        key: "assetType",
        label: "Category",
        type: "select",
        allLabel: "All categories",
        options: ASSET_TYPES.map((t) => ({ value: t, label: ASSET_TYPE_LABELS[t] })),
      },
      { key: "departmentId", label: "Department", type: "source", source: "departments", allLabel: "All departments" },
      { key: "facilityId", label: "Facility", type: "source", source: "facilities", allLabel: "All facilities" },
      { key: "from", label: "Purchased from", type: "date" },
      { key: "to", label: "Purchased to", type: "date" },
    ],
  },

  async canRun(ctx) {
    return ctx.isAdmin || canAccessModule(ctx.session, "inventory");
  },

  async build(params, ctx) {
    const assetType = oneOfParam<AssetType>(params, "assetType", "Category", ASSET_TYPES);
    const departmentId = idParam(params, "departmentId", "Department");
    const facilityId = idParam(params, "facilityId", "Facility");
    const { from, to } = dateRangeParams(params, false, { from: "Purchased from", to: "Purchased to" });

    const [items, department, facility] = await Promise.all([
      listInventoryItemsForReport(await ctx.recordScope(), {
        assetType,
        departmentId,
        facilityId,
        purchasedFrom: from,
        purchasedTo: to,
      }),
      departmentId ? getDepartmentById(departmentId) : Promise.resolve(null),
      facilityId ? getFacilityById(facilityId) : Promise.resolve(null),
    ]);

    const cost = new Map<string, number>();
    const value = new Map<string, number>();
    const depreciation = new Map<string, number>();
    // Per category and currency, in category order. The summary maps above
    // and these rows add up the same items, so the summary is always the
    // sum of the table (0.5.38).
    const byCategory = new Map<string, CategoryTotals>();

    const rows: ReportRow[] = items.map((i) => {
      const purchaseCost = amount(i.purchase_cost);
      const currentValue = amount(i.current_value);
      // Only depreciating assets lose value on a schedule; a fixed or
      // consumable item's value is whatever was entered by hand.
      const lost =
        i.asset_type === "depreciating" && purchaseCost !== null && currentValue !== null
          ? roundMoney(purchaseCost - currentValue, i.currency)
          : null;

      if (purchaseCost !== null) addTo(cost, i.currency, purchaseCost);
      if (currentValue !== null) addTo(value, i.currency, currentValue);
      if (lost !== null) addTo(depreciation, i.currency, lost);
      const key = `${i.asset_type}|${i.currency}`;
      const group: CategoryTotals = byCategory.get(key) ?? {
        category: i.asset_type,
        currency: i.currency,
        items: 0,
        cost: null,
        value: null,
        depreciation: null,
        missingCost: 0,
        missingValue: 0,
        missingDepreciation: 0,
      };
      group.items += 1;
      group.cost = plus(group.cost, purchaseCost);
      group.value = plus(group.value, currentValue);
      group.depreciation = plus(group.depreciation, lost);
      if (purchaseCost === null) group.missingCost += 1;
      if (currentValue === null) group.missingValue += 1;
      if (lost === null) group.missingDepreciation += 1;
      byCategory.set(key, group);

      // The CSV's rows: raw values, null (an empty cell) where nothing is
      // recorded, never 0.
      return {
        name: i.name,
        category: ASSET_TYPE_LABELS[i.asset_type],
        quantity: i.quantity,
        unit: i.quantity_unit,
        purchase_date: i.purchase_date,
        purchase_cost: i.purchase_cost,
        current_value: toCell(currentValue, i.currency),
        depreciation: toCell(lost, i.currency),
        useful_life_months: i.asset_type === "depreciating" ? i.useful_life_months : null,
        currency: i.currency,
        department: i.department_name,
        project: i.project_name,
        team: i.team_name,
        location: i.facility_name ?? (i.location || null),
      };
    });

    const categoryRows: ReportRow[] = ASSET_TYPES.flatMap((t) =>
      [...byCategory.values()]
        .filter((g) => g.category === t)
        .sort((a, b) => a.currency.localeCompare(b.currency))
        .map((g) => ({
          category: ASSET_TYPE_LABELS[g.category],
          items: g.items,
          cost: toCell(g.cost, g.currency),
          value: toCell(g.value, g.currency),
          depreciation: g.category === "depreciating" ? toCell(g.depreciation, g.currency) : null,
          currency: g.currency,
          not_recorded: notRecordedNote(g),
        }))
    );

    const itemsTable = {
      kind: "table" as const,
      title: "Items",
      columns: ITEM_COLUMNS,
      rows,
      emptyText: "No items match these filters.",
    };

    return {
      title: "Inventory by Category",
      subtitle: [
        `Category: ${assetType ? ASSET_TYPE_LABELS[assetType] : "All"}`,
        `Department: ${department?.name ?? "All"}`,
        `Facility: ${facility?.name ?? "All"}`,
        `Purchased: ${describeRange(from, to, "any date")}`,
      ].join(" · "),
      filenameBase: `inventory-report-${todayMuscat()}`,
      landscape: true,
      summary: [
        { label: "Items", value: String(items.length) },
        { label: "Purchase cost", value: perCurrency(cost) },
        { label: "Current value", value: perCurrency(value) },
        { label: "Depreciation so far", value: perCurrency(depreciation) },
      ],
      sections: [
        {
          kind: "table",
          title: "By category",
          columns: [
            { key: "category", header: "Category", type: "text", width: 2 },
            { key: "items", header: "Items", type: "integer" },
            { key: "cost", header: "Purchase cost", type: "money", currencyKey: "currency", width: 1.5 },
            { key: "value", header: "Current value", type: "money", currencyKey: "currency", width: 1.5 },
            { key: "depreciation", header: "Depreciation", type: "money", currencyKey: "currency", width: 1.5 },
            { key: "currency", header: "Currency", type: "text" },
            { key: "not_recorded", header: "Not recorded", type: "text", width: 2.5 },
          ],
          rows: categoryRows,
          emptyText: "No items match these filters.",
        },
        itemsTable,
      ],
      csv: itemsTable,
    };
  },
};
