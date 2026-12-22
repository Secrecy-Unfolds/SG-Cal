"use client";

import { useState } from "react";
import { Check, FileSpreadsheet, FileText } from "lucide-react";
import PageHeader from "@/components/hud/PageHeader";
import SectionLabel from "@/components/hud/SectionLabel";
import BusyLabel from "@/components/hud/BusyLabel";
import { FormError } from "@/components/FormError";
import { todayMuscat } from "@/lib/planTiming";
import type {
  ReportCatalogEntry,
  ReportField,
  ReportGroup,
  ReportOption,
  ReportOptionSource,
} from "@/lib/reports/types";

const GROUP_ORDER: ReportGroup[] = ["HR", "Finance", "Sales", "Procurement", "Inventory", "KPIs", "Investor & Government Relations"];

const inputClass =
  "w-full rounded-lg border border-black/10 dark:border-white/10 bg-transparent px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-accent [color-scheme:light] dark:[color-scheme:dark]";
const optionClass = "bg-white text-ink dark:bg-neutral-900 dark:text-neutral-100";

function defaultFor(field: ReportField): string {
  if (field.type !== "date" || !field.defaultValue) return "";
  const today = todayMuscat();
  if (field.defaultValue === "today") return today;
  if (field.defaultValue === "monthStart") return `${today.slice(0, 8)}01`;
  return `${today.slice(0, 5)}01-01`;
}

function initialValues(report: ReportCatalogEntry): Record<string, string> {
  return Object.fromEntries(report.fields.map((f) => [f.key, defaultFor(f)]));
}

// The filename the server chose (Content-Disposition), else a fallback.
function filenameFrom(res: Response, fallback: string): string {
  const match = res.headers.get("Content-Disposition")?.match(/filename="([^"]+)"/);
  return match?.[1] ?? fallback;
}

export default function ReportsClient({
  reports,
  options,
  initialKey = null,
}: {
  reports: ReportCatalogEntry[];
  options: Partial<Record<ReportOptionSource, ReportOption[]>>;
  // 0.5.119: the report to open with (?report=), else the first.
  initialKey?: string | null;
}) {
  const [selectedKey, setSelectedKey] = useState<string | null>(initialKey ?? reports[0]?.key ?? null);
  const selected = reports.find((r) => r.key === selectedKey) ?? null;
  const [values, setValues] = useState<Record<string, string>>(() => (selected ? initialValues(selected) : {}));
  // What's being built: "pdf", "csv", or "part-2" for one part of a PDF.
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  // The parts of a split PDF downloaded so far (0.5.55), until the report
  // or its filters change.
  const [doneParts, setDoneParts] = useState<number[]>([]);

  function pick(report: ReportCatalogEntry) {
    setSelectedKey(report.key);
    setValues(initialValues(report));
    setError(null);
    setDoneParts([]);
  }

  // A PDF that comes in parts (lib/reports/types.ts's pdfParts): how many,
  // when its field is left on everyone and the list is longer than a part.
  const split = selected?.pdfParts;
  const splitField = split ? selected?.fields.find((f) => f.key === split.field) : undefined;
  const splitCount = split && splitField?.type === "source" && !values[split.field] ? (options[splitField.source]?.length ?? 0) : 0;
  const partCount = split && splitCount > split.size ? Math.ceil(splitCount / split.size) : 0;

  async function download(format: "pdf" | "csv", part?: number) {
    if (!selected) return;
    for (const f of selected.fields) {
      if (f.required && !values[f.key]) {
        setError(`${f.label} is required`);
        return;
      }
    }
    setBusy(part ? `part-${part}` : format);
    setError(null);
    try {
      const query = new URLSearchParams({ format });
      for (const [key, value] of Object.entries(values)) if (value) query.set(key, value);
      if (part) query.set("part", String(part));
      const res = await fetch(`/api/reports/${selected.key}?${query.toString()}`);
      if (!res.ok) {
        const data = await res.json().catch(() => null);
        setError(data?.error ?? "Couldn't build the report");
        return;
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = filenameFrom(res, `${selected.key}.${format}`);
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      if (part) setDoneParts((prev) => (prev.includes(part) ? prev : [...prev, part]));
    } catch {
      setError("Couldn't reach the server");
    } finally {
      setBusy(null);
    }
  }

  const groups = GROUP_ORDER.map((g) => ({ group: g, items: reports.filter((r) => r.group === g) })).filter(
    (g) => g.items.length > 0
  );

  return (
    <div>
      <PageHeader label="REPORTS" title="Reports" />

      {reports.length === 0 ? (
        <p className="text-sm text-black/50 dark:text-white/50">No reports are available to you yet.</p>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-[minmax(0,18rem)_minmax(0,1fr)] gap-6">
          <nav className="space-y-4" aria-label="Reports">
            {groups.map(({ group, items }) => (
              <div key={group}>
                <SectionLabel className="mb-1.5">{group}</SectionLabel>
                <div className="space-y-1">
                  {items.map((r) => (
                    <button
                      key={r.key}
                      type="button"
                      onClick={() => pick(r)}
                      aria-current={r.key === selectedKey ? "true" : undefined}
                      className={`w-full text-left rounded-lg border-l-2 px-3 py-2 text-sm transition-colors ${
                        r.key === selectedKey
                          ? "border-accent bg-accent/10 text-accent dark:bg-accent/15"
                          : "border-transparent text-black/70 dark:text-white/70 hover:bg-black/[0.03] dark:hover:bg-white/5"
                      }`}
                    >
                      {r.label}
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </nav>

          {selected && (
            <section className="rounded-2xl border border-black/5 dark:border-white/10 bg-white dark:bg-neutral-900 p-5">
              <h2 className="font-heading font-semibold text-base uppercase tracking-wide">{selected.label}</h2>
              <p className="text-sm text-black/60 dark:text-white/60 mt-1 mb-4">{selected.description}</p>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {selected.fields.map((f) => {
                  const id = `report-${selected.key}-${f.key}`;
                  const set = (v: string) => {
                    setValues((prev) => ({ ...prev, [f.key]: v }));
                    setDoneParts([]);
                  };
                  const list: ReportOption[] =
                    f.type === "select" ? f.options : f.type === "source" ? options[f.source] ?? [] : [];
                  return (
                    <div key={f.key} className="space-y-1">
                      <label htmlFor={id} className="text-sm font-medium">
                        {f.label}
                        {f.required && <span className="text-red-500"> *</span>}
                      </label>
                      {f.type === "date" ? (
                        <input
                          id={id}
                          type="date"
                          className={inputClass}
                          value={values[f.key] ?? ""}
                          onChange={(e) => set(e.target.value)}
                        />
                      ) : (
                        <select id={id} className={inputClass} value={values[f.key] ?? ""} onChange={(e) => set(e.target.value)}>
                          {!f.required && (
                            <option className={optionClass} value="">
                              {f.allLabel ?? "All"}
                            </option>
                          )}
                          {f.required && !values[f.key] && (
                            <option className={optionClass} value="">
                              Choose…
                            </option>
                          )}
                          {list.map((o) => (
                            <option key={o.value} className={optionClass} value={o.value}>
                              {o.label}
                            </option>
                          ))}
                        </select>
                      )}
                    </div>
                  );
                })}
              </div>

              <div className="mt-5 space-y-3">
                <FormError message={error} />
                {partCount > 1 && split && (
                  <div className="space-y-2">
                    <p className="text-xs text-black/60 dark:text-white/60">
                      Everyone&rsquo;s PDF comes in {partCount} parts of up to {split.size} people, so each file stays small
                      enough to download. Download them one at a time.
                    </p>
                    <div className="flex flex-wrap gap-2">
                      {Array.from({ length: partCount }, (_, i) => i + 1).map((p) => {
                        const done = doneParts.includes(p);
                        return (
                          <button
                            key={p}
                            type="button"
                            onClick={() => download("pdf", p)}
                            disabled={busy !== null}
                            className={`inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-sm font-medium disabled:opacity-60 ${
                              done
                                ? "border-accent/40 bg-accent/10 text-accent"
                                : "border-black/10 dark:border-white/10 hover:bg-black/[0.03] dark:hover:bg-white/5"
                            }`}
                          >
                            <BusyLabel busy={busy === `part-${p}`} label={`Building part ${p}…`}>
                              {done ? <Check size={15} /> : <FileText size={15} />} PDF part {p} of {partCount}
                              <span className="text-xs opacity-60">
                                ({(p - 1) * split.size + 1 === Math.min(p * split.size, splitCount)
                                  ? splitCount
                                  : `${(p - 1) * split.size + 1}–${Math.min(p * split.size, splitCount)}`})
                              </span>
                            </BusyLabel>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
                <div className="flex flex-wrap gap-3">
                  {partCount <= 1 && (
                    <span className="btn-glow inline-block">
                      <button
                        type="button"
                        onClick={() => download("pdf")}
                        disabled={busy !== null}
                        className="inline-flex items-center gap-2 bg-accent text-ink btn-skew px-4 py-2 text-sm font-medium disabled:opacity-60"
                      >
                        <BusyLabel busy={busy === "pdf"} label="Building PDF…">
                          <FileText size={15} /> Download PDF
                        </BusyLabel>
                      </button>
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={() => download("csv")}
                    disabled={busy !== null}
                    className="inline-flex items-center gap-2 rounded-lg border border-black/10 dark:border-white/10 px-4 py-2 text-sm font-medium hover:bg-black/[0.03] dark:hover:bg-white/5 disabled:opacity-60"
                  >
                    <BusyLabel busy={busy === "csv"} label="Building CSV…">
                      <FileSpreadsheet size={15} /> Download CSV
                    </BusyLabel>
                  </button>
                </div>
                <p className="text-xs text-black/40 dark:text-white/40">
                  CSV opens in Excel: dates as YYYY-MM-DD, amounts as plain numbers with their own Currency column.
                </p>
              </div>
            </section>
          )}
        </div>
      )}
    </div>
  );
}
