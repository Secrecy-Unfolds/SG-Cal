"use client";

import { useEffect, useMemo, useState } from "react";
import { BookOpenCheck, Lock, Search } from "lucide-react";
import PageHeader from "@/components/hud/PageHeader";
import { HudFrame } from "@/components/hud/HudFrame";
import { sopSearchText, type ModuleSops, type Sop } from "@/lib/sops/types";

export type SopModuleView = {
  key: string;
  label: string;
  group: string;
  // open: written and this viewer can open the module; locked: written,
  // but not their module (its SOPs aren't sent); unwritten: not yet.
  state: "open" | "locked" | "unwritten";
  sops: ModuleSops | null;
};

const inputClass =
  "w-full rounded-lg border border-black/10 dark:border-white/10 bg-transparent px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-accent";

function count(m: ModuleSops): number {
  return m.topics.reduce((n, t) => n + t.sops.length, 0);
}

function SopCard({
  sop,
  open,
  onToggle,
  titleFor,
  onJump,
}: {
  sop: Sop;
  open: boolean;
  onToggle: (open: boolean) => void;
  titleFor: (id: string) => string | null;
  onJump: (id: string) => void;
}) {
  return (
    <details
      id={sop.id}
      open={open}
      onToggle={(e) => onToggle((e.currentTarget as HTMLDetailsElement).open)}
      className="group rounded-xl border border-black/5 dark:border-white/10 bg-white dark:bg-neutral-900 scroll-mt-20"
    >
      <summary className="cursor-pointer list-none px-4 py-3 flex items-start justify-between gap-3">
        <span className="text-sm font-medium">{sop.question}</span>
        <span className="text-xs text-black/40 dark:text-white/40 shrink-0 group-open:rotate-90 transition-transform" aria-hidden>
          ▸
        </span>
      </summary>
      <div className="px-4 pb-4 space-y-3 text-sm">
        <dl className="grid grid-cols-[4.5rem_1fr] gap-x-3 gap-y-1 text-xs">
          <dt className="text-black/40 dark:text-white/40 uppercase tracking-wide">Who</dt>
          <dd>{sop.who}</dd>
          {sop.where !== "—" && (
            <>
              <dt className="text-black/40 dark:text-white/40 uppercase tracking-wide">Where</dt>
              <dd>{sop.where}</dd>
            </>
          )}
        </dl>
        <ol className="list-decimal pl-5 space-y-1.5">
          {sop.steps.map((s, i) =>
            typeof s === "string" ? (
              <li key={i}>{s}</li>
            ) : (
              <li key={i}>
                {s.text}
                <ul className="list-disc pl-5 mt-1 space-y-0.5 text-black/70 dark:text-white/70">
                  {s.sub.map((x, j) => (
                    <li key={j}>{x}</li>
                  ))}
                </ul>
              </li>
            )
          )}
        </ol>
        {sop.result && (
          <p className="rounded-lg bg-emerald-500/10 text-emerald-900 dark:text-emerald-200 px-3 py-2 text-xs">
            <span className="font-semibold">Result: </span>
            {sop.result}
          </p>
        )}
        {sop.notes && sop.notes.length > 0 && (
          <ul className="list-disc pl-5 space-y-0.5 text-xs text-black/60 dark:text-white/60">
            {sop.notes.map((n, i) => (
              <li key={i}>{n}</li>
            ))}
          </ul>
        )}
        {sop.related && sop.related.length > 0 && (
          <div className="text-xs">
            <span className="text-black/40 dark:text-white/40">See also: </span>
            {sop.related.map((id, i) => {
              const t = titleFor(id);
              return t ? (
                <span key={id}>
                  {i > 0 && " · "}
                  <button type="button" onClick={() => onJump(id)} className="text-accent dark:text-blue-300 hover:underline">
                    {t}
                  </button>
                </span>
              ) : null;
            })}
          </div>
        )}
      </div>
    </details>
  );
}

// The SOPs page (0.5.106): every module, its how-to questions, and each
// answer's full process. Search runs over the modules this viewer can open.
export default function SopsClient({ modules }: { modules: SopModuleView[] }) {
  const firstOpen = modules.find((m) => m.state === "open")?.key ?? null;
  const [selected, setSelected] = useState<string | null>(firstOpen);
  const [query, setQuery] = useState("");
  const [openIds, setOpenIds] = useState<Set<string>>(new Set());

  const allSops = useMemo(
    () =>
      modules
        .filter((m) => m.state === "open" && m.sops)
        .flatMap((m) => m.sops!.topics.flatMap((t) => t.sops.map((s) => ({ module: m, sop: s })))),
    [modules]
  );

  // ?module=… and #sop-id deep links.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const fromHash = window.location.hash.slice(1);
    const hit = fromHash ? allSops.find((x) => x.sop.id === fromHash) : null;
    if (hit) {
      setSelected(hit.module.key);
      setOpenIds(new Set([hit.sop.id]));
      setTimeout(() => document.getElementById(hit.sop.id)?.scrollIntoView({ block: "start" }), 50);
    } else {
      const m = params.get("module");
      if (m && modules.some((x) => x.key === m)) setSelected(m);
    }
  }, [allSops, modules]);

  function choose(key: string) {
    setSelected(key);
    setQuery("");
    const url = new URL(window.location.href);
    url.searchParams.set("module", key);
    url.hash = "";
    window.history.replaceState(null, "", url.toString());
  }

  function toggle(id: string, open: boolean) {
    setOpenIds((prev) => {
      const next = new Set(prev);
      if (open) next.add(id);
      else next.delete(id);
      return next;
    });
  }

  function jump(id: string) {
    const hit = allSops.find((x) => x.sop.id === id);
    if (!hit) return;
    setQuery("");
    setSelected(hit.module.key);
    setOpenIds((prev) => new Set(prev).add(id));
    setTimeout(() => document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" }), 50);
  }

  const titleFor = (id: string) => allSops.find((x) => x.sop.id === id)?.sop.question ?? null;
  const q = query.trim().toLowerCase();
  const matches = q ? allSops.filter((x) => q.split(/\s+/).every((w) => sopSearchText(x.sop).includes(w))) : [];
  const current = modules.find((m) => m.key === selected) ?? null;
  const groups = Array.from(new Set(modules.map((m) => m.group)));

  return (
    <div>
      <PageHeader label="SOPs" title="Standard operating procedures" />
      <p className="text-sm text-black/60 dark:text-white/60 mb-4 max-w-3xl">
        How to do each thing in the ERP, step by step: who may do it, where it&apos;s done, and what happens after. A module&apos;s SOPs show
        to the people who can open that module.
      </p>

      <div className="relative mb-5 max-w-xl">
        <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-black/30 dark:text-white/30" />
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search, e.g. invoice, payroll, funding round"
          aria-label="Search the SOPs"
          className={`${inputClass} pl-9`}
        />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-[17rem_1fr] gap-5">
        <nav aria-label="Modules" className="space-y-4">
          {groups.map((g) => (
            <div key={g}>
              <div className="text-[11px] uppercase tracking-widest text-black/40 dark:text-white/40 mb-1">{g}</div>
              <ul className="space-y-0.5">
                {modules
                  .filter((m) => m.group === g)
                  .map((m) => (
                    <li key={m.key}>
                      <button
                        type="button"
                        onClick={() => choose(m.key)}
                        aria-current={selected === m.key && !q ? "true" : undefined}
                        className={`w-full text-left rounded-lg px-2.5 py-1.5 text-sm flex items-center justify-between gap-2 ${
                          selected === m.key && !q ? "bg-accent/10 text-accent dark:text-blue-300" : "hover:bg-black/[0.03] dark:hover:bg-white/5"
                        }`}
                      >
                        <span className="truncate">{m.label}</span>
                        {m.state === "open" && m.sops ? (
                          <span className="text-[11px] tabular-nums text-black/50 dark:text-white/50 shrink-0">{count(m.sops)}</span>
                        ) : m.state === "locked" ? (
                          <Lock size={12} className="shrink-0 text-black/30 dark:text-white/30" aria-label="No access" />
                        ) : (
                          <span className="text-[11px] text-black/30 dark:text-white/30 shrink-0">—</span>
                        )}
                      </button>
                    </li>
                  ))}
              </ul>
            </div>
          ))}
        </nav>

        <section className="min-w-0">
          {q ? (
            <div className="space-y-2">
              <h2 className="text-sm font-semibold uppercase tracking-wide mb-2">
                {matches.length} result{matches.length === 1 ? "" : "s"} for &ldquo;{query.trim()}&rdquo;
              </h2>
              {matches.length === 0 && <p className="text-sm text-black/50 dark:text-white/50">Nothing matches. Try another word.</p>}
              {matches.map(({ module, sop }) => (
                <div key={sop.id}>
                  <div className="text-[11px] uppercase tracking-widest text-black/40 dark:text-white/40 mb-1">{module.label}</div>
                  <SopCard sop={sop} open={openIds.has(sop.id)} onToggle={(o) => toggle(sop.id, o)} titleFor={titleFor} onJump={jump} />
                </div>
              ))}
            </div>
          ) : !current ? (
            <p className="text-sm text-black/50 dark:text-white/50">Choose a module.</p>
          ) : current.state === "unwritten" ? (
            <HudFrame corners="tl-br" className="bg-white dark:bg-neutral-900 border border-black/5 dark:border-white/10 rounded-xl p-5">
              <h2 className="text-sm font-semibold uppercase tracking-wide">{current.label}</h2>
              <p className="text-sm text-black/60 dark:text-white/60 mt-2">The SOPs for this module aren&apos;t written yet.</p>
            </HudFrame>
          ) : current.state === "locked" || !current.sops ? (
            <HudFrame corners="tl-br" className="bg-white dark:bg-neutral-900 border border-black/5 dark:border-white/10 rounded-xl p-5">
              <h2 className="text-sm font-semibold uppercase tracking-wide">{current.label}</h2>
              <p className="text-sm text-black/60 dark:text-white/60 mt-2">
                These SOPs show to the people who can open this module, and you can&apos;t yet. Ask the Super Admin if you need it.
              </p>
            </HudFrame>
          ) : (
            <div>
              <div className="flex flex-wrap items-start justify-between gap-3 mb-3">
                <div className="min-w-0">
                  <h2 className="text-lg font-semibold flex items-center gap-2">
                    <BookOpenCheck size={18} className="text-accent shrink-0" />
                    {current.label}
                  </h2>
                  <p className="text-sm text-black/60 dark:text-white/60 mt-1 max-w-3xl">{current.sops.intro}</p>
                </div>
                <div className="flex gap-3 text-xs shrink-0">
                  <button
                    type="button"
                    onClick={() => setOpenIds(new Set(current.sops!.topics.flatMap((t) => t.sops.map((s) => s.id))))}
                    className="text-accent dark:text-blue-300 hover:underline"
                  >
                    Expand all
                  </button>
                  <button type="button" onClick={() => setOpenIds(new Set())} className="text-accent dark:text-blue-300 hover:underline">
                    Collapse all
                  </button>
                </div>
              </div>
              <div className="space-y-6">
                {current.sops.topics.map((t) => (
                  <div key={t.title}>
                    <h3 className="text-xs uppercase tracking-widest text-black/50 dark:text-white/50 mb-2">{t.title}</h3>
                    <div className="space-y-2">
                      {t.sops.map((s) => (
                        <SopCard key={s.id} sop={s} open={openIds.has(s.id)} onToggle={(o) => toggle(s.id, o)} titleFor={titleFor} onJump={jump} />
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
