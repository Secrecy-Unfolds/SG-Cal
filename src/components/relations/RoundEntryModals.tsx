"use client";

import { useEffect, useState } from "react";
import ModalShell from "@/components/ModalShell";
import BusyLabel from "@/components/hud/BusyLabel";
import { FormError } from "@/components/FormError";
import { useSaveKey } from "@/components/useSaveKey";
import type { LinkedInvestment, RoundEntryRow, RoundRow } from "@/lib/fundingRounds";
import type { RelationOrgRow } from "@/lib/relations";
import { ROUND_STAGE_LABELS, groupedAmount } from "@/lib/relationsDisplay";
import { INVESTMENT_TYPE_LABELS } from "@/lib/investorsDisplay";
import { moneyStep } from "@/lib/moneyPrecision";
import { formatMuscatDateTime, todayMuscat } from "@/lib/time";
import { dateLabel } from "@/components/relations/RoundsList";

// Investor & Government Relations, funding rounds (0.5.102): the dialogs on
// a round's page.

const inputClass =
  "w-full rounded-lg border border-black/10 dark:border-white/10 bg-transparent px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-accent";

function Header({ title, sub, onClose }: { title: string; sub?: string; onClose: () => void }) {
  return (
    <>
      <div className="flex items-center justify-between">
        <h2 className="font-heading font-semibold text-lg uppercase tracking-wide">{title}</h2>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          className="text-black/40 dark:text-white/40 hover:text-black/70 dark:hover:text-white/70"
        >
          ✕
        </button>
      </div>
      {sub && <p className="text-xs text-black/50 dark:text-white/50 -mt-2">{sub}</p>}
    </>
  );
}

function Buttons({ saving, label, onClose, disabled }: { saving: boolean; label: string; onClose: () => void; disabled?: boolean }) {
  return (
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
        <button
          type="submit"
          disabled={saving || disabled}
          className="bg-accent text-ink btn-skew px-4 py-2 text-sm font-medium disabled:opacity-50"
        >
          <BusyLabel busy={saving} label="Saving...">
            {label}
          </BusyLabel>
        </button>
      </span>
    </div>
  );
}

async function send(url: string, method: string, body: unknown, fallback: string, post?: (url: string, body: unknown) => Promise<Response>) {
  try {
    const res =
      method === "POST" && post
        ? await post(url, body)
        : await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const data = await res.json().catch(() => ({}));
    return res.ok ? { ok: true as const, data } : { ok: false as const, error: (data.error as string) ?? fallback };
  } catch {
    return { ok: false as const, error: "Network error — check your connection and try again." };
  }
}

// Adds an investor (one from the Investors list) at Identified.
export function AddRoundInvestorModal({
  round,
  existingOrgIds,
  onClose,
  onSaved,
}: {
  round: RoundRow;
  existingOrgIds: number[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const saveKey = useSaveKey();
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<RelationOrgRow[]>([]);
  const [picked, setPicked] = useState<RelationOrgRow | null>(null);
  const [expected, setExpected] = useState("");
  const [notes, setNotes] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const t = setTimeout(async () => {
      const params = new URLSearchParams({ kind: "investor", pageSize: "30" });
      if (query.trim()) params.set("search", query.trim());
      try {
        const res = await fetch(`/api/relations/orgs?${params}`);
        const data = await res.json();
        if (res.ok) setResults((data.orgs as RelationOrgRow[]).filter((o) => !existingOrgIds.includes(o.id)));
      } catch {
        setError("Network error — check your connection and try again.");
      }
    }, 250);
    return () => clearTimeout(t);
  }, [query, existingOrgIds]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!picked) {
      setError("Pick the investor");
      return;
    }
    setSaving(true);
    setError(null);
    const r = await send(
      `/api/relations/rounds/${round.id}/investors`,
      "POST",
      { orgId: picked.id, expectedAmount: expected === "" ? null : Number(expected), notes: notes.trim() },
      "Couldn't add the investor",
      saveKey.post
    );
    setSaving(false);
    if (!r.ok) setError(r.error);
    else onSaved();
  }

  return (
    <ModalShell onClose={onClose} onSubmit={handleSubmit}>
      <Header title="Add an investor" sub={`To the ${round.name} round`} onClose={onClose} />
      <div className="space-y-1">
        <label className="text-sm font-medium">Investor</label>
        <input
          className={inputClass}
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setPicked(null);
          }}
          placeholder="Search the Investors list…"
          autoFocus
        />
        <div className="max-h-44 overflow-y-auto rounded-lg border border-black/10 dark:border-white/10 divide-y divide-black/5 dark:divide-white/10">
          {results.map((o) => (
            <button
              key={o.id}
              type="button"
              onClick={() => setPicked(o)}
              className={`w-full text-left px-3 py-2 text-sm ${picked?.id === o.id ? "bg-accent/10 text-accent dark:text-blue-300" : "hover:bg-black/[0.03] dark:hover:bg-white/5"}`}
            >
              {o.name}
              {o.type && <span className="text-xs text-black/40 dark:text-white/40"> · {o.type}</span>}
            </button>
          ))}
          {results.length === 0 && (
            <p className="px-3 py-2 text-xs text-black/40 dark:text-white/40">
              No investor matches (or all are in this round). Add new ones under Investors first.
            </p>
          )}
        </div>
      </div>
      <div className="space-y-1">
        <label className="text-sm font-medium">Expected amount ({round.currency})</label>
        <input
          type="number"
          min="0"
          step={moneyStep(round.currency)}
          className={inputClass}
          value={expected}
          onChange={(e) => setExpected(e.target.value)}
          placeholder="Optional: what they might put in"
        />
      </div>
      <div className="space-y-1">
        <label className="text-sm font-medium">Notes</label>
        <textarea className={`${inputClass} min-h-[60px]`} value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={5000} />
      </div>
      <FormError message={error} />
      <Buttons saving={saving} label="Add" onClose={onClose} disabled={!picked} />
    </ModalShell>
  );
}

// Committed: the amount and date. Hands the investor to Accounting and tells
// the accountant.
export function CommitModal({ entry, onClose, onSaved }: { entry: RoundEntryRow; onClose: () => void; onSaved: () => void }) {
  const start = entry.committed_amount ?? entry.expected_amount;
  const [amount, setAmount] = useState(start ? String(Number(start)) : "");
  const [on, setOn] = useState(entry.committed_on ?? todayMuscat());
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    const r = await send(
      `/api/relations/round-investors/${entry.id}/stage`,
      "POST",
      { stage: "committed", committedAmount: amount === "" ? null : Number(amount), committedOn: on || null },
      "Couldn't mark it committed"
    );
    setSaving(false);
    if (!r.ok) setError(r.error);
    else onSaved();
  }

  return (
    <ModalShell onClose={onClose} onSubmit={handleSubmit}>
      <Header title="Committed" sub={`${entry.investor_name}, ${entry.round_name} round`} onClose={onClose} />
      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-1">
          <label className="text-sm font-medium">Amount ({entry.round_currency})</label>
          <input
            type="number"
            min="0"
            step={moneyStep(entry.round_currency)}
            className={inputClass}
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            autoFocus
            required
          />
        </div>
        <div className="space-y-1">
          <label className="text-sm font-medium">Committed on</label>
          <input type="date" className={inputClass} value={on} onChange={(e) => setOn(e.target.value)} required />
        </div>
      </div>
      <p className="text-xs text-black/50 dark:text-white/50">
        {entry.in_accounting ? "" : `${entry.investor_name} goes to Accounting (name and type only). `}The accountant is emailed to record the
        money when it arrives; then link it here to mark it Invested.
      </p>
      <FormError message={error} />
      <Buttons saving={saving} label="Mark committed" onClose={onClose} />
    </ModalShell>
  );
}

export function DeclineModal({ entry, onClose, onSaved }: { entry: RoundEntryRow; onClose: () => void; onSaved: () => void }) {
  const [reason, setReason] = useState(entry.declined_reason);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    const r = await send(
      `/api/relations/round-investors/${entry.id}/stage`,
      "POST",
      { stage: "declined", declinedReason: reason.trim() },
      "Couldn't mark it declined"
    );
    setSaving(false);
    if (!r.ok) setError(r.error);
    else onSaved();
  }

  return (
    <ModalShell onClose={onClose} onSubmit={handleSubmit}>
      <Header title="Declined" sub={`${entry.investor_name}, ${entry.round_name} round`} onClose={onClose} />
      <div className="space-y-1">
        <label className="text-sm font-medium">Why (optional)</label>
        <input
          className={inputClass}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          placeholder="e.g. too early for them; outside their sector"
          autoFocus
          maxLength={500}
        />
      </div>
      <FormError message={error} />
      <Buttons saving={saving} label="Mark declined" onClose={onClose} />
    </ModalShell>
  );
}

// Links the investment the accountant recorded: the entry becomes Invested.
export function LinkInvestmentModal({ entry, onClose, onSaved }: { entry: RoundEntryRow; onClose: () => void; onSaved: () => void }) {
  const [list, setList] = useState<LinkedInvestment[] | null>(null);
  const [picked, setPicked] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetch(`/api/relations/round-investors/${entry.id}/investment`)
      .then(async (res) => {
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error ?? "Couldn't load the investments");
        setList(data.investments as LinkedInvestment[]);
      })
      .catch((err: Error) => setError(err.message.startsWith("Failed to fetch") ? "Network error — check your connection and try again." : err.message));
  }, [entry.id]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (picked === null) return;
    setSaving(true);
    setError(null);
    const r = await send(`/api/relations/round-investors/${entry.id}/investment`, "POST", { investmentId: picked }, "Couldn't link it");
    setSaving(false);
    if (!r.ok) setError(r.error);
    else onSaved();
  }

  return (
    <ModalShell onClose={onClose} onSubmit={handleSubmit}>
      <Header title="Link the investment" sub={`${entry.investor_name}, ${entry.round_name} round`} onClose={onClose} />
      {list === null && !error && <p className="text-sm text-black/50 dark:text-white/50">Loading…</p>}
      {list !== null && list.length === 0 && (
        <p className="text-sm">
          Accounting hasn&apos;t recorded an investment from {entry.investor_name} yet. The accountant records it under Accounting → Capital →
          Investors when the money arrives; then link it here.
        </p>
      )}
      {list !== null && list.length > 0 && (
        <div className="space-y-2">
          <p className="text-xs text-black/50 dark:text-white/50">Recorded in Accounting for {entry.investor_name}:</p>
          {list.map((i) => (
            <label key={i.id} className="flex items-center gap-3 rounded-lg border border-black/10 dark:border-white/10 px-3 py-2 text-sm">
              <input type="radio" name="investment" checked={picked === i.id} onChange={() => setPicked(i.id)} />
              <span className="font-semibold tabular-nums">
                {groupedAmount(i.amount, i.currency)} {i.currency}
              </span>
              <span className="text-black/50 dark:text-white/50">
                {INVESTMENT_TYPE_LABELS[i.investment_type]} · {dateLabel(i.date)}
              </span>
            </label>
          ))}
        </div>
      )}
      <FormError message={error} />
      <Buttons saving={saving} label="Link and mark Invested" onClose={onClose} disabled={picked === null} />
    </ModalShell>
  );
}

// The amounts, notes and reason, with the stage history.
export function RoundEntryEditModal({ entry, onClose, onSaved }: { entry: RoundEntryRow; onClose: () => void; onSaved: () => void }) {
  const [expected, setExpected] = useState(entry.expected_amount ? String(Number(entry.expected_amount)) : "");
  const [committed, setCommitted] = useState(entry.committed_amount ? String(Number(entry.committed_amount)) : "");
  const [on, setOn] = useState(entry.committed_on ?? "");
  const [reason, setReason] = useState(entry.declined_reason);
  const [notes, setNotes] = useState(entry.notes);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const step = moneyStep(entry.round_currency);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    const r = await send(
      `/api/relations/round-investors/${entry.id}`,
      "PATCH",
      {
        expectedAmount: expected === "" ? null : Number(expected),
        committedAmount: committed === "" ? null : Number(committed),
        committedOn: on || null,
        declinedReason: reason.trim(),
        notes: notes.trim(),
      },
      "Couldn't save"
    );
    setSaving(false);
    if (!r.ok) setError(r.error);
    else onSaved();
  }

  return (
    <ModalShell onClose={onClose} onSubmit={handleSubmit}>
      <Header title={entry.investor_name} sub={`${entry.round_name} round · ${ROUND_STAGE_LABELS[entry.stage]}`} onClose={onClose} />
      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-1">
          <label className="text-sm font-medium">Expected ({entry.round_currency})</label>
          <input type="number" min="0" step={step} className={inputClass} value={expected} onChange={(e) => setExpected(e.target.value)} />
        </div>
        <div className="space-y-1">
          <label className="text-sm font-medium">Committed ({entry.round_currency})</label>
          <input type="number" min="0" step={step} className={inputClass} value={committed} onChange={(e) => setCommitted(e.target.value)} />
        </div>
        <div className="space-y-1">
          <label className="text-sm font-medium">Committed on</label>
          <input type="date" className={inputClass} value={on} onChange={(e) => setOn(e.target.value)} />
        </div>
        {entry.stage === "declined" && (
          <div className="space-y-1">
            <label className="text-sm font-medium">Why they declined</label>
            <input className={inputClass} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} />
          </div>
        )}
      </div>
      <div className="space-y-1">
        <label className="text-sm font-medium">Notes</label>
        <textarea className={`${inputClass} min-h-[70px]`} value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={5000} />
      </div>
      <div>
        <div className="text-xs uppercase tracking-wide text-black/40 dark:text-white/40 mb-1">Stage history</div>
        <ol className="text-xs space-y-0.5 max-h-32 overflow-y-auto">
          {entry.history.map((h, i) => (
            <li key={i}>
              {formatMuscatDateTime(new Date(h.changed_at))}: {h.from_stage ? `${ROUND_STAGE_LABELS[h.from_stage]} → ` : "Added at "}
              {ROUND_STAGE_LABELS[h.to_stage]}
              {h.changed_by_name && <span className="text-black/40 dark:text-white/40"> ({h.changed_by_name})</span>}
            </li>
          ))}
        </ol>
      </div>
      <FormError message={error} />
      <Buttons saving={saving} label="Save" onClose={onClose} />
    </ModalShell>
  );
}
