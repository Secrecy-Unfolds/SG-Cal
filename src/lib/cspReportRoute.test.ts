import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// POST /api/csp-report (0.5.37): reachable without a session, so it only
// ever logs one condensed line per violation, refuses anything that isn't a
// small report, and never touches the database.

const query = vi.hoisted(() => vi.fn());
vi.mock("@/lib/db", () => ({ query }));

import * as route from "@/app/api/csp-report/route";
import { cspViolationLines } from "@/lib/cspReport";

const URL_ = "http://localhost/api/csp-report";
const post = (body: BodyInit, type: string | null = "application/csp-report", extra: Record<string, string> = {}) =>
  route.POST(
    new Request(URL_, {
      method: "POST",
      headers: { ...(type ? { "content-type": type } : {}), ...extra },
      body,
    })
  );

const legacyReport = {
  "csp-report": {
    "document-uri": "https://erp.example.test/invoices/12?token=zz-secret-token&x=1",
    referrer: "https://erp.example.test/?token=zz-referrer-token",
    "violated-directive": "script-src-elem 'self' 'nonce-QUJDREVGR0hJSktMTU5PUA==' 'strict-dynamic'",
    "effective-directive": "script-src-elem",
    "original-policy": "default-src 'self'; script-src 'self' 'nonce-QUJDREVGR0hJSktMTU5PUA=='",
    disposition: "report",
    "blocked-uri": "https://evil.example.test/x.js?session=zz-secret-session",
    "source-file": "https://erp.example.test/invoices/12?token=zz-secret-token",
    "line-number": 4,
    "column-number": 9,
    "status-code": 200,
    "script-sample": "alert('zz-sample')",
  },
};

let warn: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  warn = vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
  warn.mockRestore();
  query.mockClear();
});

const logged = () => warn.mock.calls.map((c) => String(c[0]));

describe("POST /api/csp-report", () => {
  it("answers 204 and logs one line, with no query strings, tokens or samples", async () => {
    const res = await post(JSON.stringify(legacyReport));
    expect(res.status).toBe(204);
    expect(await res.text()).toBe("");
    expect(logged()).toEqual([
      "[csp-report] page=/invoices/12 directive=script-src-elem blocked=https://evil.example.test source=https://erp.example.test/invoices/12:4:9 mode=report",
    ]);
    const line = logged()[0];
    for (const leak of ["?", "token", "session", "zz-", "nonce", "alert"]) expect(line).not.toContain(leak);
    expect(query).not.toHaveBeenCalled();
  });

  it("logs each violation of a Reporting API batch", async () => {
    const batch = [
      {
        type: "csp-violation",
        url: "https://erp.example.test/hr?tab=1",
        body: { documentURL: "https://erp.example.test/hr?tab=1", effectiveDirective: "script-src-elem", blockedURL: "inline", disposition: "report" },
      },
      { type: "deprecation", body: { id: "x" } },
      {
        type: "csp-violation",
        url: "https://erp.example.test/company-hierarchy",
        body: { documentURL: "about:srcdoc", effectiveDirective: "font-src", blockedURL: "https://fonts.example.test/a.woff2?k=1" },
      },
    ];
    expect((await post(JSON.stringify(batch), "application/reports+json")).status).toBe(204);
    expect(logged()).toEqual([
      "[csp-report] page=/hr directive=script-src-elem blocked=inline mode=report",
      "[csp-report] page=about:srcdoc directive=font-src blocked=https://fonts.example.test",
    ]);
  });

  it("takes application/json too, with a charset", async () => {
    expect((await post(JSON.stringify(legacyReport), "application/json; charset=utf-8")).status).toBe(204);
    expect(logged()).toHaveLength(1);
  });

  it("refuses a body over 8 KB by its stated length, without logging", async () => {
    const res = await post(JSON.stringify(legacyReport), "application/csp-report", { "content-length": "9000" });
    expect(res.status).toBe(413);
    expect(warn).not.toHaveBeenCalled();
  });

  it("refuses a body over 8 KB while reading it, whatever length it states", async () => {
    const big = JSON.stringify({ "csp-report": { ...legacyReport["csp-report"], "script-sample": "x".repeat(9000) } });
    const res = await post(big);
    expect(res.status).toBe(413);
    expect(warn).not.toHaveBeenCalled();
  });

  it("refuses other content types with 400", async () => {
    for (const type of ["text/plain", "application/x-www-form-urlencoded", "multipart/form-data", null]) {
      expect((await post(JSON.stringify(legacyReport), type)).status, String(type)).toBe(400);
    }
    expect(warn).not.toHaveBeenCalled();
  });

  it("answers 204 to a body it can't read, and logs nothing", async () => {
    for (const body of ["not json", "{", "null", "[]", '{"csp-report": "x"}', '{"other": 1}', "[1, 2, null]"]) {
      expect((await post(body)).status, body).toBe(204);
    }
    expect(warn).not.toHaveBeenCalled();
  });

  it("only handles POST: Next.js answers 405 to any other method", () => {
    expect(typeof route.POST).toBe("function");
    for (const method of ["GET", "HEAD", "PUT", "PATCH", "DELETE", "OPTIONS"]) {
      expect((route as Record<string, unknown>)[method], method).toBeUndefined();
    }
    expect(route.runtime).toBe("nodejs");
  });
});

describe("cspViolationLines", () => {
  it("skips what browser extensions cause", () => {
    const report = (over: Record<string, unknown>) => ({ "csp-report": { ...legacyReport["csp-report"], ...over } });
    expect(cspViolationLines(report({ "blocked-uri": "chrome-extension" }))).toEqual([]);
    expect(cspViolationLines(report({ "source-file": "moz-extension://abc/content.js" }))).toEqual([]);
  });

  it("keeps a line to one line, whatever the report holds", () => {
    const [line] = cspViolationLines({
      "csp-report": { "document-uri": "https://a.test/p%0Aq\n", "effective-directive": "script-src\nFAKE line", "blocked-uri": "eval" },
    });
    expect(line).toBe("[csp-report] page=/p%0Aq directive=script-src blocked=eval");
    expect(line).not.toMatch(/[\r\n]/);
  });

  it("logs at most 10 violations from one body", () => {
    const one = { type: "csp-violation", body: { documentURL: "https://a.test/", effectiveDirective: "img-src", blockedURL: "data" } };
    expect(cspViolationLines(Array.from({ length: 25 }, () => one))).toHaveLength(10);
  });
});
