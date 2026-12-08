import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { BookOpenCheck, ExternalLink, FileCode2 } from "lucide-react";
import { getSession } from "@/lib/auth";
import { isCeo } from "@/lib/radar";
import { HIDDEN_APP_PAGES, STATIC_PAGES, STATIC_PAGE_AUDIENCE_LABELS, canOpenStaticPage } from "@/lib/staticPages";
import PageHeader from "@/components/hud/PageHeader";
import { HudFrame } from "@/components/hud/HudFrame";

export const metadata: Metadata = { title: "Hidden links" };

// Every static page (static-pages/, lib/staticPages.ts's STATIC_PAGES) as a
// card (0.5.66). Deliberately unlinked: no menu or sidebar entry, opened by
// its address. Only the Super Admin or the CEO may open it (the user: "hidden
// links page can only be shown to ceo and super admin"); anyone else goes to
// the Dashboard. Within it, a card shows only if its page lets the viewer in
// (a CEO who isn't Admin-level doesn't get the module map), and each page
// still checks for itself. The pages are full-screen with no way back, so
// they open in a new tab.
export default async function HiddenLinksPage() {
  const session = await getSession();
  if (!session) redirect("/login");
  if (session.mcp) redirect("/change-password");

  const viewer = { role: session.role, isCeo: await isCeo(session.uid) };
  if (!canOpenStaticPage("super_admin_or_ceo", viewer)) redirect("/");
  const pages = STATIC_PAGES.filter((p) => canOpenStaticPage(p.audience, viewer));

  return (
    <div>
      <PageHeader label="// Hidden links" title="Static pages" />
      <p className="text-sm text-black/50 dark:text-white/50 mb-4">
        Pages kept outside the menus. Each opens in a new tab.
      </p>
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
        {pages.map((p) => (
          <Link
            key={p.href}
            href={p.href}
            target="_blank"
            rel="noopener"
            prefetch={false}
            className="card-glow block rounded-2xl focus:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            <HudFrame
              corners="tl-br"
              className="h-full bg-white dark:bg-neutral-900 border border-black/5 dark:border-white/10 rounded-2xl p-4"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <FileCode2 size={16} className="shrink-0 text-accent" />
                  <span className="text-sm font-semibold truncate">{p.title}</span>
                </div>
                <ExternalLink size={14} className="shrink-0 text-black/30 dark:text-white/30" />
              </div>
              <p className="mt-2 text-xs text-black/60 dark:text-white/60">{p.description}</p>
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-black/40 dark:text-white/40">
                <span>{p.href}</span>
                <span>{STATIC_PAGE_AUDIENCE_LABELS[p.audience]}</span>
              </div>
            </HudFrame>
          </Link>
        ))}
        {/* 0.5.106: pages inside the app that are also kept out of the menus. */}
        {HIDDEN_APP_PAGES.map((p) => (
          <Link
            key={p.href}
            href={p.href}
            target="_blank"
            rel="noopener"
            prefetch={false}
            className="card-glow block rounded-2xl focus:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            <HudFrame
              corners="tl-br"
              className="h-full bg-white dark:bg-neutral-900 border border-black/5 dark:border-white/10 rounded-2xl p-4"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <BookOpenCheck size={16} className="shrink-0 text-accent" />
                  <span className="text-sm font-semibold truncate">{p.title}</span>
                </div>
                <ExternalLink size={14} className="shrink-0 text-black/30 dark:text-white/30" />
              </div>
              <p className="mt-2 text-xs text-black/60 dark:text-white/60">{p.description}</p>
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-black/40 dark:text-white/40">
                <span>{p.href}</span>
                <span>{p.audienceLabel}</span>
              </div>
            </HudFrame>
          </Link>
        ))}
      </div>
    </div>
  );
}
