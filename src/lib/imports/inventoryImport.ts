import { query } from "@/lib/db";
import { createInventoryItem, updateInventoryItem, type InventoryItemInput } from "@/lib/inventory";
import { ASSET_TYPES, ASSET_TYPE_LABELS, type AssetType } from "@/lib/inventoryDisplay";
import { listFacilities } from "@/lib/facilities";
import { listProjects, listTeams } from "@/lib/projects";
import { listDepartments } from "@/lib/org";
import { resolveDepartmentId } from "@/lib/orgScope";
import { listCurrencies } from "@/lib/currencies";
import { getAdminLevelRecipientEmails, sendMail } from "@/lib/mailer";
import { isAdminLevel } from "@/lib/users";
import { importSummaryEmail } from "@/lib/imports/importEmails";
import { ImportRowError, idByName, numberOf, textOf, type AppliedRow, type ImportDefinition, type ImportRow, type ImportRunContext } from "@/lib/imports/context";
import type { ImportColumn } from "@/lib/imports/types";
import type { ReportRow } from "@/lib/reports/types";
import { moneyDecimalsError } from "@/lib/moneyPrecision";

// Inventory items import (0.5.25). The same rules as the item form (POST
// /api/inventory) and its edit (PUT /api/inventory/[id]): Admin-level only,
// a name is required; project / team / department are set when an item is
// added (the edit doesn't re-tag it, so neither does an update here), and a
// project or team decides the department (resolveDepartmentId). A
// depreciating asset's current value is worked out from cost, purchase date
// and useful life, so that cell is ignored for one (with a warning).
// Emails: the form emails the Admins who get inventory emails about each
// item; the import sends them ONE summary. Matched by ID.

const ASSET_CHOICES = ASSET_TYPES.map((t) => ASSET_TYPE_LABELS[t]);

const COLUMNS: ImportColumn[] = [
  {
    key: "id",
    header: "ID",
    type: "integer",
    note: "Leave blank for a new item. Filled in by Download current records; with Update existing records on, finds that item.",
  },
  { key: "name", header: "Name", type: "text", required: "always" },
  { key: "asset_type", header: "Asset type", type: "choice", choices: ASSET_CHOICES, note: "Default Consumable." },
  { key: "quantity", header: "Quantity", type: "integer", note: "Default 1." },
  { key: "unit", header: "Unit", type: "text", note: "Default pcs." },
  { key: "purchase_cost", header: "Purchase cost", type: "number", note: "Up to the currency's decimals: 3 for OMR (e.g. 850.500), 2 for USD." },
  { key: "currency", header: "Currency", type: "text", note: "A currency code the app knows. Default OMR." },
  { key: "purchase_date", header: "Purchase date", type: "date" },
  { key: "current_value", header: "Current value", type: "number", note: "Fixed assets and consumables. A depreciating asset's is worked out." },
  { key: "useful_life_months", header: "Useful life (months)", type: "integer", note: "Depreciating assets." },
  { key: "location", header: "Location", type: "text" },
  { key: "facility", header: "Facility", type: "text", note: "A facility's name as in the app (optional)." },
  { key: "notes", header: "Notes", type: "text" },
  { key: "project", header: "Project", type: "text", note: "New items only: a project's name. Sets the department." },
  { key: "team", header: "Team", type: "text", note: "New items only: a team's name (within the Project, if given)." },
  { key: "department", header: "Department", type: "text", note: "New items only, when there's no project or team." },
];

const HEADER: Record<string, string> = Object.fromEntries(COLUMNS.map((c) => [c.key, c.header]));

// The stored values (not the live depreciation the list shows), so an
// exported file comes back unchanged.
type StoredItem = {
  id: number;
  name: string;
  asset_type: AssetType;
  quantity: number;
  quantity_unit: string;
  purchase_cost: string | null;
  currency: string;
  purchase_date: string | null;
  current_value: string | null;
  useful_life_months: number | null;
  location: string;
  facility_id: number | null;
  facility_name: string | null;
  notes: string;
  project_id: number | null;
  project_name: string | null;
  team_id: number | null;
  team_name: string | null;
  department_id: number | null;
  department_name: string | null;
};
const STORED_SELECT = `
  SELECT i.id, i.name, i.asset_type, i.quantity, i.quantity_unit, i.purchase_cost, i.currency, i.purchase_date,
         i.current_value, i.useful_life_months, i.location, i.facility_id, f.name AS facility_name, i.notes,
         i.project_id, pr.name AS project_name, i.team_id, tm.name AS team_name, i.department_id, d.name AS department_name
  FROM inventory_items i
  LEFT JOIN facilities f ON f.id = i.facility_id
  LEFT JOIN projects pr ON pr.id = i.project_id
  LEFT JOIN teams tm ON tm.id = i.team_id
  LEFT JOIN departments d ON d.id = i.department_id`;

type EmailList = { added: string[]; updated: string[] };
function emailList(ctx: ImportRunContext): EmailList {
  let list = ctx.scratch.get("inventory") as EmailList | undefined;
  if (!list) {
    list = { added: [], updated: [] };
    ctx.scratch.set("inventory", list);
  }
  return list;
}

const num = (v: string | null) => (v === null ? null : Number(v));

function fromStored(i: StoredItem | null): InventoryItemInput {
  return {
    name: i?.name ?? "",
    assetType: i?.asset_type ?? "consumable",
    quantity: i?.quantity ?? 1,
    quantityUnit: i?.quantity_unit ?? "pcs",
    purchaseCost: num(i?.purchase_cost ?? null),
    currency: i?.currency ?? "OMR",
    purchaseDate: i?.purchase_date ?? null,
    currentValue: num(i?.current_value ?? null),
    usefulLifeMonths: i?.useful_life_months ?? null,
    location: i?.location ?? "",
    facilityId: i?.facility_id ?? null,
    notes: i?.notes ?? "",
  };
}

const FIELD_COLUMN: [keyof InventoryItemInput, string][] = [
  ["name", "name"],
  ["assetType", "asset_type"],
  ["quantity", "quantity"],
  ["quantityUnit", "unit"],
  ["purchaseCost", "purchase_cost"],
  ["currency", "currency"],
  ["purchaseDate", "purchase_date"],
  ["currentValue", "current_value"],
  ["usefulLifeMonths", "useful_life_months"],
  ["location", "location"],
  ["facilityId", "facility"],
  ["notes", "notes"],
];

async function inputFrom(row: ImportRow, base: InventoryItemInput, ctx: ImportRunContext): Promise<InventoryItemInput> {
  const next: InventoryItemInput = { ...base };
  next.name = textOf(row, "name") ?? base.name;
  const typeLabel = textOf(row, "asset_type");
  if (typeLabel !== null) next.assetType = ASSET_TYPES.find((t) => ASSET_TYPE_LABELS[t] === typeLabel) ?? base.assetType;
  const quantity = numberOf(row, "quantity");
  if (quantity !== null) {
    if (quantity < 0) throw new ImportRowError("Quantity can't be negative", HEADER.quantity);
    next.quantity = quantity;
  }
  next.quantityUnit = textOf(row, "unit") ?? base.quantityUnit;
  for (const [field, col] of [
    ["purchaseCost", "purchase_cost"],
    ["currentValue", "current_value"],
  ] as const) {
    const v = numberOf(row, col);
    if (v === null) continue;
    if (v < 0) throw new ImportRowError(`${HEADER[col]} can't be negative`, HEADER[col]);
    next[field] = v;
  }
  const life = numberOf(row, "useful_life_months");
  if (life !== null) {
    if (life < 1) throw new ImportRowError("Useful life must be at least 1 month", HEADER.useful_life_months);
    next.usefulLifeMonths = life;
  }
  next.purchaseDate = textOf(row, "purchase_date") ?? base.purchaseDate;
  next.location = textOf(row, "location") ?? base.location;
  next.notes = textOf(row, "notes") ?? base.notes;
  const currency = textOf(row, "currency");
  if (currency !== null) {
    const code = currency.trim().toUpperCase();
    const known = await ctx.memo("inventory:currencies", listCurrencies);
    if (!known.includes(code)) throw new ImportRowError(`"${currency}" isn't a currency the app knows; add it in the app first`, HEADER.currency);
    next.currency = code;
  }
  const facility = textOf(row, "facility");
  if (facility !== null) {
    next.facilityId = await idByName(ctx, { memoKey: "facilities", what: "facility", column: HEADER.facility, name: facility, load: () => listFacilities() });
  }
  // A depreciating asset's value is worked out live; what's stored isn't used.
  if (next.assetType === "depreciating" && numberOf(row, "current_value") !== null) {
    ctx.warn(HEADER.current_value, "A depreciating asset's current value is worked out from cost, purchase date and useful life; this cell was ignored.");
    next.currentValue = base.currentValue;
  }
  // 0.5.61: no more decimals than the currency has (12.345 OMR, 10.05 USD),
  // the same rule as the form and its route.
  for (const [field, col] of [
    ["purchaseCost", "purchase_cost"],
    ["currentValue", "current_value"],
  ] as const) {
    const error = moneyDecimalsError(next.currency, { [HEADER[col]]: next[field] });
    if (error) throw new ImportRowError(error, HEADER[col]);
  }
  return next;
}

// Project / team / department for a new item, by name.
async function tagsFrom(row: ImportRow, ctx: ImportRunContext) {
  const projectName = textOf(row, "project");
  const teamName = textOf(row, "team");
  const departmentName = textOf(row, "department");
  const projectId = projectName
    ? await idByName(ctx, { memoKey: "projects", what: "project", column: HEADER.project, name: projectName, load: () => listProjects() })
    : null;
  let teamId: number | null = null;
  if (teamName) {
    const teams = await ctx.memo("inventory:teams", () => listTeams());
    const matches = teams.filter(
      (t) => t.name.trim().toLowerCase() === teamName.trim().toLowerCase() && (projectId === null || t.project_id === projectId)
    );
    if (matches.length === 0) {
      throw new ImportRowError(projectId ? `"${projectName}" has no team called "${teamName}"` : `There's no team called "${teamName}"`, HEADER.team);
    }
    if (matches.length > 1) throw new ImportRowError(`More than one team is called "${teamName}"; give its Project too`, HEADER.team);
    teamId = matches[0].id;
  }
  const departmentId = departmentName
    ? await idByName(ctx, { memoKey: "departments", what: "department", column: HEADER.department, name: departmentName, load: () => listDepartments() })
    : null;
  if (departmentId !== null && (projectId !== null || teamId !== null)) {
    const derived = await resolveDepartmentId({ projectId, teamId, departmentId: null });
    if (derived !== null && derived !== departmentId) {
      ctx.warn(HEADER.department, `The ${projectId !== null ? "project" : "team"} decides the department, so "${departmentName}" was ignored.`);
    }
  }
  return { projectId, teamId, departmentId };
}

async function addItem(row: ImportRow, ctx: ImportRunContext): Promise<AppliedRow> {
  const input = await inputFrom(row, fromStored(null), ctx);
  const tags = await tagsFrom(row, ctx);
  const item = await createInventoryItem({ ...input, ...tags });
  emailList(ctx).added.push(item.name);
  return { action: "add", label: item.name, changes: [] };
}

async function updateItem(row: ImportRow, id: number, ctx: ImportRunContext): Promise<AppliedRow> {
  const res = await query<StoredItem>(`${STORED_SELECT} WHERE i.id = $1`, [id]);
  const existing = res.rows[0];
  if (!existing) throw new ImportRowError(`There's no inventory item with ID ${id}`, HEADER.id);
  if (!ctx.update) {
    throw new ImportRowError(`ID ${id} is an existing item. Turn on "Update existing records" to update it, or clear the ID to add a new one.`, HEADER.id);
  }
  // The edit form doesn't re-tag an item; a different tag is a problem, not
  // something silently dropped.
  for (const [col, current] of [
    ["project", existing.project_name],
    ["team", existing.team_name],
    ["department", existing.department_name],
  ] as const) {
    const v = textOf(row, col);
    if (v !== null && v.trim().toLowerCase() !== (current ?? "").trim().toLowerCase()) {
      throw new ImportRowError(`${HEADER[col]} is set when an item is added and can't be changed by import`, HEADER[col]);
    }
  }
  const before = fromStored(existing);
  const next = await inputFrom(row, before, ctx);
  const changes = FIELD_COLUMN.filter(([f]) => (next[f] ?? null) !== (before[f] ?? null)).map(([, col]) => HEADER[col]);
  if (changes.length === 0) return { action: "unchanged", label: existing.name, changes };
  const item = await updateInventoryItem(id, next);
  if (!item) throw new ImportRowError("This item no longer exists", HEADER.id);
  emailList(ctx).updated.push(item.name);
  return { action: "update", label: item.name, changes };
}

export const inventoryImport: ImportDefinition = {
  catalog: {
    key: "inventory",
    label: "Inventory items",
    group: "Inventory",
    description:
      "Adds inventory items (type, quantity, cost, value, location, facility), tagged to a project, team or department. The Admins who get inventory emails get one summary.",
    columns: COLUMNS,
    matchColumn: "id",
    updateNote:
      "A row with an ID updates that item (Download current records fills IDs in). Filled-in cells replace the current value; blank cells leave it as it is. Project, team and department can't change.",
    canExport: true,
  },

  // The item form is Admin-level only.
  async canRun(session) {
    return isAdminLevel(session.role);
  },

  async applyRow(row, ctx) {
    const id = numberOf(row, "id");
    return id === null ? addItem(row, ctx) : updateItem(row, id, ctx);
  },

  async afterCommit(ctx) {
    const list = emailList(ctx);
    if (list.added.length + list.updated.length === 0) return;
    const recipients = await getAdminLevelRecipientEmails("inventory");
    const { subject, html } = importSummaryEmail({ area: "Inventory", noun: "item", who: ctx.actor.username, ...list });
    await sendMail({ to: recipients, subject, html });
  },

  async exportRows() {
    const res = await query<StoredItem>(`${STORED_SELECT} ORDER BY i.name, i.id`);
    return res.rows.map(
      (i): ReportRow => ({
        id: i.id,
        name: i.name,
        asset_type: ASSET_TYPE_LABELS[i.asset_type],
        quantity: i.quantity,
        unit: i.quantity_unit,
        purchase_cost: i.purchase_cost,
        currency: i.currency,
        purchase_date: i.purchase_date,
        current_value: i.asset_type === "depreciating" ? null : i.current_value,
        useful_life_months: i.useful_life_months,
        location: i.location,
        facility: i.facility_name,
        notes: i.notes,
        project: i.project_name,
        team: i.team_name,
        department: i.department_name,
      })
    );
  },
};
