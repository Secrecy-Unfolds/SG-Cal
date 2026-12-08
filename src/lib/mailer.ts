import { waitUntil } from "@vercel/functions";
import { query } from "@/lib/db";
import type { UserRole } from "@/lib/users";
import { filterByPreference, type NotificationCategory } from "@/lib/notificationPreferences";

// Default endpoint for the Google Apps Script mail relay; override with
// EMAIL_ENDPOINT_URL in .env if you ever redeploy the script elsewhere.
const DEFAULT_EMAIL_ENDPOINT_URL =
  "https://script.google.com/macros/s/AKfycbyWYYWj0urwkoFfXuAy3K2L_l_1xjy7WuKHUedlTpz8gIQbeyyS387TSD1uyw6unU1W/exec";

// Every broadcast helper below now takes the notification `category` it's
// being sent for (Cross-cutting/platform's "per-user notification
// preferences", confirmed 2026-09-18) and filters out anyone who's opted
// out of that category — see lib/notificationPreferences.ts. This is
// deliberately required, not optional, so a new broadcast call site can't
// forget to categorize itself. Targeted "this is about your own record"
// emails (getEmailsByIds in lib/users.ts) are untouched — preferences only
// apply to the "everyone"/"everyone admin-level" broadcasts this item was
// actually about.

// EMAIL_TEST_MODE is a local-only escape hatch: set it in your own .env
// while testing so notification emails only go to the Super Admin instead
// of every real user. Never set this in production.
export async function getAllRecipientEmails(category: NotificationCategory): Promise<string[]> {
  const testMode = process.env.EMAIL_TEST_MODE === "true";
  const res = await query<{ id: number; email: string }>(
    testMode
      ? "SELECT id, email FROM users WHERE role = 'super_admin' ORDER BY id ASC"
      : "SELECT id, email FROM users ORDER BY id ASC"
  );
  const allowed = await filterByPreference(res.rows, category);
  return allowed.map((r) => r.email);
}

// Same shape as getAllRecipientEmails, but with id/role too — needed so the
// digest cron routes can build a per-recipient (attendee/assignee-scoped)
// event list for each user rather than one broadcast email to everyone.
export async function getAllRecipients(
  category: NotificationCategory
): Promise<{ id: number; email: string; role: UserRole }[]> {
  const testMode = process.env.EMAIL_TEST_MODE === "true";
  const res = await query<{ id: number; email: string; role: UserRole }>(
    testMode
      ? "SELECT id, email, role FROM users WHERE role = 'super_admin' ORDER BY id ASC"
      : "SELECT id, email, role FROM users ORDER BY id ASC"
  );
  return filterByPreference(res.rows, category);
}

// Procurement Planning is Admin-level only, so its notifications go to
// Admins and Super Admins only — plain "user" accounts can't see that
// section at all. Same EMAIL_TEST_MODE behavior as above: only Super Admin
// while testing.
export async function getAdminLevelRecipientEmails(category: NotificationCategory): Promise<string[]> {
  const testMode = process.env.EMAIL_TEST_MODE === "true";
  const res = await query<{ id: number; email: string }>(
    testMode
      ? "SELECT id, email FROM users WHERE role = 'super_admin' ORDER BY id ASC"
      : "SELECT id, email FROM users WHERE role IN ('admin', 'super_admin') ORDER BY id ASC"
  );
  const allowed = await filterByPreference(res.rows, category);
  return allowed.map((r) => r.email);
}

// The expense-approval workflow's "needs approval" notice goes to Super
// Admins only (they're the only ones who can decide it) — same
// EMAIL_TEST_MODE behavior as the helpers above.
export async function getSuperAdminRecipientEmails(category: NotificationCategory): Promise<string[]> {
  const res = await query<{ id: number; email: string }>(
    `SELECT id, email FROM users WHERE role = 'super_admin' ORDER BY id ASC`
  );
  const allowed = await filterByPreference(res.rows, category);
  return allowed.map((r) => r.email);
}

// A generated PDF attached to an email — base64-encoded, since the relay
// only accepts JSON. Wire shape matches the Apps Script relay's own
// `data.attachments` array exactly ({fileName, mimeType, content} per
// entry, decoded there via Utilities.base64Decode) — the relay already
// supports this, no script changes needed. Every other call site that
// doesn't pass one just omits `attachments` from the payload, unaffected.
export type EmailAttachment = { filename: string; mimeType: string; base64: string };

async function sendOne(to: string, subject: string, html: string, attachment?: EmailAttachment) {
  const url = process.env.EMAIL_ENDPOINT_URL || DEFAULT_EMAIL_ENDPOINT_URL;
  const token = process.env.EMAIL_TOKEN;
  const name = process.env.EMAIL_SENDER_NAME;
  if (!token) throw new Error("EMAIL_TOKEN is not set");
  if (!name) throw new Error("EMAIL_SENDER_NAME is not set");

  const body: Record<string, unknown> = { token, to, subject, body: html, name };
  if (attachment) {
    body.attachments = [{ fileName: attachment.filename, mimeType: attachment.mimeType, content: attachment.base64 }];
  }

  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`Email relay responded ${res.status}: ${text.slice(0, 300)}`);
  }
}

// Off production, only the Super Admin gets email (0.5.21, the user: "no
// emails from dev except to the super admin"). `next dev` reads the live
// relay settings from .env and the dev database holds real staff addresses,
// so without this a local test (an import, a reminder, a form) emails real
// people. EMAIL_TEST_MODE above only narrows the "everyone" broadcasts;
// this covers every email. Production (NODE_ENV=production, as on Vercel)
// is unchanged. Pure, for tests.
export function devRecipients(
  to: string[],
  superAdminEmails: string[],
  nodeEnv: string | undefined
): { send: string[]; heldBack: string[] } {
  if (nodeEnv === "production") return { send: to, heldBack: [] };
  const allowed = new Set(superAdminEmails.map((e) => e.trim().toLowerCase()));
  return {
    send: to.filter((addr) => allowed.has(addr.trim().toLowerCase())),
    heldBack: to.filter((addr) => !allowed.has(addr.trim().toLowerCase())),
  };
}

export async function sendMail(opts: { to: string[]; subject: string; html: string; attachment?: EmailAttachment }) {
  if (opts.to.length === 0) return;
  let to = opts.to;
  if (process.env.NODE_ENV !== "production") {
    const supers = await query<{ email: string }>(`SELECT email FROM users WHERE role = 'super_admin'`);
    const { send, heldBack } = devRecipients(opts.to, supers.rows.map((r) => r.email), process.env.NODE_ENV);
    if (heldBack.length > 0) {
      console.info(`[mail] not production: held back "${opts.subject}" from ${heldBack.length} non-Super-Admin address(es)`);
    }
    to = send;
    if (to.length === 0) return;
  }
  // The relay's "to" field is a single address, so fire one request per recipient.
  await Promise.all(to.map((addr) => sendOne(addr, opts.subject, opts.html, opts.attachment)));
}

// For interactive routes (create/update/delete an event): the Apps Script
// relay is occasionally slow, and awaiting it before responding left the
// client's request hanging (and sometimes timing out) even though the
// underlying database change had already succeeded. waitUntil hands the
// send off to run in the background — Vercel keeps the function alive long
// enough to finish it without making the user wait on it.
export function sendMailInBackground(opts: { to: string[]; subject: string; html: string; attachment?: EmailAttachment }) {
  waitUntil(sendMail(opts).catch((err) => console.error("Failed to send notification email:", err)));
}
