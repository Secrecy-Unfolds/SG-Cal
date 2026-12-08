import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { MODULE_KEYS, atLeast, effectiveLevel, isGrantLevel, maxLevel } from "@/lib/orgModulesDisplay";

// db/schema.sql is re-run whole by `npm run setup`. Every line that (re)adds
// a module-key CHECK must list every module, or a re-run refuses the rows a
// later block added (0.5.100 found the 0.3.18 line still without
// "relations" once the IGR Department was mapped to it).
describe("the schema's module-key checks", () => {
  it("list every module wherever a constraint is re-added", () => {
    const sql = readFileSync(path.resolve(__dirname, "../../db/schema.sql"), "utf8");
    const lists = [...sql.matchAll(/ADD CONSTRAINT \w+_module_key_check\s+CHECK \(module_key IN \(([^)]*)\)\)/g)].map((m) =>
      m[1].split(",").map((s) => s.trim().replace(/'/g, "")).sort()
    );
    expect(lists.length).toBeGreaterThan(0);
    for (const list of lists) expect(list).toEqual([...MODULE_KEYS].sort());
  });
});

// 0.5.87 (F1 phase a): permission levels.
describe("module permission levels", () => {
  it("takes the highest of the Departments and the person's own grant", () => {
    expect(effectiveLevel({ adminLevel: false, departmentLevels: ["view"], grant: null })).toBe("view");
    expect(effectiveLevel({ adminLevel: false, departmentLevels: ["view", "edit"], grant: null })).toBe("edit");
    expect(effectiveLevel({ adminLevel: false, departmentLevels: ["view"], grant: "approve" })).toBe("approve");
    expect(effectiveLevel({ adminLevel: false, departmentLevels: ["edit"], grant: "view" })).toBe("edit");
    expect(effectiveLevel({ adminLevel: false, departmentLevels: [], grant: null })).toBe("none");
  });

  it("gives Admin-level full access", () => {
    expect(effectiveLevel({ adminLevel: true, departmentLevels: [], grant: null })).toBe("approve");
  });

  it("compares and checks levels", () => {
    expect(atLeast("edit", "view")).toBe(true);
    expect(atLeast("view", "edit")).toBe(false);
    expect(maxLevel([null, "view", undefined])).toBe("view");
    expect(isGrantLevel("none")).toBe(false);
    expect(isGrantLevel("approve")).toBe(true);
  });
});
