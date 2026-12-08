import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { getUserById } from "@/lib/users";
import { listSubordinatesWithDetailsPage } from "@/lib/hr";
import { DEFAULT_PAGE_SIZE } from "@/lib/pagination";
import ProfileDetailsForm from "@/components/ProfileDetailsForm";
import ProfileForm from "@/components/ProfileForm";
import MyHRCard from "@/components/MyHRCard";
import MyPayslips from "@/components/payroll/MyPayslips";
import MyTeamCard from "@/components/hr/MyTeamCard";
import MyKPIsCard from "@/components/kpi/MyKPIsCard";
import { hasAnyKpis } from "@/lib/kpi";
import NotificationPreferencesForm from "@/components/NotificationPreferencesForm";
import PageHeader from "@/components/hud/PageHeader";

export default async function ProfilePage() {
  const session = await getSession();
  if (!session) redirect("/login");

  const user = await getUserById(session.uid);
  if (!user) redirect("/login");

  // "My Team" (0.2.17): shown only if this person has at least one
  // subordinate in the reporting chain — a Department's Manager/Director, a
  // Project Head, or a Team Lead. Most employees have none.
  const [subordinatesPage, showKpis] = await Promise.all([
    listSubordinatesWithDetailsPage(session.uid, 1, DEFAULT_PAGE_SIZE),
    hasAnyKpis(session.uid),
  ]);

  return (
    <div className="max-w-2xl space-y-6">
      <PageHeader label="ACCOUNT" title="Profile" />
      <ProfileDetailsForm user={user} />
      <MyHRCard userId={user.id} />
      {/* 0.5.94 (payroll): released months' payslips. */}
      <MyPayslips />
      {subordinatesPage.total > 0 && <MyTeamCard initial={subordinatesPage} />}
      {showKpis && <MyKPIsCard />}
      <ProfileForm />
      <NotificationPreferencesForm role={session.role} />
    </div>
  );
}
