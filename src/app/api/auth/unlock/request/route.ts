import { NextRequest, NextResponse } from "next/server";
import { ipAddress } from "@vercel/functions";
import { loginLockReason } from "@/lib/loginRateLimit";
import { CODE_TTL_MINUTES, requestUnlockCode } from "@/lib/loginUnlock";

export const runtime = "nodejs";

// POST /api/auth/unlock/request { username } (0.5.39, lib/loginUnlock.ts):
// emails a one-time unlock code to a Super Admin account that is locked by
// wrong passwords. Reachable without a session (src/middleware.ts), like
// the login itself. Always the same answer, so it never reveals whether
// the username exists, its role, or whether a code was sent.
export async function POST(req: NextRequest) {
  const ip = ipAddress(req) ?? "unknown";
  // An address that is itself locked out gets nothing more from here.
  if ((await loginLockReason(ip, "")) === "ip") {
    return NextResponse.json({ error: "Too many login attempts — try again in a few minutes" }, { status: 429 });
  }
  const body = await req.json().catch(() => null);
  const username = typeof body?.username === "string" ? body.username.trim().slice(0, 100) : "";
  await requestUnlockCode(username, ip);
  return NextResponse.json({
    ok: true,
    message: `If this account can be unlocked by email, a code is on its way to its email address. It works once, for ${CODE_TTL_MINUTES} minutes.`,
  });
}
