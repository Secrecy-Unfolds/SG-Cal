/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  experimental: {
    // /company-hierarchy reads this file at request time; without this it
    // isn't bundled with the page on Vercel. Same path as
    // src/lib/hierarchyChart.ts's HIERARCHY_CHART_FILE.
    outputFileTracingIncludes: {
      "/company-hierarchy": ["./static-pages/company-hierarchy-chart.html"],
    },
  },
};

module.exports = nextConfig;
