"use client";

import { useState } from "react";
import { FileText } from "lucide-react";
import { HudFrame } from "@/components/hud/HudFrame";
import SectionLabel from "@/components/hud/SectionLabel";
import BusyLabel from "@/components/hud/BusyLabel";
import { FormError } from "@/components/FormError";

// Settings → PDF font (0.5.19, step 6 of docs/erp-v6-roadmap.md's "The
// Arabic PDF font must never break a PDF"). Shows whether the Arabic font is
// on, and why not if it's off, and downloads a one-page test PDF drawn the
// same way as every other PDF. Each server checks the font for itself when
// it starts, so the status is from the server that answered; the test PDF
// updates it from the server that drew it.

type FontState = { on: boolean; reason: string | null };

export default function PdfFontCard({ initial }: { initial: FontState }) {
  const [state, setState] = useState<FontState>(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function downloadTest() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/settings/pdf-font-test");
      if (!res.ok) {
        const data = await res.json().catch(() => null);
        setError(data?.error ?? "Couldn't make the test PDF");
        return;
      }
      const on = res.headers.get("X-Arabic-Font") === "on";
      setState({ on, reason: on ? null : decodeURIComponent(res.headers.get("X-Arabic-Font-Reason") ?? "") || null });
      const url = URL.createObjectURL(await res.blob());
      const a = document.createElement("a");
      a.href = url;
      a.download = "pdf-font-test.pdf";
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch {
      setError("Couldn't reach the server");
    } finally {
      setBusy(false);
    }
  }

  return (
    <HudFrame corners="all" className="bg-white dark:bg-neutral-900 border border-black/5 dark:border-white/10 rounded-2xl p-6 space-y-4">
      <div>
        <SectionLabel>PDFs</SectionLabel>
        <h2 className="font-heading font-semibold text-sm uppercase tracking-wide">PDF font</h2>
        <p className="text-xs text-black/40 dark:text-white/40 mt-1">
          Arabic names in PDFs (invoices, purchase orders, reports, …) use an Arabic font. If it ever can&apos;t be used,
          PDFs still come out, without the Arabic text, and this says why.
        </p>
      </div>

      <div
        className={`rounded-lg border px-3 py-2 text-sm ${
          state.on
            ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
            : "border-amber-500/30 bg-amber-500/10 text-amber-800 dark:text-amber-300"
        }`}
        role="status"
      >
        {state.on ? "Arabic font on" : `Arabic font off: ${state.reason ?? "unknown reason"}`}
      </div>

      <FormError message={error} />
      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={downloadTest}
          disabled={busy}
          className="inline-flex items-center gap-2 rounded-lg border border-black/10 dark:border-white/10 px-4 py-2 text-sm font-medium hover:bg-black/[0.03] dark:hover:bg-white/5 disabled:opacity-60"
        >
          <BusyLabel busy={busy} label="Making PDF…">
            <FileText size={15} /> Download test PDF
          </BusyLabel>
        </button>
        <span className="text-xs text-black/40 dark:text-white/40">
          A one-page PDF with Arabic sample lines. Try it after each deploy.
        </span>
      </div>
    </HudFrame>
  );
}
