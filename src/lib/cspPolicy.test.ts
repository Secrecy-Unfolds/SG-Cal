import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { buildReportOnlyCsp, CSP_REPORT_PATH, isCspNonce, newCspNonce, withScriptNonce } from "@/lib/cspPolicy";
import { HIERARCHY_CHART_FILE } from "@/lib/hierarchyChart";
import { BRIEFS_FILE, MODULE_MAP_FILE } from "@/lib/staticPages";
// How Next.js 14.2 finds the nonce in a request's policy (app-render.js).
import { getScriptNonceFromHeader } from "next/dist/server/app-render/get-script-nonce-from-header";

// lib/cspPolicy.ts (0.5.37): the strict content policy middleware.ts sends
// report-only, with a fresh nonce per request.

const directive = (policy: string, name: string) =>
  policy
    .split(";")
    .map((d) => d.trim())
    .find((d) => d.split(" ")[0] === name);

describe("newCspNonce", () => {
  it("is base64 of a random UUID, different every time", () => {
    const a = newCspNonce();
    const b = newCspNonce();
    expect(a).not.toBe(b);
    expect(isCspNonce(a)).toBe(true);
    expect(atob(a)).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
  });
});

describe("buildReportOnlyCsp", () => {
  const nonce = newCspNonce();
  const policy = buildReportOnlyCsp(nonce, false);

  it("allows only scripts with this request's nonce, and what they load", () => {
    expect(directive(policy, "script-src")).toBe(`script-src 'self' 'nonce-${nonce}' 'strict-dynamic' https://cdnjs.cloudflare.com https://cdn.jsdelivr.net`);
    expect(directive(policy, "default-src")).toBe("default-src 'self'");
  });

  it("is where Next.js finds the nonce for its own scripts", () => {
    expect(getScriptNonceFromHeader(policy)).toBe(nonce);
  });

  it("lets Next.js's development mode use eval, and only there", () => {
    expect(policy).not.toContain("'unsafe-eval'");
    expect(directive(buildReportOnlyCsp(nonce, true), "script-src")).toContain("'unsafe-eval'");
  });

  it("sends reports to /api/csp-report", () => {
    expect(CSP_REPORT_PATH).toBe("/api/csp-report");
    expect(directive(policy, "report-uri")).toBe("report-uri /api/csp-report");
  });

  it("repeats the enforced rules, so it's complete when it's switched to enforcing", () => {
    for (const rule of ["frame-ancestors 'self'", "object-src 'none'", "base-uri 'self'", "form-action 'self'"]) {
      expect(policy).toContain(rule);
    }
  });

  it("allows the app's own sources: inline styles, Blob photos, data/blob previews", () => {
    expect(directive(policy, "style-src")).toContain("'unsafe-inline'");
    expect(directive(policy, "img-src")).toBe("img-src 'self' data: blob: https://*.public.blob.vercel-storage.com");
    expect(directive(policy, "connect-src")).toBe("connect-src 'self'");
  });

  // The chart's frame inherits the page's policy: every outside address it
  // loads a script, stylesheet or font from must be allowed.
  it("allows every outside source the company-hierarchy chart loads", () => {
    const html = readFileSync(path.resolve(__dirname, "../..", HIERARCHY_CHART_FILE), "utf8");
    const scripts = [...html.matchAll(/<script[^>]*\ssrc="(https:[^"]+)"/g)].map((m) => new URL(m[1]).origin);
    const styles = [...html.matchAll(/<link[^>]*rel="stylesheet"[^>]*/g)].map((m) => new URL(/href="([^"]+)"/.exec(m[0])![1]).origin);
    expect(scripts).toEqual(["https://cdnjs.cloudflare.com"]);
    expect(styles).toEqual(["https://fonts.googleapis.com"]);
    for (const origin of scripts) expect(directive(policy, "script-src")).toContain(origin);
    for (const origin of styles) expect(directive(policy, "style-src")).toContain(origin);
    expect(directive(policy, "font-src")).toContain("https://fonts.gstatic.com");
  });

  // 0.5.41: the module map is shown the same way, from the same sources.
  it("allows every outside source the module map loads", () => {
    const html = readFileSync(path.resolve(__dirname, "../..", MODULE_MAP_FILE), "utf8");
    const scripts = [...html.matchAll(/<script[^>]*\ssrc="(https:[^"]+)"/g)].map((m) => new URL(m[1]).origin);
    const styles = [...html.matchAll(/<link[^>]*rel="stylesheet"[^>]*/g)].map((m) => new URL(/href="([^"]+)"/.exec(m[0])![1]).origin);
    expect(scripts).toEqual(["https://cdnjs.cloudflare.com"]);
    expect(styles).toEqual(["https://fonts.googleapis.com"]);
    for (const origin of scripts) expect(directive(policy, "script-src")).toContain(origin);
    for (const origin of styles) expect(directive(policy, "style-src")).toContain(origin);
  });

  // 0.5.42: the briefings' 3D model loads three.js through an import map.
  it("allows every outside source the briefings load", () => {
    const html = readFileSync(path.resolve(__dirname, "../..", BRIEFS_FILE), "utf8");
    const importMap = /<script type="importmap">([\s\S]*?)<\/script>/.exec(html);
    expect(importMap).not.toBeNull();
    const imports = Object.values(JSON.parse(importMap![1]).imports as Record<string, string>).map((u) => new URL(u).origin);
    const scripts = [...html.matchAll(/<script[^>]*\ssrc="(https:[^"]+)"/g)].map((m) => new URL(m[1]).origin);
    const styles = [...html.matchAll(/<link[^>]*rel="stylesheet"[^>]*/g)].map((m) => new URL(/href="([^"]+)"/.exec(m[0])![1]).origin);
    for (const origin of [...imports, ...scripts]) expect(directive(policy, "script-src")).toContain(origin);
    for (const origin of styles) expect(directive(policy, "style-src")).toContain(origin);
    expect(new Set(imports)).toEqual(new Set(["https://cdn.jsdelivr.net"]));
  });
});

describe("withScriptNonce", () => {
  const nonce = newCspNonce();

  it("puts the nonce on every script of the chart", () => {
    const html = readFileSync(path.resolve(__dirname, "../..", HIERARCHY_CHART_FILE), "utf8");
    const out = withScriptNonce(html, nonce);
    const tags = out.match(/<script\b[^>]*>/g) ?? [];
    expect(tags.length).toBe(2);
    for (const tag of tags) expect(tag).toContain(`nonce="${nonce}"`);
  });

  it("puts the nonce on every script of the module map and the briefings", () => {
    for (const [file, count] of [[MODULE_MAP_FILE, 3], [BRIEFS_FILE, 5]] as const) {
      const out = withScriptNonce(readFileSync(path.resolve(__dirname, "../..", file), "utf8"), nonce);
      const tags = out.match(/<script\b[^>]*>/g) ?? [];
      expect(tags.length).toBe(count);
      for (const tag of tags) expect(tag).toContain(`nonce="${nonce}"`);
    }
  });

  it("handles any case and leaves other tags alone", () => {
    expect(withScriptNonce('<SCRIPT src="a.js"></SCRIPT><scripted>', nonce)).toBe(`<script nonce="${nonce}" src="a.js"></SCRIPT><scripted>`);
  });

  it("leaves the HTML as it is without a real nonce", () => {
    const html = "<script>go()</script>";
    expect(withScriptNonce(html, null)).toBe(html);
    expect(withScriptNonce(html, "")).toBe(html);
    expect(withScriptNonce(html, '"><img src=x onerror=alert(1)>')).toBe(html);
  });
});
