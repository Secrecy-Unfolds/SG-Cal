import type { ModuleSops } from "@/lib/sops/types";

// SOPs for the pages outside the module list (0.5.108): the account menu's
// Calendar, Plans & Strategy, KPIs, Profile, Approvals, Reports, Imports,
// Organization and Settings. Shown on /sops under "Everyday pages". Each has
// who may read it: everyone, Admin-level, or the Super Admin (the same as
// the page it describes, loosely: Admin-level for Organization, Audit Log
// and Settings together).

export type SopAreaAccess = "everyone" | "admin";

export type SopArea = { key: string; label: string; access: SopAreaAccess; sops: ModuleSops };

export const SOP_AREA_GROUP = "Everyday pages";

const MENU = "Account menu (your picture, top right)";

const area = (key: string, label: string, access: SopAreaAccess, intro: string, topics: ModuleSops["topics"]): SopArea => ({
  key,
  label,
  access,
  sops: { moduleKey: key, intro, topics },
});

export const SOP_AREAS: readonly SopArea[] = [
  area("calendar", "Calendar", "everyone", "Meetings and tasks, their statuses, deliverables and minutes, reminders and digests.", [
    {
      title: "Meetings and tasks",
      sops: [
        {
          id: "cal-meeting",
          question: "How do I schedule a meeting?",
          who: "Everyone",
          where: `${MENU} → Calendar → + Meeting`,
          steps: [
            "Press + Meeting.",
            {
              text: "Fill in:",
              sub: [
                "Title, the date and start time. Not sure of the exact time? Tick Tentative and pick a date range instead.",
                "Attendees: search people by name and add them (you aren't added automatically: add yourself if you're attending).",
                "Description / notes: agenda, links.",
                "Deliverables (optional): what must be attached before it's Done, e.g. the minutes.",
              ],
            },
            "Press Save.",
          ],
          result: "The attendees are emailed an invitation and a reminder before it starts, and it's in their daily digest.",
        },
        {
          id: "cal-task",
          question: "How do I create a task?",
          who: "Everyone (Admin-level can assign anyone)",
          where: `${MENU} → Calendar → + Task`,
          steps: [
            "Press + Task.",
            "Enter the title, the due date and time, and a description.",
            "Tick Assign this task to me, or leave it unticked to drop it in the Backlog. Admin-level can assign it to anyone.",
            "Add deliverables if something must be attached before it's Done (Text, Image or PDF, with a label).",
            "Press Save.",
          ],
          result: "The assignee is reminded 3 hours before it's due, and again if it goes overdue.",
        },
        {
          id: "cal-status",
          question: "How do I update a meeting's or task's status?",
          who: "The assignee or attendees, the creator, or Admin-level",
          where: "Calendar → open the item",
          steps: [
            "Open the item and pick its status: for a task Pending, In Progress, Review Needed, Blocked, Done, Skipped or N/A; for a meeting Attending Now, Attended or Cancelled.",
            "If it has deliverables, attach them first: Done waits for them.",
          ],
          notes: ["Only the assignee or an Admin can edit a task's deliverables."],
        },
        {
          id: "cal-minutes",
          question: "How do I record the minutes of a meeting?",
          who: "The meeting's attendees or Admin-level",
          where: "Calendar → open the meeting → Minutes of Meeting",
          steps: ["Fill in the attendees, the discussion, the decisions and the action items, and press Save minutes."],
        },
        {
          id: "cal-see-others",
          question: "How do I see someone else's meetings and tasks?",
          who: "Managers (for the people under them) and Admin-level (everyone)",
          where: "Calendar → Show someone's items…",
          steps: ["Search the person's name in Show someone's items… and add them. Remove them to stop showing theirs."],
          notes: ["You see your own items and those of people who report to you, directly or through someone else."],
        },
        {
          id: "cal-import",
          question: "How do I add many meetings and tasks at once?",
          who: "Everyone (the same rules as the form)",
          where: `${MENU} → Imports → Tasks & meetings`,
          steps: ["Download the template, fill one row per meeting or task (people by username, times as YYYY-MM-DD HH:MM Muscat), check the file and import."],
        },
        {
          id: "cal-emails",
          question: "Which emails does the Calendar send, and how do I turn some off?",
          who: "Everyone",
          where: `${MENU} → Profile → Notification preferences`,
          steps: [
            "Invitations, reminders before a meeting and 3 hours before a task is due, overdue reminders, a daily digest of the next 24 hours, and a weekly digest.",
            "To stop some, open Profile → Notification preferences and turn off the areas you don't want (everything is on by default).",
          ],
          notes: ["The digests' send times are set by the Super Admin in Settings → Digest timing."],
        },
      ],
    },
  ]),

  area("plans", "Plans & Strategy", "everyone", "Strategies (milestones and stages), processes and ideas, made of steps that are meetings and tasks on the Calendar.", [
    {
      title: "Plans",
      sops: [
        {
          id: "plan-create",
          question: "How do I create a strategy, process or idea?",
          who: "Admin-level (Admins and Super Admins)",
          where: `${MENU} → Plans & Strategy`,
          steps: [
            "Choose the type (Strategy, Process or Idea) and press + New Strategy (or Process, or Idea).",
            "Enter the name, description, start date and, optionally, a project.",
            "Press Save.",
          ],
          result: "Admin-level sees every plan; anyone else sees it only once it's shared with them.",
          related: ["plan-steps", "plan-strategy"],
        },
        {
          id: "plan-steps",
          question: "How do I add steps to a process or idea?",
          who: "Admin-level adds and edits steps; a step's assignee or attendees (and anyone above the assignee) can update its status",
          where: "Plans & Strategy → open the plan → + New Step",
          steps: [
            "Press + New Step and make it a task or a meeting, as on the Calendar (title, timing, assignee or attendees, deliverables).",
            "Add prerequisites if it can only be done after other steps (it can be marked Done once they're Done, Skipped or N/A).",
            "Press Save. Update each step's status as work moves; the progress bar follows.",
          ],
          notes: ["Steps are Calendar items: reminders and digests include them."],
        },
        {
          id: "plan-strategy",
          question: "How do I build a strategy's milestones and stages?",
          who: "Admin-level (Admins and Super Admins)",
          where: "Plans & Strategy → Strategy → open it",
          steps: [
            "Press + New Milestone: name, description, start date, and a prerequisite milestone if it must wait for another.",
            "Open the milestone and add its stages (New stage: name, description, start date, prerequisite stage).",
            "Add steps inside each stage.",
            "Switch to the graph view to see the whole structure.",
          ],
        },
        {
          id: "plan-share",
          question: "How do I share a plan?",
          who: "Admin-level (Admins and Super Admins)",
          where: "Plans & Strategy → open the plan → Share",
          steps: ["Press Share, search the people to add, and press Save."],
        },
        {
          id: "plan-promote",
          question: "How do I turn an idea into a process or strategy?",
          who: "Admin-level (Admins and Super Admins)",
          where: "Plans & Strategy → open the idea → Promote",
          steps: [
            "Press Promote and choose Process or Strategy.",
            "For a strategy, add its milestones and stages; assign the idea's existing steps to stages.",
            "Press Promote.",
          ],
        },
        {
          id: "plan-add-to-strategy",
          question: "How do I put a process into a strategy?",
          who: "Admin-level (Admins and Super Admins)",
          where: "Plans & Strategy → open the process → Add to Strategy",
          steps: [
            "Choose the strategy and the milestone.",
            "Choose how: Duplicate (a fresh copy becomes the stage, at 0%, on a new start date) or Use this process (it moves in as the stage, keeping its steps, progress and dates).",
            "Press Add.",
          ],
          notes: ["Moved in, the process is no longer standalone, and only people the strategy is shared with can see it."],
        },
        {
          id: "plan-import",
          question: "How do I import a plan from a spreadsheet?",
          who: "Admin-level (Admins and Super Admins)",
          where: `${MENU} → Imports → Strategy, Process & Idea plans`,
          steps: ["Download the template, fill it, and check the file: the preview draws the plan's graph before anything is created. Then import."],
        },
        {
          id: "plan-delete",
          question: "How do I delete a strategy, process, idea, milestone or stage?",
          who: "Admin-level (Admins and Super Admins)",
          where: `${MENU} → Plans & Strategy`,
          steps: [
            "On the list, press Delete in the top-right corner of the plan's card. Or open the strategy, process, idea, milestone or stage and press Delete next to Edit.",
            "The dialog counts what goes with it (milestones, stages, steps, deliverable files).",
            "Type the name exactly as shown and, when steps go with it, how many steps it deletes. Delete stays off until both are right.",
            "Press Delete, or Cancel to keep it.",
          ],
          result:
            "It's deleted with everything under it: a process, idea or stage takes its steps; a strategy also its milestones and their stages; a milestone its stages. Each step's deliverable files and Calendar entry go too. Admin-level is emailed when a strategy, process, idea or stage is deleted.",
          notes: [
            "There's no undo. To keep it and change it instead, use Edit.",
            "Delete inside the Edit dialog asks the same questions.",
          ],
          related: ["plan-create", "plan-strategy"],
        },
      ],
    },
  ]),

  area("kpis", "KPIs", "everyone", "Goals per person per period, scored 1 to 5 by their manager, and discipline scores.", [
    {
      title: "KPIs",
      sops: [
        {
          id: "kpi-period",
          question: "How do I open or close a KPI period?",
          who: "Admin-level (reopening a closed one: the Super Admin)",
          where: `${MENU} → KPIs → Periods`,
          steps: [
            "Press + New period, enter a name (e.g. Q1 2027) and its start and end dates, and press Create.",
            "At the end, press Close on it. The Super Admin can Reopen a closed period.",
          ],
        },
        {
          id: "kpi-goals",
          question: "How do I set goals for my team?",
          who: "A manager, for their own direct reports; Admin-level",
          where: `${MENU} → KPIs → Goals`,
          steps: [
            "Choose the period and the employee.",
            "Press + Add goal: title, description, target (optional, e.g. close 12 deals) and weight (optional; equal weight if blank). Save.",
          ],
          notes: ["To add many: Account menu → Imports → KPI goals."],
        },
        {
          id: "kpi-score",
          question: "How do I score a goal?",
          who: "A manager, for their own direct reports; Admin-level",
          where: `${MENU} → KPIs → Goals → the goal`,
          steps: ["Choose a score from 1 to 5, add a comment, and save."],
          result: "The person sees it on Profile → My KPIs; the Team tab sums it up.",
        },
        {
          id: "kpi-discipline",
          question: "How do discipline scores work?",
          who: "Reviewers and Admin-level",
          where: `${MENU} → KPIs → Discipline`,
          steps: [
            "Choose the period and the employee. Some dimensions are worked out automatically from existing data (e.g. punctuality against the standard shift start in Settings).",
            "Score the others 1 to 5, with a comment, and save.",
          ],
        },
        {
          id: "kpi-mine",
          question: "Where do I see my own goals and scores?",
          who: "Everyone",
          where: `${MENU} → Profile → My KPIs`,
          steps: ["Open Profile: My KPIs lists your goals and their scores."],
        },
      ],
    },
  ]),

  area("profile", "My profile", "everyone", "Your own details, password, notifications, HR card, leave, attendance, payslips and team.", [
    {
      title: "My account",
      sops: [
        {
          id: "me-details",
          question: "How do I change my name, email, phone or picture?",
          who: "Everyone",
          where: `${MENU} → Profile → Account details`,
          steps: ["Press Update, change what's needed (or upload / remove your picture), and press Save."],
        },
        {
          id: "me-password",
          question: "How do I change my password?",
          who: "Everyone",
          where: `${MENU} → Profile → Change password`,
          steps: ["Enter your current password, the new one (at least 8 characters) twice, and press Update password."],
          notes: ["Forgot it? Ask the Super Admin to reset it: a new one is emailed and you change it at sign-in."],
        },
        {
          id: "me-notifications",
          question: "How do I turn off some email notifications?",
          who: "Everyone",
          where: `${MENU} → Profile → Notification preferences`,
          steps: ["Turn off the areas you don't want emails about. Everything is on by default."],
        },
        {
          id: "me-hr",
          question: "Where do I find my HR record, leave, attendance and payslips?",
          who: "Everyone",
          where: `${MENU} → Profile`,
          steps: [
            "My HR: your position, department, documents and details (ask HR to correct anything).",
            "Leave requests: + Request leave, and Withdraw while pending.",
            "Attendance: Check in (also from the bar at the top of any page) and Check out each day. A day you don't check out closes by itself, marked (auto).",
            "My payslips: each released month's payslip PDF.",
            "My Team (if people report to you) and My KPIs.",
          ],
        },
        {
          id: "me-report-problem",
          question: "What do I do when a page shows an error?",
          who: "Everyone",
          where: "The error screen",
          steps: ["Use the error screen's report button to send what happened (add a line on what you were doing). The Super Admin is told."],
        },
      ],
    },
  ]),

  area("approvals", "Approvals", "everyone", "Everything waiting for your decision: expenses, payment runs and payroll.", [
    {
      title: "Approvals",
      sops: [
        {
          id: "appr-decide",
          question: "How do I approve or reject what's waiting for me?",
          who: "Managers, the accountant, the CEO and the Super Admin, as each step says",
          where: `${MENU} → Approvals (a banner on the home page says when something waits)`,
          steps: [
            "Open Approvals: expenses waiting for you are listed with their details and receipts.",
            "Press Approve, or write a comment and press Reject.",
            "Payment runs to release and payroll waiting for you link through to their pages.",
          ],
          result: "The next step is told, or, once all have approved, it counts in the books.",
        },
      ],
    },
  ]),

  area("reports-imports", "Reports & Imports", "everyone", "Downloading reports as PDF or CSV, and bringing records in from spreadsheets.", [
    {
      title: "Reports and imports",
      sops: [
        {
          id: "rep-download",
          question: "How do I download a report?",
          who: "Everyone (each report shows only to those allowed to see its data)",
          where: `${MENU} → Reports`,
          steps: [
            "Choose the report and its options (dates and filters).",
            "Press Download PDF, or Download CSV for Excel (dates as YYYY-MM-DD, amounts as plain numbers with a Currency column).",
          ],
          notes: ["Downloads of sensitive reports are logged."],
        },
        {
          id: "imp-how",
          question: "How does a CSV import work?",
          who: "Everyone (each import shows only to those allowed to add those records)",
          where: `${MENU} → Imports (or Import CSV on a list)`,
          steps: [
            "Choose the import. Press Download template, or Download current records to edit what's there.",
            "Fill it in Excel (the Column guide explains each column) and save it as CSV UTF-8.",
            "Choose the file. Tick Update existing records only if rows should change records that already exist.",
            "Press Check file. Read the preview: problems must be fixed in the file; warnings (e.g. a name like an existing one) need a tick to go ahead.",
            "Press Import. Every row is saved, or none.",
          ],
          result: "The import history at the bottom shows who imported what and when.",
        },
      ],
    },
  ]),

  area("organization", "Organization, Projects & Teams", "admin", "The company structure: departments and their managers and directors, job titles, facilities, projects and teams, and the dashboards.", [
    {
      title: "Structure",
      sops: [
        {
          id: "org-department",
          question: "How do I create or change a department?",
          who: "Admin-level",
          where: `${MENU} → Organization → Departments`,
          steps: [
            "Press + New department (or Edit).",
            "Enter the name and description, choose the Manager (it sets their job title and places them in the department; one person manages one department) and the Director (who may oversee several).",
            "Set the modules its members get and their level (View, Edit or Approve).",
            "Press Save.",
          ],
        },
        {
          id: "org-job-titles",
          question: "How do I manage job titles?",
          who: "Admin-level",
          where: `${MENU} → Organization → Job Titles`,
          steps: ["Press + New title, enter the name and level, and Save. Edit or Delete on a row."],
          notes: ["Manager, Director, Project Head and Team Lead come from the structure itself."],
        },
        {
          id: "org-facilities",
          question: "How do I add a facility (office, warehouse, vessel)?",
          who: "Admin-level",
          where: `${MENU} → Organization → Facilities`,
          steps: ["Press + New facility, enter the name, type and address, and Save."],
          result: "Inventory items and attendance check-ins can name it.",
        },
        {
          id: "org-project",
          question: "How do I create a project?",
          who: "Admin-level (and Directors over several departments)",
          where: `${MENU} → Projects → + New project`,
          steps: [
            "Enter the name, description, department and status.",
            "Choose the Project Head (it sets their job title; they report to the department's Manager).",
            "Enter the start and target end dates, budget and currency, and Save.",
          ],
        },
        {
          id: "org-team",
          question: "How do I create a team and add its members?",
          who: "Admin-level",
          where: `${MENU} → Organization → Teams`,
          steps: [
            "Press + New team, choose the project, enter the name, choose the Team Lead, and Save.",
            "Add members with Add a member… (a person is in one team, and on one project, at a time).",
          ],
        },
        {
          id: "org-dashboards",
          question: "Where are the department, director and project dashboards?",
          who: "Admin-level, and leaders for their own",
          where: `${MENU} → Organization → Dashboards (leaders: My dashboards on the home page)`,
          steps: ["Search or browse the directory, and open the dashboard."],
        },
      ],
    },
  ]),

  area("settings", "Settings & logs", "admin", "The Super Admin's settings, and the Audit Log and Data access records.", [
    {
      title: "Settings (the Super Admin)",
      sops: [
        {
          id: "set-digests",
          question: "How do I set when the digest emails go out?",
          who: "The Super Admin",
          where: `${MENU} → Settings → Digest timing`,
          steps: [
            "Daily digest: the send time and the look-ahead window in hours.",
            "Weekly digest: the day, the send time and the look-ahead window in days.",
            "Press Save. Changes take effect within about 15 minutes (Muscat time).",
          ],
        },
        {
          id: "set-currency",
          question: "How do I set the base currency and exchange rates?",
          who: "The Super Admin",
          where: `${MENU} → Settings → Currency blending, Exchange rates`,
          steps: [
            "Choose the base currency everything is blended into, and save.",
            "Under Exchange rates, add each currency's rate (Add), change one (Save) or Remove it.",
          ],
        },
        {
          id: "set-other",
          question: "What else is in Settings?",
          who: "The Super Admin",
          where: `${MENU} → Settings`,
          steps: [
            "VAT registration: SeaGuard's VATIN for tax invoices.",
            "Approvals: the manager and the CEO / Super Admin amounts for expenses.",
            "Social insurance (payroll): the rates, confirmed once.",
            "Discipline KPIs: the standard shift start.",
            "PDFs: Download test PDF to check Arabic text after a deploy.",
            "Scheduled jobs: when each job last ran, and any step that failed.",
          ],
        },
      ],
    },
    {
      title: "Logs",
      sops: [
        {
          id: "log-audit",
          question: "How do I see who changed a record?",
          who: "Admin-level",
          where: `${MENU} → Audit Log`,
          steps: ["Filter by entity type and date: each change shows when, who, the record, the field, and the old and new values."],
        },
        {
          id: "log-data-access",
          question: "How do I see who opened sensitive files or downloaded reports?",
          who: "The Super Admin",
          where: `${MENU} → Data access`,
          steps: ["Filter by person, files or reports, dates, or refused attempts only."],
        },
      ],
    },
  ]),
];
