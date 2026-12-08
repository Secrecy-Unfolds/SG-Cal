import { readFile, stat } from "fs/promises";
import path from "path";
import { HIERARCHY_CHART_FILE } from "@/lib/hierarchyChart";
import { isAdminLevel, type UserRole } from "@/lib/users";

// Whole HTML documents kept in static-pages/ (committed; see
// lib/hierarchyChart.ts for why not docs/, Pages/ or public/) and shown
// behind the login by their own pages. Each file must also be listed in
// next.config.js's outputFileTracingIncludes, or a production build won't
// ship it with its page.
//
// - The ERP module map (0.5.41, /module-map): Admin-level, the same
//   audience as the planned modules it shows.
// - The SeaGuard briefings (0.5.42, /sg-briefs): Super Admin or the CEO,
//   like /company-hierarchy (the user: "the sg-briefs should only be opened
//   by ceo or super admin like the company herarchy"). Confidential.
export const MODULE_MAP_FILE = path.join("static-pages", "erp-module-map.html");
export const BRIEFS_FILE = path.join("static-pages", "SG-Briefs-Bilingual.html");

// Who may open a static page: "admin" = Admin-level; "super_admin_or_ceo" =
// the Super Admin or whoever holds the CEO job title. The same rules each
// page checks itself (app/module-map, app/company-hierarchy, app/sg-briefs).
export type StaticPageAudience = "admin" | "super_admin_or_ceo";

export type StaticPageEntry = {
  href: string;
  title: string;
  description: string;
  file: string;
  audience: StaticPageAudience;
};

// Every page in static-pages/, for the unlinked /hidden-links page (0.5.66;
// the user: "a page hidden links where all static pages can be accessed in
// the form of cards"). lib/staticPages.test.ts fails when a file in
// static-pages/ has no entry here, so a new one can't be left off.
export const STATIC_PAGES: StaticPageEntry[] = [
  {
    href: "/company-hierarchy",
    title: "Company hierarchy",
    description: "The company's structure as one chart.",
    file: HIERARCHY_CHART_FILE,
    audience: "super_admin_or_ceo",
  },
  {
    href: "/module-map",
    title: "ERP module map",
    description: "Every ERP module, its group, and how the modules feed each other.",
    file: MODULE_MAP_FILE,
    audience: "admin",
  },
  {
    href: "/sg-briefs",
    title: "SeaGuard briefings",
    description: "The bilingual briefings, in English and Arabic. Confidential.",
    file: BRIEFS_FILE,
    audience: "super_admin_or_ceo",
  },
];

// Pages inside the app (with the sidebar) that are also kept out of the
// menus and reached from /hidden-links. Unlike STATIC_PAGES they have no
// file; each page decides who sees what.
export type HiddenAppPage = { href: string; title: string; description: string; audienceLabel: string };

export const HIDDEN_APP_PAGES: HiddenAppPage[] = [
  {
    // 0.5.106 (docs/erp-v6-roadmap.md "SOPs"; the user, 2026-12-08).
    href: "/sops",
    title: "SOPs",
    description: "Every module's how-to questions, each with its full step-by-step process.",
    audienceLabel: "Each module's SOPs to those who can open it",
  },
];

export const STATIC_PAGE_AUDIENCE_LABELS: Record<StaticPageAudience, string> = {
  admin: "Admin-level",
  super_admin_or_ceo: "Super Admin or the CEO",
};

// Whether this viewer may open a page for this audience.
export function canOpenStaticPage(audience: StaticPageAudience, viewer: { role: UserRole; isCeo: boolean }): boolean {
  if (audience === "admin") return isAdminLevel(viewer.role);
  return viewer.role === "super_admin" || viewer.isCeo;
}

// The file's HTML, or null when it isn't there (its page answers with the
// 404 screen). Any other read failure throws, so the page answers with the
// 500 screen instead of an empty response.
export async function readStaticPage(file: string, cwd: string = process.cwd()): Promise<string | null> {
  try {
    return await readFile(path.join(cwd, file), "utf8");
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw err;
  }
}

// Whether the file is there, without reading it (the briefings are 2.6 MB).
export async function staticPageExists(file: string, cwd: string = process.cwd()): Promise<boolean> {
  try {
    return (await stat(path.join(cwd, file))).isFile();
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return false;
    throw err;
  }
}
