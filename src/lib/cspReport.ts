// Reading the browser's content-policy violation reports for
// /api/csp-report (0.5.37; the report-only strict policy is in
// lib/cspPolicy.ts). The route is reachable without a session, so
// everything in a report is treated as untrusted text: each violation is
// cut down to one short log line with no query strings, no tokens and
// nothing that could start a new log line.
//
// Next step: watch these "[csp-report]" lines in the server log for a week,
// then switch the policy to enforcing.

/** Biggest report body read; a real one is well under 2 KB. */
export const CSP_REPORT_MAX_BYTES = 8 * 1024;

/**
 * The types browsers send reports as: application/csp-report (the
 * report-uri form, every browser), application/reports+json (the newer
 * Reporting API), and application/json from some older browsers.
 */
export const CSP_REPORT_TYPES: readonly string[] = ["application/csp-report", "application/reports+json", "application/json"];

/** The media type of a Content-Type header, lower-cased, without parameters. */
export function mediaType(contentType: string | null): string {
  return (contentType ?? "").split(";")[0].trim().toLowerCase();
}

// A body can hold several reports (the Reporting API batches them); more
// than this in one request is ignored.
const MAX_VIOLATIONS_PER_BODY = 10;

// Browser extensions inject scripts and styles of their own, which the
// policy reports on the app's pages. They're not the app's sources and
// would bury the real ones, so they aren't logged.
const EXTENSION_SCHEMES = new Set(["chrome-extension", "moz-extension", "safari-extension", "safari-web-extension", "ms-browser-extension"]);

type Fields = Record<string, unknown>;

const isObject = (v: unknown): v is Fields => typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown) => (typeof v === "string" ? v : "");
const clip = (s: string, max = 120) => s.slice(0, max);

function parseUrl(value: string): URL | null {
  try {
    return new URL(value);
  } catch {
    return null;
  }
}

const schemeOf = (url: URL) => url.protocol.replace(/:$/, "");

// Only printable, space-free text reaches the log, whatever was sent.
const tidy = (s: string) => s.replace(/[^\x21-\x7e]/g, "");

/** The page: its path only, never the query (which can hold a token) or the host. */
function pagePath(value: string): string {
  const url = parseUrl(value);
  if (!url) return "?";
  if (url.protocol === "http:" || url.protocol === "https:") return clip(tidy(url.pathname)) || "/";
  // The company-hierarchy chart's frame reports as about:srcdoc.
  if (url.protocol === "about:") return clip(tidy(`about:${url.pathname}`));
  return clip(tidy(url.protocol));
}

/** What was blocked: a keyword (inline, eval, data, ...) or an address's origin only. */
function blockedSource(value: string): string {
  if (/^[a-z][a-z-]{0,30}$/.test(value)) return value;
  const url = parseUrl(value);
  if (!url) return "?";
  if (url.protocol === "http:" || url.protocol === "https:" || url.protocol === "ws:" || url.protocol === "wss:") {
    return clip(tidy(url.origin));
  }
  return clip(tidy(url.protocol));
}

/** The directive's name only: older reports send the whole directive, nonce included. */
function directiveName(value: string): string {
  const name = value.trim().split(/\s+/)[0]?.toLowerCase() ?? "";
  return /^[a-z][a-z-]{0,40}$/.test(name) ? name : "?";
}

/** The script or file that caused it: origin and path, no query; with its line. */
function sourceLocation(file: string, line: unknown, column: unknown): string | null {
  const url = parseUrl(file);
  if (!url) return null;
  const where =
    url.protocol === "http:" || url.protocol === "https:" ? clip(tidy(url.origin + url.pathname), 160) : clip(tidy(url.protocol));
  const at = [line, column].filter((n): n is number => typeof n === "number" && Number.isInteger(n) && n >= 0);
  return at.length ? `${where}:${at.join(":")}` : where;
}

const isExtension = (value: string) => {
  const scheme = value.split(":")[0].toLowerCase();
  return EXTENSION_SCHEMES.has(scheme);
};

// One violation, in either naming style: the report-uri form's
// "document-uri" / "blocked-uri" or the Reporting API's documentURL / blockedURL.
function violationLine(v: Fields, fallbackPage: string): string | null {
  const page = str(v["document-uri"]) || str(v.documentURL) || fallbackPage;
  const blocked = str(v["blocked-uri"]) || str(v.blockedURL);
  const file = str(v["source-file"]) || str(v.sourceFile);
  if (isExtension(blocked) || isExtension(file)) return null;

  const directive = directiveName(
    str(v["effective-directive"]) || str(v.effectiveDirective) || str(v["violated-directive"]) || str(v.violatedDirective)
  );
  const source = file ? sourceLocation(file, v["line-number"] ?? v.lineNumber, v["column-number"] ?? v.columnNumber) : null;
  const disposition = str(v.disposition);

  return [
    "[csp-report]",
    `page=${pagePath(page)}`,
    `directive=${directive}`,
    `blocked=${blocked ? blockedSource(blocked) : "?"}`,
    ...(source ? [`source=${source}`] : []),
    ...(disposition === "report" || disposition === "enforce" ? [`mode=${disposition}`] : []),
  ].join(" ");
}

/**
 * One log line per violation in a parsed report body, or none when it isn't
 * a report. Takes the report-uri form ({"csp-report": {...}}), the Reporting
 * API's list ([{type: "csp-violation", url, body: {...}}]) and a bare
 * violation object.
 */
export function cspViolationLines(body: unknown): string[] {
  const found: { fields: Fields; page: string }[] = [];
  if (Array.isArray(body)) {
    for (const item of body) {
      if (isObject(item) && item.type === "csp-violation" && isObject(item.body)) {
        found.push({ fields: item.body, page: str(item.url) });
      }
    }
  } else if (isObject(body)) {
    const inner = body["csp-report"];
    if (isObject(inner)) found.push({ fields: inner, page: "" });
    else if ("document-uri" in body || "documentURL" in body) found.push({ fields: body, page: "" });
  }

  const lines: string[] = [];
  for (const { fields, page } of found.slice(0, MAX_VIOLATIONS_PER_BODY)) {
    const line = violationLine(fields, page);
    if (line) lines.push(line);
  }
  return lines;
}

// Anyone can post here, so the log takes at most this many lines a minute
// from each server copy; the rest are dropped (one note says so).
const MAX_LINES_PER_MINUTE = 120;
let windowStart = 0;
let linesThisWindow = 0;
let droppedNoted = false;

/** Writes the lines with console.warn, within the per-minute allowance. */
export function logCspViolations(lines: string[], now = Date.now()): void {
  if (now - windowStart >= 60_000) {
    windowStart = now;
    linesThisWindow = 0;
    droppedNoted = false;
  }
  for (const line of lines) {
    if (linesThisWindow >= MAX_LINES_PER_MINUTE) {
      if (!droppedNoted) {
        console.warn(`[csp-report] more than ${MAX_LINES_PER_MINUTE} reports this minute; the rest are not logged`);
        droppedNoted = true;
      }
      return;
    }
    linesThisWindow++;
    console.warn(line);
  }
}
