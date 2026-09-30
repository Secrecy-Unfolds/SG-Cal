import { HudFrame } from "@/components/hud/HudFrame";

// v4 per-record Team/Project narrowing — a Team Lead sees this alongside
// their own Team's full-detail list (docs/erp-v4-roadmap.md's "Visibility
// & access control"). Deliberately aggregate-only (a count, never the
// underlying rows) — a Lead gets visibility into how busy sibling Teams
// are without seeing their actual records, which stay narrowed to each
// Team's own members/Lead per lib/orgScope.ts's RecordScope.
export default function SiblingTeamsSummaryCard({
  teams,
  unit = "records",
}: {
  teams: { name: string; count: number }[];
  unit?: string;
}) {
  if (teams.length === 0) return null;

  return (
    <HudFrame
      corners="all"
      className="bg-white dark:bg-neutral-900 border border-black/5 dark:border-white/10 rounded-2xl p-4 mb-4"
    >
      <div className="text-xs uppercase tracking-wide text-black/40 dark:text-white/40 mb-2">
        Sibling Teams — summary only
      </div>
      <div className="flex flex-wrap gap-4">
        {teams.map((t) => (
          <div key={t.name} className="min-w-[8rem]">
            <div className="text-sm font-medium">{t.name}</div>
            <div className="text-xs text-black/50 dark:text-white/50">
              {t.count} {unit}
            </div>
          </div>
        ))}
      </div>
    </HudFrame>
  );
}
