"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { AnimatePresence } from "motion/react";
import PageHeader from "@/components/hud/PageHeader";
import { HudFrame } from "@/components/hud/HudFrame";
import ModalShell from "@/components/ModalShell";
import BusyLabel from "@/components/hud/BusyLabel";
import ConfirmModal from "@/components/ConfirmModal";
import { FormError } from "@/components/FormError";
import { useAppRouter } from "@/components/useAppRouter";
import RequestFormModal from "@/components/relations/RequestFormModal";
import ObligationsCard from "@/components/relations/ObligationsCard";
import { dateLabel } from "@/components/relations/RoundsList";
import type { LinkedSupport, RequestRow } from "@/lib/governmentRequests";
import type { ObligationRow } from "@/lib/relationObligations";
import type { OwnerOption } from "@/lib/relations";
import {
  MANUAL_REQUEST_STAGES,
  REQUEST_KIND_LABELS,
  REQUEST_STAGE_BADGE_CLASS,
  REQUEST_STAGE_LABELS,
  groupedAmount,
  relationOrgHref,
  type RequestStage,
} from "@/lib/relationsDisplay";
import { moneyStep } from "@/lib/moneyPrecision";
import { formatMuscatDateTime, todayMuscat } from "@/lib/time";

const inputClass =
  "w-full rounded-lg border border-black/10 dark:border-white/10 bg-transparent px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-accent";

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <div className="text-xs text-black/40 dark:text-white/40 uppercase tracking-wide">{label}</div>
      <div className="text-sm break-words">{children}</div>
    </div>
  );
}

const DASH = <span className="text-black/40 dark:text-white/40">—</span>;

// One request to a government body (0.5.103): its stage, amounts, the
// support record Accounting made for it, and what we owe in return.
export default function RequestDetailClient({
  request,
  obligations,
  owners,
  canEdit,
  today,
}: {
  request: RequestRow;
  obligations: ObligationRow[];
  owners: OwnerOption[];
  canEdit: boolean;
  today: string;
}) {
  const router = useAppRouter();
  const [dialog, setDialog] = useState<null | "edit" | "delete" | "link" | "unlink" | { stage: RequestStage }>(null);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const money = (v: string, cur: string) => `${groupedAmount(v, cur)} ${cur}`;

  async function call(url: string, method: "POST" | "DELETE", body: unknown, fallback: string): Promise<boolean> {
    setWorking(true);
    setError(null);
    try {
      const res = await fetch(url, {
        method,
        headers: body ? { "Content-Type": "application/json" } : undefined,
        body: body ? JSON.stringify(body) : undefined,
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setError(data.error ?? fallback);
        return false;
      }
      return true;
    } catch {
      setError("Network error — check your connection and try again.");
      return false;
    } finally {
      setWorking(false);
    }
  }

  async function moveTo(stage: RequestStage) {
    if (stage === request.stage) return;
    // These ask for a date, an amount or the decision.
    if (stage === "submitted" || stage === "approved" || stage === "rejected") return setDialog({ stage });
    if (await call(`/api/relations/requests/${request.id}/stage`, "POST", { stage }, "Couldn't change the stage")) {
      router.refresh(REQUEST_STAGE_LABELS[stage]);
    }
  }

  return (
    <div>
      <Link href="/relations?tab=requests" className="text-xs text-accent dark:text-blue-300 hover:underline">
        ← Government requests
      </Link>
      <PageHeader label="GOVERNMENT REQUEST" title={request.title} className="mt-2">
        {canEdit && (
          <div className="flex gap-2 shrink-0">
            {!request.support && (
              <button
                type="button"
                onClick={() => {
                  setError(null);
                  setDialog("delete");
                }}
                className="px-3 py-2 text-sm text-red-600 dark:text-red-400 hover:underline"
              >
                Delete
              </button>
            )}
            <span className="btn-glow inline-block">
              <button type="button" onClick={() => setDialog("edit")} className="bg-accent text-ink btn-skew px-4 py-2 text-sm font-medium">
                Edit
              </button>
            </span>
          </div>
        )}
      </PageHeader>

      <div className="flex flex-wrap items-center gap-2 mb-4 text-sm">
        {canEdit && request.stage !== "received" ? (
          <select
            aria-label="Stage"
            value={request.stage}
            disabled={working}
            onChange={(e) => moveTo(e.target.value as RequestStage)}
            className={`rounded-full px-2 py-0.5 text-xs border-0 ${REQUEST_STAGE_BADGE_CLASS[request.stage]}`}
          >
            {MANUAL_REQUEST_STAGES.map((s) => (
              <option key={s} value={s}>
                {REQUEST_STAGE_LABELS[s]}
              </option>
            ))}
          </select>
        ) : (
          <span className={`px-2 py-0.5 rounded-full text-xs ${REQUEST_STAGE_BADGE_CLASS[request.stage]}`}>{REQUEST_STAGE_LABELS[request.stage]}</span>
        )}
        <span className="text-xs text-black/60 dark:text-white/60">{REQUEST_KIND_LABELS[request.kind]}</span>
        <span className="text-xs text-black/50 dark:text-white/50">
          · to{" "}
          <Link href={relationOrgHref("government", request.org_id)} className="text-accent dark:text-blue-300 hover:underline">
            {request.org_name}
          </Link>
        </span>
      </div>
      {error && !dialog && <p className="text-sm text-red-600 dark:text-red-400 mb-3">{error}</p>}

      <HudFrame corners="tl-br" className="bg-white dark:bg-neutral-900 border border-black/5 dark:border-white/10 rounded-xl p-5">
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <Field label="Requested">{request.amount_requested ? money(request.amount_requested, request.currency) : DASH}</Field>
          <Field label="Approved">{request.amount_approved ? money(request.amount_approved, request.currency) : DASH}</Field>
          <Field label="Received">
            {request.support ? (
              <>
                {money(request.support.amount, request.support.currency)}
                <div className="text-xs text-black/50 dark:text-white/50">
                  {dateLabel(request.support.date)}
                  {canEdit && (
                    <button type="button" onClick={() => setDialog("unlink")} className="ml-2 text-accent dark:text-blue-300 hover:underline">
                      Unlink
                    </button>
                  )}
                </div>
              </>
            ) : request.stage === "approved" && canEdit ? (
              <button type="button" onClick={() => setDialog("link")} className="text-accent dark:text-blue-300 hover:underline">
                Link the support record…
              </button>
            ) : request.stage === "received" ? (
              <span className="text-red-700 dark:text-red-300">Deleted in Accounting</span>
            ) : (
              DASH
            )}
          </Field>
          <Field label="Owner">{request.owner_name ?? DASH}</Field>
          <Field label="Their reference">{request.reference || DASH}</Field>
          <Field label="Submitted on">{dateLabel(request.submitted_on) ?? DASH}</Field>
          <Field label="Decided on">{dateLabel(request.decided_on) ?? DASH}</Field>
          <Field label="In Accounting">{request.in_accounting ? "Yes" : "Not yet"}</Field>
        </div>
        {request.decision_notes && (
          <div className="mt-4">
            <Field label="Decision">
              <p className="whitespace-pre-wrap">{request.decision_notes}</p>
            </Field>
          </div>
        )}
        {request.notes && (
          <div className="mt-4">
            <Field label="Notes">
              <p className="whitespace-pre-wrap">{request.notes}</p>
            </Field>
          </div>
        )}
        <div className="mt-4">
          <div className="text-xs text-black/40 dark:text-white/40 uppercase tracking-wide mb-1">Stage history</div>
          <ol className="text-xs space-y-0.5">
            {request.history.map((h, i) => (
              <li key={i}>
                {formatMuscatDateTime(new Date(h.changed_at))}: {h.from_stage ? `${REQUEST_STAGE_LABELS[h.from_stage]} → ` : "Added at "}
                {REQUEST_STAGE_LABELS[h.to_stage]}
                {h.changed_by_name && <span className="text-black/40 dark:text-white/40"> ({h.changed_by_name})</span>}
              </li>
            ))}
          </ol>
        </div>
      </HudFrame>

      <ObligationsCard
        orgId={request.org_id}
        obligations={obligations}
        owners={owners}
        canEdit={canEdit}
        today={today}
        tieOptions={[{ value: `r:${request.id}`, label: request.title }]}
        fixedRequestId={request.id}
        title="Conditions & reporting"
      />

      <AnimatePresence>
        {dialog === "edit" && (
          <RequestFormModal
            key="edit"
            request={request}
            owners={owners}
            onClose={() => setDialog(null)}
            onSaved={() => {
              setDialog(null);
              router.refresh("Request saved");
            }}
          />
        )}
        {dialog !== null && typeof dialog === "object" && (
          <StageModal
            key="stage"
            request={request}
            stage={dialog.stage}
            onClose={() => setDialog(null)}
            onSaved={(message) => {
              setDialog(null);
              router.refresh(message);
            }}
          />
        )}
        {dialog === "link" && (
          <LinkSupportModal
            key="link"
            request={request}
            onClose={() => setDialog(null)}
            onSaved={() => {
              setDialog(null);
              router.refresh("Linked: Received");
            }}
          />
        )}
        {dialog === "unlink" && (
          <ConfirmModal
            key="unlink"
            title="Unlink the support record"
            message="Unlink it from this request? It goes back to Approved; the support record stays in Accounting."
            confirmLabel="Unlink"
            loading={working}
            error={error}
            onConfirm={async () => {
              if (await call(`/api/relations/requests/${request.id}/support`, "DELETE", null, "Couldn't unlink it")) {
                setDialog(null);
                router.refresh("Unlinked", "neutral");
              }
            }}
            onCancel={() => setDialog(null)}
          />
        )}
        {dialog === "delete" && (
          <ConfirmModal
            key="delete"
            title="Delete request"
            message={`Delete "${request.title}"${obligations.length > 0 ? ` and its ${obligations.length} obligation${obligations.length === 1 ? "" : "s"}` : ""}?`}
            confirmLabel="Delete"
            loading={working}
            error={error}
            onConfirm={async () => {
              if (await call(`/api/relations/requests/${request.id}`, "DELETE", null, "Couldn't delete it")) {
                setDialog(null);
                router.push("/relations?tab=requests", "Request deleted", "neutral");
              }
            }}
            onCancel={() => setDialog(null)}
          />
        )}
      </AnimatePresence>
    </div>
  );
}

// Submitted (when), Approved (amount, when, notes; with an amount it goes to
// Accounting and the accountant is told), Rejected (when, why).
function StageModal({
  request,
  stage,
  onClose,
  onSaved,
}: {
  request: RequestRow;
  stage: RequestStage;
  onClose: () => void;
  onSaved: (message: string) => void;
}) {
  const [date, setDate] = useState(todayMuscat());
  const start = request.amount_approved ?? request.amount_requested;
  const [amount, setAmount] = useState(start ? String(Number(start)) : "");
  const [notes, setNotes] = useState(request.decision_notes);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const body =
        stage === "submitted"
          ? { stage, submittedOn: date }
          : { stage, decidedOn: date, decisionNotes: notes.trim(), amountApproved: stage === "approved" && amount !== "" ? Number(amount) : null };
      const res = await fetch(`/api/relations/requests/${request.id}/stage`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error ?? "Couldn't change the stage");
        return;
      }
      onSaved(stage === "approved" && amount !== "" ? "Approved: the accountant was told" : REQUEST_STAGE_LABELS[stage]);
    } catch {
      setError("Network error — check your connection and try again.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <ModalShell onClose={onClose} onSubmit={handleSubmit}>
      <div className="flex items-center justify-between">
        <h2 className="font-heading font-semibold text-lg uppercase tracking-wide">{REQUEST_STAGE_LABELS[stage]}</h2>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          className="text-black/40 dark:text-white/40 hover:text-black/70 dark:hover:text-white/70"
        >
          ✕
        </button>
      </div>
      <p className="text-xs text-black/50 dark:text-white/50 -mt-2">
        {request.title}, {request.org_name}
      </p>
      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-1">
          <label className="text-sm font-medium">{stage === "submitted" ? "Submitted on" : "Decided on"}</label>
          <input type="date" className={inputClass} value={date} onChange={(e) => setDate(e.target.value)} required autoFocus />
        </div>
        {stage === "approved" && (
          <div className="space-y-1">
            <label className="text-sm font-medium">Amount approved ({request.currency})</label>
            <input
              type="number"
              min="0"
              step={moneyStep(request.currency)}
              className={inputClass}
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder="None for a letter or licence"
            />
          </div>
        )}
      </div>
      {stage !== "submitted" && (
        <div className="space-y-1">
          <label className="text-sm font-medium">{stage === "rejected" ? "Why (optional)" : "Decision notes (optional)"}</label>
          <textarea className={`${inputClass} min-h-[60px]`} value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={2000} />
        </div>
      )}
      {stage === "approved" && (
        <p className="text-xs text-black/50 dark:text-white/50">
          With an amount, {request.org_name} goes to Accounting (name and type only) and the accountant is emailed to record the support when it
          arrives; then link it here to mark it Received.
        </p>
      )}
      <FormError message={error} />
      <div className="flex justify-end gap-2 pt-2">
        <span className="btn-glow inline-block">
          <button
            type="button"
            onClick={onClose}
            className="btn-skew px-4 py-2 text-sm border border-black/10 dark:border-white/10 hover:bg-black/[0.03] dark:hover:bg-white/5"
          >
            Cancel
          </button>
        </span>
        <span className="btn-glow inline-block">
          <button type="submit" disabled={saving} className="bg-accent text-ink btn-skew px-4 py-2 text-sm font-medium disabled:opacity-50">
            <BusyLabel busy={saving} label="Saving...">
              Mark {REQUEST_STAGE_LABELS[stage].toLowerCase()}
            </BusyLabel>
          </button>
        </span>
      </div>
    </ModalShell>
  );
}

function LinkSupportModal({ request, onClose, onSaved }: { request: RequestRow; onClose: () => void; onSaved: () => void }) {
  const [list, setList] = useState<LinkedSupport[] | null>(null);
  const [picked, setPicked] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetch(`/api/relations/requests/${request.id}/support`)
      .then(async (res) => {
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error ?? "Couldn't load the support records");
        setList(data.support as LinkedSupport[]);
      })
      .catch((err: Error) => setError(err.message.startsWith("Failed to fetch") ? "Network error — check your connection and try again." : err.message));
  }, [request.id]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (picked === null) return;
    setSaving(true);
    setError(null);
    try {
      const res = await fetch(`/api/relations/requests/${request.id}/support`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ supportId: picked }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error ?? "Couldn't link it");
        return;
      }
      onSaved();
    } catch {
      setError("Network error — check your connection and try again.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <ModalShell onClose={onClose} onSubmit={handleSubmit}>
      <div className="flex items-center justify-between">
        <h2 className="font-heading font-semibold text-lg uppercase tracking-wide">Link the support record</h2>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          className="text-black/40 dark:text-white/40 hover:text-black/70 dark:hover:text-white/70"
        >
          ✕
        </button>
      </div>
      {list === null && !error && <p className="text-sm text-black/50 dark:text-white/50">Loading…</p>}
      {list !== null && list.length === 0 && (
        <p className="text-sm">
          Accounting hasn&apos;t recorded support from {request.org_name} yet. The accountant records it under Accounting → Capital → Government
          support when it arrives; then link it here.
        </p>
      )}
      {list !== null && list.length > 0 && (
        <div className="space-y-2">
          {list.map((s) => (
            <label key={s.id} className="flex items-center gap-3 rounded-lg border border-black/10 dark:border-white/10 px-3 py-2 text-sm">
              <input type="radio" name="support" checked={picked === s.id} onChange={() => setPicked(s.id)} />
              <span className="font-semibold tabular-nums">
                {groupedAmount(s.amount, s.currency)} {s.currency}
              </span>
              <span className="text-black/50 dark:text-white/50">{dateLabel(s.date)}</span>
            </label>
          ))}
        </div>
      )}
      <FormError message={error} />
      <div className="flex justify-end gap-2 pt-2">
        <span className="btn-glow inline-block">
          <button
            type="button"
            onClick={onClose}
            className="btn-skew px-4 py-2 text-sm border border-black/10 dark:border-white/10 hover:bg-black/[0.03] dark:hover:bg-white/5"
          >
            Cancel
          </button>
        </span>
        <span className="btn-glow inline-block">
          <button type="submit" disabled={saving || picked === null} className="bg-accent text-ink btn-skew px-4 py-2 text-sm font-medium disabled:opacity-50">
            <BusyLabel busy={saving} label="Saving...">
              Link and mark Received
            </BusyLabel>
          </button>
        </span>
      </div>
    </ModalShell>
  );
}
