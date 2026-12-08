"use client";

import { useCallback, useEffect, useState } from "react";
import { AnimatePresence } from "motion/react";
import { HudFrame } from "@/components/hud/HudFrame";
import { HudLoader } from "@/components/hud/Spinner";
import SectionLabel from "@/components/hud/SectionLabel";
import ModalShell from "@/components/ModalShell";
import ConfirmModal from "@/components/ConfirmModal";
import BusyLabel from "@/components/hud/BusyLabel";
import { FormError } from "@/components/FormError";
import { formatMoney } from "@/lib/procurementDisplay";
import { DATE_FORMATS, type BankCsvMapping, type StatementLine } from "@/lib/bankStatementDisplay";
import type { BankAccountOption } from "@/lib/financialAccounts";
import type { BankStatementRow } from "@/lib/bankStatements";
import type { StatementLineView } from "@/lib/bankMatching";
import type { ReconciliationView } from "@/lib/bankReconciliation";
import type { BookLine } from "@/lib/bankStatementDisplay";
import { entryNumber, GL_ACCOUNT_TYPES, GL_ACCOUNT_TYPE_LABELS, type GlAccountRow } from "@/lib/gl/glDisplay";
import { useSaveKey } from "@/components/useSaveKey";

// Accounting → Bank (0.5.77, A5 part 1): a bank or cash account's imported
// statements, and importing one from the bank's CSV with a column mapping
// that's remembered per account. Matching (part 2), entries from unmatched
// lines (part 3) and reconciling (part 4) come next. Admin-level.

const inputClass =
  "w-full rounded-lg border border-black/10 dark:border-white/10 bg-transparent px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-accent";
const optionClass = "bg-white text-ink dark:bg-neutral-900 dark:text-neutral-100";
const cellClass = "px-2 py-1.5 whitespace-nowrap";

type Preview = {
  currency: string;
  mapping: BankCsvMapping;
  mappingSource: "form" | "saved" | "guessed";
  headers: string[];
  firstRows: string[][];
  lines: number;
  newLines: number;
  duplicates: number;
  sample: StatementLine[];
  problems: { row: number; message: string }[];
  problemCount: number;
  summary: { periodStart: string | null; periodEnd: string | null; moneyIn: number; moneyOut: number; openingBalance: number | null; closingBalance: number | null };
};

function ColumnSelect({ label, headers, value, onChange, optional }: { label: string; headers: string[]; value: string | null; onChange: (v: string | null) => void; optional?: boolean }) {
  return (
    <div className="space-y-1">
      <label className="text-xs font-medium">{label}</label>
      <select className={inputClass} value={value ?? ""} onChange={(e) => onChange(e.target.value || null)}>
        <option value="" className={optionClass}>
          {optional ? "(none)" : "Choose a column"}
        </option>
        {headers.map((h, i) => (
          <option key={`${h}-${i}`} value={h} className={optionClass}>
            {h || `(column ${i + 1})`}
          </option>
        ))}
      </select>
    </div>
  );
}

function ImportModal({ account, onClose, onImported }: { account: BankAccountOption; onClose: () => void; onImported: (message: string) => void }) {
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [mapping, setMapping] = useState<BankCsvMapping | null>(null);
  const [opening, setOpening] = useState("");
  const [closing, setClosing] = useState("");
  const [skipProblems, setSkipProblems] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const read = useCallback(
    async (f: File, m: BankCsvMapping | null) => {
      setBusy(true);
      setError(null);
      const form = new FormData();
      form.append("file", f);
      form.append("financialAccountId", String(account.id));
      if (m) form.append("mapping", JSON.stringify(m));
      try {
        const res = await fetch("/api/bank-statements/preview", { method: "POST", body: form });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          setError(data.error ?? "Couldn't read the file");
          return;
        }
        setPreview(data as Preview);
        setMapping((data as Preview).mapping);
      } catch {
        setError("Network error — check your connection and try again.");
      } finally {
        setBusy(false);
      }
    },
    [account.id]
  );

  async function doImport(e: React.FormEvent) {
    e.preventDefault();
    if (!file || !mapping) return;
    setBusy(true);
    setError(null);
    const form = new FormData();
    form.append("file", file);
    form.append("financialAccountId", String(account.id));
    form.append("mapping", JSON.stringify(mapping));
    if (skipProblems) form.append("skipProblems", "1");
    if (opening.trim()) form.append("openingBalance", opening.trim());
    if (closing.trim()) form.append("closingBalance", closing.trim());
    try {
      const res = await fetch("/api/bank-statements", { method: "POST", body: form });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error ?? "Couldn't import the statement");
        return;
      }
      onImported(`Statement imported: ${data.imported} line${data.imported === 1 ? "" : "s"}${data.duplicates ? `, ${data.duplicates} already imported left out` : ""}`);
    } catch {
      setError("Network error — check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  const set = (patch: Partial<BankCsvMapping>) => setMapping((m) => (m ? { ...m, ...patch } : m));
  const headers = preview?.headers ?? [];
  const needsBalances = preview !== null && preview.summary.openingBalance === null;

  return (
    <ModalShell onClose={onClose} onSubmit={doImport}>
      <div className="flex items-center justify-between">
        <h2 className="font-heading font-semibold text-lg uppercase tracking-wide">Import statement · {account.name}</h2>
        <button type="button" onClick={onClose} className="text-black/40 dark:text-white/40 hover:text-black/70 dark:hover:text-white/70">
          ✕
        </button>
      </div>
      <div className="space-y-1">
        <label className="text-sm font-medium">The bank&apos;s CSV export ({account.currency})</label>
        <input
          type="file"
          accept=".csv,text/csv"
          className="w-full text-sm"
          onChange={(e) => {
            const f = e.target.files?.[0] ?? null;
            setFile(f);
            setPreview(null);
            setMapping(null);
            if (f) void read(f, null);
          }}
        />
      </div>

      {busy && !preview && <HudLoader label="Reading the file" />}

      {preview && mapping && (
        <>
          <p className="text-xs text-black/50 dark:text-white/50">
            {preview.mappingSource === "saved"
              ? "Using this account's saved columns. Change them if the bank's file has changed."
              : preview.mappingSource === "guessed"
                ? "Columns guessed from the headers: check them once; they're saved for this account."
                : "Columns as set below."}
          </p>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
            <div className="space-y-1">
              <label className="text-xs font-medium">Header row</label>
              <input
                type="number"
                min={1}
                max={50}
                className={inputClass}
                value={mapping.headerRow}
                onChange={(e) => set({ headerRow: Math.max(1, Number(e.target.value) || 1) })}
              />
            </div>
            <ColumnSelect label="Date" headers={headers} value={mapping.date} onChange={(v) => set({ date: v ?? "" })} />
            <div className="space-y-1">
              <label className="text-xs font-medium">Date format</label>
              <select className={inputClass} value={mapping.dateFormat} onChange={(e) => set({ dateFormat: e.target.value as BankCsvMapping["dateFormat"] })}>
                {DATE_FORMATS.map((f) => (
                  <option key={f} value={f} className={optionClass}>
                    {f}
                  </option>
                ))}
              </select>
            </div>
            <ColumnSelect label="Description" headers={headers} value={mapping.description} onChange={(v) => set({ description: v ?? "" })} />
            <ColumnSelect label="Reference" headers={headers} value={mapping.reference} onChange={(v) => set({ reference: v })} optional />
            <ColumnSelect label="Balance" headers={headers} value={mapping.balance} onChange={(v) => set({ balance: v })} optional />
            <div className="space-y-1">
              <label className="text-xs font-medium">Amounts</label>
              <select
                className={inputClass}
                value={mapping.amountMode}
                onChange={(e) => set({ amountMode: e.target.value as BankCsvMapping["amountMode"] })}
              >
                <option value="split" className={optionClass}>
                  Debit and credit columns
                </option>
                <option value="single" className={optionClass}>
                  One amount column (minus = money out)
                </option>
              </select>
            </div>
            {mapping.amountMode === "single" ? (
              <ColumnSelect label="Amount" headers={headers} value={mapping.amount} onChange={(v) => set({ amount: v })} />
            ) : (
              <>
                <ColumnSelect label="Money out (debit)" headers={headers} value={mapping.moneyOut} onChange={(v) => set({ moneyOut: v })} />
                <ColumnSelect label="Money in (credit)" headers={headers} value={mapping.moneyIn} onChange={(v) => set({ moneyIn: v })} />
              </>
            )}
          </div>
          <div className="flex justify-end">
            <button type="button" onClick={() => file && read(file, mapping)} disabled={busy} className="text-xs text-accent hover:underline disabled:opacity-50">
              Read the file again with these columns
            </button>
          </div>

          <HudFrame corners="tl-br" className="border border-black/5 dark:border-white/10 rounded-xl p-3 text-sm space-y-1">
            <div>
              {preview.lines} transaction{preview.lines === 1 ? "" : "s"} read
              {preview.summary.periodStart ? `, ${preview.summary.periodStart} to ${preview.summary.periodEnd}` : ""}: in{" "}
              {formatMoney(preview.summary.moneyIn, preview.currency)}, out {formatMoney(preview.summary.moneyOut, preview.currency)}.
            </div>
            {preview.duplicates > 0 && (
              <div className="text-xs text-black/60 dark:text-white/60">
                {preview.duplicates} already imported from an earlier statement; left out. {preview.newLines} new.
              </div>
            )}
            {preview.summary.openingBalance !== null && (
              <div className="text-xs text-black/60 dark:text-white/60">
                Opening balance {formatMoney(preview.summary.openingBalance, preview.currency)}, closing{" "}
                {formatMoney(preview.summary.closingBalance, preview.currency)} (from the balance column).
              </div>
            )}
            {preview.problemCount > 0 && (
              <div className="text-xs text-amber-700 dark:text-amber-300">
                {preview.problemCount} row{preview.problemCount === 1 ? "" : "s"} couldn&apos;t be read:{" "}
                {preview.problems.slice(0, 5).map((p) => `row ${p.row}: ${p.message}`).join("; ")}
                {preview.problemCount > 5 ? "…" : ""}
                <label className="flex items-center gap-2 mt-1">
                  <input type="checkbox" checked={skipProblems} onChange={(e) => setSkipProblems(e.target.checked)} />
                  Skip these rows (totals, notes) and import the rest
                </label>
              </div>
            )}
          </HudFrame>

          {needsBalances && (
            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1">
                <label className="text-xs font-medium">Opening balance (from the statement)</label>
                <input className={inputClass} value={opening} onChange={(e) => setOpening(e.target.value)} placeholder="e.g. 1,000.000" />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium">Closing balance</label>
                <input className={inputClass} value={closing} onChange={(e) => setClosing(e.target.value)} placeholder="Needed to reconcile" />
              </div>
            </div>
          )}

          {preview.sample.length > 0 && (
            <div className="overflow-x-auto border border-black/5 dark:border-white/10 rounded-lg">
              <table className="w-full text-xs">
                <tbody>
                  {preview.sample.map((l) => (
                    <tr key={l.lineNo} className="border-b border-black/5 dark:border-white/10 last:border-0">
                      <td className={cellClass}>{l.date}</td>
                      <td className={`${cellClass} max-w-[16rem] truncate`}>{l.description}</td>
                      <td className={`${cellClass} text-right tabular-nums ${l.amount < 0 ? "text-red-600 dark:text-red-400" : "text-green-700 dark:text-green-400"}`}>
                        {formatMoney(l.amount, preview.currency)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}

      <FormError message={error} />
      <div className="flex justify-end gap-2 pt-2">
        <span className="btn-glow inline-block">
          <button type="button" onClick={onClose} className="btn-skew px-4 py-2 text-sm border border-black/10 dark:border-white/10 hover:bg-black/[0.03] dark:hover:bg-white/5">
            Cancel
          </button>
        </span>
        <span className="btn-glow inline-block">
          <button
            type="submit"
            disabled={busy || !preview || preview.newLines === 0 || (preview.problemCount > 0 && !skipProblems)}
            className="bg-accent text-ink btn-skew px-4 py-2 text-sm font-medium disabled:opacity-50"
          >
            <BusyLabel busy={busy && !!preview} label="Importing…">
              Import {preview ? `${preview.newLines} line${preview.newLines === 1 ? "" : "s"}` : ""}
            </BusyLabel>
          </button>
        </span>
      </div>
    </ModalShell>
  );
}

// 0.5.79 (A5 part 3): the entry for a statement line with nothing in the
// books (a bank charge, interest, a transfer), posted and matched at once.
// Super Admin only, like any manual journal entry.
function EntryFromLineModal({
  statementId,
  line,
  currency,
  accountName,
  onClose,
  onDone,
}: {
  statementId: number;
  line: StatementLineView;
  currency: string;
  accountName: string;
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const saveKey = useSaveKey();
  const [accounts, setAccounts] = useState<GlAccountRow[] | null>(null);
  const [accountId, setAccountId] = useState<number | null>(null);
  const [description, setDescription] = useState(line.description);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const moneyIn = parseFloat(line.amount) > 0;

  useEffect(() => {
    let live = true;
    fetch("/api/gl/accounts")
      .then(async (res) => {
        const data = await res.json().catch(() => ({}));
        if (!live) return;
        if (!res.ok) setError(data.error ?? "Couldn't load the ledger accounts");
        else setAccounts((data.accounts as GlAccountRow[]).filter((a) => !a.is_group && a.is_active));
      })
      .catch(() => live && setError("Network error — check your connection and try again."));
    return () => {
      live = false;
    };
  }, []);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!accountId) {
      setError("Choose the account for the other side");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await saveKey.post(`/api/bank-statements/${statementId}/entry`, { lineId: line.id, accountId, description });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error ?? "Couldn't post the entry");
        return;
      }
      onDone(`Entry ${entryNumber(data.entry.id)} posted and matched`);
    } catch {
      setError("Network error — check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  const chosen = accounts?.find((a) => a.id === accountId) ?? null;
  const amount = formatMoney(Math.abs(parseFloat(line.amount)), currency);
  return (
    <ModalShell onClose={onClose} onSubmit={submit}>
      <div className="flex items-center justify-between">
        <h2 className="font-heading font-semibold text-lg uppercase tracking-wide">Create the entry</h2>
        <button type="button" onClick={onClose} className="text-black/40 dark:text-white/40 hover:text-black/70 dark:hover:text-white/70">
          ✕
        </button>
      </div>
      <p className="text-sm text-black/60 dark:text-white/60">
        {line.date} · {line.description} · {moneyIn ? "money in" : "money out"} {amount}
      </p>
      <div className="space-y-1">
        <label className="text-sm font-medium">{moneyIn ? "Where the money came from" : "What the money was for"}</label>
        <select className={inputClass} value={accountId ?? ""} onChange={(e) => setAccountId(Number(e.target.value) || null)} disabled={!accounts}>
          <option value="" className={optionClass}>
            {accounts ? "Choose a ledger account" : "Loading accounts…"}
          </option>
          {GL_ACCOUNT_TYPES.map((type) => {
            const ofType = (accounts ?? []).filter((a) => a.account_type === type);
            if (ofType.length === 0) return null;
            return (
              <optgroup key={type} label={GL_ACCOUNT_TYPE_LABELS[type]}>
                {ofType.map((a) => (
                  <option key={a.id} value={a.id} className={optionClass}>
                    {a.code} {a.name}
                  </option>
                ))}
              </optgroup>
            );
          })}
        </select>
      </div>
      <div className="space-y-1">
        <label className="text-sm font-medium">Description</label>
        <input className={inputClass} value={description} maxLength={500} onChange={(e) => setDescription(e.target.value)} />
      </div>
      <p className="text-xs text-black/50 dark:text-white/50">
        Dated {line.date}, as on the statement.{" "}
        {chosen
          ? moneyIn
            ? `Debits ${accountName} and credits ${chosen.code} ${chosen.name}, ${amount}.`
            : `Debits ${chosen.code} ${chosen.name} and credits ${accountName}, ${amount}.`
          : ""}{" "}
        The line is matched to it. A mistake is undone by reversing the entry in the journal.
      </p>
      <FormError message={error} />
      <div className="flex justify-end gap-2 pt-2">
        <span className="btn-glow inline-block">
          <button type="button" onClick={onClose} className="btn-skew px-4 py-2 text-sm border border-black/10 dark:border-white/10 hover:bg-black/[0.03] dark:hover:bg-white/5">
            Cancel
          </button>
        </span>
        <span className="btn-glow inline-block">
          <button type="submit" disabled={busy || !accountId} className="bg-accent text-ink btn-skew px-4 py-2 text-sm font-medium disabled:opacity-50">
            <BusyLabel busy={busy} label="Posting…">
              Post and match
            </BusyLabel>
          </button>
        </span>
      </div>
    </ModalShell>
  );
}

// 0.5.98: the difference before the first statement, posted as the bank
// account's opening balance (lib/bankMatching.ts postOpeningBalance).
function OpeningBalanceModal({
  statementId,
  difference,
  firstStart,
  currency,
  accountName,
  onClose,
  onDone,
}: {
  statementId: number;
  difference: number;
  firstStart: string;
  currency: string;
  accountName: string;
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const saveKey = useSaveKey();
  const [accounts, setAccounts] = useState<GlAccountRow[] | null>(null);
  const [accountId, setAccountId] = useState<number | null>(null);
  const [amount, setAmount] = useState(String(difference));
  const [description, setDescription] = useState(`Opening balance — ${accountName}`);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    fetch("/api/gl/accounts")
      .then(async (res) => {
        const data = await res.json().catch(() => ({}));
        if (!live) return;
        if (!res.ok) {
          setError(data.error ?? "Couldn't load the ledger accounts");
          return;
        }
        const usable = (data.accounts as GlAccountRow[]).filter((a) => !a.is_group && a.is_active);
        setAccounts(usable);
        setAccountId(usable.find((a) => a.system_key === "retained_earnings")?.id ?? null);
      })
      .catch(() => live && setError("Network error — check your connection and try again."));
    return () => {
      live = false;
    };
  }, []);

  const value = parseFloat(amount);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!Number.isFinite(value) || value === 0) {
      setError("Enter the opening amount (not zero)");
      return;
    }
    if (!accountId) {
      setError("Choose the account for the other side");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await saveKey.post(`/api/bank-statements/${statementId}/opening`, { amount: value, accountId, description });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error ?? "Couldn't post the opening balance");
        return;
      }
      onDone(`Opening balance posted (entry ${entryNumber(data.entry.id)})`);
    } catch {
      setError("Network error — check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  const chosen = accounts?.find((a) => a.id === accountId) ?? null;
  const shown = Number.isFinite(value) && value !== 0 ? formatMoney(Math.abs(value), currency) : "";
  return (
    <ModalShell onClose={onClose} onSubmit={submit}>
      <div className="flex items-center justify-between">
        <h2 className="font-heading font-semibold text-lg uppercase tracking-wide">Post the opening balance</h2>
        <button type="button" onClick={onClose} className="text-black/40 dark:text-white/40 hover:text-black/70 dark:hover:text-white/70">
          ✕
        </button>
      </div>
      <p className="text-sm text-black/60 dark:text-white/60">
        The bank and the books differ by {formatMoney(difference, currency)} before {firstStart}. Where that&apos;s history missing from the books (as at
        go-live), posting it makes the books&apos; bank balance match the bank. Leave out any cheque or deposit from before {firstStart} that clears on a later
        statement: that part isn&apos;t missing, it&apos;s still on its way.
      </p>
      <div className="space-y-1">
        <label className="text-sm font-medium">Amount (more on the bank than in the books: positive)</label>
        <input className={inputClass} type="number" step="any" value={amount} onChange={(e) => setAmount(e.target.value)} />
      </div>
      <div className="space-y-1">
        <label className="text-sm font-medium">The other side</label>
        <select className={inputClass} value={accountId ?? ""} onChange={(e) => setAccountId(Number(e.target.value) || null)} disabled={!accounts}>
          <option value="" className={optionClass}>
            {accounts ? "Choose a ledger account" : "Loading accounts…"}
          </option>
          {GL_ACCOUNT_TYPES.map((type) => {
            const ofType = (accounts ?? []).filter((a) => a.account_type === type);
            if (ofType.length === 0) return null;
            return (
              <optgroup key={type} label={GL_ACCOUNT_TYPE_LABELS[type]}>
                {ofType.map((a) => (
                  <option key={a.id} value={a.id} className={optionClass}>
                    {a.code} {a.name}
                  </option>
                ))}
              </optgroup>
            );
          })}
        </select>
      </div>
      <div className="space-y-1">
        <label className="text-sm font-medium">Description</label>
        <input className={inputClass} value={description} maxLength={500} onChange={(e) => setDescription(e.target.value)} />
      </div>
      <p className="text-xs text-black/50 dark:text-white/50">
        Dated the day before {firstStart}.{" "}
        {chosen && shown
          ? value > 0
            ? `Debits ${accountName} and credits ${chosen.code} ${chosen.name}, ${shown}.`
            : `Debits ${chosen.code} ${chosen.name} and credits ${accountName}, ${shown}.`
          : ""}{" "}
        A mistake is undone by reversing the entry in the journal.
      </p>
      <FormError message={error} />
      <div className="flex justify-end gap-2 pt-2">
        <span className="btn-glow inline-block">
          <button type="button" onClick={onClose} className="btn-skew px-4 py-2 text-sm border border-black/10 dark:border-white/10 hover:bg-black/[0.03] dark:hover:bg-white/5">
            Cancel
          </button>
        </span>
        <span className="btn-glow inline-block">
          <button type="submit" disabled={busy || !accountId} className="bg-accent text-ink btn-skew px-4 py-2 text-sm font-medium disabled:opacity-50">
            <BusyLabel busy={busy} label="Posting…">
              Post opening balance
            </BusyLabel>
          </button>
        </span>
      </div>
    </ModalShell>
  );
}

// 0.5.80 (A5 part 4): the statement's closing balance against the books on
// its last day, the difference explained line by line; then reconcile it
// (locks its matches) or reopen it.
function ReconciliationPanel({
  statement,
  view,
  currency,
  accountName,
  canPost,
  onChanged,
  onError,
}: {
  statement: BankStatementRow;
  view: ReconciliationView;
  currency: string;
  accountName: string;
  canPost: boolean;
  onChanged: (message: string) => Promise<void>;
  onError: (message: string) => void;
}) {
  const [postingOpening, setPostingOpening] = useState(false);
  const [opening, setOpening] = useState(statement.opening_balance ?? "");
  const [closing, setClosing] = useState(statement.closing_balance ?? "");
  const [saving, setSaving] = useState(false);
  const [confirm, setConfirm] = useState<"reconcile" | "reopen" | null>(null);
  const [busy, setBusy] = useState(false);
  const r = view.reconciliation;
  const isOpen = statement.status === "open";
  const money = (n: number | null) => formatMoney(n, currency);
  const changed = opening !== (statement.opening_balance ?? "") || closing !== (statement.closing_balance ?? "");

  async function saveBalances() {
    setSaving(true);
    try {
      const res = await fetch(`/api/bank-statements/${statement.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ openingBalance: opening.trim() || null, closingBalance: closing.trim() || null }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) onError(data.error ?? "Couldn't save the balances");
      else await onChanged("Balances saved");
    } catch {
      onError("Network error — check your connection and try again.");
    } finally {
      setSaving(false);
    }
  }

  async function setStatus() {
    if (!confirm) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/bank-statements/${statement.id}/reconcile`, { method: confirm === "reconcile" ? "POST" : "DELETE" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) onError(data.error ?? "Couldn't change the statement");
      else await onChanged(confirm === "reconcile" ? "Statement reconciled; its matches are locked" : "Statement reopened");
    } catch {
      onError("Network error — check your connection and try again.");
    } finally {
      setBusy(false);
      setConfirm(null);
    }
  }

  const row = (label: string, value: number | null, opts: { strong?: boolean; hint?: string } = {}) => (
    <tr className={opts.strong ? "font-medium" : ""}>
      <td className="py-1 pr-4">
        {label}
        {opts.hint && <span className="block text-xs text-black/40 dark:text-white/40">{opts.hint}</span>}
      </td>
      <td className="py-1 text-right tabular-nums whitespace-nowrap">{money(value)}</td>
    </tr>
  );
  const bookList = (lines: { id: number; entryId: number; date: string; description: string; amount: number }[]) =>
    lines.length > 0 && (
      <ul className="text-xs text-black/50 dark:text-white/50 pl-3 pb-1">
        {lines.slice(0, 8).map((b) => (
          <li key={b.id}>
            {entryNumber(b.entryId)} · {b.date} · {b.description} · {money(b.amount)}
          </li>
        ))}
        {lines.length > 8 && <li>and {lines.length - 8} more</li>}
      </ul>
    );

  return (
    <HudFrame corners="tl-br" className="bg-white dark:bg-neutral-900 border border-black/5 dark:border-white/10 rounded-xl p-4 space-y-3 text-sm">
      {isOpen ? (
        <div className="flex flex-wrap items-end gap-3">
          <div className="space-y-1">
            <label className="text-xs font-medium">Opening balance</label>
            <input className={inputClass} value={opening} onChange={(e) => setOpening(e.target.value)} placeholder="As on the statement" />
          </div>
          <div className="space-y-1">
            <label className="text-xs font-medium">Closing balance ({statement.period_end})</label>
            <input className={inputClass} value={closing} onChange={(e) => setClosing(e.target.value)} placeholder="As on the statement" />
          </div>
          {changed && (
            <button onClick={saveBalances} disabled={saving} className="text-xs text-accent hover:underline disabled:opacity-50 pb-2">
              {saving ? "Saving…" : "Save balances"}
            </button>
          )}
        </div>
      ) : (
        <p className="text-xs text-black/60 dark:text-white/60">
          Reconciled{statement.reconciled_at ? ` on ${new Date(statement.reconciled_at).toLocaleDateString()}` : ""}. Its matches are locked, and entries
          matched on it can&apos;t be reversed until it&apos;s reopened.
        </p>
      )}

      {view.addsUp && view.addsUp.difference !== 0 && (
        <p className="text-xs text-amber-700 dark:text-amber-300">
          This statement&apos;s lines don&apos;t add up from its opening to its closing balance (off by {money(view.addsUp.difference)}). Check the balances, or whether
          rows were skipped on import.
        </p>
      )}
      {view.continuity && view.continuity.difference !== 0 && (
        <p className="text-xs text-amber-700 dark:text-amber-300">
          Its opening balance isn&apos;t the previous statement&apos;s closing ({money(view.continuity.previousClosing)}): a statement for the days between may be
          missing.
        </p>
      )}

      {r && (
        <table className="w-full max-w-xl">
          <tbody>
            {row(`Books balance on ${r.periodEnd}`, r.booksBalance, { strong: true })}
            {row(`+ On the bank, not in the books (${r.notInBooks.lines.length})`, r.notInBooks.total, {
              hint: r.notInBooks.lines.length ? "Match these lines, or create their entries." : undefined,
            })}
            {row(`− In the books, not on the bank yet (${r.notOnStatement.lines.length})`, r.notOnStatement.total === 0 ? 0 : -r.notOnStatement.total, {
              hint: r.notOnStatement.lines.length ? "Cheques not yet cleared, deposits in transit, or entries to check." : undefined,
            })}
            <tr>
              <td colSpan={2}>{bookList(r.notOnStatement.lines)}</td>
            </tr>
            {r.bookedLater.lines.length > 0 && (
              <>
                {row(`+ On the bank by ${r.periodEnd}, booked later (${r.bookedLater.lines.length})`, r.bookedLater.total)}
                <tr>
                  <td colSpan={2}>{bookList(r.bookedLater.lines)}</td>
                </tr>
              </>
            )}
            {row(`+ Difference before the first statement (${r.opening.firstStart})`, r.opening.difference, {
              hint:
                r.opening.difference === null
                  ? "Enter the first statement's opening balance."
                  : r.opening.difference !== 0
                    ? `The bank's opening ${money(r.opening.statementOpening)} against the books' ${money(r.opening.books)}. Cheques or deposits from before then that clear later explain part of it; the rest is history missing from the books, and the books' bank balance is off by that much until its opening balance is posted.`
                    : undefined,
            })}
            {isOpen && canPost && r.opening.difference !== null && r.opening.difference !== 0 && (
              <tr>
                <td colSpan={2} className="pb-2">
                  <button type="button" onClick={() => setPostingOpening(true)} className="text-xs text-accent hover:underline">
                    Post the opening balance…
                  </button>
                </td>
              </tr>
            )}
            {row("= The statement should close at", r.expectedClosing, { strong: true })}
            {row("The statement closes at", r.closingBalance, { strong: true })}
            <tr className={`font-medium ${r.unexplained === 0 ? "text-green-700 dark:text-green-400" : "text-amber-700 dark:text-amber-300"}`}>
              <td className="py-1 pr-4">Unexplained</td>
              <td className="py-1 text-right tabular-nums">{money(r.unexplained)}</td>
            </tr>
          </tbody>
        </table>
      )}

      {isOpen && view.blockers.length > 0 && (
        <ul className="text-xs text-black/60 dark:text-white/60 list-disc pl-5">
          {view.blockers.map((b) => (
            <li key={b}>{b}</li>
          ))}
        </ul>
      )}
      <div className="flex gap-2">
        {isOpen ? (
          <span className="btn-glow inline-block">
            <button
              onClick={() => setConfirm("reconcile")}
              disabled={view.blockers.length > 0 || changed}
              title={changed ? "Save the balances first" : undefined}
              className="bg-accent text-ink btn-skew px-4 py-2 text-sm font-medium disabled:opacity-50"
            >
              Mark reconciled
            </button>
          </span>
        ) : (
          <button onClick={() => setConfirm("reopen")} className="text-xs text-accent hover:underline">
            Reopen
          </button>
        )}
      </div>
      <AnimatePresence>
        {confirm && (
          <ConfirmModal
            title={confirm === "reconcile" ? "Mark this statement reconciled?" : "Reopen this statement?"}
            message={
              confirm === "reconcile"
                ? `The statement for ${statement.period_start} to ${statement.period_end} agrees with the books. Its matches will be locked, and entries matched on it can't be reversed until it's reopened.${
                    r && r.opening.difference !== null && r.opening.difference !== 0
                      ? ` Note: the bank and the books still differ by ${money(r.opening.difference)} from before ${r.opening.firstStart}. Unless that's cheques or deposits still clearing, the bank balance on the Accounts page and in the balance sheet is off by that much: post the opening balance first.`
                      : ""
                  }`
                : `The statement for ${statement.period_start} to ${statement.period_end} goes back to open, so its matches and balances can change. Reconcile it again afterwards.`
            }
            confirmLabel={confirm === "reconcile" ? "Mark reconciled" : "Reopen"}
            danger={confirm === "reopen"}
            loading={busy}
            onConfirm={setStatus}
            onCancel={() => setConfirm(null)}
          />
        )}
        {postingOpening && r && r.opening.difference !== null && (
          <OpeningBalanceModal
            statementId={statement.id}
            difference={r.opening.difference}
            firstStart={r.opening.firstStart}
            currency={currency}
            accountName={accountName}
            onClose={() => setPostingOpening(false)}
            onDone={async (msg) => {
              setPostingOpening(false);
              await onChanged(msg);
            }}
          />
        )}
      </AnimatePresence>
    </HudFrame>
  );
}

export default function BankReconciliationClient({ bankAccounts, canPost = false }: { bankAccounts: BankAccountOption[]; canPost?: boolean }) {
  const [accountId, setAccountId] = useState<number | null>(bankAccounts[0]?.id ?? null);
  const [statements, setStatements] = useState<BankStatementRow[] | null>(null);
  const [open, setOpen] = useState<{ statement: BankStatementRow; lines: StatementLineView[]; reconciliation: ReconciliationView | null } | null>(null);
  // 0.5.78 (A5 part 2): the line whose other candidates are being chosen from.
  const [choosing, setChoosing] = useState<StatementLineView | null>(null);
  // 0.5.79: the line an entry is being created for.
  const [entryFor, setEntryFor] = useState<StatementLineView | null>(null);
  const [working, setWorking] = useState<number | null>(null);
  const [importing, setImporting] = useState(false);
  const [deleting, setDeleting] = useState<BankStatementRow | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const account = bankAccounts.find((a) => a.id === accountId) ?? null;

  const load = useCallback(async () => {
    if (!accountId) return;
    setStatements(null);
    setError(null);
    try {
      const res = await fetch(`/api/bank-statements?financialAccountId=${accountId}`);
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error ?? "Couldn't load the statements");
        return;
      }
      setStatements(data.statements);
    } catch {
      setError("Network error — check your connection and try again.");
    }
  }, [accountId]);

  useEffect(() => {
    setOpen(null);
    void load();
  }, [load]);

  async function openStatement(s: BankStatementRow) {
    setError(null);
    const res = await fetch(`/api/bank-statements/${s.id}`).catch(() => null);
    const data = res ? await res.json().catch(() => ({})) : {};
    if (!res || !res.ok) {
      setError(data.error ?? "Couldn't open the statement");
      return;
    }
    setOpen(data);
  }

  // 0.5.78: confirm or undo a match, then show the statement again.
  async function changeMatch(line: StatementLineView, journalLineId: number | null) {
    if (!open) return;
    setWorking(line.id);
    setError(null);
    try {
      const res = await fetch(`/api/bank-statements/${open.statement.id}/match`, {
        method: journalLineId === null ? "DELETE" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(journalLineId === null ? { lineId: line.id } : { lineId: line.id, journalLineId }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error ?? "Couldn't change the match");
        return;
      }
      setChoosing(null);
      await openStatement(open.statement);
      void load();
    } catch {
      setError("Network error — check your connection and try again.");
    } finally {
      setWorking(null);
    }
  }

  const bookText = (b: BookLine) => `${entryNumber(b.entryId)} · ${b.date} · ${b.description}`;

  async function handleDelete() {
    if (!deleting) return;
    const res = await fetch(`/api/bank-statements/${deleting.id}`, { method: "DELETE" }).catch(() => null);
    const data = res ? await res.json().catch(() => ({})) : {};
    if (!res || !res.ok) {
      setError(data.error ?? "Couldn't delete the statement");
      setDeleting(null);
      return;
    }
    setDeleting(null);
    if (open?.statement.id === deleting.id) setOpen(null);
    setMessage("Statement deleted");
    void load();
  }

  if (bankAccounts.length === 0) {
    return <p className="text-sm text-black/50 dark:text-white/50">Add a bank or cash account under Ledger → Accounts first.</p>;
  }

  const currency = account?.currency ?? "";
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        <div className="space-y-1">
          <label className="text-sm font-medium">Bank or cash account</label>
          <select
            className="rounded-lg border border-black/10 dark:border-white/10 bg-transparent px-3 py-2 text-sm"
            value={accountId ?? ""}
            onChange={(e) => setAccountId(Number(e.target.value) || null)}
          >
            {bankAccounts.map((a) => (
              <option key={a.id} value={a.id} className={optionClass}>
                {a.name} ({a.currency})
              </option>
            ))}
          </select>
        </div>
        <span className="btn-glow inline-block">
          <button onClick={() => setImporting(true)} className="bg-accent text-ink btn-skew px-4 py-2 text-sm font-medium">
            + Import statement
          </button>
        </span>
      </div>
      {message && <p className="text-sm text-green-700 dark:text-green-400">{message}</p>}
      {error && <p className="text-sm text-red-600 dark:text-red-400">{error}</p>}

      <section>
        <SectionLabel>Statements</SectionLabel>
        {statements === null ? (
          <HudLoader label="Loading statements" />
        ) : statements.length === 0 ? (
          <p className="text-sm text-black/50 dark:text-white/50">No statements imported for this account yet.</p>
        ) : (
          <div className="space-y-2">
            {statements.map((s) => (
              <HudFrame key={s.id} corners="tl-br" className="flex flex-wrap items-center justify-between gap-3 bg-white dark:bg-neutral-900 border border-black/5 dark:border-white/10 rounded-xl p-3">
                <div className="min-w-0 text-sm">
                  <div className="font-medium">
                    {s.period_start} to {s.period_end}
                    <span className="ml-2 text-[10px] uppercase tracking-wide rounded-full px-2 py-0.5 bg-black/5 dark:bg-white/10">{s.status}</span>
                  </div>
                  <div className="text-xs text-black/50 dark:text-white/50">
                    {s.lines} lines · {s.matched} matched · in {formatMoney(s.money_in, currency)} · out {formatMoney(s.money_out, currency)}
                    {s.closing_balance !== null ? ` · closing ${formatMoney(s.closing_balance, currency)}` : ""} · {s.file_name} · by{" "}
                    {s.imported_by_username}
                  </div>
                </div>
                <div className="flex gap-3 shrink-0">
                  <button onClick={() => openStatement(s)} className="text-xs text-accent hover:underline">
                    Open
                  </button>
                  {s.status === "open" && (
                    <button onClick={() => setDeleting(s)} className="text-xs text-red-600 dark:text-red-400 hover:underline">
                      Delete
                    </button>
                  )}
                </div>
              </HudFrame>
            ))}
          </div>
        )}
      </section>

      {open && (
        <section>
          <SectionLabel>
            Statement {open.statement.period_start} to {open.statement.period_end}
          </SectionLabel>
          {open.reconciliation && (
            <div className="mb-3">
              <ReconciliationPanel
                key={`${open.statement.id}-${open.statement.status}-${open.statement.opening_balance}-${open.statement.closing_balance}`}
                statement={open.statement}
                view={open.reconciliation}
                currency={currency}
                accountName={account?.name ?? "the bank account"}
                canPost={canPost}
                onError={setError}
                onChanged={async (msg) => {
                  setError(null);
                  setMessage(msg);
                  await openStatement(open.statement);
                  void load();
                }}
              />
            </div>
          )}
          <div className="overflow-x-auto bg-white dark:bg-neutral-900 border border-black/5 dark:border-white/10 rounded-xl">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-[10px] font-mono uppercase tracking-wide text-black/40 dark:text-white/40 border-b border-black/5 dark:border-white/10">
                  <th className={`${cellClass} text-left`}>Date</th>
                  <th className={`${cellClass} text-left`}>Description</th>
                  <th className={`${cellClass} text-left`}>Reference</th>
                  <th className={`${cellClass} text-right`}>Amount</th>
                  <th className={`${cellClass} text-right`}>Balance</th>
                  <th className={`${cellClass} text-left`}>In the books</th>
                </tr>
              </thead>
              <tbody>
                {open.lines.map((l) => (
                  <tr key={l.id} className="border-b border-black/5 dark:border-white/10 last:border-0">
                    <td className={cellClass}>{l.date}</td>
                    <td className={`${cellClass} max-w-[18rem] truncate`}>{l.description}</td>
                    <td className={cellClass}>{l.reference}</td>
                    <td className={`${cellClass} text-right tabular-nums ${parseFloat(l.amount) < 0 ? "text-red-600 dark:text-red-400" : "text-green-700 dark:text-green-400"}`}>
                      {formatMoney(l.amount, currency)}
                    </td>
                    <td className={`${cellClass} text-right tabular-nums`}>{l.balance === null ? "—" : formatMoney(l.balance, currency)}</td>
                    <td className={`${cellClass} max-w-[22rem]`}>
                      {l.match ? (
                        <span className="flex items-center gap-2">
                          <span className="truncate text-green-700 dark:text-green-400" title={bookText(l.match)}>
                            ✓ {bookText(l.match)}
                          </span>
                          {open.statement.status === "open" && (
                            <button onClick={() => changeMatch(l, null)} disabled={working === l.id} className="text-xs text-accent hover:underline shrink-0 disabled:opacity-50">
                              Unmatch
                            </button>
                          )}
                        </span>
                      ) : l.matched_line_id ? (
                        <span className="text-xs text-amber-700 dark:text-amber-300">Matched to an entry that was since reversed</span>
                      ) : l.suggestion ? (
                        <span className="flex items-center gap-2">
                          <span className="truncate text-black/60 dark:text-white/60" title={bookText(l.suggestion)}>
                            Suggested: {bookText(l.suggestion)}
                          </span>
                          <button onClick={() => changeMatch(l, l.suggestion!.journalLineId)} disabled={working === l.id} className="text-xs text-green-700 dark:text-green-400 hover:underline shrink-0 disabled:opacity-50">
                            Confirm
                          </button>
                          {l.candidates.length > 1 && (
                            <button onClick={() => setChoosing(l)} className="text-xs text-accent hover:underline shrink-0">
                              Other…
                            </button>
                          )}
                        </span>
                      ) : l.candidates.length > 0 ? (
                        <span className="flex items-center gap-3">
                          <button onClick={() => setChoosing(l)} className="text-xs text-accent hover:underline">
                            Choose from {l.candidates.length} entr{l.candidates.length === 1 ? "y" : "ies"} with this amount
                          </button>
                          {canPost && open.statement.status === "open" && (
                            <button onClick={() => setEntryFor(l)} className="text-xs text-accent hover:underline shrink-0">
                              Create entry
                            </button>
                          )}
                        </span>
                      ) : (
                        <span className="flex items-center gap-3">
                          <span className="text-xs text-black/40 dark:text-white/40">Nothing in the books with this amount</span>
                          {canPost && open.statement.status === "open" && (
                            <button onClick={() => setEntryFor(l)} className="text-xs text-accent hover:underline shrink-0">
                              Create entry
                            </button>
                          )}
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      <AnimatePresence>
        {entryFor && open && (
          <EntryFromLineModal
            statementId={open.statement.id}
            line={entryFor}
            currency={currency}
            accountName={account?.name ?? "the bank account"}
            onClose={() => setEntryFor(null)}
            onDone={async (msg) => {
              setEntryFor(null);
              setMessage(msg);
              await openStatement(open.statement);
              void load();
            }}
          />
        )}
      </AnimatePresence>
      <AnimatePresence>
        {choosing && open && (
          <ModalShell onClose={() => setChoosing(null)}>
            <div className="flex items-center justify-between">
              <h2 className="font-heading font-semibold text-lg uppercase tracking-wide">Match a statement line</h2>
              <button type="button" onClick={() => setChoosing(null)} className="text-black/40 dark:text-white/40 hover:text-black/70 dark:hover:text-white/70">
                ✕
              </button>
            </div>
            <p className="text-sm text-black/60 dark:text-white/60">
              {choosing.date} · {choosing.description} · {formatMoney(choosing.amount, currency)}
            </p>
            <p className="text-xs text-black/50 dark:text-white/50">Entries in the books with the same amount, within 30 days, nearest first:</p>
            <ul className="space-y-1">
              {choosing.candidates.map((c) => (
                <li key={c.journalLineId} className="flex items-center justify-between gap-3 text-sm border-b border-black/5 dark:border-white/10 py-1.5">
                  <span className="min-w-0 truncate" title={bookText(c)}>
                    {bookText(c)}
                    <span className="text-xs text-black/40 dark:text-white/40"> · {c.days === 0 ? "same day" : `${c.days} day${c.days === 1 ? "" : "s"} apart`}</span>
                  </span>
                  <button onClick={() => changeMatch(choosing, c.journalLineId)} disabled={working === choosing.id} className="text-xs text-green-700 dark:text-green-400 hover:underline shrink-0 disabled:opacity-50">
                    Match
                  </button>
                </li>
              ))}
            </ul>
          </ModalShell>
        )}
      </AnimatePresence>
      <AnimatePresence>
        {importing && account && (
          <ImportModal
            account={account}
            onClose={() => setImporting(false)}
            onImported={(msg) => {
              setImporting(false);
              setMessage(msg);
              void load();
            }}
          />
        )}
      </AnimatePresence>
      <AnimatePresence>
        {deleting && (
          <ConfirmModal
            title="Delete this statement?"
            message={`The statement for ${deleting.period_start} to ${deleting.period_end} and its ${deleting.lines} lines will be removed. You can import the file again.`}
            confirmLabel="Delete"
            danger
            onConfirm={handleDelete}
            onCancel={() => setDeleting(null)}
          />
        )}
      </AnimatePresence>
    </div>
  );
}
