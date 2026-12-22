import type { ModuleSops } from "@/lib/sops/types";

// Accounting & Finance SOPs (0.5.106), as the module stands at 0.5.105.
// Labels are the app's own; keep them in step when screens change.

const ACC = "Sidebar → Finance → Accounting & Finance";
const GL = `${ACC} → General Ledger`;

export const ACCOUNTING_SOPS: ModuleSops = {
  moduleKey: "accounting",
  intro:
    "The books: the ledger, invoices and money owed, vendor bills and payment runs, capital (investors, government support), payroll verification, VAT, bank reconciliation, and the double-entry General Ledger with statements and closing. Amounts are kept to the baisa (3 decimals for OMR).",
  topics: [
    {
      title: "Getting started",
      sops: [
        {
          id: "acc-roles",
          question: "Who can do what in Accounting?",
          who: "Everyone using Accounting should know this.",
          where: "—",
          steps: [
            "View on Accounting (e.g. the Accounting Department's members by default): see the ledger, invoices and capital.",
            "Edit on Accounting: also file expense claims (+ Expense claim) for approval.",
            "Approve on Accounting is the accountant: checks staff expense claims and vendor bills, verifies payroll, and prepares payment runs.",
            "Admin-level: records transactions, invoices, customers, capital, budgets, recurring items and bank accounts directly; sees Statements, Money owed, VAT return, Bank and the General Ledger.",
            "The CEO or the Super Admin: approve large expenses and release payment runs and payroll.",
            "The Super Admin only: close and reopen periods and years, post manual journal entries, change the chart of accounts, convert history, start depreciation, post opening balances, pay vendors and investors directly, and change Settings (exchange rates, VAT number, approval amounts, social insurance rates).",
          ],
          notes: ["Module levels are set per Department (Organization) and per person (HR → Employees → Module access) by the Super Admin."],
        },
      ],
    },
    {
      title: "The ledger: income and expenses",
      sops: [
        {
          id: "acc-add-transaction",
          question: "How do I record an expense or income?",
          who: "Admin-level",
          where: `${ACC} → Ledger → Transactions → + Add Transaction`,
          steps: [
            "Press + Add Transaction.",
            {
              text: "Fill in:",
              sub: [
                "Expense or Income, the date, and a description.",
                "Ledger account: the account it posts to (choosing one fills the category with its name).",
                "Category (optional; expense budgets match on it), amount and currency.",
                "Paid from / into: the bank or cash account (optional, but needed for bank balances).",
                "Taxable (VAT) and the VAT rate, if VAT applies.",
                "Attachment: the receipt or invoice (optional but recommended).",
              ],
            },
            "Press Save.",
          ],
          result: "Income counts straight away. An expense above the approval amounts waits for approval first, and only counts once approved.",
          notes: ["Nothing can be added into a closed period (see How do I close a period)."],
          related: ["acc-approvals"],
        },
        {
          id: "acc-expense-claim",
          question: "How do I file an expense claim?",
          who: "Edit on Accounting",
          where: `${ACC} → Ledger → Transactions → + Expense claim`,
          steps: [
            "Press + Expense claim.",
            "Fill in the date, description, ledger account, amount, currency and VAT as for a transaction.",
            "Attach the receipt.",
            "Press Save.",
          ],
          result: "It goes to your manager (and the CEO or Super Admin) if it's over the approval amounts, then the accountant checks it. It counts in the books once approved.",
          related: ["acc-approvals"],
        },
        {
          id: "acc-approvals",
          question: "How do expense approvals work, and how do I approve one?",
          who: "The manager, the CEO or Super Admin, and the accountant, as the steps say",
          where: "Account menu (your picture, top right) → Approvals",
          steps: [
            {
              text: "An expense needs, in order:",
              sub: [
                "the creator's manager, above the manager amount (default 200);",
                "the CEO or the Super Admin, above the higher amount (default 1,000);",
                "for a staff expense claim or vendor bill, the accountant's check last.",
              ],
            },
            "When one waits for you, a banner shows on the home page. Open Approvals.",
            "Read the expense (amount, description, receipt), then press Approve, or write a comment and press Reject.",
          ],
          result: "Once every step approves, it's approved and posted. A rejected one doesn't count anywhere.",
          notes: [
            "The amounts are set by the Super Admin under Settings → Approvals.",
            "Pending ledger rows say who they're waiting for.",
            "A rejected expense dated in a period that has since closed can be moved: Move to open period redates it to today and it waits for approval again.",
          ],
        },
        {
          id: "acc-bank-accounts",
          question: "How do I set up the bank and cash accounts?",
          who: "Admin-level",
          where: `${ACC} → Ledger → Accounts → + Add Account`,
          steps: [
            "Press + Add Account.",
            "Enter the name (e.g. Bank Muscat — main), the type (bank or cash) and its currency.",
            "Press Save. Add one per real bank or cash account.",
          ],
          result: "It can be chosen as Paid from / into on every money form; its balance comes from the General Ledger.",
          related: ["acc-opening-balance"],
        },
        {
          id: "acc-recurring",
          question: "How do I set up a recurring expense or recurring income?",
          who: "Admin-level",
          where: `${ACC} → Ledger → Recurring expenses (or Recurring income)`,
          steps: [
            "Press + Add Recurring Expense (or + Add Recurring Income).",
            "Enter the description, category, frequency, amount, currency and the account it's paid from (or into), and leave Active ticked.",
            "Press Save.",
          ],
          result: "Each time it falls due it's posted to the ledger automatically. Untick Active to pause it.",
        },
        {
          id: "acc-expense-budget",
          question: "How do I set an expense budget and see budget against actual?",
          who: "Admin-level",
          where: `${ACC} → Ledger → Expense budgets → + Add Budget`,
          steps: [
            "Press + Add Budget.",
            "Enter the category (it must match the expenses' category), the period start and end, the amount and currency.",
            "Press Save. The list shows what's been spent against each budget.",
          ],
        },
      ],
    },
    {
      title: "Customers and invoices",
      sops: [
        {
          id: "acc-add-customer",
          question: "How do I add a customer?",
          who: "Admin-level",
          where: `${ACC} → Invoices → Customers → + Add Customer`,
          steps: [
            "Press + Add Customer.",
            "Enter the name (required), email (needed to email invoices), contact person, address, and the VAT number (VATIN) for a VAT-registered business.",
            "Press Save.",
          ],
          notes: [
            "To add many at once: press Import CSV on the same tab, download the template, fill it, check the file and import (all rows or none).",
            "Customers Sales is still working on (prospects) aren't listed here until Sales sends them, or their first sales order is confirmed.",
            "Delete on a customer Sales keeps people, a profile or a partner agreement on only takes it off this list; Sales still has it.",
          ],
        },
        {
          id: "acc-new-invoice",
          question: "How do I create a customer invoice?",
          who: "Admin-level",
          where: `${ACC} → Invoices → + New Invoice`,
          steps: [
            "Press + New Invoice.",
            {
              text: "Fill in:",
              sub: [
                "Customer, currency, date, due date (optional), and date of supply if different from the invoice date.",
                "Line items: description, quantity, unit price and VAT (standard 5%, zero-rated, exempt, or outside the scope of VAT). + Add line for more.",
              ],
            },
            "Press Save.",
          ],
          result: "The invoice is numbered and shows in the list. With SeaGuard's VATIN set in Settings, one with VAT prints as a Tax Invoice.",
          notes: ["An invoice can be edited or deleted only until a payment is recorded against it."],
          related: ["acc-send-invoice", "acc-customer-payment"],
        },
        {
          id: "acc-send-invoice",
          question: "How do I send an invoice to the customer?",
          who: "Admin-level",
          where: `${ACC} → Invoices → the invoice's row`,
          steps: [
            "Press PDF to download it, or Email to send it to the customer's email address (the customer needs one).",
            "If it was sent another way, press Mark sent.",
          ],
        },
        {
          id: "acc-customer-payment",
          question: "How do I record a customer's payment?",
          who: "Admin-level",
          where: `${ACC} → Invoices → the invoice's row → Record payment`,
          steps: [
            "Press Record payment.",
            "Enter the date, the amount received (part payments are fine), the account it was paid into, and a note (e.g. Bank transfer, ref 4471).",
            "Press Save. For the full remaining amount in one go, Mark paid does the same.",
          ],
          result: "The payment posts to the ledger (income split from the VAT), and the invoice shows what's still owed until fully paid.",
          related: ["acc-money-owed"],
        },
        {
          id: "acc-money-owed",
          question: "How do I see who owes us and whom we owe?",
          who: "Admin-level",
          where: `${ACC} → Money owed`,
          steps: ["Open Money owed: Customers owe us (unpaid invoices) and We owe vendors (unpaid bills), by how overdue they are."],
        },
      ],
    },
    {
      title: "Vendors and payments",
      sops: [
        {
          id: "acc-vendor-bill",
          question: "How is a vendor's bill recorded?",
          who: "Admin-level, or Edit on Procurement",
          where: "Sidebar → Supply Chain → Procurement & Vendors → Purchase Orders → open the order → Vendor invoices → + Log Invoice",
          steps: [
            "Open the purchase order the bill is for and press + Log Invoice.",
            "Enter the vendor's invoice number, invoice date, due date, the amount before VAT, currency and VAT.",
            "Press Save.",
          ],
          result: "Logged by Admin-level, it posts the expense. Logged by staff, it waits for the approvals and the accountant's check, and until then isn't owed, isn't in the VAT return and can't be paid.",
          related: ["acc-payment-run"],
        },
        {
          id: "acc-payment-run",
          question: "How do I prepare a payment run?",
          who: "The accountant (Approve on Accounting)",
          where: `${ACC} → Payment runs → + New payment run`,
          steps: [
            "Press + New payment run; choose the account it's paid from, the pay date and a note (e.g. December suppliers), and press Create.",
            "Press Add bill to add approved vendor bills (and the amount to pay), and Add payout for investor payouts.",
            "When it's complete, press Submit for release.",
          ],
          result: "It waits for the CEO or the Super Admin to release it.",
          related: ["acc-release-run"],
        },
        {
          id: "acc-release-run",
          question: "How do I release a payment run?",
          who: "The CEO or the Super Admin",
          where: "Account menu → Approvals (Payment runs to release), or Accounting → Payment runs",
          steps: [
            "Open the submitted run and check its lines.",
            "Press Release, or Return to draft with a reason for the accountant to fix.",
          ],
          result: "Releasing records each payment and posts it from the run's account. Make the actual transfers in the bank; the ERP doesn't move money.",
        },
      ],
    },
    {
      title: "Capital: investors and government support",
      sops: [
        {
          id: "acc-capital-entry",
          question: "How do I record capital put in (owner money, a loan, a grant)?",
          who: "Admin-level",
          where: `${ACC} → Capital → Capital ledger → + Add Entry`,
          steps: [
            "Press + Add Entry.",
            "Choose the source (owner, loan, investor, government, grant, other), the date, currency, the account it was received into, a description and the amount.",
            "Press Save.",
          ],
          notes: ["Money from a known investor or government body is better recorded under Investors or Government support, which post here automatically."],
        },
        {
          id: "acc-where-investors-come-from",
          question: "Where do the investors and government bodies in Accounting come from?",
          who: "Everyone using Accounting",
          where: "—",
          steps: [
            "Investor & Government Relations keeps the full list and sends one to Accounting when there's money to record (or when an investor commits, or a request is approved with an amount).",
            "Only those sent show here, with their name, type and contact line.",
            "Admin-level can also add one directly here (+ Add Investor / + Add Supporter).",
          ],
          notes: ["If an investor or body you expect isn't here, ask the Relations team to send it to Accounting."],
        },
        {
          id: "acc-investment",
          question: "How do I record an investment from an investor?",
          who: "Admin-level",
          where: `${ACC} → Capital → Investors → the investor → + Investment`,
          steps: [
            "Find the investor and press + Investment.",
            "Choose the type (equity or loan), then the date, currency, the account it was received into, the amount and the terms (interest, repayment, equity %).",
            "Press Save.",
          ],
          result: "It posts to the ledger. If it's for a funding round, the Relations team then links it to the round to mark the investor Invested.",
          notes: ["Change an investment's status (repaid, defaulted, exited, written off) from its row."],
        },
        {
          id: "acc-payout",
          question: "How do I record a payout to an investor (interest or dividend)?",
          who: "The Super Admin directly; otherwise through a payment run",
          where: `${ACC} → Capital → Investors → the investment → + Payout (or Payment runs → Add payout)`,
          steps: [
            "Normally the accountant adds it to a payment run (Add payout) and the CEO or Super Admin releases it.",
            "The Super Admin can record one directly: press + Payout, enter the date, currency, the account it was paid from and the amount, and Save.",
          ],
        },
        {
          id: "acc-government-support",
          question: "How do I record government support received?",
          who: "Admin-level",
          where: `${ACC} → Capital → Government support → the body → + Support`,
          steps: [
            "Find the government body and press + Support.",
            "Enter the date, currency, the account it was received into, the amount, and any expectations attached (usually none).",
            "Press Save.",
          ],
          result: "It posts to the ledger. The Relations team then links it to their request to mark it Received.",
        },
        {
          id: "acc-capital-budget",
          question: "How do I set a capital budget?",
          who: "Admin-level",
          where: `${ACC} → Capital → Budgets → + Add Budget`,
          steps: [
            "Press + Add Budget.",
            "Enter a label (e.g. Q3 2026), the period, a Procurement product (or leave it org-wide for all Procurement spend), the amount and currency.",
            "Press Save. Actual spend is worked out from the ledger.",
          ],
        },
      ],
    },
    {
      title: "Payroll",
      sops: [
        {
          id: "acc-payroll",
          question: "How does the monthly payroll work?",
          who: "HR prepares (Admin-level or Edit on HR), the accountant verifies, the CEO or Super Admin releases",
          where: "Account menu → Payroll (also linked from Accounting → Payroll and from Approvals)",
          steps: [
            {
              text: "HR prepares the month: choose the month, pay date and the account it's paid from, and press Prepare this month.",
              sub: [
                "Each person's basic, allowances and unpaid days come from their HR record; social insurance is worked out.",
                "Use + one-off for a bonus, overtime, advance repayment or other addition or deduction; Leave out for anyone not paid this month; Refresh from HR records after HR changes.",
                "Press Submit to the accountant.",
              ],
            },
            "The accountant checks each person's amounts and the totals, then presses Verify, or Return to HR with a reason.",
            "The CEO or the Super Admin presses Release.",
          ],
          result: "Releasing posts the salaries and their payment. Payslips and the bank transfer list become available. Make the transfers in the bank.",
          notes: ["Social insurance rates are in Settings (the Super Admin confirms them). Bank, IBAN and allowances are in HR → Employees → Pay details."],
          related: ["acc-payslips"],
        },
        {
          id: "acc-payslips",
          question: "How do I get the payslips and the bank transfer list?",
          who: "HR, the accountant or the releaser; each employee for their own payslips",
          where: "Payroll (the released month); Profile → My payslips",
          steps: [
            "On a released month, press Bank transfer list (CSV) for the bank, and Payslip on any person's row.",
            "Each employee downloads their own under Profile → My payslips.",
          ],
          notes: ["Downloads are logged as data access."],
        },
      ],
    },
    {
      title: "VAT",
      sops: [
        {
          id: "acc-vatin",
          question: "How do I set SeaGuard's VAT number?",
          who: "The Super Admin",
          where: "Account menu → Settings → VAT registration",
          steps: ["Enter SeaGuard's VATIN and save."],
          result: "Invoices with VAT print as Tax Invoices with it.",
        },
        {
          id: "acc-vat-return",
          question: "How do I prepare the quarterly VAT return?",
          who: "Admin-level",
          where: `${ACC} → VAT return`,
          steps: [
            "Choose the quarter.",
            "Read the sales (by VAT type: standard, zero-rated or exempt) with the VAT due on them (output VAT), and the purchases with the VAT reclaimable (input VAT).",
            "The net is what's due to the Tax Authority (or reclaimable). Use the figures to file with the Tax Authority.",
          ],
          notes: ["Only approved records count. A staff vendor bill waiting for its checks isn't in it yet."],
        },
      ],
    },
    {
      title: "Bank",
      sops: [
        {
          id: "acc-import-statement",
          question: "How do I import a bank statement?",
          who: "Admin-level",
          where: `${ACC} → Bank`,
          steps: [
            "Choose the bank or cash account (add it under Ledger → Accounts first if it's not there).",
            "Press + Import statement and choose the bank's CSV file.",
            "The first time, map the columns: the header row, the date format, and whether amounts are one column or separate debit and credit columns. Press Read the file again with these columns if needed.",
            "Enter the opening and closing balances from the statement, and import (skipping total or note rows if asked).",
          ],
          related: ["acc-reconcile"],
        },
        {
          id: "acc-reconcile",
          question: "How do I reconcile a bank statement?",
          who: "Admin-level",
          where: `${ACC} → Bank → the statement → Open`,
          steps: [
            {
              text: "Go through the statement lines:",
              sub: [
                "Confirm a suggested match with an entry already in the books;",
                "Other… to pick another entry with the same amount (within 30 days);",
                "Create entry for something that isn't in the books yet (e.g. bank charges): Post and match.",
              ],
            },
            "Unmatch a wrong match.",
            "When nothing is unexplained, press Mark reconciled.",
          ],
          notes: ["A reconciled statement can be reopened (Reopen) but not deleted."],
          related: ["acc-opening-balance"],
        },
        {
          id: "acc-opening-balance",
          question: "How do I post a bank account's opening balance?",
          who: "The Super Admin",
          where: `${ACC} → Bank → the account's first statement`,
          steps: [
            "Import the account's first statement (from the day real use starts).",
            "On its reconciliation, press Post the opening balance… The amount is filled with the difference; the other side is Retained earnings by default.",
            "Press Post opening balance.",
          ],
          result: "It's dated the day before the first statement, so the books' bank balance matches the bank.",
        },
      ],
    },
    {
      title: "General Ledger, statements and closing",
      sops: [
        {
          id: "acc-statements",
          question: "How do I see the financial statements and export them?",
          who: "Admin-level",
          where: `${ACC} → Statements`,
          steps: [
            "Choose Profit and loss, Balance sheet, Trial balance or General ledger.",
            "Set the dates (From, or As at the end of), and optionally a cost center (Whole company, a Department, Project or Team).",
            "Press Download PDF or Download CSV.",
          ],
        },
        {
          id: "acc-manual-entry",
          question: "How do I post a manual journal entry, or reverse one?",
          who: "The Super Admin",
          where: `${GL} → Journal`,
          steps: [
            "Press + Manual entry; enter the date, description and currency, then each line's account with a debit or credit (Add line for more). Debits must equal credits. Press Post entry.",
            "To undo an entry, open it in the Journal, press Reverse this entry…, give the reversal date and a reason, and press Reverse entry. The mirror entry is posted; the original stays.",
          ],
        },
        {
          id: "acc-chart",
          question: "How do I add or change a ledger account?",
          who: "The Super Admin",
          where: `${GL} → Chart of accounts`,
          steps: ["Press + Account, choose the group it goes under, enter a four-digit code (e.g. 6510), the name and an optional description, and save.", "Use Edit or Delete on an account's row (the code, type and group can't change once used)."],
          notes: ["System accounts used by automatic postings stay active. An account something depends on can't be deleted."],
        },
        {
          id: "acc-exchange-rates",
          question: "How do I add exchange rates (and clear Waiting to post)?",
          who: "The Super Admin",
          where: "Account menu → Settings → Exchange rates; General Ledger → Waiting to post",
          steps: [
            "In Settings → Exchange rates, add each foreign currency's rate to the base currency.",
            "Open General Ledger → Waiting to post: entries in a currency with no rate for their month wait there. Press Try again now once the rate is added.",
          ],
        },
        {
          id: "acc-close-period",
          question: "How do I close a period, and reopen it?",
          who: "The Super Admin",
          where: `${ACC} → Ledger → Closed periods`,
          steps: [
            "Press + Close a Period, enter a label (e.g. Q1 2026) and the start and end dates, and press Close period.",
            "To reopen, press Reopen on its row.",
          ],
          result: "While closed, nothing dated in it can be added, changed or deleted.",
        },
        {
          id: "acc-year-end",
          question: "How do I do the year-end close?",
          who: "The Super Admin",
          where: `${GL} → Year-end close`,
          steps: [
            "Choose the year and check the income and expense accounts listed.",
            "Press Close (the year, e.g. Close 2026) and confirm. Reopen (the year) undoes it.",
          ],
          result: "One entry dated 31 December brings income and expenses to zero into Retained earnings, and the year is locked. Reopening reverses it.",
        },
        {
          id: "acc-depreciation",
          question: "How do I bring fixed assets into the books and start depreciation?",
          who: "The Super Admin (to start it)",
          where: `${GL} → Fixed assets`,
          steps: [
            "In Inventory, give each item marked Depreciating its equipment account, cost, purchase date and useful life.",
            "In Fixed assets, choose As at (the month-end before real use) and press Start depreciation.",
            "Later items are brought in with Bring into the books.",
          ],
          result: "An opening entry brings them in, and depreciation posts each month-end after it.",
        },
        {
          id: "acc-convert-history",
          question: "How do I bring older records into the General Ledger (Convert history)?",
          who: "The Super Admin",
          where: `${GL} → Convert history`,
          steps: [
            "1. Map each old category to a ledger account (or Suspense, to decide later).",
            "2. Read the preview: what would post, and any months without an exchange rate.",
            "3. Press Convert history.",
          ],
          notes: ["Only needed if older records should count. Otherwise, post each bank account's opening balance instead."],
        },
      ],
    },
  ],
};
