import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { getScriptNonceFromHeader } from "next/dist/server/app-render/get-script-nonce-from-header";
import { config, middleware } from "@/middleware";
import { signSession, SESSION_COOKIE } from "@/lib/session";

// middleware.ts: still refuses every page and API without a session
// (rule 1 of the roadmap's Data security section), and since 0.5.37 sends
// the strict content policy report-only, with a fresh nonce per request
// that also reaches Next.js through the request headers.

beforeAll(() => {
  vi.stubEnv("SESSION_SECRET", "zz-test-secret-for-middleware-tests-only");
});
afterAll(() => vi.unstubAllEnvs());

const request = (path: string, token?: string) =>
  new NextRequest(`http://localhost${path}`, token ? { headers: { cookie: `${SESSION_COOKIE}=${token}` } } : undefined);
const reportOnly = (res: Response) => res.headers.get("Content-Security-Policy-Report-Only");
const passedThrough = (res: Response) => res.headers.get("x-middleware-next") === "1";

describe("middleware", () => {
  it("sends /login the report-only policy with a nonce that differs per request", async () => {
    const a = await middleware(request("/login"));
    const b = await middleware(request("/login"));
    expect(passedThrough(a)).toBe(true);
    const nonceA = getScriptNonceFromHeader(reportOnly(a) ?? "");
    const nonceB = getScriptNonceFromHeader(reportOnly(b) ?? "");
    expect(nonceA).toMatch(/^[A-Za-z0-9+/]+={0,2}$/);
    expect(nonceB).toBeTruthy();
    expect(nonceA).not.toBe(nonceB);
    expect(reportOnly(a)).toContain("'strict-dynamic'");
    expect(reportOnly(a)).toContain("report-uri /api/csp-report");
  });

  it("hands Next.js the same policy and nonce on the request, and enforces nothing new", async () => {
    const res = await middleware(request("/login"));
    const policy = reportOnly(res);
    const nonce = getScriptNonceFromHeader(policy ?? "");
    expect(res.headers.get("x-middleware-request-content-security-policy")).toBe(policy);
    expect(res.headers.get("x-middleware-request-x-nonce")).toBe(nonce);
    expect(res.headers.get("x-middleware-override-headers")?.split(",")).toEqual(
      expect.arrayContaining(["content-security-policy", "x-nonce"])
    );
    // The enforced policy still comes only from next.config.js.
    expect(res.headers.get("Content-Security-Policy")).toBeNull();
  });

  it("still answers 401 JSON to an API call without a session", async () => {
    const res = await middleware(request("/api/events"));
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: "Unauthorized" });
    expect(passedThrough(res)).toBe(false);
  });

  it("still sends a page without a session to /login", async () => {
    const res = await middleware(request("/accounting"));
    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toBe("http://localhost/login");
  });

  it("refuses a forged session token", async () => {
    expect((await middleware(request("/api/events", "zz-not-a-real-token"))).status).toBe(401);
  });

  it("lets a signed-in page through, with the report-only policy", async () => {
    const token = await signSession({ uid: 999001, username: "zz_csp_test", role: "user" });
    const res = await middleware(request("/", token));
    expect(passedThrough(res)).toBe(true);
    expect(getScriptNonceFromHeader(reportOnly(res) ?? "")).toBeTruthy();
  });

  it("still locks a must-change-password session to the change-password page", async () => {
    const token = await signSession({ uid: 999001, username: "zz_csp_test", role: "user", mcp: true });
    const api = await middleware(request("/api/events", token));
    expect(api.status).toBe(403);
    expect((await api.json()).code).toBe("PASSWORD_CHANGE_REQUIRED");
    const page = await middleware(request("/", token));
    expect(page.headers.get("location")).toBe("http://localhost/change-password");
    const allowed = await middleware(request("/change-password", token));
    expect(passedThrough(allowed)).toBe(true);
    expect(reportOnly(allowed)).toBeTruthy();
  });

  it("lets /api/csp-report through without a session", async () => {
    const res = await middleware(request("/api/csp-report"));
    expect(passedThrough(res)).toBe(true);
    expect(res.status).toBe(200);
  });

  it("leaves /api/csp-report and /api/cron out of the matcher, but nothing else under /api", () => {
    const matcher = new RegExp(`^${config.matcher[0]}$`);
    expect(matcher.test("/api/csp-report")).toBe(false);
    expect(matcher.test("/api/cron/daily-digest")).toBe(false);
    // 0.5.39: a locked Super Admin's unlock code is used before signing in.
    expect(matcher.test("/api/auth/unlock/request")).toBe(false);
    expect(matcher.test("/api/auth/unlock/verify")).toBe(false);
    for (const path of ["/api/events", "/api/files/receipt/1", "/api/users", "/login", "/", "/company-hierarchy", "/api/auth/change-password"]) {
      expect(matcher.test(path), path).toBe(true);
    }
  });
});
