import { query } from "@/lib/db";
import { createCustomer, getCustomerById, listCustomers, updateCustomer, type CustomerRow } from "@/lib/customers";
import { isAdminLevel } from "@/lib/users";
import { lookalike } from "@/lib/imports/similarity";
import { ImportRowError, numberOf, textOf, type AppliedRow, type ImportDefinition, type ImportRow, type ImportRunContext } from "@/lib/imports/context";
import type { ImportColumn } from "@/lib/imports/types";
import { normalizeVatin } from "@/lib/settings";

// Customers import (0.5.22). The same rules as Sales' customer form (POST
// /api/customers) and its edit (PATCH /api/customers/[id]): Admin-level
// only, a name is required, contact / email / address are free text. The
// form sends no email, so neither does the import.
// A row is matched by ID (from "Download current records") or, without one,
// by name: a customer of the same name already exists, so the row is that
// customer (a problem unless "Update existing records" is on), never a
// second one. A new name that looks like an existing one is a warning (a
// likely typo).

const COLUMNS: ImportColumn[] = [
  {
    key: "id",
    header: "ID",
    type: "integer",
    note: "Leave blank for a new customer. Filled in by Download current records; with an ID, the Name can be changed.",
  },
  { key: "name", header: "Name", type: "text", required: "always", note: "Without an ID, a customer of this name is updated, never added twice." },
  { key: "contact", header: "Contact", type: "text", note: "Contact person." },
  { key: "email", header: "Email", type: "text" },
  { key: "address", header: "Address", type: "text" },
  // 0.5.75: a VAT-registered business customer's number, for tax invoices.
  { key: "vatin", header: "VAT number (VATIN)", type: "text", note: "Optional. Letters, digits, spaces and hyphens, up to 30." },
];

const HEADER: Record<string, string> = Object.fromEntries(COLUMNS.map((c) => [c.key, c.header]));
const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

// The VATIN cell, checked like the form's (normalizeVatin); null when blank.
function vatinOf(row: ImportRow): string | null {
  const raw = textOf(row, "vatin");
  if (raw === null) return null;
  const v = normalizeVatin(raw);
  if (v === null) throw new ImportRowError("The VAT number can have letters, digits, spaces and hyphens, up to 30", HEADER.vatin);
  return v;
}

async function update(row: ImportRow, existing: CustomerRow, ctx: ImportRunContext, how: string): Promise<AppliedRow> {
  if (!ctx.update) {
    throw new ImportRowError(`${how}. Turn on "Update existing records" to update it.`, numberOf(row, "id") !== null ? HEADER.id : HEADER.name);
  }
  const next = {
    // Found by its name: the name is how it was found, not a change (a
    // different letter case in the file doesn't rename it). Only a row
    // with an ID can rename.
    name: numberOf(row, "id") !== null ? textOf(row, "name") ?? existing.name : existing.name,
    contact: textOf(row, "contact") ?? existing.contact,
    email: textOf(row, "email") ?? existing.email,
    address: textOf(row, "address") ?? existing.address,
    vatin: vatinOf(row) ?? existing.vatin,
  };
  const changes = (["name", "contact", "email", "address", "vatin"] as const).filter((k) => next[k] !== existing[k]).map((k) => HEADER[k]);
  if (changes.length === 0) return { action: "unchanged", label: existing.name, changes };
  if (next.name !== existing.name) {
    const clash = await query(`SELECT 1 FROM customers WHERE lower(btrim(name)) = lower(btrim($1)) AND id <> $2`, [next.name, existing.id]);
    if (clash.rows.length > 0) throw new ImportRowError(`Another customer is already called "${next.name}"`, HEADER.name);
  }
  await updateCustomer(existing.id, next);
  return { action: "update", label: next.name, changes };
}

export const customersImport: ImportDefinition = {
  catalog: {
    key: "customers",
    label: "Customers",
    group: "Sales",
    description: "Adds customers (name, contact person, email, address). A name that already exists is that customer, never a second one.",
    columns: COLUMNS,
    matchColumn: "name",
    updateNote:
      "A row with an ID, or with an existing customer's name, updates that customer. Filled-in cells replace the current value; blank cells leave it as it is.",
    canExport: true,
  },

  // The customer form is Admin-level only.
  async canRun(session) {
    return isAdminLevel(session.role);
  },

  async applyRow(row, ctx) {
    const name = textOf(row, "name")!;
    const id = numberOf(row, "id");
    if (id !== null) {
      const existing = await getCustomerById(id);
      if (!existing) throw new ImportRowError(`There's no customer with ID ${id}`, HEADER.id);
      return update(row, existing, ctx, `ID ${id} is an existing customer`);
    }
    // Read fresh: an earlier row of this file may have just added one.
    const all = await query<{ id: number; name: string }>(`SELECT id, name FROM customers`);
    const match = all.rows.find((c) => same(c.name, name));
    if (match) {
      const existing = await getCustomerById(match.id);
      if (!existing) throw new ImportRowError(`There's no customer called "${name}"`, HEADER.name);
      return update(row, existing, ctx, `A customer called "${match.name}" already exists`);
    }
    const similar = lookalike(name, all.rows.map((c) => c.name));
    if (similar) ctx.warn(HEADER.name, `New customer "${name}" looks like "${similar}". If that's a typo, fix the file; if not, import as is.`);
    await createCustomer({
      name,
      contact: textOf(row, "contact") ?? "",
      email: textOf(row, "email") ?? "",
      address: textOf(row, "address") ?? "",
      vatin: vatinOf(row) ?? "",
      createdBy: ctx.session.uid,
    });
    return { action: "add", label: name, changes: [] };
  },

  async exportRows() {
    return (await listCustomers("all")).map((c) => ({ id: c.id, name: c.name, contact: c.contact, email: c.email, address: c.address, vatin: c.vatin }));
  },
};
