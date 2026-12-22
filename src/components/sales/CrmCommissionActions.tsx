"use client";

import { useState } from "react";
import { AnimatePresence } from "motion/react";
import ConfirmModal from "@/components/ConfirmModal";
import { useAppRouter } from "@/components/useAppRouter";
import CrmCommissionPaidModal from "@/components/sales/CrmCommissionPaidModal";
import type { CrmCommissionRow } from "@/lib/crmPartners";
import { commissionAmount, commissionStatus } from "@/lib/crmPartnersDisplay";
import { formatGroupedAmount } from "@/lib/moneyPrecision";

type Confirming = "approve" | "undo" | "customer_paid" | "customer_unpaid";

// What can be done next with a partner's commission on a deal (0.5.124),
// on the deal's page and on Sales → Partners → Commission:
//   Customer paid? (Edit, Won deals)  the "customer has paid us" tick
//   Approve (Approve on Sales)        fixes the amount owed
//   Mark paid… (Edit)                 the date and reference
//   Undo (Approve on Sales)           paid → approved → earned
export default function CrmCommissionActions({
  commission,
  today,
  canEdit,
  canApprove,
}: {
  commission: CrmCommissionRow;
  today: string;
  canEdit: boolean;
  canApprove: boolean;
}) {
  const router = useAppRouter();
  const [confirming, setConfirming] = useState<Confirming | null>(null);
  const [paying, setPaying] = useState(false);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const c = commission;
  const status = commissionStatus(c);
  const { amount, currency } = commissionAmount(c, { value: c.value, currency: c.deal_currency });
  const amountText = `${formatGroupedAmount(amount, currency)} ${currency}`;
  const title = `${c.partner_name} on ${c.opportunity_name}`;

  async function act(action: Confirming) {
    setWorking(true);
    setError(null);
    try {
      const res = await fetch(`/api/crm/commissions/${c.id}/action`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error ?? "That didn't work");
        return;
      }
      setConfirming(null);
      const message =
        action === "approve"
          ? "Commission approved"
          : action === "undo"
            ? data.undid === "paid"
              ? "Payment undone: back to approved"
              : "Approval undone"
            : action === "customer_paid"
              ? "Marked: customer has paid"
              : "Customer-paid tick removed";
      router.refresh(message, action === "undo" || action === "customer_unpaid" ? "neutral" : undefined);
    } catch {
      setError("Network error — check your connection and try again.");
    } finally {
      setWorking(false);
    }
  }

  const link = "text-xs text-accent dark:text-blue-300 hover:underline whitespace-nowrap";
  const buttons: React.ReactNode[] = [];
  if (canEdit && c.stage === "won" && !c.paid_on) {
    buttons.push(
      <button
        key="cp"
        type="button"
        className={link}
        onClick={() => {
          setError(null);
          setConfirming(c.customer_paid ? "customer_unpaid" : "customer_paid");
        }}
      >
        {c.customer_paid ? "Customer hasn't paid" : "Customer paid"}
      </button>
    );
  }
  if (canApprove && (status === "earned" || status === "due")) {
    buttons.push(
      <button
        key="ap"
        type="button"
        className={link}
        onClick={() => {
          setError(null);
          setConfirming("approve");
        }}
      >
        Approve
      </button>
    );
  }
  if (canEdit && status === "approved") {
    buttons.push(
      <button key="pd" type="button" className={link} onClick={() => setPaying(true)}>
        Mark paid…
      </button>
    );
  }
  if (canApprove && (status === "approved" || status === "paid")) {
    buttons.push(
      <button
        key="un"
        type="button"
        className="text-xs text-red-600 dark:text-red-400 hover:underline whitespace-nowrap"
        onClick={() => {
          setError(null);
          setConfirming("undo");
        }}
      >
        Undo {status === "paid" ? "payment" : "approval"}
      </button>
    );
  }

  const confirmText: Record<Confirming, { title: string; message: string; label: string; danger: boolean }> = {
    approve: {
      title: "Approve commission",
      message: `Approve ${amountText} for ${c.partner_name} on "${c.opportunity_name}"? The amount is fixed from now on, even if the deal's value changes. Accounting pays it; then mark it paid here.${
        c.customer_paid ? "" : " The customer hasn't been marked as having paid us yet."
      }`,
      label: "Approve",
      danger: false,
    },
    undo: {
      title: status === "paid" ? "Undo payment" : "Undo approval",
      message:
        status === "paid"
          ? `Take back the payment recorded for ${c.partner_name} on "${c.opportunity_name}"? It goes back to Approved, to pay. Only do this if it was marked paid by mistake.`
          : `Take back the approval of ${amountText} for ${c.partner_name} on "${c.opportunity_name}"? It goes back to Earned, and its amount follows the deal again.`,
      label: status === "paid" ? "Undo payment" : "Undo approval",
      danger: true,
    },
    customer_paid: {
      title: "Customer has paid",
      message: `Mark that ${c.customer_name} has paid us for "${c.opportunity_name}"? The commission shows as due.`,
      label: "Customer paid",
      danger: false,
    },
    customer_unpaid: {
      title: "Customer hasn't paid",
      message: `Remove the tick saying ${c.customer_name} has paid us for "${c.opportunity_name}"?`,
      label: "Remove tick",
      danger: false,
    },
  };

  if (buttons.length === 0) return null;
  return (
    <>
      <div className="flex flex-wrap justify-end gap-x-3 gap-y-1">{buttons}</div>
      <AnimatePresence>
        {confirming && (
          <ConfirmModal
            title={confirmText[confirming].title}
            message={confirmText[confirming].message}
            confirmLabel={confirmText[confirming].label}
            danger={confirmText[confirming].danger}
            loading={working}
            error={error}
            onConfirm={() => act(confirming)}
            onCancel={() => setConfirming(null)}
          />
        )}
      </AnimatePresence>
      <AnimatePresence>
        {paying && (
          <CrmCommissionPaidModal
            commissionId={c.id}
            title={title}
            amountText={amountText}
            today={today}
            onClose={() => setPaying(false)}
            onSaved={() => {
              setPaying(false);
              router.refresh("Commission marked paid");
            }}
          />
        )}
      </AnimatePresence>
    </>
  );
}
