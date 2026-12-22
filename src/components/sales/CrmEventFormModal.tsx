"use client";

import { useMemo, useState } from "react";
import ModalShell from "@/components/ModalShell";
import BusyLabel from "@/components/hud/BusyLabel";
import { FormError } from "@/components/FormError";
import { useSaveKey } from "@/components/useSaveKey";
import type { CrmOwnerOption } from "@/lib/crm";
import type { CrmEventRow } from "@/lib/crmEvents";
import { CRM_EVENT_KINDS, CRM_EVENT_KIND_LABELS, type CrmEventKind } from "@/lib/crmEventsDisplay";

const inputClass =
  "w-full rounded-lg border border-black/10 dark:border-white/10 bg-transparent px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-accent [color-scheme:light] dark:[color-scheme:dark]";

const toggle = (list: number[], id: number) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);

// An exhibition, conference, demo day or campaign, and our team going
// (0.5.121, Customer Relations item 10). The team gets a Calendar meeting.
export default function CrmEventFormModal({
  event,
  staff,
  myId,
  onClose,
  onSaved,
}: {
  event?: CrmEventRow;
  staff: CrmOwnerOption[];
  myId: number;
  onClose: () => void;
  onSaved: (id: number, calendarFailed: boolean) => void;
}) {
  const saveKey = useSaveKey();
  const [name, setName] = useState(event?.name ?? "");
  const [kind, setKind] = useState<CrmEventKind>(event?.kind ?? "exhibition");
  const [startsOn, setStartsOn] = useState(event?.starts_on ?? "");
  const [endsOn, setEndsOn] = useState(event?.ends_on ?? "");
  const [location, setLocation] = useState(event?.location ?? "");
  const [cost, setCost] = useState(event?.cost ? String(Number(event.cost)) : "");
  const [currency, setCurrency] = useState(event?.currency ?? "OMR");
  const [goal, setGoal] = useState(event?.goal ?? "");
  const [notes, setNotes] = useState(event?.notes ?? "");
  const [ownerId, setOwnerId] = useState(event ? (event.owner_id ? String(event.owner_id) : "") : String(myId));
  const [staffIds, setStaffIds] = useState<number[]>(event ? event.staff.map((s) => s.id) : [myId]);
  const [onCalendar, setOnCalendar] = useState(true);
  const [staffQuery, setStaffQuery] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // The team first, then everyone else, up to 50.
  const shownStaff = useMemo(() => {
    const q = staffQuery.trim().toLowerCase();
    const list = q ? staff.filter((s) => s.name.toLowerCase().includes(q)) : staff;
    return [...list.filter((s) => staffIds.includes(s.id)), ...list.filter((s) => !staffIds.includes(s.id))].slice(0, 50);
  }, [staff, staffQuery, staffIds]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!name.trim()) {
      setError("Name is required");
      return;
    }
    if (!startsOn) {
      setError("Choose the start date");
      return;
    }
    setSaving(true);
    try {
      const body = { name, kind, startsOn, endsOn: endsOn || startsOn, location, cost, currency, goal, notes, ownerId, staffIds, onCalendar };
      const res = await saveKey.send(event ? `/api/crm/events/${event.id}` : "/api/crm/events", event ? "PATCH" : "POST", body);
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error ?? "Failed to save this event");
        return;
      }
      onSaved(data.event.id, data.calendarFailed === true);
    } catch {
      setError("Network error — check your connection and try again.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <ModalShell onClose={onClose} onSubmit={handleSubmit} width="max-w-2xl">
      <div className="flex items-center justify-between">
        <h2 className="font-heading font-semibold text-lg uppercase tracking-wide">{event ? "Edit event" : "New event"}</h2>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          className="text-black/40 dark:text-white/40 hover:text-black/70 dark:hover:text-white/70"
        >
          ✕
        </button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="space-y-1 sm:col-span-2">
          <label className="text-sm font-medium" htmlFor="crm-ev-name">
            Name
          </label>
          <input
            id="crm-ev-name"
            className={inputClass}
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. IDEX 2027"
            maxLength={200}
            autoFocus
            required
          />
        </div>
        <div className="space-y-1">
          <label className="text-sm font-medium" htmlFor="crm-ev-kind">
            Kind
          </label>
          <select id="crm-ev-kind" className={inputClass} value={kind} onChange={(e) => setKind(e.target.value as CrmEventKind)}>
            {CRM_EVENT_KINDS.map((k) => (
              <option key={k} value={k}>
                {CRM_EVENT_KIND_LABELS[k]}
              </option>
            ))}
          </select>
        </div>
        <div className="space-y-1">
          <label className="text-sm font-medium" htmlFor="crm-ev-start">
            Starts
          </label>
          <input id="crm-ev-start" type="date" className={inputClass} value={startsOn} onChange={(e) => setStartsOn(e.target.value)} required />
        </div>
        <div className="space-y-1">
          <label className="text-sm font-medium" htmlFor="crm-ev-end">
            Ends
          </label>
          <input id="crm-ev-end" type="date" className={inputClass} value={endsOn} min={startsOn || undefined} onChange={(e) => setEndsOn(e.target.value)} />
        </div>
        <div className="space-y-1">
          <label className="text-sm font-medium" htmlFor="crm-ev-location">
            Where
          </label>
          <input
            id="crm-ev-location"
            className={inputClass}
            value={location}
            onChange={(e) => setLocation(e.target.value)}
            placeholder="e.g. ADNEC, Abu Dhabi"
            maxLength={200}
          />
        </div>
        <div className="space-y-1">
          <label className="text-sm font-medium" htmlFor="crm-ev-cost">
            Cost
          </label>
          <input
            id="crm-ev-cost"
            type="number"
            min={0}
            step="0.001"
            className={inputClass}
            value={cost}
            onChange={(e) => setCost(e.target.value)}
            placeholder="Stand, travel, materials"
          />
        </div>
        <div className="space-y-1">
          <label className="text-sm font-medium" htmlFor="crm-ev-currency">
            Currency
          </label>
          <input
            id="crm-ev-currency"
            className={`${inputClass} uppercase`}
            value={currency}
            onChange={(e) => setCurrency(e.target.value)}
            maxLength={3}
          />
        </div>
        <div className="space-y-1">
          <label className="text-sm font-medium" htmlFor="crm-ev-owner">
            Owner
          </label>
          <select id="crm-ev-owner" className={inputClass} value={ownerId} onChange={(e) => setOwnerId(e.target.value)}>
            <option value="">No owner</option>
            {staff.map((s) => (
              <option key={s.id} value={String(s.id)}>
                {s.name}
                {s.id === myId ? " (you)" : ""}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="space-y-1">
        <label className="text-sm font-medium" htmlFor="crm-ev-goal">
          Goal
        </label>
        <input
          id="crm-ev-goal"
          className={inputClass}
          value={goal}
          onChange={(e) => setGoal(e.target.value)}
          placeholder="e.g. 20 navy and coast guard leads; demo the interceptor"
          maxLength={500}
        />
      </div>

      <div className="space-y-1">
        <label className="text-sm font-medium" htmlFor="crm-ev-staff">
          Our team going ({staffIds.length})
        </label>
        <input id="crm-ev-staff" className={inputClass} value={staffQuery} onChange={(e) => setStaffQuery(e.target.value)} placeholder="Search people…" />
        <div className="max-h-36 overflow-y-auto rounded-lg border border-black/10 dark:border-white/10 p-2 space-y-1">
          {shownStaff.map((s) => (
            <label key={s.id} className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={staffIds.includes(s.id)} onChange={() => setStaffIds(toggle(staffIds, s.id))} />
              {s.name}
              {s.id === myId && <span className="text-xs text-black/40 dark:text-white/40">(you)</span>}
            </label>
          ))}
          {shownStaff.length === 0 && <p className="text-xs text-black/40 dark:text-white/40">No one matches.</p>}
        </div>
        {(!event || !event.calendar_event_id) && (
          <label className="flex items-center gap-2 text-sm pt-1">
            <input type="checkbox" checked={onCalendar} onChange={(e) => setOnCalendar(e.target.checked)} />
            Put it on the Calendar for the team (09:00 on the first day to 17:00 on the last; they&apos;re emailed an invitation)
          </label>
        )}
        {event?.calendar_event_id && (
          <p className="text-xs text-black/50 dark:text-white/50">It&apos;s on the Calendar; the meeting follows the new dates, name and team.</p>
        )}
      </div>

      <div className="space-y-1">
        <label className="text-sm font-medium" htmlFor="crm-ev-notes">
          Notes
        </label>
        <textarea
          id="crm-ev-notes"
          className={`${inputClass} min-h-[60px]`}
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          placeholder="e.g. stand B-212; bring the interceptor model"
          maxLength={4000}
        />
      </div>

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
