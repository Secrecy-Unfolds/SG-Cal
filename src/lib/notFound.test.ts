import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { goneMessage } from "@/lib/notFound";

describe("goneMessage", () => {
  it("names the record and the default cause", () => {
    expect(goneMessage("invoice")).toBe("This invoice no longer exists — it may have been deleted.");
  });

  it("takes a specific cause", () => {
    expect(goneMessage("requisition", "withdrawn")).toBe(
      "This requisition no longer exists — it may have been withdrawn."
    );
  });
});

// 0.4.56 replaced every bare "Not found" API answer with goneMessage(); this
// keeps a new route from quietly bringing the old text back.
describe("no bare \"Not found\" answers", () => {
  const SRC = path.resolve(__dirname, "..");
  const walk = (dir: string): string[] =>
    readdirSync(dir).flatMap((name) => {
      const p = path.join(dir, name);
      return statSync(p).isDirectory() ? walk(p) : p.endsWith(".ts") && !p.endsWith(".test.ts") ? [p] : [];
    });

  it("in src/app/api and src/lib", () => {
    const offenders = [...walk(path.join(SRC, "app", "api")), ...walk(path.join(SRC, "lib"))]
      .filter((f) => !f.endsWith(`${path.sep}notFound.ts`))
      .flatMap((f) =>
        readFileSync(f, "utf8")
          .split("\n")
          .map((line, i) => ({ line, at: `${path.relative(SRC, f)}:${i + 1}` }))
          .filter(({ line }) => /["'`]Not found["'`]/.test(line))
          .map(({ at }) => at)
      );
    expect(offenders).toEqual([]);
  });
});
