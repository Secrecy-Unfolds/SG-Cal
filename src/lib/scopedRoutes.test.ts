import { describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

// 0.5.31: a record opened by id follows the same Team/Project rule as its
// list. zz_lead (uid 7, a plain user with the module) leads team 20 only.
// PO 1 is team 20's; PO 2 is team 21's. Vendor invoice 10 is on PO 1, 11 on
// PO 2. Customer invoice 100 is team 20's, 200 team 21's.

vi.mock("@/lib/auth", () => ({ getSession: async () => ({ uid: 7, username: "zz_lead", role: "user" }) }));
vi.mock("@/lib/orgModules", () => ({ canAccessModule: async () => true }));
vi.mock("@/lib/orgHierarchy", () => ({
  loadOrgSnapshot: async () => ({
    people: new Map(),
    boss: new Map(),
    teamOfMember: new Map(),
    projectOfDirect: new Map(),
    teamOfLead: new Map([[7, 20]]),
    projectsHeadedBy: new Map(),
    teamsInProject: new Map(),
  }),
}));
const po = (id: number, team: number) => ({ id, project_id: 3, team_id: team, vendor_id: null, product_id: null });
vi.mock("@/lib/purchaseOrders", () => ({ getPurchaseOrderById: async (id: number) => (id === 1 ? po(1, 20) : id === 2 ? po(2, 21) : null) }));
vi.mock("@/lib/vendorInvoices", () => ({
  getVendorInvoiceById: async (id: number) => (id === 10 ? { id: 10, purchase_order_id: 1 } : id === 11 ? { id: 11, purchase_order_id: 2 } : null),
  listVendorInvoicesForPO: async () => [],
  createVendorInvoice: vi.fn(),
}));
vi.mock("@/lib/invoices", () => ({
  getInvoiceById: async (id: number) =>
    id === 100 ? { id, project_id: 3, team_id: 20, customer_id: 1, access_token: "tok100" } : id === 200 ? { id, project_id: 3, team_id: 21, customer_id: 1, access_token: "tok200" } : null,
  listLineItemsForInvoice: async () => [],
  deleteInvoice: vi.fn(),
  updateInvoice: vi.fn(),
}));
vi.mock("@/lib/customers", () => ({ getCustomerById: async () => ({ id: 1, name: "ZZ Customer" }) }));
vi.mock("@/lib/goodsReceipts", () => ({ listGoodsReceiptsForPO: async () => [], createGoodsReceipt: vi.fn() }));
vi.mock("@/lib/vendorPayments", () => ({ listPaymentsForInvoice: async () => [], createPayment: vi.fn() }));
vi.mock("@/lib/procurement", () => ({ getVendorById: async () => null }));
vi.mock("@/lib/pdf/purchaseOrderPdf", () => ({ renderPurchaseOrderPdf: async () => Buffer.from("%PDF-") }));
vi.mock("@/lib/pdf/vendorInvoicePdf", () => ({ renderVendorInvoicePdf: async () => Buffer.from("%PDF-") }));
vi.mock("@/lib/pdf/invoicePdf", () => ({ renderInvoicePdf: async () => Buffer.from("%PDF-") }));
// 0.5.75: the invoice PDF routes read SeaGuard's VATIN.
vi.mock("@/lib/settings", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/settings")>()),
  getCompanyVatin: async () => "",
}));
vi.mock("@/lib/pdf/stamp", () => ({ pdfStamp: async () => ({ by: "ZZ Lead", at: new Date() }) }));
vi.mock("@/lib/mailer", () => ({ sendMailInBackground: vi.fn(), getAdminLevelRecipientEmails: async () => [] }));

import * as poPdf from "@/app/api/purchase-orders/[id]/pdf/route";
import * as poGrn from "@/app/api/purchase-orders/[id]/grn/route";
import * as poInvoices from "@/app/api/purchase-orders/[id]/invoices/route";
import * as viPdf from "@/app/api/vendor-invoices/[id]/pdf/route";
import * as viPayments from "@/app/api/vendor-invoices/[id]/payments/route";
import * as invoice from "@/app/api/invoices/[id]/route";
import * as invoicePdf from "@/app/api/invoices/[id]/pdf/route";

type Get = (req: NextRequest, ctx: { params: { id: string } }) => Promise<Response>;
const status = async (get: unknown, id: number, query = "") =>
  (await (get as Get)(new NextRequest(`http://localhost/x${query}`), { params: { id: String(id) } })).status;

describe("records opened by id", () => {
  it("open for the lead's own team", async () => {
    expect(await status(poPdf.GET, 1)).toBe(200);
    expect(await status(poGrn.GET, 1)).toBe(200);
    expect(await status(poInvoices.GET, 1)).toBe(200);
    expect(await status(viPdf.GET, 10)).toBe(200);
    expect(await status(viPayments.GET, 10)).toBe(200);
    expect(await status(invoice.GET, 100)).toBe(200);
    expect(await status(invoicePdf.GET, 100)).toBe(200);
  });

  it("are refused for another team, whatever the number in the link", async () => {
    expect(await status(poPdf.GET, 2)).toBe(403);
    expect(await status(poGrn.GET, 2)).toBe(403);
    expect(await status(poInvoices.GET, 2)).toBe(403);
    expect(await status(viPdf.GET, 11)).toBe(403);
    expect(await status(viPayments.GET, 11)).toBe(403);
    expect(await status(invoice.GET, 200)).toBe(403);
    expect(await status(invoicePdf.GET, 200)).toBe(401);
  });

  it("still opens a customer's emailed invoice link (its own token), and only that invoice", async () => {
    expect(await status(invoicePdf.GET, 200, "?token=tok200")).toBe(200);
    expect(await status(invoicePdf.GET, 200, "?token=tok100")).toBe(401);
  });
});
