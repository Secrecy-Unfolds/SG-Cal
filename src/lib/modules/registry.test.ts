import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { MODULE_KEYS } from "@/lib/orgModulesDisplay";
import {
  ERP_MODULES,
  MODULE_GROUPS,
  canOpenErpModule,
  erpModuleByKey,
  erpModuleForPath,
  visibleErpModules,
} from "@/lib/modules/registry";

// lib/modules/registry.ts (0.5.40): the one list the sidebar, the placeholder
// pages and the module map read.

const APP = path.resolve(__dirname, "../../app");

describe("the registry", () => {
  it("has unique keys and routes, with chart-safe keys", () => {
    const keys = ERP_MODULES.map((m) => m.key);
    const hrefs = ERP_MODULES.map((m) => m.href);
    expect(new Set(keys).size).toBe(keys.length);
    expect(new Set(hrefs).size).toBe(hrefs.length);
    for (const key of keys) expect(key).toMatch(/^[a-z_]+$/);
  });

  it("is 24 modules in ten groups, each group with at least one module", () => {
    // 0.5.100: + Investor & Government Relations (live, Governance).
    expect(ERP_MODULES).toHaveLength(24);
    expect(MODULE_GROUPS).toHaveLength(10);
    for (const g of MODULE_GROUPS) expect(ERP_MODULES.some((m) => m.group === g.key)).toBe(true);
    for (const m of ERP_MODULES) expect(MODULE_GROUPS.some((g) => g.key === m.group)).toBe(true);
  });

  it("covers every live module exactly once, on its existing route", () => {
    const live = ERP_MODULES.filter((m) => m.status === "live");
    expect(live.map((m) => m.liveKey).sort()).toEqual([...MODULE_KEYS].sort());
    for (const m of live) expect(m.href).toBe(`/${m.liveKey}`);
  });

  it("gives every planned module its sections and a placeholder page", () => {
    const planned = ERP_MODULES.filter((m) => m.status === "planned");
    expect(planned).toHaveLength(18);
    for (const m of planned) {
      expect(m.liveKey).toBeUndefined();
      expect(m.sections.length).toBeGreaterThan(0);
      const page = path.join(APP, "(app)", m.href.slice(1), "page.tsx");
      expect(existsSync(page), page).toBe(true);
      expect(readFileSync(page, "utf8")).toContain(`moduleKey="${m.key}"`);
    }
  });

  it("links planned pages only to Admin-level pages that exist", () => {
    for (const m of ERP_MODULES) {
      for (const r of m.related ?? []) {
        const route = r.href.split("?")[0].slice(1);
        const inApp = existsSync(path.join(APP, "(app)", route, "page.tsx"));
        expect(inApp, r.href).toBe(true);
        // Super-Admin-only pages would turn an Admin away.
        expect(["settings", "data-access"]).not.toContain(route);
      }
    }
  });
});

describe("erpModuleForPath", () => {
  it("finds a module from its route and its detail pages", () => {
    expect(erpModuleForPath("/accounting")?.key).toBe("accounting");
    expect(erpModuleForPath("/sales/orders/12")?.key).toBe("sales");
    expect(erpModuleForPath("/purchase-orders/5")?.key).toBe("procurement");
    expect(erpModuleForPath("/field-service")?.key).toBe("field_service");
    expect(erpModuleForPath("/plm")?.key).toBe("plm");
    expect(erpModuleForPath("/relations/investors/3")?.key).toBe("relations");
  });

  it("finds nothing outside the modules, or on a look-alike route", () => {
    expect(erpModuleForPath("/")).toBeNull();
    expect(erpModuleForPath("/calendar")).toBeNull();
    expect(erpModuleForPath("/organization")).toBeNull();
    expect(erpModuleForPath("/hrx")).toBeNull();
  });
});

describe("who sees which module", () => {
  it("shows Admin-level every module, planned ones included", () => {
    expect(visibleErpModules({ isAdmin: true, moduleKeys: [] })).toHaveLength(ERP_MODULES.length);
  });

  it("shows anyone else only the live modules their Department maps to", () => {
    const seen = visibleErpModules({ isAdmin: false, moduleKeys: ["hr", "inventory"] }).map((m) => m.key);
    expect(seen).toEqual(["inventory", "hr"]);
    expect(visibleErpModules({ isAdmin: false, moduleKeys: [] })).toEqual([]);
  });

  it("never shows a plain user a planned module", () => {
    const plm = erpModuleByKey("plm")!;
    expect(canOpenErpModule(plm, { isAdmin: false, moduleKeys: [...MODULE_KEYS, "plm"] })).toBe(false);
    expect(canOpenErpModule(plm, { isAdmin: true, moduleKeys: [] })).toBe(true);
  });
});
