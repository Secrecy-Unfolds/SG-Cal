import { query } from "@/lib/db";
import { createVendor, getVendorById, updateVendorIdentity, type VendorIdentityInput, type VendorRow } from "@/lib/procurement";
import { normalizeWebsite } from "@/lib/procurementDisplay";
import { isAdminLevel } from "@/lib/users";
import { lookalike } from "@/lib/imports/similarity";
import { ImportRowError, numberOf, textOf, type AppliedRow, type ImportDefinition, type ImportRow, type ImportRunContext } from "@/lib/imports/context";
import type { ImportColumn } from "@/lib/imports/types";

// Vendors import (0.5.23): a vendor directory. In the app a vendor is
// created while adding it to a product (POST
// /api/procurement/products/[id]/vendors); this adds vendors on their own,
// ready to be picked there. The same rules as that form's new-vendor part
// and the vendor edit (PUT /api/procurement/vendors/[vendorId]): Admin-level
// only, a name is required, the website must be an http(s) address
// (normalizeWebsite). No email, the same as the edit (the add-to-product
// email is about the product). Matched like customers: by ID, or by name.

const COLUMNS: ImportColumn[] = [
  {
    key: "id",
    header: "ID",
    type: "integer",
    note: "Leave blank for a new vendor. Filled in by Download current records; with an ID, the Name can be changed.",
  },
  { key: "name", header: "Name", type: "text", required: "always", note: "Without an ID, a vendor of this name is updated, never added twice." },
  { key: "country", header: "Country", type: "text" },
  { key: "niche", header: "Niche", type: "text", note: "What they supply." },
  { key: "email", header: "Email", type: "text" },
  { key: "phone", header: "Phone", type: "text" },
  { key: "alternate_email", header: "Alternate email", type: "text" },
  { key: "website", header: "Website", type: "text", note: "e.g. example.com (https:// is added)." },
];

const HEADER: Record<string, string> = Object.fromEntries(COLUMNS.map((c) => [c.key, c.header]));
const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

function websiteOf(row: ImportRow, fallback: string): string {
  const raw = textOf(row, "website");
  if (raw === null) return fallback;
  const website = normalizeWebsite(raw);
  if (website === null) throw new ImportRowError(`"${raw}" isn't a website address (e.g. example.com)`, HEADER.website);
  return website;
}

function inputFrom(row: ImportRow, base: VendorRow | null): VendorIdentityInput {
  return {
    name: textOf(row, "name") ?? base?.name ?? "",
    country: textOf(row, "country") ?? base?.country ?? "",
    niche: textOf(row, "niche") ?? base?.niche ?? "",
    email: textOf(row, "email") ?? base?.email ?? "",
    phone: textOf(row, "phone") ?? base?.phone ?? "",
    alternateEmail: textOf(row, "alternate_email") ?? base?.alternate_email ?? "",
    website: websiteOf(row, base?.website ?? ""),
  };
}

async function update(row: ImportRow, existing: VendorRow, ctx: ImportRunContext, how: string): Promise<AppliedRow> {
  if (!ctx.update) {
    throw new ImportRowError(`${how}. Turn on "Update existing records" to update it.`, numberOf(row, "id") !== null ? HEADER.id : HEADER.name);
  }
  const next = inputFrom(row, existing);
  // Found by its name: the name is how it was found, not a change. Only a
  // row with an ID can rename.
  if (numberOf(row, "id") === null) next.name = existing.name;
  const before: VendorIdentityInput = {
    name: existing.name,
    country: existing.country,
    niche: existing.niche,
    email: existing.email,
    phone: existing.phone,
    alternateEmail: existing.alternate_email,
    website: existing.website,
  };
  const keys: [keyof VendorIdentityInput, string][] = [
    ["name", "name"],
    ["country", "country"],
    ["niche", "niche"],
    ["email", "email"],
    ["phone", "phone"],
    ["alternateEmail", "alternate_email"],
    ["website", "website"],
  ];
  const changes = keys.filter(([k]) => next[k] !== before[k]).map(([, col]) => HEADER[col]);
  if (changes.length === 0) return { action: "unchanged", label: existing.name, changes };
  if (next.name !== existing.name) {
    const clash = await query(`SELECT 1 FROM procurement_vendors WHERE lower(btrim(name)) = lower(btrim($1)) AND id <> $2`, [next.name, existing.id]);
    if (clash.rows.length > 0) throw new ImportRowError(`Another vendor is already called "${next.name}"`, HEADER.name);
  }
  await updateVendorIdentity(existing.id, next);
  return { action: "update", label: next.name, changes };
}

export const vendorsImport: ImportDefinition = {
  catalog: {
    key: "vendors",
    label: "Vendors",
    group: "Procurement",
    description:
      "Adds vendors to the vendor list (name, country, niche, contacts, website), ready to pick when adding a vendor to a product. A name that already exists is that vendor, never a second one.",
    columns: COLUMNS,
    matchColumn: "name",
    updateNote:
      "A row with an ID, or with an existing vendor's name, updates that vendor. Filled-in cells replace the current value; blank cells leave it as it is.",
    canExport: true,
  },

  // Adding and editing vendors is Admin-level only.
  async canRun(session) {
    return isAdminLevel(session.role);
  },

  async applyRow(row, ctx) {
    const name = textOf(row, "name")!;
    const id = numberOf(row, "id");
    if (id !== null) {
      const existing = await getVendorById(id);
      if (!existing) throw new ImportRowError(`There's no vendor with ID ${id}`, HEADER.id);
      return update(row, existing, ctx, `ID ${id} is an existing vendor`);
    }
    const all = await query<{ id: number; name: string }>(`SELECT id, name FROM procurement_vendors`);
    const match = all.rows.find((v) => same(v.name, name));
    if (match) {
      const existing = await getVendorById(match.id);
      if (!existing) throw new ImportRowError(`There's no vendor called "${name}"`, HEADER.name);
      return update(row, existing, ctx, `A vendor called "${match.name}" already exists`);
    }
    const input = inputFrom(row, null);
    const similar = lookalike(name, all.rows.map((v) => v.name));
    if (similar) ctx.warn(HEADER.name, `New vendor "${name}" looks like "${similar}". If that's a typo, fix the file; if not, import as is.`);
    await createVendor(input);
    return { action: "add", label: name, changes: [] };
  },

  async exportRows() {
    const res = await query<VendorRow>(
      `SELECT id, name, country, niche, email, phone, alternate_email, website, created_at FROM procurement_vendors ORDER BY name`
    );
    return res.rows.map((v) => ({
      id: v.id,
      name: v.name,
      country: v.country,
      niche: v.niche,
      email: v.email,
      phone: v.phone,
      alternate_email: v.alternate_email,
      website: v.website,
    }));
  },
};
