import Link from "next/link";
import { Radar } from "lucide-react";
import RadarBackground from "@/components/hud/RadarBackground";

export default function NotFound() {
  return (
    <main className="relative min-h-screen flex items-center justify-center px-4 overflow-hidden bg-paper dark:bg-neutral-950">
      <RadarBackground prominent />
      <div aria-hidden="true" className="hud-scanlines pointer-events-none fixed inset-0 -z-10" />

      {/* Ghost numeral — a huge, near-transparent "404" bleeding behind the
          content, like a holographic readout rather than a boxed card. */}
      <span
        aria-hidden="true"
        className="pointer-events-none select-none absolute font-mono font-bold leading-none tracking-tighter text-accent/[0.07] dark:text-accent/[0.1] text-[16rem] sm:text-[24rem]"
      >
        404
      </span>

      <div className="relative w-full max-w-lg text-center">
        <div className="relative inline-flex items-center justify-center mb-8">
          <span className="absolute inset-0 rounded-full border border-accent/50 animate-ping" />
          <span className="absolute -inset-4 rounded-full border border-accent/20" />
          <span className="absolute -inset-8 rounded-full border border-accent/10" />
          <span className="relative flex h-24 w-24 items-center justify-center rounded-full border border-accent/50 bg-accent/5 shadow-[0_0_30px_rgb(var(--accent-rgb)/0.25)]">
            <Radar size={38} className="text-accent" strokeWidth={1.5} />
          </span>
        </div>

        <p className="font-mono text-xs font-semibold uppercase tracking-[0.3em] text-accent mb-4">
          {"// "}Error 404 — signal lost
        </p>
        <h1 className="hud-flicker font-heading font-bold text-4xl sm:text-5xl uppercase tracking-wide">
          No contact
        </h1>
        <p className="text-sm text-black/50 dark:text-white/50 mt-4">
          This page doesn&apos;t exist, or you don&apos;t have access to it.
        </p>
        <p className="font-mono text-xs text-accent/70 mt-5">
          <span className="text-black/30 dark:text-white/30">$</span> locate --target=unknown{" "}
          <span className="hud-cursor text-accent">_</span>
        </p>

        <span className="btn-glow inline-block mt-10">
          <Link
            href="/"
            className="inline-block bg-accent text-ink btn-skew px-7 py-3 text-sm font-semibold uppercase tracking-wide"
          >
            Back to dashboard
          </Link>
        </span>
      </div>
    </main>
  );
}
