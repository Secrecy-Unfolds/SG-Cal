import { query } from "@/lib/db";

// Brute-force protection for /api/auth/login (0.5.37; docs/erp-v6-roadmap.md
// "Login lockout shared across servers"). Failed attempts are counted in the
// login_attempts table, so the limit holds across every server copy on
// Vercel (it used to be counted in each copy's memory, so attempts spread
// across copies got many more tries). Two counts, each over 15 minutes:
//   ip:<address>     10 failures   one source guessing any accounts
//   user:<username>  20 failures   many sources guessing one account
// The per-account limit is higher than the per-IP one because anyone can
// trip it for a known username (a short lockout of that account): 20 keeps
// that nuisance small while still capping a spread-out guessing attack.
// A successful login clears both. If the database can't be reached, the old
// in-memory count still applies, so a database hiccup never removes the
// protection entirely (and never locks everyone out).

export const WINDOW_MINUTES = 15;
export const MAX_FAILURES_PER_IP = 10;
export const MAX_FAILURES_PER_ACCOUNT = 20;

const ipKey = (ip: string) => `ip:${ip}`;
const accountKey = (username: string) => `user:${username.trim().toLowerCase()}`;

// ---- In-memory fallback (per server copy), used only when the database fails ----

const memory = new Map<string, { count: number; resetAt: number }>();

function memoryLimited(key: string, max: number): boolean {
  const entry = memory.get(key);
  if (!entry) return false;
  if (Date.now() > entry.resetAt) {
    memory.delete(key);
    return false;
  }
  return entry.count >= max;
}

function memoryRecord(key: string): void {
  const entry = memory.get(key);
  if (!entry || Date.now() > entry.resetAt) memory.set(key, { count: 1, resetAt: Date.now() + WINDOW_MINUTES * 60_000 });
  else entry.count += 1;
}

// ---- Shared counts ----

// Which limit, if any, stops this sign-in: "ip" (this address) wins over
// "account" (this username), because an unlock pass (lib/loginUnlock.ts,
// 0.5.39) can lift only the account lock.
export async function loginLockReason(ip: string, username: string): Promise<"ip" | "account" | null> {
  const keys = [ipKey(ip), ...(username ? [accountKey(username)] : [])];
  try {
    const res = await query<{ key: string; failures: number }>(
      `SELECT key, failures FROM login_attempts
        WHERE key = ANY($1::text[]) AND window_start > now() - ($2 || ' minutes')::interval`,
      [keys, String(WINDOW_MINUTES)]
    );
    if (res.rows.some((r) => r.key.startsWith("ip:") && r.failures >= MAX_FAILURES_PER_IP)) return "ip";
    if (res.rows.some((r) => r.key.startsWith("user:") && r.failures >= MAX_FAILURES_PER_ACCOUNT)) return "account";
    return null;
  } catch {
    if (memoryLimited(ipKey(ip), MAX_FAILURES_PER_IP)) return "ip";
    if (username && memoryLimited(accountKey(username), MAX_FAILURES_PER_ACCOUNT)) return "account";
    return null;
  }
}

export async function isLoginRateLimited(ip: string, username: string): Promise<boolean> {
  return (await loginLockReason(ip, username)) !== null;
}

// Lift one account's lock (a Super Admin's correct unlock code, 0.5.39).
export async function clearAccountLock(username: string): Promise<void> {
  memory.delete(accountKey(username));
  try {
    await query(`DELETE FROM login_attempts WHERE key = $1`, [accountKey(username)]);
  } catch (err) {
    console.error("account unlock failed", err);
  }
}

// One more failure for the address and the username tried (whether or not
// that account exists, so the answer never reveals which usernames do). A
// count older than the window starts again at 1.
export async function recordFailedLogin(ip: string, username: string): Promise<void> {
  const keys = [ipKey(ip), ...(username ? [accountKey(username)] : [])];
  for (const k of keys) memoryRecord(k);
  try {
    await query(
      `INSERT INTO login_attempts (key, failures, window_start)
       SELECT k, 1, now() FROM unnest($1::text[]) AS k
       ON CONFLICT (key) DO UPDATE SET
         failures = CASE WHEN login_attempts.window_start <= now() - ($2 || ' minutes')::interval
                         THEN 1 ELSE login_attempts.failures + 1 END,
         window_start = CASE WHEN login_attempts.window_start <= now() - ($2 || ' minutes')::interval
                             THEN now() ELSE login_attempts.window_start END`,
      [keys, String(WINDOW_MINUTES)]
    );
  } catch (err) {
    console.error("login attempt count failed (in-memory count still applies)", err);
  }
}

export async function clearLoginAttempts(ip: string, username: string): Promise<void> {
  const keys = [ipKey(ip), ...(username ? [accountKey(username)] : [])];
  for (const k of keys) memory.delete(k);
  try {
    await query(`DELETE FROM login_attempts WHERE key = ANY($1::text[])`, [keys]);
  } catch (err) {
    console.error("login attempt reset failed", err);
  }
}

// Rows whose window ended more than a day ago (the daily cron). Returns how many.
export async function deleteStaleLoginAttempts(): Promise<number> {
  const res = await query(`DELETE FROM login_attempts WHERE window_start < now() - interval '1 day'`);
  return res.rowCount ?? 0;
}
