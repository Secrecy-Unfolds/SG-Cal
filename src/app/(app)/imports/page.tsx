import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { IMPORTS } from "@/lib/imports/registry";
import { listImportHistory } from "@/lib/imports/engine";
import type { ImportCatalogEntry } from "@/lib/imports/types";
import ImportsClient from "@/components/imports/ImportsClient";

// The Import page (docs/erp-v6-roadmap.md, "Imports: CSV templates and bulk
// upload"): every import this person may run (each import's canRun, the
// same rule as the form that adds that record), plus the import history.
// Each page's Import button links here with ?type=<key>.
export default async function ImportsPage({ searchParams }: { searchParams: { type?: string } }) {
  const session = await getSession();
  if (!session) redirect("/login");

  const allowed = await Promise.all(IMPORTS.map(async (i) => ((await i.canRun(session)) ? i.catalog : null)));
  const imports = allowed.filter((c): c is ImportCatalogEntry => c !== null);
  const initialKey = imports.some((i) => i.key === searchParams.type) ? searchParams.type! : null;
  const history = await listImportHistory(session);

  return <ImportsClient imports={imports} initialKey={initialKey} history={history} />;
}
