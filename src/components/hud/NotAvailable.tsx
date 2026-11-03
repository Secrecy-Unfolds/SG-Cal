import Link from "next/link";
import { ShieldOff } from "lucide-react";

// Shown in place of a dashboard the viewer isn't allowed to open
// (lib/dashboardAccess.ts) — an old link, a typed URL — rather than quietly
// redirecting to the home page. Same HUD vocabulary as the 404 page, sized
// for inside the app shell.
export default function NotAvailable() {
  return (
    <div className="flex flex-col items-center text-center py-24">
      <span className="flex h-16 w-16 items-center justify-center rounded-full border border-accent/40 bg-accent/5 mb-6">
        <ShieldOff size={28} className="text-accent" strokeWidth={1.5} />
      </span>
      <p className="font-mono text-xs font-semibold uppercase tracking-[0.3em] text-accent mb-3">{"// "}Restricted</p>
      <h1 className="font-heading font-bold text-2xl sm:text-3xl uppercase tracking-wide">Not available</h1>
      <p className="text-sm text-black/50 dark:text-white/50 mt-3 max-w-sm">
        This dashboard sits above or outside your place in the organization, so it isn&apos;t available to you.
      </p>
      <span className="btn-glow inline-block mt-8">
        <Link
          href="/"
          className="inline-block bg-accent text-ink btn-skew px-6 py-2.5 text-sm font-semibold uppercase tracking-wide"
        >
          Back to dashboard
        </Link>
      </span>
    </div>
  );
}
