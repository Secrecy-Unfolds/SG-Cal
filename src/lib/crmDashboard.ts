// Customer Relations, item 6 (0.5.118, docs/erp-v6-roadmap.md "The user's
// list of 2026-12-15"): the figures for the CRM part of the Sales
// Dashboard. Pure (no database), worked out from the whole pipeline
// (listCrmOpportunities) and the open follow-ups (listOpenCrmFollowUps),
// which the page already reads in one go. Amounts are kept per currency and
// never added across currencies.
import { CRM_BOARD_STAGES, weightedValue, type CrmStage } from "@/lib/crmDisplay";

// The stages still being worked. On hold is paused: it's shown by stage but
// left out of the open pipeline, the forecast and the per-owner figures.
export const CRM_OPEN_STAGES: readonly CrmStage[] = ["identified", "qualified", "proposal", "negotiation"];

// Per currency: the value and the weighted value (value × probability).
export type CrmMoney = Record<string, { value: number; weighted: number }>;

export type CrmDashboardOpportunity = {
  stage: CrmStage;
  value: number | string;
  currency: string;
  probability: number;
  expected_close_on: string | null;
  closed_on: string | null;
  owner_id: number | null;
  owner_name: string | null;
};

export type CrmForecastBucket = {
  // "past", a month as "YYYY-MM", "later" or "none"
  key: string;
  label: string;
  count: number;
  money: CrmMoney;
};

export type CrmOwnerFigures = {
  ownerId: number | null;
  name: string;
  open: number;
  openMoney: CrmMoney;
  won: number;
  wonMoney: Record<string, number>;
};

export type CrmDashboardFigures<F> = {
  open: { count: number; money: CrmMoney };
  byStage: { stage: CrmStage; count: number; money: CrmMoney }[];
  // The currency the forecast's bars are drawn in: OMR when any open deal
  // is in it, else the one with the most open deals. Others are in the text.
  mainCurrency: string;
  forecast: CrmForecastBucket[];
  win: { since: string; won: number; lost: number; rate: number | null; wonValue: Record<string, number> };
  owners: CrmOwnerFigures[];
  // Open follow-ups due before today (oldest first), and how many are due today.
  overdueFollowUps: F[];
  dueToday: number;
};

const MONTH_NAMES = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function round3(n: number): number {
  return Math.round(n * 1000) / 1000;
}

function addMoney(m: CrmMoney, currency: string, value: number, probability: number): void {
  const c = (m[currency] ??= { value: 0, weighted: 0 });
  c.value = round3(c.value + value);
  c.weighted = round3(c.weighted + weightedValue(value, probability));
}

// "2026-12" → "Dec 2026".
export function crmMonthLabel(key: string): string {
  const [y, m] = key.split("-").map(Number);
  return `${MONTH_NAMES[m - 1]} ${y}`;
}

// The month keys from today's month on, `count` of them.
export function crmForecastMonths(today: string, count: number): string[] {
  let y = Number(today.slice(0, 4));
  let m = Number(today.slice(5, 7));
  const out: string[] = [];
  for (let i = 0; i < count; i++) {
    out.push(`${y}-${String(m).padStart(2, "0")}`);
    m += 1;
    if (m > 12) {
      m = 1;
      y += 1;
    }
  }
  return out;
}

// The same date a year back (29 February → 28 February), the start of the
// win rate's window.
export function crmYearBefore(today: string): string {
  const y = Number(today.slice(0, 4)) - 1;
  const md = today.slice(5) === "02-29" ? "02-28" : today.slice(5);
  return `${y}-${md}`;
}

// Won ÷ (won + lost), as a whole percent; null when nothing has closed.
export function crmWinRate(won: number, lost: number): number | null {
  return won + lost === 0 ? null : Math.round((won / (won + lost)) * 100);
}

export function crmDashboardFigures<F extends { follow_up_on: string }>(
  opportunities: CrmDashboardOpportunity[],
  followUps: F[],
  today: string,
  months = 6
): CrmDashboardFigures<F> {
  const open = { count: 0, money: {} as CrmMoney };
  const stageMap = new Map<CrmStage, { count: number; money: CrmMoney }>(CRM_BOARD_STAGES.map((s) => [s, { count: 0, money: {} }]));
  const monthKeys = crmForecastMonths(today, months);
  const lastMonth = monthKeys[monthKeys.length - 1];
  const buckets = new Map<string, CrmForecastBucket>([
    ["past", { key: "past", label: "Past its expected close", count: 0, money: {} }],
    ...monthKeys.map((k): [string, CrmForecastBucket] => [k, { key: k, label: crmMonthLabel(k), count: 0, money: {} }]),
    ["later", { key: "later", label: "Later", count: 0, money: {} }],
    ["none", { key: "none", label: "No close date", count: 0, money: {} }],
  ]);
  const since = crmYearBefore(today);
  const win = { since, won: 0, lost: 0, rate: null as number | null, wonValue: {} as Record<string, number> };
  const owners = new Map<number | null, CrmOwnerFigures>();
  const owner = (o: CrmDashboardOpportunity) => {
    let row = owners.get(o.owner_id);
    if (!row) {
      row = { ownerId: o.owner_id, name: o.owner_id === null ? "No owner" : o.owner_name ?? "—", open: 0, openMoney: {}, won: 0, wonMoney: {} };
      owners.set(o.owner_id, row);
    }
    return row;
  };
  const openByCurrency = new Map<string, number>();

  for (const o of opportunities) {
    const value = Number(o.value) || 0;
    const stageRow = stageMap.get(o.stage);
    if (stageRow) {
      stageRow.count += 1;
      addMoney(stageRow.money, o.currency, value, o.probability);
    }
    if (CRM_OPEN_STAGES.includes(o.stage)) {
      open.count += 1;
      addMoney(open.money, o.currency, value, o.probability);
      openByCurrency.set(o.currency, (openByCurrency.get(o.currency) ?? 0) + 1);
      const close = o.expected_close_on;
      const key = !close ? "none" : close < today ? "past" : close.slice(0, 7) > lastMonth ? "later" : close.slice(0, 7);
      const b = buckets.get(key)!;
      b.count += 1;
      addMoney(b.money, o.currency, value, o.probability);
      const ow = owner(o);
      ow.open += 1;
      addMoney(ow.openMoney, o.currency, value, o.probability);
    } else if ((o.stage === "won" || o.stage === "lost") && o.closed_on && o.closed_on >= since && o.closed_on <= today) {
      if (o.stage === "won") {
        win.won += 1;
        win.wonValue[o.currency] = round3((win.wonValue[o.currency] ?? 0) + value);
        const ow = owner(o);
        ow.won += 1;
        ow.wonMoney[o.currency] = round3((ow.wonMoney[o.currency] ?? 0) + value);
      } else {
        win.lost += 1;
      }
    }
  }
  win.rate = crmWinRate(win.won, win.lost);

  const mainCurrency = openByCurrency.has("OMR")
    ? "OMR"
    : [...openByCurrency.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]?.[0] ?? "OMR";

  const ownerRows = [...owners.values()].sort((a, b) => {
    if ((a.ownerId === null) !== (b.ownerId === null)) return a.ownerId === null ? 1 : -1;
    return b.open - a.open || b.won - a.won || a.name.localeCompare(b.name);
  });

  return {
    open,
    byStage: CRM_BOARD_STAGES.map((s) => ({ stage: s, ...stageMap.get(s)! })),
    mainCurrency,
    forecast: [...buckets.values()],
    win,
    owners: ownerRows,
    overdueFollowUps: followUps.filter((f) => f.follow_up_on < today).sort((a, b) => (a.follow_up_on < b.follow_up_on ? -1 : a.follow_up_on > b.follow_up_on ? 1 : 0)),
    dueToday: followUps.filter((f) => f.follow_up_on === today).length,
  };
}
