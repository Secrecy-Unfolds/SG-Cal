import { describe, expect, it } from "vitest";
import {
  assetLabel,
  budgetReminderDue,
  crmOfferAgenda,
  monthYearLabel,
  needToChase,
  nextBudgetWindow,
  parseAreas,
  parseCrmAssetInput,
  parseCrmNeedInput,
  parseCrmProfileInput,
  type CrmAgendaAccount,
  type CrmAgendaAsset,
  type CrmAgendaNeed,
} from "@/lib/crmProfileDisplay";

// Customer Relations item 8 (0.5.120): the customer's profile, what to offer
// and when.

describe("the next budget window", () => {
  it("is this year's preparation month while it hasn't ended, else next year's", () => {
    expect(nextBudgetWindow(3, "2026-12-17")).toEqual({ start: "2027-03-01", inProgress: false, daysUntil: 74 });
    expect(nextBudgetWindow(12, "2026-12-17")).toEqual({ start: "2026-12-01", inProgress: true, daysUntil: -16 });
    expect(nextBudgetWindow(11, "2026-12-17").start).toBe("2027-11-01");
    expect(nextBudgetWindow(6, "2026-01-05")).toEqual({ start: "2026-06-01", inProgress: false, daysUntil: 147 });
    expect(monthYearLabel("2027-03-01")).toBe("March 2027");
  });
});

describe("the budget reminder", () => {
  it("is due from 8 weeks before the window until it starts, once per window", () => {
    // 2027-03-01 is 74 days after 2026-12-17: not yet.
    expect(budgetReminderDue(3, "2026-12-17", null)).toBeNull();
    // 56 days before: due.
    expect(budgetReminderDue(3, "2027-01-04", null)).toBe("2027-03-01");
    expect(budgetReminderDue(3, "2027-02-28", "2026-03-01")).toBe("2027-03-01");
    // Already sent for this window.
    expect(budgetReminderDue(3, "2027-02-10", "2027-03-01")).toBeNull();
    // Too late once the month has begun.
    expect(budgetReminderDue(3, "2027-03-02", null)).toBeNull();
  });
});

describe("the profile's input checks", () => {
  it("takes months 1-12 or blank, and area tags from a list or a line", () => {
    expect(parseCrmProfileInput({ fiscalYearStartMonth: "1", budgetPrepMonth: 6, budgetApprovalMonth: "", budgetNotes: " MoD cycle ", operatingAreas: "Musandam, Gulf of Oman, musandam, , Port of Duqm" })).toEqual({
      input: { fiscalYearStartMonth: 1, budgetPrepMonth: 6, budgetApprovalMonth: null, budgetNotes: "MoD cycle", operatingAreas: ["Musandam", "Gulf of Oman", "Port of Duqm"] },
    });
    expect(parseCrmProfileInput({ budgetPrepMonth: 13 })).toEqual({ error: "Choose the month budget requests are prepared again" });
    expect(parseAreas(["A", "a", "B"])).toEqual(["A", "B"]);
    expect(parseAreas(Array.from({ length: 40 }, (_, i) => `Area ${i}`))).toHaveLength(30);
  });

  it("checks an asset: type, a whole quantity, years, replacement not before service", () => {
    expect(parseCrmAssetInput({ model: "FPB 38", quantity: "4", maker: "ZZ Yard", isOurs: true, inServiceYear: "2012", replacementYear: 2028 })).toEqual({
      input: { assetType: "other", model: "FPB 38", quantity: 4, maker: "ZZ Yard", isOurs: true, inServiceYear: 2012, replacementYear: 2028, notes: "" },
    });
    expect(parseCrmAssetInput({ assetType: "submarine" })).toEqual({ error: "Choose the type" });
    expect(parseCrmAssetInput({ quantity: 0 })).toEqual({ error: "How many must be a whole number from 1" });
    expect(parseCrmAssetInput({ inServiceYear: "12" })).toEqual({ error: "In service since must be a year, like 2018" });
    expect(parseCrmAssetInput({ inServiceYear: 2020, replacementYear: 2019 })).toEqual({ error: "Replacement due can't be before it went into service" });
  });

  it("checks a need: what, priority (Medium when blank), an optional opportunity", () => {
    expect(parseCrmNeedInput({ need: " Coastal surveillance ", opportunityId: "7" })).toEqual({
      input: { need: "Coastal surveillance", priority: "medium", opportunityId: 7, notes: "" },
    });
    expect(parseCrmNeedInput({ need: "" })).toEqual({ error: "Say what they need" });
    expect(parseCrmNeedInput({ need: "x", priority: "urgent" })).toEqual({ error: "Choose the priority" });
    expect(parseCrmNeedInput({ need: "x", opportunityId: "abc" })).toEqual({ error: "Choose the opportunity again" });
  });
});

describe("what to offer and when", () => {
  const account = (id: number, name: string, prep: number | null): CrmAgendaAccount => ({
    customer_id: id,
    customer_name: name,
    owner_name: "ZZ Ali",
    budget_prep_month: prep,
    budget_approval_month: null,
  });
  const asset = (id: number, year: number | null, over: Partial<CrmAgendaAsset> = {}): CrmAgendaAsset => ({
    id,
    customer_id: 1,
    customer_name: "ZZ Navy",
    asset_type: "patrol_boat",
    model: "",
    quantity: 1,
    maker: "",
    is_ours: false,
    replacement_year: year,
    ...over,
  });
  const need = (id: number, priority: CrmAgendaNeed["priority"], opp: number | null, stage: string | null, name = "ZZ Navy"): CrmAgendaNeed => ({
    id,
    customer_id: 1,
    customer_name: name,
    need: `Need ${id}`,
    priority,
    opportunity_id: opp,
    opportunity_name: opp ? "ZZ Opp" : null,
    opportunity_stage: stage,
  });

  it("lists the budget windows in progress or within 90 days, soonest first", () => {
    const agenda = crmOfferAgenda(
      { accounts: [account(1, "ZZ B", 3), account(2, "ZZ A", 12), account(3, "ZZ C", 6), account(4, "ZZ D", null), account(5, "ZZ E", 1)], assets: [], needs: [] },
      "2026-12-17"
    );
    expect(agenda.budgetWindows.map((w) => [w.customer_name, w.start, w.inProgress])).toEqual([
      ["ZZ A", "2026-12-01", true],
      ["ZZ E", "2027-01-01", false],
      ["ZZ B", "2027-03-01", false],
    ]);
  });

  it("lists the assets due for replacement within 2 years, overdue ones flagged", () => {
    const agenda = crmOfferAgenda({ accounts: [], assets: [asset(1, 2028), asset(2, 2029), asset(3, 2025), asset(4, null), asset(5, 2026)], needs: [] }, "2026-12-17");
    expect(agenda.replacements.map((a) => [a.id, a.overdue])).toEqual([
      [3, true],
      [5, false],
      [1, false],
    ]);
  });

  it("lists the needs nothing answers (no opportunity, or a lost one), high priority first", () => {
    expect(needToChase({ opportunity_id: null, opportunity_stage: null })).toBe(true);
    expect(needToChase({ opportunity_id: 3, opportunity_stage: "lost" })).toBe(true);
    expect(needToChase({ opportunity_id: 3, opportunity_stage: "won" })).toBe(false);
    const agenda = crmOfferAgenda(
      { accounts: [], assets: [], needs: [need(1, "low", null, null), need(2, "high", 9, "lost"), need(3, "high", 9, "proposal"), need(4, "medium", null, null, "ZZ Army")] },
      "2026-12-17"
    );
    expect(agenda.needs.map((n) => n.id)).toEqual([2, 4, 1]);
  });

  it("names an asset by how many, its type and model", () => {
    expect(assetLabel({ asset_type: "patrol_boat", model: "FPB 38", quantity: 4 })).toBe("4 × Patrol boat: FPB 38");
    expect(assetLabel({ asset_type: "rhib", model: "", quantity: 1 })).toBe("RHIB");
  });
});
