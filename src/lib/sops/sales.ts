import type { ModuleSops } from "@/lib/sops/types";

// Sales & CRM SOPs (0.5.107), as the module stands at 0.5.106.

const SALES = "Sidebar → Commercial → Sales & CRM";

export const SALES_SOPS: ModuleSops = {
  moduleKey: "sales",
  intro:
    "Sales orders and the customers they're for. An order goes from Draft to Confirmed to Invoiced, and invoicing makes a real customer invoice in Accounting. Customers are kept in Accounting and shared here.",
  topics: [
    {
      title: "Orders",
      sops: [
        {
          id: "sales-roles",
          question: "Who can do what in Sales?",
          who: "Everyone using Sales should know this.",
          where: "—",
          steps: [
            "A Department mapped to Sales (e.g. Sales): sees orders, customers and the dashboard, read only.",
            "Admin-level: creates, edits, confirms, invoices and cancels orders. Customers are added in Accounting (Admin-level).",
          ],
        },
        {
          id: "sales-new-order",
          question: "How do I create a sales order?",
          who: "Admin-level",
          where: `${SALES} → Sales Orders → New sales order`,
          steps: [
            "Make sure the customer exists (Accounting → Invoices → Customers).",
            "Press New sales order.",
            {
              text: "Fill in:",
              sub: [
                "Customer, order date and currency.",
                "Department (your own is picked).",
                "Lines: description, quantity and unit price; + Add line for more. The total adds up as you go.",
                "Notes.",
              ],
            },
            "Press Create order. The order opens, at Draft.",
          ],
          related: ["sales-confirm-invoice"],
        },
        {
          id: "sales-confirm-invoice",
          question: "How do I confirm an order and invoice it?",
          who: "Admin-level",
          where: `${SALES} → Sales Orders → open the order`,
          steps: [
            "While it's a draft, Edit changes anything.",
            "When the customer agrees, press Confirm order.",
            "When it's time to bill, press Create invoice.",
          ],
          result: "A customer invoice is made in Accounting and linked to the order, which shows as Invoiced with the invoice number. Send and collect it from Accounting → Invoices.",
        },
        {
          id: "sales-cancel",
          question: "How do I cancel an order?",
          who: "Admin-level",
          where: `${SALES} → Sales Orders → open the order → Cancel order`,
          steps: ["Press Cancel order and confirm."],
          notes: ["Only a draft or confirmed order can be cancelled. An invoiced one is handled in Accounting (the invoice)."],
        },
        {
          id: "sales-dashboard",
          question: "What does the Sales Dashboard show?",
          who: "Anyone who can open Sales",
          where: `${SALES} → Sales Dashboard`,
          steps: [
            "Open orders and their value, orders waiting to be invoiced, invoiced value and this month's.",
            "Orders by status, the top customers by invoiced value, and the latest orders.",
          ],
          notes: ["Totals in different currencies are listed side by side, never added together."],
        },
        {
          id: "sales-customers",
          question: "How do I add a customer for sales?",
          who: "Admin-level",
          where: "Accounting & Finance → Invoices → Customers → + Add Customer (the Customers tab in Sales is read only)",
          steps: ["Add the customer in Accounting: name, email, contact, address and VAT number. It then shows in Sales too."],
          notes: ["To add many: Account menu → Imports → Customers."],
        },
      ],
    },
  ],
};
