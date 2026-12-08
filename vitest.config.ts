import { defineConfig } from "vitest/config";
import path from "node:path";

// Unit tests only, for now — pure lib/*.ts business logic, no DB, no React
// rendering (docs/erp-v5-roadmap.md's "Automated tests" item, scoped via
// AskUserQuestion 2026-10-12: Vitest, starting at lib/*.ts). Node
// environment is enough; add "jsdom" later if component tests are added.
export default defineConfig({
  test: {
    environment: "node",
    include: ["src/**/*.test.ts"],
  },
  // Same JSX runtime as Next (no `import React` in .tsx files), so a test can
  // call server-side code written in JSX, e.g. lib/pdf/'s PDF renderers.
  esbuild: { jsx: "automatic" },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
});
