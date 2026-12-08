import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { isCeo } from "@/lib/radar";
import { BRIEFS_FILE, staticPageExists } from "@/lib/staticPages";

export const metadata: Metadata = { title: "SeaGuard Briefings" };

// static-pages/SG-Briefs-Bilingual.html (the investor brief, mission brief
// and V1 design brief, English and Arabic), shown full-screen (0.5.42).
// Super Admin or the CEO only, the same gate as /company-hierarchy (the
// user: "the sg-briefs should only be opened by ceo or super admin like the
// company herarchy"); anyone else is sent to the Dashboard. A missing file
// gives the 404 screen. The document comes from /sg-briefs/document (see
// there for why it isn't a srcdoc), which checks the same gate again.
export default async function SgBriefsPage() {
  const session = await getSession();
  if (!session) redirect("/login");
  if (session.mcp) redirect("/change-password");
  if (session.role !== "super_admin" && !(await isCeo(session.uid))) redirect("/");

  if (!(await staticPageExists(BRIEFS_FILE))) {
    console.error(`/sg-briefs: ${BRIEFS_FILE} is missing from this deployment`);
    notFound();
  }

  return <iframe title="SeaGuard briefings" src="/sg-briefs/document" className="block w-full h-[100dvh] border-0" />;
}
