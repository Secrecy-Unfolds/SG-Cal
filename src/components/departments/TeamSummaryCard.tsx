import Link from "next/link";
import type { TeamRow } from "@/lib/projectDisplay";

// Read-only team card for the new Department/Project dashboards — a trimmed
// copy of TeamsManager.tsx's card with Edit/Delete/AddMemberRow stripped.
export default function TeamSummaryCard({
  team,
  href,
}: {
  team: TeamRow;
  href?: string;
}) {
  const cardClass = `rounded-xl border border-black/5 dark:border-white/10 bg-white dark:bg-neutral-900 p-4 ${href ? "block hover:border-accent/40" : ""}`;

  const body = (
    <>
      <div className="text-sm font-semibold truncate">{team.name}</div>
      <div className="text-xs text-black/60 dark:text-white/60 mt-1">
        Lead: <span className="font-medium">{team.team_lead_username ?? "— none —"}</span>
      </div>
      <div className="mt-3">
        {team.members.length === 0 ? (
          <p className="text-xs text-black/40 dark:text-white/40">No members yet.</p>
        ) : (
          <div className="flex flex-wrap gap-1.5">
            {team.members.map((m) => (
              <span
                key={m.id}
                className="inline-flex items-center gap-1 rounded-full text-xs px-2.5 py-1 bg-black/5 dark:bg-white/10"
              >
                {m.username}
              </span>
            ))}
          </div>
        )}
      </div>
    </>
  );

  if (href) {
    return (
      <Link href={href} className={cardClass}>
        {body}
      </Link>
    );
  }
  return <div className={cardClass}>{body}</div>;
}
