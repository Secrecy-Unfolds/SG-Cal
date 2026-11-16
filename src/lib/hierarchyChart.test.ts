import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { HIERARCHY_CHART_FILE, readHierarchyChart } from "@/lib/hierarchyChart";

describe("readHierarchyChart", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "hierarchy-chart-"));
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  it("returns the file's HTML", async () => {
    const file = path.join(dir, "chart.html");
    writeFileSync(file, "<!doctype html><title>Chart</title>");
    expect(await readHierarchyChart(file)).toBe("<!doctype html><title>Chart</title>");
  });

  // The production bug: the file wasn't in the deployment, the read threw,
  // and the route answered with an empty 500. Missing is now a 404.
  it("returns null when the file is missing", async () => {
    expect(await readHierarchyChart(path.join(dir, "missing.html"))).toBeNull();
  });

  it("throws on any other read failure", async () => {
    await expect(readHierarchyChart(dir)).rejects.toThrow();
  });

  it("reads the committed copy, which exists", async () => {
    expect(await readHierarchyChart(path.resolve(__dirname, "../..", HIERARCHY_CHART_FILE))).toContain(
      "<title>Company Hierarchy</title>"
    );
  });
});
