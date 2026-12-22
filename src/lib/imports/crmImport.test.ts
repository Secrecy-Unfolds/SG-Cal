import { beforeEach, describe, expect, it, vi } from "vitest";
import type { CrmAccountRow, CrmContactRow } from "@/lib/crm";

// Imports → Customers and prospects, and Customer contact people (0.5.119,
// Customer Relations item 7): matched by ID or by name across the one
// customer list, the form's own checks, "Update existing records", and
// only the columns that change reported. Made-up data, no database.

const NAVY = {
  id: 10,
  name: "ZZ Navy",
  contact: "Ops desk",
  email: "ops@zz.example",
  address: "",
  vatin: "",
  in_accounting: false,
  org_type: "navy",
  country: "Oman",
  status: "prospect",
  owner_id: 1,
  owner_name: "ZZ Ali",
  website: "",
  phone: "",
  notes: "",
} as unknown as CrmAccountRow;

const CAPTAIN: CrmContactRow = {
  id: 50,
  customer_id: 10,
  name: "ZZ Captain",
  title: "Captain",
  decision_role: "decision_maker",
  email: "",
  phone: "",
  notes: "",
  is_primary: true,
  created_at: new Date("2026-12-01T06:00:00Z"),
};

const USERS = [
  { id: 1, username: "zz_ali" },
  { id: 2, username: "zz_sara" },
];

vi.mock("@/lib/db", () => ({
  query: vi.fn(async (sql: string, params?: unknown[]) => {
    if (sql.includes("FROM users")) return { rows: USERS };
    if (sql.includes("FROM crm_events")) return { rows: [{ id: 3, name: "ZZ IDEX 2027" }, { id: 4, name: "ZZ Twice" }, { id: 5, name: "zz twice" }] };
    if (sql.includes("WHERE lower(btrim(name))")) {
      const name = String(params?.[0]).trim().toLowerCase();
      return { rows: ["ZZ Navy", "ZZ Coast Guard"].filter((n) => n.toLowerCase() === name).map((n) => ({ id: n === "ZZ Navy" ? 10 : 11, name: n })) };
    }
    if (sql.includes("FROM customers")) return { rows: [{ id: 10, name: "ZZ Navy" }, { id: 11, name: "ZZ Coast Guard" }] };
    throw new Error(`unexpected query: ${sql}`);
  }),
}));
vi.mock("@/lib/orgModules", () => ({ canModule: vi.fn(async () => true) }));
vi.mock("@/lib/crm", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/crm")>();
  return {
    CrmConflictError: real.CrmConflictError,
    isCrmConflictError: real.isCrmConflictError,
    getCrmAccount: vi.fn(async (id: number) => (id === 10 ? NAVY : null)),
    createCrmAccount: vi.fn(async () => NAVY),
    updateCrmAccount: vi.fn(async () => NAVY),
    listAllCrmAccounts: vi.fn(async () => [{ ...NAVY, owner_username: "zz_ali" }]),
    listCrmContacts: vi.fn(async (customerId: number) => (customerId === 10 ? [CAPTAIN] : [])),
    createCrmContact: vi.fn(async () => CAPTAIN),
    updateCrmContact: vi.fn(async () => CAPTAIN),
    listAllCrmContacts: vi.fn(async () => [{ ...CAPTAIN, customer_name: "ZZ Navy" }]),
  };
});

const LEAD = {
  id: 70,
  event_id: 3,
  person_name: "ZZ Cdr Said",
  organization: "ZZ Navy",
  title: "Commander",
  email: "",
  phone: "",
  interest: "Interceptors",
  notes: "",
  owner_id: 1,
  owner_name: "ZZ Ali",
  status: "new",
};
vi.mock("@/lib/crmEvents", () => ({
  listCrmLeads: vi.fn(async (eventId: number) => (eventId === 3 ? [LEAD] : [])),
  createCrmLead: vi.fn(async () => LEAD),
  updateCrmLead: vi.fn(async () => LEAD),
  listAllCrmLeads: vi.fn(async () => [{ ...LEAD, event_name: "ZZ IDEX 2027", owner_username: "zz_ali" }]),
}));

import { crmAccountsImport, crmContactsImport, crmLeadsImport } from "@/lib/imports/crmImport";
import { createCrmLead, updateCrmLead } from "@/lib/crmEvents";
import { IMPORTS } from "@/lib/imports/registry";
import { createCrmAccount, createCrmContact, updateCrmAccount, updateCrmContact } from "@/lib/crm";
import { canModule } from "@/lib/orgModules";
import { ImportRowError, type ImportRunContext } from "@/lib/imports/context";
import type { CellValue } from "@/lib/imports/cells";

function context(update = false) {
  const memo = new Map<string, unknown>();
  const warnings: { column: string | null; message: string }[] = [];
  const ctx = {
    session: { uid: 7, role: "user" },
    update,
    commit: false,
    memo: async (key: string, load: () => Promise<unknown>) => (memo.has(key) ? memo.get(key) : memo.set(key, await load()).get(key)),
    warn: (column: string | null, message: string) => warnings.push({ column, message }),
  } as unknown as ImportRunContext;
  return { ctx, warnings };
}
const row = (values: Record<string, CellValue>) => ({ number: 2, values });

beforeEach(() => vi.clearAllMocks());

describe("the Customers and prospects import", () => {
  it("is on the Import page, for Edit on Sales", async () => {
    expect(IMPORTS).toContain(crmAccountsImport);
    expect(IMPORTS).toContain(crmContactsImport);
    await crmAccountsImport.canRun({ uid: 7, role: "user" } as never);
    expect(canModule).toHaveBeenCalledWith(expect.anything(), "sales", "edit");
  });

  it("adds a new one as a prospect of type Other with no owner when those cells are blank", async () => {
    const { ctx } = context();
    const out = await crmAccountsImport.applyRow(row({ name: "ZZ Port Authority" }), ctx);
    expect(out).toEqual({ action: "add", label: "ZZ Port Authority", changes: [] });
    expect(createCrmAccount).toHaveBeenCalledWith(
      expect.objectContaining({ name: "ZZ Port Authority", orgType: "other", status: "prospect", ownerId: null, country: "" }),
      7
    );
  });

  it("reads the type, status and owner by their labels and username", async () => {
    const { ctx } = context();
    await crmAccountsImport.applyRow(row({ name: "ZZ Coast", type: "coast guard", status: "Former customer", owner: "ZZ_SARA" }), ctx);
    expect(createCrmAccount).toHaveBeenCalledWith(expect.objectContaining({ orgType: "coast_guard", status: "former", ownerId: 2 }), 7);
  });

  it("warns when a new name looks like an existing one", async () => {
    const { ctx, warnings } = context();
    await crmAccountsImport.applyRow(row({ name: "ZZ Navvy" }), ctx);
    expect(warnings).toEqual([{ column: "Name", message: expect.stringContaining('looks like "ZZ Navy"') }]);
  });

  it("treats a name already in the list as that customer: a problem unless updating", async () => {
    const { ctx } = context(false);
    await expect(crmAccountsImport.applyRow(row({ name: "zz navy", country: "UAE" }), ctx)).rejects.toThrow(/already exists.*Update existing records/);
    expect(createCrmAccount).not.toHaveBeenCalled();
  });

  it("updates only the filled-in cells, keeps the name when found by name, and lists what changed", async () => {
    const { ctx } = context(true);
    const out = await crmAccountsImport.applyRow(row({ name: "zz navy", country: "UAE", status: "Customer" }), ctx);
    expect(out).toEqual({ action: "update", label: "ZZ Navy", changes: ["Status", "Country"] });
    expect(updateCrmAccount).toHaveBeenCalledWith(10, expect.objectContaining({ name: "ZZ Navy", status: "active", country: "UAE", email: "ops@zz.example", ownerId: 1 }));
  });

  it("renames by ID, and says unchanged when nothing differs", async () => {
    const { ctx } = context(true);
    expect(await crmAccountsImport.applyRow(row({ id: 10, name: "ZZ Royal Navy" }), ctx)).toEqual({ action: "update", label: "ZZ Royal Navy", changes: ["Name"] });
    expect(await crmAccountsImport.applyRow(row({ id: 10, name: "ZZ Navy" }), ctx)).toEqual({ action: "unchanged", label: "ZZ Navy", changes: [] });
    await expect(crmAccountsImport.applyRow(row({ id: 99, name: "ZZ Gone" }), ctx)).rejects.toThrow("There's no customer with ID 99");
  });

  it("applies the form's checks and points at the column", async () => {
    const { ctx } = context();
    const err = await crmAccountsImport.applyRow(row({ name: "ZZ New", email: "not-an-email" }), ctx).catch((e) => e);
    expect(err).toBeInstanceOf(ImportRowError);
    expect(err).toMatchObject({ message: "That email doesn't look right", column: "Email" });
    await expect(crmAccountsImport.applyRow(row({ name: "ZZ New", owner: "nobody" }), ctx)).rejects.toThrow(`There's no one with the username "nobody"`);
  });

  it("downloads the current records in the template's own columns", async () => {
    const rows = await crmAccountsImport.exportRows!({ uid: 7, role: "user" } as never);
    expect(rows).toEqual([expect.objectContaining({ id: 10, name: "ZZ Navy", type: "Navy", status: "Prospect", owner: "zz_ali", contact: "Ops desk" })]);
    const keys = crmAccountsImport.catalog.columns.map((c) => c.key);
    expect(Object.keys(rows[0]).sort()).toEqual([...keys].sort());
  });
});

describe("the Customer contact people import", () => {
  it("adds a person at a customer named in the file, role Other when blank", async () => {
    const { ctx } = context();
    const out = await crmContactsImport.applyRow(row({ customer: "zz coast guard", name: "ZZ Commander" }), ctx);
    expect(out).toEqual({ action: "add", label: "ZZ Commander (ZZ Coast Guard)", changes: [] });
    expect(createCrmContact).toHaveBeenCalledWith(11, expect.objectContaining({ name: "ZZ Commander", decisionRole: "other", isPrimary: false }), 7);
  });

  it("says when the customer isn't in the list", async () => {
    const { ctx } = context();
    await expect(crmContactsImport.applyRow(row({ customer: "ZZ Nobody", name: "ZZ X" }), ctx)).rejects.toThrow(`There's no customer called "ZZ Nobody"`);
  });

  it("updates a person of the same name there only with Update existing records on", async () => {
    await expect(crmContactsImport.applyRow(row({ customer: "ZZ Navy", name: "zz captain", phone: "+968 1" }), context(false).ctx)).rejects.toThrow(
      /already at ZZ Navy/
    );
    const out = await crmContactsImport.applyRow(row({ customer: "ZZ Navy", name: "zz captain", phone: "+968 1", role: "Procurement" }), context(true).ctx);
    expect(out).toEqual({ action: "update", label: "ZZ Captain (ZZ Navy)", changes: ["Phone", "Role in the decision"] });
    expect(updateCrmContact).toHaveBeenCalledWith(50, expect.objectContaining({ name: "ZZ Captain", title: "Captain", decisionRole: "procurement", isPrimary: true }));
  });

  it("downloads everyone with their customer, in the template's own columns", async () => {
    const rows = await crmContactsImport.exportRows!({ uid: 7, role: "user" } as never);
    expect(rows).toEqual([{ customer: "ZZ Navy", name: "ZZ Captain", title: "Captain", role: "Decision maker", email: "", phone: "", primary: "yes", notes: "" }]);
  });
});

describe("the Event leads import", () => {
  it("is on the Import page", () => {
    expect(IMPORTS).toContain(crmLeadsImport);
  });

  it("adds a lead to the event named in the file, owned by the importer unless an owner is given", async () => {
    const { ctx } = context();
    expect(await crmLeadsImport.applyRow(row({ event: "zz idex 2027", name: "ZZ Lt Huda", organization: "ZZ Coast Guard" }), ctx)).toEqual({
      action: "add",
      label: "ZZ Lt Huda (ZZ Coast Guard)",
      changes: [],
    });
    expect(createCrmLead).toHaveBeenCalledWith(3, expect.objectContaining({ personName: "ZZ Lt Huda", organization: "ZZ Coast Guard", ownerId: null }), 7);
    await crmLeadsImport.applyRow(row({ event: "ZZ IDEX 2027", name: "ZZ Other", owner: "zz_sara" }), ctx);
    expect(createCrmLead).toHaveBeenLastCalledWith(3, expect.objectContaining({ ownerId: 2 }), 7);
  });

  it("says when the event isn't there, or the name fits more than one", async () => {
    const { ctx } = context();
    await expect(crmLeadsImport.applyRow(row({ event: "ZZ Nowhere", name: "x" }), ctx)).rejects.toThrow(`There's no event called "ZZ Nowhere"`);
    await expect(crmLeadsImport.applyRow(row({ event: "ZZ Twice", name: "x" }), ctx)).rejects.toThrow(/More than one event/);
  });

  it("treats the same name and organization at that event as the same lead, updated only when asked", async () => {
    await expect(crmLeadsImport.applyRow(row({ event: "ZZ IDEX 2027", name: "zz cdr said", organization: "zz navy" }), context(false).ctx)).rejects.toThrow(
      /already a lead at ZZ IDEX 2027/
    );
    const out = await crmLeadsImport.applyRow(row({ event: "ZZ IDEX 2027", name: "zz cdr said", organization: "zz navy", phone: "+968 2" }), context(true).ctx);
    expect(out).toEqual({ action: "update", label: "ZZ Cdr Said (ZZ Navy)", changes: ["Phone"] });
    expect(updateCrmLead).toHaveBeenCalledWith(70, expect.objectContaining({ personName: "ZZ Cdr Said", phone: "+968 2", interest: "Interceptors", ownerId: 1 }));
  });

  it("downloads every lead in the template's own columns", async () => {
    const rows = await crmLeadsImport.exportRows!({ uid: 7, role: "user" } as never);
    expect(rows).toEqual([
      { event: "ZZ IDEX 2027", name: "ZZ Cdr Said", organization: "ZZ Navy", title: "Commander", email: "", phone: "", interest: "Interceptors", owner: "zz_ali", notes: "" },
    ]);
  });
});
