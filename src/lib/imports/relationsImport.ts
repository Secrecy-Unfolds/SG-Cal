import { query } from "@/lib/db";
import { canModule } from "@/lib/orgModules";
import {
  createRelationContact,
  createRelationOrg,
  getRelationOrg,
  listAllRelationContacts,
  listAllRelationOrgs,
  listRelationContacts,
  updateRelationContact,
  updateRelationOrg,
  type RelationOrgRow,
} from "@/lib/relations";
import {
  RELATION_KIND_LABELS,
  RELATION_PRIORITIES,
  RELATION_PRIORITY_LABELS,
  RELATION_STATUSES,
  RELATION_STATUS_LABELS,
  parseRelationContactInput,
  parseRelationOrgInput,
  type RelationKind,
  type RelationOrgInput,
} from "@/lib/relationsDisplay";
import { SUPPORTER_TYPES, SUPPORTER_TYPE_LABELS, isSupporterType } from "@/lib/governmentSupportDisplay";
import { lookalike } from "@/lib/imports/similarity";
import {
  ImportRowError,
  booleanOf,
  idByName,
  numberOf,
  textOf,
  userIdByUsername,
  type AppliedRow,
  type ImportDefinition,
  type ImportRow,
  type ImportRunContext,
} from "@/lib/imports/context";
import type { ImportColumn } from "@/lib/imports/types";

// Investor & Government Relations imports (0.5.105, docs/erp-v6-roadmap.md,
// item 9): investors, government bodies, and the people at them, to load
// the lists the team already keeps. The same rules as the module's forms
// (lib/relations.ts, lib/relationsDisplay.ts) and the same access: Edit on
// the module. As there, a body added here isn't in Accounting until it's
// sent there from its page.
//
// A row is matched by ID (from "Download current records") or, without one,
// by name within its kind: a body of that name already exists, so the row
// is that body (a problem unless "Update existing records" is on), never a
// second one. A new name that looks like an existing one is a warning.

export const GROUP = "Investor & Government Relations";

const STATUS_CHOICES = RELATION_STATUSES.map((s) => RELATION_STATUS_LABELS[s]);
const PRIORITY_CHOICES = RELATION_PRIORITIES.map((p) => RELATION_PRIORITY_LABELS[p]);
const GOV_TYPE_CHOICES = SUPPORTER_TYPES.map((t) => SUPPORTER_TYPE_LABELS[t]);

const statusOf = (label: string) => RELATION_STATUSES.find((s) => RELATION_STATUS_LABELS[s].toLowerCase() === label.toLowerCase())!;
const priorityOf = (label: string) => RELATION_PRIORITIES.find((p) => RELATION_PRIORITY_LABELS[p].toLowerCase() === label.toLowerCase())!;
const govTypeOf = (label: string) => SUPPORTER_TYPES.find((t) => SUPPORTER_TYPE_LABELS[t].toLowerCase() === label.toLowerCase())!;

function orgColumns(kind: RelationKind): ImportColumn[] {
  return [
    {
      key: "id",
      header: "ID",
      type: "integer",
      note: "Leave blank for a new one. Filled in by Download current records; with an ID, the Name can be changed.",
    },
    { key: "name", header: "Name", type: "text", required: "always", note: "Without an ID, one of this name is updated, never added twice." },
    kind === "investor"
      ? { key: "type", header: "Type", type: "text", note: "Any text, e.g. Venture capital, Family office, Angel / individual." }
      : { key: "type", header: "Type", type: "choice", choices: GOV_TYPE_CHOICES, note: "Blank for a new one means Other." },
    { key: "status", header: "Status", type: "choice", choices: STATUS_CHOICES, note: "Blank for a new one means Prospect." },
    { key: "priority", header: "Priority", type: "choice", choices: PRIORITY_CHOICES, note: "Blank for a new one means Medium." },
    { key: "owner", header: "Owner", type: "username", note: "The relationship owner's username." },
    { key: "website", header: "Website", type: "text" },
    { key: "email", header: "Email", type: "text", note: "The general email." },
    { key: "phone", header: "Phone", type: "text", note: "The general phone." },
    { key: "location", header: "Location", type: "text", note: "City, country." },
    { key: "source", header: "How we met", type: "text" },
    { key: "nda", header: "NDA signed on", type: "date" },
    { key: "notes", header: "Notes", type: "text" },
  ];
}

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

// The form's own checks (lengths, the email, a government body's type).
function checked(kind: RelationKind, input: RelationOrgInput): RelationOrgInput {
  const r = parseRelationOrgInput(kind, input, isSupporterType);
  if (!r.ok) throw new ImportRowError(r.error);
  return r.value;
}

async function orgRowInput(row: ImportRow, ctx: ImportRunContext, kind: RelationKind, base: RelationOrgRow | null, header: Record<string, string>): Promise<RelationOrgInput> {
  const ownerName = textOf(row, "owner");
  const typeCell = textOf(row, "type");
  const statusCell = textOf(row, "status");
  const priorityCell = textOf(row, "priority");
  return checked(kind, {
    name: base && numberOf(row, "id") === null ? base.name : textOf(row, "name") ?? base?.name ?? "",
    type: typeCell === null ? base?.type ?? (kind === "government" ? "other" : "") : kind === "government" ? govTypeOf(typeCell) : typeCell,
    contact: base?.contact ?? "",
    status: statusCell === null ? base?.status ?? "prospect" : statusOf(statusCell),
    priority: priorityCell === null ? base?.priority ?? "medium" : priorityOf(priorityCell),
    ownerId: ownerName === null ? base?.owner_id ?? null : await userIdByUsername(ctx, ownerName, header.owner),
    website: textOf(row, "website") ?? base?.website ?? "",
    email: textOf(row, "email") ?? base?.email ?? "",
    phone: textOf(row, "phone") ?? base?.phone ?? "",
    location: textOf(row, "location") ?? base?.location ?? "",
    source: textOf(row, "source") ?? base?.source ?? "",
    ndaSignedOn: textOf(row, "nda") ?? base?.nda_signed_on ?? null,
    notes: textOf(row, "notes") ?? base?.notes ?? "",
  });
}

const COMPARED: { key: keyof RelationOrgInput; col: string; current: (o: RelationOrgRow) => unknown }[] = [
  { key: "name", col: "name", current: (o) => o.name },
  { key: "type", col: "type", current: (o) => o.type },
  { key: "status", col: "status", current: (o) => o.status },
  { key: "priority", col: "priority", current: (o) => o.priority },
  { key: "ownerId", col: "owner", current: (o) => o.owner_id },
  { key: "website", col: "website", current: (o) => o.website },
  { key: "email", col: "email", current: (o) => o.email },
  { key: "phone", col: "phone", current: (o) => o.phone },
  { key: "location", col: "location", current: (o) => o.location },
  { key: "source", col: "source", current: (o) => o.source },
  { key: "ndaSignedOn", col: "nda", current: (o) => o.nda_signed_on },
  { key: "notes", col: "notes", current: (o) => o.notes },
];

function orgImport(kind: RelationKind, key: string, label: string, what: string): ImportDefinition {
  const columns = orgColumns(kind);
  const header: Record<string, string> = Object.fromEntries(columns.map((c) => [c.key, c.header]));
  const table = kind === "investor" ? "investors" : "government_supporters";
  const column = kind === "investor" ? "investor_id" : "supporter_id";

  async function update(row: ImportRow, existing: RelationOrgRow, ctx: ImportRunContext, how: string): Promise<AppliedRow> {
    if (!ctx.update) {
      throw new ImportRowError(`${how}. Turn on "Update existing records" to update it.`, numberOf(row, "id") !== null ? header.id : header.name);
    }
    const next = await orgRowInput(row, ctx, kind, existing, header);
    const changes = COMPARED.filter((c) => (next[c.key] ?? null) !== (c.current(existing) ?? null)).map((c) => header[c.col]);
    if (changes.length === 0) return { action: "unchanged", label: existing.name, changes };
    if (next.name !== existing.name) {
      const clash = await query(`SELECT 1 FROM ${table} WHERE lower(btrim(name)) = lower(btrim($1)) AND id <> $2`, [next.name, existing.ref_id]);
      if (clash.rows.length > 0) throw new ImportRowError(`Another ${what} is already called "${next.name}"`, header.name);
    }
    await updateRelationOrg(existing.id, next);
    return { action: "update", label: next.name, changes };
  }

  return {
    catalog: {
      key,
      label,
      group: GROUP,
      description: `Adds ${label.toLowerCase()} with their status, owner and details. They stay out of Accounting until sent there from their page.`,
      columns,
      matchColumn: "name",
      updateNote: `A row with an ID, or with an existing ${what}'s name, updates it. Filled-in cells replace the current value; blank cells leave it as it is.`,
      canExport: true,
    },

    // The module's forms need Edit.
    async canRun(session) {
      return canModule(session, "relations", "edit");
    },

    async applyRow(row, ctx) {
      const name = textOf(row, "name")!;
      const id = numberOf(row, "id");
      if (id !== null) {
        const existing = await getRelationOrg(id);
        if (!existing || existing.kind !== kind) throw new ImportRowError(`There's no ${what} with ID ${id}`, header.id);
        return update(row, existing, ctx, `ID ${id} is an existing ${what}`);
      }
      // Read fresh: an earlier row of this file may have just added one.
      const all = await query<{ id: number; name: string }>(
        `SELECT o.id, t.name FROM relation_orgs o JOIN ${table} t ON t.id = o.${column}`
      );
      const match = all.rows.find((o) => same(o.name, name));
      if (match) {
        const existing = await getRelationOrg(match.id);
        if (!existing) throw new ImportRowError(`There's no ${what} called "${name}"`, header.name);
        return update(row, existing, ctx, `A ${what} called "${match.name}" already exists`);
      }
      const similar = lookalike(name, all.rows.map((o) => o.name));
      if (similar) ctx.warn(header.name, `New ${what} "${name}" looks like "${similar}". If that's a typo, fix the file; if not, import as is.`);
      await createRelationOrg(kind, await orgRowInput(row, ctx, kind, null, header), ctx.session.uid);
      return { action: "add", label: name, changes: [] };
    },

    async exportRows() {
      return (await listAllRelationOrgs(kind)).map((o) => ({
        id: o.id,
        name: o.name,
        type: kind === "government" && isSupporterType(o.type) ? SUPPORTER_TYPE_LABELS[o.type] : o.type,
        status: RELATION_STATUS_LABELS[o.status],
        priority: RELATION_PRIORITY_LABELS[o.priority],
        owner: o.owner_username ?? "",
        website: o.website,
        email: o.email,
        phone: o.phone,
        location: o.location,
        source: o.source,
        nda: o.nda_signed_on ?? "",
        notes: o.notes,
      }));
    },
  };
}

export const relationInvestorsImport = orgImport("investor", "relation_investors", "Investors", "investor");
export const relationGovernmentImport = orgImport("government", "relation_government", "Government bodies", "government body");

// ---- The people at them ----

const KIND_CHOICES = [RELATION_KIND_LABELS.investor, RELATION_KIND_LABELS.government];

const CONTACT_COLUMNS: ImportColumn[] = [
  { key: "kind", header: "Investor or government body", type: "choice", choices: KIND_CHOICES, required: "always" },
  { key: "org", header: "Organization", type: "text", required: "always", note: "Its name, as in the Investors or Government bodies list." },
  { key: "name", header: "Name", type: "text", required: "always", note: "A person of this name there already is updated, never added twice." },
  { key: "title", header: "Title or role", type: "text" },
  { key: "email", header: "Email", type: "text" },
  { key: "phone", header: "Phone", type: "text" },
  { key: "primary", header: "Main contact", type: "boolean", note: "yes makes them the main contact (the first person added is anyway)." },
  { key: "notes", header: "Notes", type: "text" },
];
const C_HEADER: Record<string, string> = Object.fromEntries(CONTACT_COLUMNS.map((c) => [c.key, c.header]));

export const relationContactsImport: ImportDefinition = {
  catalog: {
    key: "relation_contacts",
    label: "Contact people",
    group: GROUP,
    description: "Adds the people at investors and government bodies (name, title, email, phone). The organizations must be in the lists already.",
    columns: CONTACT_COLUMNS,
    matchColumn: "name",
    updateNote: "A person already at that organization (same name) is updated: filled-in cells replace the current value; blank cells leave it as it is.",
    canExport: true,
  },

  async canRun(session) {
    return canModule(session, "relations", "edit");
  },

  async applyRow(row, ctx) {
    const kind: RelationKind = textOf(row, "kind")!.toLowerCase() === RELATION_KIND_LABELS.investor.toLowerCase() ? "investor" : "government";
    const table = kind === "investor" ? "investors" : "government_supporters";
    const column = kind === "investor" ? "investor_id" : "supporter_id";
    const orgName = textOf(row, "org")!;
    const orgId = await idByName(ctx, {
      memoKey: `relations:${kind}`,
      what: kind === "investor" ? "investor" : "government body",
      column: C_HEADER.org,
      name: orgName,
      load: async () => (await query<{ id: number; name: string }>(`SELECT o.id, t.name FROM relation_orgs o JOIN ${table} t ON t.id = o.${column}`)).rows,
    }).catch(async (err) => {
      // One added by an earlier row of this file isn't in the memo yet.
      const fresh = await query<{ id: number }>(
        `SELECT o.id FROM relation_orgs o JOIN ${table} t ON t.id = o.${column} WHERE lower(btrim(t.name)) = lower(btrim($1))`,
        [orgName]
      );
      if (fresh.rows.length === 1) return fresh.rows[0].id;
      throw err;
    });

    const name = textOf(row, "name")!;
    const people = await listRelationContacts(orgId);
    const existing = people.find((p) => same(p.name, name));
    const primaryCell = booleanOf(row, "primary");
    const input = {
      name: existing?.name ?? name,
      title: textOf(row, "title") ?? existing?.title ?? "",
      email: textOf(row, "email") ?? existing?.email ?? "",
      phone: textOf(row, "phone") ?? existing?.phone ?? "",
      notes: textOf(row, "notes") ?? existing?.notes ?? "",
      isPrimary: primaryCell ?? existing?.is_primary ?? false,
    };
    const parsed = parseRelationContactInput(input);
    if (!parsed.ok) throw new ImportRowError(parsed.error);
    const label = `${name} (${orgName})`;
    if (existing) {
      if (!ctx.update) throw new ImportRowError(`${existing.name} is already at ${orgName}. Turn on "Update existing records" to update them.`, C_HEADER.name);
      const changes = (["title", "email", "phone", "notes"] as const).filter((k) => parsed.value[k] !== existing[k]).map((k) => C_HEADER[k]);
      if (parsed.value.isPrimary !== existing.is_primary) changes.push(C_HEADER.primary);
      if (changes.length === 0) return { action: "unchanged", label, changes };
      await updateRelationContact(existing.id, parsed.value);
      return { action: "update", label, changes };
    }
    await createRelationContact(orgId, parsed.value, ctx.session.uid);
    return { action: "add", label, changes: [] };
  },

  async exportRows() {
    return (await listAllRelationContacts()).map((c) => ({
      kind: RELATION_KIND_LABELS[c.org_kind],
      org: c.org_name,
      name: c.name,
      title: c.title,
      email: c.email,
      phone: c.phone,
      primary: c.is_primary ? "yes" : "no",
      notes: c.notes,
    }));
  },
};
