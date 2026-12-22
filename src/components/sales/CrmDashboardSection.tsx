import Link from "next/link";
import { AlarmClock, Briefcase, TrendingUp, Trophy } from "lucide-react";
import StatTile from "@/components/hud/StatTile";
import { HudFrame } from "@/components/hud/HudFrame";
import { CRM_STAGE_LABELS } from "@/lib/crmDisplay";
import type { CrmDashboardFigures, CrmMoney } from "@/lib/crmDashboard";
import type { CrmFollowUpRow } from "@/lib/crmActivities";
import { formatGroupedAmount } from "@/lib/moneyPrecision";
import { formatMuscat, formatMuscatDateOnly } from "@/lib/time";
import CrmOfferAgendaPanel from "@/components/sales/CrmOfferAgendaPanel";
import type { CrmOfferAgenda } from "@/lib/crmProfileDisplay";
import type { CommissionMoney, PartnerDashboardFigures } from "@/lib/crmPartnersDisplay";

// Several currencies are listed side by side (or one per line), never added
// together.
function moneyList(m: CrmMoney, which: "value" | "weighted"): string[] {
  return Object.entries(m)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([cur, t]) => `${formatGroupedAmount(t[which], cur)} ${cur}`);
}

function valueLine(m: CrmMoney, which: "value" | "weighted"): string {
  const list = moneyList(m, which);
  return list.length === 0 ? "—" : list.join(" · ");
}

function totalsList(t: Record<string, number>): string[] {
  return Object.entries(t)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([cur, v]) => `${formatGroupedAmount(v, cur)} ${cur}`);
}

function dueLabel(iso: string): string {
  return formatMuscatDateOnly(new Date(`${iso}T00:00:00+04:00`));
}

// With the year: "17 Dec 2025".
function sinceLabel(iso: string): string {
  return formatMuscat(new Date(`${iso}T00:00:00+04:00`), { day: "numeric", month: "short", year: "numeric" });
}

function Panel({
  title,
  action,
  note,
  className = "",
  children,
}: {
  title: string;
  action?: React.ReactNode;
  note?: string;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <HudFrame corners="tl-br" className={`bg-white dark:bg-neutral-900 border border-black/5 dark:border-white/10 rounded-xl p-5 ${className}`}>
      <div className="flex items-center justify-between gap-2 mb-3">
        <h2 className="text-sm font-semibold uppercase tracking-wide">{title}</h2>
        {action}
      </div>
      {children}
      {note && <p className="text-xs text-black/50 dark:text-white/50 mt-3">{note}</p>}
    </HudFrame>
  );
}

// One row per bucket, as a small table: the label, a single-hue bar (thin,
// rounded at its end, on its own track), then the figures in text ink, one
// currency per line, so it reads as a table too. Hover a row for the same.
type BarRow = { key: string; label: string; size: number; cells: string[][]; muted?: boolean };

function Lines({ list }: { list: string[] }) {
  if (list.length === 0) return <span className="text-black/30 dark:text-white/30">—</span>;
  return (
    <>
      {list.map((l) => (
        <div key={l}>{l}</div>
      ))}
    </>
  );
}

function BarTable({ headers, rows }: { headers: string[]; rows: BarRow[] }) {
  const max = Math.max(0, ...rows.map((r) => r.size));
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead className="text-left text-xs uppercase tracking-wide text-black/40 dark:text-white/40">
          <tr>
            <th className="py-1.5 pr-3 font-medium" />
            <th className="py-1.5 px-2 font-medium w-[22%]" />
            {headers.map((h) => (
              <th key={h} className="py-1.5 pl-3 font-medium text-right whitespace-nowrap">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr
              key={r.key}
              className={`border-t border-black/5 dark:border-white/10 align-top ${r.muted ? "text-black/40 dark:text-white/40" : ""}`}
              title={`${r.label}: ${headers.map((h, i) => `${h} ${r.cells[i].join(", ") || "—"}`).join("; ")}`}
            >
              <td className="py-1.5 pr-3 whitespace-nowrap text-black/60 dark:text-white/60">{r.label}</td>
              <td className="py-1.5 px-2 align-middle">
                <span
                  className="block h-2.5 rounded-r-[4px] bg-emerald-500"
                  style={{ width: r.size <= 0 || max <= 0 ? 0 : `max(4px, ${(r.size / max) * 100}%)` }}
                  aria-hidden
                />
              </td>
              {r.cells.map((c, i) => (
                <td key={headers[i]} className="py-1.5 pl-3 text-right tabular-nums whitespace-nowrap">
                  <Lines list={c} />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// Customer Relations on the Sales Dashboard (0.5.118, item 6): the open
// pipeline, the weighted forecast, the win rate and overdue follow-ups, with
// the pipeline by stage, the forecast by expected close month and the deals
// per owner. Everything links through to where it's worked on.
// 0.5.120: `agenda`, what to offer and when (from the customers' profiles).
// 0.5.124: `partners`, the partners' commission.
export default function CrmDashboardSection({
  figures,
  agenda,
  partners,
}: {
  figures: CrmDashboardFigures<CrmFollowUpRow>;
  agenda: CrmOfferAgenda;
  partners: PartnerDashboardFigures;
}) {
  const { open, win, mainCurrency } = figures;
  const weightedMain = open.money[mainCurrency]?.weighted ?? 0;
  const overdue = figures.overdueFollowUps;

  return (
    <section className="mb-8">
      <h2 className="text-xs font-semibold uppercase tracking-wider text-black/50 dark:text-white/50 mb-3">Customer relations</h2>
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3 mb-3">
        <StatTile icon={Briefcase} value={open.count} label="Open deals" />
        <StatTile icon={TrendingUp} value={`${formatGroupedAmount(weightedMain, mainCurrency)} ${mainCurrency}`} label="Weighted forecast" />
        <StatTile icon={Trophy} value={win.rate === null ? "—" : `${win.rate}%`} label={win.rate === null ? "Win rate, 12 months · none closed" : `Win rate, 12 months · ${win.won} of ${win.won + win.lost} won`} />
        <StatTile icon={AlarmClock} value={overdue.length} label={`Overdue follow-ups · ${figures.dueToday} due today`} />
      </div>
      <p className="text-xs text-black/60 dark:text-white/60 mb-5">
        Open deals worth {valueLine(open.money, "value")}; weighted (value × probability) {valueLine(open.money, "weighted")}
. Won since {sinceLabel(win.since)}: {win.won} worth {totalsList(win.wonValue).join(" · ") || "—"}, and {win.lost} lost.
      </p>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4 mb-4">
        <Panel
          title="Pipeline by stage"
          action={
            <Link href="/sales?tab=pipeline" className="text-xs text-accent dark:text-blue-300 hover:underline">
              Pipeline →
            </Link>
          }
          note="On hold is paused: it isn't in the open deals or the forecast."
        >
          <BarTable
            headers={["Deals", "Value", "Weighted"]}
            rows={figures.byStage.map((s) => ({
              key: s.stage,
              label: CRM_STAGE_LABELS[s.stage],
              size: s.count,
              cells: [[String(s.count)], moneyList(s.money, "value"), moneyList(s.money, "weighted")],
              muted: s.count === 0,
            }))}
          />
        </Panel>

        <Panel
          title="Weighted forecast by expected close"
          note={`Open deals only. The bars are the weighted value in ${mainCurrency}; other currencies are listed beside them, never added.`}
        >
          <BarTable
            headers={["Deals", "Weighted", "Value"]}
            rows={figures.forecast.map((b) => ({
              key: b.key,
              label: b.label,
              size: b.money[mainCurrency]?.weighted ?? 0,
              cells: [[String(b.count)], moneyList(b.money, "weighted"), moneyList(b.money, "value")],
              muted: b.count === 0,
            }))}
          />
        </Panel>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
        <Panel className="xl:col-span-2" title="Deals per owner" note={`Won: closed since ${sinceLabel(win.since)}.`}>
          {figures.owners.length === 0 ? (
            <p className="text-sm text-black/50 dark:text-white/50">No open or recently won deals yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="text-left text-xs uppercase tracking-wide text-black/40 dark:text-white/40">
                  <tr>
                    <th className="py-2 pr-3">Owner</th>
                    <th className="py-2 px-3 text-right">Open</th>
                    <th className="py-2 px-3 text-right">Open value</th>
                    <th className="py-2 px-3 text-right">Weighted</th>
                    <th className="py-2 px-3 text-right">Won</th>
                    <th className="py-2 pl-3 text-right">Won value</th>
                  </tr>
                </thead>
                <tbody>
                  {figures.owners.map((o) => (
                    <tr key={o.ownerId ?? "none"} className="border-t border-black/5 dark:border-white/10 align-top">
                      <td className={`py-2 pr-3 ${o.ownerId === null ? "text-black/50 dark:text-white/50" : ""}`}>{o.name}</td>
                      <td className="py-2 px-3 text-right tabular-nums">{o.open}</td>
                      <td className="py-2 px-3 text-right tabular-nums whitespace-nowrap">
                        <Lines list={moneyList(o.openMoney, "value")} />
                      </td>
                      <td className="py-2 px-3 text-right tabular-nums whitespace-nowrap">
                        <Lines list={moneyList(o.openMoney, "weighted")} />
                      </td>
                      <td className="py-2 px-3 text-right tabular-nums">{o.won}</td>
                      <td className="py-2 pl-3 text-right tabular-nums whitespace-nowrap">
                        <Lines list={totalsList(o.wonMoney)} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Panel>

        <Panel
          title={`Overdue follow-ups (${overdue.length})`}
          action={
            <Link href="/sales?tab=followups" className="text-xs text-accent dark:text-blue-300 hover:underline">
              Follow-ups →
            </Link>
          }
        >
          {overdue.length === 0 ? (
            <p className="text-sm text-black/50 dark:text-white/50">Nothing overdue.</p>
          ) : (
            <ul className="divide-y divide-black/5 dark:divide-white/10" role="list">
              {overdue.slice(0, 8).map((f) => (
                <li key={f.id} className="py-2 flex items-start justify-between gap-3 text-sm">
                  <div className="min-w-0">
                    <Link href={`/sales/customers/${f.customer_id}`} className="font-medium text-accent dark:text-blue-300 hover:underline">
                      {f.customer_name}
                    </Link>
                    {f.opportunity_name && <span className="text-black/50 dark:text-white/50"> · {f.opportunity_name}</span>}
                    <div className="text-black/70 dark:text-white/70 truncate">{f.next_step || f.subject}</div>
                  </div>
                  <div className="text-right shrink-0 text-xs">
                    <div className="text-red-700 dark:text-red-300">Due {dueLabel(f.follow_up_on)}</div>
                    <div className="text-black/50 dark:text-white/50">{f.for_name ?? "—"}</div>
                  </div>
                </li>
              ))}
            </ul>
          )}
          {overdue.length > 8 && <p className="text-xs text-black/50 dark:text-white/50 mt-2">And {overdue.length - 8} more on the Follow-ups tab.</p>}
        </Panel>
      </div>

      <div className="mt-4">
        <CrmOfferAgendaPanel agenda={agenda} />
      </div>

      {(partners.partners > 0 || partners.summary.expected.count > 0) && (
        <div className="mt-4">
          <PartnerCommissionPanel figures={partners} />
        </div>
      )}
    </section>
  );
}

// The partners' commission (0.5.124, Customer Relations item 11): what's to
// approve and to pay, what's expected on open deals and what was paid in 12
// months, with agreements ending soon and due diligence waiting.
function PartnerCommissionPanel({ figures }: { figures: PartnerDashboardFigures }) {
  const { summary } = figures;
  const cell = (title: string, n: number, m: CommissionMoney, note: string) => (
    <div>
      <div className="text-xs uppercase tracking-wide text-black/50 dark:text-white/50">
        {title} ({n})
      </div>
      <div className="text-sm font-semibold tabular-nums mt-1">
        <Lines list={totalsList(m)} />
      </div>
      <div className="text-xs text-black/40 dark:text-white/40 mt-0.5">{note}</div>
    </div>
  );
  const notes = [
    figures.ending > 0 ? `${figures.ending} agreement${figures.ending === 1 ? "" : "s"} ending within 60 days` : null,
    figures.ddPending > 0 ? `${figures.ddPending} partner${figures.ddPending === 1 ? "" : "s"} waiting for a due-diligence decision` : null,
  ].filter(Boolean);
  return (
    <Panel
      title="Partner commission"
      action={
        <Link href="/sales?tab=partners" className="text-xs text-accent dark:text-blue-300 hover:underline">
          Partners →
        </Link>
      }
      note={notes.length > 0 ? `${notes.join(" · ")}.` : undefined}
    >
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {cell("To approve", summary.toApprove.count, summary.toApprove.money, summary.toApprove.due > 0 ? `${summary.toApprove.due} with the customer paid` : "Earned on Won deals")}
        {cell("Approved, to pay", summary.toPay.count, summary.toPay.money, "Waiting for Accounting")}
        {cell("Expected", summary.expected.count, summary.expected.money, "On open deals, if won")}
        {cell("Paid, 12 months", summary.paidSince.count, summary.paidSince.money, `Since ${sinceLabel(figures.since)}`)}
      </div>
    </Panel>
  );
}
