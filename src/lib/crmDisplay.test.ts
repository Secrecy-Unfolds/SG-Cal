import { describe, expect, it } from "vitest";
import {
  bidScoreSummary,
  orderUnitPriceFromQuoteLine,
  parseCrmQuoteInput,
  quoteLineAmounts,
  quoteNumber,
  quoteShownStatus,
  quoteTotals,
  parseCrmAccountInput,
  parseCrmBidDecisionInput,
  parseCrmTenderInput,
  parseCrmActivityInput,
  parseCrmContactInput,
  parseCrmOpportunityInput,
  probabilityForStage,
  stageTotals,
  weightedValue,
} from "./crmDisplay";

describe("parseCrmAccountInput", () => {
  const ok = { name: " Royal Navy of Oman ", orgType: "navy", status: "prospect" };

  it("trims and fills the blanks", () => {
    const r = parseCrmAccountInput(ok);
    expect(r).toEqual({
      input: {
        name: "Royal Navy of Oman",
        orgType: "navy",
        status: "prospect",
        country: "",
        ownerId: null,
        contact: "",
        email: "",
        address: "",
        vatin: "",
        phone: "",
        website: "",
        notes: "",
      },
    });
  });

  it("needs a name, a known type and a known status", () => {
    expect(parseCrmAccountInput({ ...ok, name: "  " })).toEqual({ error: "Name is required" });
    expect(parseCrmAccountInput({ ...ok, orgType: "army" })).toEqual({ error: "Choose the type" });
    expect(parseCrmAccountInput({ ...ok, status: "won" })).toEqual({ error: "Choose the status" });
  });

  it("upper-cases the VAT number and refuses odd characters", () => {
    const r = parseCrmAccountInput({ ...ok, vatin: " om1100223344 " });
    expect("input" in r && r.input.vatin).toBe("OM1100223344");
    expect(parseCrmAccountInput({ ...ok, vatin: "OM#1" })).toEqual({
      error: "The VAT number can have letters, digits, spaces and hyphens, up to 30",
    });
  });

  it("checks the email and the owner", () => {
    expect(parseCrmAccountInput({ ...ok, email: "not-an-email" })).toEqual({ error: "That email doesn't look right" });
    expect(parseCrmAccountInput({ ...ok, ownerId: "x" })).toEqual({ error: "Choose the owner again" });
    const r = parseCrmAccountInput({ ...ok, ownerId: 7, email: "ops@navy.om" });
    expect("input" in r && r.input.ownerId).toBe(7);
  });
});

describe("parseCrmContactInput", () => {
  it("defaults the decision role to other", () => {
    const r = parseCrmContactInput({ name: "Cdr. Salim" });
    expect("input" in r && r.input.decisionRole).toBe("other");
    expect("input" in r && r.input.isPrimary).toBe(false);
  });

  it("refuses an unknown role, a bad email and no name", () => {
    expect(parseCrmContactInput({ name: "A", decisionRole: "boss" })).toEqual({ error: "Choose the role in the decision" });
    expect(parseCrmContactInput({ name: "A", email: "a@" })).toEqual({ error: "That email doesn't look right" });
    expect(parseCrmContactInput({ name: "" })).toEqual({ error: "Name is required" });
  });
});

describe("pipeline helpers", () => {
  const base = { customerId: 4, name: "6 patrol USVs", stage: "qualified" };

  it("gives the stage's probability when none is sent, and keeps On hold's", () => {
    const r = parseCrmOpportunityInput(base);
    expect("input" in r && r.input.probability).toBe(25);
    expect(probabilityForStage("on_hold", 40)).toBe(40);
    expect(probabilityForStage("won", 40)).toBe(100);
  });

  it("needs a reason for Lost, and drops it otherwise", () => {
    expect(parseCrmOpportunityInput({ ...base, stage: "lost" })).toEqual({ error: "Say why it was lost" });
    const r = parseCrmOpportunityInput({ ...base, lostReason: "price" });
    expect("input" in r && r.input.lostReason).toBe("");
  });

  it("checks value, currency, probability and date", () => {
    expect(parseCrmOpportunityInput({ ...base, value: -1 })).toEqual({ error: "The value can't be negative" });
    expect(parseCrmOpportunityInput({ ...base, currency: "RO" })).toEqual({ error: "The currency is a 3-letter code, e.g. OMR" });
    expect(parseCrmOpportunityInput({ ...base, probability: 101 })).toEqual({
      error: "Probability is a whole number from 0 to 100",
    });
    expect(parseCrmOpportunityInput({ ...base, expectedCloseOn: "15/12/2026" })).toEqual({
      error: "Choose the expected close date again",
    });
    const r = parseCrmOpportunityInput({ ...base, value: "250000", currency: "usd", expectedCloseOn: "2027-03-31" });
    expect("input" in r && [r.input.value, r.input.currency, r.input.expectedCloseOn]).toEqual([250000, "USD", "2027-03-31"]);
  });

  it("totals each stage per currency, with the weighted value", () => {
    const t = stageTotals([
      { stage: "proposal", value: "100000.000", currency: "OMR", probability: 50 },
      { stage: "proposal", value: 20000, currency: "OMR", probability: 40 },
      { stage: "proposal", value: 5000, currency: "USD", probability: 50 },
      { stage: "won", value: 7, currency: "OMR", probability: 100 },
    ]);
    expect(t.proposal.count).toBe(3);
    expect(t.proposal.byCurrency.OMR).toEqual({ value: 120000, weighted: 58000 });
    expect(t.proposal.byCurrency.USD).toEqual({ value: 5000, weighted: 2500 });
    expect(t.won.count).toBe(1);
    expect(t.identified.count).toBe(0);
  });

  it("weights to the thousandth", () => {
    expect(weightedValue(1.235, 50)).toBe(0.618);
  });
});

describe("parseCrmActivityInput", () => {
  const base = { kind: "demo", date: "2026-12-20", time: "10:00", subject: "Sea-trial demo" };

  it("gives a timed kind a 60-minute default and none to an email", () => {
    const demo = parseCrmActivityInput(base);
    expect("input" in demo && demo.input.durationMinutes).toBe(60);
    const email = parseCrmActivityInput({ ...base, kind: "email", durationMinutes: 30 });
    expect("input" in email && email.input.durationMinutes).toBe(null);
  });

  it("puts only a timed kind with our people on the Calendar", () => {
    expect(parseCrmActivityInput({ ...base, onCalendar: true })).toEqual({
      error: "Choose who from our side attends, to put it on the Calendar",
    });
    const ok = parseCrmActivityInput({ ...base, onCalendar: true, userIds: [3, "3", 5] });
    expect("input" in ok && [ok.input.onCalendar, ok.input.userIds]).toEqual([true, [3, 5]]);
    const email = parseCrmActivityInput({ ...base, kind: "email", onCalendar: true });
    expect("input" in email && email.input.onCalendar).toBe(false);
  });

  it("refuses bad dates, times, kinds and lengths", () => {
    expect(parseCrmActivityInput({ ...base, kind: "lunch" })).toEqual({ error: "Choose what kind of contact it was" });
    expect(parseCrmActivityInput({ ...base, time: "25:00" })).toEqual({ error: "Choose the time" });
    expect(parseCrmActivityInput({ ...base, followUpOn: "next week" })).toEqual({ error: "The follow-up date isn't a valid date" });
    expect(parseCrmActivityInput({ ...base, durationMinutes: 2 })).toEqual({ error: "The length is 5 minutes to 24 hours" });
    expect(parseCrmActivityInput({ ...base, subject: " " })).toEqual({ error: "Say what it was about" });
  });
});

describe("tender bid / no-bid", () => {
  const all = { fit: 4, competition: 3, cost: 4, strategic: 5 };

  it("totals the scorecard and suggests, only when all four are scored", () => {
    expect(bidScoreSummary(all)).toEqual({ total: 16, suggestion: "Strong case to bid" });
    expect(bidScoreSummary({ ...all, strategic: 1 })).toEqual({ total: 12, suggestion: "Borderline: discuss it" });
    expect(bidScoreSummary({ fit: 2, competition: 2, cost: 3, strategic: 3 })?.suggestion).toBe("Weak: consider no bid");
    expect(bidScoreSummary({ ...all, cost: null })).toBe(null);
  });

  it("needs all four scores to decide, and a reason for No bid", () => {
    expect(parseCrmBidDecisionInput({ decision: "bid", scores: { fit: 4 } })).toEqual({ error: "Score all four before deciding" });
    expect(parseCrmBidDecisionInput({ decision: "no_bid", scores: all })).toEqual({ error: "Say why we're not bidding" });
    expect(parseCrmBidDecisionInput({ decision: "bid", scores: { ...all, fit: 6 } })).toEqual({ error: "Score capability fit from 1 to 5" });
    const ok = parseCrmBidDecisionInput({ decision: "pending", scores: { fit: "3" } });
    expect("input" in ok && ok.input.scores).toEqual({ fit: 3, competition: null, cost: null, strategic: null });
  });

  it("reads the tender details", () => {
    const r = parseCrmTenderInput({ reference: " MOD/2026/14 ", submissionDate: "2027-01-20", bidBondRequired: true, bidBondAmount: "2500" });
    expect("input" in r && [r.input.reference, r.input.submissionTime, r.input.bidBondAmount]).toEqual(["MOD/2026/14", "12:00", 2500]);
    const noBond = parseCrmTenderInput({ bidBondRequired: false, bidBondAmount: "9" });
    expect("input" in noBond && noBond.input.bidBondAmount).toBe(null);
    expect(parseCrmTenderInput({ submissionDate: "20/01/2027" })).toEqual({ error: "Choose the submission date again" });
  });
});

describe("quotations", () => {
  it("numbers by opportunity and version", () => {
    expect(quoteNumber(5, 2)).toBe("QT-00005-2");
  });

  it("shows a sent quotation past its date as Expired", () => {
    expect(quoteShownStatus("sent", "2026-12-14", "2026-12-15")).toBe("expired");
    expect(quoteShownStatus("sent", "2026-12-15", "2026-12-15")).toBe("sent");
    expect(quoteShownStatus("draft", "2026-01-01", "2026-12-15")).toBe("draft");
    expect(quoteShownStatus("sent", null, "2026-12-15")).toBe("sent");
  });

  it("takes the discount before VAT, to the baisa", () => {
    const a = quoteLineAmounts({ quantity: 3, unitPrice: 1000.5, discountPct: 10, vatType: "standard" }, "OMR");
    expect(a).toEqual({ gross: 3001.5, discount: 300.15, net: 2701.35, vatRate: 5, vat: 135.068 });
    const zero = quoteLineAmounts({ quantity: 1, unitPrice: 50, discountPct: 0, vatType: "zero_rated" }, "OMR");
    expect([zero.net, zero.vat]).toEqual([50, 0]);
  });

  it("totals the lines", () => {
    const t = quoteTotals(
      [
        { quantity: 2, unitPrice: 100, discountPct: 0, vatType: "standard" },
        { quantity: 1, unitPrice: 200, discountPct: 50, vatType: "exempt" },
      ],
      "OMR"
    );
    expect(t).toEqual({ gross: 400, discount: 100, subtotal: 300, vat: 10, total: 310 });
  });

  it("gives an order line the net unit price", () => {
    expect(orderUnitPriceFromQuoteLine(2701.35, 3, "OMR")).toBe(900.45);
  });

  it("checks the quotation's input", () => {
    const base = { quoteDate: "2026-12-15", lines: [{ description: "USV", quantity: 1, unitPrice: 100 }] };
    const ok = parseCrmQuoteInput(base);
    expect("input" in ok && [ok.input.currency, ok.input.lines[0].vatType, ok.input.lines[0].discountPct]).toEqual(["OMR", "standard", 0]);
    expect(parseCrmQuoteInput({ ...base, lines: [] })).toEqual({ error: "Add at least one line" });
    expect(parseCrmQuoteInput({ ...base, validUntil: "2026-12-01" })).toEqual({ error: "It can't expire before its own date" });
    expect(parseCrmQuoteInput({ ...base, lines: [{ description: "x", quantity: 1, unitPrice: 1, discountPct: 120 }] })).toEqual({
      error: "Line 1: the discount is 0 to 100%",
    });
    expect(parseCrmQuoteInput({ ...base, lines: [{ description: "x", quantity: 1.555, unitPrice: 1 }] })).toEqual({
      error: "Line 1: the quantity can have at most 2 decimals",
    });
    expect(parseCrmQuoteInput({ ...base, lines: [{ description: "x", quantity: 1, unitPrice: 1, vatType: "luxury" }] })).toEqual({
      error: "Line 1: choose the VAT type",
    });
  });
});
