const { SECURITY_HEADERS } = require("./securityHeaders");

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // Browser security headers on everything (securityHeaders.js, 0.5.34).
  async headers() {
    return [{ source: "/:path*", headers: SECURITY_HEADERS }];
  },
  experimental: {
    // /company-hierarchy reads this file at request time; without this it
    // isn't bundled with the page on Vercel. Same path as
    // src/lib/hierarchyChart.ts's HIERARCHY_CHART_FILE.
    outputFileTracingIncludes: {
      "/company-hierarchy": ["./static-pages/company-hierarchy-chart.html"],
      // Same for the module map and the briefings (src/lib/staticPages.ts).
      "/module-map": ["./static-pages/erp-module-map.html"],
      "/sg-briefs": ["./static-pages/SG-Briefs-Bilingual.html"],
      "/sg-briefs/document": ["./static-pages/SG-Briefs-Bilingual.html"],
      // (The Arabic PDF font is embedded in the code since 0.5.18, so it
      // needs no entry here: lib/pdf/fonts/arabicFontData.ts.)
    },
  },
};

module.exports = nextConfig;
