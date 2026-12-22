import { describe, expect, it } from "vitest";
import {
  crmDashboardFigures,
  crmForecastMonths,
  crmMonthLabel,
  crmWinRate,
  crmYearBefore,
  type CrmDashboardOpportunity,
} from "@/lib/crmDashboard";

const TODAY = "2026-12-17";

function opp(p: Partial<CrmDashboardOpportunity>): CrmDashboardOpportunity {
  return {
    stage: "identified",
    value: "0",
    currency: "OMR",
    probability: 10,
    expected_close_on: null,
    closed_on: null,
    owner_id: null,
    owner_name: null,
    ...p,
  };
}

describe("crm dashboard helpers", () => {
  it("lists the forecast months from today's month, across the year end", () => {
    expect(crmForecastMonths(TODAY, 3)).toEqual(["2026-12", "2027-01", "2027-02"]);
    expect(crmMonthLabel("2027-01")).toBe("Jan 2027");
  });

  it("goes back a year for the win rate, 29 February to the 28th", () => {
    expect(crmYearBefore(TODAY)).toBe("2025-12-17");
    expect(crmYearBefore("2028-02-29")).toBe("2027-02-28");
  });

  it("works out the win rate as a whole percent, none when nothing closed", () => {
    expect(crmWinRate(2, 1)).toBe(67);
    expect(crmWinRate(0, 0)).toBeNull();
    expect(crmWinRate(0, 3)).toBe(0);
  });
});

describe("crmDashboardFigures", () => {
  const rows: CrmDashboardOpportunity[] = [
    // open, OMR, this month and next
    opp({ stage: "proposal", value: "12000.000", probability: 50, expected_close_on: "2026-12-30", owner_id: 1, owner_name: "Ali" }),
    opp({ stage: "negotiation", value: "1000.000", probability: 75, expected_close_on: "2027-01-10", owner_id: 1, owner_name: "Ali" }),
    // open, past its expected close
    opp({ stage: "qualified", value: "400.000", probability: 25, expected_close_on: "2026-12-01", owner_id: 2, owner_name: "Sara" }),
    // open, USD, beyond the window; and one with no date and no owner
    opp({ stage: "identified", value: "5000.00", currency: "USD", probability: 10, expected_close_on: "2027-09-01", owner_id: 2, owner_name: "Sara" }),
    opp({ stage: "identified", value: "200.000", probability: 10 }),
    // on hold: by stage only
    opp({ stage: "on_hold", value: "9000.000", probability: 40, expected_close_on: "2027-01-05", owner_id: 1, owner_name: "Ali" }),
    // closed in the last year: 2 won, 1 lost; one won too long ago
    opp({ stage: "won", value: "3000.000", probability: 100, closed_on: "2026-06-01", owner_id: 1, owner_name: "Ali" }),
    opp({ stage: "won", value: "500.000", probability: 100, closed_on: "2025-12-17", owner_id: 2, owner_name: "Sara" }),
    opp({ stage: "lost", value: "800.000", probability: 0, closed_on: "2026-03-01", owner_id: 2, owner_name: "Sara" }),
    opp({ stage: "won", value: "7000.000", probability: 100, closed_on: "2025-12-16", owner_id: 1, owner_name: "Ali" }),
  ];
  const followUps = [
    { id: 1, follow_up_on: "2026-12-17" },
    { id: 2, follow_up_on: "2026-12-10" },
    { id: 3, follow_up_on: "2026-12-02" },
    { id: 4, follow_up_on: "2026-12-20" },
  ];
  const f = crmDashboardFigures(rows, followUps, TODAY);

  it("counts the open deals, without On hold, per currency", () => {
    expect(f.open.count).toBe(5);
    expect(f.open.money).toEqual({
      OMR: { value: 13600, weighted: 6000 + 750 + 100 + 20 },
      USD: { value: 5000, weighted: 500 },
    });
  });

  it("totals each board stage, On hold included", () => {
    const by = Object.fromEntries(f.byStage.map((s) => [s.stage, s]));
    expect(f.byStage.map((s) => s.stage)).toEqual(["identified", "qualified", "proposal", "negotiation", "on_hold"]);
    expect(by.identified.count).toBe(2);
    expect(by.identified.money).toEqual({ USD: { value: 5000, weighted: 500 }, OMR: { value: 200, weighted: 20 } });
    expect(by.on_hold).toEqual({ stage: "on_hold", count: 1, money: { OMR: { value: 9000, weighted: 3600 } } });
  });

  it("buckets the forecast: past, six months, later and no date", () => {
    expect(f.forecast.map((b) => b.key)).toEqual(["past", "2026-12", "2027-01", "2027-02", "2027-03", "2027-04", "2027-05", "later", "none"]);
    const by = Object.fromEntries(f.forecast.map((b) => [b.key, b]));
    expect(by.past.count).toBe(1);
    expect(by.past.money.OMR.weighted).toBe(100);
    expect(by["2026-12"].money.OMR).toEqual({ value: 12000, weighted: 6000 });
    // On hold's January close isn't in the forecast
    expect(by["2027-01"].count).toBe(1);
    expect(by["2027-01"].money.OMR.weighted).toBe(750);
    expect(by.later.money).toEqual({ USD: { value: 5000, weighted: 500 } });
    expect(by.none.count).toBe(1);
    expect(f.mainCurrency).toBe("OMR");
  });

  it("works out the win rate over the last 12 months, today's date a year back included", () => {
    expect(f.win).toEqual({ since: "2025-12-17", won: 2, lost: 1, rate: 67, wonValue: { OMR: 3500 } });
  });

  it("lists owners with open and won deals, No owner last", () => {
    expect(f.owners.map((o) => [o.name, o.open, o.won])).toEqual([
      ["Ali", 2, 1],
      ["Sara", 2, 1],
      ["No owner", 1, 0],
    ]);
    expect(f.owners[0].openMoney).toEqual({ OMR: { value: 13000, weighted: 6750 } });
    expect(f.owners[1].wonMoney).toEqual({ OMR: 500 });
  });

  it("lists overdue follow-ups oldest first and counts today's", () => {
    expect(f.overdueFollowUps.map((x) => x.id)).toEqual([3, 2]);
    expect(f.dueToday).toBe(1);
  });

  it("draws the forecast in the most common currency when nothing open is in OMR", () => {
    const g = crmDashboardFigures(
      [
        opp({ stage: "proposal", value: "10", currency: "USD", probability: 50 }),
        opp({ stage: "proposal", value: "10", currency: "EUR", probability: 50 }),
        opp({ stage: "qualified", value: "10", currency: "EUR", probability: 50 }),
      ],
      [],
      TODAY
    );
    expect(g.mainCurrency).toBe("EUR");
    expect(crmDashboardFigures([], [], TODAY).mainCurrency).toBe("OMR");
    expect(crmDashboardFigures([], [], TODAY).win.rate).toBeNull();
  });
});
