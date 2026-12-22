import type { ModuleSops } from "@/lib/sops/types";

// HR & Payroll SOPs (0.5.107), as the module stands at 0.5.106. Labels are
// the app's own; keep them in step when screens change.

const HR = "Sidebar → People → HR & Payroll";

export const HR_SOPS: ModuleSops = {
  moduleKey: "hr",
  intro:
    "The people: user accounts and their HR records, documents and expiry reminders, leave, attendance, public holidays, pay details and the monthly payroll. Everyone's own HR card, leave and attendance are on their Profile.",
  topics: [
    {
      title: "Getting started",
      sops: [
        {
          id: "hr-roles",
          question: "Who can do what in HR & Payroll?",
          who: "Everyone using HR should know this.",
          where: "—",
          steps: [
            "Admin-level: add users, edit HR details and pay details, decide leave, record attendance, add public holidays, and see the Employees tab.",
            "A Department mapped to HR (View): sees Leave Requests, Attendance and Public Holidays, read only. Never the Employees tab.",
            "Edit on HR (or Admin-level): prepares the monthly payroll.",
            "The Super Admin only: make someone an Admin, give module access per person, and reset another person's password.",
            "Everyone: their own HR card, leave requests, attendance and payslips on Profile.",
          ],
        },
      ],
    },
    {
      title: "Users and employees",
      sops: [
        {
          id: "hr-register-user",
          question: "How do I register a new user?",
          who: "Admin-level (only the Super Admin can add an Admin)",
          where: `${HR} → Employees → Add User`,
          steps: [
            "Open HR & Payroll → Employees and press Add User.",
            {
              text: "Fill in:",
              sub: [
                "Username: their login name.",
                "Email: where their reminder emails go.",
                "Initial password: at least 8 characters.",
                "Role: User (an Admin role is offered only to the Super Admin).",
              ],
            },
            "Press Add user.",
            "On their row, press Edit HR details and fill in the Department, job title, position, join date, salary and the rest (see How do I fill in a person's HR details).",
            "Press Pay details for their bank, IBAN and fixed allowances if they're paid through payroll.",
            "If they need a module their Department doesn't give, the Super Admin presses Module access.",
            "Give the person their username and initial password privately; they change it under Profile → Change password.",
          ],
          result: "They can sign in. What they see follows their role, Department and module access.",
          related: ["hr-import-users", "hr-edit-details", "hr-module-access"],
        },
        {
          id: "hr-import-users",
          question: "How do I register many users at once by import?",
          who: "Admin-level (only the Super Admin can import Admins)",
          where: "Account menu → Imports → Employees (or HR & Payroll → Employees → Import CSV)",
          steps: [
            "Open Imports and choose Employees. Press Download template (or Download current records to change existing people).",
            {
              text: "Fill one row per person in Excel:",
              sub: [
                "Username (required) and Email (required for a new person); Name and Phone.",
                "Role: User or Admin (Admin only for the Super Admin's import); blank means User.",
                "Department and Job title: their names exactly as in the app. Manager, Director, Project Head and Team Lead come from the structure and can't be set here.",
                "Position, Join date (YYYY-MM-DD), Salary (up to the currency's decimals: 3 for OMR) and Salary currency (default OMR), Annual leave days.",
                "Emergency contact, Civil ID and expiry, passport and expiry, visa expiry, contract expiry, and the personal and education columns, as known.",
                "Usual facility: the facility's name, where their check-in defaults to.",
              ],
            },
            "Save as CSV UTF-8, choose the file, and press Check file. Fix any problem the preview lists and check again.",
            "Press Import. Every row is saved, or none.",
            "Download new-employees-temporary-passwords.csv straight away: it's the only time the temporary passwords are shown.",
            "Give each person their username and temporary password privately. They must change it at first sign-in.",
          ],
          notes: [
            "A username that already exists is that person: with Update existing records ticked, filled-in cells replace their values and blank cells leave them.",
            "The import runs the same checks as the forms (emails, amounts, dates).",
          ],
        },
        {
          id: "hr-edit-details",
          question: "How do I fill in or change a person's HR details?",
          who: "Admin-level",
          where: `${HR} → Employees → the person's row → Edit HR details`,
          steps: [
            "Press Edit HR details on the person's row.",
            {
              text: "Fill in or change:",
              sub: [
                "Position, Department and Job title (Manager, Director, Project Head and Team Lead are set from the department, project or team itself).",
                "Join date, Salary and currency, and Effective from for a pay or position change (the history keeps both).",
                "Emergency contact, annual leave allowance (days), usual facility.",
                "Civil ID, passport, country (anything but Oman shows the Visa expiry), contract expiry, date of birth, gender, religion, education and experience.",
              ],
            },
            "Upload documents (Civil ID, passport, contract) under Documents.",
            "Press Save changes.",
          ],
          result: "Expiry dates feed the reminders: the employee and HR are emailed 60 days before a Civil ID, passport, visa or contract expires.",
        },
        {
          id: "hr-edit-user",
          question: "How do I change a person's name, email, phone or picture?",
          who: "Admin-level (or the person, on their own Profile)",
          where: `${HR} → Employees → the person's row → Edit details`,
          steps: ["Press Edit details, change the name, username, email, phone or profile picture, and press Save changes."],
        },
        {
          id: "hr-change-role",
          question: "How do I change a person's role (User or Admin)?",
          who: "Admin-level; only the Super Admin can make someone an Admin",
          where: `${HR} → Employees → the person's row → Update type`,
          steps: ["Press Update type, choose the role, and press Save."],
          notes: ["Nobody can change their own role, and the Super Admin's role can't be changed here."],
        },
        {
          id: "hr-module-access",
          question: "How do I give a person access to a module?",
          who: "The Super Admin",
          where: `${HR} → Employees → the person's row → Module access`,
          steps: [
            "Press Module access. Each module shows what their Departments already give them (From Departments) and their own grant.",
            "Set a grant per module: View, Edit or Approve (Approve on Accounting makes them the accountant), or No grant.",
            "Press Save.",
          ],
          result: "Their level is the higher of their Departments' and their grant. It shows in their sidebar on the next page load.",
        },
        {
          id: "hr-reset-password",
          question: "How do I reset someone's password?",
          who: "The Super Admin",
          where: `${HR} → Employees → the person's row → Reset password`,
          steps: ["Press Reset password and confirm."],
          result: "A new password is emailed to them, and they must change it when they next sign in.",
        },
      ],
    },
    {
      title: "Leave, attendance and holidays",
      sops: [
        {
          id: "hr-request-leave",
          question: "How do I request leave?",
          who: "Everyone",
          where: "Account menu → Profile → My HR → Leave requests",
          steps: [
            "Press + Request leave.",
            "Choose the type (annual, sick or unpaid), the start and end dates, and a reason (optional).",
            "Press Submit request.",
          ],
          result: "It waits for an Admin's decision. You can Withdraw it while it's pending.",
          notes: ["Annual leave counts against your allowance (set by HR). Unpaid leave is deducted in payroll automatically."],
        },
        {
          id: "hr-decide-leave",
          question: "How do I approve or reject a leave request?",
          who: "Admin-level",
          where: `${HR} → Leave Requests`,
          steps: [
            "Open Leave Requests. A request over the person's remaining balance is flagged Exceeds remaining balance.",
            "Press Approve or Reject.",
          ],
        },
        {
          id: "hr-check-in",
          question: "How do I check in and out?",
          who: "Everyone",
          where: "The bar at the top of any page, or Account menu → Profile → My HR → Attendance",
          steps: [
            "When you open the ERP and haven't checked in today, a bar at the top says \"You haven't checked in today.\" Choose the facility (your usual one is picked) and press Check in. Or do the same on Profile → My HR → Attendance.",
            "× on the bar hides it until tomorrow on that browser. It doesn't show on a day of approved leave.",
            "When you leave, press Check out on Profile → My HR → Attendance. It then says Done for today.",
          ],
          result:
            "If you don't check out, the day is closed by itself after midnight at the last time you had the ERP open that day (the check-in time if you didn't open it again), marked (auto).",
          notes: [
            "While you're checked in and not out, the ERP notes when you have it open: each page you open, and every few minutes while it's on screen.",
            "HR can correct an automatic check-out; their edit removes the (auto) mark.",
          ],
          related: ["hr-attendance-admin"],
        },
        {
          id: "hr-attendance-admin",
          question: "How do I add or correct someone's attendance?",
          who: "Admin-level",
          where: `${HR} → Attendance`,
          steps: [
            "Press + Add attendance (or Edit on a row).",
            "Choose the employee, the date, and the check-in and check-out times, and press Save.",
            "Remove deletes a wrong record.",
          ],
          notes: [
            "Auto next to a check-out: the person didn't check out, so the day was closed at the last time they had the ERP open (or at the check-in time). Editing the record removes the mark.",
            "Reports → Attendance shows each person's automatic check-outs (Auto check-out), and (auto) on those days in the daily view.",
          ],
          related: ["hr-check-in"],
        },
        {
          id: "hr-holidays",
          question: "How do I add a public holiday?",
          who: "Admin-level",
          where: `${HR} → Public Holidays`,
          steps: ["Enter the name (e.g. Eid Al Fitr), the first day, and the last day if it's more than one day, and press + Add."],
          result: "Leave requests don't count public holidays as working days.",
          notes: ["To add many: Account menu → Imports → Public holidays."],
        },
        {
          id: "hr-my-team",
          question: "Where do I see the people who report to me?",
          who: "Anyone with people reporting to them",
          where: "Account menu → Profile → My Team",
          steps: ["Open Profile: My Team lists everyone who reports up to you, directly or through someone else, with their HR details and documents."],
          notes: ["Salary and leave balance stay Admin-level only."],
        },
      ],
    },
    {
      title: "Pay",
      sops: [
        {
          id: "hr-pay-details",
          question: "How do I set a person's bank, IBAN and allowances?",
          who: "Admin-level",
          where: `${HR} → Employees → the person's row → Pay details`,
          steps: [
            "Press Pay details.",
            "Enter the bank and IBAN.",
            "Press + Add an allowance for each fixed monthly allowance (e.g. Housing) with its amount.",
            "Press Save.",
          ],
          result: "Payroll uses them every month; the bank transfer list carries the IBAN.",
        },
        {
          id: "hr-prepare-payroll",
          question: "How does HR prepare the monthly payroll?",
          who: "Admin-level or Edit on HR",
          where: "Account menu → Payroll",
          steps: [
            "Choose the month, the pay date and the account it's paid from, and press Prepare this month.",
            "Check each person: basic, allowances, unpaid days, social insurance and net. Use + one-off for a bonus, overtime or deduction, and Leave out for anyone not paid this month. Refresh from HR records after HR changes.",
            "Press Submit to the accountant.",
          ],
          result: "The accountant verifies it, then the CEO or the Super Admin releases it (see Accounting's payroll SOP).",
        },
        {
          id: "hr-payslips",
          question: "How do I get my payslip?",
          who: "Everyone paid through payroll",
          where: "Account menu → Profile → My payslips",
          steps: ["Once a month's payroll is released, press Payslip (PDF) for that month."],
        },
      ],
    },
  ],
};
