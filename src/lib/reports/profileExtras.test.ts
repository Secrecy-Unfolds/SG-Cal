import { describe, expect, it, vi } from "vitest";
import { PDFDocument } from "pdf-lib";
import { PDF_LOGO_WIDE_PNG } from "@/lib/pdf/logo/logoData";
import { attachDocuments, latinOnly } from "@/lib/pdf/attachDocuments";
import {
  ATTACHMENT_BUDGET_BYTES,
  attachmentKind,
  careerTimeline,
  kpiScore,
  loadAttachments,
  salaryTimeline,
  type ChangeRow,
} from "@/lib/reports/profileExtras";
import type { EmployeeDocumentRow } from "@/lib/hrDisplay";

// lib/reports/profileExtras.ts and lib/pdf/attachDocuments.ts (0.5.32): the
// Employee profile's KPI score, career and salary history, and attached
// documents. Made-up data; no database, no download.

const row = (field: string, o: string | null, n: string | null, day: string): ChangeRow => ({
  field,
  old_value: o,
  new_value: n,
  changed_at: new Date(`${day}T06:00:00Z`),
});
const names = { titles: new Map([[11, "Assistant Engineer"], [12, "Operations Engineer"]]), departments: new Map([[2, "Fleet"], [4, "Marine Ops"]]) };

describe("kpiScore", () => {
  it("is the weighted average of scored goals; no weight counts as 1", () => {
    expect(kpiScore([{ score: 4, weight: 3 }, { score: 2, weight: 1 }])).toBe(3.5);
    expect(kpiScore([{ score: 4, weight: null }, { score: 3, weight: null }, { score: null, weight: 5 }])).toBe(3.5);
    expect(kpiScore([{ score: null, weight: 2 }])).toBeNull();
  });
});

describe("careerTimeline", () => {
  const current = { job_title_id: 12, position: "Senior", department_id: 4, join_date: "2021-03-14" };

  it("works back to the joining job and lists each change with the date it was saved", () => {
    const t = careerTimeline(current, [row("department_id", "2", "4", "2023-02-01"), row("job_title_id", "11", "12", "2024-04-01"), row("position", null, "Senior", "2025-06-01")], names);
    expect(t.entries.map((e) => [e.date, e.label, e.detail])).toEqual([
      ["Mar 14, 2021", "Joined as", "Assistant Engineer · Fleet"],
      ["Feb 01, 2023", "Assistant Engineer · Marine Ops", "Department: Fleet » Marine Ops"],
      ["Apr 01, 2024", "Operations Engineer · Marine Ops", "Title: Assistant Engineer » Operations Engineer"],
      ["Jun 01, 2025", "Operations Engineer · Senior · Marine Ops", "Position: — » Senior"],
    ]);
  });

  it("treats a record's first save as the joining job", () => {
    const t = careerTimeline(current, [row("job_title_id", null, "12", "2026-10-20"), row("position", null, "Senior", "2026-10-20"), row("department_id", null, "4", "2026-10-20")], names);
    expect(t.entries).toEqual([{ date: "Mar 14, 2021", label: "Joined as", detail: "Operations Engineer · Senior · Marine Ops" }]);
  });

  it("shows today's job as the joining one when nothing was ever changed", () => {
    expect(careerTimeline(current, [], names).entries).toEqual([{ date: "Mar 14, 2021", label: "Joined as", detail: "Operations Engineer · Senior · Marine Ops" }]);
  });
});

describe("salaryTimeline", () => {
  it("shows the starting salary and each increment with its amount and percentage", () => {
    const t = salaryTimeline({ salary: "1450.000", salary_currency: "OMR", join_date: "2021-03-14" }, [
      row("salary", "950.000", "1100.000", "2022-03-14"),
      row("salary", "1100.000", "1000.000", "2023-01-10"),
      row("salary", "1000.000", "1450.000", "2024-04-01"),
    ]);
    expect(t.entries.map((e) => [e.label, e.detail, e.tag?.text, e.tag?.tone])).toEqual([
      ["Starting salary", "950.000 OMR", undefined, undefined],
      ["Increment", "950.000 OMR » 1,100.000 OMR", "+150.000 OMR (+15.8%)", "ok"],
      ["Decrease", "1,100.000 OMR » 1,000.000 OMR", "-100.000 OMR (-9.1%)", "bad"],
      ["Increment", "1,000.000 OMR » 1,450.000 OMR", "+450.000 OMR (+45%)", "ok"],
    ]);
  });
});

describe("attached documents", () => {
  const doc = (id: number, mime: string, size = 1000): EmployeeDocumentRow =>
    ({ id, doc_type: "passport", version_number: 1, blob_url: `https://abc.public.blob.vercel-storage.com/d${id}`, file_name: `d${id}`, mime_type: mime, size_bytes: size }) as EmployeeDocumentRow;
  const png = new Uint8Array(Buffer.from(PDF_LOGO_WIDE_PNG, "base64"));

  it("recognises PDFs, JPEGs and PNGs by their first bytes", () => {
    expect(attachmentKind(new Uint8Array(Buffer.from("%PDF-1.7")))).toBe("pdf");
    expect(attachmentKind(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toBe("jpeg");
    expect(attachmentKind(png)).toBe("png");
    expect(attachmentKind(new Uint8Array(Buffer.from("PK\u0003\u0004")))).toBeNull();
  });

  it("attaches PDFs and pictures, skips Word files and anything over the size budget", async () => {
    const fetchImpl = vi.fn(async () => new Response(Buffer.from(png), { status: 200, headers: { "content-length": String(png.length) } }));
    const { attachments, outcome } = await loadAttachments(
      [doc(1, "image/png"), doc(2, "application/msword"), doc(3, "application/pdf", ATTACHMENT_BUDGET_BYTES + 1)],
      fetchImpl as unknown as typeof fetch
    );
    expect(attachments.map((a) => a.kind)).toEqual(["png"]);
    expect(Object.fromEntries(outcome)).toEqual({ 1: "attached", 2: "not-a-pdf-or-picture", 3: "too-large" });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("adds them after the PDF's own pages, and a damaged one never stops the rest", async () => {
    const main = await PDFDocument.create();
    main.addPage();
    const second = await PDFDocument.create();
    second.addPage();
    second.addPage();
    const out = await attachDocuments(await main.save(), [
      { title: "Contract", kind: "pdf", bytes: await second.save() },
      { title: "Broken", kind: "pdf", bytes: new Uint8Array(Buffer.from("not a pdf")) },
      { title: "Civil ID", kind: "png", bytes: png },
    ]);
    // 1 own page + 2 (each under its heading; no title page since 0.5.54)
    // + (notice page) + (picture page)
    expect((await PDFDocument.load(out)).getPageCount()).toBe(5);
  });

  it("prints only characters its font can draw", () => {
    expect(latinOnly("Passport · scan é ✓ عربي")).toBe("Passport · scan é ? ????");
  });
});
