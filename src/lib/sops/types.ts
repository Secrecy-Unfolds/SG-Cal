// Standard operating procedures (0.5.106, docs/erp-v6-roadmap.md "SOPs").
// The user (2026-12-08): "I need SOPs Page in hidden links, where you list
// all the modules and how to questions and their answers with complete
// process ... for now only do for the government and investor relations and
// accounting". Client-safe: the /sops page renders these as they are.

// One step; `sub` holds the details under it (fields to fill, choices).
export type SopStep = string | { text: string; sub: string[] };

export type Sop = {
  // Stable, for links (#id) and tests: letters, digits and hyphens.
  id: string;
  question: string;
  // Who may do it, in the app's own terms (Admin-level, Edit on the module…).
  who: string;
  // Where it's done: the menu path.
  where: string;
  steps: SopStep[];
  // What happens once it's done.
  result?: string;
  // Rules, tips and what goes wrong.
  notes?: string[];
  // Other SOPs in this module worth reading next (their ids).
  related?: string[];
};

export type SopTopic = { title: string; sops: Sop[] };

// A module's SOPs, keyed by its registry key (lib/modules/registry.ts).
export type ModuleSops = {
  moduleKey: string;
  intro: string;
  topics: SopTopic[];
};

export function stepText(step: SopStep): string {
  return typeof step === "string" ? step : [step.text, ...step.sub].join(" ");
}

// Everything a search can match in one SOP.
export function sopSearchText(sop: Sop): string {
  return [sop.question, sop.who, sop.where, ...sop.steps.map(stepText), sop.result ?? "", ...(sop.notes ?? [])].join(" ").toLowerCase();
}
