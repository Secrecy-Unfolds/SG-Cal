import { query } from "@/lib/db";
import { thousandths } from "@/lib/moneyPrecision";
import { toMuscatDateInput } from "@/lib/time";
import { buildAgeing, type AgeingSummary, type OpenDocument } from "@/lib/ageingDisplay";
import { invoiceReceivedSql, invoiceTotalSql } from "@/lib/invoiceSql";

// What customers owe us and what we owe vendors, by age (0.5.70, A4 part 2;
// lib/ageingDisplay.ts groups them).
//
// - Receivables: customer invoices that are sent (a draft isn't issued; a
//   paid one is settled), less their payments (0.5.69).
// - Payables: vendor invoices less their payments.
// Unscoped: the Money owed tab is Admin-level, like the General Ledger.

export async function openReceivables(): Promise<OpenDocument[]> {
  const res = await query<{ id: number; number: string; party: string; currency: string; date: string; due_date: string | null; total: string; received: string }>(
    `SELECT i.id, i.invoice_number AS number, c.name AS party, i.currency, i.date, i.due_date,
            ${invoiceTotalSql("i")} AS total,
            ${invoiceReceivedSql("i")} AS received
     FROM issued_invoices i
     JOIN customers c ON c.id = i.customer_id
     WHERE i.status = 'sent'`
  );
  return res.rows.map((r) => ({
    id: r.id,
    number: r.number || `#${r.id}`,
    party: r.party,
    currency: r.currency,
    date: r.date,
    dueDate: r.due_date,
    outstanding: (thousandths(r.total) - thousandths(r.received)) / 1000,
  }));
}

export async function openPayables(): Promise<OpenDocument[]> {
  const res = await query<{ id: number; number: string; party: string; currency: string; date: string; due_date: string | null; amount: string; paid: string }>(
    `SELECT vi.id, vi.invoice_number AS number, po.vendor_name AS party, vi.currency, vi.invoice_date AS date, vi.due_date,
            vi.amount + vi.vat_amount AS amount,
            COALESCE((SELECT SUM(vp.amount) FROM vendor_payments vp WHERE vp.vendor_invoice_id = vi.id), 0) AS paid
     FROM vendor_invoices vi
     JOIN purchase_orders po ON po.id = vi.purchase_order_id
     -- 0.5.90 (A2): a bill still waiting for approval isn't owed yet.
     WHERE vi.status = 'approved'`
  );
  return res.rows.map((r) => ({
    id: r.id,
    number: r.number || `#${r.id}`,
    party: r.party,
    currency: r.currency,
    date: r.date,
    dueDate: r.due_date,
    outstanding: (thousandths(r.amount) - thousandths(r.paid)) / 1000,
  }));
}

export type AgeingReport = { today: string; receivables: AgeingSummary; payables: AgeingSummary };

export async function loadAgeing(today: string = toMuscatDateInput(new Date())): Promise<AgeingReport> {
  const [receivables, payables] = await Promise.all([openReceivables(), openPayables()]);
  return { today, receivables: buildAgeing(receivables, today), payables: buildAgeing(payables, today) };
}
