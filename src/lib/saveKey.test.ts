import { describe, expect, it } from "vitest";
import { newSaveKey, parseSaveKey } from "@/lib/saveKey";

describe("save keys", () => {
  it("generates 32 hex characters, different each time", () => {
    const a = newSaveKey();
    const b = newSaveKey();
    expect(a).toMatch(/^[0-9a-f]{32}$/);
    expect(b).toMatch(/^[0-9a-f]{32}$/);
    expect(a).not.toBe(b);
  });

  it("accepts a generated key, trimmed and lower-cased", () => {
    const key = newSaveKey();
    expect(parseSaveKey(key)).toBe(key);
    expect(parseSaveKey(`  ${key.toUpperCase()} `)).toBe(key);
  });

  it("rejects anything that isn't a 32-hex key", () => {
    for (const bad of [null, undefined, "", "abc", "g".repeat(32), "a".repeat(31), "a".repeat(33), "a".repeat(16) + " " + "a".repeat(15)]) {
      expect(parseSaveKey(bad)).toBeNull();
    }
  });
});
