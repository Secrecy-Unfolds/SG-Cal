import { describe, expect, it } from "vitest";
import {
  agreementTiming,
  commissionAmount,
  commissionStatus,
  commissionSummary,
  coverageWarnings,
  parseCrmCommissionInput,
  parseCrmCommissionPaidInput,
  parseCrmDdDecisionInput,
  parseCrmDueDiligenceInput,
  parseCrmPartnerInput,
  partnerDashboardFigures,
  partnerEligibility,
  renewalReminderDue,
  termsLabel,
  type CommissionSummaryRow,
} from "@/lib/crmPartnersDisplay";

// Customer Relations item 11 (0.5.124): partners and their commission. The
// checks, the working-out and the reminder's timing; "today" is 2026-12-21.
const TODAY = "2026-12-21";

describe("parseCrmPartnerInput", () => {
  it("takes an agent's agreement, dropping repeated territories and ordering the types", () => {
    const r = parseCrmPartnerInput({
      kind: "agent",
      territories: ["Kenya", "kenya", " Tanzania "],
      customerTypes: ["coast_guard", "navy"],
      exclusive: true,
      basis: "percent",
      percent: "7.5",
      startsOn: "2026-01-01",
      endsOn: "2027-12-31",
      registrationNo: " CA-123 ",
      notes: "Paid after the customer pays",
    });
    expect(r).toEqual({
      input: {
        kind: "agent",
        territories: ["Kenya", "Tanzania"],
        customerTypes: ["navy", "coast_guard"],
        exclusive: true,
        basis: "percent",
        percent: 7.5,
        amount: null,
        currency: "OMR",
        startsOn: "2026-01-01",
        endsOn: "2027-12-31",
        registrationNo: "CA-123",
        notes: "Paid after the customer pays",
      },
    });
  });

  it("takes a referral partner's fixed fee in its currency", () => {
    const r = parseCrmPartnerInput({ kind: "referral", basis: "fixed", amount: "2500", currency: "usd" });
    expect("input" in r && r.input).toMatchObject({ kind: "referral", basis: "fixed", amount: 2500, percent: null, currency: "USD" });
  });

  it("refuses what doesn't make sense", () => {
    expect(parseCrmPartnerInput({ kind: "broker" })).toEqual({ error: "Choose the kind of partner" });
    expect(parseCrmPartnerInput({ customerTypes: ["partner"], percent: 5 })).toEqual({ error: "Choose the customer types again" });
    expect(parseCrmPartnerInput({ basis: "percent", percent: "" })).toEqual({ error: "The commission is a % above 0 and up to 100" });
    expect(parseCrmPartnerInput({ basis: "percent", percent: 0 })).toEqual({ error: "The commission is a % above 0 and up to 100" });
    expect(parseCrmPartnerInput({ basis: "percent", percent: 101 })).toEqual({ error: "The commission is a % above 0 and up to 100" });
    expect(parseCrmPartnerInput({ basis: "percent", percent: 2.1234 })).toEqual({ error: "The % can have up to 3 decimals" });
    expect(parseCrmPartnerInput({ basis: "fixed", amount: 0 })).toEqual({ error: "Enter the fixed fee (more than 0)" });
    expect(parseCrmPartnerInput({ basis: "fixed", amount: 10, currency: "rial" })).toEqual({ error: "The currency is a 3-letter code, e.g. OMR" });
    expect(parseCrmPartnerInput({ percent: 5, startsOn: "2027-01-01", endsOn: "2026-01-01" })).toEqual({
      error: "The agreement can't end before it starts",
    });
    expect(parseCrmPartnerInput({ percent: 5, endsOn: "31/12/2027" })).toEqual({ error: "Choose the end date again" });
  });
});

describe("due diligence", () => {
  it("reads the three checks as true only when ticked", () => {
    expect(parseCrmDueDiligenceInput({ background: true, noOfficials: "yes", antiBribery: true, notes: " ok " })).toEqual({
      background: true,
      noOfficials: false,
      antiBribery: true,
      notes: "ok",
    });
  });

  it("needs a reason to reject", () => {
    expect(parseCrmDdDecisionInput({ decision: "approved" })).toEqual({ input: { decision: "approved", note: "" } });
    expect(parseCrmDdDecisionInput({ decision: "rejected", note: "" })).toEqual({ error: "Say why it's rejected" });
    expect(parseCrmDdDecisionInput({ decision: "maybe" })).toEqual({ error: "Choose Approve or Reject" });
  });
});

describe("parseCrmCommissionInput and parseCrmCommissionPaidInput", () => {
  it("needs the partner only when adding; a % uses the deal's currency", () => {
    expect(parseCrmCommissionInput({ basis: "percent", percent: 5 }, "USD", true)).toEqual({ error: "Choose the partner" });
    expect(parseCrmCommissionInput({ partnerId: 9, basis: "percent", percent: 5 }, "USD", true)).toEqual({
      input: { partnerId: 9, basis: "percent", percent: 5, amount: null, currency: "USD", notes: "" },
    });
    expect(parseCrmCommissionInput({ basis: "fixed", amount: 100 }, "USD", false)).toEqual({
      input: { partnerId: null, basis: "fixed", percent: null, amount: 100, currency: "USD", notes: "" },
    });
  });

  it("needs a payment date up to today", () => {
    expect(parseCrmCommissionPaidInput({ paidOn: "2026-12-20", reference: " TT-1 " }, TODAY)).toEqual({ input: { paidOn: "2026-12-20", reference: "TT-1" } });
    expect(parseCrmCommissionPaidInput({ paidOn: "" }, TODAY)).toEqual({ error: "Choose the date it was paid" });
    expect(parseCrmCommissionPaidInput({ paidOn: "2026-12-22" }, TODAY)).toEqual({ error: "The payment date can't be in the future" });
  });
});

describe("commissionAmount and termsLabel", () => {
  const deal = { value: "24690.000", currency: "OMR" };

  it("works out a % of the deal's value in its currency, to its decimals", () => {
    expect(commissionAmount({ basis: "percent", percent: "5.000", fixed_amount: null, currency: "OMR" }, deal)).toEqual({ amount: 1234.5, currency: "OMR" });
    expect(commissionAmount({ basis: "percent", percent: "3.333", fixed_amount: null, currency: "USD" }, { value: "1000.00", currency: "USD" })).toEqual({
      amount: 33.33,
      currency: "USD",
    });
  });

  it("takes a fixed fee as it is, and the approved amount once approved", () => {
    expect(commissionAmount({ basis: "fixed", percent: null, fixed_amount: "2500.00", currency: "USD" }, deal)).toEqual({ amount: 2500, currency: "USD" });
    expect(
      commissionAmount(
        { basis: "percent", percent: "5", fixed_amount: null, currency: "OMR", approved_amount: "1000.000", approved_currency: "OMR", approved_at: new Date() },
        deal
      )
    ).toEqual({ amount: 1000, currency: "OMR" });
  });

  it("labels the terms", () => {
    expect(termsLabel({ basis: "percent", percent: "7.500" })).toBe("7.5% of the deal's value");
    expect(termsLabel({ basis: "fixed", percent: null })).toBe("Fixed fee");
  });
});

describe("commissionStatus", () => {
  const base = { stage: "proposal" as const, customer_paid: false, approved_at: null, paid_on: null };
  it("follows the deal, then the approval and the payment", () => {
    expect(commissionStatus(base)).toBe("expected");
    expect(commissionStatus({ ...base, stage: "on_hold" })).toBe("expected");
    expect(commissionStatus({ ...base, stage: "lost" })).toBe("lost");
    expect(commissionStatus({ ...base, stage: "won" })).toBe("earned");
    expect(commissionStatus({ ...base, stage: "won", customer_paid: true })).toBe("due");
    expect(commissionStatus({ ...base, stage: "won", approved_at: new Date() })).toBe("approved");
    expect(commissionStatus({ ...base, stage: "won", approved_at: new Date(), paid_on: "2026-12-01" })).toBe("paid");
  });
});

describe("agreements", () => {
  it("knows where an agreement stands", () => {
    expect(agreementTiming({ starts_on: null, ends_on: null }, TODAY)).toBe("open_ended");
    expect(agreementTiming({ starts_on: "2027-01-01", ends_on: null }, TODAY)).toBe("not_started");
    expect(agreementTiming({ starts_on: null, ends_on: "2026-12-20" }, TODAY)).toBe("ended");
    expect(agreementTiming({ starts_on: null, ends_on: "2027-02-19" }, TODAY)).toBe("ending");
    expect(agreementTiming({ starts_on: null, ends_on: "2027-02-20" }, TODAY)).toBe("active");
  });

  it("lets only an approved partner with a running agreement go on a deal", () => {
    expect(partnerEligibility({ dd_decision: "approved", ends_on: null }, TODAY)).toEqual({ ok: true });
    expect(partnerEligibility({ dd_decision: "approved", ends_on: TODAY }, TODAY)).toEqual({ ok: true });
    expect(partnerEligibility({ dd_decision: "pending", ends_on: null }, TODAY)).toEqual({ ok: false, reason: "Its due diligence isn't approved yet" });
    expect(partnerEligibility({ dd_decision: "rejected", ends_on: null }, TODAY)).toEqual({ ok: false, reason: "Its due diligence was rejected" });
    expect(partnerEligibility({ dd_decision: "approved", ends_on: "2026-12-20" }, TODAY)).toEqual({ ok: false, reason: "Its agreement has ended" });
  });

  it("warns when the customer is outside the territory or of a type not covered", () => {
    const p = { territories: ["Kenya", "Tanzania"], customer_types: ["navy"] };
    expect(coverageWarnings(p, { country: "kenya", org_type: "navy" })).toEqual([]);
    expect(coverageWarnings(p, { country: "Oman", org_type: "coast_guard" })).toEqual([
      "Oman isn't in its territory (Kenya, Tanzania)",
      "It doesn't cover this type of customer",
    ]);
    expect(coverageWarnings({ territories: [], customer_types: [] }, { country: "Oman", org_type: "coast_guard" })).toEqual([]);
    expect(coverageWarnings(p, { country: "", org_type: "navy" })).toEqual([]);
  });

  it("reminds once, from 60 days before the end date up to that day", () => {
    expect(renewalReminderDue(null, TODAY, null)).toBeNull();
    expect(renewalReminderDue("2027-02-20", TODAY, null)).toBeNull();
    expect(renewalReminderDue("2027-02-19", TODAY, null)).toBe("2027-02-19");
    expect(renewalReminderDue("2027-02-19", TODAY, "2027-02-19")).toBeNull();
    // A new end date is reminded again.
    expect(renewalReminderDue("2027-01-31", TODAY, "2026-06-30")).toBe("2027-01-31");
    expect(renewalReminderDue("2026-12-20", TODAY, null)).toBeNull();
  });
});

describe("commissionSummary and partnerDashboardFigures", () => {
  const row = (over: Partial<CommissionSummaryRow>): CommissionSummaryRow => ({
    basis: "percent",
    percent: "10",
    fixed_amount: null,
    currency: "OMR",
    approved_amount: null,
    approved_currency: null,
    approved_at: null,
    stage: "proposal",
    value: "1000.000",
    deal_currency: "OMR",
    customer_paid: false,
    paid_on: null,
    ...over,
  });

  it("adds up per status and currency, never across currencies", () => {
    const s = commissionSummary(
      [
        row({}),
        row({ value: "500.00", deal_currency: "USD" }),
        row({ stage: "won" }),
        row({ stage: "won", customer_paid: true, basis: "fixed", fixed_amount: "50.000", percent: null }),
        row({ stage: "won", approved_at: new Date(), approved_amount: "120.000", approved_currency: "OMR" }),
        row({ stage: "won", approved_at: new Date(), approved_amount: "80.000", approved_currency: "OMR", paid_on: "2026-06-01" }),
        // Paid before the 12 months: left out.
        row({ stage: "won", approved_at: new Date(), approved_amount: "999.000", approved_currency: "OMR", paid_on: "2025-01-01" }),
        row({ stage: "lost" }),
      ],
      "2025-12-21"
    );
    expect(s.expected).toEqual({ count: 2, money: { OMR: 100, USD: 50 } });
    expect(s.toApprove).toEqual({ count: 2, money: { OMR: 150 }, due: 1 });
    expect(s.toPay).toEqual({ count: 1, money: { OMR: 120 } });
    expect(s.paidSince).toEqual({ count: 1, money: { OMR: 80 } });
  });

  it("counts agreements ending soon and decisions waiting", () => {
    const f = partnerDashboardFigures(
      [
        { starts_on: null, ends_on: "2027-01-10", dd_decision: "approved" },
        { starts_on: null, ends_on: null, dd_decision: "pending" },
        { starts_on: null, ends_on: "2026-01-01", dd_decision: "rejected" },
      ],
      [],
      TODAY,
      "2025-12-21"
    );
    expect(f).toMatchObject({ partners: 3, ending: 1, ddPending: 1, since: "2025-12-21" });
  });
});
