import bcrypt from "bcryptjs";
import { randomBytes } from "crypto";
import { cookies } from "next/headers";
import { query } from "@/lib/db";
import { SESSION_COOKIE, SessionPayload, verifySessionToken } from "@/lib/session";
import type { UserRole } from "@/lib/users";

export async function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, 10);
}

export async function verifyPassword(password: string, hash: string): Promise<boolean> {
  return bcrypt.compare(password, hash);
}

// Ambiguous characters (0/O, 1/l/I) are excluded since this is read off an
// email and typed in by hand, not pasted from a password manager.
const TEMP_PASSWORD_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789";

export function generateTempPassword(length = 12): string {
  const bytes = randomBytes(length);
  return Array.from(bytes, (b) => TEMP_PASSWORD_ALPHABET[b % TEMP_PASSWORD_ALPHABET.length]).join("");
}

// For use inside Route Handlers / Server Components (reads the incoming cookie jar).
export async function getSession(): Promise<SessionPayload | null> {
  const token = cookies().get(SESSION_COOKIE)?.value;
  if (!token) return null;
  const session = await verifySessionToken(token);
  if (!session) return null;
  return withFreshUserFields(session);
}

// The token is a snapshot from login time, so what's in it goes stale when
// someone else changes your account: a Super Admin renames you, resets your
// password (the "must change password" flag), or (0.5.35) changes your role.
// All three are read fresh here, in one tiny indexed lookup, the same idea
// as the sidebar avatar being fetched per request.
//
// The role matters most: every permission check reads session.role, and
// before 0.5.35 a demoted Admin kept Admin rights until the session expired
// at the next Muscat midnight. Now a role change applies on the very next
// request. An account whose row is gone is signed out (null), and so (0.5.37)
// is a token signed before the account's last password change or reset
// (session_version moved on). Only if the lookup itself fails does it fall
// back to the token, rather than locking everyone out during a database
// hiccup.
async function withFreshUserFields(session: SessionPayload): Promise<SessionPayload | null> {
  try {
    const res = await query<{ username: string; must_change_password: boolean; role: UserRole; session_version: number }>(
      "SELECT username, must_change_password, role, session_version FROM users WHERE id = $1",
      [session.uid]
    );
    const row = res.rows[0];
    if (!row) return null;
    if ((session.sv ?? 0) !== row.session_version) return null;
    const { mcp: _tokenFlag, ...rest } = session;
    void _tokenFlag;
    return {
      ...rest,
      username: row.username,
      role: row.role,
      ...(row.must_change_password ? { mcp: true } : {}),
    };
  } catch {
    return session;
  }
}

export { SESSION_COOKIE, secondsUntilNextMuscatMidnight, signSession } from "@/lib/session";
