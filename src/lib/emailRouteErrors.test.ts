import { afterAll, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

// 0.5.36: the three routes that email an outside party (customer invoice,
// vendor RFQ, vendor PO) keep the mail relay's own error text in the server
// log and give the browser a plain message. Every data getter, PDF renderer
// and the mailer are mocked, so nothing here touches a database or sends mail.

const RELAY_ERROR = new Error("relay said: 535 auth failed at smtp.internal:587");
const sendMail = vi.fn(async () => {
  throw RELAY_ERROR;
});

vi.mock("@/lib/auth", () => ({ getSession: async () => ({ uid: 1, username: "zz_admin", role: "super_admin" }) }));
vi.mock("@/lib/mailer", () => ({ sendMail: (...a: unknown[]) => sendMail(...(a as [])) }));

vi.mock("@/lib/invoices", () => ({
  getInvoiceById: async () => ({ id: 100, invoice_number: "ZZ-INV-1", customer_id: 1, customer_email: "zz-customer@example.test" }),
  listLineItemsForInvoice: async () => [],
  markInvoiceSent: vi.fn(),
}));
vi.mock("@/lib/customers", () => ({ getCustomerById: async () => ({ id: 1, name: "ZZ Customer" }) }));
vi.mock("@/lib/pdf/invoicePdf", () => ({ renderInvoicePdf: async () => Buffer.from("%PDF-") }));
// 0.5.75: the invoice PDF routes read SeaGuard's VATIN.
vi.mock("@/lib/settings", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/settings")>()),
  getCompanyVatin: async () => "",
}));
vi.mock("@/lib/invoicesEmailTemplates", () => ({ invoiceEmail: () => ({ subject: "ZZ invoice", html: "<p>ZZ</p>" }) }));

vi.mock("@/lib/procurement", () => ({
  getProductVendorById: async () => ({ id: 5, product_id: 3, email: "zz-vendor@example.test" }),
  getProductById: async () => ({ id: 3, name: "ZZ Product" }),
  markRfqSent: async () => ({ id: 5, product_id: 3, email: "zz-vendor@example.test" }),
  isRfqStatus: () => true,
  updateRfqStatus: vi.fn(),
  getVendorById: async () => ({ id: 9, email: "zz-vendor@example.test" }),
}));
vi.mock("@/lib/procurementEmailTemplates", () => ({ rfqEmail: () => ({ subject: "ZZ RFQ", html: "<p>ZZ</p>" }) }));
vi.mock("@/lib/pdf/rfqPdf", () => ({ renderRfqPdf: async () => Buffer.from("%PDF-") }));

vi.mock("@/lib/purchaseOrders", () => ({ getPurchaseOrderById: async () => ({ id: 1, vendor_id: 9 }) }));
vi.mock("@/lib/pdf/purchaseOrderPdf", () => ({ renderPurchaseOrderPdf: async () => Buffer.from("%PDF-") }));
vi.mock("@/lib/purchaseOrderEmailTemplates", () => ({ purchaseOrderVendorEmail: () => ({ subject: "ZZ PO", html: "<p>ZZ</p>" }) }));

import * as invoiceEmail from "@/app/api/invoices/[id]/email/route";
import * as rfqEmail from "@/app/api/procurement/product-vendors/[id]/rfq/route";
import * as poEmail from "@/app/api/purchase-orders/[id]/email-vendor/route";

const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
afterAll(() => consoleError.mockRestore());

type Post = (req: NextRequest, ctx: { params: { id: string } }) => Promise<Response>;

describe("email routes when the mail relay fails", () => {
  for (const [name, post] of [
    ["customer invoice email", invoiceEmail.POST],
    ["vendor RFQ email", rfqEmail.POST],
    ["vendor purchase order email", poEmail.POST],
  ] as const) {
    it(`${name}: 502 with a plain message, relay details only in the server log`, async () => {
      sendMail.mockClear();
      consoleError.mockClear();

      const res = await (post as Post)(new NextRequest("http://localhost/x", { method: "POST" }), { params: { id: "1" } });
      const body = await res.json();

      expect(sendMail).toHaveBeenCalledTimes(1);
      expect(res.status).toBe(502);
      expect(typeof body.error).toBe("string");
      expect(body.error).not.toContain("smtp.internal");
      expect(body.error).not.toContain("535");
      expect(body.error).not.toContain("relay said");
      expect(consoleError).toHaveBeenCalledWith(expect.any(String), RELAY_ERROR);
    });
  }
});
