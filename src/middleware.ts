import { NextRequest, NextResponse } from "next/server";
import { verifySessionToken, SESSION_COOKIE } from "@/lib/session";
import { buildReportOnlyCsp, newCspNonce, CSP_REPORT_PATH } from "@/lib/cspPolicy";

// api/auth/unlock (0.5.39: a locked Super Admin's emailed unlock code) is
// outside the session check like the login itself: whoever uses it isn't
// signed in yet. Its routes check the address lockout themselves.
// api/csp-report (0.5.37) is outside the session check like api/cron:
// browsers send content-policy violation reports without reliably including
// the session cookie. The route itself only ever logs (see its comments).
export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|icon.png|logo-square-navy.png|logo-square-white.png|logo-wide-navy.png|logo-wide-white.png|api/cron|api/csp-report|api/auth/login|api/auth/logout|api/auth/unlock).*)",
  ],
};

// Lets the request through with the strict content policy, report-only
// (lib/cspPolicy.ts, 0.5.37). A fresh nonce per request goes:
// - onto the request, the official Next.js pattern: Next.js reads the nonce
//   from the request's content-security-policy header and puts it on its own
//   inline and chunk scripts; x-nonce is for the app's code (the root
//   layout's theme script, the company-hierarchy chart). These are request
//   headers only: they never reach the browser and enforce nothing;
// - onto the response as Content-Security-Policy-Report-Only, so the browser
//   reports what the policy would block without blocking it. The enforced
//   policy (securityHeaders.js, via next.config.js) is unchanged.
// Next step: a week of watching the server log's "[csp-report]" lines, then
// switch to enforcing.
function nextWithReportOnlyCsp(req: NextRequest): NextResponse {
  const nonce = newCspNonce();
  const policy = buildReportOnlyCsp(nonce, process.env.NODE_ENV === "development");
  const requestHeaders = new Headers(req.headers);
  requestHeaders.set("x-nonce", nonce);
  requestHeaders.set("content-security-policy", policy);
  const res = NextResponse.next({ request: { headers: requestHeaders } });
  res.headers.set("Content-Security-Policy-Report-Only", policy);
  return res;
}

export async function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;

  // No session needed: cron jobs check CRON_SECRET themselves, and the
  // violation-report endpoint takes reports from any browser (see config).
  if (pathname.startsWith("/api/cron") || pathname === CSP_REPORT_PATH) {
    return NextResponse.next();
  }

  if (pathname === "/login") {
    return nextWithReportOnlyCsp(req);
  }

  const token = req.cookies.get(SESSION_COOKIE)?.value;
  const session = token ? await verifySessionToken(token) : null;

  if (!session) {
    if (pathname.startsWith("/api/")) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    const loginUrl = new URL("/login", req.url);
    return NextResponse.redirect(loginUrl);
  }

  // A session flagged "must change password" (Super-Admin reset) can only
  // reach the change-password page/API and logout — everything else bounces
  // there, so the temporary password can't be used as a normal login.
  if (session.mcp) {
    const allowed = pathname === "/change-password" || pathname === "/api/auth/change-password";
    if (!allowed) {
      if (pathname.startsWith("/api/")) {
        return NextResponse.json(
          { error: "You must change your password first", code: "PASSWORD_CHANGE_REQUIRED" },
          { status: 403 }
        );
      }
      return NextResponse.redirect(new URL("/change-password", req.url));
    }
  }

  return nextWithReportOnlyCsp(req);
}
