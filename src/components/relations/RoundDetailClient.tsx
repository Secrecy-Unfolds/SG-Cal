"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { AnimatePresence } from "motion/react";
import { Banknote, Target, TrendingUp, Users } from "lucide-react";
import PageHeader from "@/components/hud/PageHeader";
import StatTile from "@/components/hud/StatTile";
import ConfirmModal from "@/components/ConfirmModal";
import { useAppRouter } from "@/components/useAppRouter";
import RoundFormModal from "@/components/relations/RoundFormModal";
import { TargetBar, dateLabel } from "@/components/relations/RoundsList";
import {
  AddRoundInvestorModal,
  CommitModal,
  DeclineModal,
  LinkInvestmentModal,
  RoundEntryEditModal,
} from "@/components/relations/RoundEntryModals";
import { followUpDateLabel } from "@/components/relations/InteractionsCard";
import type { RoundEntryRow, RoundRow } from "@/lib/fundingRounds";
import {
  FOLLOW_UP_STATE_CLASS,
  MANUAL_STAGES,
  ROUND_STAGE_BADGE_CLASS,
  ROUND_STAGE_LABELS,
  ROUND_STATUS_BADGE_CLASS,
  ROUND_STATUS_LABELS,
  ROUND_TYPE_LABELS,
  followUpState,
  relationOrgHref,
  roundTotals,
  stakePct,
  groupedAmount,
  type RoundStage,
} from "@/lib/relationsDisplay";
import { INVESTMENT_TYPE_LABELS } from "@/lib/investorsDisplay";
import { formatMuscatDateOnly } from "@/lib/time";

type Dialog =
  | { kind: "edit-round" }
  | { kind: "delete-round" }
  | { kind: "add" }
  | { kind: "commit"; entry: RoundEntryRow }
  | { kind: "decline"; entry: RoundEntryRow }
  | { kind: "link"; entry: RoundEntryRow }
  | { kind: "unlink"; entry: RoundEntryRow }
  | { kind: "edit-entry"; entry: RoundEntryRow }
  | { kind: "remove"; entry: RoundEntryRow };

// One funding round (0.5.102): its target and valuation, and each
// investor's stage, amounts and investment.
export default function RoundDetailClient({
  round,
  entries,
  capTable,
  canEdit,
  today,
}: {
  round: RoundRow;
  entries: RoundEntryRow[];
  // 0.5.125: an equity round's issues on the cap table, and the invested
  // investors still waiting for shares.
  capTable: { issues: { happened_on: string; unit_price: string | null }[]; waiting: number } | null;
  canEdit: boolean;
  today: string;
}) {
  const router = useAppRouter();
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);

  const totals = roundTotals(round, entries);
  const target = Number(round.target_amount);
  const money = (v: number | string) => `${groupedAmount(v, round.currency)} ${round.currency}`;
  const existingOrgIds = useMemo(() => entries.map((e) => e.org_id), [entries]);
  const equity = round.round_type === "equity";
  const dates = [dateLabel(round.opens_on), dateLabel(round.closes_on)].filter(Boolean).join(" → ");

  function done(message: string, tone: "success" | "neutral" = "success") {
    setDialog(null);
    router.refresh(message, tone);
  }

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

  async function moveTo(entry: RoundEntryRow, stage: RoundStage) {
    if (stage === entry.stage) return;
    if (stage === "committed") return setDialog({ kind: "commit", entry });
    if (stage === "declined") return setDialog({ kind: "decline", entry });
    setBusyId(entry.id);
    const ok = await call(`/api/relations/round-investors/${entry.id}/stage`, "POST", { stage }, "Couldn't change the stage");
    setBusyId(null);
    if (ok) router.refresh(`${entry.investor_name}: ${ROUND_STAGE_LABELS[stage]}`);
  }

  return (
    <div>
      <Link href="/relations?tab=rounds" className="text-xs text-accent dark:text-blue-300 hover:underline">
        ← Funding rounds
      </Link>
      <PageHeader label="FUNDING ROUND" title={round.name} className="mt-2">
        {canEdit && (
          <div className="flex gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                setError(null);
                setDialog({ kind: "delete-round" });
              }}
              className="px-3 py-2 text-sm text-red-600 dark:text-red-400 hover:underline"
            >
              Delete
            </button>
            <span className="btn-glow inline-block">
              <button type="button" onClick={() => setDialog({ kind: "edit-round" })} className="bg-accent text-ink btn-skew px-4 py-2 text-sm font-medium">
                Edit
              </button>
            </span>
          </div>
        )}
      </PageHeader>

      <div className="flex flex-wrap items-center gap-2 mb-4 text-xs">
        <span className={`px-2 py-0.5 rounded-full ${ROUND_STATUS_BADGE_CLASS[round.status]}`}>{ROUND_STATUS_LABELS[round.status]}</span>
        <span className="text-black/60 dark:text-white/60">{ROUND_TYPE_LABELS[round.round_type]}</span>
        {dates && <span className="text-black/50 dark:text-white/50">· {dates}</span>}
      </div>
      {error && !dialog && <p className="text-sm text-red-600 dark:text-red-400 mb-3">{error}</p>}

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-3">
        <StatTile icon={Target} value={money(target)} label="Target" />
        <StatTile
          icon={Banknote}
          value={money(totals.committed)}
          label={`Committed · ${target > 0 ? Math.round((totals.committed / target) * 100) : 0}% of the target`}
        />
        <StatTile icon={TrendingUp} value={money(totals.pipeline)} label="Still in the pipeline (expected)" />
        <StatTile
          icon={Users}
          value={totals.investors}
          label={`Investors · ${totals.byStage.invested ?? 0} invested, ${totals.byStage.committed ?? 0} committed`}
        />
      </div>
      <TargetBar committed={totals.committed} target={target} />
      {equity && (round.pre_money_valuation || round.equity_offered_pct) && (
        <p className="text-xs text-black/60 dark:text-white/60 mt-2">
          {round.pre_money_valuation && <>Pre-money {money(round.pre_money_valuation)}</>}
          {totals.postMoney !== null && <> · post-money {money(totals.postMoney)} · the target buys {totals.impliedPct?.toFixed(2)}%</>}
          {round.equity_offered_pct && <> · offered: {Number(round.equity_offered_pct)}%</>}
        </p>
      )}
      {capTable && (capTable.issues.length > 0 || capTable.waiting > 0) && (
        <p className="text-xs mt-2">
          <span className="text-black/60 dark:text-white/60">Cap table: </span>
          {capTable.issues.length > 0 && <>shares issued {dateLabel(capTable.issues[0].happened_on)}</>}
          {capTable.issues.length > 0 && capTable.waiting > 0 && " · "}
          {capTable.waiting > 0 && (
            <span className="text-amber-700 dark:text-amber-300">
              {capTable.waiting} invested investor{capTable.waiting === 1 ? "" : "s"} waiting for shares
            </span>
          )}{" "}
          ·{" "}
          <Link href="/relations/cap-table" className="text-accent dark:text-blue-300 hover:underline">
            Open the cap table
          </Link>
        </p>
      )}
      {round.notes && <p className="text-sm whitespace-pre-wrap mt-3">{round.notes}</p>}

      <div className="flex items-center justify-between mt-6 mb-2">
        <h2 className="text-sm font-semibold uppercase tracking-wide">Investors ({entries.length})</h2>
        {canEdit && (
          <button type="button" onClick={() => setDialog({ kind: "add" })} className="text-sm text-accent dark:text-blue-300 hover:underline">
            + Add an investor
          </button>
        )}
      </div>
      <div className="rounded-2xl border border-black/5 dark:border-white/10 overflow-x-auto bg-white dark:bg-neutral-900">
        <table className="w-full text-sm">
          <thead className="text-left text-xs uppercase tracking-wide text-black/40 dark:text-white/40">
            <tr>
              <th className="px-4 py-3">Investor</th>
              <th className="px-4 py-3">Stage</th>
              <th className="px-4 py-3 text-right">Expected</th>
              <th className="px-4 py-3 text-right">Committed</th>
              <th className="px-4 py-3">Investment</th>
              <th className="px-4 py-3">Next follow-up</th>
              {canEdit && <th className="px-4 py-3" />}
            </tr>
          </thead>
          <tbody>
            {entries.length === 0 && (
              <tr>
                <td colSpan={canEdit ? 7 : 6} className="px-4 py-6 text-center text-black/50 dark:text-white/50">
                  No investors in this round yet.
                </td>
              </tr>
            )}
            {entries.map((e) => {
              const stake = equity ? stakePct(e.committed_amount, totals.postMoney) : null;
              const followState = e.next_follow_up_on ? followUpState(e.next_follow_up_on, false, today) : null;
              return (
                <tr key={e.id} className="border-t border-black/5 dark:border-white/10 align-top">
                  <td className="px-4 py-3">
                    <Link href={relationOrgHref("investor", e.org_id)} className="font-medium text-accent dark:text-blue-300 hover:underline">
                      {e.investor_name}
                    </Link>
                    <div className="text-xs text-black/40 dark:text-white/40">
                      {e.owner_name ?? "No owner"}
                      {e.last_contact_at && ` · last contact ${formatMuscatDateOnly(new Date(e.last_contact_at))}`}
                    </div>
                    {e.stage === "declined" && e.declined_reason && (
                      <div className="text-xs text-red-700/80 dark:text-red-300/80">{e.declined_reason}</div>
                    )}
                  </td>
                  <td className="px-4 py-3">
                    {canEdit && e.stage !== "invested" ? (
                      <select
                        aria-label={`Stage of ${e.investor_name}`}
                        value={e.stage}
                        disabled={busyId === e.id}
                        onChange={(ev) => moveTo(e, ev.target.value as RoundStage)}
                        className={`rounded-full px-2 py-0.5 text-xs border-0 ${ROUND_STAGE_BADGE_CLASS[e.stage]} disabled:opacity-50`}
                      >
                        {MANUAL_STAGES.map((s) => (
                          <option key={s} value={s}>
                            {ROUND_STAGE_LABELS[s]}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <span className={`px-2 py-0.5 rounded-full text-xs ${ROUND_STAGE_BADGE_CLASS[e.stage]}`}>{ROUND_STAGE_LABELS[e.stage]}</span>
                    )}
                  </td>
                  <td className="px-4 py-3 text-right tabular-nums whitespace-nowrap">{e.expected_amount ? groupedAmount(e.expected_amount, round.currency) : "—"}</td>
                  <td className="px-4 py-3 text-right tabular-nums whitespace-nowrap">
                    {e.committed_amount && (e.stage === "committed" || e.stage === "invested") ? groupedAmount(e.committed_amount, round.currency) : "—"}
                    {stake !== null && (e.stage === "committed" || e.stage === "invested") && (
                      <div className="text-xs text-black/40 dark:text-white/40">≈ {stake.toFixed(2)}%</div>
                    )}
                  </td>
                  <td className="px-4 py-3 whitespace-nowrap">
                    {e.investment ? (
                      <>
                        <span className="tabular-nums">
                          {groupedAmount(e.investment.amount, e.investment.currency)} {e.investment.currency}
                        </span>
                        <div className="text-xs text-black/40 dark:text-white/40">
                          {INVESTMENT_TYPE_LABELS[e.investment.investment_type]} · {dateLabel(e.investment.date)}
                          {canEdit && (
                            <button
                              type="button"
                              onClick={() => {
                                setError(null);
                                setDialog({ kind: "unlink", entry: e });
                              }}
                              className="ml-2 text-accent dark:text-blue-300 hover:underline"
                            >
                              Unlink
                            </button>
                          )}
                        </div>
                      </>
                    ) : e.stage === "committed" && canEdit ? (
                      <button type="button" onClick={() => setDialog({ kind: "link", entry: e })} className="text-xs text-accent dark:text-blue-300 hover:underline">
                        Link the investment…
                      </button>
                    ) : e.stage === "invested" ? (
                      <span className="text-xs text-red-700 dark:text-red-300">Deleted in Accounting</span>
                    ) : (
                      <span className="text-black/40 dark:text-white/40">—</span>
                    )}
                  </td>
                  <td className="px-4 py-3 whitespace-nowrap">
                    {e.next_follow_up_on && followState ? (
                      <span className={`px-2 py-0.5 rounded-full text-xs ${FOLLOW_UP_STATE_CLASS[followState]}`}>{followUpDateLabel(e.next_follow_up_on)}</span>
                    ) : (
                      <span className="text-black/40 dark:text-white/40">—</span>
                    )}
                  </td>
                  {canEdit && (
                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      <button type="button" onClick={() => setDialog({ kind: "edit-entry", entry: e })} className="text-xs text-accent hover:underline">
                        Edit
                      </button>
                      {!e.investment && (
                        <button
                          type="button"
                          onClick={() => {
                            setError(null);
                            setDialog({ kind: "remove", entry: e });
                          }}
                          className="ml-3 text-xs text-red-600 dark:text-red-400 hover:underline"
                        >
                          Remove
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

      <AnimatePresence>
        {dialog?.kind === "edit-round" && <RoundFormModal key="edit-round" round={round} onClose={() => setDialog(null)} onSaved={() => done("Round saved")} />}
        {dialog?.kind === "add" && (
          <AddRoundInvestorModal key="add" round={round} existingOrgIds={existingOrgIds} onClose={() => setDialog(null)} onSaved={() => done("Investor added")} />
        )}
        {dialog?.kind === "commit" && <CommitModal key="commit" entry={dialog.entry} onClose={() => setDialog(null)} onSaved={() => done("Committed: the accountant was told")} />}
        {dialog?.kind === "decline" && <DeclineModal key="decline" entry={dialog.entry} onClose={() => setDialog(null)} onSaved={() => done("Marked declined", "neutral")} />}
        {dialog?.kind === "link" && <LinkInvestmentModal key="link" entry={dialog.entry} onClose={() => setDialog(null)} onSaved={() => done("Linked: Invested")} />}
        {dialog?.kind === "edit-entry" && <RoundEntryEditModal key="edit-entry" entry={dialog.entry} onClose={() => setDialog(null)} onSaved={() => done("Saved")} />}
        {dialog?.kind === "delete-round" && (
          <ConfirmModal
            key="delete-round"
            title="Delete round"
            message={`Delete the ${round.name} round${entries.length > 0 ? ` and its ${entries.length} investor entr${entries.length === 1 ? "y" : "ies"}` : ""}? Refused once anyone has committed: set it Cancelled instead.`}
            confirmLabel="Delete"
            loading={working}
            error={error}
            onConfirm={async () => {
              if (await call(`/api/relations/rounds/${round.id}`, "DELETE", null, "Couldn't delete the round")) {
                setDialog(null);
                router.push("/relations?tab=rounds", "Round deleted", "neutral");
              }
            }}
            onCancel={() => setDialog(null)}
          />
        )}
        {dialog?.kind === "unlink" && (
          <ConfirmModal
            key="unlink"
            title="Unlink the investment"
            message={`Unlink ${dialog.entry.investor_name}'s investment from this round? It goes back to Committed; the investment stays in Accounting.`}
            confirmLabel="Unlink"
            loading={working}
            error={error}
            onConfirm={async () => {
              if (await call(`/api/relations/round-investors/${dialog.entry.id}/investment`, "DELETE", null, "Couldn't unlink it")) done("Unlinked", "neutral");
            }}
            onCancel={() => setDialog(null)}
          />
        )}
        {dialog?.kind === "remove" && (
          <ConfirmModal
            key="remove"
            title="Remove from the round"
            message={`Remove ${dialog.entry.investor_name} from the ${round.name} round? Their stage history here goes too; the investor stays in the Investors list.`}
            confirmLabel="Remove"
            loading={working}
            error={error}
            onConfirm={async () => {
              if (await call(`/api/relations/round-investors/${dialog.entry.id}`, "DELETE", null, "Couldn't remove them")) done("Removed from the round", "neutral");
            }}
            onCancel={() => setDialog(null)}
          />
        )}
      </AnimatePresence>
    </div>
  );
}
