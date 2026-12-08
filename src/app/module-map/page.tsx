import type { Metadata } from "next";
import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { withScriptNonce } from "@/lib/cspPolicy";
import { getSession } from "@/lib/auth";
import { isAdminLevel } from "@/lib/users";
import { MODULE_MAP_FILE, readStaticPage } from "@/lib/staticPages";

export const metadata: Metadata = { title: "Module Map" };

// static-pages/erp-module-map.html, shown full-screen (0.5.41): every ERP
// module, its group, and how the modules feed each other. Admin-level, the
// same audience as the planned modules it shows (lib/modules/registry.ts);
// anyone else is sent to the Dashboard. Same pattern as /company-hierarchy:
// a page, not a route handler, so a missing file gives the 404 screen and
// any other error the 500 screen.
export default async function ModuleMapPage() {
  const session = await getSession();
  if (!session) redirect("/login");
  if (session.mcp) redirect("/change-password");
  if (!isAdminLevel(session.role)) redirect("/");

  const html = await readStaticPage(MODULE_MAP_FILE);
  if (html === null) {
    console.error(`/module-map: ${MODULE_MAP_FILE} is missing from this deployment`);
    notFound();
  }

  // A whole HTML document with its own styles and scripts, so it runs in a
  // srcdoc frame. The frame inherits this page's content policy, so its
  // scripts carry this request's nonce (lib/cspPolicy.ts).
  const chart = withScriptNonce(html, headers().get("x-nonce"));
  return <iframe title="Module map" srcDoc={chart} className="block w-full h-[100dvh] border-0" />;
}
