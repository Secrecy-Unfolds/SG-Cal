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
import { autoCheckOutOpenDays, listExpiringDocumentsNeedingReminder, markExpiryReminderSent } from "@/lib/hr";
import { getMuscatNowParts } from "@/lib/time";
import { documentExpiringEmail } from "@/lib/hrEmailTemplates";
import { processGlOutbox } from "@/lib/gl/postings";
import { checkJobsRunning, markRun, runStep } from "@/lib/jobSteps";
import { sendFollowUpReminders } from "@/lib/relationInteractions";
import { sendObligationReminders } from "@/lib/relationObligations";
import { sendCrmFollowUpReminders } from "@/lib/crmActivities";
import { sendCrmTenderReminders } from "@/lib/crmTenders";
import { sendCrmBudgetReminders } from "@/lib/crmProfile";
import { sendCrmLeadReminders } from "@/lib/crmEvents";
import { sendCrmPartnerRenewalReminders } from "@/lib/crmPartners";

export const runtime = "nodejs";

// Meant to be called every 10-15 minutes by an external scheduler (e.g.
// cron-job.org) since these reminders fire at arbitrary times of day, not on
// a fixed daily/weekly schedule like the other two cron routes.
export async function GET(req: NextRequest) {
  if (!isAuthorizedCronRequest(req)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  // 0.5.99: each step runs on its own (lib/jobSteps.ts): a failure is
  // recorded and emailed to the Super Admin, and the next steps still run.
  await markRun("sweep");

  // Meetings and tasks — plain Calendar items and Strategy steps — in one
  // sweep (lib/itemReminders.ts, 0.4.75). Recipients as before: a meeting's
  // reminder goes to its attendees; a task's to its assignee plus Admin-level
  // subscribers, of "calendar" for a plain item and "Plans & Strategy" (still
  // "ideas" internally) for a step; an overdue reminder to its people plus
  // those subscribers. Claim each first, then email in the background
  // (0.4.65): two overlapping sweeps can't both send one, and a slow relay
  // doesn't hold up the rest.
  const { upcomingNotified, overdueNotified } = await runStep("sweep.reminders", sendItemReminders, { upcomingNotified: 0, overdueNotified: 0 });

  // Organization structure Phase 5 (0.2.17): Civil ID / Passport / Visa /
  // Contract expiry reminders — the employee themselves (personal, not
  // preference-gated) plus Admin-level "hr" subscribers.
  const expiringDocumentsNotified = await runStep("sweep.documents", sendDocumentReminders, 0);

  // Investor & Government Relations (0.5.101): each follow-up due, to its
  // relationship owner, once, from 7:00 on the day it's due; and (0.5.103)
  // each obligation a week ahead and on the day.
  const relationFollowUpsNotified = await runStep(
    "sweep.relations",
    async () => (await sendFollowUpReminders()) + (await sendObligationReminders()),
    0
  );

  // Customer Relations (0.5.115): each customer follow-up due, to the
  // opportunity's or customer's owner (else whoever logged it), once, from
  // 7:00 on the day it's due.
  // 0.5.116: and each tender's submission deadline, a week ahead and on the day.
  // 0.5.120: and a customer's budget window, 8 weeks ahead, to its account owner.
  // 0.5.121: and an event's leads still not followed up a week after it ends.
  // 0.5.124: and a partner agreement ending within 60 days, to its owner.
  const crmFollowUpsNotified = await runStep(
    "sweep.crm",
    async () =>
      (await sendCrmFollowUpReminders()) +
      (await sendCrmTenderReminders()) +
      (await sendCrmBudgetReminders()) +
      (await sendCrmLeadReminders()) +
      (await sendCrmPartnerRenewalReminders()),
    0
  );

  // The digests' actual configured send time (Super Admin Settings page) is
  // checked here, on every frequent external ping, rather than relying on
  // vercel.json's fixed once-a-day schedule — see src/lib/digests.ts.
  const { dailyDigest, weeklyDigest } = await runStep(
    "sweep.digests",
    async () => ({ dailyDigest: await maybeSendDailyDigest(), weeklyDigest: await maybeSendWeeklyDigest() }),
    {
      dailyDigest: { attempted: true, sent: false, recipientsNotified: 0, reason: "failed" },
      weeklyDigest: { attempted: true, sent: false, recipientsNotified: 0, reason: "failed" },
    }
  );

  // Expense management's recurring expenses, and Deeper accounting
  // structure's recurring income — see lib/recurringExpenses.ts /
  // lib/recurringIncome.ts.
  const recurringExpenses = await runStep("sweep.recurring_expenses", processRecurringExpenses, { posted: 0 });
  const recurringIncome = await runStep("sweep.recurring_income", processRecurringIncome, { posted: 0 });

  // The General Ledger's automatic postings (0.5.45): whatever is still
  // queued or waiting (an exchange rate added since, a period reopened).
  const glPostings = await runStep("sweep.gl", () => processGlOutbox({ limit: 200 }), { synced: 0, waiting: 0 });

  // 0.5.111: attendance days left open past Muscat midnight close at the last
  // time the ERP was open that day (lib/hr.ts autoCheckOutOpenDays).
  const autoCheckedOut = await runStep(
    "sweep.attendance",
    () => autoCheckOutOpenDays(getMuscatNowParts().dateKey),
    0
  );

  // The Vercel jobs ran in the last 26 hours (0.5.99); the nightly job
  // watches this sweep in turn.
  const stopped = await checkJobsRunning([
    { job: "nightly", neverCounts: false },
    { job: "morning", neverCounts: false },
    { job: "blobs", neverCounts: false },
  ]);

  return NextResponse.json({
    ok: true,
    upcomingNotified,
    overdueNotified,
    expiringDocumentsNotified,
    relationFollowUpsNotified,
    crmFollowUpsNotified,
    dailyDigest,
    weeklyDigest,
    recurringExpensesPosted: recurringExpenses.posted,
    recurringIncomePosted: recurringIncome.posted,
    glPostings,
    autoCheckedOut,
    stopped,
  });
}

async function sendItemReminders(): Promise<{ upcomingNotified: number; overdueNotified: number }> {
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
  return { upcomingNotified, overdueNotified };
}

async function sendDocumentReminders(): Promise<number> {
  const hrAdminEmails = await getAdminLevelRecipientEmails("hr");
  const expiringDocs = await listExpiringDocumentsNeedingReminder();
  for (const doc of expiringDocs) {
    if (!(await markExpiryReminderSent(doc.user_id, doc.kind))) continue;
    const employeeEmails = await getEmailsByIds([doc.user_id]);
    const recipients = Array.from(new Set([...employeeEmails, ...hrAdminEmails]));
    const { subject, html } = documentExpiringEmail(doc.username, doc.kind, doc.expiry_date);
    sendMailInBackground({ to: recipients, subject, html });
  }
  return expiringDocs.length;
}
