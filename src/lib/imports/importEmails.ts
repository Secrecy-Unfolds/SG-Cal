import { escapeHtml, introText, wrap } from "@/lib/emailShell";

// One summary email for an import whose form emails a group (the Admins who
// get procurement or inventory emails) about each new or changed record
// (0.5.23+). Scoped 2026-11-22: one email per person summarising the
// import, never one per row.

const MAX_LISTED = 200;

function list(heading: string, labels: string[]): string {
  if (labels.length === 0) return "";
  const shown = labels.slice(0, MAX_LISTED);
  const more = labels.length > shown.length ? `<li style="color:#6b7280;">…and ${labels.length - shown.length} more</li>` : "";
  return (
    `<div style="margin:18px 0 6px; font-size:12px; font-weight:700; letter-spacing:0.4px; text-transform:uppercase; color:#6b7280;">${heading} (${labels.length})</div>` +
    `<ul style="margin:0; padding-left:18px; font-size:14px; line-height:1.6; color:#111827;">${shown
      .map((l) => `<li>${escapeHtml(l)}</li>`)
      .join("")}${more}</ul>`
  );
}

export function importSummaryEmail(opts: {
  area: string; // "Procurement", "Inventory"
  noun: string; // "product", "item"
  who: string;
  added: string[];
  updated: string[];
}): { subject: string; html: string } {
  const total = opts.added.length + opts.updated.length;
  const plural = (n: number) => `${n} ${opts.noun}${n === 1 ? "" : "s"}`;
  return {
    subject: `${opts.area}: ${plural(total)} from ${opts.who}'s import`,
    html: wrap(
      `${opts.who} imported ${plural(total)}`,
      `${opts.area} import`,
      introText(`${opts.who} imported a file: ${opts.added.length} added, ${opts.updated.length} changed.`) +
        list("Added", opts.added) +
        list("Changed", opts.updated)
    ),
  };
}
