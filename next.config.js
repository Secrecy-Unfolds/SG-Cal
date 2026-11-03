/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  experimental: {
    // /company-hierarchy reads this file at request time; without this it
    // isn't bundled with the route on Vercel.
    outputFileTracingIncludes: {
      "/company-hierarchy": ["./docs/company-hierarchy-chart.html"],
    },
  },
};

module.exports = nextConfig;
