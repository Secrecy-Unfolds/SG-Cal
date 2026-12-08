import Link from "next/link";
import { FileUp } from "lucide-react";

// The "Import CSV" button beside a page's Add button (docs/erp-v6-roadmap.md,
// "Imports", scoped 2026-11-22: one Import page plus a button on each page).
// Opens the Import page with this record type already picked. Only render it
// for someone that import's canRun allows (the same rule as the Add form).
export default function ImportButton({ type, label = "Import CSV" }: { type: string; label?: string }) {
  return (
    <Link
      href={`/imports?type=${type}`}
      className="inline-flex shrink-0 items-center gap-2 rounded-lg border border-black/10 dark:border-white/10 px-4 py-2 text-sm font-medium hover:bg-black/[0.03] dark:hover:bg-white/5"
    >
      <FileUp size={16} />
      {label}
    </Link>
  );
}
