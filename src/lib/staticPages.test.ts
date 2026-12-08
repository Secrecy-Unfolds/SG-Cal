import { existsSync, mkdtempSync, readFileSync, readdirSync, writeFileSync, mkdirSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  BRIEFS_FILE,
  MODULE_MAP_FILE,
  STATIC_PAGES,
  canOpenStaticPage,
  readStaticPage,
  staticPageExists,
} from "@/lib/staticPages";
import { ERP_MODULES, MODULE_GROUPS, PORTAL_MODULE_KEY } from "@/lib/modules/registry";

const ROOT = path.resolve(__dirname, "../..");

describe("readStaticPage / staticPageExists", () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "static-pages-"));
  mkdirSync(path.join(dir, "static-pages"));
  writeFileSync(path.join(dir, "static-pages", "a.html"), "<p>hi</p>");

  it("reads a file that's there, and answers null / false for one that isn't", async () => {
    expect(await readStaticPage(path.join("static-pages", "a.html"), dir)).toBe("<p>hi</p>");
    expect(await readStaticPage(path.join("static-pages", "missing.html"), dir)).toBeNull();
    expect(await staticPageExists(path.join("static-pages", "a.html"), dir)).toBe(true);
    expect(await staticPageExists(path.join("static-pages", "missing.html"), dir)).toBe(false);
  });

  it("finds both pages' files in the repo", async () => {
    expect(await staticPageExists(MODULE_MAP_FILE, ROOT)).toBe(true);
    expect(await staticPageExists(BRIEFS_FILE, ROOT)).toBe(true);
  });

  it("ships both files with their pages in a production build", () => {
    const config = readFileSync(path.join(ROOT, "next.config.js"), "utf8");
    const posix = (f: string) => `./${f.split(path.sep).join("/")}`;
    expect(config).toContain(`"/module-map": ["${posix(MODULE_MAP_FILE)}"]`);
    expect(config).toContain(`"/sg-briefs/document": ["${posix(BRIEFS_FILE)}"]`);
  });
});

// static-pages/erp-module-map.html is hand-written, so this keeps it in step
// with lib/modules/registry.ts: the same modules, labels, groups and routes.
describe("the module map", () => {
  const html = readFileSync(path.join(ROOT, MODULE_MAP_FILE), "utf8");
  const escape = (s: string) => s.replace(/&/g, "&amp;");

  it("has one card per module, with its registry label, route and status", () => {
    const cards = [...html.matchAll(/<a class="mod (live|planned)" data-module="([a-z_]+)" href="([^"]+)"[^>]*><span>([^<]+)<\/span>/g)];
    expect(cards.map((c) => c[2]).sort()).toEqual(ERP_MODULES.map((m) => m.key).sort());
    for (const [, status, key, href, label] of cards) {
      const m = ERP_MODULES.find((x) => x.key === key)!;
      expect(status).toBe(m.status);
      expect(href).toBe(m.href);
      expect(label).toBe(escape(m.label));
    }
  });

  it("puts each card under its own group, in the sidebar's order", () => {
    const sections = [...html.matchAll(/<section class="group" data-group="([a-z_]+)">([\s\S]*?)<\/section>/g)];
    expect(sections.map((s) => s[1])).toEqual(MODULE_GROUPS.map((g) => g.key));
    for (const [, group, body] of sections) {
      const keys = [...body.matchAll(/data-module="([a-z_]+)"/g)].map((x) => x[1]);
      expect(keys).toEqual(ERP_MODULES.filter((m) => m.group === group).map((m) => m.key));
    }
  });

  it("uses only registry modules, the portal and groups in its diagrams, with registry labels", () => {
    const diagrams = [...html.matchAll(/<pre class="mermaid">([\s\S]*?)<\/pre>/g)].map((d) => d[1]);
    expect(diagrams.length).toBeGreaterThan(0);
    const allowed = new Set([...ERP_MODULES.map((m) => m.key), PORTAL_MODULE_KEY, ...MODULE_GROUPS.map((g) => `g_${g.key}`)]);
    for (const d of diagrams) {
      for (const [, id, label] of d.matchAll(/\b([a-z_]+)\["([^"]+)"\]/g)) {
        expect(allowed.has(id), id).toBe(true);
        const m = ERP_MODULES.find((x) => x.key === id);
        if (m) expect(label).toBe(m.label);
        const g = MODULE_GROUPS.find((x) => `g_${x.key}` === id);
        if (g) expect(label).toBe(g.label);
      }
      for (const [, id, href] of d.matchAll(/click ([a-z_]+) "([^"]+)" _top/g)) {
        expect(ERP_MODULES.find((x) => x.key === id)?.href, id).toBe(href);
      }
    }
  });

  it("marks exactly the planned modules as dashed in each diagram", () => {
    for (const [, d] of html.matchAll(/<pre class="mermaid">([\s\S]*?)<\/pre>/g)) {
      const nodes = new Set([...d.matchAll(/\b([a-z_]+)\["/g)].map((x) => x[1]).filter((id) => !id.startsWith("g_")));
      if (nodes.size === 0) continue;
      const dashed = new Set((/class ([a-z_,]+) planned/.exec(d)?.[1] ?? "").split(",").filter(Boolean));
      const planned = [...nodes].filter((id) => id === PORTAL_MODULE_KEY || ERP_MODULES.find((m) => m.key === id)?.status === "planned");
      expect([...dashed].sort()).toEqual(planned.sort());
    }
  });
});

// The /hidden-links cards (0.5.66): every file in static-pages/ is listed,
// each card's address is a real page, and each card shows only to the
// people its page lets in.
describe("STATIC_PAGES", () => {
  it("lists every file in static-pages/, once", () => {
    const files = readdirSync(path.join(ROOT, "static-pages")).filter((f) => f.endsWith(".html"));
    const listed = STATIC_PAGES.map((p) => path.basename(p.file));
    expect([...listed].sort()).toEqual([...files].sort());
    expect(new Set(STATIC_PAGES.map((p) => p.href)).size).toBe(STATIC_PAGES.length);
  });

  it("points each card at a page that exists and ships its file", () => {
    const config = readFileSync(path.join(ROOT, "next.config.js"), "utf8");
    for (const p of STATIC_PAGES) {
      expect(existsSync(path.join(ROOT, "src", "app", p.href.slice(1), "page.tsx"))).toBe(true);
      expect(config).toContain(`"${p.href}": ["./${p.file.split(path.sep).join("/")}"]`);
    }
  });

  it("shows the module map to Admin-level, the others to the Super Admin or the CEO", () => {
    const admin = { role: "admin" as const, isCeo: false };
    const superAdmin = { role: "super_admin" as const, isCeo: false };
    const ceo = { role: "user" as const, isCeo: true };
    const user = { role: "user" as const, isCeo: false };
    expect(canOpenStaticPage("admin", admin)).toBe(true);
    expect(canOpenStaticPage("admin", user)).toBe(false);
    expect(canOpenStaticPage("super_admin_or_ceo", superAdmin)).toBe(true);
    expect(canOpenStaticPage("super_admin_or_ceo", ceo)).toBe(true);
    expect(canOpenStaticPage("super_admin_or_ceo", admin)).toBe(false);
    expect(canOpenStaticPage("super_admin_or_ceo", user)).toBe(false);
  });
});
