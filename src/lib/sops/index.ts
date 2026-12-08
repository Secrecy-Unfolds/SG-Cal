import type { ModuleSops } from "@/lib/sops/types";
import { RELATIONS_SOPS } from "@/lib/sops/relations";
import { ACCOUNTING_SOPS } from "@/lib/sops/accounting";
import { HR_SOPS } from "@/lib/sops/hr";
import { SALES_SOPS } from "@/lib/sops/sales";
import { PROCUREMENT_SOPS } from "@/lib/sops/procurement";
import { INVENTORY_SOPS } from "@/lib/sops/inventory";

// Every module's SOPs written so far (0.5.106; the user, 2026-12-08: "for
// now only do for the government and investor relations and accounting");
// 0.5.107: the other live modules (the user: "Write SOPs for other modules
// that you already designed").
// The /sops page lists every module in the registry; one with no entry here
// shows as not written yet. Client-safe.
export const MODULE_SOPS: readonly ModuleSops[] = [RELATIONS_SOPS, ACCOUNTING_SOPS, HR_SOPS, SALES_SOPS, PROCUREMENT_SOPS, INVENTORY_SOPS];

export function sopsForModule(key: string): ModuleSops | null {
  return MODULE_SOPS.find((m) => m.moduleKey === key) ?? null;
}

export function sopCount(m: ModuleSops): number {
  return m.topics.reduce((n, t) => n + t.sops.length, 0);
}
