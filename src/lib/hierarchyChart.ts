import { readFile } from "fs/promises";
import path from "path";

// The company hierarchy chart is a standalone HTML file, read at request
// time by /company-hierarchy. It lives in static-pages/ (committed) rather
// than docs/ (gitignored), because a production build only has what git has —
// next.config.js's outputFileTracingIncludes ships it with the page and must
// name this same path. Not "Pages/": on Windows Next.js reads that as its
// pages/ router folder (case-insensitive), switches on the pages+app compat
// types and `next build` fails. Not "public/": that would serve the chart
// to anyone, without the login check.
export const HIERARCHY_CHART_FILE = path.join("static-pages", "company-hierarchy-chart.html");

// The chart's HTML, or null when the file isn't there. A missing file means
// the page doesn't exist on this deployment (the page answers with the 404
// screen). Any other read failure throws, so the page answers with the 500
// screen instead of an empty response.
export async function readHierarchyChart(
  file: string = path.join(process.cwd(), HIERARCHY_CHART_FILE)
): Promise<string | null> {
  try {
    return await readFile(file, "utf8");
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw err;
  }
}
