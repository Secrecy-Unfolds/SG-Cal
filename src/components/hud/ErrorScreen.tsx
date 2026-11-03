"use client";

import { useState } from "react";
import Link from "next/link";
import { useAppRouter } from "@/components/useAppRouter";
import { TriangleAlert } from "lucide-react";
import RadarBackground from "@/components/hud/RadarBackground";
import BusyLabel from "@/components/hud/BusyLabel";

type ReportState = "idle" | "open" | "sending" | "sent" | "failed";

// The 500 page's whole design, shared by the real error boundary
// (app/error.tsx) and its preview (/error-preview), so the two can't drift.
export default function ErrorScreen({
  error,
  reset,
}: {
  error: { message: string; digest?: string };
  reset: () => void;
}) {
  const [reportState, setReportState] = useState<ReportState>("idle");
  const [userMessage, setUserMessage] = useState("");

  async function sendReport() {
    setReportState("sending");
    try {
      const res = await fetch("/api/error-reports", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          errorMessage: error.message,
          errorDigest: error.digest ?? null,
          path: window.location.pathname,
          userAgent: navigator.userAgent,
          userMessage: userMessage.trim() || null,
        }),
      });
      setReportState(res.ok ? "sent" : "failed");
    } catch {
      setReportState("failed");
    }
  }

  return (
    <main className="relative min-h-screen flex items-center justify-center px-4 overflow-hidden bg-paper dark:bg-neutral-950">
      <RadarBackground prominent />
      <div aria-hidden="true" className="hud-scanlines pointer-events-none fixed inset-0 -z-10" />

      {/* Ghost numeral — same treatment as not-found.tsx, red-tinted. */}
      <span
        aria-hidden="true"
        className="pointer-events-none select-none absolute font-mono font-bold leading-none tracking-tighter text-red-500/[0.07] dark:text-red-400/[0.1] text-[16rem] sm:text-[24rem]"
      >
        500
      </span>

      <div className="relative w-full max-w-lg text-center">
        <div className="relative inline-flex items-center justify-center mb-8">
          <span className="absolute inset-0 rounded-full border border-red-500/50 animate-ping" />
          <span className="absolute -inset-4 rounded-full border border-red-500/20" />
          <span className="absolute -inset-8 rounded-full border border-red-500/10" />
          <span className="relative flex h-24 w-24 items-center justify-center rounded-full border border-red-500/50 bg-red-500/5 shadow-[0_0_30px_rgba(239,68,68,0.25)]">
            <TriangleAlert size={34} className="text-red-500 dark:text-red-400" strokeWidth={1.5} />
          </span>
        </div>

        <p className="font-mono text-xs font-semibold uppercase tracking-[0.3em] text-red-600 dark:text-red-400 mb-4">
          {"// "}System fault detected
        </p>
        <h1 className="hud-flicker font-heading font-bold text-4xl sm:text-5xl uppercase tracking-wide">
          Something broke
        </h1>
        <p className="text-sm text-black/50 dark:text-white/50 mt-4">
          An unexpected error occurred. Try again, or head back to the dashboard.
        </p>
        <p className="font-mono text-xs text-red-500/70 dark:text-red-400/70 mt-5">
          <span className="text-black/30 dark:text-white/30">$</span> recover --fault{" "}
          {error.digest && <span className="text-black/30 dark:text-white/30">ref={error.digest}</span>}{" "}
          <span className="hud-cursor text-red-500 dark:text-red-400">_</span>
        </p>

        <div className="flex gap-3 justify-center mt-10">
          <span className="btn-glow-gray inline-block">
            <button
              type="button"
              onClick={reset}
              className="btn-skew px-7 py-3 text-sm font-medium border border-black/10 dark:border-white/10 hover:bg-black/[0.03] dark:hover:bg-white/5"
            >
              Try again
            </button>
          </span>
          <span className="btn-glow inline-block">
            <Link
              href="/"
              className="inline-block bg-accent text-ink btn-skew px-7 py-3 text-sm font-semibold uppercase tracking-wide"
            >
              Dashboard
            </Link>
          </span>
        </div>

        <div className="mt-6">
          {reportState === "idle" && (
            <button
              type="button"
              onClick={() => setReportState("open")}
              className="font-mono text-xs text-black/40 dark:text-white/40 hover:text-red-500 dark:hover:text-red-400 underline underline-offset-2"
            >
              Report this issue
            </button>
          )}

          {(reportState === "open" || reportState === "sending" || reportState === "failed") && (
            <div className="text-left max-w-sm mx-auto space-y-2">
              <label className="block font-mono text-[11px] uppercase tracking-wide text-black/40 dark:text-white/40">
                What were you doing? (optional)
              </label>
              <textarea
                value={userMessage}
                onChange={(e) => setUserMessage(e.target.value)}
                disabled={reportState === "sending"}
                rows={3}
                className="w-full rounded-lg border border-black/10 dark:border-white/10 bg-white dark:bg-neutral-900 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-red-500/50 disabled:opacity-50"
                placeholder="Anything that might help track this down..."
              />
              {reportState === "failed" && (
                <p className="text-xs text-red-600 dark:text-red-400">Couldn&apos;t send the report — try again.</p>
              )}
              <div className="flex gap-2">
                <span className="btn-glow-red inline-block">
                  <button
                    type="button"
                    onClick={sendReport}
                    disabled={reportState === "sending"}
                    className="btn-skew px-4 py-2 text-xs font-semibold uppercase tracking-wide bg-red-600 text-white disabled:opacity-50"
                  >
                    <BusyLabel busy={reportState === "sending"} label="Sending...">{"Send report"}</BusyLabel>
                  </button>
                </span>
                <span className="btn-glow-gray inline-block">
                  <button
                    type="button"
                    onClick={() => setReportState("idle")}
                    disabled={reportState === "sending"}
                    className="btn-skew px-4 py-2 text-xs font-medium border border-black/10 dark:border-white/10 hover:bg-black/[0.03] dark:hover:bg-white/5 disabled:opacity-50"
                  >
                    Cancel
                  </button>
                </span>
              </div>
            </div>
          )}

          {reportState === "sent" && (
            <p className="font-mono text-xs text-accent">Report sent — thank you.</p>
          )}
        </div>
      </div>
    </main>
  );
}

// /error-preview: the same screen with nothing actually broken. A report
// sent from here goes through the normal flow (dashboard panel + Super
// Admin email) but its error text says it's a test, so it reads as one
// everywhere a report shows up.
export function ErrorScreenPreview() {
  const router = useAppRouter();
  return (
    <ErrorScreen
      error={{ message: "Test error — sent from the error page preview", digest: "TEST" }}
      reset={() => router.refresh()}
    />
  );
}
