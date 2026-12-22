import Link from "next/link";
import { HudFrame } from "@/components/hud/HudFrame";
import {
  CRM_BUDGET_WINDOW_DAYS,
  CRM_NEED_PRIORITY_BADGE,
  CRM_NEED_PRIORITY_LABELS,
  CRM_REPLACEMENT_YEARS,
  assetLabel,
  monthName,
  monthYearLabel,
  type CrmOfferAgenda,
} from "@/lib/crmProfileDisplay";

const SHOWN = 6;

function Column({ title, count, empty, children, more }: { title: string; count: number; empty: string; children: React.ReactNode; more: number }) {
  return (
    <div className="min-w-0">
      <h3 className="text-xs font-semibold uppercase tracking-wide text-black/60 dark:text-white/60 mb-2">
        {title} ({count})
      </h3>
      {count === 0 ? (
        <p className="text-sm text-black/50 dark:text-white/50">{empty}</p>
      ) : (
        <ul className="divide-y divide-black/5 dark:divide-white/10" role="list">
          {children}
        </ul>
      )}
      {more > 0 && <p className="text-xs text-black/50 dark:text-white/50 mt-2">And {more} more.</p>}
    </div>
  );
}

const customerLink = (id: number, name: string) => (
  <Link href={`/sales/customers/${id}`} className="font-medium text-accent dark:text-blue-300 hover:underline">
    {name}
  </Link>
);

// The Sales Dashboard's "what to offer and when" (0.5.120, Customer Relations
// item 8), from each customer's profile: budget windows coming up, assets due
// for replacement, and needs nothing answers yet. Worked out by
// lib/crmProfileDisplay.ts's crmOfferAgenda.
export default function CrmOfferAgendaPanel({ agenda }: { agenda: CrmOfferAgenda }) {
  const { budgetWindows, replacements, needs } = agenda;
  return (
    <HudFrame corners="tl-br" className="bg-white dark:bg-neutral-900 border border-black/5 dark:border-white/10 rounded-xl p-5">
      <div className="flex items-center justify-between gap-2 mb-3">
        <h2 className="text-sm font-semibold uppercase tracking-wide">What to offer and when</h2>
        <Link href="/sales?tab=customers" className="text-xs text-accent dark:text-blue-300 hover:underline">
          Customers →
        </Link>
      </div>
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <Column
          title={`Budget windows, next ${CRM_BUDGET_WINDOW_DAYS} days`}
          count={budgetWindows.length}
          empty="None coming up."
          more={budgetWindows.length - SHOWN}
        >
          {budgetWindows.slice(0, SHOWN).map((w) => (
            <li key={w.customer_id} className="py-2 flex items-start justify-between gap-3 text-sm">
              <div className="min-w-0">
                {customerLink(w.customer_id, w.customer_name)}
                <div className="text-xs text-black/50 dark:text-white/50">
                  {w.owner_name ?? "No owner"}
                  {w.budget_approval_month ? ` · approved in ${monthName(w.budget_approval_month)}` : ""}
                </div>
              </div>
              <div className="text-right shrink-0 text-xs">
                <div className={w.inProgress ? "text-red-700 dark:text-red-300 font-medium" : "text-amber-700 dark:text-amber-300"}>
                  {w.inProgress ? "Being prepared now" : `In ${w.daysUntil} day${w.daysUntil === 1 ? "" : "s"}`}
                </div>
                <div className="text-black/50 dark:text-white/50">{monthYearLabel(w.start)}</div>
              </div>
            </li>
          ))}
        </Column>

        <Column
          title={`Due for replacement, ${CRM_REPLACEMENT_YEARS} years`}
          count={replacements.length}
          empty="Nothing due."
          more={replacements.length - SHOWN}
        >
          {replacements.slice(0, SHOWN).map((a) => (
            <li key={a.id} className="py-2 flex items-start justify-between gap-3 text-sm">
              <div className="min-w-0">
                {customerLink(a.customer_id, a.customer_name)}
                <div className="text-xs text-black/70 dark:text-white/70">{assetLabel(a)}</div>
                {(a.maker || a.is_ours) && (
                  <div className="text-xs text-black/50 dark:text-white/50">
                    {a.maker}
                    {a.is_ours ? `${a.maker ? " · " : ""}ours` : ""}
                  </div>
                )}
              </div>
              <div className={`text-right shrink-0 text-xs tabular-nums ${a.overdue ? "text-red-700 dark:text-red-300 font-medium" : ""}`}>
                {a.replacement_year}
                {a.overdue ? " (overdue)" : ""}
              </div>
            </li>
          ))}
        </Column>

        <Column title="Needs nothing answers" count={needs.length} empty="Every need has a live opportunity." more={needs.length - SHOWN}>
          {needs.slice(0, SHOWN).map((n) => (
            <li key={n.id} className="py-2 text-sm">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className={`text-[10px] font-semibold uppercase tracking-wide rounded-full px-2 py-0.5 ${CRM_NEED_PRIORITY_BADGE[n.priority]}`}>
                  {CRM_NEED_PRIORITY_LABELS[n.priority]}
                </span>
                {customerLink(n.customer_id, n.customer_name)}
              </div>
              <div className="text-xs text-black/70 dark:text-white/70">{n.need}</div>
              {n.opportunity_name && <div className="text-xs text-black/50 dark:text-white/50">Lost: {n.opportunity_name}</div>}
            </li>
          ))}
        </Column>
      </div>
      <p className="text-xs text-black/50 dark:text-white/50 mt-3">
        From each customer&apos;s profile. A budget window is the month they prepare their budget requests; the account owner is emailed 8 weeks
        before it.
      </p>
    </HudFrame>
  );
}
