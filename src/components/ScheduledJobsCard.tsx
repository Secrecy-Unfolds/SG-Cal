import { HudFrame } from "@/components/hud/HudFrame";
import SectionLabel from "@/components/hud/SectionLabel";
import { JOBS, JOB_KEYS, JOB_STEPS, isStale, runKey, stepState, type StepRecord } from "@/lib/jobStepsDisplay";
import { formatMuscatDateTime } from "@/lib/time";

// Settings → Scheduled jobs (0.5.99, lib/jobSteps.ts): when each job last
// ran and how each of its steps did. The Super Admin is emailed about a
// failure or a job that stopped; this is where to look afterwards.

type Row = StepRecord & { step: string };

export default function ScheduledJobsCard({ rows, now }: { rows: Row[]; now: Date }) {
  const find = (key: string) => rows.find((r) => r.step === key) ?? null;
  const when = (d: Date | null) => (d ? formatMuscatDateTime(d) : "—");
  return (
    <section>
      <SectionLabel>Scheduled jobs</SectionLabel>
      <HudFrame corners="tl-br" className="bg-white dark:bg-neutral-900 border border-black/5 dark:border-white/10 rounded-xl p-4 space-y-4">
        <p className="text-xs text-black/50 dark:text-white/50">
          A failing step or a job that stops running is emailed to the Super Admin, at most once a day each; the job&apos;s other steps carry on.
        </p>
        {JOB_KEYS.map((job) => {
          const lastRun = find(runKey(job))?.last_ok_at ?? null;
          const stale = isStale(lastRun, now, JOBS[job].staleAfterMinutes, job === "sweep");
          return (
            <div key={job} className="space-y-1">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <span className="text-sm font-medium">{JOBS[job].label}</span>
                <span className={`text-xs ${stale ? "text-red-600 dark:text-red-400" : "text-black/50 dark:text-white/50"}`}>
                  {lastRun ? `Last ran ${when(lastRun)}` : "Hasn't run yet"}
                  {stale ? " · not running" : ""}
                </span>
              </div>
              <p className="text-xs text-black/40 dark:text-white/40">{JOBS[job].schedule}</p>
              <ul className="text-xs space-y-0.5">
                {JOB_STEPS.filter((s) => s.job === job).map((s) => {
                  const r = find(s.key);
                  const state = stepState(r);
                  return (
                    <li key={s.key} className="flex flex-wrap justify-between gap-2">
                      <span>{s.label}</span>
                      <span className={state === "failing" ? "text-red-600 dark:text-red-400" : "text-black/50 dark:text-white/50"}>
                        {state === "never" ? "—" : state === "ok" ? `OK ${when(r!.last_ok_at)}` : `Failed ${when(r!.last_error_at)}: ${r!.last_error}`}
                      </span>
                    </li>
                  );
                })}
              </ul>
            </div>
          );
        })}
      </HudFrame>
    </section>
  );
}
