import { createHmac, randomInt, timingSafeEqual } from "crypto";
import { query } from "@/lib/db";
import { sendMail } from "@/lib/mailer";
import { clearAccountLock, loginLockReason } from "@/lib/loginRateLimit";
import { loginUnlockEmail } from "@/lib/userEmailTemplates";

// Unlocking a Super Admin account by an emailed one-time code (0.5.39; asked
// for 2026-11-26: "for super Admin, it can be unlocked by an OTP on his
// email"). The shared lockout (lib/loginRateLimit.ts) stops an account after
// 20 wrong passwords in 15 minutes, and anyone who knows a username can trip
// it, so without this the Super Admin could be kept out on purpose.
//   1. requestUnlockCode: only for a Super Admin account that is locked
//      right now. A 6-digit code goes to that account's email, stored here
//      only as a keyed hash; 10 minutes, single use; at most 3 codes per
//      15 minutes. The caller always answers the same way, so the page never
//      reveals whether a username exists or what role it has.
//   2. verifyUnlockCode: at most 5 tries per code. A right code lifts the
//      account's lock and returns an "unlock pass".
//   3. The unlock pass (15 minutes, signed, for that username only) lets the
//      next sign-ins skip the per-account lock, so the account can't simply
//      be locked again straight away. The password is still checked, and the
//      per-address limit still applies.

export const CODE_TTL_MINUTES = 10;
export const MAX_CODES_PER_WINDOW = 3;
export const CODE_WINDOW_MINUTES = 15;
export const MAX_CODE_ATTEMPTS = 5;
export const UNLOCK_PASS_MINUTES = 15;

function secret(): string {
  const s = process.env.SESSION_SECRET;
  if (!s) throw new Error("SESSION_SECRET is not set");
  return s;
}

const hmac = (text: string) => createHmac("sha256", secret()).update(text).digest("hex");
export const hashUnlockCode = (userId: number, code: string) => hmac(`unlock-code:${userId}:${code}`);

function sameHex(a: string, b: string): boolean {
  const x = Buffer.from(a, "hex");
  const y = Buffer.from(b, "hex");
  return x.length === y.length && timingSafeEqual(x, y);
}

type SuperAdmin = { id: number; username: string; email: string };

async function findSuperAdmin(username: string): Promise<SuperAdmin | null> {
  const res = await query<SuperAdmin & { role: string }>(`SELECT id, username, email, role FROM users WHERE username = $1`, [username.trim()]);
  const u = res.rows[0];
  return u && u.role === "super_admin" && u.email ? u : null;
}

// Sends a code if this is a locked Super Admin account and the code limit
// allows; otherwise does nothing. Never says which.
export async function requestUnlockCode(username: string, ip: string): Promise<void> {
  if (!username.trim()) return;
  const user = await findSuperAdmin(username);
  if (!user) return;
  if ((await loginLockReason(ip, user.username)) !== "account") return;
  const recent = await query<{ n: number }>(
    `SELECT count(*)::int AS n FROM login_unlock_codes WHERE user_id = $1 AND created_at > now() - ($2 || ' minutes')::interval`,
    [user.id, String(CODE_WINDOW_MINUTES)]
  );
  if ((recent.rows[0]?.n ?? 0) >= MAX_CODES_PER_WINDOW) return;

  const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
  await query(
    `INSERT INTO login_unlock_codes (user_id, code_hash, expires_at) VALUES ($1, $2, now() + ($3 || ' minutes')::interval)`,
    [user.id, hashUnlockCode(user.id, code), String(CODE_TTL_MINUTES)]
  );
  const { subject, html } = loginUnlockEmail(code, CODE_TTL_MINUTES);
  await sendMail({ to: [user.email], subject, html }).catch((err) => console.error("unlock code email failed", err));
}

// The unlock pass for a right code, or null. A wrong code uses up one of the
// code's tries.
export async function verifyUnlockCode(username: string, code: string): Promise<string | null> {
  const clean = code.replace(/\s+/g, "");
  if (!/^\d{6}$/.test(clean)) return null;
  const user = await findSuperAdmin(username);
  if (!user) return null;
  const res = await query<{ id: number; code_hash: string; attempts: number }>(
    `SELECT id, code_hash, attempts FROM login_unlock_codes
      WHERE user_id = $1 AND used_at IS NULL AND expires_at > now()
      ORDER BY created_at DESC LIMIT 1`,
    [user.id]
  );
  const row = res.rows[0];
  if (!row || row.attempts >= MAX_CODE_ATTEMPTS) return null;
  if (!sameHex(row.code_hash, hashUnlockCode(user.id, clean))) {
    await query(`UPDATE login_unlock_codes SET attempts = attempts + 1 WHERE id = $1`, [row.id]);
    return null;
  }
  // Single use: only the request that marks it used wins.
  const used = await query(`UPDATE login_unlock_codes SET used_at = now() WHERE id = $1 AND used_at IS NULL`, [row.id]);
  if (used.rowCount !== 1) return null;
  await clearAccountLock(user.username);
  return makeUnlockPass(user.username);
}

// "<expiry seconds>.<signature>", signed for one username.
export function makeUnlockPass(username: string, now = Date.now()): string {
  const exp = Math.floor(now / 1000) + UNLOCK_PASS_MINUTES * 60;
  return `${exp}.${hmac(`unlock-pass:${username.trim().toLowerCase()}:${exp}`)}`;
}

export function isValidUnlockPass(pass: unknown, username: string, now = Date.now()): boolean {
  if (typeof pass !== "string") return false;
  const [expText, sig] = pass.split(".");
  const exp = Number(expText);
  if (!Number.isInteger(exp) || !sig || exp * 1000 < now) return false;
  return sameHex(sig, hmac(`unlock-pass:${username.trim().toLowerCase()}:${exp}`));
}
