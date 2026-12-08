import { describe, expect, it } from "vitest";
const nextConfig = require("../../next.config.js");
const { SECURITY_HEADERS } = require("../../securityHeaders.js");

// securityHeaders.js (0.5.34): the browser security headers every response
// carries, through next.config.js.

const header = (key: string) => (SECURITY_HEADERS as { key: string; value: string }[]).find((h) => h.key === key)?.value;

describe("security headers", () => {
  it("are applied to every path", async () => {
    const rules = await nextConfig.headers();
    expect(rules).toEqual([{ source: "/:path*", headers: SECURITY_HEADERS }]);
  });

  it("stop other sites framing the app, but keep its own frame working", () => {
    expect(header("Content-Security-Policy")).toContain("frame-ancestors 'self'");
    expect(header("X-Frame-Options")).toBe("SAMEORIGIN");
  });

  it("never restrict scripts or styles, which would break Next.js pages and the hierarchy chart", () => {
    const csp = header("Content-Security-Policy") ?? "";
    for (const directive of ["default-src", "script-src", "style-src", "connect-src", "img-src", "font-src"]) {
      expect(csp, directive).not.toContain(directive);
    }
  });

  it("set the rest of the baseline", () => {
    expect(header("Content-Security-Policy")).toBe("frame-ancestors 'self'; object-src 'none'; base-uri 'self'; form-action 'self'");
    expect(header("X-Content-Type-Options")).toBe("nosniff");
    expect(header("Referrer-Policy")).toBe("strict-origin-when-cross-origin");
    expect(header("Permissions-Policy")).toContain("camera=()");
    expect(header("Permissions-Policy")).toContain("geolocation=()");
    // Two years, and not includeSubDomains: other sites on the domain are unaffected.
    expect(header("Strict-Transport-Security")).toBe("max-age=63072000");
  });
});
