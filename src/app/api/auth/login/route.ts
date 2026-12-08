import { NextRequest, NextResponse } from "next/server";
import { ipAddress } from "@vercel/functions";
import { query } from "@/lib/db";
import { verifyPassword, signSession, SESSION_COOKIE, secondsUntilNextMuscatMidnight } from "@/lib/auth";
import { isUserRole } from "@/lib/users";
import { clearLoginAttempts, loginLockReason, recordFailedLogin } from "@/lib/loginRateLimit";
import { isValidUnlockPass } from "@/lib/loginUnlock";

export const runtime = "nodejs";

export async function POST(req: NextRequest) {
  const ip = ipAddress(req) ?? "unknown";

  const body = await req.json().catch(() => null);
  const username = typeof body?.username === "string" ? body.username.trim() : "";
  const password = typeof body?.password === "string" ? body.password : "";

  // Shared across every server copy, per address and per account
  // (lib/loginRateLimit.ts, 0.5.37). Checked before the password, so a
  // locked-out guess costs nothing and reveals nothing. A Super Admin's
  // unlock pass (lib/loginUnlock.ts, 0.5.39) lifts only the account lock.
  const lock = await loginLockReason(ip, username);
  if (lock === "ip" || (lock === "account" && !isValidUnlockPass(body?.unlockPass, username))) {
    return NextResponse.json(
      lock === "account"
        ? {
            error: "This account is locked for a few minutes after too many wrong passwords.",
            code: "ACCOUNT_LOCKED",
          }
        : { error: "Too many login attempts — try again in a few minutes" },
      { status: 429 }
    );
  }

  if (!username || !password) {
    return NextResponse.json({ error: "Username and password required" }, { status: 400 });
  }

  const res = await query<{
    id: number;
    username: string;
    password_hash: string;
    role: string;
    must_change_password: boolean;
    session_version: number;
  }>(
    "SELECT id, username, password_hash, role, must_change_password, session_version FROM users WHERE username = $1",
    [username]
  );
  const user = res.rows[0];
  if (!user || !(await verifyPassword(password, user.password_hash))) {
    await recordFailedLogin(ip, username);
    return NextResponse.json({ error: "Invalid username or password" }, { status: 401 });
  }
  await clearLoginAttempts(ip, username);
  const role = isUserRole(user.role) ? user.role : "admin";

  const token = await signSession({
    uid: user.id,
    username: user.username,
    role,
    ...(user.must_change_password ? { mcp: true } : {}),
    // The account's session version (0.5.37): a later password change or
    // reset signs this session out (lib/auth.ts).
    sv: user.session_version,
  });
  const response = NextResponse.json({
    ok: true,
    username: user.username,
    role,
    mustChangePassword: user.must_change_password,
  });
  response.cookies.set(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: secondsUntilNextMuscatMidnight(),
  });
  return response;
}
