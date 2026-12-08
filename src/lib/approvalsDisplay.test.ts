import { describe, expect, it } from "vitest";
import { DEFAULT_APPROVAL_RULE, canDecideStep, plannedSteps } from "@/lib/approvalsDisplay";

// 0.5.88 (F6 phase b): approval steps.
describe("plannedSteps", () => {
  const base = { rule: DEFAULT_APPROVAL_RULE, creatorIsSuperAdmin: false, managerId: 7, ceoId: 1, creatorId: 20 };

  it("needs nothing up to 200, the manager above it, and the CEO or Super Admin above 1,000", () => {
    expect(plannedSteps({ ...base, amountBase: 200 })).toEqual([]);
    expect(plannedSteps({ ...base, amountBase: 200.001 })).toEqual([{ kind: "manager", approverId: 7 }]);
    expect(plannedSteps({ ...base, amountBase: 5000 })).toEqual([
      { kind: "manager", approverId: 7 },
      { kind: "executive", approverId: null },
    ]);
  });

  it("goes to the CEO or Super Admin when there's no manager, and treats an unknown rate as above everything", () => {
    expect(plannedSteps({ ...base, managerId: null, amountBase: 300 })).toEqual([{ kind: "executive", approverId: null }]);
    expect(plannedSteps({ ...base, managerId: 20, amountBase: 300 })).toEqual([{ kind: "executive", approverId: null }]);
    expect(plannedSteps({ ...base, amountBase: null })).toHaveLength(2);
  });

  it("asks the CEO once when the CEO is the manager, and nothing of the Super Admin's own", () => {
    expect(plannedSteps({ ...base, managerId: 1, amountBase: 5000 })).toEqual([{ kind: "manager", approverId: 1 }]);
    expect(plannedSteps({ ...base, creatorIsSuperAdmin: true, amountBase: 5000 })).toEqual([]);
  });
});

describe("canDecideStep", () => {
  const manager = { kind: "manager" as const, approverId: 7 };
  const exec = { kind: "executive" as const, approverId: null };
  const who = (id: number, flags: { sa?: boolean; ceo?: boolean } = {}) => ({ id, isSuperAdmin: !!flags.sa, isCeo: !!flags.ceo });

  it("lets the manager, the CEO and the Super Admin decide their steps, and nobody their own", () => {
    expect(canDecideStep(manager, who(7), 20)).toBe(true);
    expect(canDecideStep(manager, who(8), 20)).toBe(false);
    expect(canDecideStep(exec, who(1, { ceo: true }), 20)).toBe(true);
    expect(canDecideStep(exec, who(7), 20)).toBe(false);
    expect(canDecideStep(manager, who(99, { sa: true }), 20)).toBe(true);
    expect(canDecideStep(exec, who(20, { ceo: true }), 20)).toBe(false);
  });
});

// 0.5.89 (A2 phase c): the accountant's check on staff entries.
describe("verification", () => {
  const base = { rule: DEFAULT_APPROVAL_RULE, creatorIsSuperAdmin: false, managerId: 7, ceoId: 1, creatorId: 20 };
  it("ends a staff entry with the accountant, whatever the amount", () => {
    expect(plannedSteps({ ...base, amountBase: 50, verify: true })).toEqual([{ kind: "accountant", approverId: null }]);
    expect(plannedSteps({ ...base, amountBase: 500, verify: true }).map((s) => s.kind)).toEqual(["manager", "accountant"]);
  });
  it("lets an accountant decide it, not the creator", () => {
    const step = { kind: "accountant" as const, approverId: null };
    expect(canDecideStep(step, { id: 5, isSuperAdmin: false, isCeo: false, isAccountant: true }, 20)).toBe(true);
    expect(canDecideStep(step, { id: 6, isSuperAdmin: false, isCeo: true }, 20)).toBe(false);
    expect(canDecideStep(step, { id: 20, isSuperAdmin: false, isCeo: false, isAccountant: true }, 20)).toBe(false);
  });
});
