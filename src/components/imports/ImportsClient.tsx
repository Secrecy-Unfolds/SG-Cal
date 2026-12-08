"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, CheckCircle2, Download, FileSpreadsheet, KeyRound, Upload } from "lucide-react";
import PageHeader from "@/components/hud/PageHeader";
import SectionLabel from "@/components/hud/SectionLabel";
import BusyLabel from "@/components/hud/BusyLabel";
import { FormError } from "@/components/FormError";
import ImportPlanPreview from "@/components/imports/ImportPlanPreview";
import type { ImportCatalogEntry, ImportColumn, ImportHistoryRow, ImportOutcome } from "@/lib/imports/types";

// The Import page (docs/erp-v6-roadmap.md, "Imports"). Pick a type, download
// its template (or today's records in the same columns), upload the filled
// file, check it, then import. Checking runs the whole import and rolls it
// back, so what the preview says is what the import does; the import itself
// saves every row or none.

const GROUP_ORDER = ["HR", "Calendar", "KPIs", "Strategy", "Sales", "Procurement", "Inventory", "Investor & Government Relations", "Organization"];
const MAX_PROBLEMS_SHOWN = 200;

function formatOf(c: ImportColumn): string {
  switch (c.type) {
    case "text":
      return "Text";
    case "integer":
      return "Whole number";
    case "number":
      return "Number";
    case "date":
      return "YYYY-MM-DD";
    case "datetime":
      return "YYYY-MM-DD HH:MM";
    case "boolean":
      return "yes / no";
    case "choice":
      return (c.choices ?? []).join(" / ");
    case "username":
      return "A username";
    case "usernames":
      return "Usernames, separated by ;";
  }
}

function saveFile(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function filenameFrom(res: Response, fallback: string): string {
  return res.headers.get("Content-Disposition")?.match(/filename="([^"]+)"/)?.[1] ?? fallback;
}

const muscatTime = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Muscat",
  day: "2-digit",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});

const buttonClass =
  "inline-flex items-center gap-2 rounded-lg border border-black/10 dark:border-white/10 px-4 py-2 text-sm font-medium hover:bg-black/[0.03] dark:hover:bg-white/5 disabled:opacity-60";
const cardClass = "rounded-2xl border border-black/5 dark:border-white/10 bg-white dark:bg-neutral-900 p-5";
const thClass = "text-left font-medium text-black/50 dark:text-white/50 px-2 py-1.5";
const tdClass = "px-2 py-1.5 align-top";

export default function ImportsClient({
  imports,
  initialKey,
  history,
}: {
  imports: ImportCatalogEntry[];
  initialKey: string | null;
  history: ImportHistoryRow[];
}) {
  const router = useRouter();
  const [selectedKey, setSelectedKey] = useState<string | null>(initialKey ?? imports[0]?.key ?? null);
  const selected = imports.find((i) => i.key === selectedKey) ?? null;
  const [file, setFile] = useState<File | null>(null);
  const [update, setUpdate] = useState(false);
  const [busy, setBusy] = useState<"template" | "current" | "check" | "import" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [preview, setPreview] = useState<ImportOutcome | null>(null);
  const [done, setDone] = useState<ImportOutcome | null>(null);
  // "I've checked the warnings": asked for before importing when the check
  // found any (0.5.20), and asked again for every new check.
  const [warningsChecked, setWarningsChecked] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);

  function reset(keepFile = false) {
    setPreview(null);
    setDone(null);
    setError(null);
    setWarningsChecked(false);
    if (!keepFile) {
      setFile(null);
      if (fileInput.current) fileInput.current.value = "";
    }
  }

  function pick(entry: ImportCatalogEntry) {
    setSelectedKey(entry.key);
    setUpdate(false);
    reset();
    router.replace(`/imports?type=${entry.key}`, { scroll: false });
  }

  async function download(kind: "template" | "current") {
    if (!selected) return;
    setBusy(kind);
    setError(null);
    try {
      const res = await fetch(`/api/imports/${selected.key}?file=${kind}`);
      if (!res.ok) {
        const data = await res.json().catch(() => null);
        setError(data?.error ?? "Couldn't build the file");
        return;
      }
      saveFile(await res.blob(), filenameFrom(res, `${selected.key}.csv`));
    } catch {
      setError("Couldn't reach the server");
    } finally {
      setBusy(null);
    }
  }

  async function send(commit: boolean) {
    if (!selected || !file) return;
    setBusy(commit ? "import" : "check");
    setError(null);
    try {
      const body = new FormData();
      body.set("file", file);
      body.set("update", update ? "1" : "0");
      body.set("commit", commit ? "1" : "0");
      const res = await fetch(`/api/imports/${selected.key}`, { method: "POST", body });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.outcome) {
        setError(data?.error ?? "Couldn't check the file");
        return;
      }
      const outcome = data.outcome as ImportOutcome;
      if (outcome.committed) {
        setDone(outcome);
        setPreview(null);
        router.refresh();
      } else {
        // A real import that found problems (something changed since the
        // check) saved nothing and reports them like a preview.
        setPreview(outcome);
        if (!commit) setWarningsChecked(false);
      }
    } catch {
      setError("Couldn't reach the server");
    } finally {
      setBusy(null);
    }
  }

  const groups = GROUP_ORDER.map((g) => ({ group: g, items: imports.filter((i) => i.group === g) })).filter(
    (g) => g.items.length > 0
  );
  const labelOf = (key: string) => imports.find((i) => i.key === key)?.label ?? key;
  const ready = preview !== null && preview.problems.length === 0 && preview.totalRows > 0;
  const warningCount = preview?.warnings.length ?? 0;

  return (
    <div>
      <PageHeader label="IMPORTS" title="Import from CSV" />

      {imports.length === 0 ? (
        <p className="text-sm text-black/50 dark:text-white/50">There&apos;s nothing you can import yet.</p>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-[minmax(0,18rem)_minmax(0,1fr)] gap-6">
          <nav className="space-y-4" aria-label="Import types">
            {groups.map(({ group, items }) => (
              <div key={group}>
                <SectionLabel className="mb-1.5">{group}</SectionLabel>
                <div className="space-y-1">
                  {items.map((i) => (
                    <button
                      key={i.key}
                      type="button"
                      onClick={() => pick(i)}
                      aria-current={i.key === selectedKey ? "true" : undefined}
                      className={`w-full text-left rounded-lg border-l-2 px-3 py-2 text-sm transition-colors ${
                        i.key === selectedKey
                          ? "border-accent bg-accent/10 text-accent dark:bg-accent/15"
                          : "border-transparent text-black/70 dark:text-white/70 hover:bg-black/[0.03] dark:hover:bg-white/5"
                      }`}
                    >
                      {i.label}
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </nav>

          {selected && (
            <div className="space-y-6 min-w-0">
              <section className={cardClass}>
                <h2 className="font-heading font-semibold text-base uppercase tracking-wide">{selected.label}</h2>
                <p className="text-sm text-black/60 dark:text-white/60 mt-1 mb-4">{selected.description}</p>

                <SectionLabel className="mb-2">1 · Get the file</SectionLabel>
                <div className="flex flex-wrap gap-3">
                  <button type="button" className={buttonClass} onClick={() => download("template")} disabled={busy !== null}>
                    <BusyLabel busy={busy === "template"} label="Building…">
                      <FileSpreadsheet size={15} /> Download template
                    </BusyLabel>
                  </button>
                  {selected.canExport && (
                    <button type="button" className={buttonClass} onClick={() => download("current")} disabled={busy !== null}>
                      <BusyLabel busy={busy === "current"} label="Building…">
                        <Download size={15} /> Download current records
                      </BusyLabel>
                    </button>
                  )}
                </div>
                <p className="text-xs text-black/40 dark:text-white/40 mt-2">
                  Fill it in with Excel and save as &quot;CSV UTF-8&quot;. Dates as YYYY-MM-DD. People by username.
                  {selected.canExport &&
                    (selected.supportsUpdate === false
                      ? " Current records come in the same columns."
                      : " Current records come in the same columns, to edit and import back with “Update existing records” on.")}
                </p>

                <details className="mt-4 group">
                  <summary className="cursor-pointer text-sm font-medium text-accent select-none">
                    Column guide ({selected.columns.length} columns)
                  </summary>
                  <div className="mt-2 overflow-x-auto">
                    <table className="w-full text-xs">
                      <thead>
                        <tr className="border-b border-black/10 dark:border-white/10">
                          <th className={thClass}>Column</th>
                          <th className={thClass}>Required</th>
                          <th className={thClass}>Format</th>
                          <th className={thClass}>Notes</th>
                        </tr>
                      </thead>
                      <tbody>
                        {selected.columns.map((c) => (
                          <tr key={c.key} className="border-b border-black/5 dark:border-white/5">
                            <td className={`${tdClass} font-medium whitespace-nowrap`}>{c.header}</td>
                            <td className={`${tdClass} whitespace-nowrap`}>
                              {c.required === "always" ? "Yes" : c.required === "new" ? "New records" : ""}
                            </td>
                            <td className={tdClass}>{formatOf(c)}</td>
                            <td className={`${tdClass} text-black/60 dark:text-white/60`}>{c.note ?? ""}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </details>
              </section>

              <section className={cardClass}>
                <SectionLabel className="mb-2">2 · Upload and check</SectionLabel>
                <div className="space-y-3">
                  <div className="space-y-1">
                    <label htmlFor="import-file" className="text-sm font-medium">
                      CSV file
                    </label>
                    <input
                      id="import-file"
                      ref={fileInput}
                      type="file"
                      accept=".csv,text/csv"
                      onChange={(e) => {
                        setFile(e.target.files?.[0] ?? null);
                        reset(true);
                      }}
                      className="block w-full text-sm file:mr-3 file:rounded-lg file:border file:border-black/10 dark:file:border-white/10 file:bg-transparent file:px-3 file:py-1.5 file:text-sm file:font-medium file:text-current"
                    />
                  </div>
                  {selected.supportsUpdate === false ? (
                    <p className="text-xs text-black/50 dark:text-white/50">{selected.updateNote}</p>
                  ) : (
                    <label className="flex items-start gap-2 text-sm">
                      <input
                        type="checkbox"
                        className="mt-0.5 accent-accent"
                        checked={update}
                        onChange={(e) => {
                          setUpdate(e.target.checked);
                          reset(true);
                        }}
                      />
                      <span>
                        <span className="font-medium">Update existing records</span>
                        <span className="block text-xs text-black/50 dark:text-white/50">
                          {update
                            ? selected.updateNote
                            : "Off: a row that matches an existing record is reported as a problem and nothing is changed."}
                        </span>
                      </span>
                    </label>
                  )}
                  <FormError message={error} />
                  <div className="flex flex-wrap gap-3">
                    <button type="button" className={buttonClass} onClick={() => send(false)} disabled={!file || busy !== null}>
                      <BusyLabel busy={busy === "check"} label="Checking…">
                        <Upload size={15} /> Check file
                      </BusyLabel>
                    </button>
                  </div>
                  <p className="text-xs text-black/40 dark:text-white/40">
                    Checking saves nothing. Up to 1000 rows per file.
                  </p>
                </div>
              </section>

              {preview && (
                <section className={cardClass} aria-live="polite">
                  <SectionLabel className="mb-2">3 · Preview</SectionLabel>
                  <p className="text-sm font-medium">
                    {preview.fileName}: {preview.totalRows} row{preview.totalRows === 1 ? "" : "s"}
                    {preview.problems.length === 0
                      ? ` — ${preview.added} new, ${preview.updated} to update, ${preview.unchanged} unchanged.`
                      : ` — ${preview.problems.length} problem${preview.problems.length === 1 ? "" : "s"} to fix. Nothing will be saved until every row is right.`}
                  </p>

                  {preview.problems.length > 0 && (
                    <div className="mt-3 overflow-x-auto">
                      <table className="w-full text-xs">
                        <thead>
                          <tr className="border-b border-black/10 dark:border-white/10">
                            <th className={thClass}>Row</th>
                            <th className={thClass}>Column</th>
                            <th className={thClass}>Problem</th>
                          </tr>
                        </thead>
                        <tbody>
                          {preview.problems.slice(0, MAX_PROBLEMS_SHOWN).map((p, i) => (
                            <tr key={i} className="border-b border-black/5 dark:border-white/5">
                              <td className={`${tdClass} whitespace-nowrap`}>{p.row ?? "File"}</td>
                              <td className={`${tdClass} whitespace-nowrap`}>{p.column ?? ""}</td>
                              <td className={`${tdClass} text-red-600 dark:text-red-400`}>{p.message}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                      {preview.problems.length > MAX_PROBLEMS_SHOWN && (
                        <p className="text-xs text-black/50 dark:text-white/50 mt-2">
                          Showing the first {MAX_PROBLEMS_SHOWN} of {preview.problems.length} problems.
                        </p>
                      )}
                    </div>
                  )}

                  {warningCount > 0 && (
                    <div className="mt-3 rounded-lg border border-amber-500/30 bg-amber-500/10 p-3">
                      <p className="flex items-center gap-2 text-sm font-medium text-amber-800 dark:text-amber-300">
                        <AlertTriangle size={15} /> {warningCount} thing{warningCount === 1 ? "" : "s"} to check before
                        importing
                      </p>
                      <ul className="mt-2 space-y-1 text-xs">
                        {preview.warnings.slice(0, MAX_PROBLEMS_SHOWN).map((w, i) => (
                          <li key={i}>
                            <span className="font-medium">Row {w.row}</span>
                            {w.column ? ` · ${w.column}` : ""}: {w.message}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {preview.preview?.kind === "plans" && preview.preview.plans.length > 0 && (
                    <div className="mt-4">
                      <SectionLabel className="mb-2">What this file will build</SectionLabel>
                      <ImportPlanPreview plans={preview.preview.plans} />
                    </div>
                  )}

                  {preview.outcomes.length > 0 && (
                    <div className="mt-4 overflow-x-auto max-h-96 overflow-y-auto">
                      <table className="w-full text-xs">
                        <thead className="sticky top-0 bg-white dark:bg-neutral-900">
                          <tr className="border-b border-black/10 dark:border-white/10">
                            <th className={thClass}>Row</th>
                            <th className={thClass}>Action</th>
                            <th className={thClass}>Record</th>
                            <th className={thClass}>Changes</th>
                          </tr>
                        </thead>
                        <tbody>
                          {preview.outcomes.map((o) => (
                            <tr key={o.row} className="border-b border-black/5 dark:border-white/5">
                              <td className={tdClass}>{o.row}</td>
                              <td className={`${tdClass} whitespace-nowrap`}>
                                {o.action === "add" ? "Add" : o.action === "update" ? "Update" : "No change"}
                              </td>
                              <td className={tdClass}>{o.label}</td>
                              <td className={`${tdClass} text-black/60 dark:text-white/60`}>{o.changes.join(", ")}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}

                  {ready && warningCount > 0 && (
                    <label className="mt-4 flex items-start gap-2 text-sm">
                      <input
                        type="checkbox"
                        className="mt-0.5 accent-accent"
                        checked={warningsChecked}
                        onChange={(e) => setWarningsChecked(e.target.checked)}
                      />
                      <span>
                        I&apos;ve checked {warningCount === 1 ? "this warning" : `these ${warningCount} warnings`} and want to
                        import as it is.
                      </span>
                    </label>
                  )}

                  {ready && (
                    <div className="mt-4 flex flex-wrap items-center gap-3">
                      <span className="btn-glow inline-block">
                        <button
                          type="button"
                          onClick={() => send(true)}
                          disabled={
                            busy !== null || preview.added + preview.updated === 0 || (warningCount > 0 && !warningsChecked)
                          }
                          className="inline-flex items-center gap-2 bg-accent text-ink btn-skew px-4 py-2 text-sm font-medium disabled:opacity-60"
                        >
                          <BusyLabel busy={busy === "import"} label="Importing…">
                            <Upload size={15} /> Import {preview.added + preview.updated} row
                            {preview.added + preview.updated === 1 ? "" : "s"}
                          </BusyLabel>
                        </button>
                      </span>
                      {preview.added + preview.updated === 0 && (
                        <span className="text-xs text-black/50 dark:text-white/50">Nothing to change.</span>
                      )}
                    </div>
                  )}
                </section>
              )}

              {done && (
                <section className={`${cardClass} border-accent/40`} aria-live="polite">
                  <p className="flex items-center gap-2 text-sm font-medium">
                    <CheckCircle2 size={16} className="text-accent" />
                    Imported {done.fileName}: {done.added} added, {done.updated} updated
                    {done.unchanged > 0 ? `, ${done.unchanged} unchanged` : ""}.
                  </p>
                  {done.resultFile && (
                    <div className="mt-3 rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 space-y-2">
                      <p className="text-sm">{done.resultFile.note}</p>
                      <button
                        type="button"
                        className={buttonClass}
                        onClick={() =>
                          done.resultFile &&
                          saveFile(new Blob([done.resultFile.csv], { type: "text/csv;charset=utf-8" }), done.resultFile.fileName)
                        }
                      >
                        <KeyRound size={15} /> Download {done.resultFile.fileName}
                      </button>
                    </div>
                  )}
                  <button type="button" className={`${buttonClass} mt-3`} onClick={() => reset()}>
                    Import another file
                  </button>
                </section>
              )}
            </div>
          )}
        </div>
      )}

      <section className="mt-10">
        <SectionLabel className="mb-2">Import history</SectionLabel>
        {history.length === 0 ? (
          <p className="text-sm text-black/50 dark:text-white/50">No imports yet.</p>
        ) : (
          <div className={`${cardClass} overflow-x-auto p-3`}>
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-black/10 dark:border-white/10">
                  <th className={thClass}>When</th>
                  <th className={thClass}>What</th>
                  <th className={thClass}>File</th>
                  <th className={thClass}>Added</th>
                  <th className={thClass}>Updated</th>
                  <th className={thClass}>By</th>
                </tr>
              </thead>
              <tbody>
                {history.map((h) => (
                  <tr key={h.id} className="border-b border-black/5 dark:border-white/5">
                    <td className={`${tdClass} whitespace-nowrap`}>{muscatTime.format(new Date(h.imported_at))}</td>
                    <td className={tdClass}>{labelOf(h.import_type)}</td>
                    <td className={`${tdClass} break-all`}>{h.file_name}</td>
                    <td className={tdClass}>{h.added_count}</td>
                    <td className={tdClass}>{h.updated_count}</td>
                    <td className={tdClass}>{h.imported_by_username}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
