import { query } from "@/lib/db";

export type ErrorReportStatus = "open" | "resolved" | "ignored";

export function isErrorReportStatus(v: unknown): v is ErrorReportStatus {
  return v === "open" || v === "resolved" || v === "ignored";
}

export type ErrorReportRow = {
  id: number;
  error_message: string;
  error_digest: string | null;
  path: string | null;
  user_agent: string | null;
  user_message: string | null;
  reported_by: number | null;
  reported_by_username: string | null;
  status: ErrorReportStatus;
  resolved_by: number | null;
  resolved_by_username: string | null;
  resolved_at: Date | null;
  created_at: Date;
};

const SELECT_COLUMNS = `
  id, error_message, error_digest, path, user_agent, user_message,
  reported_by, reported_by_username, status, resolved_by, resolved_by_username,
  resolved_at, created_at
`;

// Unlike audit_log's insert (best-effort, never throws — a logging hiccup
// must never fail the real mutation it's attached to), this IS the
// feature's whole job: the caller needs to know whether the report was
// actually saved, so it propagates failures instead of swallowing them.
export async function insertErrorReport(entry: {
  errorMessage: string;
  errorDigest: string | null;
  path: string | null;
  userAgent: string | null;
  userMessage: string | null;
  reportedBy: number | null;
  reportedByUsername: string | null;
}): Promise<ErrorReportRow> {
  const res = await query<ErrorReportRow>(
    `INSERT INTO error_reports (error_message, error_digest, path, user_agent, user_message, reported_by, reported_by_username)
     VALUES ($1, $2, $3, $4, $5, $6, $7)
     RETURNING ${SELECT_COLUMNS}`,
    [entry.errorMessage, entry.errorDigest, entry.path, entry.userAgent, entry.userMessage, entry.reportedBy, entry.reportedByUsername]
  );
  return res.rows[0];
}

// Dashboard panel default: only 'open' reports, newest first, capped —
// resolving/ignoring one drops it out of this list (see
// updateErrorReportStatus), so it doesn't grow forever.
export async function listOpenErrorReports(limit = 10): Promise<ErrorReportRow[]> {
  const res = await query<ErrorReportRow>(
    `SELECT ${SELECT_COLUMNS} FROM error_reports WHERE status = 'open' ORDER BY created_at DESC LIMIT $1`,
    [limit]
  );
  return res.rows;
}

export async function updateErrorReportStatus(
  id: number,
  status: ErrorReportStatus,
  actorId: number | null,
  actorUsername: string | null
): Promise<ErrorReportRow | null> {
  const res = await query<ErrorReportRow>(
    `UPDATE error_reports
     SET status = $2,
         resolved_by = CASE WHEN $2 = 'open' THEN NULL ELSE $3::integer END,
         resolved_by_username = CASE WHEN $2 = 'open' THEN NULL ELSE $4::text END,
         resolved_at = CASE WHEN $2 = 'open' THEN NULL ELSE now() END
     WHERE id = $1
     RETURNING ${SELECT_COLUMNS}`,
    [id, status, actorId, actorUsername]
  );
  return res.rows[0] ?? null;
}

// Error reports are safety-critical system communication, not a business
// notification — deliberately NOT using mailer.ts's
// getSuperAdminRecipientEmails, which filters through per-user
// notification preferences (a Super Admin could opt out of "procurement"
// emails and lose issue reports as a side effect). A reported error always
// reaches every Super Admin.
export async function getSuperAdminEmails(): Promise<string[]> {
  const res = await query<{ email: string }>(`SELECT email FROM users WHERE role = 'super_admin' ORDER BY id ASC`);
  return res.rows.map((r) => r.email);
}
