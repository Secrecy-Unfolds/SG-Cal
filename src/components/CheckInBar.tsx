"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { AnimatePresence } from "motion/react";
import * as m from "motion/react-m";
import { Clock, X } from "lucide-react";
import BusyLabel from "@/components/hud/BusyLabel";
import { toast } from "@/lib/toast";
import { formatMuscat, toMuscatDateInput } from "@/lib/time";
import {
  ATTENDANCE_CHANGED_EVENT,
  PRESENCE_INTERVAL_MS,
  checkInBarHiddenKey,
  isCheckInBarHidden,
  shouldReportPresence,
} from "@/lib/checkInBar";

type Presence = { today: string; offerCheckIn: boolean };
type FacilityOption = { id: number; name: string };

// 0.5.111 (docs/erp-v6-roadmap.md, "The user's list of 2026-12-15"): at the
// top of every app page (AppShell). Two jobs:
// - Reports that the ERP is open (on load, on page changes, on coming back
//   to the tab, and every few minutes while on screen). The server notes
//   the time on today's open attendance record; a day left without a
//   check-out closes at that time (lib/hr.ts autoCheckOutOpenDays).
// - Offers Check in to anyone signed in who hasn't checked in today and
//   isn't on approved leave. × hides it until tomorrow on this browser.
export default function CheckInBar({ uid }: { uid: number }) {
  const pathname = usePathname();
  const [presence, setPresence] = useState<Presence | null>(null);
  const [hidden, setHidden] = useState(true);
  const [facilities, setFacilities] = useState<FacilityOption[] | null>(null);
  const [facilityId, setFacilityId] = useState<number | "">("");
  const [working, setWorking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const lastReportAt = useRef<number | null>(null);
  const facilitiesLoaded = useRef(false);

  const readHidden = useCallback(() => {
    let stored: string | null = null;
    try {
      stored = localStorage.getItem(checkInBarHiddenKey(uid));
    } catch {}
    return isCheckInBarHidden(stored, toMuscatDateInput(new Date()));
  }, [uid]);

  const report = useCallback(
    async (force = false) => {
      const now = Date.now();
      if (!force && !shouldReportPresence(lastReportAt.current, now)) return;
      lastReportAt.current = now;
      const isHidden = readHidden();
      setHidden(isHidden);
      // The facility list only when the bar may show, and only once.
      const withFacilities = !isHidden && !facilitiesLoaded.current;
      try {
        const res = await fetch("/api/hr/attendance/presence", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ withFacilities }),
        });
        if (!res.ok) return;
        const data = await res.json();
        setPresence({ today: data.today, offerCheckIn: !!data.offerCheckIn });
        if (withFacilities && data.offerCheckIn) {
          facilitiesLoaded.current = true;
          setFacilities(data.facilities ?? []);
          setFacilityId((prev) => (prev !== "" ? prev : data.usualFacilityId ?? ""));
        }
      } catch {
        // Offline for a moment: the next report tries again.
      }
    },
    [readHidden]
  );

  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === "visible") report();
    };
    const onChanged = () => report(true);
    const interval = window.setInterval(onVisible, PRESENCE_INTERVAL_MS);
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener(ATTENDANCE_CHANGED_EVENT, onChanged);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener(ATTENDANCE_CHANGED_EVENT, onChanged);
    };
  }, [report]);

  // Each page opened counts as the ERP being open (at most once a minute).
  useEffect(() => {
    report();
  }, [pathname, report]);

  async function handleCheckIn() {
    setWorking(true);
    setError(null);
    try {
      const res = await fetch("/api/hr/attendance/check-in", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ facilityId: facilityId === "" ? null : facilityId }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error ?? "Failed to check in");
        return;
      }
      setPresence((p) => (p ? { ...p, offerCheckIn: false } : p));
      const at = data.record?.check_in_at
        ? formatMuscat(new Date(data.record.check_in_at), { hour: "2-digit", minute: "2-digit", hour12: true })
        : null;
      toast(at ? `Checked in at ${at}` : "Checked in");
      window.dispatchEvent(new Event(ATTENDANCE_CHANGED_EVENT));
    } catch {
      setError("Network error — check your connection and try again.");
    } finally {
      setWorking(false);
    }
  }

  function hideUntilTomorrow() {
    try {
      localStorage.setItem(checkInBarHiddenKey(uid), presence?.today ?? toMuscatDateInput(new Date()));
    } catch {}
    setHidden(true);
  }

  const show = !!presence?.offerCheckIn && !hidden;

  return (
    <AnimatePresence initial={false}>
      {show && (
        <m.div
          key="check-in-bar"
          role="region"
          aria-label="Check in"
          initial={{ opacity: 0, y: -8 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -8 }}
          transition={{ duration: 0.2 }}
          className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border border-amber-500/30 bg-amber-500/5 dark:bg-amber-500/10 px-4 py-2.5"
        >
          <Clock size={16} className="shrink-0 text-amber-600 dark:text-amber-400" aria-hidden />
          <span className="flex-1 min-w-[10rem] text-sm">You haven&apos;t checked in today.</span>
          {facilities && facilities.length > 0 && (
            <select
              value={facilityId}
              onChange={(e) => setFacilityId(e.target.value ? Number(e.target.value) : "")}
              aria-label="Facility"
              className="rounded-lg border border-black/10 dark:border-white/10 bg-transparent px-2 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-accent [color-scheme:light] dark:[color-scheme:dark]"
            >
              <option value="">No facility</option>
              {facilities.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.name}
                </option>
              ))}
            </select>
          )}
          <span className="btn-glow inline-block">
            <button
              type="button"
              onClick={handleCheckIn}
              disabled={working}
              className="bg-accent text-ink btn-skew px-3 py-1.5 text-xs font-medium disabled:opacity-50"
            >
              <BusyLabel busy={working} label="Checking in...">
                Check in
              </BusyLabel>
            </button>
          </span>
          <button
            type="button"
            onClick={hideUntilTomorrow}
            disabled={working}
            aria-label="Hide until tomorrow"
            title="Hide until tomorrow"
            className="rounded-md p-1 text-black/40 dark:text-white/40 hover:text-black/70 dark:hover:text-white/70 hover:bg-black/[0.04] dark:hover:bg-white/5 disabled:opacity-50"
          >
            <X size={16} />
          </button>
          {error && <p className="w-full text-xs text-red-600 dark:text-red-400">{error}</p>}
        </m.div>
      )}
    </AnimatePresence>
  );
}
