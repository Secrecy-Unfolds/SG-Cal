import { describe, expect, it } from "vitest";
import {
  crmEventResults,
  eventTiming,
  leadFollowUpDueOn,
  leadReminderDue,
  parseCrmEventInput,
  parseCrmLeadConvertInput,
  parseCrmLeadInput,
} from "@/lib/crmEventsDisplay";

// Customer Relations item 10 (0.5.121): exhibitions and campaigns, and the
// leads captured at them.

describe("an event's timing and its leads' follow-up", () => {
  it("is upcoming, on now, or past", () => {
    expect(eventTiming("2027-02-17", "2027-02-21", "2026-12-19")).toBe("upcoming");
    expect(eventTiming("2027-02-17", "2027-02-21", "2027-02-21")).toBe("now");
    expect(eventTiming("2027-02-17", "2027-02-21", "2027-02-22")).toBe("past");
  });

  it("reminds a lead still New from a week after the event ends, once", () => {
    expect(leadFollowUpDueOn("2027-02-21")).toBe("2027-02-28");
    expect(leadReminderDue({ status: "new", reminded: false }, "2027-02-21", "2027-02-27")).toBe(false);
    expect(leadReminderDue({ status: "new", reminded: false }, "2027-02-21", "2027-02-28")).toBe(true);
    expect(leadReminderDue({ status: "new", reminded: true }, "2027-02-21", "2027-03-05")).toBe(false);
    expect(leadReminderDue({ status: "contacted", reminded: false }, "2027-02-21", "2027-03-05")).toBe(false);
  });
});

describe("an event's results", () => {
  it("counts leads by status, the pipeline and won value per currency, and the cost per lead", () => {
    const r = crmEventResults(
      { cost: "12000.000" },
      [{ status: "new" }, { status: "contacted" }, { status: "converted" }, { status: "converted" }, { status: "discarded" }],
      [
        { stage: "qualified", value: "50000.000", currency: "OMR" },
        { stage: "won", value: "20000.000", currency: "OMR" },
        { stage: "negotiation", value: "8000.00", currency: "USD" },
        { stage: "lost", value: "9000.000", currency: "OMR" },
      ]
    );
    expect(r).toEqual({
      leads: 5,
      byStatus: { new: 1, contacted: 1, converted: 2, discarded: 1 },
      opportunities: 4,
      pipeline: { OMR: 50000, USD: 8000 },
      won: 1,
      wonValue: { OMR: 20000 },
      costPerLead: 2400,
    });
  });

  it("has no cost per lead without a cost or without leads", () => {
    expect(crmEventResults({ cost: null }, [{ status: "new" }], []).costPerLead).toBeNull();
    expect(crmEventResults({ cost: 500 }, [], []).costPerLead).toBeNull();
  });
});

describe("the input checks", () => {
  it("checks an event: a name, real dates in order, a cost and currency, the team", () => {
    expect(parseCrmEventInput({ name: " ZZ IDEX ", startsOn: "2027-02-17", endsOn: "2027-02-21", cost: "12000", currency: "omr", staffIds: [3, "4", 3] })).toEqual({
      input: {
        name: "ZZ IDEX",
        kind: "exhibition",
        startsOn: "2027-02-17",
        endsOn: "2027-02-21",
        location: "",
        cost: 12000,
        currency: "OMR",
        goal: "",
        notes: "",
        ownerId: null,
        staffIds: [3, 4],
        onCalendar: true,
      },
    });
    expect(parseCrmEventInput({ name: "x", startsOn: "2027-02-17" })).toMatchObject({ input: { endsOn: "2027-02-17" } });
    expect(parseCrmEventInput({ name: "x", startsOn: "2027-02-30" })).toEqual({ error: "Choose the start date" });
    expect(parseCrmEventInput({ name: "x", startsOn: "2027-02-17", endsOn: "2027-02-16" })).toEqual({ error: "It can't end before it starts" });
    expect(parseCrmEventInput({ name: "x", startsOn: "2027-02-17", kind: "party" })).toEqual({ error: "Choose the kind" });
    expect(parseCrmEventInput({ name: "x", startsOn: "2027-02-17", cost: -1 })).toEqual({ error: "The cost can't be negative" });
    expect(parseCrmEventInput({ name: "", startsOn: "2027-02-17" })).toEqual({ error: "Name is required" });
  });

  it("checks a lead: a name, a real email", () => {
    expect(parseCrmLeadInput({ personName: " Cdr ZZ ", organization: "ZZ Navy", email: "cdr@zz.example" })).toMatchObject({
      input: { personName: "Cdr ZZ", organization: "ZZ Navy", email: "cdr@zz.example", ownerId: null },
    });
    expect(parseCrmLeadInput({ personName: "" })).toEqual({ error: "The person's name is required" });
    expect(parseCrmLeadInput({ personName: "x", email: "nope" })).toEqual({ error: "That email doesn't look right" });
  });

  it("checks a conversion: a new prospect or an existing customer, and maybe an opportunity", () => {
    expect(parseCrmLeadConvertInput({ target: "new", customerName: "ZZ Navy", orgType: "navy" })).toEqual({
      input: { customerId: null, newCustomer: { name: "ZZ Navy", orgType: "navy", country: "" }, addPerson: true, opportunity: null },
    });
    expect(parseCrmLeadConvertInput({ target: "existing", customerId: "9", addPerson: false, startOpportunity: true, opportunityName: "ZZ Radar", opportunityValue: "5000", opportunityCurrency: "usd" })).toEqual({
      input: { customerId: 9, newCustomer: null, addPerson: false, opportunity: { name: "ZZ Radar", value: 5000, currency: "USD" } },
    });
    expect(parseCrmLeadConvertInput({ target: "existing" })).toEqual({ error: "Choose the customer" });
    expect(parseCrmLeadConvertInput({ target: "new", customerName: "" })).toEqual({ error: "Name the new prospect" });
    expect(parseCrmLeadConvertInput({ target: "new", customerName: "x", startOpportunity: true, opportunityName: "" })).toEqual({ error: "Name the opportunity" });
  });
});
