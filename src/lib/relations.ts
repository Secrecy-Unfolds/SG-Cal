// Investor & Government Relations (0.5.100, docs/erp-v6-roadmap.md
// "Investor & Government Relations", part 1): the organizations and the
// people we deal with there.
//
// An organization is a row of a shared list (investors or
// government_supporters, which Accounting also uses) plus its relationship
// profile (relation_orgs, one per row, made by the schema's triggers). Only
// this module reads the profile and contacts. Accounting sees a row only
// once it's `in_accounting` (lib/investors.ts, lib/governmentSupport.ts).
import { query, withTransaction } from "@/lib/db";
import { assertNothingUnder } from "@/lib/inUse";
import { DEFAULT_PAGE_SIZE, fromWindowedRows, toLimitOffset, type PaginatedResult } from "@/lib/pagination";
import type {
  RelationContactInput,
  RelationKind,
  RelationOrgInput,
  RelationPriority,
  RelationStatus,
} from "@/lib/relationsDisplay";

export type RelationOrgRow = {
  id: number;
  kind: RelationKind;
  // the investor's or the government body's id in its shared list
  ref_id: number;
  name: string;
  // investors.entity_type, or government_supporters.supporter_type
  type: string;
  contact: string;
  in_accounting: boolean;
  status: RelationStatus;
  priority: RelationPriority;
  owner_id: number | null;
  owner_name: string | null;
  website: string;
  email: string;
  phone: string;
  location: string;
  source: string;
  nda_signed_on: string | null;
  notes: string;
  primary_contact: string | null;
  contact_count: number;
  // 0.5.101: the latest meeting, call … that has happened, and the soonest
  // open follow-up.
  last_contact_at: Date | null;
  next_follow_up_on: string | null;
  created_at: Date;
  updated_at: Date;
};

const ORG_SELECT = `
  SELECT o.id,
         CASE WHEN o.investor_id IS NOT NULL THEN 'investor' ELSE 'government' END AS kind,
         COALESCE(o.investor_id, o.supporter_id) AS ref_id,
         COALESCE(i.name, s.name) AS name,
         COALESCE(i.entity_type, s.supporter_type) AS type,
         COALESCE(i.contact, s.contact) AS contact,
         COALESCE(i.in_accounting, s.in_accounting) AS in_accounting,
         o.status, o.priority, o.owner_id, COALESCE(NULLIF(u.name, ''), u.username) AS owner_name,
         o.website, o.email, o.phone, o.location, o.source, o.nda_signed_on, o.notes,
         pc.name AS primary_contact,
         (SELECT COUNT(*) FROM relation_contacts c WHERE c.org_id = o.id)::int AS contact_count,
         (SELECT MAX(x.happened_at) FROM relation_interactions x WHERE x.org_id = o.id AND x.happened_at <= now()) AS last_contact_at,
         (SELECT MIN(x.follow_up_on) FROM relation_interactions x WHERE x.org_id = o.id AND x.follow_up_done_at IS NULL) AS next_follow_up_on,
         o.created_at, o.updated_at
  FROM relation_orgs o
  LEFT JOIN investors i ON i.id = o.investor_id
  LEFT JOIN government_supporters s ON s.id = o.supporter_id
  LEFT JOIN users u ON u.id = o.owner_id
  LEFT JOIN relation_contacts pc ON pc.org_id = o.id AND pc.is_primary
`;

const KIND_WHERE: Record<RelationKind, string> = {
  investor: "o.investor_id IS NOT NULL",
  government: "o.supporter_id IS NOT NULL",
};

export type RelationOrgFilters = {
  search?: string;
  status?: RelationStatus | null;
  priority?: RelationPriority | null;
  ownerId?: number | null;
};

export async function listRelationOrgs(
  kind: RelationKind,
  filters: RelationOrgFilters = {},
  page = 1,
  pageSize = DEFAULT_PAGE_SIZE
): Promise<PaginatedResult<RelationOrgRow>> {
  const { limit, offset } = toLimitOffset(page, pageSize);
  const where = [KIND_WHERE[kind]];
  const params: unknown[] = [limit, offset];
  const search = filters.search?.trim();
  if (search) {
    params.push(search);
    const p = `$${params.length}`;
    where.push(
      `(COALESCE(i.name, s.name) ILIKE '%' || ${p} || '%' OR COALESCE(i.contact, s.contact) ILIKE '%' || ${p} || '%'
        OR o.location ILIKE '%' || ${p} || '%' OR o.source ILIKE '%' || ${p} || '%'
        OR EXISTS (SELECT 1 FROM relation_contacts c WHERE c.org_id = o.id AND (c.name ILIKE '%' || ${p} || '%' OR c.title ILIKE '%' || ${p} || '%')))`
    );
  }
  if (filters.status) {
    params.push(filters.status);
    where.push(`o.status = $${params.length}`);
  }
  if (filters.priority) {
    params.push(filters.priority);
    where.push(`o.priority = $${params.length}`);
  }
  if (filters.ownerId) {
    params.push(filters.ownerId);
    where.push(`o.owner_id = $${params.length}`);
  }
  const res = await query<RelationOrgRow & { total_count: string }>(
    `SELECT * , COUNT(*) OVER() AS total_count FROM (${ORG_SELECT} WHERE ${where.join(" AND ")}) t
     ORDER BY lower(t.name), t.id LIMIT $1 OFFSET $2`,
    params
  );
  return fromWindowedRows(res.rows);
}

// How many of each kind are at each status (the list's filter chips).
export async function countRelationOrgsByStatus(kind: RelationKind): Promise<Partial<Record<RelationStatus, number>>> {
  const res = await query<{ status: RelationStatus; n: number }>(
    `SELECT o.status, COUNT(*)::int AS n FROM relation_orgs o WHERE ${KIND_WHERE[kind]} GROUP BY o.status`
  );
  return Object.fromEntries(res.rows.map((r) => [r.status, r.n]));
}

export async function getRelationOrg(id: number): Promise<RelationOrgRow | null> {
  const res = await query<RelationOrgRow>(`${ORG_SELECT} WHERE o.id = $1`, [id]);
  return res.rows[0] ?? null;
}

export class RelationConflictError extends Error {
  readonly status = 409;
}

export function isRelationConflictError(err: unknown): err is RelationConflictError {
  return err instanceof RelationConflictError;
}

async function assertNameFree(kind: RelationKind, name: string, exceptRefId: number | null): Promise<void> {
  const table = kind === "investor" ? "investors" : "government_supporters";
  const res = await query<{ id: number }>(
    `SELECT id FROM ${table} WHERE lower(name) = lower($1) AND ($2::int IS NULL OR id <> $2) LIMIT 1`,
    [name, exceptRefId]
  );
  if (res.rows[0]) {
    throw new RelationConflictError(
      kind === "investor"
        ? `An investor named "${name}" is already in the list: open that one instead.`
        : `A government body named "${name}" is already in the list: open that one instead.`
    );
  }
}

async function assertOwnerExists(ownerId: number | null): Promise<void> {
  if (ownerId === null) return;
  const res = await query(`SELECT 1 FROM users WHERE id = $1`, [ownerId]);
  if (res.rowCount === 0) throw new RelationConflictError("That owner's account no longer exists: reload the page and pick again.");
}

const PROFILE_SET = `status = $2, priority = $3, owner_id = $4, website = $5, email = $6, phone = $7,
  location = $8, source = $9, nda_signed_on = $10, notes = $11, updated_at = now()`;

function profileParams(input: RelationOrgInput): unknown[] {
  return [
    input.status,
    input.priority,
    input.ownerId,
    input.website,
    input.email,
    input.phone,
    input.location,
    input.source,
    input.ndaSignedOn,
    input.notes,
  ];
}

// Added here, so not in Accounting until it's handed over.
export async function createRelationOrg(kind: RelationKind, input: RelationOrgInput, createdBy: number): Promise<RelationOrgRow> {
  await assertNameFree(kind, input.name, null);
  await assertOwnerExists(input.ownerId);
  const orgId = await withTransaction(async (client) => {
    const ref =
      kind === "investor"
        ? await client.query<{ id: number }>(
            `INSERT INTO investors (name, contact, entity_type, in_accounting) VALUES ($1, $2, $3, false) RETURNING id`,
            [input.name, input.contact, input.type]
          )
        : await client.query<{ id: number }>(
            `INSERT INTO government_supporters (name, supporter_type, contact, in_accounting) VALUES ($1, $2, $3, false) RETURNING id`,
            [input.name, input.type, input.contact]
          );
    const column = kind === "investor" ? "investor_id" : "supporter_id";
    const res = await client.query<{ id: number }>(
      `UPDATE relation_orgs SET ${PROFILE_SET}, created_by = $12 WHERE ${column} = $1 RETURNING id`,
      [ref.rows[0].id, ...profileParams(input), createdBy]
    );
    return res.rows[0].id;
  });
  const created = await getRelationOrg(orgId);
  if (!created) throw new Error("Failed to load the organization just added");
  return created;
}

export async function updateRelationOrg(id: number, input: RelationOrgInput): Promise<RelationOrgRow | null> {
  const current = await getRelationOrg(id);
  if (!current) return null;
  await assertNameFree(current.kind, input.name, current.ref_id);
  await assertOwnerExists(input.ownerId);
  await withTransaction(async (client) => {
    if (current.kind === "investor") {
      await client.query(`UPDATE investors SET name = $1, contact = $2, entity_type = $3 WHERE id = $4`, [
        input.name,
        input.contact,
        input.type,
        current.ref_id,
      ]);
    } else {
      await client.query(`UPDATE government_supporters SET name = $1, supporter_type = $2, contact = $3 WHERE id = $4`, [
        input.name,
        input.type,
        input.contact,
        current.ref_id,
      ]);
    }
    await client.query(`UPDATE relation_orgs SET ${PROFILE_SET} WHERE id = $1`, [id, ...profileParams(input)]);
  });
  return getRelationOrg(id);
}

// Hands it to Accounting, which can then record investments or support
// against it. Accounting sees its name, type and contact line only.
export async function sendRelationOrgToAccounting(id: number): Promise<RelationOrgRow | null> {
  const current = await getRelationOrg(id);
  if (!current) return null;
  const table = current.kind === "investor" ? "investors" : "government_supporters";
  await query(`UPDATE ${table} SET in_accounting = true WHERE id = $1`, [current.ref_id]);
  return getRelationOrg(id);
}

// Deletes the organization from the shared list (its profile and contact
// people go with it). Refused while Accounting holds money records for it.
export async function deleteRelationOrg(id: number): Promise<boolean> {
  const current = await getRelationOrg(id);
  if (!current) return false;
  if (current.kind === "investor") {
    const c = (await query<{ n: number }>(`SELECT COUNT(*)::int AS n FROM investments WHERE investor_id = $1`, [current.ref_id])).rows[0];
    // 0.5.125: its shares, options and SAFEs on the cap table stay too.
    const cap = (
      await query<{ entries: number; convertibles: number }>(
        `SELECT (SELECT COUNT(DISTINCT l.event_id)::int FROM cap_lines l JOIN cap_holders h ON h.id = l.holder_id WHERE h.org_id = $1) AS entries,
                (SELECT COUNT(*)::int FROM cap_convertibles c JOIN cap_holders h ON h.id = c.holder_id WHERE h.org_id = $1) AS convertibles`,
        [id]
      )
    ).rows[0];
    assertNothingUnder("investor", [
      { count: c.n, one: "investment recorded in Accounting", many: "investments recorded in Accounting" },
      { count: cap.entries, one: "entry on the cap table", many: "entries on the cap table" },
      { count: cap.convertibles, one: "SAFE or note on the cap table", many: "SAFEs or notes on the cap table" },
    ]);
    await query(`DELETE FROM investors WHERE id = $1`, [current.ref_id]);
  } else {
    const c = (await query<{ n: number }>(`SELECT COUNT(*)::int AS n FROM government_support WHERE supporter_id = $1`, [current.ref_id])).rows[0];
    assertNothingUnder("government body", [
      { count: c.n, one: "support record in Accounting", many: "support records in Accounting" },
    ]);
    await query(`DELETE FROM government_supporters WHERE id = $1`, [current.ref_id]);
  }
  return true;
}

// Whether the Relations team keeps anything on this investor or government
// body beyond the bare row: Accounting's delete then only takes it off
// Accounting's list (lib/investors.ts, lib/governmentSupport.ts), so the
// team's work isn't lost. Meetings (0.5.101), rounds (0.5.102), requests and
// obligations (0.5.103), and a holder on the cap table (0.5.125) count too.
export async function relationsHoldData(kind: RelationKind, refId: number): Promise<boolean> {
  const column = kind === "investor" ? "investor_id" : "supporter_id";
  const res = await query<{ held: boolean }>(
    `SELECT (o.created_by IS NOT NULL OR o.owner_id IS NOT NULL OR o.nda_signed_on IS NOT NULL
             OR o.website <> '' OR o.email <> '' OR o.phone <> '' OR o.location <> '' OR o.source <> '' OR o.notes <> ''
             OR EXISTS (SELECT 1 FROM relation_contacts c WHERE c.org_id = o.id)
             OR EXISTS (SELECT 1 FROM relation_interactions x WHERE x.org_id = o.id)
             OR EXISTS (SELECT 1 FROM round_investors r WHERE r.org_id = o.id)
             OR EXISTS (SELECT 1 FROM government_requests g WHERE g.org_id = o.id)
             OR EXISTS (SELECT 1 FROM relation_obligations b WHERE b.org_id = o.id)
             OR EXISTS (SELECT 1 FROM cap_holders ch WHERE ch.org_id = o.id)) AS held
     FROM relation_orgs o WHERE o.${column} = $1`,
    [refId]
  );
  return res.rows[0]?.held ?? false;
}

// ---- Contact people ----

export type RelationContactRow = {
  id: number;
  org_id: number;
  name: string;
  title: string;
  email: string;
  phone: string;
  notes: string;
  is_primary: boolean;
  created_at: Date;
};

const CONTACT_COLUMNS = "id, org_id, name, title, email, phone, notes, is_primary, created_at";

export async function listRelationContacts(orgId: number): Promise<RelationContactRow[]> {
  const res = await query<RelationContactRow>(
    `SELECT ${CONTACT_COLUMNS} FROM relation_contacts WHERE org_id = $1 ORDER BY is_primary DESC, lower(name), id`,
    [orgId]
  );
  return res.rows;
}

export async function getRelationContact(id: number): Promise<RelationContactRow | null> {
  const res = await query<RelationContactRow>(`SELECT ${CONTACT_COLUMNS} FROM relation_contacts WHERE id = $1`, [id]);
  return res.rows[0] ?? null;
}

// The first person added is the primary contact; marking another one
// primary takes it off the previous one (one per organization, enforced by
// the schema's partial unique index too).
// Null when the organization is gone.
export async function createRelationContact(
  orgId: number,
  input: RelationContactInput,
  createdBy: number
): Promise<RelationContactRow | null> {
  const id = await withTransaction(async (client) => {
    // Locks the organization, so two people added at once can't both
    // become the primary contact.
    const org = await client.query(`SELECT 1 FROM relation_orgs WHERE id = $1 FOR UPDATE`, [orgId]);
    if (org.rowCount === 0) return null;
    const others = await client.query(`SELECT 1 FROM relation_contacts WHERE org_id = $1 LIMIT 1`, [orgId]);
    const primary = input.isPrimary || others.rowCount === 0;
    if (primary) await client.query(`UPDATE relation_contacts SET is_primary = false WHERE org_id = $1 AND is_primary`, [orgId]);
    const res = await client.query<{ id: number }>(
      `INSERT INTO relation_contacts (org_id, name, title, email, phone, notes, is_primary, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`,
      [orgId, input.name, input.title, input.email, input.phone, input.notes, primary, createdBy]
    );
    await client.query(`UPDATE relation_orgs SET updated_at = now() WHERE id = $1`, [orgId]);
    return res.rows[0].id;
  });
  return id === null ? null : getRelationContact(id);
}

export async function updateRelationContact(id: number, input: RelationContactInput): Promise<RelationContactRow | null> {
  const current = await getRelationContact(id);
  if (!current) return null;
  await withTransaction(async (client) => {
    await client.query(`SELECT 1 FROM relation_orgs WHERE id = $1 FOR UPDATE`, [current.org_id]);
    if (input.isPrimary && !current.is_primary) {
      await client.query(`UPDATE relation_contacts SET is_primary = false WHERE org_id = $1 AND is_primary`, [current.org_id]);
    }
    await client.query(
      `UPDATE relation_contacts SET name = $2, title = $3, email = $4, phone = $5, notes = $6, is_primary = $7 WHERE id = $1`,
      [id, input.name, input.title, input.email, input.phone, input.notes, input.isPrimary]
    );
    await client.query(`UPDATE relation_orgs SET updated_at = now() WHERE id = $1`, [current.org_id]);
  });
  return getRelationContact(id);
}

export async function deleteRelationContact(id: number): Promise<boolean> {
  const res = await query(`DELETE FROM relation_contacts WHERE id = $1`, [id]);
  return (res.rowCount ?? 0) > 0;
}

// ---- Pickers ----

export type OwnerOption = { id: number; name: string };

// Anyone with an account can own a relationship; shown by name.
export async function listOwnerOptions(): Promise<OwnerOption[]> {
  const res = await query<OwnerOption>(
    `SELECT id, COALESCE(NULLIF(name, ''), username) AS name FROM users ORDER BY lower(COALESCE(NULLIF(name, ''), username))`
  );
  return res.rows;
}

// ---- For the CSV imports (0.5.105, lib/imports/relationsImport.ts) ----

// Every organization of one kind, with its owner's username (the imports
// name people by username), for "Download current records".
export async function listAllRelationOrgs(kind: RelationKind): Promise<(RelationOrgRow & { owner_username: string | null })[]> {
  const res = await query<RelationOrgRow & { owner_username: string | null }>(
    `SELECT t.*, ou.username AS owner_username FROM (${ORG_SELECT} WHERE ${KIND_WHERE[kind]}) t
     LEFT JOIN users ou ON ou.id = t.owner_id ORDER BY lower(t.name), t.id`
  );
  return res.rows;
}

// Every contact person, with their organization, for "Download current records".
export async function listAllRelationContacts(): Promise<(RelationContactRow & { org_name: string; org_kind: RelationKind })[]> {
  const res = await query<RelationContactRow & { org_name: string; org_kind: RelationKind }>(
    `SELECT c.id, c.org_id, c.name, c.title, c.email, c.phone, c.notes, c.is_primary, c.created_at,
            COALESCE(i.name, s.name) AS org_name, CASE WHEN o.investor_id IS NOT NULL THEN 'investor' ELSE 'government' END AS org_kind
     FROM relation_contacts c JOIN relation_orgs o ON o.id = c.org_id
     LEFT JOIN investors i ON i.id = o.investor_id LEFT JOIN government_supporters s ON s.id = o.supporter_id
     ORDER BY org_kind, lower(COALESCE(i.name, s.name)), c.is_primary DESC, lower(c.name)`
  );
  return res.rows;
}
