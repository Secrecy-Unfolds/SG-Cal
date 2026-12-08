// The strict content policy, sent report-only for now (0.5.37;
// docs/erp-v6-roadmap.md's "Stricter content policy for scripts and styles"
// item).
//
// The enforced policy (securityHeaders.js, 0.5.34) has no script or style
// rules: Next.js puts inline scripts in every page, and a script rule blocks
// them unless each one carries a nonce made fresh for that request. This
// file builds the stricter policy that does. middleware.ts makes the nonce,
// hands it to Next.js (which puts it on its own scripts) and sends the policy
// as Content-Security-Policy-Report-Only: the browser blocks nothing, it
// only reports what this policy would have blocked to /api/csp-report, which
// writes one line per violation to the server log.
//
// Next step: watch the server log ("[csp-report]" lines) for a week of
// normal use. Once it's clean (every source that reports is either added
// here or fixed), switch to enforcing: send this same policy as
// Content-Security-Policy instead, and drop the report-only header.
//
// Pure and free of Node imports: the middleware runs on the Edge runtime.

/** Where browsers send violation reports: app/api/csp-report/route.ts. */
export const CSP_REPORT_PATH = "/api/csp-report";

// The company-hierarchy chart (static-pages/company-hierarchy-chart.html) is
// shown in a srcdoc frame, which inherits this page's policy, so its outside
// sources are allowed here: mermaid from cdnjs, the fonts from Google Fonts.
// The module map (0.5.41) loads the same ones.
const CHART_SCRIPT_HOST = "https://cdnjs.cloudflare.com";
// The SeaGuard briefings (0.5.42, static-pages/SG-Briefs-Bilingual.html)
// load three.js from jsDelivr through an import map, for the 3D model.
// Browsers that understand 'strict-dynamic' allow it through the nonced
// module script anyway; the host is listed for older ones.
const BRIEFS_SCRIPT_HOST = "https://cdn.jsdelivr.net";
const GOOGLE_FONTS_CSS = "https://fonts.googleapis.com";
const GOOGLE_FONTS_FILES = "https://fonts.gstatic.com";
// Profile photos and product pictures: public files in the app's Blob store
// (accepted as public in the roadmap's Data security section).
const PUBLIC_BLOB_FILES = "https://*.public.blob.vercel-storage.com";

/** A fresh nonce for one request: a random UUID, base64-encoded (the Next.js docs' form). */
export function newCspNonce(): string {
  return btoa(crypto.randomUUID());
}

// Base64 only, so a nonce can go inside an HTML attribute or the policy
// as it is (Next.js also refuses one with HTML characters in it).
const NONCE_PATTERN = /^[A-Za-z0-9+/]{16,}={0,2}$/;

export function isCspNonce(value: unknown): value is string {
  return typeof value === "string" && NONCE_PATTERN.test(value);
}

/**
 * The strict policy for one response.
 *
 * - script-src: only scripts carrying this request's nonce, plus whatever
 *   those load ('strict-dynamic', how Next.js loads its page chunks).
 *   Browsers that understand 'strict-dynamic' ignore 'self' and the host;
 *   they're there for older ones. In development Next.js also needs eval.
 * - style-src keeps 'unsafe-inline': the app styles elements inline all over
 *   (animations, sizes, colours) and Next.js adds style tags. Blocking that
 *   would break pages for little gain once scripts are locked down.
 * - img-src: the app's own pictures, data:/blob: previews, the public Blob
 *   store's photos.
 * - connect-src 'self': the browser only ever calls the app's own APIs
 *   (uploads go through them too).
 * - The last four are the enforced policy's rules, repeated so this one is
 *   complete on its own when it's switched to enforcing.
 */
export function buildReportOnlyCsp(nonce: string, isDev: boolean): string {
  const directives: string[][] = [
    ["default-src", "'self'"],
    ["script-src", "'self'", `'nonce-${nonce}'`, "'strict-dynamic'", CHART_SCRIPT_HOST, BRIEFS_SCRIPT_HOST, ...(isDev ? ["'unsafe-eval'"] : [])],
    ["style-src", "'self'", "'unsafe-inline'", GOOGLE_FONTS_CSS],
    ["img-src", "'self'", "data:", "blob:", PUBLIC_BLOB_FILES],
    ["font-src", "'self'", "data:", GOOGLE_FONTS_FILES],
    ["connect-src", "'self'"],
    ["frame-src", "'self'"],
    ["object-src", "'none'"],
    ["base-uri", "'self'"],
    ["form-action", "'self'"],
    ["frame-ancestors", "'self'"],
    ["report-uri", CSP_REPORT_PATH],
  ];
  return directives.map((d) => d.join(" ")).join("; ");
}

/**
 * Puts the nonce on every <script> of a whole HTML document shown in a
 * srcdoc frame (the company-hierarchy chart). The frame inherits the page's
 * policy, and with 'strict-dynamic' a script without the nonce would be
 * reported, whatever its host. A missing or malformed nonce leaves the HTML
 * as it is, so nothing but a real nonce is ever written into it.
 */
export function withScriptNonce(html: string, nonce: string | null | undefined): string {
  if (!isCspNonce(nonce)) return html;
  return html.replace(/<script(?=[\s>])/gi, `<script nonce="${nonce}"`);
}
