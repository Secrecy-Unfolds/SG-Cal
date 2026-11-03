import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { ErrorScreenPreview } from "@/components/hud/ErrorScreen";

// The 500 page at a real URL, so its design can be seen and worked on
// without breaking anything. Outside the (app) group, like the real error
// boundary's screen, so no sidebar/header renders. Super Admin only — the
// same people a test report from it emails.
export default async function ErrorPreviewPage() {
  const session = await getSession();
  if (!session) redirect("/login");
  if (session.mcp) redirect("/change-password");
  if (session.role !== "super_admin") redirect("/");

  return <ErrorScreenPreview />;
}
