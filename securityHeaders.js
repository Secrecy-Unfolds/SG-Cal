// Browser security headers on every page, API answer and file (0.5.34;
// asked for 2026-11-24 after the "continue" audit found the app sent none).
// Used by next.config.js's headers(); checked in
// src/lib/securityHeaders.test.ts.
//
// - Content-Security-Policy, kept to rules that can't break the app's own
//   pages (no script/style rules, which would need per-page nonces for
//   Next.js's inline scripts):
//     frame-ancestors 'self'  no other site can show the app in a frame
//                             (clickjacking); the app's own
//                             company-hierarchy frame still works
//     object-src 'none'       no plugins or embedded objects
//     base-uri 'self'         an injected <base> can't redirect links
//     form-action 'self'      forms can only submit to the app
// - X-Frame-Options SAMEORIGIN: the same as frame-ancestors, for older
//   browsers.
// - X-Content-Type-Options nosniff: a file is only ever treated as the type
//   it says it is.
// - Referrer-Policy strict-origin-when-cross-origin: other sites learn only
//   the app's address, never the page (or a link's ?token=) someone came from.
// - Permissions-Policy: camera, microphone, location, payment, USB and ad
//   topics off; the app uses none of them.
// - Strict-Transport-Security: browsers always use https for 2 years. Not
//   includeSubDomains, so other sites on the same domain are unaffected.
//   Browsers ignore it on plain-http localhost.

const SECURITY_HEADERS = [
  {
    key: "Content-Security-Policy",
    value: "frame-ancestors 'self'; object-src 'none'; base-uri 'self'; form-action 'self'",
  },
  { key: "X-Frame-Options", value: "SAMEORIGIN" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  {
    key: "Permissions-Policy",
    value: "camera=(), microphone=(), geolocation=(), payment=(), usb=(), browsing-topics=()",
  },
  { key: "Strict-Transport-Security", value: "max-age=63072000" },
];

module.exports = { SECURITY_HEADERS };
