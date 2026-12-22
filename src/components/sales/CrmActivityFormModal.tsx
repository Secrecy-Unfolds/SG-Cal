"use client";

import { useMemo, useState } from "react";
import ModalShell from "@/components/ModalShell";
import BusyLabel from "@/components/hud/BusyLabel";
import { FormError } from "@/components/FormError";
import { useSaveKey } from "@/components/useSaveKey";
import type { CrmActivityRow } from "@/lib/crmActivities";
import type { CrmContactRow, CrmOpportunityRow, CrmOwnerOption } from "@/lib/crm";
import { CRM_ACTIVITY_KINDS, CRM_ACTIVITY_KIND_LABELS, CRM_TIMED_KINDS, type CrmActivityKind } from "@/lib/crmDisplay";
import { muscatInputToUTC, toMuscatDateInput, toMuscatTimeInput } from "@/lib/time";

const inputClass =
  "w-full rounded-lg border border-black/10 dark:border-white/10 bg-transparent px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-accent [color-scheme:light] dark:[color-scheme:dark]";

const LENGTHS = [15, 30, 45, 60, 90, 120, 180, 240, 480];

function lengthLabel(m: number): string {
  if (m < 60) return `${m} min`;
  const h = m / 60;
  return `${h} hour${h === 1 ? "" : "s"}`;
}

// Logs a meeting, call, email, demo, site visit, exhibition or a note with a
// customer or prospect (0.5.115, Customer Relations part 3), or edits one.
export default function CrmActivityFormModal({
  customerId,
  customerName,
  activity,
  staff,
  contacts,
  opportunities,
  myId,
  onClose,
  onSaved,
}: {
  customerId: number;
  customerName: string;
  activity?: CrmActivityRow;
  staff: CrmOwnerOption[];
  contacts: CrmContactRow[];
  opportunities: CrmOpportunityRow[];
  myId: number;
  onClose: () => void;
  onSaved: (calendarFailed: boolean) => void;
}) {
  const saveKey = useSaveKey();
  const now = useMemo(() => new Date(), []);
  const at = activity ? new Date(activity.happened_at) : now;
  const [kind, setKind] = useState<CrmActivityKind>(activity?.kind ?? "meeting");
  const [date, setDate] = useState(toMuscatDateInput(at));
  const [time, setTime] = useState(toMuscatTimeInput(at));
  const [duration, setDuration] = useState(String(activity?.duration_minutes ?? 60));
  const [subject, setSubject] = useState(activity?.subject ?? "");
  const [opportunityId, setOpportunityId] = useState<string>(activity?.opportunity_id ? String(activity.opportunity_id) : "");
  const [userIds, setUserIds] = useState<number[]>(activity ? activity.users.map((u) => u.id) : [myId]);
  const [contactIds, setContactIds] = useState<number[]>(activity ? activity.contacts.map((c) => c.id) : []);
  const [notes, setNotes] = useState(activity?.notes ?? "");
  const [nextStep, setNextStep] = useState(activity?.next_step ?? "");
  const [followUpOn, setFollowUpOn] = useState(activity?.follow_up_on ?? "");
  const [onCalendar, setOnCalendar] = useState(true);
  const [staffQuery, setStaffQuery] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const timed = CRM_TIMED_KINDS.includes(kind);
  const inFuture = /^\d{4}-\d{2}-\d{2}$/.test(date) && /^\d{2}:\d{2}$/.test(time) && muscatInputToUTC(date, time).getTime() > Date.now();
  const linked = activity?.calendar_event_id != null;
  const canCalendar = timed && inFuture && !linked;
  // Open opportunities, plus the one it's already about (even if closed).
  const opportunityOptions = opportunities.filter(
    (o) => (o.stage !== "won" && o.stage !== "lost") || o.id === activity?.opportunity_id
  );

  const shownStaff = useMemo(() => {
    const q = staffQuery.trim().toLowerCase();
    const list = q ? staff.filter((s) => s.name.toLowerCase().includes(q)) : staff;
    // Those picked first, so they stay in view.
    return [...list.filter((s) => userIds.includes(s.id)), ...list.filter((s) => !userIds.includes(s.id))].slice(0, 50);
  }, [staff, staffQuery, userIds]);

  function toggle(list: number[], id: number): number[] {
    return list.includes(id) ? list.filter((x) => x !== id) : [...list, id];
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!subject.trim()) {
      setError("Say what it was about");
      return;
    }
    setSaving(true);
    try {
      const body = {
        kind,
        date,
        time,
        durationMinutes: timed ? Number(duration) : null,
        subject: subject.trim(),
        notes: notes.trim(),
        nextStep: nextStep.trim(),
        followUpOn: followUpOn || null,
        opportunityId: opportunityId ? Number(opportunityId) : null,
        userIds,
        contactIds,
        onCalendar: canCalendar && onCalendar,
      };
      const res = await saveKey.send(
        activity ? `/api/crm/activities/${activity.id}` : `/api/crm/accounts/${customerId}/activities`,
        activity ? "PATCH" : "POST",
        body
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error ?? "Failed to save");
        return;
      }
      onSaved(Boolean(data.calendarFailed));
    } catch {
      setError("Network error — check your connection and try again.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <ModalShell onClose={onClose} onSubmit={handleSubmit} width="max-w-2xl">
      <div className="flex items-center justify-between">
        <h2 className="font-heading font-semibold text-lg uppercase tracking-wide">{activity ? "Edit entry" : "Log contact"}</h2>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          className="text-black/40 dark:text-white/40 hover:text-black/70 dark:hover:text-white/70"
        >
          ✕
        </button>
      </div>
      <p className="text-xs text-black/50 dark:text-white/50 -mt-2">With {customerName}</p>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="space-y-1 col-span-2 sm:col-span-1">
          <label className="text-sm font-medium" htmlFor="crm-act-kind">
            What
          </label>
          <select id="crm-act-kind" className={inputClass} value={kind} onChange={(e) => setKind(e.target.value as CrmActivityKind)}>
            {CRM_ACTIVITY_KINDS.map((k) => (
              <option key={k} value={k}>
                {CRM_ACTIVITY_KIND_LABELS[k]}
              </option>
            ))}
          </select>
        </div>
        <div className="space-y-1">
          <label className="text-sm font-medium" htmlFor="crm-act-date">
            Date
          </label>
          <input id="crm-act-date" type="date" className={inputClass} value={date} onChange={(e) => setDate(e.target.value)} required />
        </div>
        <div className="space-y-1">
          <label className="text-sm font-medium" htmlFor="crm-act-time">
            Time
          </label>
          <input id="crm-act-time" type="time" className={inputClass} value={time} onChange={(e) => setTime(e.target.value)} required />
        </div>
        {timed && (
          <div className="space-y-1">
            <label className="text-sm font-medium" htmlFor="crm-act-length">
              Length
            </label>
            <select id="crm-act-length" className={inputClass} value={duration} onChange={(e) => setDuration(e.target.value)}>
              {LENGTHS.map((m) => (
                <option key={m} value={m}>
                  {lengthLabel(m)}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="space-y-1 sm:col-span-2">
          <label className="text-sm font-medium" htmlFor="crm-act-subject">
            About
          </label>
          <input
            id="crm-act-subject"
            className={inputClass}
            value={subject}
            onChange={(e) => setSubject(e.target.value)}
            placeholder="e.g. Sea-trial demo, tender clarification meeting"
            autoFocus
            required
            maxLength={200}
          />
        </div>
        <div className="space-y-1">
          <label className="text-sm font-medium" htmlFor="crm-act-opp">
            Opportunity
          </label>
          <select id="crm-act-opp" className={inputClass} value={opportunityId} onChange={(e) => setOpportunityId(e.target.value)}>
            <option value="">None</option>
            {opportunityOptions.map((o) => (
              <option key={o.id} value={o.id}>
                {o.name}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div className="space-y-1">
          <label className="text-sm font-medium" htmlFor="crm-act-staff">
            Our side ({userIds.length})
          </label>
          <input
            id="crm-act-staff"
            className={inputClass}
            value={staffQuery}
            onChange={(e) => setStaffQuery(e.target.value)}
            placeholder="Search people…"
          />
          <div className="max-h-36 overflow-y-auto rounded-lg border border-black/10 dark:border-white/10 p-2 space-y-1">
            {shownStaff.map((s) => (
              <label key={s.id} className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={userIds.includes(s.id)} onChange={() => setUserIds(toggle(userIds, s.id))} />
                {s.name}
                {s.id === myId && <span className="text-xs text-black/40 dark:text-white/40">(you)</span>}
              </label>
            ))}
            {shownStaff.length === 0 && <p className="text-xs text-black/40 dark:text-white/40">No one matches.</p>}
          </div>
        </div>
        <div className="space-y-1">
          <span className="text-sm font-medium">Their side ({contactIds.length})</span>
          <div className="max-h-[11.5rem] overflow-y-auto rounded-lg border border-black/10 dark:border-white/10 p-2 space-y-1">
            {contacts.map((c) => (
              <label key={c.id} className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={contactIds.includes(c.id)} onChange={() => setContactIds(toggle(contactIds, c.id))} />
                {c.name}
                {c.title && <span className="text-xs text-black/40 dark:text-white/40">{c.title}</span>}
              </label>
            ))}
            {contacts.length === 0 && (
              <p className="text-xs text-black/40 dark:text-white/40">No people added for {customerName} yet: add them on this page.</p>
            )}
          </div>
        </div>
      </div>

      <div className="space-y-1">
        <label className="text-sm font-medium" htmlFor="crm-act-notes">
          Notes
        </label>
        <textarea
          id="crm-act-notes"
          className={`${inputClass} min-h-[100px]`}
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          placeholder="What was discussed, what they asked for, what we promised"
          maxLength={10000}
        />
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="space-y-1 sm:col-span-2">
          <label className="text-sm font-medium" htmlFor="crm-act-next">
            Next step
          </label>
          <input
            id="crm-act-next"
            className={inputClass}
            value={nextStep}
            onChange={(e) => setNextStep(e.target.value)}
            placeholder="e.g. Send the technical proposal"
            maxLength={500}
          />
        </div>
        <div className="space-y-1">
          <label className="text-sm font-medium" htmlFor="crm-act-follow">
            Follow up on
          </label>
          <input id="crm-act-follow" type="date" className={inputClass} value={followUpOn} onChange={(e) => setFollowUpOn(e.target.value)} />
        </div>
      </div>
      {followUpOn && (
        <p className="text-xs text-black/50 dark:text-white/50 -mt-2">
          The opportunity&apos;s owner (else the customer&apos;s owner, else you) gets an email that morning, and it shows under
          Follow-ups until marked done.
        </p>
      )}

      {canCalendar && (
        <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" className="mt-0.5" checked={onCalendar} onChange={(e) => setOnCalendar(e.target.checked)} />
          <span>
            Put it on the Calendar for our side
            <span className="block text-xs text-black/50 dark:text-white/50">
              They&apos;re invited by email. The Calendar shows it, with what it&apos;s about, only to them, those above them and
              Admins; the notes stay here.
            </span>
          </span>
        </label>
      )}
      {linked && <p className="text-xs text-black/50 dark:text-white/50">On the Calendar: a new time or our side here updates it there too.</p>}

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
              Save
            </BusyLabel>
          </button>
        </span>
      </div>
    </ModalShell>
  );
}
