import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { isSupporterType } from "@/lib/governmentSupportDisplay";
import {
  MANUAL_REQUEST_STAGES,
  parseObligationInput,
  parseRequestInput,
  parseRequestStageChange,
  MANUAL_STAGES,
  parseRoundEntryInput,
  parseRoundInput,
  roundTotals,
  stakePct,
  calendarTitle,
  followUpState,
  parseInteractionInput,
  parseRelationContactInput,
  parseRelationOrgInput,
  relationOrgHref,
  relationTypeLabel,
  websiteHref,
} from "@/lib/relationsDisplay";

// Investor & Government Relations (0.5.100, docs/erp-v6-roadmap.md).

describe("an organization's form", () => {
  it("fills the defaults: a prospect, medium priority, no owner, no NDA", () => {
    const r = parseRelationOrgInput("investor", { name: "  Gulf Ventures " }, isSupporterType);
    expect(r).toEqual({
      ok: true,
      value: {
        name: "Gulf Ventures",
        type: "",
        contact: "",
        status: "prospect",
        priority: "medium",
        ownerId: null,
        website: "",
        email: "",
        phone: "",
        location: "",
        source: "",
        ndaSignedOn: null,
        notes: "",
      },
    });
  });

  it("needs a name, and a known status, priority and owner id", () => {
    expect(parseRelationOrgInput("investor", { name: " " }, isSupporterType)).toEqual({ ok: false, error: "Name is required" });
    expect(parseRelationOrgInput("investor", { name: "A", status: "won" }, isSupporterType).ok).toBe(false);
    expect(parseRelationOrgInput("investor", { name: "A", priority: "urgent" }, isSupporterType).ok).toBe(false);
    expect(parseRelationOrgInput("investor", { name: "A", ownerId: "x" }, isSupporterType).ok).toBe(false);
    expect(parseRelationOrgInput("investor", { name: "A", ownerId: 7 }, isSupporterType)).toMatchObject({ ok: true, value: { ownerId: 7 } });
  });

  it("takes any investor type, but only a known government body type (other by default)", () => {
    expect(parseRelationOrgInput("investor", { name: "A", type: "Sovereign fund" }, isSupporterType)).toMatchObject({
      ok: true,
      value: { type: "Sovereign fund" },
    });
    expect(parseRelationOrgInput("government", { name: "A" }, isSupporterType)).toMatchObject({ ok: true, value: { type: "other" } });
    expect(parseRelationOrgInput("government", { name: "A", type: "authority" }, isSupporterType)).toMatchObject({
      ok: true,
      value: { type: "authority" },
    });
    expect(parseRelationOrgInput("government", { name: "A", type: "Sovereign fund" }, isSupporterType).ok).toBe(false);
  });

  it("checks the NDA date, the email and the lengths", () => {
    expect(parseRelationOrgInput("investor", { name: "A", ndaSignedOn: "2026-02-30" }, isSupporterType).ok).toBe(false);
    expect(parseRelationOrgInput("investor", { name: "A", ndaSignedOn: "2026-12-08" }, isSupporterType)).toMatchObject({
      ok: true,
      value: { ndaSignedOn: "2026-12-08" },
    });
    expect(parseRelationOrgInput("investor", { name: "A", email: "not an email" }, isSupporterType).ok).toBe(false);
    expect(parseRelationOrgInput("investor", { name: "A".repeat(201) }, isSupporterType)).toEqual({
      ok: false,
      error: "Keep the name under 200 characters",
    });
  });
});

describe("a contact person's form", () => {
  it("needs a name; main contact only when asked", () => {
    expect(parseRelationContactInput({ name: "" })).toEqual({ ok: false, error: "Name is required" });
    expect(parseRelationContactInput({ name: "Salim", isPrimary: "yes" })).toMatchObject({ ok: true, value: { isPrimary: false } });
    expect(parseRelationContactInput({ name: "Salim", isPrimary: true, email: "s@x.om" })).toMatchObject({
      ok: true,
      value: { isPrimary: true, email: "s@x.om" },
    });
    expect(parseRelationContactInput({ name: "Salim", email: "s@" }).ok).toBe(false);
  });
});

describe("display", () => {
  it("links a website as typed, http(s) only", () => {
    expect(websiteHref("seaguard.om")).toBe("https://seaguard.om/");
    expect(websiteHref("http://example.com/a")).toBe("http://example.com/a");
    expect(websiteHref("")).toBeNull();
    expect(websiteHref("javascript:alert(1)") ?? "").not.toMatch(/^javascript:/);
  });

  it("names a government body's type from its list, an investor's as typed", () => {
    expect(relationTypeLabel("government", "fund")).toBe("Government fund or bank");
    expect(relationTypeLabel("investor", "Family office")).toBe("Family office");
  });

  it("puts each kind's page under its own tab's path", () => {
    expect(relationOrgHref("investor", 4)).toBe("/relations/investors/4");
    expect(relationOrgHref("government", 9)).toBe("/relations/government/9");
  });
});

// Part 2 (0.5.101): meetings and follow-ups.
describe("a logged contact", () => {
  const base = { kind: "meeting", date: "2026-12-10", time: "10:30", subject: " Pitch " };

  it("takes a meeting with a default hour's length, and trims", () => {
    expect(parseInteractionInput(base)).toEqual({
      ok: true,
      value: {
        kind: "meeting",
        date: "2026-12-10",
        time: "10:30",
        durationMinutes: 60,
        subject: "Pitch",
        notes: "",
        nextStep: "",
        followUpOn: null,
        userIds: [],
        contactIds: [],
        onCalendar: false,
      },
    });
  });

  it("gives an email or a note no length, and never puts it on the Calendar", () => {
    const r = parseInteractionInput({ ...base, kind: "email", durationMinutes: 30, onCalendar: true, userIds: [1] });
    expect(r).toMatchObject({ ok: true, value: { durationMinutes: null, onCalendar: false } });
  });

  it("needs our side to put it on the Calendar", () => {
    expect(parseInteractionInput({ ...base, onCalendar: true }).ok).toBe(false);
    expect(parseInteractionInput({ ...base, onCalendar: true, userIds: [3, 3, "4"] })).toMatchObject({
      ok: true,
      value: { onCalendar: true, userIds: [3, 4] },
    });
  });

  it("checks the kind, date, time, length, subject, follow-up date and people", () => {
    expect(parseInteractionInput({ ...base, kind: "lunch" }).ok).toBe(false);
    expect(parseInteractionInput({ ...base, date: "2026-13-01" }).ok).toBe(false);
    expect(parseInteractionInput({ ...base, time: "25:00" }).ok).toBe(false);
    expect(parseInteractionInput({ ...base, durationMinutes: 2 }).ok).toBe(false);
    expect(parseInteractionInput({ ...base, subject: "" }).ok).toBe(false);
    expect(parseInteractionInput({ ...base, followUpOn: "soon" }).ok).toBe(false);
    expect(parseInteractionInput({ ...base, contactIds: [0] }).ok).toBe(false);
    expect(parseInteractionInput({ ...base, userIds: "1" }).ok).toBe(false);
  });

  it("titles the Calendar meeting by kind and organization", () => {
    expect(calendarTitle("call", "Future Fund Oman")).toBe("Call with Future Fund Oman");
  });
});

describe("a follow-up's state against Muscat's today", () => {
  const today = "2026-12-08";
  it("is done, overdue, today, within a week, or later", () => {
    expect(followUpState("2026-12-01", true, today)).toBe("done");
    expect(followUpState("2026-12-07", false, today)).toBe("overdue");
    expect(followUpState("2026-12-08", false, today)).toBe("today");
    expect(followUpState("2026-12-15", false, today)).toBe("soon");
    expect(followUpState("2026-12-16", false, today)).toBe("later");
  });
});

// Part 3 (0.5.102): funding rounds.
describe("a funding round's form", () => {
  it("takes an equity round with a valuation and % offered", () => {
    const r = parseRoundInput({ name: " Seed ", roundType: "equity", targetAmount: 500000, currency: "omr", preMoneyValuation: 2000000, equityOfferedPct: 20, opensOn: "2026-12-15", closesOn: "2027-03-31" });
    expect(r).toEqual({
      ok: true,
      value: { name: "Seed", roundType: "equity", targetAmount: 500000, currency: "OMR", preMoneyValuation: 2000000, equityOfferedPct: 20, opensOn: "2026-12-15", closesOn: "2027-03-31", status: "planned", notes: "" },
    });
  });

  it("drops the valuation and % from a loan round", () => {
    expect(parseRoundInput({ name: "Bridge", roundType: "loan", targetAmount: 100000, preMoneyValuation: 5, equityOfferedPct: 5 })).toMatchObject({
      ok: true,
      value: { preMoneyValuation: null, equityOfferedPct: null, currency: "OMR" },
    });
  });

  it("refuses a missing name or target, a bad %, decimals beyond the currency, and a close before the opening", () => {
    expect(parseRoundInput({ roundType: "equity", targetAmount: 1 }).ok).toBe(false);
    expect(parseRoundInput({ name: "A", roundType: "equity" }).ok).toBe(false);
    expect(parseRoundInput({ name: "A", roundType: "convertible", targetAmount: 1 }).ok).toBe(false);
    expect(parseRoundInput({ name: "A", roundType: "equity", targetAmount: 1, equityOfferedPct: 120 }).ok).toBe(false);
    expect(parseRoundInput({ name: "A", roundType: "equity", targetAmount: 1.0005 }).ok).toBe(false);
    expect(parseRoundInput({ name: "A", roundType: "equity", targetAmount: 10.005, currency: "USD" }).ok).toBe(false);
    expect(parseRoundInput({ name: "A", roundType: "loan", targetAmount: 1, opensOn: "2027-01-02", closesOn: "2027-01-01" }).ok).toBe(false);
  });

  it("checks an investor's amounts in the round's currency", () => {
    expect(parseRoundEntryInput({ expectedAmount: "25000", committedAmount: "" }, "OMR")).toMatchObject({ ok: true, value: { expectedAmount: 25000, committedAmount: null } });
    expect(parseRoundEntryInput({ committedAmount: -5 }, "OMR").ok).toBe(false);
    expect(parseRoundEntryInput({ committedAmount: 1.5 }, "JPY").ok).toBe(false);
  });

  it("never offers Invested as a manual stage", () => {
    expect(MANUAL_STAGES).not.toContain("invested");
    expect(MANUAL_STAGES).toContain("committed");
  });
});

describe("a round's totals", () => {
  const round = { target_amount: "500000.000", pre_money_valuation: "2000000.000" };
  it("counts committed and invested as committed, the earlier stages as the pipeline, and not the declined", () => {
    const t = roundTotals(round, [
      { stage: "invested", expected_amount: null, committed_amount: "100000" },
      { stage: "committed", expected_amount: "90000", committed_amount: "50000.5" },
      { stage: "term_sheet", expected_amount: "200000", committed_amount: null },
      { stage: "meeting", expected_amount: null, committed_amount: null },
      { stage: "declined", expected_amount: "300000", committed_amount: null },
    ]);
    expect(t.committed).toBe(150000.5);
    expect(t.pipeline).toBe(200000);
    expect(t.investors).toBe(5);
    expect(t.byStage).toMatchObject({ invested: 1, committed: 1, declined: 1 });
    expect(t.postMoney).toBe(2500000);
    expect(t.impliedPct).toBe(20);
  });

  it("works out a stake at the post-money valuation", () => {
    expect(stakePct("100000", 2500000)).toBe(4);
    expect(stakePct(null, 2500000)).toBeNull();
    expect(stakePct("100000", null)).toBeNull();
  });
});

// Part 4 (0.5.103): government requests and obligations.
describe("a government request's form", () => {
  it("takes a grant request with an amount", () => {
    expect(parseRequestInput({ kind: "grant", title: " R&D grant ", amountRequested: "75000", currency: "omr", reference: "SME-2026-14" })).toEqual({
      ok: true,
      value: { kind: "grant", title: "R&D grant", reference: "SME-2026-14", currency: "OMR", amountRequested: 75000, notes: "", ownerId: null },
    });
  });

  it("takes a letter with no amount, and refuses a bad kind, title or amount", () => {
    expect(parseRequestInput({ kind: "endorsement", title: "Support letter" })).toMatchObject({ ok: true, value: { amountRequested: null } });
    expect(parseRequestInput({ kind: "loan", title: "x" }).ok).toBe(false);
    expect(parseRequestInput({ kind: "grant", title: "" }).ok).toBe(false);
    expect(parseRequestInput({ kind: "grant", title: "x", amountRequested: 0 }).ok).toBe(false);
    expect(parseRequestInput({ kind: "grant", title: "x", amountRequested: 1.0001 }).ok).toBe(false);
  });

  it("checks a stage change's dates and approved amount", () => {
    expect(parseRequestStageChange({ stage: "approved", amountApproved: 50000, decidedOn: "2026-12-08" }, "OMR")).toMatchObject({
      ok: true,
      value: { stage: "approved", amountApproved: 50000, decidedOn: "2026-12-08" },
    });
    expect(parseRequestStageChange({ stage: "won" }, "OMR").ok).toBe(false);
    expect(parseRequestStageChange({ stage: "submitted", submittedOn: "2026-02-31" }, "OMR").ok).toBe(false);
    expect(parseRequestStageChange({ stage: "approved", amountApproved: -1 }, "OMR").ok).toBe(false);
  });

  it("never offers Received as a manual stage", () => {
    expect(MANUAL_REQUEST_STAGES).not.toContain("received");
    expect(MANUAL_REQUEST_STAGES).toContain("approved");
  });
});

describe("an obligation's form", () => {
  it("takes a report with a due date, tied to a request", () => {
    expect(parseObligationInput({ kind: "report", title: " Q1 report ", dueOn: "2027-03-31", requestId: "5" })).toEqual({
      ok: true,
      value: { kind: "report", title: "Q1 report", details: "", dueOn: "2027-03-31", ownerId: null, requestId: 5, roundInvestorId: null },
    });
  });

  it("refuses a bad kind, no title, a bad date, or both a request and a round", () => {
    expect(parseObligationInput({ kind: "fee", title: "x" }).ok).toBe(false);
    expect(parseObligationInput({ kind: "report", title: "" }).ok).toBe(false);
    expect(parseObligationInput({ kind: "report", title: "x", dueOn: "soon" }).ok).toBe(false);
    expect(parseObligationInput({ kind: "report", title: "x", requestId: 1, roundInvestorId: 2 }).ok).toBe(false);
    expect(parseObligationInput({ kind: "report", title: "x", ownerId: "abc" }).ok).toBe(false);
  });
});

// The user (2026-12-08): "accounting staff should not see the list". Every
// query that reads the shared lists outside this module must keep to the
// rows handed to Accounting. (Reads through an investment or a support
// record are fine: those exist only for handed-over rows.)
describe("Accounting doesn't read the Relations team's list", () => {
  const SRC = path.resolve(__dirname, "..");
  const walk = (dir: string): string[] =>
    readdirSync(dir).flatMap((name) => {
      const p = path.join(dir, name);
      return statSync(p).isDirectory() ? walk(p) : /\.tsx?$/.test(p) && !/\.test\.tsx?$/.test(p) ? [p] : [];
    });

  it("filters every SELECT from investors or government_supporters by in_accounting", () => {
    const offenders: string[] = [];
    for (const f of walk(SRC)) {
      if (f.endsWith(path.join("lib", "relations.ts"))) continue; // the module itself
      const text = readFileSync(f, "utf8");
      // Each SQL string literal (template or quoted) that selects from them.
      for (const m of text.matchAll(/`[^`]*`/g)) {
        const sql = m[0];
        if (/\bSELECT\b/i.test(sql) && /\bFROM\s+(investors|government_supporters)\b/i.test(sql) && !/in_accounting/.test(sql)) {
          offenders.push(`${path.relative(SRC, f)}: ${sql.slice(0, 80).replace(/\s+/g, " ")}`);
        }
      }
    }
    expect(offenders).toEqual([]);
  });
});
