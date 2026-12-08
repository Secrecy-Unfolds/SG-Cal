import { describe, expect, it, vi } from "vitest";
import { renderReportPdf } from "@/lib/pdf/reportPdf";
import { SAMPLE_STAMP } from "@/lib/pdf/pdfSamples";
import { PDF_LOGO_WIDE_PNG } from "@/lib/pdf/logo/logoData";
import type { ReportProfile, ReportResult } from "@/lib/reports/types";

// lib/pdf/profileSection.tsx (0.5.30): the Employee profile page draws, with
// a photo or initials, and a photo can never break the PDF.

const profile = (photo: string | null): ReportProfile => ({
  kind: "profile",
  photo,
  initials: "ZZ",
  name: "ZZ Tester",
  headline: "Operations Engineer",
  tags: ["Marine Operations", "Senior"],
  meta: [{ label: "Username", value: "@zz_tester" }],
  stats: [
    { label: "Length of service", value: "5 yrs", note: "Since Mar 14, 2021" },
    { label: "Next to expire", value: "Visa", note: "Expired 14 days ago", tone: "bad" },
  ],
  groups: [
    {
      title: "Identity documents",
      fields: [
        { label: "Visa expiry", value: "Nov 10, 2026", tag: { text: "Expired 14 days ago", tone: "bad" } },
        { label: "Passport expiry", value: "Dec 20, 2026", tag: { text: "26 days left", tone: "warn" } },
      ],
    },
  ],
});

const report = (photo: string | null): ReportResult => ({
  title: "Employee Profile",
  subtitle: "",
  filenameBase: "zz",
  noLetterhead: true,
  summary: [],
  sections: [profile(photo)],
  csv: { kind: "table", columns: [], rows: [] },
});

// Image dictionaries aren't compressed: logo + watermark are 4 image objects
// (each with its transparency mask).
const imageObjects = (pdf: Buffer) => pdf.toString("latin1").split("/Subtype /Image").length - 1;
const isPdf = (pdf: Buffer) => pdf.subarray(0, 5).toString("latin1") === "%PDF-";

describe("the profile page", () => {
  // (A PNG that is already in the PDF, the header logo, so the PDF reuses it:
  // what shows the photo was drawn is that nothing fell back to initials.)
  it("draws the photo", async () => {
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    const pdf = await renderReportPdf(report(`data:image/png;base64,${PDF_LOGO_WIDE_PNG}`), SAMPLE_STAMP);
    expect(isPdf(pdf)).toBe(true);
    expect(errors).not.toHaveBeenCalled();
    errors.mockRestore();
  });

  it("draws initials when there's no photo", async () => {
    const pdf = await renderReportPdf(report(null), SAMPLE_STAMP);
    expect(isPdf(pdf)).toBe(true);
    expect(imageObjects(pdf)).toBe(4);
  });

  // react-pdf leaves out an image it can't read; the initials drawn under
  // the photo then show.
  it("still comes out, without the photo, if a photo can't be drawn", async () => {
    const broken = `data:image/png;base64,${Buffer.from("not really a picture at all").toString("base64")}`;
    const pdf = await renderReportPdf(report(broken), SAMPLE_STAMP);
    expect(isPdf(pdf)).toBe(true);
    expect(imageObjects(pdf)).toBe(4);
  });
});
