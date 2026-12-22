"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { AnimatePresence } from "motion/react";
import { ChartPie, Layers, UserRound, Users } from "lucide-react";
import PageHeader from "@/components/hud/PageHeader";
import StatTile from "@/components/hud/StatTile";
import ConfirmModal from "@/components/ConfirmModal";
import { useAppRouter } from "@/components/useAppRouter";
import {
  CAP_ENTRY_BUTTONS,
  CapClassFormModal,
  CapConvertibleFormModal,
  CapEntryModal,
  CapHolderFormModal,
  CapOpeningModal,
  CapRoundModal,
  unitsLabel,
  type CapEntryKind,
} from "@/components/relations/CapTableModals";
import type { CapClassRow, CapConvertibleRow, CapEventRow, CapHolderRow, CapRoundRow, CapState } from "@/lib/capTable";
import {
  CAP_BASIS_LABELS,
  CAP_CLASS_KIND_LABELS,
  CAP_EVENT_LABELS,
  CAP_HOLDER_KIND_LABELS,
  capTableRows,
  capTotals,
  classTotals,
  convertibleTermsLabel,
  dilutionHistory,
  entryChangeText,
  formatPct,
  formatShares,
  formatUnitPrice,
  fullyDilutedAfterEach,
  holdingsOf,
  pctOf,
} from "@/lib/capTableDisplay";
import { ROUND_STATUS_BADGE_CLASS, ROUND_STATUS_LABELS, groupedAmount, relationOrgHref } from "@/lib/relationsDisplay";
import { formatMuscatDateOnly } from "@/lib/time";

type Dialog =
  | { kind: "opening" }
  | { kind: "entry"; entry: CapEntryKind }
  | { kind: "round"; round: CapRoundRow; mode: "issue" | "whatif" }
  | { kind: "holder"; holder?: CapHolderRow }
  | { kind: "class"; cls?: CapClassRow }
  | { kind: "convertible"; convertible?: CapConvertibleRow }
  | { kind: "undo"; event: CapEventRow }
  | { kind: "delete-holder"; holder: CapHolderRow }
  | { kind: "delete-class"; cls: CapClassRow }
  | { kind: "delete-convertible"; convertible: CapConvertibleRow };

const card = "rounded-2xl border border-black/5 dark:border-white/10 overflow-x-auto bg-white dark:bg-neutral-900";
const th = "px-4 py-3";
const td = "px-4 py-3";
const link = "text-xs text-accent dark:text-blue-300 hover:underline";

function dateLabel(iso: string): string {
  return formatMuscatDateOnly(new Date(`${iso}T00:00:00Z`));
}

function SectionHead({ title, children }: { title: string; children?: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 mt-8 mb-2">
      <h2 className="text-sm font-semibold uppercase tracking-wide">{title}</h2>
      {children}
    </div>
  );
}

// The cap table (0.5.125, Investor & Government Relations item 12): who
// owns what, by class, through each funding round, with SAFEs and notes,
// and every entry that made it so.
export default function CapTableClient({
  state,
  investors,
  canEdit,
  today,
}: {
  state: CapState;
  investors: { id: number; name: string }[];
  canEdit: boolean;
  today: string;
}) {
  const router = useAppRouter();
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const basis = state.basis;
  const holdings = useMemo(() => holdingsOf(state.events.flatMap((e) => e.lines)), [state.events]);
  const totals = capTotals(holdings);
  const rows = capTableRows(holdings);
  const byClass = classTotals(holdings);
  const dilution = useMemo(() => dilutionHistory(state.events), [state.events]);
  const holderMap = useMemo(() => new Map(state.holders.map((h) => [h.id, h])), [state.holders]);
  const classMap = useMemo(() => new Map(state.classes.map((c) => [c.id, c])), [state.classes]);
  const started = state.events.length > 0;
  const latest = state.events[state.events.length - 1] ?? null;
  const fd = totals.fullyDiluted;
  const idle = state.holders.filter((h) => !rows.some((r) => r.holder_id === h.id) && h.kind !== "pool");
  const name = (id: number) => holderMap.get(id)?.name ?? "—";
  const shown = (units: number) => unitsLabel(units, fd, basis);

  // Each entry's fully diluted total once it was made, for the entries' %.
  const fdAfter = useMemo(() => fullyDilutedAfterEach(state.events), [state.events]);

  function done(message: string, tone: "success" | "neutral" = "success") {
    setDialog(null);
    router.refresh(message, tone);
  }

  async function remove(url: string, fallback: string, message: string) {
    setWorking(true);
    setError(null);
    try {
      const res = await fetch(url, { method: "DELETE" });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setError(data.error ?? fallback);
        return;
      }
      done(message, "neutral");
    } catch {
      setError("Network error — check your connection and try again.");
    } finally {
      setWorking(false);
    }
  }

  function open(d: Dialog) {
    setError(null);
    setDialog(d);
  }

  const holderCell = (id: number) => {
    const h = holderMap.get(id);
    if (!h) return "—";
    return (
      <>
        {h.org_id ? (
          <Link href={relationOrgHref("investor", h.org_id)} className="font-medium text-accent dark:text-blue-300 hover:underline">
            {h.name}
          </Link>
        ) : (
          <span className="font-medium">{h.name}</span>
        )}
        <div className="text-xs text-black/40 dark:text-white/40">
          {CAP_HOLDER_KIND_LABELS[h.kind]}
          {canEdit && h.kind !== "pool" && (
            <button type="button" onClick={() => open({ kind: "holder", holder: h })} className="ml-2 text-accent dark:text-blue-300 hover:underline">
              Edit
            </button>
          )}
        </div>
      </>
    );
  };

  const lineText = (e: CapEventRow) =>
    entryChangeText(e, fdAfter.get(e.id) ?? 0, name, (id) => classMap.get(id ?? 0)?.name ?? "shares", groupedAmount);

  return (
    <div>
      <PageHeader label="INVESTOR & GOVERNMENT RELATIONS" title="Cap table">
        {canEdit && !started && (
          <span className="btn-glow inline-block shrink-0">
            <button type="button" onClick={() => open({ kind: "opening" })} className="bg-accent text-ink btn-skew px-4 py-2 text-sm font-medium">
              Record the opening holdings
            </button>
          </span>
        )}
      </PageHeader>

      <div className="flex flex-wrap items-center gap-2 mb-4 text-xs">
        <span className="px-2 py-0.5 rounded-full bg-accent/15 text-accent dark:text-blue-300">{CAP_BASIS_LABELS[basis]}</span>
        <span className="text-black/50 dark:text-white/50">
          Each holding is the sum of its entries below. Only the latest entry can be undone.
        </span>
      </div>
      {error && !dialog && <p className="text-sm text-red-600 dark:text-red-400 mb-3">{error}</p>}

      {!started ? (
        <div className={`${card} p-6 text-sm text-black/60 dark:text-white/60`}>
          Nothing on the cap table yet. Start with the opening holdings: who holds what today, as each holder&apos;s % (percent-based) or
          number of shares (share-based), and the option pool if there is one.
          {!canEdit && " Someone who can edit Investor & Government Relations records them."}
        </div>
      ) : (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-3">
            <StatTile icon={Users} value={rows.filter((r) => holderMap.get(r.holder_id)?.kind !== "pool").length} label="Holders" />
            <StatTile
              icon={ChartPie}
              value={basis === "shares" ? formatShares(totals.issued) : formatPct(pctOf(totals.issued, fd))}
              label={basis === "shares" ? `Shares issued, of ${formatShares(fd)}` : "Issued, of fully diluted"}
            />
            <StatTile icon={UserRound} value={formatPct(pctOf(totals.options, fd))} label="Options granted, fully diluted" />
            <StatTile icon={Layers} value={formatPct(pctOf(totals.pool, fd))} label="Option pool not granted" />
          </div>
          {canEdit && (
            <div className="flex flex-wrap gap-2 mb-2">
              {CAP_ENTRY_BUTTONS.map((b) => (
                <button
                  key={b.kind}
                  type="button"
                  onClick={() => open({ kind: "entry", entry: b.kind })}
                  className="px-3 py-1.5 text-xs rounded-full border border-black/10 dark:border-white/15 hover:bg-black/[0.03] dark:hover:bg-white/5"
                >
                  {b.label}
                </button>
              ))}
              {basis === "percent" && (
                <button
                  type="button"
                  onClick={() => open({ kind: "entry", entry: "rebase" })}
                  className="px-3 py-1.5 text-xs rounded-full border border-accent/40 text-accent dark:text-blue-300 hover:bg-accent/10"
                >
                  Switch to shares…
                </button>
              )}
            </div>
          )}

          <SectionHead title="Ownership">
            {canEdit && (
              <button type="button" onClick={() => open({ kind: "holder" })} className="text-sm text-accent dark:text-blue-300 hover:underline">
                + Add a holder
              </button>
            )}
          </SectionHead>
          <div className={card}>
            <table className="w-full text-sm">
              <thead className="text-left text-xs uppercase tracking-wide text-black/40 dark:text-white/40">
                <tr>
                  <th className={th}>Holder</th>
                  <th className={th}>Holds</th>
                  <th className={`${th} text-right`}>Issued %</th>
                  <th className={`${th} text-right`}>Fully diluted</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.holder_id} className="border-t border-black/5 dark:border-white/10 align-top">
                    <td className={td}>{holderCell(r.holder_id)}</td>
                    <td className={`${td} text-xs`}>
                      {r.byClass.map((c) => (
                        <div key={c.class_id}>
                          {classMap.get(c.class_id)?.name ?? "Shares"}: {shown(c.units)}
                        </div>
                      ))}
                      {r.options > 0 && <div>Options: {shown(r.options)}</div>}
                      {r.pool > 0 && <div>Not granted: {shown(r.pool)}</div>}
                    </td>
                    <td className={`${td} text-right tabular-nums`}>{r.shares > 0 ? formatPct(r.issuedPct) : "—"}</td>
                    <td className={`${td} text-right tabular-nums`}>
                      <strong>{formatPct(r.fdPct)}</strong>
                      <div className="mt-1 h-1.5 rounded-full bg-black/5 dark:bg-white/10 overflow-hidden">
                        <div className="h-full bg-accent" style={{ width: `${Math.min(100, r.fdPct)}%` }} />
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="border-t border-black/10 dark:border-white/15 font-medium">
                  <td className={td}>Total</td>
                  <td className={`${td} text-xs`}>{basis === "shares" ? `${formatShares(fd)} fully diluted` : ""}</td>
                  <td className={`${td} text-right tabular-nums`}>100.000%</td>
                  <td className={`${td} text-right tabular-nums`}>100.000%</td>
                </tr>
              </tfoot>
            </table>
          </div>
        </>
      )}
      {idle.length > 0 && (
        <div className="mt-2 text-xs text-black/60 dark:text-white/60 flex flex-wrap gap-x-4 gap-y-1">
          <span>Holding nothing yet:</span>
          {idle.map((h) => (
            <span key={h.id}>
              {h.name}
              {canEdit && (
                <>
                  <button type="button" onClick={() => open({ kind: "holder", holder: h })} className="ml-1 text-accent dark:text-blue-300 hover:underline">
                    Edit
                  </button>
                  {!h.in_use && (
                    <button type="button" onClick={() => open({ kind: "delete-holder", holder: h })} className="ml-1 text-red-600 dark:text-red-400 hover:underline">
                      Delete
                    </button>
                  )}
                </>
              )}
            </span>
          ))}
        </div>
      )}

      <SectionHead title="Share classes">
        {canEdit && (
          <button type="button" onClick={() => open({ kind: "class" })} className="text-sm text-accent dark:text-blue-300 hover:underline">
            + Add a class
          </button>
        )}
      </SectionHead>
      <div className={card}>
        <table className="w-full text-sm">
          <thead className="text-left text-xs uppercase tracking-wide text-black/40 dark:text-white/40">
            <tr>
              <th className={th}>Class</th>
              <th className={th}>Liquidation preference</th>
              <th className={`${th} text-right`}>Issued %</th>
              <th className={`${th} text-right`}>Fully diluted</th>
              {canEdit && <th className={th} />}
            </tr>
          </thead>
          <tbody>
            {state.classes.map((c) => {
              const t = byClass.find((x) => x.class_id === c.id);
              return (
                <tr key={c.id} className="border-t border-black/5 dark:border-white/10 align-top">
                  <td className={td}>
                    <span className="font-medium">{c.name}</span>
                    <div className="text-xs text-black/40 dark:text-white/40">
                      {CAP_CLASS_KIND_LABELS[c.kind]}
                      {basis === "shares" && t && ` · ${formatShares(t.units)} shares`}
                    </div>
                    {c.notes && <div className="text-xs text-black/60 dark:text-white/60 whitespace-pre-wrap">{c.notes}</div>}
                  </td>
                  <td className={`${td} text-xs`}>
                    {c.kind === "preferred" ? `${Number(c.liquidation_multiple)}× ${c.participating ? "participating" : "non-participating"}` : "—"}
                  </td>
                  <td className={`${td} text-right tabular-nums`}>{t ? formatPct(t.issuedPct) : "—"}</td>
                  <td className={`${td} text-right tabular-nums`}>{t ? formatPct(t.fdPct) : "—"}</td>
                  {canEdit && (
                    <td className={`${td} text-right whitespace-nowrap`}>
                      <button type="button" onClick={() => open({ kind: "class", cls: c })} className={link}>
                        Edit
                      </button>
                      {!c.in_use && state.classes.length > 1 && (
                        <button type="button" onClick={() => open({ kind: "delete-class", cls: c })} className="ml-3 text-xs text-red-600 dark:text-red-400 hover:underline">
                          Delete
                        </button>
                      )}
                    </td>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <SectionHead title="Funding rounds" />
      <div className={card}>
        <table className="w-full text-sm">
          <thead className="text-left text-xs uppercase tracking-wide text-black/40 dark:text-white/40">
            <tr>
              <th className={th}>Round</th>
              <th className={th}>On the cap table</th>
              <th className={th} />
            </tr>
          </thead>
          <tbody>
            {state.rounds.length === 0 && (
              <tr>
                <td colSpan={3} className="px-4 py-6 text-center text-black/50 dark:text-white/50">
                  No equity rounds yet (Funding rounds tab).
                </td>
              </tr>
            )}
            {state.rounds.map((r) => {
              const waiting = r.entries.filter((e) => e.stage === "invested" && !e.issued).length;
              const tryable = r.entries.some((e) => !e.issued && e.stage !== "declined");
              const first = r.issues[0];
              return (
                <tr key={r.id} className="border-t border-black/5 dark:border-white/10 align-top">
                  <td className={td}>
                    <Link href={`/relations/rounds/${r.id}`} className="font-medium text-accent dark:text-blue-300 hover:underline">
                      {r.name}
                    </Link>
                    <div className="text-xs text-black/40 dark:text-white/40">
                      <span className={`px-1.5 py-0.5 rounded-full ${ROUND_STATUS_BADGE_CLASS[r.status]}`}>{ROUND_STATUS_LABELS[r.status]}</span>
                      {r.pre_money_valuation && ` · pre-money ${groupedAmount(r.pre_money_valuation, r.currency)} ${r.currency}`}
                    </div>
                  </td>
                  <td className={`${td} text-xs`}>
                    {first ? (
                      <div>
                        Issued {dateLabel(first.happened_on)}
                        {r.issues.length > 1 && ` (and ${r.issues.length - 1} more)`} at {formatUnitPrice(Number(first.unit_price))} {r.currency} per{" "}
                        {first.basis === "shares" ? "share" : "unit"}
                      </div>
                    ) : (
                      <div className="text-black/50 dark:text-white/50">Not yet</div>
                    )}
                    {waiting > 0 && (
                      <div className="text-amber-700 dark:text-amber-300">
                        {waiting} invested investor{waiting === 1 ? "" : "s"} waiting for shares
                      </div>
                    )}
                    {!first && !r.pre_money_valuation && <div className="text-black/50 dark:text-white/50">Needs its pre-money valuation first</div>}
                  </td>
                  <td className={`${td} text-right whitespace-nowrap`}>
                    {started && tryable && (r.status === "planned" || r.status === "open") && (
                      <button type="button" onClick={() => open({ kind: "round", round: r, mode: "whatif" })} className={link}>
                        What if…
                      </button>
                    )}
                    {started && canEdit && waiting > 0 && (
                      <button type="button" onClick={() => open({ kind: "round", round: r, mode: "issue" })} className={`ml-3 ${link}`}>
                        Issue shares…
                      </button>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {dilution.length > 0 && (
        <>
          <SectionHead title="Dilution by round" />
          <div className={card}>
            <table className="w-full text-sm">
              <thead className="text-left text-xs uppercase tracking-wide text-black/40 dark:text-white/40">
                <tr>
                  <th className={th}>Holder (fully diluted)</th>
                  {dilution.map((c, i) => (
                    <th key={i} className={`${th} text-right`}>
                      {c.kind === "opening"
                        ? "Opening"
                        : c.kind === "now"
                          ? "Now"
                          : state.events.find((e) => e.id === c.event_id)?.round_name ?? "Round"}
                      {c.happened_on && <div className="normal-case font-normal">{dateLabel(c.happened_on)}</div>}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {[...new Set(dilution.flatMap((c) => Object.keys(c.pct).map(Number)))]
                  .sort((a, b) => (dilution[dilution.length - 1].pct[b] ?? 0) - (dilution[dilution.length - 1].pct[a] ?? 0))
                  .map((id) => (
                    <tr key={id} className="border-t border-black/5 dark:border-white/10">
                      <td className={td}>{name(id)}</td>
                      {dilution.map((c, i) => (
                        <td key={i} className={`${td} text-right tabular-nums`}>
                          {c.pct[id] !== undefined ? formatPct(c.pct[id]) : "—"}
                        </td>
                      ))}
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      <SectionHead title="SAFEs and convertible notes">
        {canEdit && state.holders.some((h) => h.kind !== "pool") && (
          <button type="button" onClick={() => open({ kind: "convertible" })} className="text-sm text-accent dark:text-blue-300 hover:underline">
            + Add a SAFE or note
          </button>
        )}
      </SectionHead>
      <div className={card}>
        <table className="w-full text-sm">
          <thead className="text-left text-xs uppercase tracking-wide text-black/40 dark:text-white/40">
            <tr>
              <th className={th}>Holder</th>
              <th className={th}>Terms</th>
              <th className={`${th} text-right`}>Amount</th>
              <th className={th}>Status</th>
              {canEdit && <th className={th} />}
            </tr>
          </thead>
          <tbody>
            {state.convertibles.length === 0 && (
              <tr>
                <td colSpan={canEdit ? 5 : 4} className="px-4 py-6 text-center text-black/50 dark:text-white/50">
                  None. A SAFE or note converts into shares when a funding round&apos;s shares are issued with it picked.
                </td>
              </tr>
            )}
            {state.convertibles.map((c) => {
              const converted = c.converted_event_id !== null;
              return (
                <tr key={c.id} className="border-t border-black/5 dark:border-white/10 align-top">
                  <td className={td}>
                    <span className="font-medium">{c.holder_name}</span>
                    <div className="text-xs text-black/40 dark:text-white/40">
                      Signed {dateLabel(c.issued_on)}
                      {c.maturity_on && ` · matures ${dateLabel(c.maturity_on)}`}
                    </div>
                  </td>
                  <td className={`${td} text-xs`}>{convertibleTermsLabel(c, groupedAmount)}</td>
                  <td className={`${td} text-right tabular-nums whitespace-nowrap`}>
                    {groupedAmount(c.amount, c.currency)} {c.currency}
                  </td>
                  <td className={`${td} text-xs`}>
                    {converted ? (
                      <span className="px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-300">
                        Converted {c.converted_on ? dateLabel(c.converted_on) : ""}
                      </span>
                    ) : c.cancelled ? (
                      <span className="px-2 py-0.5 rounded-full bg-black/5 dark:bg-white/10">Cancelled</span>
                    ) : (
                      <span className="px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-700 dark:text-amber-300">Outstanding</span>
                    )}
                  </td>
                  {canEdit && (
                    <td className={`${td} text-right whitespace-nowrap`}>
                      {!converted && (
                        <>
                          <button type="button" onClick={() => open({ kind: "convertible", convertible: c })} className={link}>
                            Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => open({ kind: "delete-convertible", convertible: c })}
                            className="ml-3 text-xs text-red-600 dark:text-red-400 hover:underline"
                          >
                            Delete
                          </button>
                        </>
                      )}
                    </td>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {started && (
        <>
          <SectionHead title={`Entries (${state.events.length})`} />
          <div className={card}>
            <table className="w-full text-sm">
              <thead className="text-left text-xs uppercase tracking-wide text-black/40 dark:text-white/40">
                <tr>
                  <th className={th}>Date</th>
                  <th className={th}>Entry</th>
                  <th className={th}>What changed</th>
                  {canEdit && <th className={th} />}
                </tr>
              </thead>
              <tbody>
                {[...state.events].reverse().map((e) => (
                  <tr key={e.id} className="border-t border-black/5 dark:border-white/10 align-top">
                    <td className={`${td} whitespace-nowrap`}>{dateLabel(e.happened_on)}</td>
                    <td className={td}>
                      <span className="font-medium">{e.kind === "round" ? `${CAP_EVENT_LABELS.round}: ${e.round_name ?? ""}` : CAP_EVENT_LABELS[e.kind]}</span>
                      <div className="text-xs text-black/40 dark:text-white/40">
                        {e.created_by_name ?? "—"}
                        {e.unit_price && e.currency && ` · ${formatUnitPrice(Number(e.unit_price))} ${e.currency} per ${e.basis === "shares" ? "share" : "unit"}`}
                      </div>
                    </td>
                    <td className={`${td} text-xs`}>
                      {lineText(e)}
                      {e.note && <div className="text-black/50 dark:text-white/50 whitespace-pre-wrap">{e.note}</div>}
                    </td>
                    {canEdit && (
                      <td className={`${td} text-right whitespace-nowrap`}>
                        {latest?.id === e.id && (
                          <button type="button" onClick={() => open({ kind: "undo", event: e })} className="text-xs text-red-600 dark:text-red-400 hover:underline">
                            Undo
                          </button>
                        )}
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      <AnimatePresence>
        {dialog?.kind === "opening" && (
          <CapOpeningModal key="opening" state={state} today={today} onClose={() => setDialog(null)} onSaved={() => done("Opening holdings recorded")} />
        )}
        {dialog?.kind === "entry" && (
          <CapEntryModal
            key={`entry-${dialog.entry}`}
            kind={dialog.entry}
            state={state}
            holdings={holdings}
            today={today}
            onClose={() => setDialog(null)}
            onSaved={() => done(dialog.entry === "rebase" ? "The cap table is now in shares" : "Recorded")}
          />
        )}
        {dialog?.kind === "round" && (
          <CapRoundModal
            key={`round-${dialog.round.id}-${dialog.mode}`}
            round={dialog.round}
            mode={dialog.mode}
            state={state}
            holdings={holdings}
            today={today}
            onClose={() => setDialog(null)}
            onSaved={() => done(`${dialog.round.name}: shares issued`)}
          />
        )}
        {dialog?.kind === "holder" && (
          <CapHolderFormModal
            key="holder"
            holder={dialog.holder}
            holders={state.holders}
            investors={investors}
            onClose={() => setDialog(null)}
            onSaved={() => done(dialog.holder ? "Holder saved" : "Holder added")}
          />
        )}
        {dialog?.kind === "class" && (
          <CapClassFormModal key="class" cls={dialog.cls} onClose={() => setDialog(null)} onSaved={() => done(dialog.cls ? "Class saved" : "Class added")} />
        )}
        {dialog?.kind === "convertible" && (
          <CapConvertibleFormModal
            key="convertible"
            convertible={dialog.convertible}
            holders={state.holders}
            today={today}
            onClose={() => setDialog(null)}
            onSaved={() => done(dialog.convertible ? "Saved" : "Added")}
          />
        )}
        {dialog?.kind === "undo" && (
          <ConfirmModal
            key="undo"
            title="Undo the latest entry"
            message={`Undo "${dialog.event.kind === "round" ? `${CAP_EVENT_LABELS.round}: ${dialog.event.round_name ?? ""}` : CAP_EVENT_LABELS[dialog.event.kind]}" of ${dateLabel(dialog.event.happened_on)}? Every holding goes back to what it was before it${
              dialog.event.kind === "round" ? "; the round's investors wait for shares again and any SAFE or note it converted is outstanding again" : ""
            }${dialog.event.kind === "rebase" ? "; the cap table is percent-based again" : ""}.`}
            confirmLabel="Undo"
            loading={working}
            error={error}
            onConfirm={() => remove(`/api/relations/cap-table/events/${dialog.event.id}`, "Couldn't undo it", "Entry undone")}
            onCancel={() => setDialog(null)}
          />
        )}
        {dialog?.kind === "delete-holder" && (
          <ConfirmModal
            key="delete-holder"
            title="Delete holder"
            message={`Delete ${dialog.holder.name} from the cap table's holders? They hold nothing.`}
            confirmLabel="Delete"
            loading={working}
            error={error}
            onConfirm={() => remove(`/api/relations/cap-table/holders/${dialog.holder.id}`, "Couldn't delete the holder", "Holder deleted")}
            onCancel={() => setDialog(null)}
          />
        )}
        {dialog?.kind === "delete-class" && (
          <ConfirmModal
            key="delete-class"
            title="Delete class"
            message={`Delete the ${dialog.cls.name} class? No shares are in it.`}
            confirmLabel="Delete"
            loading={working}
            error={error}
            onConfirm={() => remove(`/api/relations/cap-table/classes/${dialog.cls.id}`, "Couldn't delete the class", "Class deleted")}
            onCancel={() => setDialog(null)}
          />
        )}
        {dialog?.kind === "delete-convertible" && (
          <ConfirmModal
            key="delete-convertible"
            title="Delete SAFE or note"
            message={`Delete ${dialog.convertible.holder_name}'s ${groupedAmount(dialog.convertible.amount, dialog.convertible.currency)} ${dialog.convertible.currency} ${
              dialog.convertible.kind === "safe" ? "SAFE" : "note"
            }? To keep it on record without it converting, edit it and tick Cancelled instead.`}
            confirmLabel="Delete"
            loading={working}
            error={error}
            onConfirm={() => remove(`/api/relations/cap-table/convertibles/${dialog.convertible.id}`, "Couldn't delete it", "Deleted")}
            onCancel={() => setDialog(null)}
          />
        )}
      </AnimatePresence>
    </div>
  );
}
