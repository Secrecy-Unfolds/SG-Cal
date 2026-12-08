import { query } from "@/lib/db";

// v2 Procurement workflow Phase 2 — Payment. Lets one invoice be paid
// across multiple payments, with an outstanding balance computed live
// (VendorInvoiceRow.outstanding_balance, in vendorInvoices.ts) — instead
// of the old single auto-posted transaction implicitly meaning "fully
// paid, immediately, in one shot."

export type VendorPaymentRow = {
  id: number;
  vendor_invoice_id: number;
  amount: string; // numeric comes back as a string from pg
  date: string; // "YYYY-MM-DD"
  method: string;
  reference: string;
  // 0.5.63: the bank or cash account it was paid from; null = Bank — main.
  financial_account_id: number | null;
  financial_account_name: string | null;
  created_by: number | null;
  created_by_username: string | null;
  created_at: Date;
};

const SELECT = `
  SELECT p.id, p.vendor_invoice_id, p.amount, p.date, p.method, p.reference,
         p.financial_account_id, fa.name AS financial_account_name,
         p.created_by, u.username AS created_by_username, p.created_at
  FROM vendor_payments p
  LEFT JOIN users u ON u.id = p.created_by
  LEFT JOIN financial_accounts fa ON fa.id = p.financial_account_id
`;

export async function listPaymentsForInvoice(invoiceId: number): Promise<VendorPaymentRow[]> {
  const res = await query<VendorPaymentRow>(`${SELECT} WHERE p.vendor_invoice_id = $1 ORDER BY p.date ASC, p.id ASC`, [
    invoiceId,
  ]);
  return res.rows;
}

export async function createPayment(input: {
  vendorInvoiceId: number;
  amount: number;
  date: string;
  method: string;
  reference: string;
  financialAccountId?: number | null;
  createdBy: number;
}): Promise<VendorPaymentRow> {
  // 0.5.90 (A2): only an approved bill can be paid.
  const res = await query<{ id: number }>(
    `INSERT INTO vendor_payments (vendor_invoice_id, amount, date, method, reference, created_by, financial_account_id)
     SELECT $1,$2,$3,$4,$5,$6,$7 FROM vendor_invoices vi WHERE vi.id = $1 AND vi.status = 'approved' RETURNING id`,
    [input.vendorInvoiceId, input.amount, input.date, input.method, input.reference, input.createdBy, input.financialAccountId ?? null]
  );
  if (!res.rows[0]) throw new Error("BILL_NOT_APPROVED");
  const res2 = await query<VendorPaymentRow>(`${SELECT} WHERE p.id = $1`, [res.rows[0].id]);
  return res2.rows[0];
}

export async function deletePayment(id: number): Promise<void> {
  await query(`DELETE FROM vendor_payments WHERE id = $1`, [id]);
}
