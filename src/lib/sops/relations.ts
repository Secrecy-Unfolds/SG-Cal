import type { ModuleSops } from "@/lib/sops/types";

// Investor & Government Relations SOPs (0.5.106), as the module stands at
// 0.5.105; the cap table added 0.5.125. Labels are the app's own; keep them
// in step when screens change.

const WHERE = "Sidebar → Governance → Investor & Government Relations";

export const RELATIONS_SOPS: ModuleSops = {
  moduleKey: "relations",
  intro:
    "Investors and government bodies, the people we deal with there, every meeting and follow-up, funding rounds, the cap table, government requests, and what we owe in return. Accounting sees an investor or body only once it's sent there, and then only its name, type and contact line.",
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
            "Even then, Accounting sees only the name, type and contact line. Status, people, notes, meetings, rounds, requests and the cap table stay in this module.",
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
            "Refused while the investor holds anything on the cap table (an entry, or a SAFE or note).",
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
          notes: ["Once the round's shares are on the cap table, its type, currency and pre-money valuation are fixed (the share price came from them)."],
          related: ["rel-round-investors", "rel-cap-table-round"],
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
            "Once the investor's shares from it are on the cap table, Unlink is refused until that cap table entry is undone.",
          ],
          related: ["rel-cap-table-round"],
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
          notes: ["A round with committed or invested investors, or with shares issued on the cap table, can't be deleted: set it Cancelled instead."],
        },
      ],
    },
    {
      // 0.5.125 (item 12): the cap table.
      title: "Cap table",
      sops: [
        {
          id: "rel-cap-table",
          question: "What does the cap table show?",
          who: "View or Edit on Investor & Government Relations",
          where: `${WHERE} → Cap table`,
          steps: [
            "The badge says whether it's Percent-based (each holding as a %) or Share-based (whole shares).",
            "Tiles: holders, what's issued, options granted, and the option pool not granted yet.",
            "Ownership: each holder, what they hold in each class, their % of the issued shares and their % fully diluted (shares, options and the pool together).",
            "Share classes, Funding rounds (each equity round's place on the cap table), Dilution by round (each holder's % after the opening and after every round), SAFEs and convertible notes, and Entries (everything recorded, newest first).",
          ],
          notes: [
            "A holding is never typed in directly: it's the sum of its entries. Only the latest entry can be undone, so the record reads as it happened.",
            "An investor linked to Relations links to its page, and its page shows its stake.",
          ],
          related: ["rel-cap-table-setup", "rel-cap-table-export"],
        },
        {
          id: "rel-cap-table-setup",
          question: "How do I set up the cap table (the opening holdings)?",
          who: "Edit on Investor & Government Relations",
          where: `${WHERE} → Cap table → Record the opening holdings`,
          steps: [
            "Press Record the opening holdings (shown until the cap table has them).",
            "Choose Percent-based (each holder's %) or Share-based (each holder's number of shares).",
            {
              text: "On each line:",
              sub: [
                "Holder: New holder… (type the name and pick Founder, Investor, Employee or Other) or one already on the list.",
                "The class (Ordinary to start) and the % or the number of shares.",
                "+ Add a line for each holder; ✕ removes a line.",
              ],
            },
            "Option pool (optional): its % or shares. As of: the date it's true. Note: e.g. per the commercial register.",
            "Percent-based lines must add up to 100.000% (the line under the form shows the total). Press Record.",
          ],
          result: "The tiles, Ownership and Dilution by round fill in, and the entry buttons appear.",
          notes: ["To start over, Undo the opening entry (it's the latest while nothing else is recorded)."],
          related: ["rel-cap-table-entry", "rel-cap-table-shares"],
        },
        {
          id: "rel-cap-table-holders",
          question: "How do I add or change a holder?",
          who: "Edit on Investor & Government Relations",
          where: `${WHERE} → Cap table → Ownership → + Add a holder`,
          steps: [
            "Press + Add a holder. Pick the kind: Founder, Investor, Employee or Other.",
            "For an investor, pick it in Investor in Relations to link it (its name then comes from Relations, and its funding rounds issue to this holder). Otherwise type the name.",
            "Add notes if useful and press Save. The holder holds nothing until an entry gives them something.",
            "To change one, press Edit under its name (in Ownership, or in the Holding nothing yet line).",
          ],
          notes: [
            "Delete shows only for a holder that holds nothing and has no SAFE or note.",
            "An investor added to the cap table by a funding round gets its holder made and linked automatically.",
          ],
        },
        {
          id: "rel-cap-table-classes",
          question: "How do I add a share class, such as preferred shares?",
          who: "Edit on Investor & Government Relations",
          where: `${WHERE} → Cap table → Share classes → + Add a class`,
          steps: [
            "Press + Add a class and name it, e.g. Series A preferred.",
            "Kind: Ordinary or Preferred. For preferred: the liquidation preference as a multiple of the money paid (1 = the money back first) and whether it's participating (also shares what's left).",
            "Add notes (e.g. voting rights, anti-dilution) and press Save.",
          ],
          notes: ["A class can be deleted only while no shares are in it, and the cap table always keeps at least one class."],
        },
        {
          id: "rel-cap-table-entry",
          question: "How do I record new shares, a transfer, the option pool or options?",
          who: "Edit on Investor & Government Relations",
          where: `${WHERE} → Cap table → the buttons above Ownership`,
          steps: [
            {
              text: "Press the button for what happened:",
              sub: [
                "New shares: who gets them and the class. Percent-based: their % after the issue (everyone else is diluted); share-based: the number of new shares. Amount paid is optional.",
                "Transfer: from, to and the class. Percent-based: the percentage points that change hands; share-based: the number of shares. Price paid is optional.",
                "Option pool: percent-based: the pool not granted as a % after the change (everyone is diluted, or un-diluted if it shrinks); share-based: shares to add (negative takes them off).",
                "Grant options (from the pool to a person), Exercise options (a person's options become shares in a class), Return options (back to the pool).",
              ],
            },
            "Set the date (not in the future, and not before the latest entry) and a note, e.g. the board resolution.",
            "Check the before → after box: each holder whose fully diluted % changes. Press Record.",
          ],
          result: "The entry is added to Entries and every figure on the page updates.",
          notes: [
            "Taking (nearly) all of a holding takes exactly all of it.",
            "An exercise price per share for options needs the cap table share-based.",
            "A funding round's shares are issued from the Funding rounds section instead.",
          ],
          related: ["rel-cap-table-round", "rel-cap-table-undo"],
        },
        {
          id: "rel-cap-table-round",
          question: "How do I put a funding round's shares on the cap table?",
          who: "Edit on Investor & Government Relations",
          where: `${WHERE} → Cap table → Funding rounds → Issue shares…`,
          steps: [
            "First: the round is Equity with its pre-money valuation, and its investors are Invested (their investment from Accounting linked on the round's page).",
            "On the Cap table, the round's row says how many invested investors are waiting for shares. Press Issue shares….",
            "Pick the class the shares go into (e.g. a preferred class), tick the SAFEs and notes that convert with it, and set the date and a note.",
            "Check the price (the pre-money valuation ÷ everything fully diluted before the round), each investor's money and shares, and the before → after box. Press Issue the shares.",
          ],
          result:
            "Each investor gets shares for the money Accounting recorded, at the round's price; the SAFEs and notes ticked convert. The round's page says when its shares were issued.",
          notes: [
            "Investors who become Invested later are issued from the same button at the same price and into the same class. SAFEs and notes convert at the round's first issue only.",
            "Share-based: whole shares, rounded down. Money in a different currency from the round is skipped (the dialog says so).",
            "Once issued, the round's type, currency and pre-money valuation can't change, and an investor's investment can't be unlinked or removed from the round, until the entry is undone.",
            "A round whose first issue came before the switch to shares can't issue more: record the rest as New shares.",
          ],
          related: ["rel-invested", "rel-cap-table-what-if", "rel-cap-table-convertibles"],
        },
        {
          id: "rel-cap-table-what-if",
          question: "How do I see what a round would do to ownership before it closes?",
          who: "View or Edit on Investor & Government Relations",
          where: `${WHERE} → Cap table → Funding rounds → What if…`,
          steps: [
            "Press What if… on a planned or open round.",
            "Amounts: Committed and invested, or Also the pipeline's expected amounts. Tick or untick the SAFEs and notes that would convert.",
            "Read the price, each investor's share of the company after the round, and the before → after box. Press Close.",
          ],
          notes: ["Nothing is saved. It needs the round's pre-money valuation (or an earlier issue's price)."],
        },
        {
          id: "rel-cap-table-convertibles",
          question: "How do I record a SAFE or convertible note?",
          who: "Edit on Investor & Government Relations",
          where: `${WHERE} → Cap table → SAFEs and convertible notes → + Add a SAFE or note`,
          steps: [
            "Press + Add a SAFE or note and pick the holder (add them as a holder first if needed).",
            "Kind: SAFE or Convertible note. The amount and currency, the valuation cap (read as a pre-money cap), the discount %, and for a note the interest % a year (simple).",
            "Signed on, maturity (optional) and notes. Press Save. It shows as Outstanding.",
          ],
          result:
            "When a funding round's shares are issued with it ticked, it converts at the lowest of the round's price, that price less its discount, and its cap ÷ everything fully diluted before the round. A note adds its interest up to the date. It then shows as Converted.",
          notes: [
            "It converts only in a round of the same currency.",
            "Edit and Delete work until it has converted. To keep it on record without it converting, Edit it and tick Cancelled.",
          ],
        },
        {
          id: "rel-cap-table-shares",
          question: "How do I switch the cap table from percentages to shares?",
          who: "Edit on Investor & Government Relations",
          where: `${WHERE} → Cap table → Switch to shares…`,
          steps: [
            "Press Switch to shares… (shown while the cap table is percent-based).",
            "Enter the total number of shares, fully diluted (issued shares, options and the pool together).",
            "Check the In shares box: each holder's shares and %. Press Switch.",
          ],
          result: "Every holding is now whole shares out of that total, each as close to its % as whole shares allow. From then on, entries are typed in shares.",
          notes: [
            "It's recorded as an entry: Undo it while it's the latest to go back to percent-based.",
            "If a holding would be less than one share, enter a larger total.",
          ],
        },
        {
          id: "rel-cap-table-undo",
          question: "How do I correct a mistake on the cap table?",
          who: "Edit on Investor & Government Relations",
          where: `${WHERE} → Cap table → Entries → Undo`,
          steps: [
            "Press Undo on the latest entry (the top row of Entries) and confirm.",
            "To reach an older entry, undo the later ones first, newest to oldest.",
            "Record the correct entries again.",
          ],
          result: "Every holding goes back to what it was before the entry.",
          notes: [
            "Undoing a funding round's issue puts its investors back to waiting for shares and any SAFE or note it converted back to Outstanding.",
            "Undoing the switch to shares makes the cap table percent-based again.",
          ],
        },
        {
          id: "rel-cap-table-export",
          question: "How do I export the cap table?",
          who: "View or Edit on Investor & Government Relations",
          where: "Account menu → Reports → Investor & Government Relations → Cap table",
          steps: [
            "Open Reports and choose Cap table.",
            "CSV contents (for the CSV only): Ownership (one row per holder), Every entry, or Dilution by round.",
            "Press Download PDF for the board pack or an investor's due diligence, or Download CSV for Excel.",
          ],
          result:
            "The PDF (landscape, marked Confidential) has the headline figures, ownership, the share classes, dilution by round, the SAFEs and notes, and every entry.",
          notes: ["Every download is logged (the Super Admin's Data access page shows who downloaded it)."],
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
