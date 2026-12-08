import { query } from "@/lib/db";
import { sendMailInBackground } from "@/lib/mailer";
import { getSuperAdminEmails } from "@/lib/errorReports";
import { todayMuscat } from "@/lib/time";
import { jobStepFailedEmail, jobStoppedEmail } from "@/lib/jobEmailTemplates";
import { JOBS, JOB_KEYS, errorText, isStale, runKey, stepInfo, type JobKey, type JobStepKey, type StepRecord } from "@/lib/jobStepsDisplay";

// Scheduled jobs watched (0.5.99, gap audit; the user: "1"). Each step
// records its last success and last error; a failure is emailed to the
// Super Admin at most once a day per step, and the job's other steps carry
// on. Each job records when it ran; the jobs watch each other (the nightly
// job the reminder sweep, the sweep the Vercel jobs). Nothing here throws:
// watching must never stop the work it watches.

// Claims today's alert for a row: true the first time today (Muscat date).
async function claimAlert(key: string): Promise<boolean> {
  const res = await query(
    `INSERT INTO job_steps (step, alerted_on) VALUES ($1, $2::date)
     ON CONFLICT (step) DO UPDATE SET alerted_on = EXCLUDED.alerted_on
     WHERE job_steps.alerted_on IS DISTINCT FROM EXCLUDED.alerted_on
     RETURNING step`,
    [key, todayMuscat()]
  );
  return (res.rowCount ?? 0) > 0;
}

async function alertSuperAdmins(mail: { subject: string; html: string }): Promise<void> {
  const to = await getSuperAdminEmails();
  if (to.length) sendMailInBackground({ to, ...mail });
}

// The job is running now: the row the other jobs watch.
export async function markRun(job: JobKey): Promise<void> {
  await query(`INSERT INTO job_steps (step, last_ok_at) VALUES ($1, now()) ON CONFLICT (step) DO UPDATE SET last_ok_at = now()`, [runKey(job)]).catch((err) =>
    console.error(`[jobs] couldn't record that ${job} ran`, err)
  );
}

// A step failed (or partly failed): recorded, and emailed once a day.
export async function stepFailed(step: JobStepKey, err: unknown): Promise<void> {
  const message = errorText(err);
  console.error(`[jobs] ${step} failed`, err);
  try {
    await query(
      `INSERT INTO job_steps (step, last_error, last_error_at) VALUES ($1, $2, now())
       ON CONFLICT (step) DO UPDATE SET last_error = EXCLUDED.last_error, last_error_at = now()`,
      [step, message]
    );
    if (await claimAlert(step)) {
      const info = stepInfo(step);
      await alertSuperAdmins(jobStepFailedEmail({ jobLabel: info ? JOBS[info.job].label : step, stepLabel: info?.label ?? step, error: message, at: new Date() }));
    }
  } catch (e) {
    console.error(`[jobs] couldn't record that ${step} failed`, e);
  }
}

// Runs one step: its result, or `fallback` when it fails (recorded and
// emailed), so the job's next steps still run.
export async function runStep<T>(step: JobStepKey, fn: () => Promise<T>, fallback: T): Promise<T> {
  let result: T;
  try {
    result = await fn();
  } catch (err) {
    await stepFailed(step, err);
    return fallback;
  }
  await query(`INSERT INTO job_steps (step, last_ok_at) VALUES ($1, now()) ON CONFLICT (step) DO UPDATE SET last_ok_at = now()`, [step]).catch((err) =>
    console.error(`[jobs] couldn't record that ${step} ran`, err)
  );
  return result;
}

// Emails the Super Admin about each watched job that should have run by now
// and hasn't (once a day each). `neverCounts`: whether a job that has never
// run counts as stopped (the sweep, which should run within minutes of a
// deploy; not a Vercel job, which may not have had its first night yet).
export async function checkJobsRunning(watched: { job: JobKey; neverCounts: boolean }[], now = new Date()): Promise<JobKey[]> {
  const stopped: JobKey[] = [];
  try {
    const rows = await query<{ step: string; last_ok_at: Date | null }>(`SELECT step, last_ok_at FROM job_steps WHERE step = ANY($1::text[])`, [
      watched.map((w) => runKey(w.job)),
    ]);
    for (const w of watched) {
      const lastRunAt = rows.rows.find((r) => r.step === runKey(w.job))?.last_ok_at ?? null;
      if (!isStale(lastRunAt, now, JOBS[w.job].staleAfterMinutes, w.neverCounts)) continue;
      stopped.push(w.job);
      if (await claimAlert(runKey(w.job))) {
        await alertSuperAdmins(jobStoppedEmail({ jobLabel: JOBS[w.job].label, schedule: JOBS[w.job].schedule, stops: JOBS[w.job].stops, lastRunAt }));
      }
    }
  } catch (err) {
    console.error("[jobs] couldn't check the other jobs", err);
  }
  return stopped;
}

export type JobStepRow = StepRecord & { step: string };

// Every recorded row, for Settings → Scheduled jobs.
export async function listJobSteps(): Promise<JobStepRow[]> {
  return (await query<JobStepRow>(`SELECT step, last_ok_at, last_error, last_error_at FROM job_steps ORDER BY step`)).rows;
}

export { JOB_KEYS };
