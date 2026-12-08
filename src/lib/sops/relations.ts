import type { ModuleSops } from "@/lib/sops/types";

// Investor & Government Relations SOPs (0.5.106), as the module stands at
// 0.5.105. Labels are the app's own; keep them in step when screens change.

const WHERE = "Sidebar → Governance → Investor & Government Relations";

export const RELATIONS_SOPS: ModuleSops = {
  moduleKey: "relations",
  intro:
    "Investors and government bodies, the people we deal with there, every meeting and follow-up, funding rounds, government requests, and what we owe in return. Accounting sees an investor or body only once it's sent there, and then only its name, type and contact line.",
  topics: [
    {
      title: "Getting started",
      sops: [
        {
          id: "rel-access",
          question: "How does someone get access to Investor & Government Relations?",
          who: "The Super Admin gives access.",
          where: "HR → Employees (Module access, or the person's details for their Department)",
          steps: [
            "Members of the Investor & Government Relations Department get the module at Edit automatically. To add someone there, open HR → Employees, open the person's details and set Department to Investor & Government Relations.",
            {
              text: "To give anyone else access, the Super Admin opens HR → Employees and presses Module access on the person's row.",
              sub: ["Pick Investor & Government Relations.", "Choose View (read only) or Edit (add and change), then save."],
            },
            "The person reloads the page; the module then shows in their sidebar.",
          ],
          result: "The module appears in their sidebar under Governance. Admin-level accounts always have it.",
          notes: [
            "View can read everything in the module but not change it. Edit can add, change and delete (deleting one that's in Accounting needs an Admin).",
            "Accounting staff don't get this module through Accounting; it must be given on purpose.",
          ],
        },
        {
          id: "rel-accounting-sees",
          question: "What can Accounting see of our work?",
          who: "Everyone using the module should know this.",
          where: "—",
          steps: [
            "An investor or government body added here is not in Accounting. Accounting staff (even Admins on the Accounting page) don't see it.",
            "It goes to Accounting when: you press Send to Accounting on its page, an investor in a funding round is marked Committed, or a government request is marked Approved with an amount.",
            "Even then, Accounting sees only the name, type and contact line. Status, people, notes, meetings, rounds and requests stay in this module.",
          ],
          notes: [
            "If Accounting deletes an investor or body the team is working on, it only leaves Accounting's list. Everything here stays.",
            "A meeting put on the Calendar is seen there by its attendees, the people above them and Admins, with its title and what it's about (never the notes).",
          ],
          related: ["rel-send-to-accounting"],
        },
      ],
    },
    {
      title: "Investors and government bodies",
      sops: [
        {
          id: "rel-add-investor",
          question: "How do I add an investor?",
          who: "Edit on Investor & Government Relations",
          where: `${WHERE} → Investors`,
          steps: [
            "Open Investors and press + Add investor.",
            {
              text: "Fill in the form:",
              sub: [
                "Name (required). The same name can't be added twice.",
                "Type, e.g. Venture capital, Family office, Angel / individual (pick a suggestion or type your own).",
                "Relationship owner: the person responsible (you, by default).",
                "Status: Prospect, In talks, Active, Dormant or Not pursuing.",
                "Priority: High, Medium or Low.",
                "Website, general email and phone, location, how we met, the date an NDA was signed, and notes, as known.",
              ],
            },
            "Press Save. Its page opens, ready for the people there.",
          ],
          result: "The investor is in the Investors list. It is not in Accounting.",
          related: ["rel-add-people", "rel-import-orgs"],
        },
        {
          id: "rel-add-body",
          question: "How do I add a government body?",
          who: "Edit on Investor & Government Relations",
          where: `${WHERE} → Government bodies`,
          steps: [
            "Open Government bodies and press + Add government body.",
            "Fill in the same form as for an investor. Type is chosen from: Ministry, Authority or agency, Government department, Government fund or bank, Royal family, Other.",
            "Press Save. Its page opens.",
          ],
          result: "The body is in the Government bodies list, not in Accounting.",
          related: ["rel-new-request"],
        },
        {
          id: "rel-import-orgs",
          question: "How do I add many investors or government bodies at once from a spreadsheet?",
          who: "Edit on Investor & Government Relations",
          where: `${WHERE} → Investors (or Government bodies) → Import CSV`,
          steps: [
            "Press Import CSV on the Investors (or Government bodies) list. The Import page opens with that import chosen.",
            "Press Download template. To change existing records instead, press Download current records.",
            {
              text: "Fill the file in Excel, one row per organization:",
              sub: [
                "Name is required. Status uses the app's words (Prospect, In talks, Active, Dormant, Not pursuing); Priority is High, Medium or Low.",
                "Owner is the person's username. Dates are YYYY-MM-DD.",
                "For a government body, Type is one of the list's names (e.g. Authority or agency); blank means Other.",
              ],
            },
            "Save it as CSV UTF-8, choose it under Upload and check, and press Check file.",
            "Read the preview. Fix any problem in the file and check again; tick the warning box if a name looks like an existing one on purpose.",
            "Press Import. Every row is saved, or none if any row has a problem.",
          ],
          result: "The organizations are in the list, not in Accounting.",
          notes: [
            "A name that already exists is that organization, never a second one. To change existing ones, download current records, edit, and import with Update existing records ticked: filled cells replace values, blank cells leave them.",
            "With an ID (from current records) a row can also rename the organization.",
          ],
          related: ["rel-import-people"],
        },
        {
          id: "rel-add-people",
          question: "How do I add the people we deal with at an organization?",
          who: "Edit on Investor & Government Relations",
          where: `${WHERE} → Investors or Government bodies → open the organization`,
          steps: [
            "Open the organization's page and press + Add a person in the People card.",
            "Fill in name (required), title or role, email, phone and notes.",
            "Tick Main contact for the main person (the first person added is the main contact anyway).",
            "Press Save.",
          ],
          result: "The person shows on the organization's page; the main contact (★) also shows in the list.",
          notes: ["Edit or Remove a person from the same card. Marking another person as main moves the star."],
        },
        {
          id: "rel-import-people",
          question: "How do I import contact people from a spreadsheet?",
          who: "Edit on Investor & Government Relations",
          where: `${WHERE} → Investors → Import people`,
          steps: [
            "Make sure every organization in the file is already in the Investors or Government bodies list (import those first).",
            "Press Import people, then Download template.",
            "Fill one row per person: Investor or government body (which list), Organization (its name as in the list), Name, Title or role, Email, Phone, Main contact (yes/no), Notes.",
            "Check file, read the preview, then Import.",
          ],
          result: "The people appear on their organizations' pages.",
          notes: ["A person of the same name at that organization is updated (with Update existing records ticked), never added twice."],
        },
        {
          id: "rel-update-org",
          question: "How do I change an organization's status, priority, owner or details?",
          who: "Edit on Investor & Government Relations",
          where: `${WHERE} → open the organization → Edit`,
          steps: ["Open the organization's page and press Edit.", "Change what's needed and press Save."],
          notes: ["Keep the status current: In talks once there's contact, Active once they've invested or support us, Dormant if contact has stopped."],
        },
        {
          id: "rel-find",
          question: "How do I find an investor or government body?",
          who: "View or Edit on Investor & Government Relations",
          where: `${WHERE} → Investors or Government bodies`,
          steps: [
            "Type in the search box: it matches the name, a person's name or title, the location and how we met.",
            "Click a status chip (e.g. In talks) to see only that status; click it again to clear it.",
            "Use Any priority and Any owner (Mine shows yours) to narrow further.",
          ],
          notes: ["The list shows each one's main contact, last contact and next follow-up."],
        },
        {
          id: "rel-send-to-accounting",
          question: "How do I send an investor or government body to Accounting?",
          who: "Edit on Investor & Government Relations",
          where: `${WHERE} → open the organization → Accounting (in the Profile card)`,
          steps: [
            "Do this only when there's money to record (an investment, a payout, government support).",
            "On the organization's page, under Accounting, press Send to Accounting… and confirm.",
          ],
          result: "Accounting can now record investments or support against it. It sees the name, type and contact line only.",
          notes: ["Committing an investor in a round, or approving a request with an amount, sends it automatically."],
          related: ["rel-accounting-sees"],
        },
        {
          id: "rel-delete-org",
          question: "How do I delete an investor or government body?",
          who: "Edit on Investor & Government Relations; Admin-level if it's in Accounting",
          where: `${WHERE} → open the organization → Delete`,
          steps: [
            "Open the organization's page and press Delete.",
            "Read the confirmation: its people, logged entries, round places, requests and obligations go with it.",
            "Confirm.",
          ],
          notes: [
            "Refused while Accounting has investments or support recorded against it.",
            "Prefer setting the status to Not pursuing over deleting: the history stays.",
          ],
        },
      ],
    },
    {
      title: "Meetings and follow-ups",
      sops: [
        {
          id: "rel-log-contact",
          question: "How do I log a meeting, call, email, visit or documents sent?",
          who: "Edit on Investor & Government Relations",
          where: `${WHERE} → open the organization → Meetings & notes → + Log contact`,
          steps: [
            "Open the organization's page and press + Log contact.",
            {
              text: "Fill in:",
              sub: [
                "What: Meeting, Call, Email, Visit, Documents sent or Note.",
                "Date and time (Muscat), and the length for a meeting, call or visit.",
                "About (required): e.g. First pitch, term sheet questions.",
                "Our side: tick our people (you're ticked already); Their side: tick their people.",
                "Notes: what was discussed, asked for and promised.",
                "Next step and Follow up on (a date), if there is one.",
              ],
            },
            "Press Save.",
          ],
          result: "The entry shows in Meetings & notes, newest first; the list's Last contact updates.",
          related: ["rel-calendar", "rel-follow-up"],
        },
        {
          id: "rel-calendar",
          question: "How do I put a future meeting on the Calendar?",
          who: "Edit on Investor & Government Relations",
          where: "The Log contact form",
          steps: [
            "Log the meeting, call or visit with a future date and time, and tick our side.",
            "Leave Put it on the Calendar for our side ticked (it shows only for a future meeting, call or visit).",
            "Press Save.",
          ],
          result: "A Calendar meeting is made for our side, who are invited by email. It shows as On the Calendar on the entry.",
          notes: [
            "Changing the entry's time or our side later moves the Calendar meeting too.",
            "Deleting the entry keeps the Calendar meeting: delete it on the Calendar if it's cancelled.",
            "The notes never go to the Calendar.",
          ],
        },
        {
          id: "rel-follow-up",
          question: "How do I set a follow-up and mark it done?",
          who: "Edit on Investor & Government Relations",
          where: "The Log contact form; the organization's Meetings & notes; Follow-ups",
          steps: [
            "When logging contact, fill Next step and Follow up on.",
            "On the due day (from 7:00 Muscat) the relationship owner (or, with no owner, whoever logged it) gets a reminder email.",
            "Once it's handled, press Mark done next to it, on the organization's page or under Follow-ups.",
          ],
          notes: ["Reopen undoes Mark done. Changing the follow-up date sends the reminder again on the new date."],
        },
        {
          id: "rel-whats-due",
          question: "Where do I see everything that's due?",
          who: "View or Edit on Investor & Government Relations",
          where: `${WHERE} → Follow-ups (or Relations Dashboard)`,
          steps: [
            "Open Follow-ups: follow-ups from logged contact and obligations we owe, grouped as Overdue, Due today, Next 7 days and Later.",
            "Mine shows the ones you're responsible for; Everyone shows all.",
            "Press Mark done when one is handled.",
          ],
          related: ["rel-dashboard"],
        },
      ],
    },
    {
      title: "Funding rounds",
      sops: [
        {
          id: "rel-new-round",
          question: "How do I create a funding round?",
          who: "Edit on Investor & Government Relations",
          where: `${WHERE} → Funding rounds → + New round`,
          steps: [
            {
              text: "Press + New round and fill in:",
              sub: [
                "Name, e.g. Seed. Type: Equity or Loan.",
                "Target and currency.",
                "For equity: the pre-money valuation and the % of the company offered (optional; the form shows the % the target buys).",
                "Opens on, target close, status (Planned, Open, Closed, Cancelled) and notes.",
              ],
            },
            "Press Save. The round's page opens.",
          ],
          related: ["rel-round-investors"],
        },
        {
          id: "rel-round-investors",
          question: "How do I add investors to a round and move them through the stages?",
          who: "Edit on Investor & Government Relations",
          where: `${WHERE} → Funding rounds → open the round`,
          steps: [
            "Press + Add an investor, search the Investors list, pick one, add an expected amount (optional), and press Add. It starts at Identified.",
            "As things move, change its stage in the Stage dropdown: Contacted, Meeting held, Materials sent, Due diligence, Term sheet.",
            "Use Edit on the row to change the amounts or notes, and to see the stage history.",
          ],
          result: "The tiles and bar show committed against the target, and the pipeline (expected amounts still being worked).",
          notes: ["An investor can be in a round once. Remove takes it out of the round (not out of the Investors list)."],
          related: ["rel-committed", "rel-invested"],
        },
        {
          id: "rel-committed",
          question: "How do I record that an investor committed?",
          who: "Edit on Investor & Government Relations",
          where: "The round's page → Stage dropdown → Committed",
          steps: [
            "Choose Committed in the investor's Stage dropdown.",
            "Enter the committed amount and date (today by default) and press Mark committed.",
          ],
          result: "The investor goes to Accounting (name and type only), and the accountant is emailed to record the money when it arrives.",
          related: ["rel-invested"],
        },
        {
          id: "rel-invested",
          question: "How do I mark an investor as Invested?",
          who: "The accountant records the money; Edit on Investor & Government Relations links it.",
          where: "Accounting → Capital → Investors (the accountant); the round's page (the team)",
          steps: [
            "When the money arrives, the accountant records the investment in Accounting → Capital → Investors (see the Accounting SOP How do I record an investment).",
            "On the round's page, press Link the investment… on the investor's row (shown while it's Committed).",
            "Pick the investment Accounting recorded and press Link and mark Invested.",
          ],
          result: "The investor is Invested, the investment shows on the row, and it counts as received on the dashboard.",
          notes: [
            "If nothing shows to link, Accounting hasn't recorded it yet.",
            "Unlink sends it back to Committed; the investment stays in Accounting. While linked, the stage can't change and it can't be removed.",
          ],
        },
        {
          id: "rel-declined",
          question: "How do I record that an investor declined?",
          who: "Edit on Investor & Government Relations",
          where: "The round's page → Stage dropdown → Declined",
          steps: ["Choose Declined in the investor's Stage dropdown.", "Optionally say why (e.g. too early for them), and press Mark declined."],
          notes: ["The reason shows under the investor's name in the round. Consider setting the investor's status to Not pursuing or Dormant."],
        },
        {
          id: "rel-close-round",
          question: "How do I close or cancel a round?",
          who: "Edit on Investor & Government Relations",
          where: "The round's page → Edit",
          steps: ["Press Edit, set Status to Closed (finished) or Cancelled, and press Save."],
          notes: ["A round with committed or invested investors can't be deleted: set it Cancelled instead."],
        },
      ],
    },
    {
      title: "Government requests",
      sops: [
        {
          id: "rel-new-request",
          question: "How do I create a request to a government body?",
          who: "Edit on Investor & Government Relations",
          where: `${WHERE} → Government requests → + New request (or the body's page → Requests → + New request)`,
          steps: [
            {
              text: "Press + New request and fill in:",
              sub: [
                "The government body (search the list; already set when opened from the body's page).",
                "Kind: Grant or funding, In-kind support, Endorsement or letter, MOU or partnership, Approval or licence, Pilot project, Other.",
                "What's requested (required), their reference, the amount requested and currency (if any), the owner (the relationship owner by default) and notes.",
              ],
            },
            "Press Save. The request's page opens at Preparing.",
          ],
          related: ["rel-request-stages"],
        },
        {
          id: "rel-request-stages",
          question: "How do I move a request through its stages?",
          who: "Edit on Investor & Government Relations",
          where: "The request's page → Stage dropdown",
          steps: [
            "Submitted: enter the date it was submitted.",
            "Under review: once they confirm they're looking at it.",
            "Approved: enter the decision date, the amount approved (leave blank for a letter or licence) and any notes.",
            "Rejected: enter the date and, optionally, why.",
          ],
          result: "Every change is kept in the request's stage history. Approved with an amount sends the body to Accounting and emails the accountant.",
          related: ["rel-request-received", "rel-obligations"],
        },
        {
          id: "rel-request-received",
          question: "How do I mark government support as received?",
          who: "The accountant records it; Edit on Investor & Government Relations links it.",
          where: "Accounting → Capital → Government support (the accountant); the request's page (the team)",
          steps: [
            "When the money arrives, the accountant records the support in Accounting → Capital → Government support.",
            "On the request's page, under Received, press Link the support record… (shown while it's Approved).",
            "Pick the record and press Link and mark Received.",
          ],
          notes: ["Unlink sends it back to Approved; the record stays in Accounting."],
        },
      ],
    },
    {
      title: "What we owe in return",
      sops: [
        {
          id: "rel-obligations",
          question: "How do I record a report, milestone or condition we owe?",
          who: "Edit on Investor & Government Relations",
          where: "The organization's page (or a request's page) → Obligations / Conditions & reporting → + Add",
          steps: [
            {
              text: "Press + Add and fill in:",
              sub: [
                "Kind: Report owed, Milestone or Condition.",
                "Due on (the date), and what's owed (e.g. Quarterly progress report).",
                "For: a request or a funding round, or the relationship in general.",
                "Owner (the relationship owner by default) and details.",
              ],
            },
            "Press Save.",
          ],
          result: "The owner is emailed a week before it's due and on the day (from 7:00 Muscat) until it's marked done. It shows under Follow-ups.",
          notes: ["A new due date is reminded again. Mark done stops the reminders; Reopen restarts them."],
        },
      ],
    },
    {
      title: "Overview",
      sops: [
        {
          id: "rel-dashboard",
          question: "What does the Relations Dashboard show?",
          who: "View or Edit on Investor & Government Relations",
          where: `${WHERE} → Relations Dashboard`,
          steps: [
            "Tiles: investors and government bodies (in talks, active), requests still open, and what's due within a week (and overdue).",
            "Money received through the links (investments linked to rounds, support linked to requests), per currency.",
            "Each round under way with committed against target, the investor pipeline and the requests by stage, what's due, and the latest contact.",
          ],
          notes: ["Every name links to where the work is done."],
        },
        {
          // 0.5.109 (item 11).
          id: "rel-export",
          question: "How do I export the pipeline for the CEO or a board meeting?",
          who: "View or Edit on Investor & Government Relations",
          where: "Account menu → Reports → Investor & Government Relations → Investor & government pipeline",
          steps: [
            "Open Reports and choose Investor & government pipeline.",
            "Rounds: Under way (planned and open), or All rounds.",
            "CSV contents (for the CSV only): Investors in the rounds, Government requests, or All investors and government bodies.",
            "Press Download PDF for the board pack, or Download CSV for Excel.",
          ],
          result:
            "The PDF has the headline figures, each round with its investors (stage, expected, committed, stake, received, owner, next follow-up), the government requests, and what's due in the next 30 days.",
          notes: ["It's confidential: every download is logged (the Super Admin's Data access page shows who downloaded it)."],
        },
      ],
    },
  ],
};
