// Client-safe Government/Royal support constants/types — no server-only imports.

// 0.5.100 (Investor & Government Relations): "authority" and "fund" added,
// for the bodies the Relations team deals with (an authority or agency; a
// government fund or development bank). The column is free text, so no
// schema change; Accounting's supporter form offers them too.
export type SupporterType = "ministry" | "authority" | "department" | "fund" | "royal_family" | "other";

export const SUPPORTER_TYPES: SupporterType[] = ["ministry", "authority", "department", "fund", "royal_family", "other"];

export const SUPPORTER_TYPE_LABELS: Record<SupporterType, string> = {
  ministry: "Ministry",
  authority: "Authority or agency",
  department: "Government department",
  fund: "Government fund or bank",
  royal_family: "Royal family",
  other: "Other",
};

export function isSupporterType(value: unknown): value is SupporterType {
  return SUPPORTER_TYPES.includes(value as SupporterType);
}
