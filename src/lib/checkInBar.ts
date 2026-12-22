// Client-safe pieces of the check-in bar and the "ERP is open" reports
// (0.5.111, docs/erp-v6-roadmap.md "The user's list of 2026-12-15"). The
// component is components/CheckInBar.tsx; the server side is
// /api/hr/attendance/presence and lib/hr.ts.

// Sent on window after a check-in or check-out anywhere in the app, so the
// bar and My HR (Profile) catch up without a reload.
export const ATTENDANCE_CHANGED_EVENT = "sg:attendance-changed";

// How often an open, on-screen page reports that the ERP is open. The server
// writes at most once a minute anyway; this keeps the requests few.
export const PRESENCE_INTERVAL_MS = 5 * 60_000;

// The least time between two reports from one page (a tab switched back
// and forth, or several page changes in a row, send one).
export const PRESENCE_MIN_GAP_MS = 60_000;

// × hides the bar until tomorrow on this browser, per person: the stored
// value is the Muscat date it was hidden on.
export function checkInBarHiddenKey(uid: number): string {
  return `checkInBarHidden:${uid}`;
}

export function isCheckInBarHidden(storedValue: string | null, today: string): boolean {
  return storedValue === today;
}

export function shouldReportPresence(lastReportAt: number | null, now: number, minGapMs = PRESENCE_MIN_GAP_MS): boolean {
  return lastReportAt === null || now - lastReportAt >= minGapMs;
}
