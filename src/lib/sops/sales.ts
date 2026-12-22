import type { ModuleSops } from "@/lib/sops/types";

// Sales & CRM SOPs (0.5.107), as the module stands at 0.5.106; Customer
// Relations part 1 (customers, prospects and their people) added 0.5.113;
// the imports and the pipeline export 0.5.119; the customer's profile 0.5.120;
// exhibitions and campaigns 0.5.121; partners and their commission 0.5.124.

const SALES = "Sidebar → Commercial → Sales & CRM";

export const SALES_SOPS: ModuleSops = {
  moduleKey: "sales",
  intro:
    "Customers and prospects with the people there, their opportunities, the partners who bring them, and the sales orders for them. An order goes from Draft to Confirmed to Invoiced, and invoicing makes a real customer invoice in Accounting. Accounting sees a customer only once Sales hands it over.",
  topics: [
    {
      title: "Orders",
      sops: [
        {
          id: "sales-roles",
          question: "Who can do what in Sales?",
          who: "Everyone using Sales should know this.",
          where: "—",
          steps: [
            "View on Sales (a Department mapped at View, or a grant): sees customers, their people, orders and the dashboard, read only.",
            "Edit on Sales (the Sales Department has it): also adds and edits customers and prospects, their people, their profile (budget cycle, areas, fleet and needs) and their opportunities, moves opportunities through the pipeline, writes, sends, accepts and rejects quotations, logs meetings, calls and demos with their follow-ups, adds exhibitions and campaigns with their leads and converts those leads, sets up partner agreements and their due-diligence checks, puts partners on deals, ticks that a customer has paid and marks an approved commission paid, sends customers to Accounting, and deletes a prospect.",
            "Approve on Sales (Admin-level has it): also makes a tender's bid / no-bid decision, approves or rejects a partner's due diligence, and approves a partner's commission (or undoes an approval or a payment).",
            "Admin-level: everything, and the only ones who create, edit, confirm, invoice and cancel orders.",
          ],
          notes: ["The Super Admin changes who has View or Edit in Organization (a Department's modules) or on a person (HR → Users → Module access)."],
        },
        {
          id: "sales-new-order",
          question: "How do I create a sales order?",
          who: "Admin-level",
          where: `${SALES} → Sales Orders → New sales order`,
          steps: [
            "Make sure the customer exists (Accounting → Invoices → Customers).",
            "Press New sales order.",
            {
              text: "Fill in:",
              sub: [
                "Customer, order date and currency.",
                "Department (your own is picked).",
                "Lines: description, quantity and unit price; + Add line for more. The total adds up as you go.",
                "Notes.",
              ],
            },
            "Press Create order. The order opens, at Draft.",
          ],
          related: ["sales-confirm-invoice"],
        },
        {
          id: "sales-confirm-invoice",
          question: "How do I confirm an order and invoice it?",
          who: "Admin-level",
          where: `${SALES} → Sales Orders → open the order`,
          steps: [
            "While it's a draft, Edit changes anything.",
            "When the customer agrees, press Confirm order.",
            "When it's time to bill, press Create invoice.",
          ],
          result: "A customer invoice is made in Accounting and linked to the order, which shows as Invoiced with the invoice number. Send and collect it from Accounting → Invoices.",
        },
        {
          id: "sales-cancel",
          question: "How do I cancel an order?",
          who: "Admin-level",
          where: `${SALES} → Sales Orders → open the order → Cancel order`,
          steps: ["Press Cancel order and confirm."],
          notes: ["Only a draft or confirmed order can be cancelled. An invoiced one is handled in Accounting (the invoice)."],
        },
        {
          id: "sales-dashboard",
          question: "What does the Sales Dashboard show?",
          who: "Anyone who can open Sales",
          where: `${SALES} → Sales Dashboard`,
          steps: [
            "Customer relations, first: the open deals and their value, the weighted forecast (value × probability), the win rate over the last 12 months (won ÷ won and lost) and the overdue follow-ups, with how many are due today.",
            "Pipeline by stage: how many opportunities are at each stage, their value and their weighted value. Pipeline → opens the board.",
            "Weighted forecast by expected close: the open deals by the month they're expected to close (this month and the next five), with rows for those past their expected close date, later ones and those with no date.",
            "Deals per owner: each owner's open deals, their value and weighted value, and what they won in the last 12 months.",
            "Overdue follow-ups: the oldest first, with the customer, the next step and whom it's for. Follow-ups → opens the full list.",
            "What to offer and when, from the customers' profiles: budget windows in the next 90 days (when each customer prepares its budget requests), assets due for replacement within 2 years (overdue ones in red), and needs no opportunity answers yet (high priority first).",
            "Partner commission (once there's a partner): what's to approve, what's approved and waiting to be paid, what's expected on open deals and what was paid in the last 12 months, with agreements ending within 60 days and partners waiting for a due-diligence decision. Partners → opens the Partners tab.",
            "Sales orders, below: open orders and their value, orders waiting to be invoiced, invoiced value and this month's; orders by status, the top customers by invoiced value, and the latest orders.",
          ],
          notes: [
            "Totals in different currencies are listed side by side, never added together. The forecast's bars are drawn in OMR (or, with no open deal in OMR, the most used currency).",
            "On hold is paused: it shows in Pipeline by stage but not in the open deals, the forecast or the per-owner figures.",
            "A deal won by accepting a quotation counts at the quotation's value before VAT.",
          ],
        },
      ],
    },
    {
      title: "Customers and prospects",
      sops: [
        {
          id: "sales-customers",
          question: "How do I add a customer or prospect?",
          who: "Edit on Sales, or Admin-level",
          where: `${SALES} → Customers → + New customer`,
          steps: [
            "Press + New customer.",
            "Enter the name, the type (Navy, Coast guard, Port / maritime authority, Other government, Commercial, Partner, Other) and the status (Prospect, Customer, Former customer, Lost).",
            "Add what you know: country, account owner (you, by default), email, phone, contact line, website, address, VAT number and notes.",
            "Press Save. Its page opens, to add the people there.",
          ],
          result: "It's in Sales. Accounting doesn't see it until you send it there, or its first sales order is confirmed.",
          notes: [
            "The list has status chips with counts, a search (name, person, email, country), and Type and Owner filters. The Accounting column says whether Accounting has it yet.",
            "A customer added in Accounting (or by the Customers import) shows here too, as a Customer already in Accounting.",
            "To add many: Import CSV on the Customers list (Account menu → Imports → Customers and prospects).",
          ],
          related: ["sales-people", "sales-to-accounting", "sales-customers-import"],
        },
        {
          id: "sales-people",
          question: "How do I add the people at a customer?",
          who: "Edit on Sales, or Admin-level",
          where: `${SALES} → Customers → open the customer → People → + Add a person`,
          steps: [
            "Press + Add a person.",
            "Enter the name, title or rank, their role in the decision (Decision maker, Influencer, Technical evaluator, User / operator, Procurement, Other), email, phone and notes.",
            "Tick Main contact for the one you deal with most, and press Save.",
          ],
          result: "The main contact has a star and shows in the Customers list.",
          notes: ["The first person added is the main contact. Making someone else main takes it off the previous one.", "Edit or Remove on a person's row changes or removes them."],
        },
        {
          // 0.5.119 (Customer Relations item 7).
          id: "sales-customers-import",
          question: "How do I import customers and prospects from a spreadsheet?",
          who: "Edit on Sales, or Admin-level",
          where: `${SALES} → Customers → Import CSV`,
          steps: [
            "Press Import CSV on the Customers list. The Import page opens with Customers and prospects chosen.",
            "Press Download template. To change existing ones instead, press Download current records.",
            {
              text: "Fill the file in Excel, one row per customer:",
              sub: [
                "Name is required. Type is Navy, Coast guard, Port / maritime authority, Other government, Commercial, Partner or Other (blank means Other). Status is Prospect, Customer, Former customer or Lost (blank means Prospect).",
                "Account owner is the person's username.",
                "Country, Email, Phone, Contact line, Website, Address, VAT number and Notes are as on the form.",
              ],
            },
            "Save it as CSV UTF-8, choose it under Upload and check, and press Check file.",
            "Read the preview. Fix any problem in the file and check again; tick the warning box if a name looks like an existing one on purpose.",
            "Press Import. Every row is saved, or none if any row has a problem.",
          ],
          result: "They're in Sales → Customers, not in Accounting until each one is sent there from its page (or its first sales order is confirmed).",
          notes: [
            "Sales, sales orders and Accounting share one customer list. A name that's already there, in Sales or in Accounting, is that customer, never a second one. To change existing ones, download current records, edit, and import with Update existing records ticked: filled cells replace values, blank cells leave them.",
            "With an ID (from current records) a row can also rename the customer.",
            "Accounting's own Customers import (Accounting → Invoices → Customers → Import CSV, Admin-level) adds straight into Accounting's list.",
          ],
          related: ["sales-people-import", "sales-to-accounting"],
        },
        {
          // 0.5.119 (Customer Relations item 7).
          id: "sales-people-import",
          question: "How do I import the people at customers from a spreadsheet?",
          who: "Edit on Sales, or Admin-level",
          where: `${SALES} → Customers → Import people`,
          steps: [
            "Make sure every customer in the file is already in Sales → Customers (import those first).",
            "Press Import people, then Download template (or Download current records).",
            "Fill one row per person: Customer (its name as in the list), Name, Title or rank, Role in the decision (Decision maker, Influencer, Technical evaluator, User / operator, Procurement or Other; blank means Other), Email, Phone, Main contact (yes/no), Notes.",
            "Check file, read the preview, then Import.",
          ],
          result: "The people appear on their customers' pages; the main contact shows in the Customers list.",
          notes: [
            "A person of the same name at that customer is updated (with Update existing records ticked), never added twice.",
            "The first person added at a customer is the main contact anyway; yes in Main contact moves the star to that person.",
          ],
        },
        {
          id: "sales-to-accounting",
          question: "How do I send a customer to Accounting?",
          who: "Edit on Sales, or Admin-level",
          where: `${SALES} → Customers → open the customer → Accounting → Send to Accounting…`,
          steps: ["Press Send to Accounting… and confirm."],
          result:
            "Accounting can invoice it. It sees only the name, contact line, email, address and VAT number; the status, people and notes stay in Sales. A prospect becomes a customer.",
          notes: ["Confirming the customer's first sales order sends it on its own."],
        },
        {
          id: "sales-customer-delete",
          question: "How do I delete a customer?",
          who: "Edit on Sales, or Admin-level",
          where: `${SALES} → Customers → open the customer → Delete`,
          steps: ["Press Delete and confirm. Its people, opportunities, logged activities, fleet and needs go with it, and for a partner its agreement (it comes off the deals it's on)."],
          notes: [
            "Sales can delete only a customer Accounting doesn't have yet, with no sales orders or invoices. Otherwise there's no Delete here.",
            "A customer with an approved or paid partner commission (on one of its deals, or as the partner) can't be deleted: the commission stays on record.",
            "One already in Accounting is deleted there (Accounting → Invoices → Customers). If Sales keeps anything on it (people, a filled-in profile, its budget cycle, fleet or needs, a partner agreement), that only takes it off Accounting's list, and it stays in Sales.",
          ],
        },
      ],
    },
    {
      // 0.5.120 (Customer Relations item 8).
      title: "The customer's profile: what to offer and when",
      sops: [
        {
          id: "sales-profile-budget",
          question: "How do I record a customer's budget cycle and operating areas?",
          who: "Edit on Sales, or Admin-level",
          where: `${SALES} → Customers → open the customer → Profile: what to offer and when → Budget cycle and areas → Edit`,
          steps: [
            "Press Edit beside Budget cycle and areas.",
            "Choose the months their fiscal year starts, their budget requests are prepared (Budget prepared) and the budget is approved. Leave any you don't know as Not known.",
            "Add Budget notes if useful (e.g. who the requests go to).",
            "Type each sea area, coast or port they operate in under Operating areas and press Enter or Add (commas add several); × removes one.",
            "Press Save.",
          ],
          result:
            "The card shows the months, the next budget window (the preparation month) and how many days away it is, and the areas as tags.",
          notes: [
            "With Budget prepared set and an account owner, the owner is emailed 8 weeks before that month every year, once, to get our offer in. Without an owner no one is emailed.",
            "The Sales Dashboard lists the window in the 90 days before it and while it's under way.",
          ],
          related: ["sales-offer-agenda"],
        },
        {
          id: "sales-profile-assets",
          question: "How do I record a customer's fleet and assets?",
          who: "Edit on Sales, or Admin-level",
          where: `${SALES} → Customers → open the customer → Profile: what to offer and when → Fleet and assets → + Add an asset`,
          steps: [
            "Press + Add an asset.",
            "Choose the type (Patrol boat, Interceptor, RHIB, Radar / sensor, Other) and enter how many and the class or model.",
            "Enter the maker, and tick Ours if we supplied it.",
            "Enter the year it went into service and the year it's due for replacement, if known, and any notes. Press Save.",
          ],
          result: "It's in the Fleet and assets table. A replacement year already past shows as overdue (red); one within 2 years as soon (amber).",
          notes: [
            "Edit or Remove on its row changes or removes it.",
            "Assets due for replacement within 2 years are listed on the Sales Dashboard.",
          ],
          related: ["sales-offer-agenda"],
        },
        {
          id: "sales-profile-needs",
          question: "How do I record a customer's mission needs?",
          who: "Edit on Sales, or Admin-level",
          where: `${SALES} → Customers → open the customer → Profile: what to offer and when → Mission needs → + Add a need`,
          steps: [
            "Press + Add a need.",
            "Say what they need (e.g. coastal surveillance at night) and choose the priority (High, Medium, Low).",
            "Under Answered by, choose the customer's opportunity that answers it, or leave No opportunity yet.",
            "Add notes if useful and press Save.",
          ],
          result:
            "Needs are listed high priority first. One with no opportunity, or whose opportunity was lost, is marked \"to chase\" and shows on the Sales Dashboard.",
          notes: ["Edit or Remove on a need changes or removes it. Link it to the opportunity once there is one."],
          related: ["sales-offer-agenda", "sales-opportunity-new"],
        },
        {
          id: "sales-offer-agenda",
          question: "Where do I see what to offer each customer, and when?",
          who: "Anyone who can open Sales",
          where: `${SALES} → Sales Dashboard → What to offer and when`,
          steps: [
            "Budget windows, next 90 days: customers whose budget requests are prepared soon (or now), with the owner and when it's approved.",
            "Due for replacement, 2 years: assets whose replacement year is within two years or already past.",
            "Needs nothing answers: needs with no opportunity, or a lost one, high priority first.",
            "Click a customer to open its page and its profile.",
          ],
          notes: ["The account owner is also emailed 8 weeks before each customer's budget preparation month."],
        },
      ],
    },
    {
      // 0.5.124 (Customer Relations item 11).
      title: "Partners and commission",
      sops: [
        {
          id: "sales-partner-agreement",
          question: "How do I set up a partner's agreement?",
          who: "Edit on Sales, or Admin-level",
          where: `${SALES} → Customers → open the partner → Partner agreement → + Set up the agreement`,
          steps: [
            "Make sure the partner is in Customers with the type Partner (+ New customer, or Edit to change the type).",
            "On its page, press + Set up the agreement under Partner agreement.",
            {
              text: "Fill in:",
              sub: [
                "Kind of partner: Commission agent (represents us and earns a commission on the deals it brings) or Referral partner (passes us a lead for a finder's fee).",
                "Territory: each country it covers, as written in customers' Country; press Enter or Add (commas add several).",
                "Customer types it covers (none ticked means any), and Exclusive in its territory if it is.",
                "Usual commission: a % of the deal's value (before VAT), or a Fixed fee and its currency. This is the starting point on each deal.",
                "Starts and Ends, the Agency registration no. (the Oman commercial agency one, if registered) and notes.",
              ],
            },
            "Press Save.",
          ],
          result:
            "The card shows the agreement with its kind, Due diligence pending, Exclusive, and Ends in N days (amber) when it ends within 60 days or Ended (red) once it has.",
          notes: [
            "It can't go on deals until its due diligence is approved.",
            "With an end date and an account owner, the owner is emailed 60 days before it ends, once. Once ended, the partner can't be put on new deals; deals it's already on keep it.",
            "Edit changes it. Remove deletes the agreement and its due diligence, and takes the partner off the deals it's on. There's no Remove once one of its commissions is approved or paid.",
            "While it has an agreement, the customer's type stays Partner.",
          ],
          related: ["sales-partner-due-diligence", "sales-deal-partner"],
        },
        {
          id: "sales-partner-due-diligence",
          question: "How is a partner's due diligence done and approved?",
          who: "Edit on Sales ticks the checks; Approve on Sales (Admin-level by default) decides",
          where: `${SALES} → Customers → open the partner → Partner agreement → Due diligence`,
          steps: [
            "Press Edit checks and tick each check once it's done: Background check done (the company, its owners and its reputation), No links to government officials (or any link declared and cleared), Anti-bribery clause signed.",
            "Write in Notes what was checked, by whom and where the evidence is kept. Press Save.",
            "Someone who can approve in Sales presses Decide…, chooses Approve (only possible with all three ticked) or Reject (with the reason), and confirms.",
          ],
          result: "Approved: the partner can be put on deals. Rejected: it can't. Who decided, when and why are shown under the checks.",
          notes: [
            "Unticking a check of an approved partner sends it back to pending; it has to be approved again before it goes on new deals.",
            "Change decision… changes it later. Deals it's already on keep it either way.",
          ],
          related: ["sales-partner-agreement"],
        },
        {
          id: "sales-deal-partner",
          question: "How do I put a partner on a deal?",
          who: "Edit on Sales, or Admin-level",
          where: `${SALES} → open the opportunity → Partners and commission → + Add a partner`,
          steps: [
            "Press + Add a partner.",
            "Choose the partner. Only partners with approved due diligence and an agreement that hasn't ended can be chosen; the others show why not.",
            "The terms come from its agreement; change them for this deal if needed (a % of the deal's value before VAT, or a fixed fee and its currency). The form shows what a % comes to.",
            "Add notes if useful (e.g. what it did) and press Add partner.",
          ],
          result:
            "The partner is listed with its commission: Expected while the deal is open, Earned once it's Won (Due once the customer has paid), Approved, to pay, then Paid. A lost deal owes it nothing.",
          notes: [
            "A warning shows when the customer's country isn't in its territory or the customer's type isn't one it covers. It can still be added.",
            "A % follows the deal's value until it's approved. Accepting a quotation sets the value to the quotation's total before VAT.",
            "Edit or Remove on its row changes the terms or takes it off the deal, until its commission is approved.",
            "A lost deal can't take a new partner. A deal can have more than one partner, each once.",
          ],
          related: ["sales-commission-approve", "sales-partner-agreement"],
        },
        {
          id: "sales-commission-approve",
          question: "How is a partner's commission approved and marked paid?",
          who: "Approve on Sales (Admin-level by default) approves; Edit on Sales marks it paid",
          where: `${SALES} → Partners → Commission → To approve (or on the deal's page, Partners and commission)`,
          steps: [
            "When the customer has paid us, press Customer paid on its row and confirm (optional; it shows the commission as Due).",
            "Someone who can approve in Sales presses Approve and confirms. The amount is fixed from then on, even if the deal's value changes.",
            "Accounting pays the partner the usual way. Then press Mark paid…, enter the date it was paid and the reference (bank transfer or cheque no.), and press Mark paid.",
          ],
          result: "The commission shows as Paid with the date, the reference and who recorded it.",
          notes: [
            "Only a Won deal's commission can be approved, and only once it comes to more than 0.",
            "This doesn't post anything to Accounting's books: Accounting records the payment itself.",
            "Undo approval (Approve on Sales) takes an approval back to Earned; Undo payment takes a payment back to Approved, to pay. Use them only for mistakes.",
          ],
          related: ["sales-partners-list"],
        },
        {
          id: "sales-partners-list",
          question: "Where do I see all partners and what they're owed?",
          who: "Anyone who can open Sales",
          where: `${SALES} → Partners`,
          steps: [
            "The figures at the top: To approve, Approved, to pay, Expected (on open deals, if won) and Paid in the last 12 months.",
            "Partners: each partner with its kind, territory, usual commission, when its agreement ends, its due diligence, its deals (open and in all), what it's owed and what it was paid in 12 months. Customers of type Partner without an agreement are listed too.",
            "Commission: every partner on every deal, with To approve, To pay, Expected, Paid and All. Approve and Mark paid… are on each row for those who may.",
          ],
          notes: ["Totals in different currencies are listed side by side, never added together."],
          related: ["sales-commission-export"],
        },
        {
          id: "sales-commission-export",
          question: "How do I export partner commission?",
          who: "Anyone who can open Sales",
          where: `${SALES} → Partners → Export →, or Account menu → Reports → Sales → Partner commission`,
          steps: [
            "Press Export → on Partners. Reports opens with Partner commission chosen.",
            "Paid commission: Paid in the last 12 months, All (however long ago), or Leave it out.",
            "CSV contents (for the CSV only): Commissions, or Partners and their agreements.",
            "Press Download PDF or Download CSV.",
          ],
          result:
            "The PDF has the headline figures, then what's to approve, what's approved and waiting to be paid, what's expected on open deals, what was paid, and every partner with its territory, usual commission, end date, due diligence and owner.",
          notes: ["It's confidential: every download is logged (the Super Admin's Data access page shows who downloaded it)."],
        },
      ],
    },
    {
      // 0.5.121 (Customer Relations item 10).
      title: "Exhibitions and campaigns",
      sops: [
        {
          id: "sales-event-new",
          question: "How do I add an exhibition, conference or campaign?",
          who: "Edit on Sales, or Admin-level",
          where: `${SALES} → Events → + New event`,
          steps: [
            "Press + New event.",
            "Enter the name and choose the kind (Exhibition, Conference, Demo day, Campaign).",
            "Choose when it Starts and Ends, and enter Where, the Cost and its currency (stand, travel, materials), the Owner and the Goal.",
            "Tick Our team going (search to find people).",
            "Leave Put it on the Calendar for the team ticked to give them a Calendar meeting.",
            "Add notes if useful and press Save. The event's page opens.",
          ],
          result:
            "It's in the Events list. With a team chosen and the event not over, the team gets a Calendar meeting from 09:00 on the first day to 17:00 on the last, and an email invitation.",
          notes: [
            "Edit on its page changes it; the Calendar meeting follows the new dates, name and team.",
            "Delete removes the event and its leads. Customers, people and opportunities made from its leads stay, and so does the Calendar meeting (delete it there if it's cancelled).",
          ],
          related: ["sales-lead-add", "sales-event-results"],
        },
        {
          id: "sales-lead-add",
          question: "How do I add a lead met at an event?",
          who: "Edit on Sales, or Admin-level",
          where: `${SALES} → Events → open the event → Leads → + Add a lead`,
          steps: [
            "Press + Add a lead.",
            "Enter the person's name (the only thing needed), their organization, title or rank, email and phone.",
            "Choose the Owner who follows it up (you, by default), and say what they're Interested in.",
            "Add notes if useful and press Save.",
          ],
          result: "The lead is listed as New.",
          notes: ["Edit or Remove on a lead changes or removes it."],
          related: ["sales-lead-import", "sales-lead-follow-up", "sales-lead-convert"],
        },
        {
          id: "sales-lead-import",
          question: "How do I import leads from a spreadsheet or a badge-scanner file?",
          who: "Edit on Sales, or Admin-level",
          where: `${SALES} → Events → open the event → Import leads (or Account menu → Imports → Event leads)`,
          steps: [
            "Make sure the event is in Sales → Events.",
            "Press Import leads, then Download template (or Download current records to change existing ones).",
            "Fill one row per person: Event (its name as in Events), Name, Organization, Title or rank, Email, Phone, Interested in, Owner (a username; blank means you), Notes.",
            "Save it as CSV UTF-8, choose it under Upload and check, press Check file, read the preview, then Import.",
          ],
          result: "The people are the event's leads, each New.",
          notes: [
            "The same name and organization at that event is that lead, never a second one; tick Update existing records to change it.",
            "The Event must match exactly one event's name.",
          ],
        },
        {
          id: "sales-lead-follow-up",
          question: "How do I follow up a lead?",
          who: "Edit on Sales, or Admin-level",
          where: `${SALES} → Events → open the event → Leads`,
          steps: [
            "Get in touch with them.",
            "Press Mark contacted on the lead. If it isn't worth pursuing, press Discard; Back to New undoes either.",
            "When there's real interest, Convert… it (see the next question).",
          ],
          notes: [
            "Each lead should be followed up within a week of the event ending (the date is shown above the list). After that a New lead shows \"follow-up overdue\", and its owner gets one email listing their leads from that event still New.",
          ],
          related: ["sales-lead-convert"],
        },
        {
          id: "sales-lead-convert",
          question: "How do I turn a lead into a customer?",
          who: "Edit on Sales, or Admin-level",
          where: `${SALES} → Events → open the event → Leads → Convert… on the lead`,
          steps: [
            "Press Convert… on the lead.",
            "Choose A new prospect (its name starts as the lead's organization; choose the type and country) or An existing customer (picked for you when the organization's name matches one).",
            "Leave Add … as a person there ticked to add them with their title, email, phone and notes.",
            "Tick Also start an opportunity to start one at Identified, with source Exhibition and linked to the event; enter its name, an estimated value and the currency.",
            "Press Convert.",
          ],
          result:
            "The lead is Converted, with links to the customer and the opportunity. A new prospect stays out of Accounting until it's sent there. The opportunity's page says which event it came from.",
          notes: [
            "It's all or nothing: if anything is refused (e.g. a customer of that name already exists), nothing is made; choose the existing customer instead.",
            "A converted lead can't go back; remove it if it was a mistake (what was made from it stays).",
          ],
        },
        {
          id: "sales-event-results",
          question: "What do the Events list and an event's page show?",
          who: "Anyone who can open Sales",
          where: `${SALES} → Events, and an event's page`,
          steps: [
            "The list: every event with its kind and place, its dates (On now while it runs), its leads (converted, and how many are still New), the opportunities it brought and their open value, what was won, and the cost per lead. Chips show All, Upcoming and on now, or Past.",
            "An event's page: its dates, place, owner and team; tiles for leads (and how many aren't followed up), converted (and contacted), opportunities (and their open value), won (and its value) and the cost per lead; its goal and notes; and its leads.",
          ],
          notes: ["Values in different currencies are listed side by side, never added together. The cost per lead is the cost divided by all its leads."],
        },
      ],
    },
    {
      title: "The pipeline",
      sops: [
        {
          id: "sales-opportunity-new",
          question: "How do I add an opportunity?",
          who: "Edit on Sales, or Admin-level",
          where: `${SALES} → Pipeline → + New opportunity, or a customer's page → Opportunities → + New opportunity`,
          steps: [
            "Press + New opportunity. From the Pipeline, choose the customer; from a customer's page it's already set.",
            "Enter the name and what we're offering.",
            "Choose the stage (Identified, Qualified, Proposal / Tender, Negotiation, Won, Lost, On hold). The probability follows the stage (10, 25, 50, 75, 100, 0) until you type your own.",
            "Enter the value and currency, the expected close date, the owner (you, by default) and where it came from (Direct, Tender, Referral, Exhibition, Partner, Other).",
            "Press Save.",
          ],
          notes: [
            "A Lost opportunity needs the reason it was lost.",
            "Click an opportunity's name to open its page; Edit is there, and Delete is in that dialog (to keep it on record, move it to Lost instead).",
            "One with an approved or paid partner commission can't be deleted.",
          ],
          related: ["sales-opportunity-move", "sales-pipeline"],
        },
        {
          id: "sales-opportunity-move",
          question: "How do I move an opportunity to the next stage?",
          who: "Edit on Sales, or Admin-level",
          where: `${SALES} → Pipeline → Board → Move to… on its card, or Move to… on the opportunity's page`,
          steps: [
            "Pick the new stage in Move to… on the card. The probability takes that stage's figure (On hold keeps the current one).",
            "For Lost, say why it was lost and press Mark as lost.",
          ],
          result:
            "Won and Lost are dated today and leave the board (they're in the List). Won makes a prospect a Customer here; Accounting still gets it only when it's sent there or its first sales order is confirmed.",
          notes: [
            "Moving a Won or Lost opportunity back to an open stage (in its Edit dialog) clears that date.",
            "A Won deal with an approved or paid partner commission can't be moved off Won until that's undone (Partners and commission → Undo).",
            "A partner on the deal earns its commission when the deal is Won; on Lost it's owed nothing.",
          ],
        },
        {
          id: "sales-pipeline",
          question: "What do the Pipeline's board and list show?",
          who: "Anyone who can open Sales",
          where: `${SALES} → Pipeline`,
          steps: [
            "Board: a column per open stage and On hold, each with how many, the total value and the weighted value (value × probability) per currency.",
            "List: every opportunity, with Open, Won, Lost and All chips, its stage, value, probability, close date (or when it was won or lost), owner and where it came from.",
            "Search by name, customer or what's offered, and filter by owner (Mine for yours), in both.",
          ],
          notes: [
            "Totals in different currencies are listed side by side, never added together.",
            "A tender's card also shows when it's due and the bid decision.",
          ],
          related: ["sales-pipeline-export"],
        },
        {
          // 0.5.119 (Customer Relations item 7).
          id: "sales-pipeline-export",
          question: "How do I export the pipeline for the CEO or a board meeting?",
          who: "Anyone who can open Sales",
          where: `${SALES} → Pipeline → Export →, or Account menu → Reports → Sales → Sales pipeline`,
          steps: [
            "Press Export → on the Pipeline. Reports opens with Sales pipeline chosen.",
            "Won and lost: Closed in the last 12 months, All (however long ago), or Leave them out.",
            "CSV contents (for the CSV only): Opportunities, All customers and prospects, or Open follow-ups.",
            "Press Download PDF for the board pack, or Download CSV for Excel.",
          ],
          result:
            "The PDF has the headline figures (open deals, the weighted forecast, the win rate and what was won over 12 months, on hold, customers and prospects, follow-ups due), the pipeline by stage, the weighted forecast by expected close and the deals per owner, then every open opportunity (value, probability, weighted, expected close, tender due, owner), those on hold, the won and lost, and the follow-ups due in the next 30 days.",
          notes: [
            "The figures are worked out the same way as the Sales Dashboard's, so the two agree. Currencies are listed side by side, never added together.",
            "It's confidential: every download is logged (the Super Admin's Data access page shows who downloaded it).",
          ],
        },
        {
          id: "sales-opportunity-page",
          question: "What's on an opportunity's page?",
          who: "Anyone who can open Sales",
          where: `${SALES} → Pipeline (or a customer's Opportunities) → click the opportunity's name`,
          steps: [
            "The stage, value, probability and weighted value at the top, with Move to… and Edit (Edit on Sales).",
            "Details: the customer, where it came from, the expected close (or when it was won or lost), the owner, what we're offering and notes.",
            "Tender: its details and the bid / no-bid decision (see the tender SOPs).",
            "Quotations: every version, with its status, total, PDF and what can be done to it (see the quotation SOPs).",
            "Partners and commission: the agents and referral partners on the deal, what each is owed and where it stands (see the partner SOPs).",
            "Activities about it: the meetings, calls and demos logged on the customer about this opportunity.",
          ],
        },
        {
          id: "sales-tender-details",
          question: "How do I record a tender's details?",
          who: "Edit on Sales, or Admin-level",
          where: `${SALES} → open the opportunity → Tender → + Add tender details (or Edit details)`,
          steps: [
            "Enter the tender reference and who issues it (e.g. Tender Board (Esnad), Ministry of Defence tender board).",
            "Enter the submission deadline (date and Muscat time) and, if there is one, the date questions are due by.",
            "Tick A bid bond is required and enter its amount and currency, if so. Add notes (a local agent, samples, a site visit).",
            "Press Save.",
          ],
          result:
            "The opportunity's owner (else the customer's owner, else whoever made it) is emailed a week before the submission deadline and on the day, until it's decided No bid or closed. A new deadline is reminded again.",
          notes: ["An opportunity that came from a tender shows the Tender card anyway; any other can get one with + Add tender details."],
        },
        {
          id: "sales-bid-decision",
          question: "How do I decide whether to bid on a tender?",
          who: "Approve on Sales (Admin-level by default)",
          where: `${SALES} → open the opportunity → Tender → Decide…`,
          steps: [
            "Score each from 1 (poor for us) to 5 (good for us): Capability fit, Competition, Cost to bid, Strategic value.",
            "Read the total out of 20 and what it suggests (15 or more: strong case to bid; 11 to 14: discuss it; 10 or less: consider no bid). It's only a guide.",
            "Choose Bid or No bid (all four scored), or Not decided. For No bid, say why.",
            "Press Save decision.",
          ],
          result: "The decision, score, who made it and when show on the Tender card. No bid closes the opportunity as Lost (\"No bid: …\") and stops the deadline reminders.",
          notes: ["Change decision… on the card decides again."],
        },
        {
          id: "sales-quote-new",
          question: "How do I write a quotation?",
          who: "Edit on Sales, or Admin-level",
          where: `${SALES} → open the opportunity → Quotations → + New quotation (or + New version)`,
          steps: [
            "Press + New quotation. A new version starts from the latest one's lines and terms.",
            "Check the date, valid until (30 days on, by default) and currency.",
            "Add the lines: description, quantity, unit price, discount % and VAT (Standard 5%, Zero-rated, Exempt, Outside scope). The amounts and totals update as you type.",
            "Write the terms and notes the customer should see (payment, delivery, warranty).",
            "Press Save as draft. PDF on its row opens it to check or send.",
          ],
          result: "It's numbered QT-<opportunity>-<version>, as a Draft. Edit or Delete on its row while it's a draft.",
          notes: ["Discounts come off before VAT. Each line's amounts are to the currency's decimals (3 for OMR)."],
          related: ["sales-quote-send"],
        },
        {
          id: "sales-quote-send",
          question: "How do I send a quotation and record the customer's answer?",
          who: "Edit on Sales, or Admin-level",
          where: `${SALES} → open the opportunity → Quotations`,
          steps: [
            "Press PDF and send the file to the customer (email it from your own mailbox).",
            "Press Mark sent and confirm. It can't be changed after this; any older open version becomes Superseded.",
            "When the customer accepts, press Accept and confirm. When they turn it down, press Reject and say why (optional).",
          ],
          result:
            "Accept makes a draft sales order with its lines at their net unit prices (for Admin-level to confirm and invoice), marks the opportunity Won with its value set to the quotation's total before VAT, and sends the customer to Accounting. Reject leaves the opportunity open: make a new version, or move it to Lost.",
          notes: [
            "A sent quotation past its valid-until date shows Expired and can't be accepted: make a new version with a new date.",
            "Only one quotation per opportunity can be accepted; after that, no new versions.",
            "The sales order has no discount or VAT columns: VAT is set when the order is invoiced.",
          ],
        },
      ],
    },
    {
      title: "Activities and follow-ups",
      sops: [
        {
          id: "sales-activity-log",
          question: "How do I log a meeting, call, demo or visit with a customer?",
          who: "Edit on Sales, or Admin-level",
          where: `${SALES} → Customers → open the customer → Activities → + Log contact`,
          steps: [
            "Press + Log contact.",
            "Choose what it was (Meeting, Call, Email, Demo, Site visit, Exhibition, Note), the date and time, and for a meeting, call, demo or site visit its length.",
            "Say what it was about, and choose the opportunity it was about, if any.",
            "Tick who took part: our side (you, by default) and their side (the customer's people).",
            "Write the notes, the next step and, if it needs one, a follow-up date.",
            "For a future meeting, call, demo or site visit, leave Put it on the Calendar for our side ticked to invite them.",
            "Press Save.",
          ],
          result: "It's on the customer's Activities, newest first. A follow-up shows under Sales → Follow-ups until marked done.",
          notes: [
            "The follow-up is for the opportunity's owner, else the customer's owner, else whoever logged it. They're emailed on the morning it's due (from 7:00).",
            "Changing the time or our side here updates the Calendar meeting too. Deleting the entry leaves the Calendar meeting: delete it there if it's cancelled.",
            "Edit or Delete on an entry changes or removes it.",
          ],
          related: ["sales-follow-ups"],
        },
        {
          id: "sales-follow-ups",
          question: "Where do I see and close my customer follow-ups?",
          who: "Anyone who can open Sales; marking done needs Edit on Sales",
          where: `${SALES} → Follow-ups`,
          steps: [
            "Mine shows the follow-ups that are yours; Everyone's shows them all, soonest first, with Overdue, Due today or Next 7 days.",
            "Each shows the customer (and opportunity), the next step and who it's for.",
            "Once it's handled, press Mark done.",
          ],
          notes: ["On a customer's page, Mark done and Reopen are on the entry itself."],
        },
      ],
    },
  ],
};
