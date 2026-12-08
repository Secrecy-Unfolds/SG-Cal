"use client";

import { useMemo, useState } from "react";
import ModalShell from "@/components/ModalShell";
import BusyLabel from "@/components/hud/BusyLabel";
import { FormError } from "@/components/FormError";
import { useSaveKey } from "@/components/useSaveKey";
import type { InteractionRow } from "@/lib/relationInteractions";
import type { OwnerOption, RelationContactRow } from "@/lib/relations";
import { CALENDAR_KINDS, INTERACTION_KINDS, INTERACTION_KIND_LABELS, type InteractionKind } from "@/lib/relationsDisplay";
import { muscatInputToUTC, toMuscatDateInput, toMuscatTimeInput } from "@/lib/time";

const inputClass =
  "w-full rounded-lg border border-black/10 dark:border-white/10 bg-transparent px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-accent";

const LENGTHS = [15, 30, 45, 60, 90, 120, 180, 240, 480];

function lengthLabel(m: number): string {
  if (m < 60) return `${m} min`;
  const h = m / 60;
  return `${h} hour${h === 1 ? "" : "s"}`;
}

// Logs a meeting, call, email, visit, documents sent or a note with an
// investor or government body (0.5.101), or edits one.
export default function InteractionFormModal({
  orgId,
  orgName,
  interaction,
  staff,
  contacts,
  myId,
  onClose,
  onSaved,
}: {
  orgId: number;
  orgName: string;
  interaction?: InteractionRow;
  staff: OwnerOption[];
  contacts: RelationContactRow[];
  myId: number;
  onClose: () => void;
  onSaved: (calendarFailed: boolean) => void;
}) {
  const saveKey = useSaveKey();
  const now = useMemo(() => new Date(), []);
  const at = interaction ? new Date(interaction.happened_at) : now;
  const [kind, setKind] = useState<InteractionKind>(interaction?.kind ?? "meeting");
  const [date, setDate] = useState(toMuscatDateInput(at));
  const [time, setTime] = useState(toMuscatTimeInput(at));
  const [duration, setDuration] = useState(String(interaction?.duration_minutes ?? 60));
  const [subject, setSubject] = useState(interaction?.subject ?? "");
  const [userIds, setUserIds] = useState<number[]>(interaction ? interaction.users.map((u) => u.id) : [myId]);
  const [contactIds, setContactIds] = useState<number[]>(interaction ? interaction.contacts.map((c) => c.id) : []);
  const [notes, setNotes] = useState(interaction?.notes ?? "");
  const [nextStep, setNextStep] = useState(interaction?.next_step ?? "");
  const [followUpOn, setFollowUpOn] = useState(interaction?.follow_up_on ?? "");
  const [onCalendar, setOnCalendar] = useState(true);
  const [staffQuery, setStaffQuery] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const timed = CALENDAR_KINDS.includes(kind);
  const inFuture = /^\d{4}-\d{2}-\d{2}$/.test(date) && /^\d{2}:\d{2}$/.test(time) && muscatInputToUTC(date, time).getTime() > Date.now();
  const linked = interaction?.calendar_event_id != null;
  const canCalendar = timed && inFuture && !linked;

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
        userIds,
        contactIds,
        onCalendar: canCalendar && onCalendar,
      };
      const res = await saveKey.send(
        interaction ? `/api/relations/interactions/${interaction.id}` : `/api/relations/orgs/${orgId}/interactions`,
        interaction ? "PATCH" : "POST",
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
        <h2 className="font-heading font-semibold text-lg uppercase tracking-wide">{interaction ? "Edit entry" : "Log contact"}</h2>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          className="text-black/40 dark:text-white/40 hover:text-black/70 dark:hover:text-white/70"
        >
          ✕
        </button>
      </div>
      <p className="text-xs text-black/50 dark:text-white/50 -mt-2">With {orgName}</p>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="space-y-1 col-span-2 sm:col-span-1">
          <label className="text-sm font-medium">What</label>
          <select className={inputClass} value={kind} onChange={(e) => setKind(e.target.value as InteractionKind)}>
            {INTERACTION_KINDS.map((k) => (
              <option key={k} value={k}>
                {INTERACTION_KIND_LABELS[k]}
              </option>
            ))}
          </select>
        </div>
        <div className="space-y-1">
          <label className="text-sm font-medium">Date</label>
          <input type="date" className={inputClass} value={date} onChange={(e) => setDate(e.target.value)} required />
        </div>
        <div className="space-y-1">
          <label className="text-sm font-medium">Time</label>
          <input type="time" className={inputClass} value={time} onChange={(e) => setTime(e.target.value)} required />
        </div>
        {timed && (
          <div className="space-y-1">
            <label className="text-sm font-medium">Length</label>
            <select className={inputClass} value={duration} onChange={(e) => setDuration(e.target.value)}>
              {LENGTHS.map((m) => (
                <option key={m} value={m}>
                  {lengthLabel(m)}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      <div className="space-y-1">
        <label className="text-sm font-medium">About</label>
        <input
          className={inputClass}
          value={subject}
          onChange={(e) => setSubject(e.target.value)}
          placeholder="e.g. First pitch, term sheet questions, grant application follow-up"
          autoFocus
          required
          maxLength={200}
        />
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div className="space-y-1">
          <label className="text-sm font-medium">Our side ({userIds.length})</label>
          <input
            className={inputClass}
            value={staffQuery}
            onChange={(e) => setStaffQuery(e.target.value)}
            placeholder="Search people…"
            aria-label="Search our people"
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
          <label className="text-sm font-medium">Their side ({contactIds.length})</label>
          <div className="max-h-[11.5rem] overflow-y-auto rounded-lg border border-black/10 dark:border-white/10 p-2 space-y-1">
            {contacts.map((c) => (
              <label key={c.id} className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={contactIds.includes(c.id)} onChange={() => setContactIds(toggle(contactIds, c.id))} />
                {c.name}
                {c.title && <span className="text-xs text-black/40 dark:text-white/40">{c.title}</span>}
              </label>
            ))}
            {contacts.length === 0 && (
              <p className="text-xs text-black/40 dark:text-white/40">No people added for {orgName} yet: add them on its page.</p>
            )}
          </div>
        </div>
      </div>

      <div className="space-y-1">
        <label className="text-sm font-medium">Notes</label>
        <textarea
          className={`${inputClass} min-h-[100px]`}
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          placeholder="What was discussed, what they asked for, what we promised"
          maxLength={10000}
        />
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="space-y-1 sm:col-span-2">
          <label className="text-sm font-medium">Next step</label>
          <input
            className={inputClass}
            value={nextStep}
            onChange={(e) => setNextStep(e.target.value)}
            placeholder="e.g. Send the financial model"
            maxLength={500}
          />
        </div>
        <div className="space-y-1">
          <label className="text-sm font-medium">Follow up on</label>
          <input type="date" className={inputClass} value={followUpOn} onChange={(e) => setFollowUpOn(e.target.value)} />
        </div>
      </div>
      {followUpOn && (
        <p className="text-xs text-black/50 dark:text-white/50 -mt-2">
          The relationship owner gets an email that morning, and it shows under Follow-ups until marked done.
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
      {linked && (
        <p className="text-xs text-black/50 dark:text-white/50">On the Calendar: a new time or our side here updates it there too.</p>
      )}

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
