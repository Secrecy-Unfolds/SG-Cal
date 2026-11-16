import { NextRequest, NextResponse } from "next/server";
import {
  claimOverdueReminder,
  claimUpcomingReminder,
  listItemsNeedingOverdueReminder,
  listItemsNeedingUpcomingReminder,
  reminderPeopleIds,
  stepReminderFor,
} from "@/lib/itemReminders";
import { getEmailsByIds } from "@/lib/users";
import { sendMailInBackground, getAdminLevelRecipientEmails } from "@/lib/mailer";
import { itemOverdueEmail, meetingStartingSoonEmail, taskDueSoonEmail } from "@/lib/emailTemplates";
import { isAuthorizedCronRequest } from "@/lib/cronAuth";
import { maybeSendDailyDigest, maybeSendWeeklyDigest } from "@/lib/digests";
import { processRecurringExpenses } from "@/lib/recurringExpenses";
import { processRecurringIncome } from "@/lib/recurringIncome";
import { stepOverdueEmail, stepUpcomingEmail } from "@/lib/planEmailTemplates";
import { listExpiringDocumentsNeedingReminder, markExpiryReminderSent } from "@/lib/hr";
import { documentExpiringEmail } from "@/lib/hrEmailTemplates";

export const runtime = "nodejs";

// Meant to be called every 10-15 minutes by an external scheduler (e.g.
// cron-job.org) since these reminders fire at arbitrary times of day, not on
// a fixed daily/weekly schedule like the other two cron routes.
export async function GET(req: NextRequest) {
  if (!isAuthorizedCronRequest(req)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  // Meetings and tasks — plain Calendar items and Strategy steps — in one
  // sweep (lib/itemReminders.ts, 0.4.75). Recipients as before: a meeting's
  // reminder goes to its attendees; a task's to its assignee plus Admin-level
  // subscribers, of "calendar" for a plain item and "Plans & Strategy" (still
  // "ideas" internally) for a step; an overdue reminder to its people plus
  // those subscribers. Claim each first, then email in the background
  // (0.4.65): two overlapping sweeps can't both send one, and a slow relay
  // doesn't hold up the rest.
  const calendarAdminEmails = await getAdminLevelRecipientEmails("calendar");
  const plansAdminEmails = await getAdminLevelRecipientEmails("ideas");

  let upcomingNotified = 0;
  for (const item of await listItemsNeedingUpcomingReminder()) {
    if (!(await claimUpcomingReminder(item.event))) continue;
    upcomingNotified++;
    const e = item.event;
    const personEmails = await getEmailsByIds(reminderPeopleIds(e));
    const adminEmails = item.step ? plansAdminEmails : calendarAdminEmails;
    const recipients = e.type === "meeting" ? personEmails : Array.from(new Set([...personEmails, ...adminEmails]));
    const stepReminder = stepReminderFor(item);
    const { subject, html } = stepReminder
      ? stepUpcomingEmail(stepReminder)
      : e.type === "meeting"
      ? meetingStartingSoonEmail(e)
      : taskDueSoonEmail(e);
    sendMailInBackground({ to: recipients, subject, html });
  }

  let overdueNotified = 0;
  for (const item of await listItemsNeedingOverdueReminder()) {
    if (!(await claimOverdueReminder(item.event.id))) continue;
    overdueNotified++;
    const personEmails = await getEmailsByIds(reminderPeopleIds(item.event));
    const adminEmails = item.step ? plansAdminEmails : calendarAdminEmails;
    const recipients = Array.from(new Set([...personEmails, ...adminEmails]));
    const stepReminder = stepReminderFor(item);
    const { subject, html } = stepReminder ? stepOverdueEmail(stepReminder) : itemOverdueEmail(item.event);
    sendMailInBackground({ to: recipients, subject, html });
  }

  // Organization structure Phase 5 (0.2.17): Civil ID / Passport / Visa /
  // Contract expiry reminders — the employee themselves (personal, not
  // preference-gated) plus Admin-level "hr" subscribers.
  const hrAdminEmails = await getAdminLevelRecipientEmails("hr");
  const expiringDocs = await listExpiringDocumentsNeedingReminder();
  for (const doc of expiringDocs) {
    if (!(await markExpiryReminderSent(doc.user_id, doc.kind))) continue;
    const employeeEmails = await getEmailsByIds([doc.user_id]);
    const recipients = Array.from(new Set([...employeeEmails, ...hrAdminEmails]));
    const { subject, html } = documentExpiringEmail(doc.username, doc.kind, doc.expiry_date);
    sendMailInBackground({ to: recipients, subject, html });
  }

  // The digests' actual configured send time (Super Admin Settings page) is
  // checked here, on every frequent external ping, rather than relying on
  // vercel.json's fixed once-a-day schedule — see src/lib/digests.ts.
  const dailyDigest = await maybeSendDailyDigest();
  const weeklyDigest = await maybeSendWeeklyDigest();

  // Expense management's recurring expenses, and Deeper accounting
  // structure's recurring income — see lib/recurringExpenses.ts /
  // lib/recurringIncome.ts.
  const recurringExpenses = await processRecurringExpenses();
  const recurringIncome = await processRecurringIncome();

  return NextResponse.json({
    ok: true,
    upcomingNotified,
    overdueNotified,
    expiringDocumentsNotified: expiringDocs.length,
    dailyDigest,
    weeklyDigest,
    recurringExpensesPosted: recurringExpenses.posted,
    recurringIncomePosted: recurringIncome.posted,
  });
}
