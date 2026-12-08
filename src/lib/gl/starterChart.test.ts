import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { GL_SYSTEM_KEYS, parentGroupCode, type GlAccountType } from "@/lib/gl/glDisplay";

// db/schema.sql's SeaGuard starter chart (0.5.43): read straight from the
// seed, so the chart, the automatic postings' system keys and the parent rule
// can't drift apart.

const schema = readFileSync(path.resolve(__dirname, "../../../db/schema.sql"), "utf8");
const seed = /gl_starter_chart_v1'\) THEN\s+INSERT INTO gl_accounts[^;]*?VALUES([\s\S]*?)ON CONFLICT/.exec(schema);

type SeedRow = { code: string; name: string; type: GlAccountType; isGroup: boolean; systemKey: string | null };
const rows: SeedRow[] = [
  ...(seed?.[1] ?? "").matchAll(/\('(\d{4})', '((?:[^']|'')+)', '(\w+)', (true|false), (NULL|'(\w+)')\)/g),
].map((m) => ({
  code: m[1],
  name: m[2],
  type: m[3] as GlAccountType,
  isGroup: m[4] === "true",
  systemKey: m[6] ?? null,
}));

describe("the starter chart", () => {
  it("is in the schema, with about 70 postable accounts under group headings", () => {
    expect(seed).not.toBeNull();
    // 0.5.49 added Finance costs (7000) and Interest on loans (7100);
    // 0.5.50 Miscellaneous expenses (6950).
    expect(rows.length).toBe(93);
    expect(rows.filter((r) => !r.isGroup).length).toBe(73);
  });

  it("has unique four-digit codes and names", () => {
    expect(new Set(rows.map((r) => r.code)).size).toBe(rows.length);
    expect(new Set(rows.map((r) => r.name)).size).toBe(rows.length);
  });

  it("has every system key the postings use, once, on a postable account", () => {
    const keyed = rows.filter((r) => r.systemKey !== null);
    expect(keyed.map((r) => r.systemKey).sort()).toEqual([...GL_SYSTEM_KEYS].sort());
    for (const r of keyed) expect(r.isGroup, r.code).toBe(false);
  });

  it("puts every account under a group of the same type, roots aside", () => {
    const groups = new Map(rows.filter((r) => r.isGroup).map((r) => [r.code, r]));
    const groupCodes = new Set(groups.keys());
    for (const r of rows) {
      const parent = parentGroupCode(r.code, groupCodes);
      if (r.code.endsWith("000")) {
        expect(parent, r.code).toBeNull();
        expect(r.isGroup, r.code).toBe(true);
        continue;
      }
      expect(parent, r.code).not.toBeNull();
      expect(groups.get(parent!)!.type, r.code).toBe(r.type);
    }
  });

  it("has an income account for each of SeaGuard's revenue streams", () => {
    const income = rows.filter((r) => r.type === "income" && !r.isGroup).map((r) => r.name);
    for (const stream of [
      "Platform sales",
      "Mission and customer configuration",
      "Installation and deployment",
      "Training services",
      "Spare parts sales",
      "Software subscriptions",
      "AI services",
      "Support and maintenance contracts",
    ]) {
      expect(income).toContain(stream);
    }
  });
});
