import { query } from "@/lib/db";
import { canModule } from "@/lib/orgModules";
import {
  createCrmAccount,
  createCrmContact,
  getCrmAccount,
  isCrmConflictError,
  listAllCrmAccounts,
  listAllCrmContacts,
  listCrmContacts,
  updateCrmAccount,
  updateCrmContact,
  type CrmAccountRow,
} from "@/lib/crm";
import {
  CRM_DECISION_ROLES,
  CRM_DECISION_ROLE_LABELS,
  CRM_ORG_TYPES,
  CRM_ORG_TYPE_LABELS,
  CRM_STATUSES,
  CRM_STATUS_LABELS,
  parseCrmAccountInput,
  parseCrmContactInput,
  type CrmAccountInput,
} from "@/lib/crmDisplay";
import { createCrmLead, listAllCrmLeads, listCrmLeads, updateCrmLead } from "@/lib/crmEvents";
import { parseCrmLeadInput } from "@/lib/crmEventsDisplay";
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

// Customer Relations imports (0.5.119, docs/erp-v6-roadmap.md "The user's
// list of 2026-12-15", item 3, Customer Relations item 7): customers and
// prospects, and the people there, to load the lists the sales team already
// keeps. The same rules as Sales → Customers' forms (lib/crmDisplay.ts
// parseCrmAccountInput / parseCrmContactInput, lib/crm.ts) and the same
// access: Edit on Sales. As there, one added here is a prospect to
// Accounting until it's sent there from its page (or its first sales order
// is confirmed).
//
// There is one customer list (Sales, Accounting's invoices and sales orders
// share it), so a row is matched by ID (from "Download current records") or,
// without one, by name across all of it: a customer of that name already
// exists, so the row is that customer (a problem unless "Update existing
// records" is on), never a second one. A new name that looks like an
// existing one is a warning.
//
// Accounting's own Customers import (customersImport.ts, Admin-level) adds
// straight into Accounting's list and stays as it was.

export const GROUP = "Sales";

const TYPE_CHOICES = CRM_ORG_TYPES.map((t) => CRM_ORG_TYPE_LABELS[t]);
const STATUS_CHOICES = CRM_STATUSES.map((s) => CRM_STATUS_LABELS[s]);
const ROLE_CHOICES = CRM_DECISION_ROLES.map((r) => CRM_DECISION_ROLE_LABELS[r]);

const typeOf = (label: string) => CRM_ORG_TYPES.find((t) => CRM_ORG_TYPE_LABELS[t].toLowerCase() === label.toLowerCase())!;
const statusOf = (label: string) => CRM_STATUSES.find((s) => CRM_STATUS_LABELS[s].toLowerCase() === label.toLowerCase())!;
const roleOf = (label: string) => CRM_DECISION_ROLES.find((r) => CRM_DECISION_ROLE_LABELS[r].toLowerCase() === label.toLowerCase())!;

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

// The data layer's own refusals (a name taken, an owner gone) as the row's problem.
async function saving<T>(run: () => Promise<T>, column?: string): Promise<T> {
  try {
    return await run();
  } catch (err) {
    if (isCrmConflictError(err)) throw new ImportRowError(err.message, column);
    throw err;
  }
}

// ---- Customers and prospects ----

const ACCOUNT_COLUMNS: ImportColumn[] = [
  {
    key: "id",
    header: "ID",
    type: "integer",
    note: "Leave blank for a new one. Filled in by Download current records; with an ID, the Name can be changed.",
  },
  {
    key: "name",
    header: "Name",
    type: "text",
    required: "always",
    note: "Without an ID, a customer of this name (in Sales or Accounting) is updated, never added twice.",
  },
  { key: "type", header: "Type", type: "choice", choices: TYPE_CHOICES, note: "Blank for a new one means Other." },
  { key: "status", header: "Status", type: "choice", choices: STATUS_CHOICES, note: "Blank for a new one means Prospect." },
  { key: "owner", header: "Account owner", type: "username", note: "The owner's username. Blank for a new one means no owner." },
  { key: "country", header: "Country", type: "text" },
  { key: "email", header: "Email", type: "text" },
  { key: "phone", header: "Phone", type: "text" },
  { key: "contact", header: "Contact line", type: "text", note: "Accounting's contact line, e.g. a person or a department." },
  { key: "website", header: "Website", type: "text" },
  { key: "address", header: "Address", type: "text" },
  { key: "vatin", header: "VAT number", type: "text", note: "Letters, digits, spaces and hyphens, up to 30." },
  { key: "notes", header: "Notes", type: "text" },
];
const A_HEADER: Record<string, string> = Object.fromEntries(ACCOUNT_COLUMNS.map((c) => [c.key, c.header]));

// Which column a form check's message is about, to point the preview at it.
function accountColumnFor(message: string): string | undefined {
  if (/email/i.test(message)) return A_HEADER.email;
  if (/VAT/.test(message)) return A_HEADER.vatin;
  if (/name/i.test(message)) return A_HEADER.name;
  return undefined;
}

async function accountInput(row: ImportRow, ctx: ImportRunContext, base: CrmAccountRow | null): Promise<CrmAccountInput> {
  const typeCell = textOf(row, "type");
  const statusCell = textOf(row, "status");
  const ownerCell = textOf(row, "owner");
  // Found by its name: the name is how it was found, not a change (another
  // letter case in the file doesn't rename it). Only a row with an ID renames.
  const name = base && numberOf(row, "id") === null ? base.name : textOf(row, "name") ?? base?.name ?? "";
  const parsed = parseCrmAccountInput({
    name,
    orgType: typeCell === null ? base?.org_type ?? "other" : typeOf(typeCell),
    status: statusCell === null ? base?.status ?? "prospect" : statusOf(statusCell),
    ownerId: ownerCell === null ? base?.owner_id ?? null : await userIdByUsername(ctx, ownerCell, A_HEADER.owner),
    country: textOf(row, "country") ?? base?.country ?? "",
    email: textOf(row, "email") ?? base?.email ?? "",
    phone: textOf(row, "phone") ?? base?.phone ?? "",
    contact: textOf(row, "contact") ?? base?.contact ?? "",
    website: textOf(row, "website") ?? base?.website ?? "",
    address: textOf(row, "address") ?? base?.address ?? "",
    vatin: textOf(row, "vatin") ?? base?.vatin ?? "",
    notes: textOf(row, "notes") ?? base?.notes ?? "",
  });
  if ("error" in parsed) throw new ImportRowError(parsed.error, accountColumnFor(parsed.error));
  return parsed.input;
}

const COMPARED: { key: keyof CrmAccountInput; col: string; current: (a: CrmAccountRow) => unknown }[] = [
  { key: "name", col: "name", current: (a) => a.name },
  { key: "orgType", col: "type", current: (a) => a.org_type },
  { key: "status", col: "status", current: (a) => a.status },
  { key: "ownerId", col: "owner", current: (a) => a.owner_id },
  { key: "country", col: "country", current: (a) => a.country },
  { key: "email", col: "email", current: (a) => a.email },
  { key: "phone", col: "phone", current: (a) => a.phone },
  { key: "contact", col: "contact", current: (a) => a.contact },
  { key: "website", col: "website", current: (a) => a.website },
  { key: "address", col: "address", current: (a) => a.address },
  { key: "vatin", col: "vatin", current: (a) => a.vatin },
  { key: "notes", col: "notes", current: (a) => a.notes },
];

async function updateAccount(row: ImportRow, existing: CrmAccountRow, ctx: ImportRunContext, how: string): Promise<AppliedRow> {
  if (!ctx.update) {
    throw new ImportRowError(`${how}. Turn on "Update existing records" to update it.`, numberOf(row, "id") !== null ? A_HEADER.id : A_HEADER.name);
  }
  const next = await accountInput(row, ctx, existing);
  const changes = COMPARED.filter((c) => (next[c.key] ?? null) !== (c.current(existing) ?? null)).map((c) => A_HEADER[c.col]);
  if (changes.length === 0) return { action: "unchanged", label: existing.name, changes };
  await saving(() => updateCrmAccount(existing.id, next), A_HEADER.name);
  return { action: "update", label: next.name, changes };
}

export const crmAccountsImport: ImportDefinition = {
  catalog: {
    key: "crm_accounts",
    label: "Customers and prospects",
    group: GROUP,
    description:
      "Adds customers and prospects to Sales → Customers with their type, status, owner and details. New ones stay out of Accounting until sent there from their page.",
    columns: ACCOUNT_COLUMNS,
    matchColumn: "name",
    updateNote:
      "A row with an ID, or with an existing customer's name, updates it. Filled-in cells replace the current value; blank cells leave it as it is.",
    canExport: true,
  },

  // Sales → Customers' forms need Edit on Sales.
  async canRun(session) {
    return canModule(session, "sales", "edit");
  },

  async applyRow(row, ctx) {
    const name = textOf(row, "name")!;
    const id = numberOf(row, "id");
    if (id !== null) {
      const existing = await getCrmAccount(id);
      if (!existing) throw new ImportRowError(`There's no customer with ID ${id}`, A_HEADER.id);
      return updateAccount(row, existing, ctx, `ID ${id} is an existing customer`);
    }
    // Read fresh: an earlier row of this file may have just added one.
    const all = await query<{ id: number; name: string }>(`SELECT id, name FROM customers`);
    const match = all.rows.find((c) => same(c.name, name));
    if (match) {
      const existing = await getCrmAccount(match.id);
      if (!existing) throw new ImportRowError(`There's no customer called "${name}"`, A_HEADER.name);
      return updateAccount(row, existing, ctx, `A customer called "${match.name}" already exists`);
    }
    const similar = lookalike(name, all.rows.map((c) => c.name));
    if (similar) ctx.warn(A_HEADER.name, `New customer "${name}" looks like "${similar}". If that's a typo, fix the file; if not, import as is.`);
    const input = await accountInput(row, ctx, null);
    await saving(() => createCrmAccount(input, ctx.session.uid), A_HEADER.name);
    return { action: "add", label: name, changes: [] };
  },

  async exportRows() {
    return (await listAllCrmAccounts()).map((a) => ({
      id: a.id,
      name: a.name,
      type: CRM_ORG_TYPE_LABELS[a.org_type],
      status: CRM_STATUS_LABELS[a.status],
      owner: a.owner_username ?? "",
      country: a.country,
      email: a.email,
      phone: a.phone,
      contact: a.contact,
      website: a.website,
      address: a.address,
      vatin: a.vatin,
      notes: a.notes,
    }));
  },
};

// ---- The people there ----

const CONTACT_COLUMNS: ImportColumn[] = [
  { key: "customer", header: "Customer", type: "text", required: "always", note: "Its name, as in Sales → Customers." },
  { key: "name", header: "Name", type: "text", required: "always", note: "A person of this name at that customer is updated, never added twice." },
  { key: "title", header: "Title or rank", type: "text" },
  { key: "role", header: "Role in the decision", type: "choice", choices: ROLE_CHOICES, note: "Blank for a new one means Other." },
  { key: "email", header: "Email", type: "text" },
  { key: "phone", header: "Phone", type: "text" },
  { key: "primary", header: "Main contact", type: "boolean", note: "yes makes them the main contact (the first person added is anyway)." },
  { key: "notes", header: "Notes", type: "text" },
];
const C_HEADER: Record<string, string> = Object.fromEntries(CONTACT_COLUMNS.map((c) => [c.key, c.header]));

export const crmContactsImport: ImportDefinition = {
  catalog: {
    key: "crm_contacts",
    label: "Customer contact people",
    group: GROUP,
    description:
      "Adds the people at customers and prospects (name, title, role in the decision, email, phone). The customers must be in Sales → Customers already.",
    columns: CONTACT_COLUMNS,
    matchColumn: "name",
    updateNote: "A person already at that customer (same name) is updated: filled-in cells replace the current value; blank cells leave it as it is.",
    canExport: true,
  },

  async canRun(session) {
    return canModule(session, "sales", "edit");
  },

  async applyRow(row, ctx) {
    const customerName = textOf(row, "customer")!;
    // Read fresh each row (names are unique, letter case aside).
    const found = await query<{ id: number; name: string }>(`SELECT id, name FROM customers WHERE lower(btrim(name)) = lower(btrim($1))`, [
      customerName,
    ]);
    if (found.rows.length === 0) throw new ImportRowError(`There's no customer called "${customerName}"`, C_HEADER.customer);
    const customer = found.rows[0];

    const name = textOf(row, "name")!;
    const people = await listCrmContacts(customer.id);
    const existing = people.find((p) => same(p.name, name));
    const roleCell = textOf(row, "role");
    const parsed = parseCrmContactInput({
      name: existing?.name ?? name,
      title: textOf(row, "title") ?? existing?.title ?? "",
      decisionRole: roleCell === null ? existing?.decision_role ?? "other" : roleOf(roleCell),
      email: textOf(row, "email") ?? existing?.email ?? "",
      phone: textOf(row, "phone") ?? existing?.phone ?? "",
      notes: textOf(row, "notes") ?? existing?.notes ?? "",
      isPrimary: booleanOf(row, "primary") ?? existing?.is_primary ?? false,
    });
    if ("error" in parsed) throw new ImportRowError(parsed.error, /email/i.test(parsed.error) ? C_HEADER.email : undefined);
    const input = parsed.input;
    const label = `${existing?.name ?? name} (${customer.name})`;
    if (existing) {
      if (!ctx.update) {
        throw new ImportRowError(`${existing.name} is already at ${customer.name}. Turn on "Update existing records" to update them.`, C_HEADER.name);
      }
      const changes = (["title", "email", "phone", "notes"] as const).filter((k) => input[k] !== existing[k]).map((k) => C_HEADER[k]);
      if (input.decisionRole !== existing.decision_role) changes.push(C_HEADER.role);
      if (input.isPrimary !== existing.is_primary) changes.push(C_HEADER.primary);
      if (changes.length === 0) return { action: "unchanged", label, changes };
      await updateCrmContact(existing.id, input);
      return { action: "update", label, changes };
    }
    const created = await createCrmContact(customer.id, input, ctx.session.uid);
    if (!created) throw new ImportRowError(`There's no customer called "${customerName}"`, C_HEADER.customer);
    return { action: "add", label, changes: [] };
  },

  async exportRows() {
    return (await listAllCrmContacts()).map((c) => ({
      customer: c.customer_name,
      name: c.name,
      title: c.title,
      role: CRM_DECISION_ROLE_LABELS[c.decision_role],
      email: c.email,
      phone: c.phone,
      primary: c.is_primary ? "yes" : "no",
      notes: c.notes,
    }));
  },
};

// ---- The leads met at an event (0.5.121, Customer Relations item 10) ----

const LEAD_COLUMNS: ImportColumn[] = [
  { key: "event", header: "Event", type: "text", required: "always", note: "Its name, as in Sales → Events." },
  { key: "name", header: "Name", type: "text", required: "always", note: "The person. Same name and organization at that event is updated, never added twice." },
  { key: "organization", header: "Organization", type: "text" },
  { key: "title", header: "Title or rank", type: "text" },
  { key: "email", header: "Email", type: "text" },
  { key: "phone", header: "Phone", type: "text" },
  { key: "interest", header: "Interested in", type: "text" },
  { key: "owner", header: "Owner", type: "username", note: "Who follows it up. Blank for a new one means you." },
  { key: "notes", header: "Notes", type: "text" },
];
const L_HEADER: Record<string, string> = Object.fromEntries(LEAD_COLUMNS.map((c) => [c.key, c.header]));

export const crmLeadsImport: ImportDefinition = {
  catalog: {
    key: "crm_leads",
    label: "Event leads",
    group: GROUP,
    description:
      "Adds the people met at an exhibition, conference or campaign (e.g. a badge-scanner export) to its leads. The event must be in Sales → Events already.",
    columns: LEAD_COLUMNS,
    matchColumn: "name",
    updateNote:
      "A lead at that event with the same name and organization is updated: filled-in cells replace the current value; blank cells leave it as it is.",
    canExport: true,
  },

  async canRun(session) {
    return canModule(session, "sales", "edit");
  },

  async applyRow(row, ctx) {
    const eventName = textOf(row, "event")!;
    const eventId = await idByName(ctx, {
      memoKey: "crm_events",
      what: "event",
      column: L_HEADER.event,
      name: eventName,
      load: async () => (await query<{ id: number; name: string }>(`SELECT id, name FROM crm_events`)).rows,
    });
    const name = textOf(row, "name")!;
    const organization = textOf(row, "organization") ?? "";
    // Read fresh: an earlier row of this file may have just added one.
    const existing = (await listCrmLeads(eventId)).find((l) => same(l.person_name, name) && same(l.organization, organization));
    const ownerCell = textOf(row, "owner");
    const parsed = parseCrmLeadInput({
      personName: existing?.person_name ?? name,
      organization: existing?.organization ?? organization,
      title: textOf(row, "title") ?? existing?.title ?? "",
      email: textOf(row, "email") ?? existing?.email ?? "",
      phone: textOf(row, "phone") ?? existing?.phone ?? "",
      interest: textOf(row, "interest") ?? existing?.interest ?? "",
      notes: textOf(row, "notes") ?? existing?.notes ?? "",
      ownerId: ownerCell === null ? existing?.owner_id ?? null : await userIdByUsername(ctx, ownerCell, L_HEADER.owner),
    });
    if ("error" in parsed) throw new ImportRowError(parsed.error, /email/i.test(parsed.error) ? L_HEADER.email : undefined);
    const input = parsed.input;
    const label = `${input.personName}${input.organization ? ` (${input.organization})` : ""}`;
    if (existing) {
      if (!ctx.update) {
        throw new ImportRowError(`${label} is already a lead at ${eventName}. Turn on "Update existing records" to update them.`, L_HEADER.name);
      }
      const changes = (["title", "email", "phone", "interest", "notes"] as const).filter((k) => input[k] !== existing[k]).map((k) => L_HEADER[k]);
      if (input.ownerId !== existing.owner_id) changes.push(L_HEADER.owner);
      if (changes.length === 0) return { action: "unchanged", label, changes };
      await saving(() => updateCrmLead(existing.id, input), L_HEADER.owner);
      return { action: "update", label, changes };
    }
    const created = await saving(() => createCrmLead(eventId, input, ctx.session.uid), L_HEADER.owner);
    if (!created) throw new ImportRowError(`There's no event called "${eventName}"`, L_HEADER.event);
    return { action: "add", label, changes: [] };
  },

  async exportRows() {
    return (await listAllCrmLeads()).map((l) => ({
      event: l.event_name,
      name: l.person_name,
      organization: l.organization,
      title: l.title,
      email: l.email,
      phone: l.phone,
      interest: l.interest,
      owner: l.owner_username ?? "",
      notes: l.notes,
    }));
  },
};
