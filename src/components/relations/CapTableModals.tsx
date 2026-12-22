"use client";

import { useMemo, useState, type ReactNode } from "react";
import ModalShell from "@/components/ModalShell";
import BusyLabel from "@/components/hud/BusyLabel";
import CurrencySelect from "@/components/CurrencySelect";
import { FormError } from "@/components/FormError";
import { useSaveKey } from "@/components/useSaveKey";
import type { CapClassRow, CapConvertibleRow, CapHolderRow, CapRoundRow, CapState } from "@/lib/capTable";
import {
  CAP_BASIS_LABELS,
  CAP_CLASS_KINDS,
  CAP_CLASS_KIND_LABELS,
  CAP_CONVERTIBLE_KINDS,
  CAP_CONVERTIBLE_KIND_LABELS,
  CAP_EVENT_LABELS,
  CAP_HOLDER_KINDS,
  CAP_HOLDER_KIND_LABELS,
  applyRoundPlan,
  capTableRows,
  capTotals,
  convertibleTermsLabel,
  formatPct,
  formatShares,
  formatUnitPrice,
  heldUnits,
  holdingsOf,
  parseCapEventInput,
  pctOf,
  planCapEvent,
  planRoundIssue,
  type CapBasis,
  type CapClassKind,
  type CapConvertibleKind,
  type CapHolderKind,
  type Holding,
  type RoundPlanEntry,
} from "@/lib/capTableDisplay";
import { groupedAmount } from "@/lib/relationsDisplay";
import { moneyStep } from "@/lib/moneyPrecision";

export const inputClass =
  "w-full rounded-lg border border-black/10 dark:border-white/10 bg-transparent px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-accent";

function Frame({
  title,
  onClose,
  onSubmit,
  width = "max-w-xl",
  error,
  saving = false,
  submitLabel = "Save",
  closeLabel = "Cancel",
  children,
}: {
  title: string;
  onClose: () => void;
  // none: a view-only dialog (the what-if)
  onSubmit?: (e: React.FormEvent) => void;
  width?: string;
  error: string | null;
  saving?: boolean;
  submitLabel?: string;
  closeLabel?: string;
  children: ReactNode;
}) {
  return (
    <ModalShell onClose={onClose} onSubmit={onSubmit ?? ((e) => e.preventDefault())} width={width}>
      <div className="flex items-center justify-between">
        <h2 className="font-heading font-semibold text-lg uppercase tracking-wide">{title}</h2>
        <button type="button" onClick={onClose} aria-label="Close" className="text-black/40 dark:text-white/40 hover:text-black/70 dark:hover:text-white/70">
          ✕
        </button>
      </div>
      {children}
      <FormError message={error} />
      <div className="flex justify-end gap-2 pt-2">
        <span className="btn-glow inline-block">
          <button
            type="button"
            onClick={onClose}
            className="btn-skew px-4 py-2 text-sm border border-black/10 dark:border-white/10 hover:bg-black/[0.03] dark:hover:bg-white/5"
          >
            {onSubmit ? closeLabel : "Close"}
          </button>
        </span>
        {onSubmit && (
          <span className="btn-glow inline-block">
            <button type="submit" disabled={saving} className="bg-accent text-ink btn-skew px-4 py-2 text-sm font-medium disabled:opacity-50">
              <BusyLabel busy={saving} label="Saving...">
                {submitLabel}
              </BusyLabel>
            </button>
          </span>
        )}
      </div>
    </ModalShell>
  );
}

function Field({ label, children, wide = false, hint }: { label: string; children: ReactNode; wide?: boolean; hint?: ReactNode }) {
  return (
    <div className={`space-y-1 ${wide ? "sm:col-span-2" : ""}`}>
      <label className="text-sm font-medium">{label}</label>
      {children}
      {hint && <p className="text-xs text-black/50 dark:text-white/50">{hint}</p>}
    </div>
  );
}

// Sends a form and gives back the reply's JSON, or the error to show.
async function submit(
  send: () => Promise<Response>,
  fallback: string
): Promise<{ ok: true; data: Record<string, unknown> } | { ok: false; error: string }> {
  try {
    const res = await send();
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return { ok: false, error: (data.error as string) ?? fallback };
    return { ok: true, data };
  } catch {
    return { ok: false, error: "Network error — check your connection and try again." };
  }
}

// What a number of units reads as on this cap table.
export function unitsLabel(units: number, total: number, basis: CapBasis): string {
  return basis === "percent" ? formatPct(pctOf(units, total)) : `${formatShares(units)} (${formatPct(pctOf(units, total))})`;
}

// Each holder whose fully diluted % an entry changes, before → after.
function ChangePreview({
  before,
  after,
  names,
  basis,
}: {
  before: readonly Holding[];
  after: readonly Holding[];
  names: (holderId: number) => string;
  basis: CapBasis;
}) {
  const b = new Map(capTableRows(before).map((r) => [r.holder_id, r]));
  const a = new Map(capTableRows(after).map((r) => [r.holder_id, r]));
  const ids = [...new Set([...b.keys(), ...a.keys()])];
  const changed = ids
    .map((id) => ({ id, from: b.get(id)?.fdPct ?? 0, to: a.get(id)?.fdPct ?? 0, units: a.get(id) ? a.get(id)!.shares + a.get(id)!.options + a.get(id)!.pool : 0 }))
    .filter((r) => Math.abs(r.from - r.to) >= 0.0005)
    .sort((x, y) => y.to - x.to);
  if (changed.length === 0) return null;
  return (
    <div className="rounded-xl border border-black/5 dark:border-white/10 p-3 text-xs space-y-1">
      <div className="font-medium uppercase tracking-wide text-black/50 dark:text-white/50">Fully diluted, before → after</div>
      {changed.map((r) => (
        <div key={r.id} className="flex justify-between gap-3 tabular-nums">
          <span>{names(r.id)}</span>
          <span>
            {formatPct(r.from)} → <strong>{formatPct(r.to)}</strong>
            {basis === "shares" && <span className="text-black/40 dark:text-white/40"> · {formatShares(r.units)} shares</span>}
          </span>
        </div>
      ))}
    </div>
  );
}

// ---- Holders ----

export function CapHolderFormModal({
  holder,
  holders,
  investors,
  onClose,
  onSaved,
}: {
  holder?: CapHolderRow;
  holders: CapHolderRow[];
  investors: { id: number; name: string }[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const saveKey = useSaveKey();
  const [name, setName] = useState(holder?.name ?? "");
  const [kind, setKind] = useState<Exclude<CapHolderKind, "pool">>(holder && holder.kind !== "pool" ? holder.kind : "founder");
  const [orgId, setOrgId] = useState(holder?.org_id ? String(holder.org_id) : "");
  const [notes, setNotes] = useState(holder?.notes ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const linked = new Set(holders.filter((h) => h.org_id !== null && h.id !== holder?.id).map((h) => h.org_id));
  const options = investors.filter((i) => !linked.has(i.id));

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    const body = { name: name.trim(), kind, orgId: kind === "investor" && orgId ? Number(orgId) : null, notes: notes.trim() };
    const r = await submit(
      () => saveKey.send(holder ? `/api/relations/cap-table/holders/${holder.id}` : "/api/relations/cap-table/holders", holder ? "PATCH" : "POST", body),
      "Couldn't save the holder"
    );
    setSaving(false);
    if (!r.ok) return setError(r.error);
    onSaved();
  }

  return (
    <Frame title={holder ? "Edit holder" : "New holder"} onClose={onClose} onSubmit={handleSubmit} error={error} saving={saving}>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <Field label="Kind">
          <select className={inputClass} value={kind} onChange={(e) => setKind(e.target.value as Exclude<CapHolderKind, "pool">)}>
            {CAP_HOLDER_KINDS.map((k) => (
              <option key={k} value={k}>
                {CAP_HOLDER_KIND_LABELS[k]}
              </option>
            ))}
          </select>
        </Field>
        {kind === "investor" && (
          <Field label="Investor in Relations" hint="Linked: its name comes from Relations, and its funding rounds issue to this holder.">
            <select className={inputClass} value={orgId} onChange={(e) => setOrgId(e.target.value)}>
              <option value="">Not linked</option>
              {options.map((i) => (
                <option key={i.id} value={i.id}>
                  {i.name}
                </option>
              ))}
            </select>
          </Field>
        )}
        {!(kind === "investor" && orgId) && (
          <Field label="Name" wide>
            <input className={inputClass} value={name} onChange={(e) => setName(e.target.value)} required maxLength={120} autoFocus />
          </Field>
        )}
        <Field label="Notes" wide>
          <textarea className={`${inputClass} min-h-[60px]`} value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={2000} />
        </Field>
      </div>
    </Frame>
  );
}

// ---- Share classes ----

export function CapClassFormModal({ cls, onClose, onSaved }: { cls?: CapClassRow; onClose: () => void; onSaved: () => void }) {
  const saveKey = useSaveKey();
  const [name, setName] = useState(cls?.name ?? "");
  const [kind, setKind] = useState<CapClassKind>(cls?.kind ?? "preferred");
  const [multiple, setMultiple] = useState(cls?.liquidation_multiple ? String(Number(cls.liquidation_multiple)) : "1");
  const [participating, setParticipating] = useState(cls?.participating ?? false);
  const [notes, setNotes] = useState(cls?.notes ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    const body = { name: name.trim(), kind, liquidationMultiple: kind === "preferred" ? multiple : null, participating, notes: notes.trim() };
    const r = await submit(
      () => saveKey.send(cls ? `/api/relations/cap-table/classes/${cls.id}` : "/api/relations/cap-table/classes", cls ? "PATCH" : "POST", body),
      "Couldn't save the class"
    );
    setSaving(false);
    if (!r.ok) return setError(r.error);
    onSaved();
  }

  return (
    <Frame title={cls ? "Edit class" : "New share class"} onClose={onClose} onSubmit={handleSubmit} error={error} saving={saving}>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <Field label="Name">
          <input className={inputClass} value={name} onChange={(e) => setName(e.target.value)} required maxLength={60} placeholder="e.g. Series A preferred" autoFocus />
        </Field>
        <Field label="Kind">
          <select className={inputClass} value={kind} onChange={(e) => setKind(e.target.value as CapClassKind)}>
            {CAP_CLASS_KINDS.map((k) => (
              <option key={k} value={k}>
                {CAP_CLASS_KIND_LABELS[k]}
              </option>
            ))}
          </select>
        </Field>
        {kind === "preferred" && (
          <>
            <Field label="Liquidation preference (× the money paid)" hint="1 = the money back first, before ordinary shares.">
              <input type="number" min="0.01" step="0.01" className={inputClass} value={multiple} onChange={(e) => setMultiple(e.target.value)} required />
            </Field>
            <label className="flex items-center gap-2 text-sm sm:mt-7">
              <input type="checkbox" checked={participating} onChange={(e) => setParticipating(e.target.checked)} />
              Participating (also shares what&apos;s left)
            </label>
          </>
        )}
        <Field label="Notes" wide>
          <textarea className={`${inputClass} min-h-[60px]`} value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={2000} placeholder="e.g. voting rights, anti-dilution" />
        </Field>
      </div>
    </Frame>
  );
}

// ---- SAFEs and convertible notes ----

export function CapConvertibleFormModal({
  convertible,
  holders,
  today,
  onClose,
  onSaved,
}: {
  convertible?: CapConvertibleRow;
  holders: CapHolderRow[];
  today: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const saveKey = useSaveKey();
  const [holderId, setHolderId] = useState(convertible ? String(convertible.holder_id) : "");
  const [kind, setKind] = useState<CapConvertibleKind>(convertible?.kind ?? "safe");
  const [currency, setCurrency] = useState(convertible?.currency ?? "OMR");
  const [amount, setAmount] = useState(convertible ? String(Number(convertible.amount)) : "");
  const [cap, setCap] = useState(convertible?.valuation_cap ? String(Number(convertible.valuation_cap)) : "");
  const [discount, setDiscount] = useState(convertible?.discount_pct ? String(Number(convertible.discount_pct)) : "");
  const [interest, setInterest] = useState(convertible?.interest_pct ? String(Number(convertible.interest_pct)) : "");
  const [issuedOn, setIssuedOn] = useState(convertible?.issued_on ?? today);
  const [maturityOn, setMaturityOn] = useState(convertible?.maturity_on ?? "");
  const [cancelled, setCancelled] = useState(convertible?.cancelled ?? false);
  const [notes, setNotes] = useState(convertible?.notes ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    const body = {
      holderId: holderId ? Number(holderId) : null,
      kind,
      currency,
      amount,
      valuationCap: cap,
      discountPct: discount,
      interestPct: kind === "note" ? interest : null,
      issuedOn,
      maturityOn: maturityOn || null,
      cancelled,
      notes: notes.trim(),
    };
    const r = await submit(
      () =>
        saveKey.send(
          convertible ? `/api/relations/cap-table/convertibles/${convertible.id}` : "/api/relations/cap-table/convertibles",
          convertible ? "PATCH" : "POST",
          body
        ),
      "Couldn't save it"
    );
    setSaving(false);
    if (!r.ok) return setError(r.error);
    onSaved();
  }

  return (
    <Frame title={convertible ? "Edit SAFE or note" : "New SAFE or note"} onClose={onClose} onSubmit={handleSubmit} error={error} saving={saving}>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <Field label="Holder">
          <select className={inputClass} value={holderId} onChange={(e) => setHolderId(e.target.value)} required>
            <option value="">Pick…</option>
            {holders
              .filter((h) => h.kind !== "pool")
              .map((h) => (
                <option key={h.id} value={h.id}>
                  {h.name}
                </option>
              ))}
          </select>
        </Field>
        <Field label="Kind">
          <select className={inputClass} value={kind} onChange={(e) => setKind(e.target.value as CapConvertibleKind)}>
            {CAP_CONVERTIBLE_KINDS.map((k) => (
              <option key={k} value={k}>
                {CAP_CONVERTIBLE_KIND_LABELS[k]}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Amount">
          <input type="number" min="0" step={moneyStep(currency)} className={inputClass} value={amount} onChange={(e) => setAmount(e.target.value)} required />
        </Field>
        <Field label="Currency" hint="It converts in a round of the same currency.">
          <CurrencySelect value={currency} onChange={setCurrency} className={inputClass} />
        </Field>
        <Field label="Valuation cap (pre-money)">
          <input type="number" min="0" step={moneyStep(currency)} className={inputClass} value={cap} onChange={(e) => setCap(e.target.value)} placeholder="Optional" />
        </Field>
        <Field label="Discount %">
          <input type="number" min="0" max="99" step="0.001" className={inputClass} value={discount} onChange={(e) => setDiscount(e.target.value)} placeholder="Optional, e.g. 20" />
        </Field>
        {kind === "note" && (
          <Field label="Interest % a year (simple)">
            <input type="number" min="0" max="100" step="0.001" className={inputClass} value={interest} onChange={(e) => setInterest(e.target.value)} placeholder="Optional" />
          </Field>
        )}
        <Field label="Signed on">
          <input type="date" className={inputClass} value={issuedOn} onChange={(e) => setIssuedOn(e.target.value)} required />
        </Field>
        <Field label="Maturity">
          <input type="date" className={inputClass} value={maturityOn} onChange={(e) => setMaturityOn(e.target.value)} />
        </Field>
        {convertible && (
          <label className="flex items-center gap-2 text-sm sm:mt-7">
            <input type="checkbox" checked={cancelled} onChange={(e) => setCancelled(e.target.checked)} />
            Cancelled (won&apos;t convert)
          </label>
        )}
        <Field label="Notes" wide>
          <textarea className={`${inputClass} min-h-[60px]`} value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={2000} />
        </Field>
      </div>
    </Frame>
  );
}

// ---- The opening holdings ----

type OpeningRow = { key: number; holder: string; newName: string; newKind: Exclude<CapHolderKind, "pool">; classId: string; quantity: string };

export function CapOpeningModal({ state, today, onClose, onSaved }: { state: CapState; today: string; onClose: () => void; onSaved: () => void }) {
  const saveKey = useSaveKey();
  const ordinary = state.classes.find((c) => c.kind === "ordinary") ?? state.classes[0];
  const blank = (key: number): OpeningRow => ({ key, holder: "new", newName: "", newKind: "founder", classId: ordinary ? String(ordinary.id) : "", quantity: "" });
  const [basis, setBasis] = useState<CapBasis>("percent");
  const [rows, setRows] = useState<OpeningRow[]>([blank(1), blank(2)]);
  const [pool, setPool] = useState("");
  const [happenedOn, setHappenedOn] = useState(today);
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const holders = state.holders.filter((h) => h.kind !== "pool");
  const sum = rows.reduce((s, r) => s + (Number(r.quantity) || 0), 0) + (Number(pool) || 0);

  function update(key: number, patch: Partial<OpeningRow>) {
    setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    const lines: Record<string, unknown>[] = rows.map((r) =>
      r.holder === "new"
        ? { newName: r.newName.trim(), newKind: r.newKind, classId: Number(r.classId), quantity: r.quantity }
        : { holderId: Number(r.holder), classId: Number(r.classId), quantity: r.quantity }
    );
    if (pool !== "") lines.push({ instrument: "pool", quantity: pool });
    const r = await submit(
      () => saveKey.post("/api/relations/cap-table/events", { kind: "opening", basis, happenedOn, note: note.trim(), lines }),
      "Couldn't record the opening holdings"
    );
    setSaving(false);
    if (!r.ok) return setError(r.error);
    onSaved();
  }

  return (
    <Frame title="Opening holdings" onClose={onClose} onSubmit={handleSubmit} error={error} saving={saving} width="max-w-4xl" submitLabel="Record">
      <p className="text-sm text-black/60 dark:text-white/60">Who holds what today. Everything after this is recorded as entries.</p>
      <div className="flex flex-wrap gap-4 text-sm">
        {(["percent", "shares"] as const).map((b) => (
          <label key={b} className="flex items-center gap-2">
            <input type="radio" name="basis" checked={basis === b} onChange={() => setBasis(b)} />
            {CAP_BASIS_LABELS[b]}
            <span className="text-xs text-black/40 dark:text-white/40">{b === "percent" ? "(each holder's %)" : "(each holder's number of shares)"}</span>
          </label>
        ))}
      </div>
      <div className="space-y-2">
        {rows.map((r) => (
          <div key={r.key} className="grid grid-cols-12 gap-2 items-start">
            <select aria-label="Holder" className={`${inputClass} col-span-12 sm:col-span-2`} value={r.holder} onChange={(e) => update(r.key, { holder: e.target.value })}>
              <option value="new">New holder…</option>
              {holders.map((h) => (
                <option key={h.id} value={h.id}>
                  {h.name}
                </option>
              ))}
            </select>
            {r.holder === "new" ? (
              <>
                <input
                  aria-label="New holder's name"
                  className={`${inputClass} col-span-7 sm:col-span-3`}
                  value={r.newName}
                  onChange={(e) => update(r.key, { newName: e.target.value })}
                  placeholder="Name"
                  maxLength={120}
                  required
                />
                <select
                  aria-label="New holder's kind"
                  className={`${inputClass} col-span-5 sm:col-span-2`}
                  value={r.newKind}
                  onChange={(e) => update(r.key, { newKind: e.target.value as Exclude<CapHolderKind, "pool"> })}
                >
                  {CAP_HOLDER_KINDS.map((k) => (
                    <option key={k} value={k}>
                      {CAP_HOLDER_KIND_LABELS[k]}
                    </option>
                  ))}
                </select>
              </>
            ) : (
              <div className="hidden sm:block sm:col-span-5" />
            )}
            <select aria-label="Class" className={`${inputClass} col-span-5 sm:col-span-2`} value={r.classId} onChange={(e) => update(r.key, { classId: e.target.value })}>
              {state.classes.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
            <input
              aria-label={basis === "percent" ? "Percent" : "Shares"}
              type="number"
              min="0"
              step={basis === "percent" ? "0.001" : "1"}
              className={`${inputClass} col-span-5 sm:col-span-2`}
              value={r.quantity}
              onChange={(e) => update(r.key, { quantity: e.target.value })}
              placeholder={basis === "percent" ? "%" : "Shares"}
              required
            />
            <button
              type="button"
              onClick={() => setRows((rs) => rs.filter((x) => x.key !== r.key))}
              disabled={rows.length === 1}
              aria-label="Remove line"
              className="col-span-2 sm:col-span-1 py-2 text-sm text-red-600 dark:text-red-400 disabled:opacity-30"
            >
              ✕
            </button>
          </div>
        ))}
        <button
          type="button"
          onClick={() => setRows((rs) => [...rs, blank(Math.max(...rs.map((x) => x.key)) + 1)])}
          className="text-sm text-accent dark:text-blue-300 hover:underline"
        >
          + Add a line
        </button>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <Field label={basis === "percent" ? "Option pool % (optional)" : "Option pool shares (optional)"}>
          <input type="number" min="0" step={basis === "percent" ? "0.001" : "1"} className={inputClass} value={pool} onChange={(e) => setPool(e.target.value)} />
        </Field>
        <Field label="As of">
          <input type="date" className={inputClass} value={happenedOn} max={today} onChange={(e) => setHappenedOn(e.target.value)} required />
        </Field>
        <Field label="Note">
          <input className={inputClass} value={note} onChange={(e) => setNote(e.target.value)} maxLength={1000} placeholder="e.g. per the commercial register" />
        </Field>
      </div>
      <p className={`text-sm tabular-nums ${basis === "percent" && Math.abs(sum - 100) > 0.0005 ? "text-amber-700 dark:text-amber-300" : "text-black/60 dark:text-white/60"}`}>
        {basis === "percent" ? `Adds up to ${formatPct(sum)} (it must be 100.000%)` : `${formatShares(sum)} shares, fully diluted`}
      </p>
    </Frame>
  );
}

// ---- Every other entry typed in ----

export type CapEntryKind = "issue" | "transfer" | "pool" | "grant" | "exercise" | "forfeit" | "rebase";

export const CAP_ENTRY_BUTTONS: { kind: CapEntryKind; label: string }[] = [
  { kind: "issue", label: "New shares" },
  { kind: "transfer", label: "Transfer" },
  { kind: "pool", label: "Option pool" },
  { kind: "grant", label: "Grant options" },
  { kind: "exercise", label: "Exercise options" },
  { kind: "forfeit", label: "Return options" },
];

export function CapEntryModal({
  kind,
  state,
  holdings,
  today,
  onClose,
  onSaved,
}: {
  kind: CapEntryKind;
  state: CapState;
  holdings: Holding[];
  today: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const saveKey = useSaveKey();
  const basis = state.basis;
  const totals = capTotals(holdings);
  const holderMap = useMemo(() => new Map(state.holders.map((h) => [h.id, h])), [state.holders]);
  const people = state.holders.filter((h) => h.kind !== "pool");
  const ordinary = state.classes.find((c) => c.kind === "ordinary") ?? state.classes[0];
  const withShares = people.filter((h) => holdings.some((x) => x.holder_id === h.id && x.instrument === "shares"));
  const withOptions = people.filter((h) => heldUnits(holdings, h.id, "options") > 0);

  const [holderId, setHolderId] = useState(
    String((kind === "exercise" || kind === "forfeit" ? withOptions[0]?.id : kind === "transfer" ? withShares[0]?.id : people[0]?.id) ?? "")
  );
  const [toHolderId, setToHolder] = useState("");
  const [classId, setClass] = useState(ordinary ? String(ordinary.id) : "");
  const [quantity, setQuantity] = useState(kind === "pool" && basis === "percent" ? pctOf(totals.pool, totals.fullyDiluted).toFixed(3) : "");
  const [paid, setPaid] = useState("");
  const [currency, setCurrency] = useState("OMR");
  const [totalShares, setTotalShares] = useState("");
  const [happenedOn, setHappenedOn] = useState(today);
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // A transfer's classes are those the giver holds, and the receiver isn't
  // the giver: when a choice drops out of its list (the giver changed), the
  // form uses what the dropdown now shows, its first option or nothing.
  const classOptions =
    kind === "transfer" ? state.classes.filter((c) => heldUnits(holdings, Number(holderId), "shares", c.id) > 0) : state.classes;
  const effectiveClassId = classOptions.some((c) => String(c.id) === classId) ? classId : String(classOptions[0]?.id ?? "");
  const toOptions = people.filter((h) => String(h.id) !== holderId);
  const effectiveToId = toOptions.some((h) => String(h.id) === toHolderId) ? toHolderId : "";

  const body = {
    kind,
    seenBasis: basis,
    happenedOn,
    note: note.trim(),
    holderId: holderId ? Number(holderId) : null,
    fromHolderId: holderId ? Number(holderId) : null,
    toHolderId: effectiveToId ? Number(effectiveToId) : null,
    classId: effectiveClassId ? Number(effectiveClassId) : null,
    quantity,
    paid: kind === "grant" ? null : paid,
    strike: kind === "grant" ? paid : null,
    currency,
    totalShares: totalShares === "" ? null : Number(totalShares),
  };

  // The holdings after it, worked out here as the server will.
  const preview = useMemo(() => {
    const parsed = parseCapEventInput(body, basis, today);
    if (!parsed.ok) return null;
    const plan = planCapEvent(parsed.value, {
      basis,
      holdings,
      holders: new Map(state.holders.map((h) => [h.id, { kind: h.kind, name: h.name }])),
      classIds: new Set(state.classes.map((c) => c.id)),
      // a pool not made yet counts as -1 until it is
      poolHolderId: state.holders.find((h) => h.kind === "pool")?.id ?? -1,
    });
    if (!plan.ok) return { error: plan.error, after: null };
    return { error: null, after: holdingsOf([...holdings, ...plan.lines]) };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [JSON.stringify(body), holdings, basis, state.holders, state.classes, today]);

  const names = (id: number) => (id === -1 ? "Option pool" : holderMap.get(id)?.name ?? "—");
  const qLabel =
    basis === "percent"
      ? {
          issue: "Their % after the issue (fully diluted)",
          transfer: "Percentage points to transfer (of fully diluted)",
          pool: "The pool not granted, as % of fully diluted, after the change",
          grant: "Percentage points to grant (of fully diluted)",
          exercise: "Percentage points to exercise",
          forfeit: "Percentage points returned to the pool",
          rebase: "",
        }[kind]
      : {
          issue: "Number of new shares",
          transfer: "Number of shares",
          pool: "Shares to add to the pool (negative takes them off)",
          grant: "Number of options",
          exercise: "Number of options exercised",
          forfeit: "Number of options returned",
          rebase: "",
        }[kind];

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    const r = await submit(() => saveKey.post("/api/relations/cap-table/events", body), "Couldn't record it");
    setSaving(false);
    if (!r.ok) return setError(r.error);
    onSaved();
  }

  const holderSelect = (value: string, set: (v: string) => void, list: CapHolderRow[], label: string, allowBlank = false) => (
    <Field label={label}>
      <select className={inputClass} value={value} onChange={(e) => set(e.target.value)} required>
        {(allowBlank || list.length === 0) && <option value="">Pick…</option>}
        {list.map((h) => (
          <option key={h.id} value={h.id}>
            {h.name}
          </option>
        ))}
      </select>
    </Field>
  );
  const classSelect = (label: string, list: CapClassRow[]) => (
    <Field label={label}>
      <select className={inputClass} value={effectiveClassId} onChange={(e) => setClass(e.target.value)} required>
        {list.map((c) => (
          <option key={c.id} value={c.id}>
            {c.name}
          </option>
        ))}
      </select>
    </Field>
  );
  const held =
    kind === "transfer" && holderId && effectiveClassId
      ? heldUnits(holdings, Number(holderId), "shares", Number(effectiveClassId))
      : (kind === "exercise" || kind === "forfeit") && holderId
        ? heldUnits(holdings, Number(holderId), "options")
        : kind === "grant"
          ? totals.pool
          : null;

  return (
    <Frame
      title={kind === "rebase" ? "Switch to shares" : CAP_EVENT_LABELS[kind]}
      onClose={onClose}
      onSubmit={handleSubmit}
      error={error}
      saving={saving}
      submitLabel={kind === "rebase" ? "Switch" : "Record"}
    >
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {kind === "rebase" ? (
          <Field
            label="Total shares, fully diluted"
            wide
            hint="Every holding becomes whole shares out of this total, each as close to its % as whole shares allow. From then on, entries are typed in shares. Undo is possible while it's the latest entry."
          >
            <input type="number" min="1" step="1" className={inputClass} value={totalShares} onChange={(e) => setTotalShares(e.target.value)} required autoFocus />
          </Field>
        ) : (
          <>
            {kind === "issue" && holderSelect(holderId, setHolderId, people, "Who gets the shares")}
            {kind === "transfer" && (
              <>
                {holderSelect(holderId, setHolderId, withShares, "From")}
                {holderSelect(effectiveToId, setToHolder, toOptions, "To", true)}
              </>
            )}
            {kind === "grant" && holderSelect(holderId, setHolderId, people, "Who gets the options")}
            {(kind === "exercise" || kind === "forfeit") && holderSelect(holderId, setHolderId, withOptions, "Whose options")}
            {(kind === "issue" || kind === "transfer") && classSelect("Class", classOptions)}
            {kind === "exercise" && classSelect("Class the shares go into", state.classes)}
            <Field
              label={qLabel}
              wide={kind === "pool"}
              hint={held !== null ? `${kind === "grant" ? "The pool not granted" : "Held now"}: ${unitsLabel(held, totals.fullyDiluted, basis)}` : undefined}
            >
              <input
                type="number"
                step={basis === "percent" ? "0.001" : "1"}
                className={inputClass}
                value={quantity}
                onChange={(e) => setQuantity(e.target.value)}
                required
                autoFocus
              />
            </Field>
            {(kind === "issue" || kind === "transfer" || kind === "exercise" || (kind === "grant" && basis === "shares")) && (
              <>
                <Field label={kind === "grant" ? "Exercise price per share (optional)" : kind === "transfer" ? "Price paid, in all (optional)" : "Amount paid (optional)"}>
                  <input type="number" min="0" step={moneyStep(currency)} className={inputClass} value={paid} onChange={(e) => setPaid(e.target.value)} />
                </Field>
                <Field label="Currency">
                  <CurrencySelect value={currency} onChange={setCurrency} className={inputClass} />
                </Field>
              </>
            )}
          </>
        )}
        <Field label="Date">
          <input type="date" className={inputClass} value={happenedOn} max={today} onChange={(e) => setHappenedOn(e.target.value)} required />
        </Field>
        <Field label="Note">
          <input className={inputClass} value={note} onChange={(e) => setNote(e.target.value)} maxLength={1000} placeholder="e.g. board resolution 4/2026" />
        </Field>
      </div>
      {preview?.error && <p className="text-sm text-amber-700 dark:text-amber-300">{preview.error}</p>}
      {preview?.after && kind !== "rebase" && <ChangePreview before={holdings} after={preview.after} names={names} basis={basis} />}
      {preview?.after && kind === "rebase" && (
        <div className="rounded-xl border border-black/5 dark:border-white/10 p-3 text-xs space-y-1">
          <div className="font-medium uppercase tracking-wide text-black/50 dark:text-white/50">In shares</div>
          {capTableRows(preview.after).map((r) => (
            <div key={r.holder_id} className="flex justify-between gap-3 tabular-nums">
              <span>{names(r.holder_id)}</span>
              <span>
                <strong>{formatShares(r.shares + r.options + r.pool)}</strong> · {formatPct(r.fdPct)}
              </span>
            </div>
          ))}
        </div>
      )}
    </Frame>
  );
}

// ---- A funding round: issue its shares, or try it out ----

type WhatIfAmounts = "committed" | "expected";

export function CapRoundModal({
  round,
  mode,
  state,
  holdings,
  today,
  onClose,
  onSaved,
}: {
  round: CapRoundRow;
  mode: "issue" | "whatif";
  state: CapState;
  holdings: Holding[];
  today: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const saveKey = useSaveKey();
  const basis = state.basis;
  const firstIssue = round.issues[0] ?? null;
  const ordinary = state.classes.find((c) => c.kind === "ordinary") ?? state.classes[0];
  const [classId, setClassId] = useState(String(firstIssue?.class_id ?? ordinary?.id ?? ""));
  const outstanding = state.convertibles.filter((c) => !c.cancelled && c.converted_event_id === null);
  const [picked, setPicked] = useState<number[]>(firstIssue ? [] : outstanding.filter((c) => c.currency === round.currency).map((c) => c.id));
  const [amounts, setAmounts] = useState<WhatIfAmounts>("committed");
  const [happenedOn, setHappenedOn] = useState(today);
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const holderMap = useMemo(() => new Map(state.holders.map((h) => [h.id, h.name])), [state.holders]);

  const entries: RoundPlanEntry[] = round.entries
    .filter((e) => !e.issued)
    .flatMap((e): RoundPlanEntry[] => {
      const base = { ref: e.id, holder_id: e.holder_id, name: e.investor_name };
      if (mode === "issue") {
        if (e.stage !== "invested") return [];
        return [{ ...base, amount: e.investment_amount === null ? null : Number(e.investment_amount), currency: e.investment_currency }];
      }
      if (e.stage === "declined") return [];
      if (e.stage === "invested" && e.investment_amount !== null) {
        return [{ ...base, amount: Number(e.investment_amount), currency: e.investment_currency }];
      }
      if (e.stage === "committed" || e.stage === "invested") {
        return [{ ...base, amount: e.committed_amount === null ? null : Number(e.committed_amount), currency: round.currency }];
      }
      if (amounts === "expected") return [{ ...base, amount: e.expected_amount === null ? null : Number(e.expected_amount), currency: round.currency }];
      return [];
    });
  const convertibles = outstanding
    .filter((c) => picked.includes(c.id))
    .map((c) => ({ ...c, name: c.holder_name }));
  const straddles = firstIssue !== null && firstIssue.basis !== basis;
  const plan = straddles
    ? ({ ok: false, error: "This round's first issue was before the switch to shares, so its price isn't per share: record the rest as new shares instead." } as const)
    : planRoundIssue({
    basis,
    holdings,
    preMoney: round.pre_money_valuation === null ? null : Number(round.pre_money_valuation),
    roundCurrency: round.currency,
    fixedPrice: firstIssue?.unit_price ? Number(firstIssue.unit_price) : null,
    entries,
    convertibles: firstIssue ? [] : convertibles,
    onDate: happenedOn,
  });
  const after = plan.ok ? applyRoundPlan(holdings, plan.lines, Number(classId) || -1) : null;
  const names = (id: number) => (id < 0 ? round.entries.find((e) => e.id === -id)?.investor_name ?? "New holder" : holderMap.get(id) ?? "—");
  const money = (v: number | string) => `${groupedAmount(v, round.currency)} ${round.currency}`;
  const totalsAfter = after ? capTotals(after) : null;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    const r = await submit(
      () => saveKey.post(`/api/relations/cap-table/rounds/${round.id}`, { classId: Number(classId), convertibleIds: picked, happenedOn, note: note.trim() }),
      "Couldn't issue the shares"
    );
    setSaving(false);
    if (!r.ok) return setError(r.error);
    onSaved();
  }

  return (
    <Frame
      title={mode === "issue" ? `Issue shares: ${round.name}` : `What if: ${round.name}`}
      onClose={onClose}
      onSubmit={mode === "issue" ? handleSubmit : undefined}
      error={error}
      saving={saving}
      submitLabel="Issue the shares"
      width="max-w-3xl"
    >
      <p className="text-sm text-black/60 dark:text-white/60">
        {mode === "issue"
          ? "Every invested investor not on the cap table yet gets shares for the money Accounting recorded, at the round's price."
          : "Nothing is saved: the cap table as it would be if this round closed with these amounts."}
      </p>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <Field label="Class the shares go into" hint={firstIssue ? "Set by the round's first issue." : undefined}>
          <select className={inputClass} value={classId} onChange={(e) => setClassId(e.target.value)} disabled={!!firstIssue}>
            {state.classes.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </Field>
        {mode === "whatif" ? (
          <Field label="Amounts">
            <select className={inputClass} value={amounts} onChange={(e) => setAmounts(e.target.value as WhatIfAmounts)}>
              <option value="committed">Committed and invested</option>
              <option value="expected">Also the pipeline&apos;s expected amounts</option>
            </select>
          </Field>
        ) : (
          <>
            <Field label="Date">
              <input type="date" className={inputClass} value={happenedOn} max={today} onChange={(e) => setHappenedOn(e.target.value)} required />
            </Field>
            <Field label="Note">
              <input className={inputClass} value={note} onChange={(e) => setNote(e.target.value)} maxLength={1000} placeholder="e.g. share certificates 12–15" />
            </Field>
          </>
        )}
      </div>
      {!firstIssue && outstanding.length > 0 && (
        <div className="space-y-1">
          <div className="text-sm font-medium">SAFEs and notes that convert with it</div>
          {outstanding.map((c) => (
            <label key={c.id} className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={picked.includes(c.id)}
                disabled={c.currency !== round.currency}
                onChange={(e) => setPicked((p) => (e.target.checked ? [...p, c.id] : p.filter((x) => x !== c.id)))}
              />
              {c.holder_name}: {groupedAmount(c.amount, c.currency)} {c.currency} · {convertibleTermsLabel(c, groupedAmount)}
              {c.currency !== round.currency && <span className="text-xs text-black/40 dark:text-white/40">(another currency)</span>}
            </label>
          ))}
        </div>
      )}
      {!plan.ok ? (
        <p className="text-sm text-amber-700 dark:text-amber-300">{plan.error}</p>
      ) : (
        <>
          <p className="text-sm tabular-nums">
            Price: <strong>{money(formatUnitPrice(plan.price))}</strong> per {basis === "shares" ? "share" : "unit"}
            {firstIssue ? " (from the round's first issue)" : ` = pre-money ${money(round.pre_money_valuation ?? 0)} ÷ ${basis === "shares" ? `${formatShares(plan.fullyDilutedBefore)} shares` : "the units"} fully diluted before it`}
          </p>
          <div className="rounded-xl border border-black/5 dark:border-white/10 overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-xs uppercase tracking-wide text-black/40 dark:text-white/40">
                <tr>
                  <th className="px-3 py-2">Gets shares</th>
                  <th className="px-3 py-2 text-right">Money</th>
                  <th className="px-3 py-2 text-right">Price</th>
                  {basis === "shares" && <th className="px-3 py-2 text-right">Shares</th>}
                  <th className="px-3 py-2 text-right">Fully diluted after</th>
                </tr>
              </thead>
              <tbody>
                {plan.lines.length === 0 && (
                  <tr>
                    <td colSpan={5} className="px-3 py-4 text-center text-black/50 dark:text-white/50">
                      {mode === "issue" ? "No invested investor is waiting for shares." : "No amounts to try out yet."}
                    </td>
                  </tr>
                )}
                {plan.lines.map((l) => (
                  <tr key={`${l.source}-${l.ref}`} className="border-t border-black/5 dark:border-white/10">
                    <td className="px-3 py-2">
                      {l.name}
                      {l.source === "convertible" && <span className="text-xs text-black/40 dark:text-white/40"> · converts</span>}
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums">{groupedAmount(l.amount, round.currency)}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{formatUnitPrice(l.price)}</td>
                    {basis === "shares" && <td className="px-3 py-2 text-right tabular-nums">{formatShares(l.units)}</td>}
                    <td className="px-3 py-2 text-right tabular-nums">{totalsAfter ? formatPct(pctOf(l.units, totalsAfter.fullyDiluted)) : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {plan.skipped.length > 0 && (
            <ul className="text-xs text-black/60 dark:text-white/60 list-disc pl-5">
              {plan.skipped.map((s, i) => (
                <li key={i}>
                  {s.name}: {s.reason}
                </li>
              ))}
            </ul>
          )}
          {after && <ChangePreview before={holdings} after={after} names={names} basis={basis} />}
        </>
      )}
    </Frame>
  );
}
