import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { isCeo } from "@/lib/radar";
import { HIERARCHY_CHART_FILE, readHierarchyChart } from "@/lib/hierarchyChart";

export const metadata: Metadata = { title: "Company Hierarchy" };

// static-pages/company-hierarchy-chart.html, shown full-screen. Super Admin or the
// CEO only, the same gate as /radar; anyone else is sent to the Dashboard.
// This is a page (it used to be a route handler) so a failure shows the
// app's own screens: a missing file gives the 404 page, any other error
// gives the 500 page. A route handler could only answer with an empty body,
// which the browser showed as its own "This page isn't working" screen.
export default async function CompanyHierarchyPage() {
  const session = await getSession();
  if (!session) redirect("/login");
  if (session.mcp) redirect("/change-password");
  if (session.role !== "super_admin" && !(await isCeo(session.uid))) redirect("/");

  const html = await readHierarchyChart();
  if (html === null) {
    console.error(`/company-hierarchy: ${HIERARCHY_CHART_FILE} is missing from this deployment`);
    notFound();
  }

  // The chart is a whole HTML document with its own styles and scripts, so
  // it runs in an iframe rather than inside the app's markup.
  return <iframe title="Company hierarchy" srcDoc={html} className="block w-full h-[100dvh] border-0" />;
}
