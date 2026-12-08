// Approval rules (0.5.88, F6 phase b; docs/erp-v6-roadmap.md "F1 + F6 with
// A2 / A3"; the user, 2026-12-06: "the person's manager approves first,
// and above a higher threshold the CEO or the Super Admin too", thresholds
// in Settings). Client-safe and pure: which steps a document needs, and who
// may decide each, so the rules are unit-tested and the screens agree.

// The documents that go through approval. Expenses first; vendor bills and
// payment runs adopt it in later phases.
export const APPROVAL_DOC_TYPES = ["expense"] as const;
export type ApprovalDocType = (typeof APPROVAL_DOC_TYPES)[number];
export const APPROVAL_DOC_LABELS: Record<ApprovalDocType, string> = { expense: "Expense" };

// 0.5.89 (A2, phase c): "accountant" verifies a staff entry before it
// counts (the user: "they wait as submitted, and only after the accountant
// verifies them do they post").
export type StepKind = "manager" | "executive" | "accountant";
export const STEP_KIND_LABELS: Record<StepKind, string> = {
  manager: "Manager",
  executive: "CEO or Super Admin",
  accountant: "Accountant (verifies)",
};

// Above these amounts (in the base currency) the step is needed; null =
// never.
export type ApprovalRule = { managerAbove: number | null; executiveAbove: number | null };
// Defaults: the manager from today's line (200), the CEO or Super Admin
// above 1,000. Someone without a manager goes straight to the CEO or Super
// Admin, so nothing above 200 passes unapproved.
export const DEFAULT_APPROVAL_RULE: ApprovalRule = { managerAbove: 200, executiveAbove: 1000 };

export type PlannedStep = { kind: StepKind; approverId: number | null };

// The steps a document needs, in order. `amountBase` null (no exchange rate
// for its currency) counts as above every threshold. The Super Admin's own
// documents need none (as before). A manager step with no manager to ask
// becomes the CEO or Super Admin; when the manager is the CEO, one step does
// for both.
export function plannedSteps(input: {
  amountBase: number | null;
  rule: ApprovalRule;
  creatorIsSuperAdmin: boolean;
  managerId: number | null;
  ceoId: number | null;
  creatorId: number;
  // 0.5.89: a staff entry (below Admin level) ends with the accountant's
  // check, whatever the amount.
  verify?: boolean;
}): PlannedStep[] {
  if (input.creatorIsSuperAdmin) return [];
  const above = (t: number | null) => t !== null && (input.amountBase === null || input.amountBase > t);
  const needManager = above(input.rule.managerAbove);
  const needExecutive = above(input.rule.executiveAbove);
  const manager = input.managerId !== null && input.managerId !== input.creatorId ? input.managerId : null;
  const steps: PlannedStep[] = [];
  if (needManager && manager !== null) steps.push({ kind: "manager", approverId: manager });
  const managerIsCeo = manager !== null && manager === input.ceoId && needManager;
  if ((needExecutive || (needManager && manager === null)) && !managerIsCeo) steps.push({ kind: "executive", approverId: null });
  if (input.verify) steps.push({ kind: "accountant", approverId: null });
  return steps;
}

// Who may decide a step: a manager step its manager, an executive step the
// CEO, an accountant step anyone with Approve on Accounting (Admin-level
// included); the Super Admin any. Nobody decides a step on their own
// document unless they're the Super Admin.
export function canDecideStep(
  step: { kind: StepKind; approverId: number | null },
  viewer: { id: number; isSuperAdmin: boolean; isCeo: boolean; isAccountant?: boolean },
  creatorId: number | null
): boolean {
  if (viewer.isSuperAdmin) return true;
  if (creatorId !== null && viewer.id === creatorId) return false;
  if (step.kind === "manager") return step.approverId === viewer.id;
  if (step.kind === "accountant") return !!viewer.isAccountant;
  return viewer.isCeo;
}
