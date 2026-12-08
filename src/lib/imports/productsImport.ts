import { query } from "@/lib/db";
import { createProduct, getProductById, listProducts, updateProduct, type ProductInput, type ProductRow } from "@/lib/procurement";
import { PROCUREMENT_STATUSES, PROCUREMENT_STATUS_LABELS, type ProcurementStatus } from "@/lib/procurementDisplay";
import { listProjects } from "@/lib/projects";
import { listCurrencies } from "@/lib/currencies";
import { getAdminLevelRecipientEmails, sendMail } from "@/lib/mailer";
import { isAdminLevel } from "@/lib/users";
import { lookalike } from "@/lib/imports/similarity";
import { importSummaryEmail } from "@/lib/imports/importEmails";
import {
  ImportRowError,
  booleanOf,
  idByName,
  numberOf,
  textOf,
  type AppliedRow,
  type ImportDefinition,
  type ImportRow,
  type ImportRunContext,
} from "@/lib/imports/context";
import type { ImportColumn } from "@/lib/imports/types";
import { moneyDecimalsError } from "@/lib/moneyPrecision";

// Procurement products import (0.5.24). The same rules as the product form
// (POST /api/procurement/products) and its edit (PUT .../products/[id]):
// Admin-level only, a name is required, quantity at least 1, the status one
// of the app's list. The picture and the preferred vendor stay on the
// product page (a preferred vendor must be one already added to it).
// Emails: the form emails the Admins who get procurement emails about each
// product (unless its emails are muted); the import sends them ONE summary.
// Matched by ID (from "Download current records"). The same product can be
// bought again, so a new row with an existing name is a warning, not a
// problem.

const STATUS_CHOICES = PROCUREMENT_STATUSES.map((s) => PROCUREMENT_STATUS_LABELS[s]);

const COLUMNS: ImportColumn[] = [
  {
    key: "id",
    header: "ID",
    type: "integer",
    note: "Leave blank for a new product. Filled in by Download current records; with Update existing records on, finds that product.",
  },
  { key: "name", header: "Name", type: "text", required: "always" },
  { key: "description", header: "Description", type: "text" },
  { key: "required_for", header: "Required for", type: "text" },
  { key: "project", header: "Project", type: "text", note: "A project's name as in the app (optional)." },
  { key: "required_by", header: "Required by", type: "date" },
  { key: "quantity", header: "Quantity", type: "integer", note: "At least 1. Default 1." },
  { key: "unit", header: "Unit", type: "text", note: "Default pcs." },
  { key: "unit_price", header: "Unit price", type: "number", note: "Up to the currency's decimals: 3 for OMR (e.g. 850.500), 2 for USD." },
  { key: "shipping_cost", header: "Shipping cost", type: "number", note: "Up to the currency's decimals: 3 for OMR (e.g. 850.500), 2 for USD." },
  { key: "customs_cost", header: "Customs cost", type: "number", note: "Up to the currency's decimals: 3 for OMR (e.g. 850.500), 2 for USD." },
  { key: "currency", header: "Currency", type: "text", note: "A currency code the app knows. Default OMR." },
  { key: "purchase_date_expected", header: "Expected purchase date", type: "date" },
  { key: "expected_arrival", header: "Expected arrival", type: "date" },
  { key: "status", header: "Status", type: "choice", choices: STATUS_CHOICES, note: "Default Planning." },
  { key: "customs_notes", header: "Customs notes", type: "text" },
  { key: "preference_remarks", header: "Preference remarks", type: "text" },
  { key: "mute_emails", header: "Mute emails", type: "boolean", note: "yes: no procurement emails about this product." },
];

const HEADER: Record<string, string> = Object.fromEntries(COLUMNS.map((c) => [c.key, c.header]));

type EmailList = { added: string[]; updated: string[] };
function emailList(ctx: ImportRunContext): EmailList {
  let list = ctx.scratch.get("products") as EmailList | undefined;
  if (!list) {
    list = { added: [], updated: [] };
    ctx.scratch.set("products", list);
  }
  return list;
}

function statusFrom(label: string | null): ProcurementStatus | null {
  return label === null ? null : PROCUREMENT_STATUSES.find((s) => PROCUREMENT_STATUS_LABELS[s] === label) ?? null;
}

const num = (v: string | null) => (v === null ? null : Number(v));

function fromRecord(p: ProductRow | null): ProductInput {
  return {
    name: p?.name ?? "",
    pictureUrl: p?.picture_url ?? null,
    description: p?.description ?? "",
    requiredFor: p?.required_for ?? "",
    projectId: p?.project_id ?? null,
    requiredBy: p?.required_by ?? null,
    quantityNeeded: p?.quantity_needed ?? 1,
    quantityUnit: p?.quantity_unit ?? "pcs",
    customsNotes: p?.customs_notes ?? "",
    unitPrice: num(p?.unit_price ?? null),
    shippingCost: num(p?.shipping_cost ?? null),
    customsCost: num(p?.customs_cost ?? null),
    currency: p?.currency ?? "OMR",
    purchaseDateExpected: p?.purchase_date_expected ?? null,
    expectedArrival: p?.expected_arrival ?? null,
    status: p?.status ?? "planning",
    preferenceRemarks: p?.preference_remarks ?? "",
    notificationsMuted: p?.notifications_muted ?? false,
  };
}

// Which row column holds each field, for the "Changes" list.
const FIELD_COLUMN: [keyof ProductInput, string][] = [
  ["name", "name"],
  ["description", "description"],
  ["requiredFor", "required_for"],
  ["projectId", "project"],
  ["requiredBy", "required_by"],
  ["quantityNeeded", "quantity"],
  ["quantityUnit", "unit"],
  ["unitPrice", "unit_price"],
  ["shippingCost", "shipping_cost"],
  ["customsCost", "customs_cost"],
  ["currency", "currency"],
  ["purchaseDateExpected", "purchase_date_expected"],
  ["expectedArrival", "expected_arrival"],
  ["status", "status"],
  ["customsNotes", "customs_notes"],
  ["preferenceRemarks", "preference_remarks"],
  ["notificationsMuted", "mute_emails"],
];

// The row laid over `base`: a filled-in cell replaces the value, a blank one
// keeps it. Checked the same way as the form.
async function inputFrom(row: ImportRow, base: ProductInput, ctx: ImportRunContext): Promise<ProductInput> {
  const next: ProductInput = { ...base };
  next.name = textOf(row, "name") ?? base.name;
  next.description = textOf(row, "description") ?? base.description;
  next.requiredFor = textOf(row, "required_for") ?? base.requiredFor;
  next.requiredBy = textOf(row, "required_by") ?? base.requiredBy;
  next.quantityUnit = textOf(row, "unit") ?? base.quantityUnit;
  next.purchaseDateExpected = textOf(row, "purchase_date_expected") ?? base.purchaseDateExpected;
  next.expectedArrival = textOf(row, "expected_arrival") ?? base.expectedArrival;
  next.customsNotes = textOf(row, "customs_notes") ?? base.customsNotes;
  next.preferenceRemarks = textOf(row, "preference_remarks") ?? base.preferenceRemarks;
  next.status = statusFrom(textOf(row, "status")) ?? base.status;
  next.notificationsMuted = booleanOf(row, "mute_emails") ?? base.notificationsMuted;

  const quantity = numberOf(row, "quantity");
  if (quantity !== null) {
    if (quantity < 1) throw new ImportRowError("Quantity must be at least 1", HEADER.quantity);
    next.quantityNeeded = quantity;
  }
  for (const [field, col] of [
    ["unitPrice", "unit_price"],
    ["shippingCost", "shipping_cost"],
    ["customsCost", "customs_cost"],
  ] as const) {
    const v = numberOf(row, col);
    if (v === null) continue;
    if (v < 0) throw new ImportRowError(`${HEADER[col]} can't be negative`, HEADER[col]);
    next[field] = v;
  }
  const currency = textOf(row, "currency");
  if (currency !== null) {
    const code = currency.trim().toUpperCase();
    const known = await ctx.memo("products:currencies", listCurrencies);
    if (!known.includes(code)) throw new ImportRowError(`"${currency}" isn't a currency the app knows; add it in the app first`, HEADER.currency);
    next.currency = code;
  }
  const project = textOf(row, "project");
  if (project !== null) {
    next.projectId = await idByName(ctx, { memoKey: "projects", what: "project", column: HEADER.project, name: project, load: () => listProjects() });
  }
  // 0.5.61: no more decimals than the currency has, as on the form.
  for (const [field, col] of [
    ["unitPrice", "unit_price"],
    ["shippingCost", "shipping_cost"],
    ["customsCost", "customs_cost"],
  ] as const) {
    const error = moneyDecimalsError(next.currency, { [HEADER[col]]: next[field] });
    if (error) throw new ImportRowError(error, HEADER[col]);
  }
  return next;
}

async function addProduct(row: ImportRow, ctx: ImportRunContext): Promise<AppliedRow> {
  const input = await inputFrom(row, fromRecord(null), ctx);
  const existing = await query<{ name: string }>(`SELECT name FROM procurement_products`);
  const exact = existing.rows.find((p) => p.name.trim().toLowerCase() === input.name.trim().toLowerCase());
  if (exact) {
    ctx.warn(HEADER.name, `A product called "${exact.name}" already exists; this row adds another one. To change that one instead, give its ID.`);
  } else {
    const similar = lookalike(input.name, existing.rows.map((p) => p.name));
    if (similar) ctx.warn(HEADER.name, `New product "${input.name}" looks like "${similar}". If that's a typo, fix the file; if not, import as is.`);
  }
  const product = await createProduct({ ...input, createdBy: ctx.session.uid });
  if (!product.notifications_muted) emailList(ctx).added.push(product.name);
  return { action: "add", label: product.name, changes: [] };
}

async function updateExisting(row: ImportRow, id: number, ctx: ImportRunContext): Promise<AppliedRow> {
  const existing = await getProductById(id);
  if (!existing) throw new ImportRowError(`There's no product with ID ${id}`, HEADER.id);
  if (!ctx.update) {
    throw new ImportRowError(`ID ${id} is an existing product. Turn on "Update existing records" to update it, or clear the ID to add a new one.`, HEADER.id);
  }
  const before = fromRecord(existing);
  const next = await inputFrom(row, before, ctx);
  const changes = FIELD_COLUMN.filter(([f]) => (next[f] ?? null) !== (before[f] ?? null)).map(([, col]) => HEADER[col]);
  if (changes.length === 0) return { action: "unchanged", label: existing.name, changes };
  const product = await updateProduct(id, { ...next, preferredVendorId: existing.preferred_vendor_id });
  if (!product) throw new ImportRowError("This product no longer exists", HEADER.id);
  if (!product.notifications_muted) emailList(ctx).updated.push(product.name);
  return { action: "update", label: product.name, changes };
}

export const productsImport: ImportDefinition = {
  catalog: {
    key: "products",
    label: "Products",
    group: "Procurement",
    description:
      "Adds products to buy (quantity, prices, dates, status). The Admins who get procurement emails get one summary. Pictures and the preferred vendor are set on the product page.",
    columns: COLUMNS,
    matchColumn: "id",
    updateNote:
      "A row with an ID updates that product (Download current records fills IDs in). Filled-in cells replace the current value; blank cells leave it as it is.",
    canExport: true,
  },

  // The product form is Admin-level only.
  async canRun(session) {
    return isAdminLevel(session.role);
  },

  async applyRow(row, ctx) {
    const id = numberOf(row, "id");
    return id === null ? addProduct(row, ctx) : updateExisting(row, id, ctx);
  },

  async afterCommit(ctx) {
    const list = emailList(ctx);
    if (list.added.length + list.updated.length === 0) return;
    const recipients = await getAdminLevelRecipientEmails("procurement");
    const { subject, html } = importSummaryEmail({ area: "Procurement", noun: "product", who: ctx.actor.username, ...list });
    // One email per recipient (the relay sends to one address at a time).
    await sendMail({ to: recipients, subject, html });
  },

  async exportRows() {
    return (await listProducts()).map((p) => ({
      id: p.id,
      name: p.name,
      description: p.description,
      required_for: p.required_for,
      project: p.project_name,
      required_by: p.required_by,
      quantity: p.quantity_needed,
      unit: p.quantity_unit,
      unit_price: p.unit_price,
      shipping_cost: p.shipping_cost,
      customs_cost: p.customs_cost,
      currency: p.currency,
      purchase_date_expected: p.purchase_date_expected,
      expected_arrival: p.expected_arrival,
      status: PROCUREMENT_STATUS_LABELS[p.status],
      customs_notes: p.customs_notes,
      preference_remarks: p.preference_remarks,
      mute_emails: p.notifications_muted ? "yes" : "no",
    }));
  },
};
