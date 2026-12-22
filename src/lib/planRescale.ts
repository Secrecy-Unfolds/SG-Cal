// The one-off squeeze of a Strategy / Process / Idea into 2027 (0.5.122; the
// user, 2026-12-19: plans made from about October 2026 couldn't start then,
// so everything from the plan's start to 31 Dec 2027 is squeezed into 1 Jan
// to 31 Dec 2027). Pure: the date mapping, the working-day move and the
// AM/PM time fix, tested in planRescale.test.ts. The runner is
// scripts/rescale-plans.ts (dry run unless --apply).
//
// Times are Asia/Muscat (UTC+4 all year, no daylight saving), as everywhere
// in the app.

export const RESCALE_TARGET_START = "2027-01-01";
export const RESCALE_TARGET_END = "2027-12-31";

const DAY = 86_400_000;
const dayNumber = (iso: string) => Math.round(Date.parse(`${iso}T00:00:00Z`) / DAY);
const fromDayNumber = (n: number) => new Date(n * DAY).toISOString().slice(0, 10);

// The plan's span starts at its earliest date (its own start, its
// milestones' and stages' starts, its steps' days), counting only dates up
// to the end of 2027.
export function spanStartOf(days: (string | null | undefined)[]): string | null {
  const inRange = days.filter((d): d is string => !!d && d <= RESCALE_TARGET_END).sort();
  return inRange[0] ?? null;
}

// [spanStart, 31 Dec 2027] onto [1 Jan 2027, 31 Dec 2027], in order and in
// proportion, to the nearest day. Days after 2027 are left as they are.
export function rescaleDay(day: string, spanStart: string): string {
  if (day > RESCALE_TARGET_END) return day;
  const total = dayNumber(RESCALE_TARGET_END) - dayNumber(spanStart);
  if (total <= 0) return day;
  const target = dayNumber(RESCALE_TARGET_END) - dayNumber(RESCALE_TARGET_START);
  const offset = Math.max(0, dayNumber(day) - dayNumber(spanStart));
  return fromDayNumber(dayNumber(RESCALE_TARGET_START) + Math.round((offset * target) / total));
}

// Friday and Saturday are the weekend; HR's public holidays are off too.
export function isWorkingDay(day: string, holidays: ReadonlySet<string>): boolean {
  const weekday = new Date(`${day}T00:00:00Z`).getUTCDay(); // 0 Sunday … 5 Friday, 6 Saturday
  return weekday !== 5 && weekday !== 6 && !holidays.has(day);
}

// The day itself when it's a working day, else the next one; but never past
// the end of 2027 (31 Dec 2027 is a Friday): then the working day before.
export function toWorkingDay(day: string, holidays: ReadonlySet<string>): string {
  if (isWorkingDay(day, holidays)) return day;
  for (let n = dayNumber(day) + 1; n <= dayNumber(day) + 14; n++) {
    const d = fromDayNumber(n);
    if (d > RESCALE_TARGET_END && day <= RESCALE_TARGET_END) break;
    if (isWorkingDay(d, holidays)) return d;
  }
  for (let n = dayNumber(day) - 1; n >= dayNumber(day) - 14; n--) {
    const d = fromDayNumber(n);
    if (isWorkingDay(d, holidays)) return d;
  }
  return day;
}

const toMinutes = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));
const toHHMM = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;

// Work never happens between 00:00 and 06:59, so a time there is an AM/PM
// slip: 12 hours later (01:30 → 13:30). If the end is then still before the
// start, it's 12 hours later when that fits the day and makes at most a
// working day (8 hours) of it; otherwise the start + 1 hour.
export function fixTimes(start: string, end: string | null): { start: string; end: string | null; notes: string[] } {
  const notes: string[] = [];
  let s = toMinutes(start);
  let e = end === null ? null : toMinutes(end);
  if (s < 7 * 60) {
    s += 12 * 60;
    notes.push(`start ${start} read as ${toHHMM(s)}`);
  }
  if (e !== null && e < 7 * 60) {
    const was = e;
    e += 12 * 60;
    notes.push(`end ${toHHMM(was)} read as ${toHHMM(e)}`);
  }
  if (e !== null && e < s) {
    const was = e;
    const later = e + 12 * 60;
    e = later <= 23 * 60 + 59 && later > s && later - s <= 8 * 60 ? later : Math.min(s + 60, 23 * 60 + 59);
    notes.push(`end ${toHHMM(was)} was before the start; now ${toHHMM(e)}`);
  }
  return { start: toHHMM(s), end: e === null ? null : toHHMM(e), notes };
}

// ---- One step ----

export const muscatDay = (d: Date) => new Date(d.getTime() + 4 * 3_600_000).toISOString().slice(0, 10);
export const muscatTime = (d: Date) => new Date(d.getTime() + 4 * 3_600_000).toISOString().slice(11, 16);
export const atMuscat = (day: string, hhmm: string) => new Date(`${day}T${hhmm}:00+04:00`);

export type RescaleStepIn = { isTentative: boolean; startAt: Date; endAt: Date | null };
export type RescaleStepOut = { startAt: Date; endAt: Date | null; notes: string[]; changed: boolean };

// A task or meeting: its day moves (to a working day), its times stay but
// are fixed. A tentative step (a whole-day span, 00:00 to 23:59) moves both
// its days and keeps its times. A step after 2027 is left as it is.
export function rescaleStep(step: RescaleStepIn, spanStart: string, holidays: ReadonlySet<string>): RescaleStepOut {
  const startDay = muscatDay(step.startAt);
  if (startDay > RESCALE_TARGET_END) return { startAt: step.startAt, endAt: step.endAt, notes: [], changed: false };
  const notes: string[] = [];
  const mapped = rescaleDay(startDay, spanStart);
  const newStartDay = toWorkingDay(mapped, holidays);
  if (newStartDay !== mapped) notes.push(`moved off ${new Date(`${mapped}T00:00:00Z`).toLocaleDateString("en-GB", { weekday: "long", timeZone: "UTC" })} ${mapped}`);
  const endDay = step.endAt ? muscatDay(step.endAt) : null;

  let startAt: Date;
  let endAt: Date | null;
  if (step.isTentative) {
    startAt = atMuscat(newStartDay, muscatTime(step.startAt));
    if (step.endAt && endDay) {
      const newEndDay = rescaleDay(endDay, spanStart) < newStartDay ? newStartDay : rescaleDay(endDay, spanStart);
      endAt = atMuscat(newEndDay, muscatTime(step.endAt));
    } else {
      endAt = null;
    }
  } else {
    const sameDay = endDay === null || endDay === startDay;
    const times = sameDay
      ? fixTimes(muscatTime(step.startAt), step.endAt ? muscatTime(step.endAt) : null)
      : { ...fixTimes(muscatTime(step.startAt), null), end: step.endAt ? muscatTime(step.endAt) : null };
    notes.push(...times.notes);
    startAt = atMuscat(newStartDay, times.start);
    if (step.endAt && endDay) {
      const newEndDay = sameDay ? newStartDay : rescaleDay(endDay, spanStart) < newStartDay ? newStartDay : rescaleDay(endDay, spanStart);
      endAt = atMuscat(newEndDay, times.end!);
      if (endAt < startAt) endAt = new Date(startAt.getTime() + 3_600_000);
    } else {
      endAt = null;
    }
  }
  const changed = startAt.getTime() !== step.startAt.getTime() || (endAt?.getTime() ?? null) !== (step.endAt?.getTime() ?? null);
  return { startAt, endAt, notes, changed };
}
