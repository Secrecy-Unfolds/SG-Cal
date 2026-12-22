"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { AnimatePresence } from "motion/react";
import PageHeader from "@/components/hud/PageHeader";
import { HudFrame } from "@/components/hud/HudFrame";
import { useAppRouter } from "@/components/useAppRouter";
import CrmEventFormModal from "@/components/sales/CrmEventFormModal";
import type { CrmOwnerOption } from "@/lib/crm";
import type { CrmEventWithResults } from "@/lib/crmEvents";
import { CRM_EVENT_KIND_LABELS, eventTiming } from "@/lib/crmEventsDisplay";
import { formatDateOnly, formatMoney } from "@/lib/procurementDisplay";

const DASH = <span className="text-black/40 dark:text-white/40">—</span>;

function moneyLines(m: Record<string, number>): React.ReactNode {
  const entries = Object.entries(m).sort(([a], [b]) => a.localeCompare(b));
  if (entries.length === 0) return DASH;
  return entries.map(([cur, v]) => <div key={cur}>{formatMoney(v, cur)}</div>);
}

// "17 Feb 2027 to 21 Feb 2027", or one date.
export function eventDates(startsOn: string, endsOn: string): string {
  return startsOn === endsOn ? formatDateOnly(startsOn) : `${formatDateOnly(startsOn)} to ${formatDateOnly(endsOn)}`;
}

type Filter = "all" | "upcoming" | "past";

// Sales → Events (0.5.121, Customer Relations item 10): exhibitions,
// conferences, demo days and campaigns, with each one's results.
export default function CrmEventsList({
  events,
  staff,
  today,
  canEdit,
  myId,
}: {
  events: CrmEventWithResults[];
  staff: CrmOwnerOption[];
  today: string;
  canEdit: boolean;
  myId: number;
}) {
  const router = useAppRouter();
  const [creating, setCreating] = useState(false);
  const [filter, setFilter] = useState<Filter>("all");

  const counts = useMemo(() => {
    const past = events.filter((e) => eventTiming(e.starts_on, e.ends_on, today) === "past").length;
    return { all: events.length, upcoming: events.length - past, past };
  }, [events, today]);
  const shown = events.filter((e) => {
    if (filter === "all") return true;
    const past = eventTiming(e.starts_on, e.ends_on, today) === "past";
    return filter === "past" ? past : !past;
  });

  return (
    <div>
      <PageHeader label="SALES" title={`Events (${events.length})`}>
        <Link href="/sales/dashboard" className="text-xs text-accent dark:text-blue-300 hover:underline shrink-0">
          Dashboard →
        </Link>
        {canEdit && (
          <span className="btn-glow inline-block shrink-0">
            <button onClick={() => setCreating(true)} className="bg-accent text-ink btn-skew px-4 py-2 text-sm font-medium">
              + New event
            </button>
          </span>
        )}
      </PageHeader>

      <div className="flex flex-wrap gap-2 mb-3">
        {(["all", "upcoming", "past"] as const).map((f) => (
          <button
            key={f}
            type="button"
            onClick={() => setFilter(f)}
            aria-pressed={filter === f}
            className={`px-3 py-1 rounded-full text-xs border transition-colors ${
              filter === f
                ? "border-accent bg-accent/10 text-accent"
                : "border-black/10 dark:border-white/10 text-black/60 dark:text-white/60 hover:bg-black/[0.03] dark:hover:bg-white/5"
            }`}
          >
            {f === "all" ? "All" : f === "upcoming" ? "Upcoming and on now" : "Past"} {counts[f]}
          </button>
        ))}
      </div>

      <HudFrame corners="tl-br" className="bg-white dark:bg-neutral-900 border border-black/5 dark:border-white/10 rounded-xl overflow-hidden">
        {shown.length === 0 ? (
          <p className="p-5 text-sm text-black/50 dark:text-white/50">
            {events.length === 0 ? "No events yet. Add the exhibitions, conferences and campaigns you go to or run." : "None here."}
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs uppercase tracking-wide text-black/40 dark:text-white/40 border-b border-black/5 dark:border-white/10">
                  <th className="px-4 py-3 font-medium">Event</th>
                  <th className="px-4 py-3 font-medium">When</th>
                  <th className="px-4 py-3 font-medium text-right">Leads</th>
                  <th className="px-4 py-3 font-medium text-right">Opportunities</th>
                  <th className="px-4 py-3 font-medium text-right">Won</th>
                  <th className="px-4 py-3 font-medium text-right">Cost per lead</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-black/5 dark:divide-white/10">
                {shown.map((e) => {
                  const timing = eventTiming(e.starts_on, e.ends_on, today);
                  const r = e.results;
                  return (
                    <tr key={e.id} className="align-top">
                      <td className="px-4 py-3">
                        <Link href={`/sales/events/${e.id}`} className="font-medium text-accent dark:text-blue-300 hover:underline">
                          {e.name}
                        </Link>
                        <div className="text-xs text-black/50 dark:text-white/50">
                          {CRM_EVENT_KIND_LABELS[e.kind]}
                          {e.location ? ` · ${e.location}` : ""}
                        </div>
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        {eventDates(e.starts_on, e.ends_on)}
                        {timing === "now" && (
                          <span className="ml-1.5 text-[10px] font-semibold uppercase tracking-wide rounded-full px-2 py-0.5 bg-green-500/15 text-green-700 dark:text-green-300">
                            On now
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums">
                        {r.leads}
                        {r.leads > 0 && (
                          <div className="text-xs text-black/50 dark:text-white/50">
                            {r.byStatus.converted} converted
                            {r.byStatus.new > 0 && <span className="text-amber-700 dark:text-amber-300"> · {r.byStatus.new} new</span>}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums">
                        {r.opportunities}
                        <div className="text-xs text-black/50 dark:text-white/50">{moneyLines(r.pipeline)}</div>
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums">{r.won > 0 ? moneyLines(r.wonValue) : DASH}</td>
                      <td className="px-4 py-3 text-right tabular-nums">
                        {r.costPerLead !== null ? formatMoney(r.costPerLead, e.currency) : DASH}
                        {e.cost !== null && <div className="text-xs text-black/50 dark:text-white/50">of {formatMoney(e.cost, e.currency)}</div>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </HudFrame>

      <AnimatePresence>
        {creating && (
          <CrmEventFormModal
            staff={staff}
            myId={myId}
            onClose={() => setCreating(false)}
            onSaved={(id, calendarFailed) => {
              setCreating(false);
              router.push(
                `/sales/events/${id}`,
                calendarFailed ? "Event saved, but it couldn't be put on the Calendar" : "Event saved",
                calendarFailed ? "neutral" : undefined
              );
            }}
          />
        )}
      </AnimatePresence>
    </div>
  );
}
