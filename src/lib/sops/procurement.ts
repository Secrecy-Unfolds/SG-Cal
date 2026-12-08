import type { ModuleSops } from "@/lib/sops/types";

// Procurement & Vendors SOPs (0.5.107), as the module stands at 0.5.106.

const PROC = "Sidebar → Supply Chain → Procurement & Vendors";

export const PROCUREMENT_SOPS: ModuleSops = {
  moduleKey: "procurement",
  intro:
    "From what we need to what arrived and was paid: products to buy (planning), vendors and their quotes (RFQs), purchase orders, goods receipts, vendor invoices, payments and closure. Receiving creates the Inventory item; the vendor's invoice posts the expense in Accounting.",
  topics: [
    {
      title: "Planning what to buy",
      sops: [
        {
          id: "proc-roles",
          question: "Who can do what in Procurement?",
          who: "Everyone using Procurement should know this.",
          where: "—",
          steps: [
            "Admin-level: plans products, manages vendors and RFQs, sends to procurement, runs purchase orders, receipts and closure.",
            "Edit on Procurement: logs vendor invoices on purchase orders (they wait for approvals and the accountant's check).",
            "A Department mapped to Procurement: sees purchase orders, read only.",
            "Paying a vendor directly is the Super Admin's; otherwise vendor bills are paid through the accountant's payment runs.",
          ],
        },
        {
          id: "proc-requisition",
          question: "How do I request something to be bought (requisition)?",
          who: "Admin-level (to submit and to decide)",
          where: `${PROC} → Requisitions → + New Requisition`,
          steps: [
            "Press + New Requisition; enter the product name, quantity needed and unit, a description and the justification, and press Submit.",
            "An Admin then presses Approve (or Reject) on it. The requester can Withdraw it while pending.",
          ],
          result: "Approving it creates the product in Procurement Planning (View product → opens it).",
        },
        {
          id: "proc-new-product",
          question: "How do I add a product to buy?",
          who: "Admin-level",
          where: `${PROC} → Products → + New Product`,
          steps: [
            "Press + New Product.",
            {
              text: "Fill in:",
              sub: [
                "Picture (optional), product name, description, what it's required for, required by, and a project (optional).",
                "Quantity, unit and status.",
                "Unit price, shipping cost, customs cost and currency: the capital needed is worked out.",
                "Customs notes, expected purchase date, expected arrival, preference remarks.",
                "Mute notifications, if nobody should be emailed about this product's changes.",
              ],
            },
            "Press Save.",
          ],
          notes: ["To add many: Import CSV on the Products tab (Account menu → Imports → Products)."],
        },
        {
          id: "proc-vendors-rfq",
          question: "How do I add vendors to a product and request quotes (RFQ)?",
          who: "Admin-level",
          where: `${PROC} → Products → open the product → Possible vendors`,
          steps: [
            "Press + Add Vendor. Search the existing vendors or type a new one; fill in country, niche, email, phone, website, pricing, payment terms, delivery period, warranty, quote dates, and the four ratings (price, quality, delivery, warranty). Press Save.",
            "Press Send RFQ on a vendor to email them a request for quotation (Resend RFQ to send again).",
            "When they answer, press Mark quoted (and update the pricing and quote dates), or Mark declined.",
          ],
          related: ["proc-compare"],
        },
        {
          id: "proc-compare",
          question: "How do I compare vendors and choose the preferred one?",
          who: "Admin-level",
          where: `${PROC} → Products → open the product → Compare Vendors`,
          steps: [
            "Press Compare Vendors. Adjust how much each criterion matters; the ranking updates live.",
            "Press Mark preferred on the vendor you choose (or Preferred on the vendor's card).",
          ],
          notes: ["A vendor with no rating for a criterion just has it left out of its score."],
        },
        {
          id: "proc-vendor-records",
          question: "How do I keep a vendor's details and documents?",
          who: "Admin-level",
          where: `${PROC} → Vendors`,
          steps: [
            "Press Edit on the vendor to change its name, country, niche, emails, phone and website.",
            "Upload its documents (registration, certificates, quotes): PDF, images, Office files, CSV, TXT or ZIP, up to 4 MB each.",
          ],
          notes: ["To add many vendors: Import CSV on the Vendors tab."],
        },
      ],
    },
    {
      title: "Purchase orders",
      sops: [
        {
          id: "proc-send-po",
          question: "How do I raise a purchase order?",
          who: "Admin-level",
          where: `${PROC} → Products → open the product → Send to Procurement`,
          steps: [
            "Set the preferred vendor first.",
            "Press Send to Procurement.",
          ],
          result: "A purchase order is made from the product's costs and the preferred vendor's offer, at Ordered. A product can be sent more than once.",
          related: ["proc-po-progress"],
        },
        {
          id: "proc-po-progress",
          question: "How do I send the PO to the vendor and track delivery?",
          who: "Admin-level",
          where: `${PROC} → Purchase Orders`,
          steps: [
            "Open the order: Download PO PDF, or Email PO to vendor.",
            "On the list, change the status as it moves: Ordered → In Transit/Customs → Received.",
            "Press Delivery details to record the carrier, tracking reference, expected arrival and quantity received.",
          ],
          notes: ["Cancel order cancels it (the status is then final). The list's Download procurement report (PDF) covers a date range."],
        },
        {
          id: "proc-grn",
          question: "How do I record what arrived (goods receipt)?",
          who: "Admin-level",
          where: `${PROC} → Purchase Orders → open the order → Goods receipt (GRN) → + Log GRN`,
          steps: ["Press + Log GRN; enter the date received, the quantity that actually arrived, and any condition or discrepancy notes; press Save."],
          result: "The Inventory item is created for what arrived. The 3-way match compares order, receipt and invoice and flags discrepancies.",
        },
        {
          id: "proc-vendor-invoice",
          question: "How do I log the vendor's invoice?",
          who: "Admin-level, or Edit on Procurement",
          where: `${PROC} → Purchase Orders → open the order → Vendor invoices → + Log Invoice`,
          steps: [
            "Press + Log Invoice.",
            "Enter the invoice number, invoice date, due date, the amount before VAT, currency and VAT, as the vendor billed it.",
            "Press Save.",
          ],
          result: "It posts the actual expense in Accounting. Logged by staff, it first waits for the approvals and the accountant's check.",
        },
        {
          id: "proc-pay-vendor",
          question: "How is the vendor paid?",
          who: "The accountant and the CEO or Super Admin (payment runs); the Super Admin directly",
          where: "Accounting → Payment runs; or the order → Vendor invoices → Log payment",
          steps: [
            "Normally the accountant adds the approved bill to a payment run, and the CEO or the Super Admin releases it.",
            "The Super Admin can record a payment directly: Log payment on the invoice; enter the date, method, reference and the account it's paid from; Save.",
          ],
          result: "The invoice shows Fully paid once paid in full.",
        },
        {
          id: "proc-close-po",
          question: "How do I close a purchase order?",
          who: "Admin-level",
          where: `${PROC} → Purchase Orders → open the order → Closure`,
          steps: [
            "Once it has a goods receipt, an invoice and full payment, press Close.",
            "If it must close without them (e.g. a cancelled shipment settled another way), press Force close… and give the reason.",
          ],
          result: "A closed order can't be changed.",
        },
      ],
    },
  ],
};
