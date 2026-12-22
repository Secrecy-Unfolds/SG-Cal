"use client";

import { useState } from "react";
import Link from "next/link";
import { AnimatePresence } from "motion/react";
import { Briefcase, Coins, Trophy, UserCheck, Users } from "lucide-react";
import PageHeader from "@/components/hud/PageHeader";
import { HudFrame } from "@/components/hud/HudFrame";
import StatTile from "@/components/hud/StatTile";
import ConfirmModal from "@/components/ConfirmModal";
import ImportButton from "@/components/imports/ImportButton";
import { useAppRouter } from "@/components/useAppRouter";
import CrmEventFormModal from "@/components/sales/CrmEventFormModal";
import CrmLeadFormModal from "@/components/sales/CrmLeadFormModal";
import CrmLeadConvertModal from "@/components/sales/CrmLeadConvertModal";
import { eventDates } from "@/components/sales/CrmEventsList";
import type { CrmOwnerOption } from "@/lib/crm";
import type { CrmEventWithResults, CrmLeadRow } from "@/lib/crmEvents";
import {
  CRM_EVENT_KIND_LABELS,
  CRM_LEAD_STATUS_BADGE,
  CRM_LEAD_STATUS_LABELS,
  eventTiming,
  leadFollowUpDueOn,
  type CrmLeadStatus,
} from "@/lib/crmEventsDisplay";
import { formatDateOnly, formatMoney } from "@/lib/procurementDisplay";

const DASH = <span className="text-black/40 dark:text-white/40">—</span>;

function moneyText(m: Record<string, number>): string {
  const entries = Object.entries(m).sort(([a], [b]) => a.localeCompare(b));
  return entries.length === 0 ? "—" : entries.map(([cur, v]) => formatMoney(v, cur)).join(" · ");
}

// One exhibition, conference, demo day or campaign (0.5.121, Customer
// Relations item 10): its details and team, its results, and the leads met
// there, each followed up, converted or discarded.
export default function CrmEventDetailClient({
  event,
  leads,
  staff,
  customers,
  today,
  canEdit,
  myId,
}: {
  event: CrmEventWithResults;
  leads: CrmLeadRow[];
  staff: CrmOwnerOption[];
  customers: { id: number; name: string }[];
  today: string;
  canEdit: boolean;
  myId: number;
}) {
  const router = useAppRouter();
  const [editing, setEditing] = useState(false);
  const [deletingEvent, setDeletingEvent] = useState(false);
  const [leadForm, setLeadForm] = useState<CrmLeadRow | "new" | null>(null);
  const [converting, setConverting] = useState<CrmLeadRow | null>(null);
  const [deletingLead, setDeletingLead] = useState<CrmLeadRow | null>(null);
  const [working, setWorking] = useState<number | "event" | null>(null);
  const [error, setError] = useState<string | null>(null);

  const r = event.results;
  const timing = eventTiming(event.starts_on, event.ends_on, today);
  const dueOn = leadFollowUpDueOn(event.ends_on);
  const listHref = "/sales?tab=events";

  async function call(url: string, method: "POST" | "DELETE", body: unknown, key: number | "event", fallback: string): Promise<boolean> {
    setWorking(key);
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
      setWorking(null);
    }
  }

  async function setStatus(lead: CrmLeadRow, status: Exclude<CrmLeadStatus, "converted">) {
    if (await call(`/api/crm/leads/${lead.id}/status`, "POST", { status }, lead.id, "Couldn't change this lead")) {
      router.refresh(status === "contacted" ? "Marked contacted" : status === "discarded" ? "Lead discarded" : "Back to New", "neutral");
    }
  }

  const button = (label: string, onClick: () => void, tone: "accent" | "red" | "plain" = "accent", disabled = false) => (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={`text-xs hover:underline disabled:opacity-50 ${
        tone === "red" ? "text-red-600 dark:text-red-400" : tone === "plain" ? "text-black/60 dark:text-white/60" : "text-accent dark:text-blue-300"
      }`}
    >
      {label}
    </button>
  );

  return (
    <div>
      <Link href={listHref} className="text-xs text-accent dark:text-blue-300 hover:underline">
        ← Events
      </Link>
      <PageHeader label={CRM_EVENT_KIND_LABELS[event.kind].toUpperCase()} title={event.name} className="mt-2">
        {canEdit && (
          <div className="flex gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                setError(null);
                setDeletingEvent(true);
              }}
              className="px-3 py-2 text-sm text-red-600 dark:text-red-400 hover:underline"
            >
              Delete
            </button>
            <span className="btn-glow inline-block">
              <button type="button" onClick={() => setEditing(true)} className="bg-accent text-ink btn-skew px-4 py-2 text-sm font-medium">
                Edit
              </button>
            </span>
          </div>
        )}
      </PageHeader>

      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 mb-5 text-xs text-black/60 dark:text-white/60">
        <span className="text-sm text-black/80 dark:text-white/80">{eventDates(event.starts_on, event.ends_on)}</span>
        {timing === "now" && (
          <span className="text-[10px] font-semibold uppercase tracking-wide rounded-full px-2 py-0.5 bg-green-500/15 text-green-700 dark:text-green-300">
            On now
          </span>
        )}
        {timing === "upcoming" && (
          <span className="text-[10px] font-semibold uppercase tracking-wide rounded-full px-2 py-0.5 bg-blue-500/15 text-blue-700 dark:text-blue-300">
            Upcoming
          </span>
        )}
        {event.location && <span>· {event.location}</span>}
        <span>· {event.owner_name ? `Owner: ${event.owner_name}` : "No owner"}</span>
        <span>· Team: {event.staff.length > 0 ? event.staff.map((s) => s.name).join(", ") : "nobody yet"}</span>
        {event.calendar_event_id && <span>· On the Calendar</span>}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-5 gap-3 mb-4">
        <StatTile icon={Users} value={r.leads} label={r.byStatus.new > 0 ? `Leads · ${r.byStatus.new} not followed up` : "Leads"} />
        <StatTile icon={UserCheck} value={r.byStatus.converted} label={`Converted · ${r.byStatus.contacted} contacted`} />
        <StatTile icon={Briefcase} value={r.opportunities} label={`Opportunities · ${moneyText(r.pipeline)} open`} />
        <StatTile icon={Trophy} value={r.won} label={`Won · ${moneyText(r.wonValue)}`} />
        <StatTile
          icon={Coins}
          value={r.costPerLead !== null ? formatMoney(r.costPerLead, event.currency) : "—"}
          label={event.cost !== null ? `Cost per lead · of ${formatMoney(event.cost, event.currency)}` : "Cost per lead · no cost entered"}
        />
      </div>

      {(event.goal || event.notes) && (
        <HudFrame corners="tl-br" className="bg-white dark:bg-neutral-900 border border-black/5 dark:border-white/10 rounded-xl p-5 mb-4 space-y-3">
          {event.goal && (
            <div>
              <div className="text-xs text-black/40 dark:text-white/40 uppercase tracking-wide">Goal</div>
              <p className="text-sm">{event.goal}</p>
            </div>
          )}
          {event.notes && (
            <div>
              <div className="text-xs text-black/40 dark:text-white/40 uppercase tracking-wide">Notes</div>
              <p className="text-sm whitespace-pre-wrap">{event.notes}</p>
            </div>
          )}
        </HudFrame>
      )}

      <HudFrame corners="tl-br" className="bg-white dark:bg-neutral-900 border border-black/5 dark:border-white/10 rounded-xl p-5">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
          <h2 className="text-sm font-semibold uppercase tracking-wide">Leads ({leads.length})</h2>
          {canEdit && (
            <div className="flex flex-wrap items-center gap-2">
              <ImportButton type="crm_leads" label="Import leads" />
              <button type="button" onClick={() => setLeadForm("new")} className="text-sm text-accent dark:text-blue-300 hover:underline px-2">
                + Add a lead
              </button>
            </div>
          )}
        </div>
        <p className="text-xs text-black/50 dark:text-white/50 mb-3">
          Follow each one up by {formatDateOnly(dueOn)}: its owner is emailed about any still New then.
        </p>
        {error && <p className="text-sm text-red-600 dark:text-red-400 mb-2">{error}</p>}
        {leads.length === 0 ? (
          <p className="text-sm text-black/50 dark:text-white/50">No leads yet. Add them at the stand, or import a badge-scanner file.</p>
        ) : (
          <ul className="divide-y divide-black/5 dark:divide-white/10">
            {leads.map((l) => {
              const overdue = l.status === "new" && today >= dueOn;
              return (
                <li key={l.id} className="py-3 flex flex-col sm:flex-row sm:items-start sm:justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-sm font-medium flex flex-wrap items-center gap-1.5">
                      {l.person_name}
                      {l.title && <span className="font-normal text-black/50 dark:text-white/50">· {l.title}</span>}
                      {l.organization && <span className="font-normal text-black/70 dark:text-white/70">· {l.organization}</span>}
                      <span className={`text-[10px] font-semibold uppercase tracking-wide rounded-full px-2 py-0.5 ${CRM_LEAD_STATUS_BADGE[l.status]}`}>
                        {CRM_LEAD_STATUS_LABELS[l.status]}
                      </span>
                      {overdue && <span className="text-xs font-normal text-red-600 dark:text-red-400">follow-up overdue</span>}
                    </div>
                    {l.interest && <div className="text-xs text-black/70 dark:text-white/70">Interested in: {l.interest}</div>}
                    <div className="text-xs text-black/50 dark:text-white/50 flex flex-wrap gap-x-3">
                      {l.email && (
                        <a href={`mailto:${l.email}`} className="text-accent dark:text-blue-300 hover:underline">
                          {l.email}
                        </a>
                      )}
                      {l.phone && <span>{l.phone}</span>}
                      <span>{l.owner_name ? `Owner: ${l.owner_name}` : "No owner"}</span>
                    </div>
                    {l.status === "converted" && (
                      <div className="text-xs mt-0.5">
                        {l.customer_id && l.customer_name ? (
                          <Link href={`/sales/customers/${l.customer_id}`} className="text-accent dark:text-blue-300 hover:underline">
                            {l.customer_name}
                          </Link>
                        ) : (
                          <span className="text-black/50 dark:text-white/50">Customer since deleted</span>
                        )}
                        {l.opportunity_id && l.opportunity_name && (
                          <>
                            <span className="text-black/50 dark:text-white/50"> · </span>
                            <Link href={`/sales/opportunities/${l.opportunity_id}`} className="text-accent dark:text-blue-300 hover:underline">
                              {l.opportunity_name}
                            </Link>
                          </>
                        )}
                      </div>
                    )}
                    {l.notes && <p className="text-xs text-black/50 dark:text-white/50 mt-1 whitespace-pre-wrap">{l.notes}</p>}
                  </div>
                  {canEdit && (
                    <div className="shrink-0 flex flex-wrap gap-3 sm:justify-end">
                      {l.status !== "converted" && button("Convert…", () => setConverting(l))}
                      {l.status === "new" && button("Mark contacted", () => setStatus(l, "contacted"), "accent", working === l.id)}
                      {(l.status === "contacted" || l.status === "discarded") && button("Back to New", () => setStatus(l, "new"), "plain", working === l.id)}
                      {(l.status === "new" || l.status === "contacted") && button("Discard", () => setStatus(l, "discarded"), "plain", working === l.id)}
                      {button("Edit", () => setLeadForm(l))}
                      {button("Remove", () => {
                        setError(null);
                        setDeletingLead(l);
                      }, "red")}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </HudFrame>

      <AnimatePresence>
        {editing && (
          <CrmEventFormModal
            event={event}
            staff={staff}
            myId={myId}
            onClose={() => setEditing(false)}
            onSaved={(_id, calendarFailed) => {
              setEditing(false);
              router.refresh(calendarFailed ? "Event saved, but the Calendar couldn't be updated" : "Event saved", calendarFailed ? "neutral" : undefined);
            }}
          />
        )}
      </AnimatePresence>
      <AnimatePresence>
        {leadForm && (
          <CrmLeadFormModal
            eventId={event.id}
            eventName={event.name}
            lead={leadForm === "new" ? undefined : leadForm}
            staff={staff}
            myId={myId}
            onClose={() => setLeadForm(null)}
            onSaved={() => {
              const wasEdit = leadForm !== "new";
              setLeadForm(null);
              router.refresh(wasEdit ? "Lead saved" : "Lead added");
            }}
          />
        )}
      </AnimatePresence>
      <AnimatePresence>
        {converting && (
          <CrmLeadConvertModal
            lead={converting}
            eventName={event.name}
            eventCurrency={event.currency}
            customers={customers}
            onClose={() => setConverting(null)}
            onSaved={() => {
              setConverting(null);
              router.refresh("Lead converted");
            }}
          />
        )}
      </AnimatePresence>
      <AnimatePresence>
        {deletingLead && (
          <ConfirmModal
            title="Remove lead"
            message={`Remove ${deletingLead.person_name}${deletingLead.organization ? ` (${deletingLead.organization})` : ""} from ${event.name}'s leads?${
              deletingLead.status === "converted" ? " The customer, person and opportunity made from it stay." : ""
            }`}
            confirmLabel="Remove"
            loading={working === deletingLead.id}
            error={error}
            onConfirm={async () => {
              if (await call(`/api/crm/leads/${deletingLead.id}`, "DELETE", null, deletingLead.id, "Couldn't remove this lead")) {
                setDeletingLead(null);
                router.refresh("Lead removed", "neutral");
              }
            }}
            onCancel={() => setDeletingLead(null)}
          />
        )}
      </AnimatePresence>
      <AnimatePresence>
        {deletingEvent && (
          <ConfirmModal
            title="Delete event"
            message={`Delete "${event.name}"${leads.length > 0 ? ` and its ${leads.length === 1 ? "lead" : `${leads.length} leads`}` : ""}? Customers, people and opportunities made from its leads stay.${
              event.calendar_event_id ? " Its Calendar meeting stays too; delete it there if it's cancelled." : ""
            } This can't be undone.`}
            confirmLabel="Delete"
            loading={working === "event"}
            error={error}
            onConfirm={async () => {
              if (await call(`/api/crm/events/${event.id}`, "DELETE", null, "event", "Couldn't delete this event")) {
                setDeletingEvent(false);
                router.push(listHref, "Event deleted", "neutral");
              }
            }}
            onCancel={() => setDeletingEvent(false)}
          />
        )}
      </AnimatePresence>
    </div>
  );
}
