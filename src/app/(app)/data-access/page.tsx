import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { listUsersBasic } from "@/lib/users";
import { listDataAccessPage } from "@/lib/dataAccessLog";
import { DEFAULT_PAGE_SIZE } from "@/lib/pagination";
import { REPORTS } from "@/lib/reports/registry";
import DataAccessClient, { type ReportNames } from "@/components/audit/DataAccessClient";

// Who opened sensitive files or downloaded reports (lib/dataAccessLog.ts).
// Super Admin only, like the API route behind its filters
// (app/api/data-access/route.ts).
export default async function DataAccessPage() {
  const session = await getSession();
  if (!session) redirect("/login");
  if (session.role !== "super_admin") redirect("/");

  const [initial, people] = await Promise.all([listDataAccessPage({}, 1, DEFAULT_PAGE_SIZE), listUsersBasic()]);

  // Report names and filter labels from the Reports catalog, so a download
  // reads "Payroll summary · Months from: …" rather than its internal keys.
  const reports: ReportNames = Object.fromEntries(
    REPORTS.map(({ catalog }) => [
      catalog.key,
      {
        label: catalog.label,
        fields: Object.fromEntries(
          catalog.fields.map((f) => [
            f.key,
            {
              label: f.label,
              ...(f.type === "select" ? { options: Object.fromEntries(f.options.map((o) => [o.value, o.label])) } : {}),
              ...(f.type === "source" ? { source: f.source } : {}),
            },
          ])
        ),
      },
    ])
  );

  return <DataAccessClient initial={initial} people={people} reports={reports} />;
}
