import { describe, expect, it } from "vitest";
import { pdfColumns } from "@/lib/pdf/reportPdf";
import type { ReportColumn } from "@/lib/reports/types";

describe("pdfColumns", () => {
  it("leaves out a Currency column that a money column already shows", () => {
    const columns: ReportColumn[] = [
      { key: "name", header: "Name", type: "text" },
      { key: "amount", header: "Amount", type: "money", currencyKey: "currency" },
      { key: "currency", header: "Currency", type: "text" },
      { key: "status", header: "Status", type: "text" },
    ];
    expect(pdfColumns(columns).map((c) => c.key)).toEqual(["name", "amount", "status"]);
  });

  it("keeps every column when no money column reads from it", () => {
    const columns: ReportColumn[] = [
      { key: "code", header: "Code", type: "text" },
      { key: "currency", header: "Currency", type: "text" },
      { key: "qty", header: "Qty", type: "integer" },
    ];
    expect(pdfColumns(columns)).toEqual(columns);
  });
});
