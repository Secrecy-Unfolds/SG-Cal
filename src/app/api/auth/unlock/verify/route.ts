import { NextRequest, NextResponse } from "next/server";
import { ipAddress } from "@vercel/functions";
import { loginLockReason } from "@/lib/loginRateLimit";
import { verifyUnlockCode } from "@/lib/loginUnlock";

export const runtime = "nodejs";

// POST /api/auth/unlock/verify { username, code } (0.5.39,
// lib/loginUnlock.ts): a right code lifts the account's lock and returns an
// unlock pass the sign-in form sends with the next sign-in. Reachable
// without a session (src/middleware.ts). A wrong, used or expired code
// gets one plain answer; each code allows 5 tries.
export async function POST(req: NextRequest) {
  const ip = ipAddress(req) ?? "unknown";
  if ((await loginLockReason(ip, "")) === "ip") {
    return NextResponse.json({ error: "Too many login attempts — try again in a few minutes" }, { status: 429 });
  }
  const body = await req.json().catch(() => null);
  const username = typeof body?.username === "string" ? body.username.trim().slice(0, 100) : "";
  const code = typeof body?.code === "string" ? body.code : "";
  const unlockPass = username && code ? await verifyUnlockCode(username, code) : null;
  if (!unlockPass) {
    return NextResponse.json({ error: "That code is wrong or has expired. Ask for a new one." }, { status: 400 });
  }
  return NextResponse.json({ ok: true, unlockPass });
}
