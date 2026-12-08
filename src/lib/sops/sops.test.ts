import { existsSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { MODULE_SOPS, sopCount, sopsForModule } from "@/lib/sops";
import { sopSearchText } from "@/lib/sops/types";
import { ERP_MODULES } from "@/lib/modules/registry";
import { HIDDEN_APP_PAGES } from "@/lib/staticPages";
import { SOP_AREAS } from "@/lib/sops/areas";

// The SOPs (0.5.106): what the /sops page renders.
describe("the SOPs", () => {
  // Modules' SOPs and the everyday pages' (0.5.108) share one id space.
  const all = [...MODULE_SOPS, ...SOP_AREAS.map((a) => a.sops)].flatMap((m) =>
    m.topics.flatMap((t) => t.sops.map((s) => ({ module: m.moduleKey, sop: s })))
  );

  it("are for modules that exist, once each", () => {
    const keys = MODULE_SOPS.map((m) => m.moduleKey);
    expect(new Set(keys).size).toBe(keys.length);
    for (const k of keys) expect(ERP_MODULES.some((m) => m.key === k), k).toBe(true);
  });

  it("give the everyday pages their own keys, none a module's", () => {
    const keys = SOP_AREAS.map((a) => a.key);
    expect(new Set(keys).size).toBe(keys.length);
    for (const k of keys) expect(ERP_MODULES.some((m) => m.key === k), k).toBe(false);
    for (const a of SOP_AREAS) expect(a.sops.moduleKey).toBe(a.key);
  });

  it("cover every live module", () => {
    expect(sopCount(sopsForModule("relations")!)).toBeGreaterThanOrEqual(20);
    expect(sopCount(sopsForModule("accounting")!)).toBeGreaterThanOrEqual(30);
    // 0.5.107: the rest of the live modules.
    for (const m of ERP_MODULES.filter((x) => x.status === "live")) expect(sopsForModule(m.key), m.key).not.toBeNull();
  });

  it("have unique, link-safe ids", () => {
    const ids = all.map((x) => x.sop.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) expect(id).toMatch(/^[a-z0-9-]+$/);
  });

  it("each ask a question and answer it with who, where and steps", () => {
    for (const { sop } of all) {
      expect(sop.question.endsWith("?"), sop.id).toBe(true);
      expect(sop.who.length, sop.id).toBeGreaterThan(0);
      expect(sop.where.length, sop.id).toBeGreaterThan(0);
      expect(sop.steps.length, sop.id).toBeGreaterThan(0);
      for (const s of sop.steps) if (typeof s !== "string") expect(s.sub.length, sop.id).toBeGreaterThan(0);
    }
  });

  it("only point to SOPs that exist in the same module", () => {
    for (const { module, sop } of all) {
      for (const id of sop.related ?? []) {
        expect(all.some((x) => x.module === module && x.sop.id === id), `${sop.id} → ${id}`).toBe(true);
      }
    }
  });

  it("can be searched by words in their steps", () => {
    const sop = all.find((x) => x.sop.id === "acc-customer-payment")!.sop;
    expect(sopSearchText(sop)).toContain("record payment");
  });
});

describe("the hidden app pages", () => {
  it("are real pages inside the app", () => {
    for (const p of HIDDEN_APP_PAGES) {
      expect(existsSync(path.resolve(__dirname, "../../app/(app)", p.href.slice(1), "page.tsx")), p.href).toBe(true);
    }
  });
});
