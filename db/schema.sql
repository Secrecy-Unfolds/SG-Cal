CREATE TABLE IF NOT EXISTS users (
  id SERIAL PRIMARY KEY,
  username TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  email TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'user',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE users ADD COLUMN IF NOT EXISTS role TEXT NOT NULL DEFAULT 'user';

-- Profile page fields: display name, phone, and an optional avatar.
ALTER TABLE users ADD COLUMN IF NOT EXISTS name TEXT NOT NULL DEFAULT '';
ALTER TABLE users ADD COLUMN IF NOT EXISTS phone TEXT NOT NULL DEFAULT '';
-- 0.2.9: set when a Super Admin resets someone's password; cleared once they
-- choose their own. While set, the session is locked to the change-password
-- page (src/middleware.ts) — see src/lib/session.ts's `mcp` claim.
ALTER TABLE users ADD COLUMN IF NOT EXISTS must_change_password BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE users ADD COLUMN IF NOT EXISTS picture_url TEXT;
-- 0.5.37: every login token carries the version it was signed with;
-- getSession() (lib/auth.ts) refuses a token whose version is out of date. A
-- password change or a Super Admin reset raises it, signing out the
-- account's other open sessions at once instead of at the next midnight.
ALTER TABLE users ADD COLUMN IF NOT EXISTS session_version INTEGER NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS events (
  id SERIAL PRIMARY KEY,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  type TEXT NOT NULL DEFAULT 'meeting',
  is_tentative BOOLEAN NOT NULL DEFAULT false,
  start_at TIMESTAMPTZ NOT NULL,
  end_at TIMESTAMPTZ,
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  start_reminder_sent_at TIMESTAMPTZ,
  end_reminder_sent_at TIMESTAMPTZ,
  assignee_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'backlog'
);

-- Safe to re-run: adds these columns to a database created before they existed.
ALTER TABLE events ADD COLUMN IF NOT EXISTS type TEXT NOT NULL DEFAULT 'meeting';
ALTER TABLE events ADD COLUMN IF NOT EXISTS start_reminder_sent_at TIMESTAMPTZ;
ALTER TABLE events ADD COLUMN IF NOT EXISTS end_reminder_sent_at TIMESTAMPTZ;
ALTER TABLE events ADD COLUMN IF NOT EXISTS is_tentative BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE events ADD COLUMN IF NOT EXISTS assignee_id INTEGER REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE events ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'backlog';

CREATE INDEX IF NOT EXISTS events_start_at_idx ON events (start_at);
CREATE INDEX IF NOT EXISTS events_type_idx ON events (type);
CREATE INDEX IF NOT EXISTS events_assignee_id_idx ON events (assignee_id);
CREATE INDEX IF NOT EXISTS events_status_idx ON events (status);
-- 0.4.70: the "save key" a new-event form sends with every save attempt, so
-- a retry (after a timeout, a dropped connection, a double click) updates the
-- same event instead of creating a second one. NULL for events not created
-- through that form (plan steps, rows from before 0.4.70).
ALTER TABLE events ADD COLUMN IF NOT EXISTS client_key TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS events_client_key_idx ON events (client_key) WHERE client_key IS NOT NULL;

-- Meeting attendees (meetings only — tasks keep their existing single
-- assignee model). The creator is always inserted here too, so recipient
-- resolution (who gets emailed) never has to special-case them separately.
CREATE TABLE IF NOT EXISTS event_attendees (
  event_id INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  PRIMARY KEY (event_id, user_id)
);

CREATE INDEX IF NOT EXISTS event_attendees_user_id_idx ON event_attendees (user_id);

-- Procurement planning: a product to be purchased, with several possible
-- vendors compared against each other, one of which can be marked preferred.
CREATE TABLE IF NOT EXISTS procurement_products (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  picture_url TEXT,
  description TEXT NOT NULL DEFAULT '',
  required_for TEXT NOT NULL DEFAULT '',
  required_by DATE,
  quantity_needed INTEGER NOT NULL DEFAULT 1,
  quantity_unit TEXT NOT NULL DEFAULT 'pcs',
  customs_notes TEXT NOT NULL DEFAULT '',
  unit_price NUMERIC(13, 3),
  shipping_cost NUMERIC(13, 3),
  customs_cost NUMERIC(13, 3),
  currency TEXT NOT NULL DEFAULT 'OMR',
  purchase_date_expected DATE,
  expected_arrival DATE,
  status TEXT NOT NULL DEFAULT 'planning',
  preferred_vendor_id INTEGER,
  preference_remarks TEXT NOT NULL DEFAULT '',
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS procurement_products_status_idx ON procurement_products (status);

-- Capital needed is now computed (unit price * quantity + shipping + customs
-- cost) rather than typed in directly, so it's derived at display/email time
-- instead of stored. Migrate a database created before this change existed.
DO $$ BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'procurement_products' AND column_name = 'customs'
  ) THEN
    ALTER TABLE procurement_products RENAME COLUMN customs TO customs_notes;
  END IF;
END $$;
ALTER TABLE procurement_products ADD COLUMN IF NOT EXISTS customs_notes TEXT NOT NULL DEFAULT '';
ALTER TABLE procurement_products ADD COLUMN IF NOT EXISTS unit_price NUMERIC(13, 3);
ALTER TABLE procurement_products ADD COLUMN IF NOT EXISTS shipping_cost NUMERIC(13, 3);
ALTER TABLE procurement_products ADD COLUMN IF NOT EXISTS customs_cost NUMERIC(13, 3);
-- v2.1: per-product opt-out from the product/vendor-change emails every
-- Admin-level account otherwise gets on every create/update/delete —
-- narrowly scoped to Procurement Planning's own CRUD notifications, not
-- the downstream PO-received Inventory/Accounting auto-postings (a
-- separate module's notification path).
ALTER TABLE procurement_products ADD COLUMN IF NOT EXISTS notifications_muted BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE procurement_products DROP COLUMN IF EXISTS capital_needed;

-- Vendors are many-to-many with products: the same vendor can now supply
-- more than one product, so vendor identity (name/country/niche) is split
-- from each product's offering (pricing/terms/rating/delivery/warranty).
-- No deployment of this app has any procurement products/vendors yet, so an
-- old-shaped table (detected by its now-removed product_id column) is just
-- dropped and recreated rather than migrated row-by-row.
DO $$ BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'procurement_vendors' AND column_name = 'product_id'
  ) THEN
    DROP TABLE procurement_vendors CASCADE;
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS procurement_vendors (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  country TEXT NOT NULL DEFAULT '',
  niche TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- v2 Procurement workflow Phase 1: contact fields — confirmed 2026-09-15,
-- `email` primary, `phone`/`alternate_email` optional. A prerequisite for
-- Phase 2's RFQ email step, and a real gap on its own (no way to actually
-- contact a vendor from inside the app before this).
ALTER TABLE procurement_vendors ADD COLUMN IF NOT EXISTS email TEXT NOT NULL DEFAULT '';
ALTER TABLE procurement_vendors ADD COLUMN IF NOT EXISTS phone TEXT NOT NULL DEFAULT '';
ALTER TABLE procurement_vendors ADD COLUMN IF NOT EXISTS alternate_email TEXT NOT NULL DEFAULT '';

-- 0.2.8: vendor website + a documents section (company profile, product
-- catalogue, price list, ...). Files live in Vercel Blob; one row per file,
-- no versioning (upload again / delete the old one). ON DELETE CASCADE from
-- the vendor — lib/procurement.ts's deleteVendor also removes the blobs.
ALTER TABLE procurement_vendors ADD COLUMN IF NOT EXISTS website TEXT NOT NULL DEFAULT '';

CREATE TABLE IF NOT EXISTS procurement_vendor_documents (
  id SERIAL PRIMARY KEY,
  vendor_id INTEGER NOT NULL REFERENCES procurement_vendors(id) ON DELETE CASCADE,
  category TEXT NOT NULL DEFAULT 'other',
  blob_url TEXT NOT NULL,
  file_name TEXT NOT NULL,
  mime_type TEXT NOT NULL DEFAULT '',
  size_bytes INTEGER NOT NULL DEFAULT 0,
  uploaded_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  uploaded_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS procurement_vendor_documents_vendor_id_idx ON procurement_vendor_documents (vendor_id);

CREATE TABLE IF NOT EXISTS procurement_product_vendors (
  id SERIAL PRIMARY KEY,
  product_id INTEGER NOT NULL REFERENCES procurement_products(id) ON DELETE CASCADE,
  vendor_id INTEGER NOT NULL REFERENCES procurement_vendors(id) ON DELETE CASCADE,
  pricing TEXT NOT NULL DEFAULT '',
  payment_terms TEXT NOT NULL DEFAULT '',
  quality_rating SMALLINT,
  delivery_period TEXT NOT NULL DEFAULT '',
  warranty TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (product_id, vendor_id)
);

CREATE INDEX IF NOT EXISTS procurement_product_vendors_product_id_idx ON procurement_product_vendors (product_id);
CREATE INDEX IF NOT EXISTS procurement_product_vendors_vendor_id_idx ON procurement_product_vendors (vendor_id);
CREATE INDEX IF NOT EXISTS procurement_vendors_name_idx ON procurement_vendors (name);

-- v2 Procurement workflow Phase 1: quotation dates — distinct from
-- created_at (whenever the record was typed in). Both nullable/optional,
-- same light-touch-validation convention as the rest of this offering row.
ALTER TABLE procurement_product_vendors ADD COLUMN IF NOT EXISTS quote_received_on DATE;
ALTER TABLE procurement_product_vendors ADD COLUMN IF NOT EXISTS quote_valid_until DATE;
-- v2 Procurement workflow Phase 1: evaluation scoring — confirmed via
-- `AskUserQuestion`: price/delivery/warranty are free text and can't be
-- scored algorithmically, so each gets its own 1-5 star rating (same shape
-- as the pre-existing quality_rating) rather than trying to parse a number
-- out of free text. The free-text fields themselves are untouched —
-- these are a parallel manual judgment, not a replacement.
ALTER TABLE procurement_product_vendors ADD COLUMN IF NOT EXISTS price_rating SMALLINT;
ALTER TABLE procurement_product_vendors ADD COLUMN IF NOT EXISTS delivery_rating SMALLINT;
ALTER TABLE procurement_product_vendors ADD COLUMN IF NOT EXISTS warranty_rating SMALLINT;

-- HR: employee details are a 1:1 extension of users (kept separate so
-- auth/account fields on `users` stay untouched). No row is required to
-- exist for every user — reads default to blank/null and the first admin
-- edit creates it via upsert, so no backfill migration is needed here.
CREATE TABLE IF NOT EXISTS employee_details (
  user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  position TEXT NOT NULL DEFAULT '',
  department TEXT NOT NULL DEFAULT '',
  join_date DATE,
  salary NUMERIC(13, 3),
  salary_currency TEXT NOT NULL DEFAULT 'OMR',
  emergency_contact_name TEXT NOT NULL DEFAULT '',
  emergency_contact_phone TEXT NOT NULL DEFAULT '',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 0.2.11: leave balance. `annual_leave_days` is a per-employee custom
-- allowance (NULL = none set, so no balance is shown or compared) counted per
-- CALENDAR year. Days are counted Sun-Thu (Fri/Sat are the weekend) minus the
-- public holidays below — see src/lib/hrDisplay.ts's countLeaveDays.
ALTER TABLE employee_details ADD COLUMN IF NOT EXISTS annual_leave_days NUMERIC(5, 1);

-- Admin-maintained public holidays: one row per calendar day (a multi-day
-- holiday like Eid is several rows sharing a name).
CREATE TABLE IF NOT EXISTS public_holidays (
  id SERIAL PRIMARY KEY,
  holiday_date DATE NOT NULL UNIQUE,
  name TEXT NOT NULL,
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS leave_requests (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  start_date DATE NOT NULL,
  end_date DATE NOT NULL,
  reason TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending', -- pending | approved | rejected
  decided_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  decided_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS leave_requests_user_id_idx ON leave_requests (user_id);
CREATE INDEX IF NOT EXISTS leave_requests_status_idx ON leave_requests (status);

-- 0.2.17: Organization structure, Phase 5 — much richer employee details
-- (confirmed 2026-09-18, resolved in full 2026-09-22) plus per-type document
-- uploads. Fixed columns, not a custom-fields mechanism (confirmed). Expat
-- status is derived from `country` (not Oman => visa_expiry applies), not a
-- separate flag. `position` is untouched/coexists with the job-title system.
-- The four `*_expiry_reminder_sent_at` columns gate a once-per-expiry-value
-- reminder (reset when that expiry date is edited — src/lib/hr.ts), same
-- mark-once-fired pattern used everywhere else in this app.
ALTER TABLE employee_details ADD COLUMN IF NOT EXISTS civil_id TEXT NOT NULL DEFAULT '';
ALTER TABLE employee_details ADD COLUMN IF NOT EXISTS civil_id_expiry DATE;
ALTER TABLE employee_details ADD COLUMN IF NOT EXISTS civil_id_expiry_reminder_sent_at TIMESTAMPTZ;
ALTER TABLE employee_details ADD COLUMN IF NOT EXISTS passport_number TEXT NOT NULL DEFAULT '';
ALTER TABLE employee_details ADD COLUMN IF NOT EXISTS passport_expiry DATE;
ALTER TABLE employee_details ADD COLUMN IF NOT EXISTS passport_expiry_reminder_sent_at TIMESTAMPTZ;
ALTER TABLE employee_details ADD COLUMN IF NOT EXISTS visa_expiry DATE;
ALTER TABLE employee_details ADD COLUMN IF NOT EXISTS visa_expiry_reminder_sent_at TIMESTAMPTZ;
ALTER TABLE employee_details ADD COLUMN IF NOT EXISTS contract_expiry DATE;
ALTER TABLE employee_details ADD COLUMN IF NOT EXISTS contract_expiry_reminder_sent_at TIMESTAMPTZ;
ALTER TABLE employee_details ADD COLUMN IF NOT EXISTS father_name TEXT NOT NULL DEFAULT '';
ALTER TABLE employee_details ADD COLUMN IF NOT EXISTS religion TEXT NOT NULL DEFAULT '';
ALTER TABLE employee_details ADD COLUMN IF NOT EXISTS country TEXT NOT NULL DEFAULT '';
ALTER TABLE employee_details ADD COLUMN IF NOT EXISTS date_of_birth DATE;
ALTER TABLE employee_details ADD COLUMN IF NOT EXISTS gender TEXT NOT NULL DEFAULT '';
ALTER TABLE employee_details ADD COLUMN IF NOT EXISTS education_level TEXT NOT NULL DEFAULT '';
ALTER TABLE employee_details ADD COLUMN IF NOT EXISTS degree_field TEXT NOT NULL DEFAULT '';
ALTER TABLE employee_details ADD COLUMN IF NOT EXISTS graduation_date DATE;
ALTER TABLE employee_details ADD COLUMN IF NOT EXISTS years_experience NUMERIC(4, 1);
ALTER TABLE employee_details ADD COLUMN IF NOT EXISTS recommended_by TEXT NOT NULL DEFAULT '';

-- Per-type document uploads (passport, Civil ID, visa, contract, degree,
-- other). One logical "slot" per (user_id, doc_type); a re-upload adds a new
-- version_number rather than overwriting — "current" is MAX(version_number),
-- computed live (same precedent as step_deliverable_files). Files live in
-- Vercel Blob under hr/employees/.
CREATE TABLE IF NOT EXISTS employee_documents (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  doc_type TEXT NOT NULL DEFAULT 'other',
  version_number INTEGER NOT NULL DEFAULT 1,
  blob_url TEXT NOT NULL,
  file_name TEXT NOT NULL,
  mime_type TEXT NOT NULL DEFAULT '',
  size_bytes INTEGER NOT NULL DEFAULT 0,
  uploaded_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  uploaded_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS employee_documents_user_id_idx ON employee_documents (user_id);

-- Self-service attendance: one row per user per Muscat calendar day.
CREATE TABLE IF NOT EXISTS attendance_records (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  work_date DATE NOT NULL,
  check_in_at TIMESTAMPTZ NOT NULL,
  check_out_at TIMESTAMPTZ,
  UNIQUE (user_id, work_date)
);

CREATE INDEX IF NOT EXISTS attendance_records_user_id_idx ON attendance_records (user_id);
-- 0.2.12: an Admin can add/edit/remove a day's record after the fact. A row
-- means present and no row means absent (unchanged); these two columns just
-- record that a person other than the employee last touched the row.
ALTER TABLE attendance_records ADD COLUMN IF NOT EXISTS edited_by INTEGER REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE attendance_records ADD COLUMN IF NOT EXISTS edited_at TIMESTAMPTZ;

-- 0.2.13: Organization structure, Phase 1 (docs/org-structure-plan.md).
-- Departments are a managed list replacing the free-text
-- employee_details.department; each has ONE Manager and (optionally) one
-- Director who can oversee several Departments. Naming a Manager/Director here
-- also sets that person's job title (lib/org.ts keeps the two in sync).
CREATE TABLE IF NOT EXISTS departments (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  manager_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  director_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS departments_name_lower_idx ON departments (lower(name));
-- One person manages at most one Department.
CREATE UNIQUE INDEX IF NOT EXISTS departments_manager_id_idx ON departments (manager_id) WHERE manager_id IS NOT NULL;

-- Editable job-title list (the hierarchy titles), NOT an enum. `level` orders
-- the hierarchy (1 = top). `structural_key` marks the six titles the code
-- relies on (it survives a rename); those can't be deleted. Manager, Director,
-- Project Head and Team Lead are assigned through the structure (a
-- Department's Manager/Director, a Project's Head, a Team's Lead), never
-- picked by hand on an employee — CEO and Chief Officer are picked by hand.
CREATE TABLE IF NOT EXISTS job_titles (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  level INTEGER NOT NULL,
  qualified_by_department BOOLEAN NOT NULL DEFAULT false, -- shown as "<Department> <title>", e.g. "HR Officer"
  structural_key TEXT UNIQUE CHECK (structural_key IN ('ceo', 'chief_officer', 'director', 'manager', 'project_head', 'team_lead')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS job_titles_name_lower_idx ON job_titles (lower(name));

-- The employee's Department and title. `reports_to_id` is used ONLY for a
-- Director -> their Chief Officer; every other reporting line is derived from
-- Department / Project / Team structure (src/lib/orgHierarchy.ts). The old
-- free-text `department` column is left in place, unread and unwritten.
ALTER TABLE employee_details ADD COLUMN IF NOT EXISTS department_id INTEGER REFERENCES departments(id) ON DELETE SET NULL;
ALTER TABLE employee_details ADD COLUMN IF NOT EXISTS job_title_id INTEGER REFERENCES job_titles(id) ON DELETE SET NULL;
ALTER TABLE employee_details ADD COLUMN IF NOT EXISTS reports_to_id INTEGER REFERENCES users(id) ON DELETE SET NULL;

-- Guard for one-time data steps below: setup re-runs this whole file, and a
-- seed that re-ran would resurrect a Department someone renamed or deleted.
CREATE TABLE IF NOT EXISTS one_time_migrations (
  key TEXT PRIMARY KEY,
  ran_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM one_time_migrations WHERE key = 'org_phase1_seed') THEN
    INSERT INTO departments (name) VALUES
      ('HR'), ('IT'), ('Accounting'), ('Procurement'), ('Inventory Management'), ('Logistics'),
      ('Engineering'), ('AI'), ('Cybersecurity'), ('Production'), ('Quality Assurance'),
      ('Maintenance'), ('Marketing'), ('Sales'), ('Customer Service'), ('Legal'),
      ('Internal Audit'), ('Business Intelligence'), ('HSE'), ('Public Relations'),
      ('Investor & Government Relations')
    ON CONFLICT DO NOTHING;

    INSERT INTO job_titles (name, level, qualified_by_department, structural_key) VALUES
      ('CEO', 1, false, 'ceo'),
      ('Chief Officer', 2, false, 'chief_officer'),
      ('Director', 3, false, 'director'),
      ('Manager', 4, true, 'manager'),
      ('Project Head', 5, false, 'project_head'),
      ('Team Lead', 6, false, 'team_lead')
    ON CONFLICT DO NOTHING;
    INSERT INTO job_titles (name, level, qualified_by_department) VALUES
      ('Officer', 7, true), ('Technician', 8, false), ('Developer', 8, false),
      ('Engineer', 8, false), ('Trainee', 9, false), ('Intern', 9, false)
    ON CONFLICT DO NOTHING;

    -- Existing free-text departments become real ones: a value matching a
    -- department (case-insensitive, trimmed) is linked to it; a value with no
    -- match creates a department of that name, so nothing is lost or blanked.
    INSERT INTO departments (name)
      SELECT DISTINCT ON (lower(trim(ed.department))) trim(ed.department)
      FROM employee_details ed
      WHERE trim(ed.department) <> ''
        AND NOT EXISTS (SELECT 1 FROM departments d WHERE lower(d.name) = lower(trim(ed.department)))
      ORDER BY lower(trim(ed.department))
    ON CONFLICT DO NOTHING;
    UPDATE employee_details ed SET department_id = d.id
      FROM departments d
      WHERE lower(d.name) = lower(trim(ed.department)) AND ed.department_id IS NULL AND trim(ed.department) <> '';

    INSERT INTO one_time_migrations (key) VALUES ('org_phase1_seed');
  END IF;
END $$;

-- 0.2.18: Organization structure, Phase 4 (module-level slice only — confirmed
-- 2026-09-22: "an HR officer only sees HR, not finance/inventory/procurement").
-- A Department maps to zero or more ERP modules; a plain (non-Admin-level)
-- user whose Department has a module gets VIEW-only access to it — every
-- write in that module stays Admin-level-only, unchanged. Admin-level bypasses
-- this table entirely (sees every module regardless). A Department with no
-- row here maps to nothing extra (confirmed default) — the person still keeps
-- the baseline everyone gets (Calendar, Profile, Dashboard, Plans shared with
-- them). Organization and Projects are deliberately NOT gateable through this
-- table (see src/lib/orgModulesDisplay.ts) — they're structural/admin pages,
-- not a "line of business" a Department maps to.
CREATE TABLE IF NOT EXISTS department_modules (
  department_id INTEGER NOT NULL REFERENCES departments(id) ON DELETE CASCADE,
  module_key TEXT NOT NULL CHECK (module_key IN ('procurement', 'inventory', 'accounting', 'hr')),
  PRIMARY KEY (department_id, module_key)
);

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM one_time_migrations WHERE key = 'org_phase4_module_seed') THEN
    INSERT INTO department_modules (department_id, module_key)
      SELECT id, 'hr' FROM departments WHERE lower(name) = 'hr'
      UNION ALL
      SELECT id, 'accounting' FROM departments WHERE lower(name) = 'accounting'
      UNION ALL
      SELECT id, 'procurement' FROM departments WHERE lower(name) = 'procurement'
      UNION ALL
      SELECT id, 'inventory' FROM departments WHERE lower(name) = 'inventory management'
    ON CONFLICT DO NOTHING;
    INSERT INTO one_time_migrations (key) VALUES ('org_phase4_module_seed');
  END IF;
END $$;

-- 0.2.14: Organization structure, Phase 2 — Projects and Teams.
-- A Project belongs to exactly one Department and has one Project Head; it has
-- several Teams, each with one Team Lead; people sit under a Team, or directly
-- under the Project when it has no Team for them. A person is on at most ONE
-- Project (via a Team or directly), so "who do I report to" has one answer.
-- project_head_id / team_lead_id are nullable only so a row survives if that
-- person is ever removed (ON DELETE SET NULL); the API always requires them.
-- Naming a Head/Lead sets their job title (lib/org.ts keeps title and structure
-- in sync). department_id is RESTRICT: a Department with Projects can't be deleted.
CREATE TABLE IF NOT EXISTS projects (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'planning'
    CHECK (status IN ('planning', 'active', 'on_hold', 'completed', 'cancelled')),
  start_date DATE,
  target_end_date DATE,
  budget NUMERIC(15, 3),
  currency TEXT NOT NULL DEFAULT 'OMR',
  department_id INTEGER NOT NULL REFERENCES departments(id) ON DELETE RESTRICT,
  project_head_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS projects_name_lower_idx ON projects (lower(name));
CREATE INDEX IF NOT EXISTS projects_department_id_idx ON projects (department_id);

CREATE TABLE IF NOT EXISTS teams (
  id SERIAL PRIMARY KEY,
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  team_lead_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS teams_project_name_lower_idx ON teams (project_id, lower(name));
-- One person leads at most one Team.
CREATE UNIQUE INDEX IF NOT EXISTS teams_team_lead_id_idx ON teams (team_lead_id) WHERE team_lead_id IS NOT NULL;

-- user_id UNIQUE = one person, one Team (confirmed).
CREATE TABLE IF NOT EXISTS team_members (
  team_id INTEGER NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  PRIMARY KEY (team_id, user_id)
);

-- People on a Project directly, with no Team. (A Team member is on the Project
-- through the Team and isn't listed here.)
CREATE TABLE IF NOT EXISTS project_members (
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  PRIMARY KEY (project_id, user_id)
);
CREATE INDEX IF NOT EXISTS project_members_user_id_idx ON project_members (user_id);

-- 0.2.15: Organization structure, Phase 3 — optional Project links. A plan
-- (Process/Strategy/Idea, or a Stage) and a Procurement product may each
-- optionally belong to a Project — zero-backfill, ON DELETE SET NULL (fulfils
-- the deferral plans' own schema comment above promised once Projects shipped).
ALTER TABLE plans ADD COLUMN IF NOT EXISTS project_id INTEGER REFERENCES projects(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS plans_project_id_idx ON plans (project_id);
ALTER TABLE procurement_products ADD COLUMN IF NOT EXISTS project_id INTEGER REFERENCES projects(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS procurement_products_project_id_idx ON procurement_products (project_id);

-- Admin-only idea log: name/description/pre-requisites/expected start date.
CREATE TABLE IF NOT EXISTS ideas (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  prerequisites TEXT NOT NULL DEFAULT '',
  expected_start_date DATE,
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Purchase Orders: the execution-focused counterpart to Procurement
-- Planning (which stays untouched). Created by "Send to Procurement" on a
-- Planning product; numeric cost fields come from the product itself, the
-- free-text offering fields are snapshotted from the chosen vendor's
-- offering at transfer time — both stay correct even if the Planning
-- product or vendor link is later edited/deleted.
CREATE TABLE IF NOT EXISTS purchase_orders (
  id SERIAL PRIMARY KEY,
  product_id INTEGER REFERENCES procurement_products(id) ON DELETE SET NULL,
  product_name TEXT NOT NULL,
  vendor_id INTEGER REFERENCES procurement_vendors(id) ON DELETE SET NULL,
  vendor_name TEXT NOT NULL,
  quantity INTEGER NOT NULL DEFAULT 1,
  quantity_unit TEXT NOT NULL DEFAULT 'pcs',
  unit_price NUMERIC(13, 3),
  shipping_cost NUMERIC(13, 3),
  customs_cost NUMERIC(13, 3),
  currency TEXT NOT NULL DEFAULT 'OMR',
  pricing TEXT NOT NULL DEFAULT '',
  payment_terms TEXT NOT NULL DEFAULT '',
  delivery_period TEXT NOT NULL DEFAULT '',
  warranty TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'ordered', -- ordered | in_transit | received | cancelled
  order_date DATE NOT NULL DEFAULT CURRENT_DATE,
  expected_arrival DATE,
  received_at TIMESTAMPTZ,
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS purchase_orders_status_idx ON purchase_orders (status);
CREATE INDEX IF NOT EXISTS purchase_orders_product_id_idx ON purchase_orders (product_id);

-- v2 Procurement workflow Phase 1: delivery tracking. expected_arrival and
-- received_at above already cover expected-vs-actual dates; this adds the
-- rest — a carrier/tracking reference, and how much actually arrived vs.
-- was ordered (a partial shipment). quantity_received is nullable/optional
-- and purely informational for now — it does not change what
-- createInventoryItemFromPurchaseOrder() posts, which still uses the full
-- ordered quantity.
ALTER TABLE purchase_orders ADD COLUMN IF NOT EXISTS carrier TEXT NOT NULL DEFAULT '';
ALTER TABLE purchase_orders ADD COLUMN IF NOT EXISTS tracking_reference TEXT NOT NULL DEFAULT '';
ALTER TABLE purchase_orders ADD COLUMN IF NOT EXISTS quantity_received INTEGER;

-- v2 Procurement workflow Phase 2 — confirmed 2026-09-17, via `AskUserQuestion`:
-- GRN and Invoice genuinely decouple "goods arrived" (PO status) from
-- "verified into stock" (GRN) and "expense actually owed" (Invoice) —
-- replacing the old direct Received-status-triggers-Inventory+Accounting
-- link, not just adding parallel audit records alongside it. Existing
-- already-received POs and their already-created Inventory items/
-- transactions are untouched; this only changes behavior going forward.

-- Purchase Requisition: a stage *before* a Planning product exists.
-- Approving one creates the actual `procurement_products` row (product_id
-- set then, for traceability) — confirmed any Admin-level can approve,
-- not Super-Admin-only, matching the rest of Procurement's Admin/Super
-- Admin-equal treatment.
CREATE TABLE IF NOT EXISTS purchase_requisitions (
  id SERIAL PRIMARY KEY,
  product_name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  quantity_needed INTEGER NOT NULL DEFAULT 1,
  quantity_unit TEXT NOT NULL DEFAULT 'pcs',
  justification TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending', -- pending | approved | rejected
  requested_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  decided_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  decided_at TIMESTAMPTZ,
  product_id INTEGER REFERENCES procurement_products(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS purchase_requisitions_status_idx ON purchase_requisitions (status);

-- RFQ: a status per product-vendor link, distinct from the offering data
-- itself. Null = no RFQ sent yet (today's default for every existing row).
ALTER TABLE procurement_product_vendors ADD COLUMN IF NOT EXISTS rfq_status TEXT; -- requested | quoted | declined
ALTER TABLE procurement_product_vendors ADD COLUMN IF NOT EXISTS rfq_sent_at TIMESTAMPTZ;

-- GRN (Goods Receipt Note) — now the actual trigger for creating the
-- linked Inventory item (lib/goodsReceipts.ts's createGoodsReceipt()),
-- replacing updatePurchaseOrderStatus()'s old direct call on a status
-- change to "received".
CREATE TABLE IF NOT EXISTS goods_receipts (
  id SERIAL PRIMARY KEY,
  purchase_order_id INTEGER NOT NULL REFERENCES purchase_orders(id) ON DELETE CASCADE,
  date_received DATE NOT NULL DEFAULT CURRENT_DATE,
  quantity_received INTEGER NOT NULL,
  condition_notes TEXT NOT NULL DEFAULT '',
  received_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  inventory_item_id INTEGER REFERENCES inventory_items(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS goods_receipts_po_idx ON goods_receipts (purchase_order_id);

-- Vendor Invoice — now the real source of the Accounting expense
-- transaction a PO posts (lib/vendorInvoices.ts's createVendorInvoice()),
-- replacing updatePurchaseOrderStatus()'s old direct call to
-- postExpenseForPurchaseOrder() on a status change to "received". Status
-- is derived live from vendor_payments (outstanding balance), not stored.
CREATE TABLE IF NOT EXISTS vendor_invoices (
  id SERIAL PRIMARY KEY,
  purchase_order_id INTEGER NOT NULL REFERENCES purchase_orders(id) ON DELETE CASCADE,
  invoice_number TEXT NOT NULL DEFAULT '',
  invoice_date DATE NOT NULL DEFAULT CURRENT_DATE,
  amount NUMERIC(13, 3) NOT NULL,
  currency TEXT NOT NULL DEFAULT 'OMR',
  due_date DATE,
  transaction_id INTEGER REFERENCES accounting_transactions(id) ON DELETE SET NULL,
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS vendor_invoices_po_idx ON vendor_invoices (purchase_order_id);

-- Payment — lets one invoice be paid across multiple payments, instead of
-- the old single auto-posted transaction implicitly meaning "fully paid,
-- immediately, in one shot." Outstanding balance is computed live
-- (invoice.amount - sum of its payments), never stored.
CREATE TABLE IF NOT EXISTS vendor_payments (
  id SERIAL PRIMARY KEY,
  vendor_invoice_id INTEGER NOT NULL REFERENCES vendor_invoices(id) ON DELETE RESTRICT,
  amount NUMERIC(13, 3) NOT NULL,
  date DATE NOT NULL DEFAULT CURRENT_DATE,
  method TEXT NOT NULL DEFAULT '',
  reference TEXT NOT NULL DEFAULT '',
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS vendor_payments_invoice_idx ON vendor_payments (vendor_invoice_id);

-- Closure: a `closed` status value on purchase_orders.status (still just
-- TEXT, no enum/CHECK — matches this table's existing convention).
-- close_reason is only ever set on a force-close (the normal path leaves
-- it null); confirmed reachable normally once GRN + invoice + full payment
-- all exist, otherwise only via the explicit force-close path.
ALTER TABLE purchase_orders ADD COLUMN IF NOT EXISTS close_reason TEXT;

-- Inventory: v1 tagged an asset type and tracked cost/value manually.
-- purchase_order_id links back to the PO that created it, when applicable
-- (manual entries are allowed too).
CREATE TABLE IF NOT EXISTS inventory_items (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  asset_type TEXT NOT NULL DEFAULT 'consumable', -- fixed | depreciating | consumable
  quantity INTEGER NOT NULL DEFAULT 1,
  quantity_unit TEXT NOT NULL DEFAULT 'pcs',
  purchase_cost NUMERIC(13, 3),
  currency TEXT NOT NULL DEFAULT 'OMR',
  purchase_date DATE,
  current_value NUMERIC(13, 3),
  location TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  purchase_order_id INTEGER REFERENCES purchase_orders(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS inventory_items_asset_type_idx ON inventory_items (asset_type);

-- v2: straight-line automatic depreciation for asset_type = 'depreciating'.
-- current_value for those rows is no longer read as-stored — it's computed
-- live from purchase_cost/purchase_date/useful_life_months on every read
-- (see lib/inventory.ts) and the stored column is left stale/unused for
-- them, same "compute live, don't persist a derived number" pattern
-- Procurement's capital-needed figure already uses. fixed/consumable rows
-- are unaffected — current_value stays manually edited for those, exactly
-- as before.
ALTER TABLE inventory_items ADD COLUMN IF NOT EXISTS useful_life_months INTEGER;

-- Accounting: a simple ledger (not double-entry bookkeeping), plus a record
-- of monthly payroll runs (run_month's UNIQUE constraint stops a month being
-- run twice).
CREATE TABLE IF NOT EXISTS payroll_runs (
  id SERIAL PRIMARY KEY,
  run_month DATE NOT NULL UNIQUE,
  run_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS accounting_transactions (
  id SERIAL PRIMARY KEY,
  date DATE NOT NULL DEFAULT CURRENT_DATE,
  description TEXT NOT NULL DEFAULT '',
  amount NUMERIC(13, 3) NOT NULL,
  currency TEXT NOT NULL DEFAULT 'OMR',
  type TEXT NOT NULL, -- income | expense
  category TEXT NOT NULL DEFAULT '',
  purchase_order_id INTEGER REFERENCES purchase_orders(id) ON DELETE SET NULL,
  payroll_run_id INTEGER REFERENCES payroll_runs(id) ON DELETE SET NULL,
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS accounting_transactions_type_idx ON accounting_transactions (type);
CREATE INDEX IF NOT EXISTS accounting_transactions_date_idx ON accounting_transactions (date);

-- Generic app-wide settings (key/value). First use: Super-Admin-configurable
-- digest send times (see src/lib/settings.ts) — also stores each digest's
-- last-sent date as a same-day-resend guard, since the configured time is
-- checked from a frequently-polled endpoint rather than a single fixed cron.
CREATE TABLE IF NOT EXISTS app_settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- v2 currency blending: manual, Admin-entered exchange rates (not a live FX
-- API — see docs/erp-v2-roadmap.md's "Currency blending" section for why).
-- rate_to_base = how many units of app_settings' "base_currency" key
-- (src/lib/settings.ts, default 'OMR') one unit of `currency` is worth.
-- The base currency itself never gets a row here — it implicitly has a
-- rate of 1. Blended totals are computed live from this table wherever
-- needed, never stored.
CREATE TABLE IF NOT EXISTS exchange_rates (
  currency TEXT PRIMARY KEY,
  rate_to_base NUMERIC(18, 6) NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- v2 Capital / Investment / Government support — built together since
-- they're interlinked the same way Procurement execution + Inventory +
-- Accounting were: investors/government_supporters are directories,
-- investments/government_support are the actual records against those
-- directories, and both auto-post a row into capital_entries (the new
-- third ledger type, alongside income/expense) the same "one action,
-- linked auto-posting" way a Received PO already posts an Accounting
-- expense. capital_entries also accepts direct manual entries (source =
-- owner/loan/grant/other) with no investor/supporter behind them at all.
CREATE TABLE IF NOT EXISTS capital_entries (
  id SERIAL PRIMARY KEY,
  source TEXT NOT NULL, -- owner | loan | investor | government | grant | other
  amount NUMERIC(13, 3) NOT NULL,
  currency TEXT NOT NULL DEFAULT 'OMR',
  date DATE NOT NULL DEFAULT CURRENT_DATE,
  description TEXT NOT NULL DEFAULT '',
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS capital_entries_source_idx ON capital_entries (source);
CREATE INDEX IF NOT EXISTS capital_entries_date_idx ON capital_entries (date);

-- Investors directory — same shared/reusable-identity shape as
-- procurement_vendors (global identity, reused across every investment).
CREATE TABLE IF NOT EXISTS investors (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  contact TEXT NOT NULL DEFAULT '',
  entity_type TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- One investment per investor per capital injection. investment_type splits
-- what "status" even means (see lib/investorsDisplay.ts): a loan has a real
-- repaid/defaulted debt lifecycle, equity doesn't get "repaid" at all —
-- its lifecycle is exited (bought back/sold) or written_off (worthless).
CREATE TABLE IF NOT EXISTS investments (
  id SERIAL PRIMARY KEY,
  investor_id INTEGER NOT NULL REFERENCES investors(id) ON DELETE RESTRICT,
  investment_type TEXT NOT NULL DEFAULT 'loan', -- equity | loan
  amount NUMERIC(13, 3) NOT NULL,
  currency TEXT NOT NULL DEFAULT 'OMR',
  date DATE NOT NULL DEFAULT CURRENT_DATE,
  terms TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'active',
  capital_entry_id INTEGER REFERENCES capital_entries(id) ON DELETE SET NULL,
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- A loan's interest payments or an equity holder's dividends — either way,
-- money flowing back to the investor, logged the same way per investment.
CREATE TABLE IF NOT EXISTS investment_payouts (
  id SERIAL PRIMARY KEY,
  investment_id INTEGER NOT NULL REFERENCES investments(id) ON DELETE RESTRICT,
  amount NUMERIC(13, 3) NOT NULL,
  currency TEXT NOT NULL DEFAULT 'OMR',
  date DATE NOT NULL DEFAULT CURRENT_DATE,
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Government/Royal supporters directory — same shared-identity pattern as
-- investors above.
CREATE TABLE IF NOT EXISTS government_supporters (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  supporter_type TEXT NOT NULL DEFAULT 'other', -- ministry | department | royal_family | other
  contact TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- expectations is deliberately nullable and blank in the normal case — most
-- government/Royal support has nothing expected in return, unlike an
-- investment. Filled in only for the exceptional record where a specific
-- ministry/sponsor does attach a condition. No payout tracking here at all
-- (see docs/erp-v2-roadmap.md) — the whole premise is nothing's owed back.
CREATE TABLE IF NOT EXISTS government_support (
  id SERIAL PRIMARY KEY,
  supporter_id INTEGER NOT NULL REFERENCES government_supporters(id) ON DELETE RESTRICT,
  amount NUMERIC(13, 3) NOT NULL,
  currency TEXT NOT NULL DEFAULT 'OMR',
  date DATE NOT NULL DEFAULT CURRENT_DATE,
  expectations TEXT,
  capital_entry_id INTEGER REFERENCES capital_entries(id) ON DELETE SET NULL,
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Capital budgeting (budget vs. actual) — scoped 2026-09-16 via
-- AskUserQuestion: "period + optional product". A budget always covers a
-- date range; product_id is nullable so a budget can be org-wide (compared
-- against all expense transactions in the period) or scoped to one
-- Procurement product (compared against just that product's PO-linked
-- expense transactions). "Actual" is computed live from
-- accounting_transactions (see lib/capitalBudgets.ts), never stored here —
-- same "compute live, never store" pattern as Procurement's "Capital
-- needed" and Inventory's depreciation.
CREATE TABLE IF NOT EXISTS capital_budgets (
  id SERIAL PRIMARY KEY,
  label TEXT NOT NULL DEFAULT '',
  period_start DATE NOT NULL,
  period_end DATE NOT NULL,
  product_id INTEGER REFERENCES procurement_products(id) ON DELETE SET NULL,
  amount NUMERIC(13, 3) NOT NULL,
  currency TEXT NOT NULL DEFAULT 'OMR',
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS capital_budgets_period_idx ON capital_budgets (period_start, period_end);
CREATE INDEX IF NOT EXISTS capital_budgets_product_idx ON capital_budgets (product_id);

-- procurement_products.preferred_vendor_id -> procurement_vendors(id). Lives
-- here (not with procurement_products above) since it depends on
-- procurement_vendors existing in its current shape; wrapped so re-running
-- this file doesn't error on an already-added constraint.
DO $$ BEGIN
  ALTER TABLE procurement_products
    ADD CONSTRAINT procurement_products_preferred_vendor_fkey
    FOREIGN KEY (preferred_vendor_id) REFERENCES procurement_vendors(id) ON DELETE SET NULL;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- Expense management (scoped 2026-09-12 / 2026-09-15, via `AskUserQuestion`)
-- — budgets per category, recurring/scheduled expenses, and a
-- threshold-based approval workflow. See docs/erp-v2-roadmap.md.

-- "Actual" is computed live from accounting_transactions (category + period
-- + currency match), never stored — same pattern as capital_budgets above.
CREATE TABLE IF NOT EXISTS expense_budgets (
  id SERIAL PRIMARY KEY,
  category TEXT NOT NULL DEFAULT '',
  period_start DATE NOT NULL,
  period_end DATE NOT NULL,
  amount NUMERIC(13, 3) NOT NULL,
  currency TEXT NOT NULL DEFAULT 'OMR',
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS expense_budgets_period_idx ON expense_budgets (period_start, period_end);
CREATE INDEX IF NOT EXISTS expense_budgets_category_idx ON expense_budgets (category);

-- A scheduled job (the existing reminder-sweep cron, polled every 10-15 min
-- — see src/app/api/cron/reminder-sweep/route.ts) posts one
-- accounting_transactions row per due occurrence and advances
-- next_run_date, rather than a new scheduling mechanism.
CREATE TABLE IF NOT EXISTS recurring_expenses (
  id SERIAL PRIMARY KEY,
  description TEXT NOT NULL DEFAULT '',
  category TEXT NOT NULL DEFAULT '',
  amount NUMERIC(13, 3) NOT NULL,
  currency TEXT NOT NULL DEFAULT 'OMR',
  frequency TEXT NOT NULL DEFAULT 'monthly', -- weekly | monthly | quarterly | yearly
  next_run_date DATE NOT NULL,
  active BOOLEAN NOT NULL DEFAULT true,
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS recurring_expenses_next_run_idx ON recurring_expenses (next_run_date);

-- Threshold-based expense approval — confirmed 2026-09-15/16: a manual
-- expense whose base-currency-converted amount exceeds 200 (or whose
-- currency has no configured exchange rate at all) needs Super-Admin
-- approval before it counts; everything else (income, PO-linked expenses,
-- payroll, recurring expenses, a Super Admin's own entry, or a small manual
-- expense) posts as 'approved' immediately, same as today. `decided_by`/
-- `decided_at` mirror leave_requests' decision columns.
ALTER TABLE accounting_transactions ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'approved'; -- pending | approved | rejected
ALTER TABLE accounting_transactions ADD COLUMN IF NOT EXISTS decided_by INTEGER REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE accounting_transactions ADD COLUMN IF NOT EXISTS decided_at TIMESTAMPTZ;
ALTER TABLE accounting_transactions ADD COLUMN IF NOT EXISTS recurring_expense_id INTEGER REFERENCES recurring_expenses(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS accounting_transactions_status_idx ON accounting_transactions (status);

-- Deeper accounting structure (scoped 2026-09-16, via `AskUserQuestion`) —
-- bank/cash accounts, recurring income, receipt attachments, VAT, and
-- period closing. See docs/erp-v2-roadmap.md.

-- Bank/cash accounts — confirmed optional: financial_account_id is
-- nullable, so existing and new unassigned transactions just show as
-- "Unassigned" rather than forcing every entry to pick one.
CREATE TABLE IF NOT EXISTS financial_accounts (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  account_type TEXT NOT NULL DEFAULT 'bank', -- bank | cash | other
  currency TEXT NOT NULL DEFAULT 'OMR',
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE accounting_transactions ADD COLUMN IF NOT EXISTS financial_account_id INTEGER REFERENCES financial_accounts(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS accounting_transactions_account_idx ON accounting_transactions (financial_account_id);

-- Recurring income mirrors recurring_expenses above, but always posts
-- 'approved' immediately (income never goes through the expense-approval
-- threshold) — see lib/recurringIncome.ts.
CREATE TABLE IF NOT EXISTS recurring_income (
  id SERIAL PRIMARY KEY,
  description TEXT NOT NULL DEFAULT '',
  category TEXT NOT NULL DEFAULT '',
  amount NUMERIC(13, 3) NOT NULL,
  currency TEXT NOT NULL DEFAULT 'OMR',
  frequency TEXT NOT NULL DEFAULT 'monthly', -- weekly | monthly | quarterly | yearly
  next_run_date DATE NOT NULL,
  active BOOLEAN NOT NULL DEFAULT true,
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS recurring_income_next_run_idx ON recurring_income (next_run_date);
ALTER TABLE accounting_transactions ADD COLUMN IF NOT EXISTS recurring_income_id INTEGER REFERENCES recurring_income(id) ON DELETE SET NULL;

-- Receipts/invoices as attachments — reuses the existing Vercel Blob upload
-- infrastructure (see /api/accounting/upload, mirroring
-- /api/procurement/upload). Nullable — most transactions still won't have
-- one, this is opt-in backup, not a requirement.
ALTER TABLE accounting_transactions ADD COLUMN IF NOT EXISTS attachment_url TEXT;

-- VAT/tax categorization — confirmed: a manual per-transaction toggle, rate
-- stored as a snapshot (not computed live from one configurable global
-- rate), pre-filled at 5% (Oman's rate) but editable/overridable.
-- vat_amount is computed at write time and stored alongside amount/vat_rate
-- rather than recomputed on every read, same "snapshot, not live" intent.
ALTER TABLE accounting_transactions ADD COLUMN IF NOT EXISTS taxable BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE accounting_transactions ADD COLUMN IF NOT EXISTS vat_rate NUMERIC(5, 2);
ALTER TABLE accounting_transactions ADD COLUMN IF NOT EXISTS vat_amount NUMERIC(13, 3);

-- Period closing — confirmed: an arbitrary period_start/period_end (not a
-- fixed calendar-month/quarter concept), same period-as-date-range shape
-- already used by capital_budgets/expense_budgets. A period counts as
-- currently closed while a row here covers its date and reopened_at is
-- still null; reopening keeps the row (reopened_by/reopened_at set) for
-- audit instead of deleting it. Confirmed: reopening is Super-Admin-only.
CREATE TABLE IF NOT EXISTS closed_periods (
  id SERIAL PRIMARY KEY,
  period_start DATE NOT NULL,
  period_end DATE NOT NULL,
  label TEXT NOT NULL DEFAULT '',
  closed_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  closed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  reopened_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  reopened_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS closed_periods_range_idx ON closed_periods (period_start, period_end);

-- "Basic financial statements" (P&L + balance-style summary) needs no new
-- table — it's a live-computed reporting view over data that already
-- exists across Accounting/Inventory/Capital. See lib/financialStatements.ts.

-- Document & report generation — Accounting's half: customer invoicing
-- (scoped 2026-09-16, via `AskUserQuestion`). See docs/erp-v2-roadmap.md.

-- Same shared/reusable-identity shape as procurement_vendors/investors.
CREATE TABLE IF NOT EXISTS customers (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  contact TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL DEFAULT '',
  address TEXT NOT NULL DEFAULT '',
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- invoice_number is backfilled right after insert (needs the row's own id —
-- see lib/invoices.ts's createInvoice()). access_token is a random,
-- unguessable string used only by the public PDF share-link route (the
-- app's one deliberately unauthenticated route, scoped to a single
-- invoice's PDF) — confirmed 2026-09-16 via `AskUserQuestion`.
-- "overdue" is not a stored status — it's computed for display (status =
-- 'sent' and due_date has passed), so nothing needs to flip it, matching
-- the app's "compute live, don't store derived state" convention.
CREATE TABLE IF NOT EXISTS issued_invoices (
  id SERIAL PRIMARY KEY,
  customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE RESTRICT,
  invoice_number TEXT NOT NULL DEFAULT '',
  currency TEXT NOT NULL DEFAULT 'OMR',
  date DATE NOT NULL DEFAULT CURRENT_DATE,
  due_date DATE,
  status TEXT NOT NULL DEFAULT 'draft', -- draft | sent | paid
  access_token TEXT NOT NULL,
  transaction_id INTEGER REFERENCES accounting_transactions(id) ON DELETE SET NULL,
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS issued_invoices_number_idx ON issued_invoices (invoice_number);
CREATE UNIQUE INDEX IF NOT EXISTS issued_invoices_token_idx ON issued_invoices (access_token);
CREATE INDEX IF NOT EXISTS issued_invoices_customer_idx ON issued_invoices (customer_id);
CREATE INDEX IF NOT EXISTS issued_invoices_status_idx ON issued_invoices (status);

-- Itemized line items — confirmed 2026-09-16 (via `AskUserQuestion`),
-- replacing a single flat amount+description so an invoice reads properly
-- once rendered as a PDF. line_amount = quantity * unit_price, computed and
-- stored at write time (not derived live) so a later unit_price edit on a
-- *different* line item never silently reflows an already-issued line.
CREATE TABLE IF NOT EXISTS invoice_line_items (
  id SERIAL PRIMARY KEY,
  invoice_id INTEGER NOT NULL REFERENCES issued_invoices(id) ON DELETE CASCADE,
  description TEXT NOT NULL DEFAULT '',
  quantity NUMERIC(12, 2) NOT NULL DEFAULT 1,
  unit_price NUMERIC(13, 3) NOT NULL DEFAULT 0,
  line_amount NUMERIC(13, 3) NOT NULL DEFAULT 0,
  sort_order INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS invoice_line_items_invoice_idx ON invoice_line_items (invoice_id);

-- v2.1: extensible fixed currency list (docs/erp-v2-roadmap.md's
-- "Currency as a fixed list" item) — every currency field app-wide becomes
-- a dropdown over this table instead of free text, with an "Other" escape
-- valve that inserts a new row here so it becomes a real option for every
-- future entry too, not just a one-off string.
CREATE TABLE IF NOT EXISTS currencies (
  code TEXT PRIMARY KEY,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
INSERT INTO currencies (code) VALUES ('OMR'), ('USD'), ('EUR'), ('GBP'), ('AED'), ('SAR')
ON CONFLICT (code) DO NOTHING;
-- Backfill: any currency value already sitting in real data (typed as free
-- text before this table existed) becomes a selectable option too, so
-- switching to a dropdown never makes an existing record's currency
-- unrepresentable.
INSERT INTO currencies (code)
SELECT DISTINCT currency FROM (
  SELECT currency FROM procurement_products
  UNION SELECT salary_currency AS currency FROM employee_details
  UNION SELECT currency FROM purchase_orders
  UNION SELECT currency FROM inventory_items
  UNION SELECT currency FROM accounting_transactions
  UNION SELECT currency FROM exchange_rates
  UNION SELECT currency FROM capital_entries
  UNION SELECT currency FROM investments
  UNION SELECT currency FROM investment_payouts
  UNION SELECT currency FROM government_support
  UNION SELECT currency FROM capital_budgets
  UNION SELECT currency FROM expense_budgets
  UNION SELECT currency FROM recurring_expenses
  UNION SELECT currency FROM financial_accounts
  UNION SELECT currency FROM recurring_income
  UNION SELECT currency FROM issued_invoices
) x
WHERE currency IS NOT NULL AND currency <> ''
ON CONFLICT (code) DO NOTHING;

-- v2.1: monthly-frozen exchange rate snapshots, so a past month's blended
-- total never shifts just because today's rate moved — same "snapshot at
-- write time, not live" precedent VAT already established. `exchange_rates`
-- itself stays the Super-Admin-edited "current" row (shown/edited on
-- Settings); every edit also freezes a copy here for the calendar month the
-- edit happened in, and a later edit in the same month overwrites that same
-- month's row rather than creating a second one. Resolving the rate for a
-- given transaction's own month (lib/currencyDisplay.ts's resolver) walks
-- back to the latest snapshot at or before that month, so a month with no
-- explicit edit simply keeps the last-set rate rather than going
-- unconfigured.
CREATE TABLE IF NOT EXISTS exchange_rate_history (
  currency TEXT NOT NULL,
  effective_month DATE NOT NULL,
  rate_to_base NUMERIC(18, 6) NOT NULL,
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (currency, effective_month)
);
-- Backfill: freeze this calendar month's snapshot for every currency that
-- already had a current rate configured before this table existed, so
-- nothing goes "unconfigured for this month" the first time this runs.
INSERT INTO exchange_rate_history (currency, effective_month, rate_to_base)
SELECT currency, date_trunc('month', now())::date, rate_to_base FROM exchange_rates
ON CONFLICT (currency, effective_month) DO NOTHING;

-- Cross-cutting: per-user notification preferences — confirmed 2026-09-18
-- via `AskUserQuestion`: per-module opt-out (not a single global switch),
-- self-service only (no Super-Admin override). A category with no row for
-- a user is enabled by default (matches today's "everyone gets it"
-- behavior exactly) — only an explicit opt-out gets a row.
CREATE TABLE IF NOT EXISTS notification_preferences (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  category TEXT NOT NULL, -- procurement | accounting | inventory | hr | ideas | calendar | digests
  enabled BOOLEAN NOT NULL DEFAULT true,
  PRIMARY KEY (user_id, category)
);

-- v3 Phase 1: Process / Strategy / Idea workflow builder — replaces the
-- flat `ideas` table above. See docs/erp-v3-roadmap.md's "Process /
-- Strategy / Idea" section (fully scoped 2026-09-18) and
-- docs/handover.md for the confirmed modeling decisions. One polymorphic
-- `plans` table, not four separate ones: a "Stage" is not a 4th
-- plan_type, it IS a plan_type='process' row with parent_milestone_id
-- set — this is what "a Stage is structurally a Process" means
-- concretely; the Process tab (Phase 3) is literally
-- `WHERE plan_type='process' AND parent_milestone_id IS NULL`.
--
-- Phase 1 (this block): plans (only 'process'/'idea' are actually
-- creatable from the UI yet — 'strategy' is accepted by the CHECK
-- constraint now so the column never needs widening later, but nothing
-- creates one until Phase 3 builds Milestones/Stages), steps,
-- step_prerequisites, plus the `ideas` -> `plans` migration. Deliverables/
-- Minutes of Meeting (Phase 2), Milestones' own CRUD (Phase 3, though the
-- `milestones` table is created now — see the FK note below), and
-- plan_shares (Phase 4) are added in their own later schema blocks — same
-- "add tables as the phase that needs them lands" convention this file
-- already uses for Procurement's Phase 1/Phase 2 tables.
--
-- plans.parent_milestone_id -> milestones(id) and
-- milestones.strategy_plan_id -> plans(id) is a genuine circular
-- reference. Same fix this file already uses for
-- procurement_products.preferred_vendor_id: the column is created plain
-- (no inline FK) here, and the constraint is added once milestones exists.
CREATE TABLE IF NOT EXISTS plans (
  id SERIAL PRIMARY KEY,
  plan_type TEXT NOT NULL CHECK (plan_type IN ('process', 'strategy', 'idea')),
  parent_milestone_id INTEGER,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  start_date DATE,
  -- Duplication ("clone-and-reset-dates") and Idea->Process/Strategy
  -- promotion lineage — both Phase 4 features, columns created now so
  -- Phase 4 needs no migration of its own.
  promoted_from_plan_id INTEGER REFERENCES plans(id) ON DELETE SET NULL,
  duplicated_from_plan_id INTEGER REFERENCES plans(id) ON DELETE SET NULL,
  migrated_from_idea_id INTEGER,
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS plans_plan_type_idx ON plans (plan_type);
CREATE INDEX IF NOT EXISTS plans_parent_milestone_id_idx ON plans (parent_milestone_id);

-- A Strategy's Milestones. Table created now (for the FK pair above to
-- resolve); Milestone CRUD itself is a Phase 3 item. Milestone ordering
-- reuses the exact same prerequisite mechanism as steps, one level up
-- (confirmed 2026-09-18): zero-or-one prerequisite Milestone, enforced if
-- set, unconstrained if not.
CREATE TABLE IF NOT EXISTS milestones (
  id SERIAL PRIMARY KEY,
  strategy_plan_id INTEGER NOT NULL REFERENCES plans(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  sort_order INTEGER NOT NULL DEFAULT 0,
  prerequisite_milestone_id INTEGER REFERENCES milestones(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS milestones_strategy_plan_id_idx ON milestones (strategy_plan_id);

DO $$ BEGIN
  ALTER TABLE plans
    ADD CONSTRAINT plans_parent_milestone_id_fkey
    FOREIGN KEY (parent_milestone_id) REFERENCES milestones(id) ON DELETE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- 0.2.6: start-date hierarchy + stage ordering.
-- A Milestone gets its own start date (Strategy.start_date <= Milestone <=
-- Stage <= step), enforced in src/lib/planStartRules.ts — a child can't
-- start before its parent. A Stage (plan_type='process' row with
-- parent_milestone_id set) can now name ONE prerequisite sibling Stage
-- (same shape as milestones.prerequisite_milestone_id): ordering/graph
-- edge only, deliberately NOT a done-gate.
ALTER TABLE milestones ADD COLUMN IF NOT EXISTS start_date DATE;
ALTER TABLE plans ADD COLUMN IF NOT EXISTS prerequisite_stage_id INTEGER REFERENCES plans(id) ON DELETE SET NULL;

-- Steps: the workflow unit shared by every plan type (and by a Stage,
-- which is just a plan_type='process' plan). Every step is backed by a
-- real `events` row unconditionally (src/lib/events.ts's
-- createEvent/updateEvent, not duplicated) — this is what makes "a linked
-- step and its Calendar entry are the same underlying record"
-- (docs/erp-v3-roadmap.md) literally true, and is required so an
-- assignee who isn't shared on the plan still sees their own step as an
-- ordinary Calendar entry.
-- No separate `title` (or due date/assignee) column here on purpose — the
-- backing `events` row is the single source of truth for those (its own
-- title/end_at-or-start_at/assignee_id), so there's exactly one place to
-- edit them and no risk of the step and its Calendar entry disagreeing.
CREATE TABLE IF NOT EXISTS steps (
  id SERIAL PRIMARY KEY,
  plan_id INTEGER NOT NULL REFERENCES plans(id) ON DELETE CASCADE,
  event_id INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  step_type TEXT NOT NULL CHECK (step_type IN ('task', 'meeting')),
  notes TEXT NOT NULL DEFAULT '',
  -- done/not-done plus Blocked/Skipped/N/A (confirmed 2026-09-18/19) —
  -- 'pending' is the not-done default. Prerequisite/progress semantics
  -- for skipped/na live in src/lib/planSteps.ts (computed live, not
  -- stored): they satisfy downstream prerequisites but are excluded from
  -- the progress percentage.
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'done', 'blocked', 'skipped', 'na')),
  requires_deliverable BOOLEAN NOT NULL DEFAULT false,
  sort_order INTEGER NOT NULL DEFAULT 0,
  completed_at TIMESTAMPTZ,
  completed_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  overdue_reminder_sent_at TIMESTAMPTZ,
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- 0.2.10: "upcoming" (due-soon / starting-soon) reminder, same mark-once-fired
-- pattern as overdue_reminder_sent_at above. Reset when the step's date changes.
ALTER TABLE steps ADD COLUMN IF NOT EXISTS upcoming_reminder_sent_at TIMESTAMPTZ;
CREATE INDEX IF NOT EXISTS steps_plan_id_idx ON steps (plan_id);
CREATE INDEX IF NOT EXISTS steps_event_id_idx ON steps (event_id);
CREATE INDEX IF NOT EXISTS steps_status_idx ON steps (status);

-- Prerequisite graph — a step can wait on more than one prerequisite
-- (confirmed 2026-09-18: "a real graph, not a strict chain"). A plain
-- linear chain is just this table with one row per step.
CREATE TABLE IF NOT EXISTS step_prerequisites (
  step_id INTEGER NOT NULL REFERENCES steps(id) ON DELETE CASCADE,
  prerequisite_step_id INTEGER NOT NULL REFERENCES steps(id) ON DELETE CASCADE,
  PRIMARY KEY (step_id, prerequisite_step_id),
  CHECK (step_id != prerequisite_step_id)
);
CREATE INDEX IF NOT EXISTS step_prerequisites_prerequisite_step_id_idx
  ON step_prerequisites (prerequisite_step_id);

-- 0.2.6: a Meeting step has attendees (the backing event's own
-- event_attendees rows), not an assignee. Any pre-existing meeting step
-- that still carries an assignee has that person moved over to attendees;
-- idempotent — once assignee_id is NULL on every meeting step there's
-- nothing left for either statement to touch.
INSERT INTO event_attendees (event_id, user_id)
  SELECT e.id, e.assignee_id
  FROM steps s JOIN events e ON e.id = s.event_id
  WHERE s.step_type = 'meeting' AND e.assignee_id IS NOT NULL
  ON CONFLICT DO NOTHING;
UPDATE events SET assignee_id = NULL
  WHERE assignee_id IS NOT NULL AND id IN (SELECT event_id FROM steps WHERE step_type = 'meeting');

-- Migration: every existing `ideas` row becomes a plan_type='idea' plan —
-- a real migration, not a parallel system (confirmed 2026-09-18). The old
-- free-text `prerequisites` column has no equivalent in the new
-- step-graph model (it was prose, not structured data), so it's folded
-- into description rather than silently dropped. Migrated Ideas get zero
-- steps — fabricating a workflow for old rows would invent data that
-- never existed; the UI treats an empty workflow as normal. Guarded by
-- migrated_from_idea_id so this block is safely re-runnable. The `ideas`
-- table itself is deliberately NOT dropped here — kept read-only as a
-- safety net for one release, dropped in a follow-up commit once the new
-- module is verified against the real DB.
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_name = 'ideas') THEN
    INSERT INTO plans (plan_type, name, description, start_date, created_by, created_at, updated_at, migrated_from_idea_id)
    SELECT
      'idea',
      i.name,
      CASE WHEN i.prerequisites IS NOT NULL AND i.prerequisites <> ''
        THEN i.description || E'\n\nPrerequisites (migrated): ' || i.prerequisites
        ELSE i.description
      END,
      i.expected_start_date,
      i.created_by,
      i.created_at,
      i.updated_at,
      i.id
    FROM ideas i
    WHERE NOT EXISTS (SELECT 1 FROM plans p WHERE p.migrated_from_idea_id = i.id);
  END IF;
END $$;

-- v3 Phase 2: deliverables + Minutes of Meeting — see
-- docs/erp-v3-roadmap.md's "Process / Strategy / Idea" section and
-- docs/handover.md for the confirmed modeling decisions.

-- A deliverable placeholder on a step: a text answer, or an image/PDF
-- upload, known only after the step happens. A step can have more than
-- one (confirmed 2026-09-18) — each row here is one placeholder, not a
-- cap of one per kind. text_value is only used for kind='text'; image/pdf
-- kinds are filled via step_deliverable_files below instead.
CREATE TABLE IF NOT EXISTS step_deliverable_defs (
  id SERIAL PRIMARY KEY,
  step_id INTEGER NOT NULL REFERENCES steps(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('text', 'image', 'pdf')),
  label TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  text_value TEXT,
  filled_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  filled_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS step_deliverable_defs_step_id_idx ON step_deliverable_defs (step_id);

-- Image/PDF deliverable uploads, versioned: re-uploading inserts a new row
-- rather than overwriting — old versions stay retrievable (confirmed
-- 2026-09-18). First table of its kind in this app — every existing
-- upload (procurement/accounting/avatars) is a single TEXT url column
-- with no history. "Current" version is MAX(version_number) per def,
-- computed live (see lib/planDeliverables.ts), not stored as an
-- is_current flag — same "compute live" precedent this app already uses
-- elsewhere.
CREATE TABLE IF NOT EXISTS step_deliverable_files (
  id SERIAL PRIMARY KEY,
  deliverable_def_id INTEGER NOT NULL REFERENCES step_deliverable_defs(id) ON DELETE CASCADE,
  version_number INTEGER NOT NULL,
  blob_url TEXT NOT NULL,
  file_name TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  size_bytes INTEGER,
  uploaded_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  uploaded_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (deliverable_def_id, version_number)
);
CREATE INDEX IF NOT EXISTS step_deliverable_files_def_id_idx ON step_deliverable_files (deliverable_def_id);

-- Minutes of Meeting, for Meeting-type steps: light structure (confirmed
-- 2026-09-18), distinct from the step's generic `notes` field, and IS
-- that step's deliverable (not a separate concept) — filling this
-- satisfies requires_deliverable for a meeting step, same as filled
-- deliverable defs do for a task step (see lib/planSteps.ts's
-- isDeliverableGateSatisfied). Only `discussion` is required for the gate
-- (confirmed 2026-09-19) — Attendees/Decisions/Action Items stay optional.
-- One per step (a step only has one meeting), so PRIMARY KEY IS
-- step_id — this is also an upsert target, not insert-then-update.
CREATE TABLE IF NOT EXISTS minutes_of_meeting (
  step_id INTEGER PRIMARY KEY REFERENCES steps(id) ON DELETE CASCADE,
  attendees TEXT NOT NULL DEFAULT '',
  discussion TEXT NOT NULL DEFAULT '',
  decisions TEXT NOT NULL DEFAULT '',
  action_items TEXT NOT NULL DEFAULT '',
  filled_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  filled_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- v3 Phase 4: sharing, duplication, promotion — see docs/erp-v3-roadmap.md
-- and docs/handover.md for the confirmed modeling decisions.

-- Who besides Admin-level can view a plan. Confirmed scope override for
-- this build (overrides docs/erp-v3-roadmap.md's "down to Manager-level"
-- language — the app has zero hierarchy/Manager concept: employee_details
-- has only free-text position/department, no manager_id, no departments/
-- teams/projects tables exist anywhere in the schema): Admin picks
-- specific individual users (any role) via multi-select — a superset a
-- later Manager-level auto-expansion can layer on top of with zero
-- rework: that future feature would just insert additional rows here
-- computed from an org-hierarchy lookup, this table's shape doesn't
-- change at all. Keyed on the top-level (parent_milestone_id IS NULL)
-- plan only — sharing a Strategy implicitly grants its Milestones/Stages
-- too (see lib/planShares.ts's canUserViewPlan, which resolves a Stage up
-- to its root Strategy before checking this table).
CREATE TABLE IF NOT EXISTS plan_shares (
  plan_id INTEGER NOT NULL REFERENCES plans(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  shared_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  shared_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (plan_id, user_id)
);
CREATE INDEX IF NOT EXISTS plan_shares_user_id_idx ON plan_shares (user_id);

-- v4 (0.3.5, 2026-09-29): audit trail, pulled forward from
-- docs/structural-fixes.md. Logs changes to Users (account creation +
-- role changes), Accounting (transaction create/approve/reject/delete,
-- financial account create/update/delete, payroll run creation), and
-- employee_details fields. One generic table, not per-table history
-- (confirmed scope with the user).
--
-- entity_type/entity_id is deliberately polymorphic, NOT a real FK: the
-- referenced row can later be deleted outright (a deleted transaction or
-- financial account), and its audit trail must still resolve after that.
-- changed_by IS a real FK (ON DELETE SET NULL, same convention as every
-- other actor column in this schema). changed_by_username is ALSO stored
-- as an immutable snapshot at write time — unlike accounting_transactions'
-- created_by_username (a live LEFT JOIN alias), a stored snapshot is
-- right here because an audit row must stay meaningful forever, including
-- after changed_by goes NULL on account deletion.
CREATE TABLE IF NOT EXISTS audit_log (
  id SERIAL PRIMARY KEY,
  entity_type TEXT NOT NULL, -- 'user' | 'accounting_transaction' | 'financial_account' | 'payroll_run' | 'employee_details'
  entity_id INTEGER NOT NULL,
  field TEXT NOT NULL, -- column name changed, or a lifecycle marker: 'account_created' | 'created' | 'deleted'
  old_value TEXT,
  new_value TEXT,
  changed_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  changed_by_username TEXT,
  changed_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS audit_log_entity_idx ON audit_log (entity_type, entity_id);
CREATE INDEX IF NOT EXISTS audit_log_changed_at_idx ON audit_log (changed_at);
-- 0.5.38: when a job or pay change took (or takes) effect, as HR entered it
-- on the employee form ("Effective from"); changed_at stays the date it was
-- saved. Only set on employee_details rows for job title, position,
-- department and salary; null everywhere else and on older rows. Read by the
-- Employee profile's career and salary history (lib/reports/profileExtras.ts).
ALTER TABLE audit_log ADD COLUMN IF NOT EXISTS effective_date DATE;

-- Who opened or exported sensitive data (0.5.36; docs/erp-v6-roadmap.md
-- "Access log for sensitive data"). audit_log records edits; this records
-- reads: a file opened through /api/files (and refused attempts on a file
-- that exists), and every report download. Written by
-- lib/dataAccessLog.ts, seen on the Super Admin's Data access page, kept
-- 2 years (the daily cron deletes older rows). No IP addresses, by design.
--   kind       'file' | 'report'
--   subject    the file kind (employee-document, vendor-document,
--              transaction-receipt, deliverable) or the report key
--   record_id  the file's row id (files only)
--   allowed    false = a refused attempt (files only)
--   details    JSON: format, filters, row count, attachments, file name
CREATE TABLE IF NOT EXISTS data_access_log (
  id SERIAL PRIMARY KEY,
  accessed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  username TEXT NOT NULL DEFAULT '',
  kind TEXT NOT NULL CHECK (kind IN ('file', 'report')),
  subject TEXT NOT NULL,
  record_id INTEGER,
  allowed BOOLEAN NOT NULL DEFAULT true,
  details JSONB NOT NULL DEFAULT '{}'::jsonb
);
CREATE INDEX IF NOT EXISTS data_access_log_accessed_at_idx ON data_access_log (accessed_at);

-- Failed sign-ins, counted per address ("ip:<address>") and per account
-- ("user:<username>") over 15 minutes (0.5.37; lib/loginRateLimit.ts), so the
-- login lockout holds across every server copy. A successful sign-in clears
-- its rows; the daily cron removes rows whose window ended a day ago.
CREATE TABLE IF NOT EXISTS login_attempts (
  key TEXT PRIMARY KEY,
  failures INTEGER NOT NULL DEFAULT 0,
  window_start TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- One-time codes that unlock a Super Admin account locked by wrong passwords
-- (0.5.39; lib/loginUnlock.ts). Emailed to that account; stored only as a
-- keyed hash; 10 minutes, single use, at most 5 tries per code.
CREATE TABLE IF NOT EXISTS login_unlock_codes (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  code_hash TEXT NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  used_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS login_unlock_codes_user_idx ON login_unlock_codes (user_id, created_at);
CREATE INDEX IF NOT EXISTS data_access_log_user_idx ON data_access_log (user_id);

-- v4: per-record Team/Project narrowing (docs/erp-v4-roadmap.md's
-- "Visibility & access control" — confirmed 2026-09-30). Both nullable —
-- untagged (the default, and every existing row) stays Department-wide
-- visible, identical to today's behavior; nothing here changes visibility
-- until the application code that reads these columns ships alongside it.
-- When team_id is set, it belongs to that team's own project — the write
-- path always fills both together from one Team/Project picker (never
-- lets them independently contradict each other); project_id alone
-- (team_id NULL) means "this Project as a whole, no specific Team."
ALTER TABLE purchase_orders ADD COLUMN IF NOT EXISTS project_id INTEGER REFERENCES projects(id) ON DELETE SET NULL;
ALTER TABLE purchase_orders ADD COLUMN IF NOT EXISTS team_id INTEGER REFERENCES teams(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS purchase_orders_project_id_idx ON purchase_orders (project_id);
CREATE INDEX IF NOT EXISTS purchase_orders_team_id_idx ON purchase_orders (team_id);

ALTER TABLE purchase_requisitions ADD COLUMN IF NOT EXISTS project_id INTEGER REFERENCES projects(id) ON DELETE SET NULL;
ALTER TABLE purchase_requisitions ADD COLUMN IF NOT EXISTS team_id INTEGER REFERENCES teams(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS purchase_requisitions_project_id_idx ON purchase_requisitions (project_id);
CREATE INDEX IF NOT EXISTS purchase_requisitions_team_id_idx ON purchase_requisitions (team_id);

ALTER TABLE inventory_items ADD COLUMN IF NOT EXISTS project_id INTEGER REFERENCES projects(id) ON DELETE SET NULL;
ALTER TABLE inventory_items ADD COLUMN IF NOT EXISTS team_id INTEGER REFERENCES teams(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS inventory_items_project_id_idx ON inventory_items (project_id);
CREATE INDEX IF NOT EXISTS inventory_items_team_id_idx ON inventory_items (team_id);

ALTER TABLE accounting_transactions ADD COLUMN IF NOT EXISTS project_id INTEGER REFERENCES projects(id) ON DELETE SET NULL;
ALTER TABLE accounting_transactions ADD COLUMN IF NOT EXISTS team_id INTEGER REFERENCES teams(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS accounting_transactions_project_id_idx ON accounting_transactions (project_id);
CREATE INDEX IF NOT EXISTS accounting_transactions_team_id_idx ON accounting_transactions (team_id);

ALTER TABLE capital_budgets ADD COLUMN IF NOT EXISTS project_id INTEGER REFERENCES projects(id) ON DELETE SET NULL;
ALTER TABLE capital_budgets ADD COLUMN IF NOT EXISTS team_id INTEGER REFERENCES teams(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS capital_budgets_project_id_idx ON capital_budgets (project_id);
CREATE INDEX IF NOT EXISTS capital_budgets_team_id_idx ON capital_budgets (team_id);

ALTER TABLE issued_invoices ADD COLUMN IF NOT EXISTS project_id INTEGER REFERENCES projects(id) ON DELETE SET NULL;
ALTER TABLE issued_invoices ADD COLUMN IF NOT EXISTS team_id INTEGER REFERENCES teams(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS issued_invoices_project_id_idx ON issued_invoices (project_id);
CREATE INDEX IF NOT EXISTS issued_invoices_team_id_idx ON issued_invoices (team_id);

ALTER TABLE recurring_expenses ADD COLUMN IF NOT EXISTS project_id INTEGER REFERENCES projects(id) ON DELETE SET NULL;
ALTER TABLE recurring_expenses ADD COLUMN IF NOT EXISTS team_id INTEGER REFERENCES teams(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS recurring_expenses_project_id_idx ON recurring_expenses (project_id);
CREATE INDEX IF NOT EXISTS recurring_expenses_team_id_idx ON recurring_expenses (team_id);

ALTER TABLE recurring_income ADD COLUMN IF NOT EXISTS project_id INTEGER REFERENCES projects(id) ON DELETE SET NULL;
ALTER TABLE recurring_income ADD COLUMN IF NOT EXISTS team_id INTEGER REFERENCES teams(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS recurring_income_project_id_idx ON recurring_income (project_id);
CREATE INDEX IF NOT EXISTS recurring_income_team_id_idx ON recurring_income (team_id);

ALTER TABLE expense_budgets ADD COLUMN IF NOT EXISTS project_id INTEGER REFERENCES projects(id) ON DELETE SET NULL;
ALTER TABLE expense_budgets ADD COLUMN IF NOT EXISTS team_id INTEGER REFERENCES teams(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS expense_budgets_project_id_idx ON expense_budgets (project_id);
CREATE INDEX IF NOT EXISTS expense_budgets_team_id_idx ON expense_budgets (team_id);

-- 0.3.13: Organization hierarchy v2 (docs/company-hierarchy.md) — the 43-department
-- list. Adds the 23 new departments: 14 engineering departments under the
-- Head of Engineering, which replace the seeded "Engineering" row, and 9
-- software-side departments under the Chief Technology Officer.
-- "Engineering" is removed only when nothing points at it (employees,
-- projects); otherwise it is left in place for an Admin to reassign and delete.
-- Named Chief Officer and Director roles are NOT new job titles: the
-- structural `chief_officer` key is unique, so each person keeps the generic
-- title and records their specific role in the free-text `position` field.
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM one_time_migrations WHERE key = 'org_hierarchy_v2_departments') THEN
    INSERT INTO departments (name) VALUES
      ('Research & Development'), ('Systems Engineering'), ('Marine & Mechanical Engineering'),
      ('Embedded, Mission Computing, Software, Control & Communications'),
      ('Precision Manufacturing & CNC'), ('Metal Fabrication & Structural Manufacturing'),
      ('Composite Manufacturing'), ('Electronics & Embedded Hardware'),
      ('Electrical, Power & Harness Systems'), ('Battery Assembly, Integration & Testing'),
      ('Payload Integration'), ('System Integration'), ('Testing & Verification'),
      ('Marine Validation & Field Testing'),
      ('Software for Operations'), ('DevOps / Platform Engineering'), ('Software QA & Testing'),
      ('Software R&D'), ('Digital Operating Systems'), ('Communication Systems'),
      ('Data Engineering'), ('Swarm Intelligence'), ('Autonomous Navigation')
    ON CONFLICT DO NOTHING;

    DELETE FROM departments d
      WHERE lower(d.name) = 'engineering'
        AND NOT EXISTS (SELECT 1 FROM employee_details e WHERE e.department_id = d.id)
        AND NOT EXISTS (SELECT 1 FROM projects p WHERE p.department_id = d.id);

    INSERT INTO one_time_migrations (key) VALUES ('org_hierarchy_v2_departments');
  END IF;
END $$;

-- 0.3.15: the 14 engineering departments carry an "(Eng)" prefix, and the
-- "Embedded, Mission Computing, Software, Control & Communications" department
-- is named by its abbreviation, EMSC. Renames the rows created by
-- org_hierarchy_v2_departments. A rename only happens when the old name exists
-- and the new one doesn't, so an existing department is never duplicated.
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM one_time_migrations WHERE key = 'org_hierarchy_v3_eng_prefix') THEN
    UPDATE departments d SET name = m.new_name, updated_at = now()
      FROM (VALUES
        ('Research & Development', '(Eng) Research & Development'),
        ('Systems Engineering', '(Eng) Systems Engineering'),
        ('Marine & Mechanical Engineering', '(Eng) Marine & Mechanical Engineering'),
        ('Embedded, Mission Computing, Software, Control & Communications', '(Eng) EMSC'),
        ('Precision Manufacturing & CNC', '(Eng) Precision Manufacturing & CNC'),
        ('Metal Fabrication & Structural Manufacturing', '(Eng) Metal Fabrication & Structural Manufacturing'),
        ('Composite Manufacturing', '(Eng) Composite Manufacturing'),
        ('Electronics & Embedded Hardware', '(Eng) Electronics & Embedded Hardware'),
        ('Electrical, Power & Harness Systems', '(Eng) Electrical, Power & Harness Systems'),
        ('Battery Assembly, Integration & Testing', '(Eng) Battery Assembly, Integration & Testing'),
        ('Payload Integration', '(Eng) Payload Integration'),
        ('System Integration', '(Eng) System Integration'),
        ('Testing & Verification', '(Eng) Testing & Verification'),
        ('Marine Validation & Field Testing', '(Eng) Marine Validation & Field Testing')
      ) AS m(old_name, new_name)
      WHERE d.name = m.old_name
        AND NOT EXISTS (SELECT 1 FROM departments x WHERE lower(x.name) = lower(m.new_name));

    INSERT INTO one_time_migrations (key) VALUES ('org_hierarchy_v3_eng_prefix');
  END IF;
END $$;

-- 0.3.16: the Director position a Department sits under in the hierarchy
-- (docs/company-hierarchy.md). Set only for the CTO's and Head of Engineering's
-- departments; the department switcher groups those under one entry per
-- Director position. Every other department leaves it NULL and stays flat.
ALTER TABLE departments ADD COLUMN IF NOT EXISTS director_position TEXT;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM one_time_migrations WHERE key = 'org_hierarchy_v4_director_positions') THEN
    UPDATE departments d SET director_position = m.position
      FROM (VALUES
        ('IT', 'Director of IT & Infrastructure'),
        ('Cybersecurity', 'Director of IT & Infrastructure'),
        ('Business Intelligence', 'Director of IT & Infrastructure'),
        ('AI', 'Director of AI & Data'),
        ('Data Engineering', 'Director of AI & Data'),
        ('Swarm Intelligence', 'Director of AI & Data'),
        ('Autonomous Navigation', 'Director of AI & Data'),
        ('Software for Operations', 'Director of Enterprise Software'),
        ('DevOps / Platform Engineering', 'Director of Enterprise Software'),
        ('Software QA & Testing', 'Director of Enterprise Software'),
        ('Software R&D', 'Director of Software R&D'),
        ('Digital Operating Systems', 'Director of Software R&D'),
        ('Communication Systems', 'Director of Software R&D'),
        ('(Eng) Research & Development', 'Director, Engineering & R&D'),
        ('(Eng) Systems Engineering', 'Director, Engineering & R&D'),
        ('(Eng) Marine & Mechanical Engineering', 'Director, Engineering & R&D'),
        ('(Eng) EMSC', 'Director, Engineering & R&D'),
        ('(Eng) Precision Manufacturing & CNC', 'Director, Manufacturing & Fabrication'),
        ('(Eng) Metal Fabrication & Structural Manufacturing', 'Director, Manufacturing & Fabrication'),
        ('(Eng) Composite Manufacturing', 'Director, Manufacturing & Fabrication'),
        ('(Eng) Electronics & Embedded Hardware', 'Director, Manufacturing & Fabrication'),
        ('(Eng) Electrical, Power & Harness Systems', 'Director, Manufacturing & Fabrication'),
        ('(Eng) Battery Assembly, Integration & Testing', 'Director, Manufacturing & Fabrication'),
        ('(Eng) Payload Integration', 'Director, Integration, Test & Validation'),
        ('(Eng) System Integration', 'Director, Integration, Test & Validation'),
        ('(Eng) Testing & Verification', 'Director, Integration, Test & Validation'),
        ('(Eng) Marine Validation & Field Testing', 'Director, Integration, Test & Validation')
      ) AS m(dept_name, position)
      WHERE lower(d.name) = lower(m.dept_name);

    INSERT INTO one_time_migrations (key) VALUES ('org_hierarchy_v4_director_positions');
  END IF;
END $$;

-- 0.3.18: Sales module. Customers and invoices already live in Accounting
-- (customers, issued_invoices); a sales order is what turns into an invoice.
-- Draft -> confirmed -> invoiced, or cancelled from draft/confirmed. Invoicing
-- posts a real issued invoice through createInvoice() and links it back here.
-- (0.5.100: 'relations' added here too. This file is re-run whole, so this
-- line must accept every module there is, or a re-run refuses the rows the
-- 0.5.100 block seeds.)
ALTER TABLE department_modules DROP CONSTRAINT IF EXISTS department_modules_module_key_check;
ALTER TABLE department_modules ADD CONSTRAINT department_modules_module_key_check
  CHECK (module_key IN ('procurement', 'inventory', 'accounting', 'hr', 'sales', 'relations'));

CREATE TABLE IF NOT EXISTS sales_orders (
  id SERIAL PRIMARY KEY,
  order_number TEXT NOT NULL DEFAULT '',
  customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE RESTRICT,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'confirmed', 'invoiced', 'cancelled')),
  currency TEXT NOT NULL DEFAULT 'OMR',
  order_date DATE NOT NULL DEFAULT CURRENT_DATE,
  notes TEXT NOT NULL DEFAULT '',
  invoice_id INTEGER REFERENCES issued_invoices(id) ON DELETE SET NULL,
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS sales_orders_number_idx ON sales_orders (order_number);
CREATE INDEX IF NOT EXISTS sales_orders_customer_idx ON sales_orders (customer_id);
CREATE INDEX IF NOT EXISTS sales_orders_status_idx ON sales_orders (status);

CREATE TABLE IF NOT EXISTS sales_order_items (
  id SERIAL PRIMARY KEY,
  order_id INTEGER NOT NULL REFERENCES sales_orders(id) ON DELETE CASCADE,
  description TEXT NOT NULL DEFAULT '',
  quantity NUMERIC(12, 2) NOT NULL DEFAULT 1,
  unit_price NUMERIC(13, 3) NOT NULL DEFAULT 0,
  line_amount NUMERIC(13, 3) NOT NULL DEFAULT 0,
  sort_order INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS sales_order_items_order_idx ON sales_order_items (order_id);

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM one_time_migrations WHERE key = 'sales_module_seed') THEN
    INSERT INTO department_modules (department_id, module_key)
      SELECT id, 'sales' FROM departments WHERE lower(name) = 'sales'
    ON CONFLICT DO NOTHING;
    INSERT INTO one_time_migrations (key) VALUES ('sales_module_seed');
  END IF;
END $$;

-- 0.3.19: the chief officer each Department reports up to (docs/company-hierarchy.md),
-- for the Chief Officer dashboards. director_position is also filled for the COO's
-- and CFO's Departments (it was set only for CTO's and Head of Engineering's before).
-- The department switcher still groups only the CTO's and Head of Engineering's.
ALTER TABLE departments ADD COLUMN IF NOT EXISTS chief_officer TEXT;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM one_time_migrations WHERE key = 'org_hierarchy_v5_chief_officers') THEN
    UPDATE departments d SET chief_officer = m.chief, director_position = COALESCE(d.director_position, m.position)
      FROM (VALUES
        ('Production', 'COO', 'Director of Operations'),
        ('Maintenance', 'COO', 'Director of Operations'),
        ('Quality Assurance', 'COO', 'Director of Operations'),
        ('Logistics', 'COO', 'Director of Operations'),
        ('HSE', 'COO', 'Director of Operations'),
        ('HR', 'COO', 'Director of People'),
        ('Marketing', 'COO', 'Director of Commercial & Customer'),
        ('Sales', 'COO', 'Director of Commercial & Customer'),
        ('Customer Service', 'COO', 'Director of Commercial & Customer'),
        ('Accounting', 'CFO', 'Director of Finance'),
        ('Procurement', 'CFO', 'Director of Supply Chain & Value'),
        ('Inventory Management', 'CFO', 'Director of Supply Chain & Value'),
        ('Investor & Government Relations', 'CFO', 'Director of Corporate Affairs & Governance'),
        ('Legal', 'CFO', 'Director of Corporate Affairs & Governance'),
        ('Public Relations', 'CFO', 'Director of Corporate Affairs & Governance'),
        ('Internal Audit', 'CFO', 'Director of Corporate Affairs & Governance'),
        ('IT', 'CTO', NULL), ('Cybersecurity', 'CTO', NULL), ('Business Intelligence', 'CTO', NULL),
        ('AI', 'CTO', NULL), ('Data Engineering', 'CTO', NULL), ('Swarm Intelligence', 'CTO', NULL),
        ('Autonomous Navigation', 'CTO', NULL), ('Software for Operations', 'CTO', NULL),
        ('DevOps / Platform Engineering', 'CTO', NULL), ('Software QA & Testing', 'CTO', NULL),
        ('Software R&D', 'CTO', NULL), ('Digital Operating Systems', 'CTO', NULL),
        ('Communication Systems', 'CTO', NULL),
        ('(Eng) Research & Development', 'Head of Engineering', NULL),
        ('(Eng) Systems Engineering', 'Head of Engineering', NULL),
        ('(Eng) Marine & Mechanical Engineering', 'Head of Engineering', NULL),
        ('(Eng) EMSC', 'Head of Engineering', NULL),
        ('(Eng) Precision Manufacturing & CNC', 'Head of Engineering', NULL),
        ('(Eng) Metal Fabrication & Structural Manufacturing', 'Head of Engineering', NULL),
        ('(Eng) Composite Manufacturing', 'Head of Engineering', NULL),
        ('(Eng) Electronics & Embedded Hardware', 'Head of Engineering', NULL),
        ('(Eng) Electrical, Power & Harness Systems', 'Head of Engineering', NULL),
        ('(Eng) Battery Assembly, Integration & Testing', 'Head of Engineering', NULL),
        ('(Eng) Payload Integration', 'Head of Engineering', NULL),
        ('(Eng) System Integration', 'Head of Engineering', NULL),
        ('(Eng) Testing & Verification', 'Head of Engineering', NULL),
        ('(Eng) Marine Validation & Field Testing', 'Head of Engineering', NULL)
      ) AS m(dept_name, chief, position)
      WHERE lower(d.name) = lower(m.dept_name);

    INSERT INTO one_time_migrations (key) VALUES ('org_hierarchy_v5_chief_officers');
  END IF;
END $$;

-- 0.3.23: KPI system, Phase 1 (docs/erp-v5-roadmap.md "HR: KPI / Performance
-- system"). `kpi_periods` is a fixed review cycle (e.g. "Q1 2027"), Admin-level
-- opens one, Super-Admin-only reopens a closed one (same shape as Accounting's
-- period closing). `kpis` is one goal for one employee in one period, set by
-- their manager in the reporting chain (a DIRECT report only — see
-- src/lib/kpi.ts's isDirectReportOf, not the whole subtree) or by Admin-level
-- as a fallback. Scoring columns exist now but have no UI yet — that's Phase 2.
CREATE TABLE IF NOT EXISTS kpi_periods (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  start_date DATE NOT NULL,
  end_date DATE NOT NULL,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'closed')),
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS kpi_periods_name_lower_idx ON kpi_periods (lower(name));

CREATE TABLE IF NOT EXISTS kpis (
  id SERIAL PRIMARY KEY,
  period_id INTEGER NOT NULL REFERENCES kpi_periods(id) ON DELETE CASCADE,
  employee_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  set_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  target TEXT NOT NULL DEFAULT '',
  weight NUMERIC(6, 2),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'scored')),
  score NUMERIC(4, 2) CHECK (score IS NULL OR (score >= 1 AND score <= 5)),
  score_comment TEXT NOT NULL DEFAULT '',
  scored_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  scored_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS kpis_period_idx ON kpis (period_id);
CREATE INDEX IF NOT EXISTS kpis_employee_idx ON kpis (employee_id);

-- Facilities (docs/erp-v5-roadmap.md "Organization structure" — scoped and
-- confirmed 2026-10-12). Physical sites/locations only (offices, warehouses,
-- vessels), not a broader "assets" concept. Two links, both OPTIONAL
-- references that sit alongside the existing free-text fields rather than
-- replacing them: Inventory's `location` (untouched, still free text) and
-- Attendance's check-in (previously no location at all). No migration of
-- existing Inventory rows was attempted — confirmed: too easy to false-match
-- on typos/abbreviations; only new/edited rows ever get a facility_id.
CREATE TABLE IF NOT EXISTS facilities (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  address TEXT NOT NULL DEFAULT '',
  facility_type TEXT NOT NULL DEFAULT 'office', -- office | warehouse | vessel
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS facilities_name_lower_idx ON facilities (lower(name));

ALTER TABLE inventory_items ADD COLUMN IF NOT EXISTS facility_id INTEGER REFERENCES facilities(id) ON DELETE SET NULL;
-- One check-in's Facility, picked at check-in time (defaults to the
-- employee's usual_facility_id below, but can be overridden per day).
ALTER TABLE attendance_records ADD COLUMN IF NOT EXISTS facility_id INTEGER REFERENCES facilities(id) ON DELETE SET NULL;
-- The Facility a check-in defaults to for this employee; null means no
-- default, so check-in asks every time (if any Facility exists at all).
ALTER TABLE employee_details ADD COLUMN IF NOT EXISTS usual_facility_id INTEGER REFERENCES facilities(id) ON DELETE SET NULL;

-- Error reports (0.3.45) — the "Report the issue" button on the error
-- boundary page (src/app/error.tsx). Same shape/conventions as audit_log
-- above: reported_by is a real FK (ON DELETE SET NULL) paired with a
-- stored reported_by_username snapshot, since a report must stay
-- meaningful even after the reporting account is later deleted.
-- error_message/error_digest/path/user_agent are captured automatically
-- from the error boundary and the browser; user_message is the reporter's
-- own optional note. status/resolved_* added same day, before this table
-- ever shipped — without it the Super Admin's dashboard panel would just
-- accumulate every report forever with no way to clear fixed/noise ones.
-- Same resolved_by/resolved_by_username snapshot pairing as reported_by.
CREATE TABLE IF NOT EXISTS error_reports (
  id SERIAL PRIMARY KEY,
  error_message TEXT NOT NULL,
  error_digest TEXT,
  path TEXT,
  user_agent TEXT,
  user_message TEXT,
  reported_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  reported_by_username TEXT,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'resolved', 'ignored')),
  resolved_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  resolved_by_username TEXT,
  resolved_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS error_reports_created_at_idx ON error_reports (created_at);
CREATE INDEX IF NOT EXISTS error_reports_status_idx ON error_reports (status);

-- Employee Productivity & Discipline KPIs (0.4.x, docs/erp-v5-roadmap.md) —
-- Phase 1. A deliberately different shape from the goal-based `kpis` table
-- above: there's no per-employee "goal" to set first, scores against a
-- fixed, shared set of dimensions ARE the whole artifact. Scoped via
-- AskUserQuestion: a "Discipline" tab on the same KPI page, reusing
-- kpi_periods' open/closed period pattern (hence `kind`, not a separate
-- periods table) but on its own monthly cadence, not Goals' — `kind` lets
-- one period list serve both without the two ever being confused for each
-- other. Per-dimension scale (not forced uniform): 8 "auto" dimensions are
-- computed live from data that already exists (attendance, leave, plan
-- steps, goal-based KPI scores — see src/lib/disciplineKpi.ts) and are
-- NEVER stored as rows here, same "derive, don't duplicate" rule the rest
-- of the org hierarchy already follows; only the 16 "rated" dimensions
-- (hand-scored monthly by the same reporting-chain reviewer as Goals) get a
-- discipline_scores row.
ALTER TABLE kpi_periods ADD COLUMN IF NOT EXISTS kind TEXT NOT NULL DEFAULT 'goals' CHECK (kind IN ('goals', 'discipline'));
DROP INDEX IF EXISTS kpi_periods_name_lower_idx;
CREATE UNIQUE INDEX IF NOT EXISTS kpi_periods_name_lower_kind_idx ON kpi_periods (lower(name), kind);

CREATE TABLE IF NOT EXISTS discipline_dimensions (
  id SERIAL PRIMARY KEY,
  key TEXT UNIQUE NOT NULL,
  label TEXT NOT NULL,
  category TEXT NOT NULL CHECK (category IN ('auto', 'rated')),
  scale TEXT NOT NULL CHECK (scale IN ('percentage', 'rating_1_5')),
  sort_order INTEGER NOT NULL DEFAULT 0
);

INSERT INTO discipline_dimensions (key, label, category, scale, sort_order) VALUES
  ('punctuality', 'Punctuality', 'auto', 'percentage', 1),
  ('attendance', 'Attendance / Presence Rate', 'auto', 'percentage', 2),
  ('unplanned_absence', 'Unplanned Absence Rate', 'auto', 'percentage', 3),
  ('leave_utilization', 'Leave Utilization', 'auto', 'percentage', 4),
  ('task_completion', 'Task / Step Completion Rate', 'auto', 'percentage', 5),
  ('on_time_delivery', 'On-Time Delivery', 'auto', 'percentage', 6),
  ('goal_achievement', 'Goal Achievement Rate', 'auto', 'percentage', 7),
  ('overtime_pattern', 'Overtime Pattern', 'auto', 'percentage', 8),
  ('focus', 'Focus', 'rated', 'rating_1_5', 9),
  ('engagement', 'Engagement', 'rated', 'rating_1_5', 10),
  ('work_quality', 'Work Quality', 'rated', 'rating_1_5', 11),
  ('behaviour', 'Behaviour', 'rated', 'rating_1_5', 12),
  ('communication', 'Communication / Collaboration', 'rated', 'rating_1_5', 13),
  ('initiative', 'Initiative / Proactiveness', 'rated', 'rating_1_5', 14),
  ('policy_compliance', 'Policy & Compliance Adherence', 'rated', 'rating_1_5', 15),
  ('teamwork', 'Teamwork', 'rated', 'rating_1_5', 16),
  ('reliability', 'Reliability / Dependability', 'rated', 'rating_1_5', 17),
  ('professionalism', 'Professionalism / Conduct', 'rated', 'rating_1_5', 18),
  ('problem_solving', 'Problem-Solving', 'rated', 'rating_1_5', 19),
  ('adaptability', 'Adaptability / Flexibility', 'rated', 'rating_1_5', 20),
  ('time_management', 'Time Management', 'rated', 'rating_1_5', 21),
  ('leadership', 'Leadership', 'rated', 'rating_1_5', 22),
  ('safety_compliance', 'Safety Compliance', 'rated', 'rating_1_5', 23),
  ('customer_satisfaction', 'Customer / Stakeholder Satisfaction', 'rated', 'rating_1_5', 24)
ON CONFLICT (key) DO NOTHING;

CREATE TABLE IF NOT EXISTS discipline_scores (
  id SERIAL PRIMARY KEY,
  period_id INTEGER NOT NULL REFERENCES kpi_periods(id) ON DELETE CASCADE,
  employee_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  dimension_id INTEGER NOT NULL REFERENCES discipline_dimensions(id) ON DELETE CASCADE,
  score NUMERIC(5, 2) NOT NULL,
  comment TEXT NOT NULL DEFAULT '',
  scored_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  scored_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (period_id, employee_id, dimension_id)
);

-- Org-hierarchy dashboard redesign (Department -> Director -> Chief
-- Officer -> CEO) — real department attribution for the four
-- transactional modules that previously had none at all, so a
-- department's dashboard can finally show that department's own figures
-- instead of company-wide totals (every other panel already did this
-- correctly via projects.department_id). purchase_orders, inventory_items
-- and accounting_transactions already carry nullable project_id/team_id
-- (v4's per-record Team/Project narrowing, lib/orgScope.ts) and
-- projects.department_id is NOT NULL, so a record already tagged with a
-- Project is already transitively department-attributable — this column
-- is the explicit fallback for the (common) untagged case, and the
-- backfill below fills it in for free wherever a project/team link
-- already exists. sales_orders has no project/team concept at all, so its
-- department_id is always explicit, never derived.
ALTER TABLE purchase_orders ADD COLUMN IF NOT EXISTS department_id INTEGER REFERENCES departments(id) ON DELETE SET NULL;
ALTER TABLE inventory_items ADD COLUMN IF NOT EXISTS department_id INTEGER REFERENCES departments(id) ON DELETE SET NULL;
ALTER TABLE accounting_transactions ADD COLUMN IF NOT EXISTS department_id INTEGER REFERENCES departments(id) ON DELETE SET NULL;
ALTER TABLE sales_orders ADD COLUMN IF NOT EXISTS department_id INTEGER REFERENCES departments(id) ON DELETE SET NULL;

UPDATE purchase_orders po SET department_id = p.department_id
  FROM projects p WHERE po.project_id = p.id AND po.department_id IS NULL;
UPDATE purchase_orders po SET department_id = p.department_id
  FROM teams t JOIN projects p ON p.id = t.project_id
  WHERE po.team_id = t.id AND po.department_id IS NULL;

UPDATE inventory_items it SET department_id = p.department_id
  FROM projects p WHERE it.project_id = p.id AND it.department_id IS NULL;
UPDATE inventory_items it SET department_id = p.department_id
  FROM teams t JOIN projects p ON p.id = t.project_id
  WHERE it.team_id = t.id AND it.department_id IS NULL;

UPDATE accounting_transactions tx SET department_id = p.department_id
  FROM projects p WHERE tx.project_id = p.id AND tx.department_id IS NULL;
UPDATE accounting_transactions tx SET department_id = p.department_id
  FROM teams t JOIN projects p ON p.id = t.project_id
  WHERE tx.team_id = t.id AND tx.department_id IS NULL;

CREATE INDEX IF NOT EXISTS purchase_orders_department_id_idx ON purchase_orders (department_id);
CREATE INDEX IF NOT EXISTS inventory_items_department_id_idx ON inventory_items (department_id);
CREATE INDEX IF NOT EXISTS accounting_transactions_department_id_idx ON accounting_transactions (department_id);
CREATE INDEX IF NOT EXISTS sales_orders_department_id_idx ON sales_orders (department_id);
CREATE INDEX IF NOT EXISTS discipline_scores_period_employee_idx ON discipline_scores (period_id, employee_id);

-- 0.4.33: Chief Officer / CEO positions written out in full, from one fixed
-- list (lib/orgDisplay.ts's CHIEF_OFFICERS / CEO_POSITION; docs/erp-v5-roadmap.md,
-- "fixed Chief Officer / CEO positions"). The short codes become the full
-- titles everywhere they're stored: a Department's chief_officer, a Chief
-- Officer's position, and the CEO's position (always "Chief Executive Officer").
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM one_time_migrations WHERE key = 'chief_officer_full_titles') THEN
    UPDATE departments SET chief_officer = CASE chief_officer
        WHEN 'CTO' THEN 'Chief Technology Officer'
        WHEN 'COO' THEN 'Chief Operating Officer'
        WHEN 'CFO' THEN 'Chief Financial Officer'
      END
      WHERE chief_officer IN ('CTO', 'COO', 'CFO');

    UPDATE employee_details ed SET position = CASE upper(trim(ed.position))
        WHEN 'CTO' THEN 'Chief Technology Officer'
        WHEN 'COO' THEN 'Chief Operating Officer'
        WHEN 'CFO' THEN 'Chief Financial Officer'
      END
      FROM job_titles jt
      WHERE jt.id = ed.job_title_id AND jt.structural_key = 'chief_officer'
        AND upper(trim(ed.position)) IN ('CTO', 'COO', 'CFO');

    UPDATE employee_details ed SET position = 'Chief Executive Officer'
      FROM job_titles jt
      WHERE jt.id = ed.job_title_id AND jt.structural_key = 'ceo';

    INSERT INTO one_time_migrations (key) VALUES ('chief_officer_full_titles');
  END IF;
END $$;

-- 0.4.79: save keys for "create" forms (lib/saveKey.ts, lib/saveKeyServer.ts)
-- — shipped in the "Big Push: 0.4.70+8" commit, recorded as 0.4.79. `scope`
-- is the form type plus the URL it posted to (0.4.81).
-- Each opened form sends one random key with every save attempt; the first
-- request claims it here and its reply is stored, so a retry after a lost
-- reply gets that reply back instead of creating the record a second time.
-- body_hash is a hash of what the form sent: a retry with different contents
-- is not answered with the first reply. response stays NULL while the first
-- request is running, or if it failed in a way that may have left the record
-- behind (a retry is then told to check the list first). Rows older than a
-- week are cleared by the helper.
CREATE TABLE IF NOT EXISTS request_keys (
  key TEXT PRIMARY KEY,
  user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
  scope TEXT NOT NULL,
  body_hash TEXT NOT NULL,
  response JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 0.4.73 (docs/erp-v5-roadmap.md, "Calendar ↔ Strategy", phase 2): one
-- status list for every meeting and task, stored on the event. Before, a
-- Calendar task had events.status (backlog/pending/in_progress/
-- review_needed/closed) and a Strategy step had its own steps.status
-- (pending/done/blocked/skipped/na), kept apart. Now events.status is the
-- only one: backlog, pending, in_progress, review_needed, blocked, done,
-- skipped, na (lib/itemStatus.ts). "closed" became "done". When it became
-- Done, and by whom, moved to the event too (was steps.completed_at/by).
-- steps.status / completed_at / completed_by are no longer read or written;
-- left in place until production has run this, then they can be dropped.
ALTER TABLE events ADD COLUMN IF NOT EXISTS completed_at TIMESTAMPTZ;
ALTER TABLE events ADD COLUMN IF NOT EXISTS completed_by INTEGER REFERENCES users(id) ON DELETE SET NULL;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM one_time_migrations WHERE key = 'one_item_status') THEN
    -- A step that's finished or blocked: the step's status wins (it's what
    -- plan progress and prerequisites were counting), with its completion.
    UPDATE events e SET status = s.status, completed_at = s.completed_at, completed_by = s.completed_by
      FROM steps s
      WHERE s.event_id = e.id AND s.status IN ('done', 'blocked', 'skipped', 'na');
    -- A step still pending keeps its event's progress (backlog/pending/in
    -- progress/review). A Calendar "closed" on it can't become Done — the
    -- step's own Done gate never passed — so it waits for review instead.
    -- A meeting's unused 'backlog' becomes 'pending'.
    UPDATE events e SET status = CASE
        WHEN e.status = 'closed' THEN 'review_needed'
        WHEN e.type = 'meeting' AND e.status = 'backlog' THEN 'pending'
        ELSE e.status END
      FROM steps s
      WHERE s.event_id = e.id AND s.status = 'pending';
    -- Plain Calendar items. When a closed task was closed was never
    -- recorded, so its completed_at stays empty.
    UPDATE events SET status = 'done' WHERE status = 'closed';
    UPDATE events SET status = 'pending' WHERE type = 'meeting' AND status = 'backlog';
    INSERT INTO one_time_migrations (key) VALUES ('one_item_status');
  END IF;
END $$;

ALTER TABLE events DROP CONSTRAINT IF EXISTS events_status_check;

-- 0.5.0: a meeting has its own statuses — Pending, Attending Now, Attended,
-- Cancelled (the user: "it should only have pending, attending now,
-- attended, cancelled"); a task keeps the list above. Attended is a
-- meeting's Done, Cancelled its Skipped (lib/itemStatus.ts). Existing
-- meetings move across here — after the old CHECK is dropped, before the
-- per-type one is added: In Progress → Attending Now, Done → Attended,
-- Skipped/N/A → Cancelled, anything else → Pending. Only an Attended
-- meeting keeps a completed_at.
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM one_time_migrations WHERE key = 'meeting_statuses') THEN
    UPDATE events SET status = CASE status
        WHEN 'in_progress' THEN 'attending'
        WHEN 'done' THEN 'attended'
        WHEN 'skipped' THEN 'cancelled'
        WHEN 'na' THEN 'cancelled'
        ELSE 'pending' END
      WHERE type = 'meeting' AND status NOT IN ('pending', 'attending', 'attended', 'cancelled');
    UPDATE events SET completed_at = NULL, completed_by = NULL
      WHERE type = 'meeting' AND status <> 'attended' AND completed_at IS NOT NULL;
    INSERT INTO one_time_migrations (key) VALUES ('meeting_statuses');
  END IF;
END $$;

ALTER TABLE events ADD CONSTRAINT events_status_check CHECK (
  (type = 'task' AND status IN ('backlog', 'pending', 'in_progress', 'review_needed', 'blocked', 'done', 'skipped', 'na'))
  OR (type = 'meeting' AND status IN ('pending', 'attending', 'attended', 'cancelled'))
);

-- 0.4.74 (docs/erp-v5-roadmap.md, "Calendar ↔ Strategy", phase 3): Minutes
-- of Meeting and required deliverables belong to the event, so a plain
-- Calendar meeting/task can have them too, not only a Strategy step. The
-- tables keep their names; their key moves from step_id to event_id (a
-- step's event is steps.event_id), and "requires a deliverable" moves to
-- events.requires_deliverable (for a meeting: its minutes must be filled
-- before Done). step_id / steps.requires_deliverable are no longer read or
-- written; left in place until production has run this, then droppable.
ALTER TABLE events ADD COLUMN IF NOT EXISTS requires_deliverable BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE minutes_of_meeting ADD COLUMN IF NOT EXISTS event_id INTEGER REFERENCES events(id) ON DELETE CASCADE;
ALTER TABLE step_deliverable_defs ADD COLUMN IF NOT EXISTS event_id INTEGER REFERENCES events(id) ON DELETE CASCADE;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM one_time_migrations WHERE key = 'work_on_events') THEN
    UPDATE events e SET requires_deliverable = s.requires_deliverable FROM steps s WHERE s.event_id = e.id;
    UPDATE minutes_of_meeting m SET event_id = s.event_id FROM steps s WHERE s.id = m.step_id;
    UPDATE step_deliverable_defs d SET event_id = s.event_id FROM steps s WHERE s.id = d.step_id;
    ALTER TABLE minutes_of_meeting DROP CONSTRAINT IF EXISTS minutes_of_meeting_pkey;
    ALTER TABLE minutes_of_meeting ALTER COLUMN step_id DROP NOT NULL;
    ALTER TABLE minutes_of_meeting ALTER COLUMN event_id SET NOT NULL;
    ALTER TABLE minutes_of_meeting ADD PRIMARY KEY (event_id);
    ALTER TABLE step_deliverable_defs ALTER COLUMN step_id DROP NOT NULL;
    ALTER TABLE step_deliverable_defs ALTER COLUMN event_id SET NOT NULL;
    INSERT INTO one_time_migrations (key) VALUES ('work_on_events');
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS step_deliverable_defs_event_id_idx ON step_deliverable_defs (event_id);

-- 0.4.75 (docs/erp-v5-roadmap.md, "Calendar ↔ Strategy", phase 4): one
-- reminder sweep over every meeting/task (lib/itemReminders.ts) instead of
-- Calendar's and Strategy's separate ones. Reminder state lives on the
-- event: start_reminder_sent_at (a meeting's "starting soon"),
-- end_reminder_sent_at (a task's "due soon") and, new here,
-- overdue_reminder_sent_at. steps.upcoming_reminder_sent_at /
-- overdue_reminder_sent_at are no longer read or written.
ALTER TABLE events ADD COLUMN IF NOT EXISTS overdue_reminder_sent_at TIMESTAMPTZ;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM one_time_migrations WHERE key = 'reminders_on_events') THEN
    -- A Strategy step's reminders already sent stay sent.
    UPDATE events e SET overdue_reminder_sent_at = s.overdue_reminder_sent_at
      FROM steps s WHERE s.event_id = e.id AND s.overdue_reminder_sent_at IS NOT NULL;
    UPDATE events e SET start_reminder_sent_at = COALESCE(e.start_reminder_sent_at, s.upcoming_reminder_sent_at)
      FROM steps s WHERE s.event_id = e.id AND e.type = 'meeting' AND s.upcoming_reminder_sent_at IS NOT NULL;
    UPDATE events e SET end_reminder_sent_at = COALESCE(e.end_reminder_sent_at, s.upcoming_reminder_sent_at)
      FROM steps s WHERE s.event_id = e.id AND e.type = 'task' AND s.upcoming_reminder_sent_at IS NOT NULL;
    -- Overdue reminders are new for plain Calendar items, and only items
    -- due after this ships get one (the user's call, 2026-11-16): every
    -- plain item already past its due moment counts as reminded. (Due: a
    -- task's end time; a meeting's end, or its start if it has no end.)
    UPDATE events e SET overdue_reminder_sent_at = now()
      WHERE e.overdue_reminder_sent_at IS NULL
        AND NOT EXISTS (SELECT 1 FROM steps s WHERE s.event_id = e.id)
        AND COALESCE(e.end_at, e.start_at) < now();
    INSERT INTO one_time_migrations (key) VALUES ('reminders_on_events');
  END IF;
END $$;

-- 0.4.76 (docs/erp-v5-roadmap.md, "Calendar ↔ Strategy", phase 5): one
-- description per meeting/task. A Strategy step had its own `notes` beside
-- its event's description (which the plan page never showed); the user's
-- call, 2026-11-16: merge them. Where both have text they're joined with a
-- blank line, description first. steps.notes is no longer read or written;
-- left in place until production has run this, then droppable.
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM one_time_migrations WHERE key = 'notes_into_description') THEN
    UPDATE events e SET description = CASE
        WHEN trim(e.description) = '' THEN s.notes
        ELSE e.description || E'\n\n' || s.notes END
      FROM steps s
      WHERE s.event_id = e.id AND trim(s.notes) <> '';
    INSERT INTO one_time_migrations (key) VALUES ('notes_into_description');
  END IF;
END $$;

-- 0.4.77: when the assignee handed a task in — the moment it last entered
-- Review Needed. Kept when it's then finished (Done/Skipped/N/A), cleared
-- if it's sent back to an earlier status, so a resubmission counts from the
-- new hand-in. The HR discipline KPI's on-time delivery counts a Done task
-- as on time by this (falling back to completed_at when it was marked Done
-- without going through review) — the user's call, 2026-11-16: only the
-- manager's Done finishes it, but the time it took runs to the hand-in,
-- not to when the manager got round to approving it. No backfill: there's
-- no record of when existing items entered review.
ALTER TABLE events ADD COLUMN IF NOT EXISTS review_requested_at TIMESTAMPTZ;

-- 0.5.14 (docs/erp-v6-roadmap.md, "Imports"): one row per CSV import that
-- was saved, written in the same transaction as the import itself, so it
-- exists only if the rows went in. Scoped 2026-11-22: "same as the form, but
-- there should be a record who did it". Shown on the /imports page (Admin
-- sees all; everyone else their own).
CREATE TABLE IF NOT EXISTS import_runs (
  id SERIAL PRIMARY KEY,
  import_type TEXT NOT NULL,
  file_name TEXT NOT NULL DEFAULT '',
  update_existing BOOLEAN NOT NULL DEFAULT false,
  row_count INTEGER NOT NULL,
  added_count INTEGER NOT NULL,
  updated_count INTEGER NOT NULL,
  imported_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  imported_by_username TEXT NOT NULL,
  imported_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS import_runs_imported_at_idx ON import_runs (imported_at DESC);

-- 0.5.43 (docs/erp-v6-roadmap.md, "F4 build plan: the double-entry
-- ledger", slice 1): the general ledger. Scoped 2026-11-28: accrual basis,
-- the SeaGuard starter chart, convert all history (slice 3), Super Admin
-- only edits the chart and posts manual journals until F1.
--
-- gl_accounts: the chart of accounts. A group (is_group) is a heading that
-- takes no postings. system_key names the accounts the automatic postings
-- look up by role (lib/gl/glDisplay.ts's GL_SYSTEM_KEYS). An account that has
-- postings is never deleted, only made inactive.
CREATE TABLE IF NOT EXISTS gl_accounts (
  id SERIAL PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  account_type TEXT NOT NULL CHECK (account_type IN ('asset', 'liability', 'equity', 'income', 'expense')),
  parent_id INTEGER REFERENCES gl_accounts(id) ON DELETE RESTRICT,
  is_group BOOLEAN NOT NULL DEFAULT false,
  system_key TEXT UNIQUE,
  is_active BOOLEAN NOT NULL DEFAULT true,
  description TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- One journal entry; its lines are in gl_journal_lines. source_type /
-- source_id / source_event say what posted it (manual, a ledger transaction,
-- an invoice being sent or paid ...; slice 2). A reversal is its own entry
-- pointing at the one it reverses; an entry is reversed at most once.
-- created_by is a plain id plus a username snapshot, not a foreign key: a
-- deleted user must not try to rewrite posted entries (see the triggers).
CREATE TABLE IF NOT EXISTS gl_journal_entries (
  id SERIAL PRIMARY KEY,
  entry_date DATE NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  source_type TEXT NOT NULL DEFAULT 'manual',
  source_id INTEGER,
  source_event TEXT NOT NULL DEFAULT '',
  reverses_entry_id INTEGER REFERENCES gl_journal_entries(id) ON DELETE RESTRICT,
  created_by INTEGER,
  created_by_username TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS gl_journal_entries_date_idx ON gl_journal_entries (entry_date DESC, id DESC);
CREATE INDEX IF NOT EXISTS gl_journal_entries_source_idx ON gl_journal_entries (source_type, source_id);
CREATE UNIQUE INDEX IF NOT EXISTS gl_journal_entries_reversed_once_idx
  ON gl_journal_entries (reverses_entry_id) WHERE reverses_entry_id IS NOT NULL;

-- One line. Every line of an entry is in one currency: debit / credit are
-- in that currency, debit_base / credit_base in the base currency (rial, 3
-- decimals) at rate_to_base. Exactly one side is non-zero. The cost-center
-- tags (A8) are plain ids, not foreign keys, for the same reason as
-- created_by: deleting a Department, Project or Team must not rewrite
-- posted lines.
CREATE TABLE IF NOT EXISTS gl_journal_lines (
  id SERIAL PRIMARY KEY,
  entry_id INTEGER NOT NULL REFERENCES gl_journal_entries(id) ON DELETE CASCADE,
  line_no INTEGER NOT NULL,
  account_id INTEGER NOT NULL REFERENCES gl_accounts(id) ON DELETE RESTRICT,
  description TEXT NOT NULL DEFAULT '',
  currency TEXT NOT NULL,
  debit NUMERIC(15, 3) NOT NULL DEFAULT 0 CHECK (debit >= 0),
  credit NUMERIC(15, 3) NOT NULL DEFAULT 0 CHECK (credit >= 0),
  rate_to_base NUMERIC(18, 6) NOT NULL CHECK (rate_to_base > 0),
  debit_base NUMERIC(16, 3) NOT NULL DEFAULT 0 CHECK (debit_base >= 0),
  credit_base NUMERIC(16, 3) NOT NULL DEFAULT 0 CHECK (credit_base >= 0),
  department_id INTEGER,
  project_id INTEGER,
  team_id INTEGER,
  CHECK ((debit > 0) <> (credit > 0)),
  UNIQUE (entry_id, line_no)
);
CREATE INDEX IF NOT EXISTS gl_journal_lines_account_idx ON gl_journal_lines (account_id);

-- Enforced by the database, not only the app: when a transaction that wrote
-- an entry or its lines commits, every entry it touched has at least two
-- lines and balances in the base currency. Deferred, so the entry and its
-- lines can be inserted one after the other.
CREATE OR REPLACE FUNCTION gl_assert_entry_balanced(eid INTEGER) RETURNS void LANGUAGE plpgsql AS $$
DECLARE
  n INTEGER;
  dr NUMERIC;
  cr NUMERIC;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM gl_journal_entries WHERE id = eid) THEN
    RETURN;
  END IF;
  SELECT COUNT(*), COALESCE(SUM(debit_base), 0), COALESCE(SUM(credit_base), 0)
    INTO n, dr, cr FROM gl_journal_lines WHERE entry_id = eid;
  IF n < 2 THEN
    RAISE EXCEPTION 'Journal entry % needs at least two lines', eid USING ERRCODE = 'check_violation';
  END IF;
  IF dr <> cr THEN
    RAISE EXCEPTION 'Journal entry % does not balance: debits % and credits %', eid, dr, cr
      USING ERRCODE = 'check_violation';
  END IF;
END $$;

CREATE OR REPLACE FUNCTION gl_check_entry_on_entry() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM gl_assert_entry_balanced(NEW.id);
  RETURN NULL;
END $$;

CREATE OR REPLACE FUNCTION gl_check_entry_on_line() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM gl_assert_entry_balanced(NEW.entry_id);
  RETURN NULL;
END $$;

DROP TRIGGER IF EXISTS gl_journal_entries_balanced ON gl_journal_entries;
CREATE CONSTRAINT TRIGGER gl_journal_entries_balanced AFTER INSERT ON gl_journal_entries
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION gl_check_entry_on_entry();
DROP TRIGGER IF EXISTS gl_journal_lines_balanced ON gl_journal_lines;
CREATE CONSTRAINT TRIGGER gl_journal_lines_balanced AFTER INSERT ON gl_journal_lines
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION gl_check_entry_on_line();

-- Posted entries and lines are never edited or deleted: a mistake is
-- corrected by a reversing entry. The one way past this is a transaction
-- that first runs SET LOCAL gl.maintenance = 'on', for a deliberate,
-- reviewed data repair, or a test removing only its own tagged rows.
CREATE OR REPLACE FUNCTION gl_block_changes() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF current_setting('gl.maintenance', true) = 'on' THEN
    RETURN COALESCE(NEW, OLD);
  END IF;
  RAISE EXCEPTION 'Posted journal entries can''t be changed or deleted; reverse the entry instead'
    USING ERRCODE = 'restrict_violation';
END $$;

DROP TRIGGER IF EXISTS gl_journal_entries_immutable ON gl_journal_entries;
CREATE TRIGGER gl_journal_entries_immutable BEFORE UPDATE OR DELETE ON gl_journal_entries
  FOR EACH ROW EXECUTE FUNCTION gl_block_changes();
DROP TRIGGER IF EXISTS gl_journal_lines_immutable ON gl_journal_lines;
CREATE TRIGGER gl_journal_lines_immutable BEFORE UPDATE OR DELETE ON gl_journal_lines
  FOR EACH ROW EXECUTE FUNCTION gl_block_changes();

-- The SeaGuard starter chart, seeded once. Codes are four digits; a
-- non-group account's parent is the nearest group whose code it starts
-- with (1110 -> 1100 -> 1000), set by the UPDATE below. Kept in step with
-- lib/gl/glDisplay.ts's GL_SYSTEM_KEYS by lib/gl/starterChart.test.ts.
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM one_time_migrations WHERE key = 'gl_starter_chart_v1') THEN
    INSERT INTO gl_accounts (code, name, account_type, is_group, system_key) VALUES
      ('1000', 'Assets', 'asset', true, NULL),
      ('1100', 'Cash and bank', 'asset', true, NULL),
      ('1110', 'Bank — main account', 'asset', false, 'bank_default'),
      ('1120', 'Petty cash', 'asset', false, 'cash_default'),
      ('1200', 'Receivables', 'asset', true, NULL),
      ('1210', 'Trade receivables', 'asset', false, 'receivables'),
      ('1220', 'Other receivables', 'asset', false, NULL),
      ('1230', 'Staff advances', 'asset', false, 'staff_advances'),
      ('1300', 'Inventory', 'asset', true, NULL),
      ('1310', 'Raw materials and components', 'asset', false, 'inventory'),
      ('1320', 'Work in progress', 'asset', false, NULL),
      ('1330', 'Finished platforms', 'asset', false, NULL),
      ('1340', 'Spare parts stock', 'asset', false, NULL),
      ('1400', 'Prepayments and deposits', 'asset', true, NULL),
      ('1410', 'Prepaid expenses', 'asset', false, NULL),
      ('1420', 'Deposits and guarantees', 'asset', false, NULL),
      ('1500', 'Tax receivable', 'asset', true, NULL),
      ('1510', 'Input VAT recoverable', 'asset', false, 'vat_input'),
      ('1600', 'Property, plant and equipment', 'asset', true, NULL),
      ('1610', 'Machinery and workshop equipment', 'asset', false, NULL),
      ('1620', 'Test and measurement equipment', 'asset', false, NULL),
      ('1630', 'IT equipment', 'asset', false, NULL),
      ('1640', 'Vehicles and boats', 'asset', false, NULL),
      ('1650', 'Furniture and fittings', 'asset', false, NULL),
      ('1690', 'Accumulated depreciation', 'asset', false, 'accumulated_depreciation'),
      ('1700', 'Intangible assets', 'asset', true, NULL),
      ('1710', 'Software licenses', 'asset', false, NULL),
      ('1720', 'Capitalized development costs', 'asset', false, NULL),
      ('1990', 'Suspense — to be cleared', 'asset', false, 'suspense'),
      ('2000', 'Liabilities', 'liability', true, NULL),
      ('2100', 'Payables', 'liability', true, NULL),
      ('2110', 'Trade payables', 'liability', false, 'payables'),
      ('2120', 'Accrued expenses', 'liability', false, NULL),
      ('2130', 'Goods received not invoiced', 'liability', false, 'grni'),
      ('2200', 'Taxes payable', 'liability', true, NULL),
      ('2210', 'Output VAT payable', 'liability', false, 'vat_output'),
      ('2220', 'Income tax payable', 'liability', false, NULL),
      ('2300', 'Payroll liabilities', 'liability', true, NULL),
      ('2310', 'Salaries payable', 'liability', false, 'salaries_payable'),
      ('2320', 'Social insurance payable', 'liability', false, 'social_insurance_payable'),
      ('2400', 'Customer advances and deferred revenue', 'liability', true, NULL),
      ('2410', 'Customer advances', 'liability', false, NULL),
      ('2420', 'Deferred subscription revenue', 'liability', false, NULL),
      ('2500', 'Loans', 'liability', true, NULL),
      ('2510', 'Investor loans', 'liability', false, 'investor_loans'),
      ('2520', 'Bank loans', 'liability', false, 'bank_loans'),
      ('3000', 'Equity', 'equity', true, NULL),
      ('3100', 'Share capital', 'equity', false, 'share_capital'),
      ('3200', 'Owner contributions', 'equity', false, 'owner_contributions'),
      ('3300', 'Retained earnings', 'equity', false, 'retained_earnings'),
      ('3400', 'Dividends and distributions', 'equity', false, 'distributions'),
      ('4000', 'Income', 'income', true, NULL),
      ('4100', 'Platform sales', 'income', false, NULL),
      ('4200', 'Mission and customer configuration', 'income', false, NULL),
      ('4300', 'Installation and deployment', 'income', false, NULL),
      ('4400', 'Training services', 'income', false, NULL),
      ('4500', 'Spare parts sales', 'income', false, NULL),
      ('4600', 'Software subscriptions', 'income', false, NULL),
      ('4700', 'AI services', 'income', false, NULL),
      ('4800', 'Support and maintenance contracts', 'income', false, NULL),
      ('4900', 'Other income', 'income', true, NULL),
      ('4910', 'Government grants and support', 'income', false, 'government_grants'),
      ('4920', 'Interest income', 'income', false, NULL),
      ('4930', 'Foreign exchange gains', 'income', false, NULL),
      ('4990', 'Sundry income', 'income', false, 'other_income'),
      ('5000', 'Cost of sales', 'expense', true, NULL),
      ('5100', 'Materials and components used', 'expense', false, 'materials_expense'),
      ('5200', 'Direct labor', 'expense', false, NULL),
      ('5300', 'Subcontracted work', 'expense', false, NULL),
      ('5400', 'Freight and customs', 'expense', false, NULL),
      ('6000', 'Operating expenses', 'expense', true, NULL),
      ('6100', 'Salaries and wages', 'expense', false, 'salaries_expense'),
      ('6110', 'Employer social insurance', 'expense', false, 'social_insurance_expense'),
      ('6120', 'Staff benefits and allowances', 'expense', false, NULL),
      ('6130', 'Recruitment and training', 'expense', false, NULL),
      ('6200', 'Research and development', 'expense', false, NULL),
      ('6210', 'Prototype and test materials', 'expense', false, NULL),
      ('6220', 'Sea trials and field testing', 'expense', false, NULL),
      ('6300', 'Rent and facilities', 'expense', false, NULL),
      ('6310', 'Utilities', 'expense', false, NULL),
      ('6320', 'Repairs and maintenance', 'expense', false, NULL),
      ('6400', 'IT, software and subscriptions', 'expense', false, NULL),
      ('6500', 'Travel and accommodation', 'expense', false, NULL),
      ('6600', 'Professional fees', 'expense', false, NULL),
      ('6700', 'Marketing, exhibitions and tenders', 'expense', false, NULL),
      ('6800', 'Insurance', 'expense', false, NULL),
      ('6810', 'Bank charges', 'expense', false, 'bank_charges'),
      ('6820', 'Depreciation', 'expense', false, 'depreciation'),
      ('6830', 'Foreign exchange losses', 'expense', false, NULL),
      ('6900', 'General and administrative', 'expense', false, 'general_expense'),
      ('6950', 'Miscellaneous expenses', 'expense', false, NULL),
      ('7000', 'Finance costs', 'expense', true, NULL),
      ('7100', 'Interest on loans', 'expense', false, 'interest_expense')
    ON CONFLICT (code) DO NOTHING;
    UPDATE gl_accounts c SET parent_id = (
      SELECT p.id FROM gl_accounts p
      WHERE p.is_group AND p.code <> c.code
        AND p.code IN (left(c.code, 3) || '0', left(c.code, 2) || '00', left(c.code, 1) || '000')
      ORDER BY length(rtrim(p.code, '0')) DESC
      LIMIT 1
    )
    WHERE c.parent_id IS NULL AND c.code NOT LIKE '_000';
    INSERT INTO one_time_migrations (key) VALUES ('gl_starter_chart_v1');
  END IF;
END $$;

-- 0.5.45 (docs/erp-v6-roadmap.md, "F4 build plan", slice 2 part 1): the
-- app's own ledger transactions post to the journal automatically.
--
-- The ledger account a transaction (or a recurring template, copied onto
-- each transaction it posts) belongs to: chosen on the form. Rows without
-- one (older rows) post to Suspense for the accountant to clear.
ALTER TABLE accounting_transactions ADD COLUMN IF NOT EXISTS gl_account_id INTEGER REFERENCES gl_accounts(id) ON DELETE SET NULL;
ALTER TABLE recurring_expenses ADD COLUMN IF NOT EXISTS gl_account_id INTEGER REFERENCES gl_accounts(id) ON DELETE SET NULL;
ALTER TABLE recurring_income ADD COLUMN IF NOT EXISTS gl_account_id INTEGER REFERENCES gl_accounts(id) ON DELETE SET NULL;

-- Each bank or cash account (Accounting → Accounts) has its own ledger
-- account under "Cash and bank", codes 1130-1189, made with it.
ALTER TABLE financial_accounts ADD COLUMN IF NOT EXISTS gl_account_id INTEGER UNIQUE REFERENCES gl_accounts(id) ON DELETE SET NULL;

CREATE OR REPLACE FUNCTION gl_next_bank_code() RETURNS TEXT LANGUAGE sql AS $$
  SELECT c::text FROM generate_series(1130, 1189) AS c
  WHERE NOT EXISTS (SELECT 1 FROM gl_accounts a WHERE a.code = c::text)
  ORDER BY c LIMIT 1
$$;

-- Accounts that existed before this, and any whose ledger account was
-- removed: given one now. Re-runnable; touches only unlinked accounts.
DO $$
DECLARE
  fa RECORD;
  grp INTEGER;
  next_code TEXT;
  new_id INTEGER;
BEGIN
  SELECT parent_id INTO grp FROM gl_accounts WHERE system_key = 'bank_default';
  IF grp IS NULL THEN
    RETURN;
  END IF;
  FOR fa IN SELECT id, name FROM financial_accounts WHERE gl_account_id IS NULL ORDER BY id LOOP
    next_code := gl_next_bank_code();
    EXIT WHEN next_code IS NULL;
    INSERT INTO gl_accounts (code, name, account_type, parent_id, is_group, description)
    VALUES (next_code, left(fa.name, 120), 'asset', grp, false,
            'The ledger account of a bank or cash account in Accounting → Accounts.')
    RETURNING id INTO new_id;
    UPDATE financial_accounts SET gl_account_id = new_id WHERE id = fa.id;
  END LOOP;
END $$;

-- The posting queue (an outbox). Every change to a source record queues it,
-- by trigger, in the same transaction as the change, so no code path can
-- forget to post. lib/gl/postings.ts then makes the journal match the
-- record: posts it, or reverses the old entry and posts the new one. A row
-- stays while it can't post (no exchange rate for that month, a closed
-- period), with the reason: the "Waiting to post" list. seq is bumped on
-- every change, so a change made while a sync runs keeps its row queued.
CREATE SEQUENCE IF NOT EXISTS gl_outbox_seq;
CREATE TABLE IF NOT EXISTS gl_outbox (
  source_type TEXT NOT NULL,
  source_id INTEGER NOT NULL,
  seq BIGINT NOT NULL,
  queued_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  attempts INTEGER NOT NULL DEFAULT 0,
  last_error TEXT,
  last_attempt_at TIMESTAMPTZ,
  PRIMARY KEY (source_type, source_id)
);

CREATE OR REPLACE FUNCTION gl_queue_source(stype TEXT, sid INTEGER) RETURNS void LANGUAGE sql AS $$
  INSERT INTO gl_outbox (source_type, source_id, seq) VALUES (stype, sid, nextval('gl_outbox_seq'))
  ON CONFLICT (source_type, source_id) DO UPDATE SET seq = EXCLUDED.seq, queued_at = now()
$$;

CREATE OR REPLACE FUNCTION gl_queue_transaction() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    PERFORM gl_queue_source('transaction', OLD.id);
  ELSE
    PERFORM gl_queue_source('transaction', NEW.id);
  END IF;
  RETURN NULL;
END $$;

DROP TRIGGER IF EXISTS accounting_transactions_gl_queue ON accounting_transactions;
CREATE TRIGGER accounting_transactions_gl_queue AFTER INSERT OR UPDATE OR DELETE ON accounting_transactions
  FOR EACH ROW EXECUTE FUNCTION gl_queue_transaction();

-- When automatic posting started. A source from before then is history:
-- the live sync leaves it alone until slice 3 converts it deliberately
-- (mapping, preview), so touching an old record (deleting a bank account
-- clears its transactions' link, say) never posts history piecemeal. An
-- old pending expense approved after this counts as new.
INSERT INTO one_time_migrations (key) VALUES ('gl_live_postings_v1') ON CONFLICT (key) DO NOTHING;

-- 0.5.46 (slice 2 part 2): customer and vendor invoices, vendor payments and
-- capital post to the journal too (lib/gl/postingRules.ts).
--
-- The income account a customer invoice's revenue goes to, chosen on the
-- invoice form. An invoice without one (from a sales order, or older)
-- posts its revenue to Suspense.
ALTER TABLE issued_invoices ADD COLUMN IF NOT EXISTS gl_account_id INTEGER REFERENCES gl_accounts(id) ON DELETE SET NULL;

-- A loan in the capital ledger posts to Bank loans; the seed above names it
-- for new databases, this for ones seeded before.
UPDATE gl_accounts SET system_key = 'bank_loans'
WHERE code = '2520' AND system_key IS NULL
  AND NOT EXISTS (SELECT 1 FROM gl_accounts WHERE system_key = 'bank_loans');

-- Queue triggers, like accounting_transactions' above. A document that
-- posts a ledger row's money itself (a customer invoice's payment, a vendor
-- invoice's expense) also queues that row, so the row's own posting is
-- re-checked when the link appears or goes (never counted twice).
CREATE OR REPLACE FUNCTION gl_queue_invoice() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP <> 'INSERT' THEN
    PERFORM gl_queue_source('invoice', OLD.id);
    IF OLD.transaction_id IS NOT NULL THEN PERFORM gl_queue_source('transaction', OLD.transaction_id); END IF;
  END IF;
  IF TG_OP <> 'DELETE' THEN
    PERFORM gl_queue_source('invoice', NEW.id);
    IF NEW.transaction_id IS NOT NULL THEN PERFORM gl_queue_source('transaction', NEW.transaction_id); END IF;
  END IF;
  RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS issued_invoices_gl_queue ON issued_invoices;
CREATE TRIGGER issued_invoices_gl_queue AFTER INSERT OR UPDATE OR DELETE ON issued_invoices
  FOR EACH ROW EXECUTE FUNCTION gl_queue_invoice();

CREATE OR REPLACE FUNCTION gl_queue_invoice_line() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM gl_queue_source('invoice', CASE WHEN TG_OP = 'DELETE' THEN OLD.invoice_id ELSE NEW.invoice_id END);
  RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS invoice_line_items_gl_queue ON invoice_line_items;
CREATE TRIGGER invoice_line_items_gl_queue AFTER INSERT OR UPDATE OR DELETE ON invoice_line_items
  FOR EACH ROW EXECUTE FUNCTION gl_queue_invoice_line();

CREATE OR REPLACE FUNCTION gl_queue_vendor_invoice() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP <> 'INSERT' THEN
    PERFORM gl_queue_source('vendor_invoice', OLD.id);
    IF OLD.transaction_id IS NOT NULL THEN PERFORM gl_queue_source('transaction', OLD.transaction_id); END IF;
  END IF;
  IF TG_OP <> 'DELETE' THEN
    PERFORM gl_queue_source('vendor_invoice', NEW.id);
    IF NEW.transaction_id IS NOT NULL THEN PERFORM gl_queue_source('transaction', NEW.transaction_id); END IF;
  END IF;
  RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS vendor_invoices_gl_queue ON vendor_invoices;
CREATE TRIGGER vendor_invoices_gl_queue AFTER INSERT OR UPDATE OR DELETE ON vendor_invoices
  FOR EACH ROW EXECUTE FUNCTION gl_queue_vendor_invoice();

CREATE OR REPLACE FUNCTION gl_queue_vendor_payment() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM gl_queue_source('vendor_payment', CASE WHEN TG_OP = 'DELETE' THEN OLD.id ELSE NEW.id END);
  RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS vendor_payments_gl_queue ON vendor_payments;
CREATE TRIGGER vendor_payments_gl_queue AFTER INSERT OR UPDATE OR DELETE ON vendor_payments
  FOR EACH ROW EXECUTE FUNCTION gl_queue_vendor_payment();

CREATE OR REPLACE FUNCTION gl_queue_capital_entry() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM gl_queue_source('capital_entry', CASE WHEN TG_OP = 'DELETE' THEN OLD.id ELSE NEW.id END);
  RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS capital_entries_gl_queue ON capital_entries;
CREATE TRIGGER capital_entries_gl_queue AFTER INSERT OR UPDATE OR DELETE ON capital_entries
  FOR EACH ROW EXECUTE FUNCTION gl_queue_capital_entry();

-- An investment decides whether its capital entry is equity or a loan.
CREATE OR REPLACE FUNCTION gl_queue_investment() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP <> 'INSERT' AND OLD.capital_entry_id IS NOT NULL THEN
    PERFORM gl_queue_source('capital_entry', OLD.capital_entry_id);
  END IF;
  IF TG_OP <> 'DELETE' AND NEW.capital_entry_id IS NOT NULL THEN
    PERFORM gl_queue_source('capital_entry', NEW.capital_entry_id);
  END IF;
  RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS investments_gl_queue ON investments;
CREATE TRIGGER investments_gl_queue AFTER INSERT OR UPDATE OR DELETE ON investments
  FOR EACH ROW EXECUTE FUNCTION gl_queue_investment();

CREATE OR REPLACE FUNCTION gl_queue_payout() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM gl_queue_source('payout', CASE WHEN TG_OP = 'DELETE' THEN OLD.id ELSE NEW.id END);
  RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS investment_payouts_gl_queue ON investment_payouts;
CREATE TRIGGER investment_payouts_gl_queue AFTER INSERT OR UPDATE OR DELETE ON investment_payouts
  FOR EACH ROW EXECUTE FUNCTION gl_queue_payout();

-- ---------------------------------------------------------------------------
-- 0.5.47: F4 slice 3, converting history (docs/erp-v6-roadmap.md "F4 build
-- plan").
-- Where a free-text category posts when its ledger row has no account of its
-- own: rows from before the ledger account picker, and rows other paths save
-- without one (imports). Matched on the trimmed, lower-cased category and
-- the row's type. lib/gl/postings.ts reads it at sync time, so changing a
-- mapping re-posts the rows it covers (lib/gl/history.ts queues them).
-- An unmapped category posts to Suspense (1990), as before.
CREATE TABLE IF NOT EXISTS gl_category_map (
  id SERIAL PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('income', 'expense')),
  category_key TEXT NOT NULL,
  category TEXT NOT NULL,
  gl_account_id INTEGER NOT NULL REFERENCES gl_accounts(id) ON DELETE RESTRICT,
  updated_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (kind, category_key)
);
-- Converting history starts when a Super Admin first runs it: the key
-- gl_history_converted_v1 in one_time_migrations, written by the app
-- (lib/gl/history.ts), not here. Until then records from before
-- gl_live_postings_v1 stay out of the journal.

-- ---------------------------------------------------------------------------
-- 0.5.49: a loan's payouts are interest, an expense (the user, 2026-12-01:
-- "expense"), not repayments of the loan. "Interest on loans" (7100) under a
-- new "Finance costs" heading (7000), system key interest_expense. The
-- starter chart above has them for a new database; this adds them where the
-- chart was seeded before (the dev branch).
INSERT INTO gl_accounts (code, name, account_type, is_group, system_key)
VALUES ('7000', 'Finance costs', 'expense', true, NULL)
ON CONFLICT (code) DO NOTHING;
INSERT INTO gl_accounts (code, name, account_type, parent_id, is_group, system_key)
SELECT '7100', 'Interest on loans', 'expense', p.id, false, 'interest_expense'
FROM gl_accounts p
WHERE p.code = '7000' AND p.is_group
  AND NOT EXISTS (SELECT 1 FROM gl_accounts WHERE system_key = 'interest_expense')
ON CONFLICT (code) DO NOTHING;
-- Loan payouts already posted against Investor loans post again as interest.
SELECT gl_queue_source('payout', p.id)
FROM investment_payouts p JOIN investments i ON i.id = p.investment_id
WHERE i.investment_type = 'loan';

-- ---------------------------------------------------------------------------
-- 0.5.50 (the user, 2026-12-01): purchases are an expense when bought, not
-- stock. A vendor invoice, and a purchase-order expense with no account,
-- post to "Materials and components used" (5100, system key
-- materials_expense) instead of inventory, until inventory usage is
-- tracked and can post materials as they're used. Also a "Miscellaneous
-- expenses" account (6950). The starter chart above has both for a new
-- database; this brings an existing chart (the dev branch) in line.
UPDATE gl_accounts SET system_key = 'materials_expense', updated_at = now()
WHERE code = '5100' AND system_key IS NULL AND NOT is_group
  AND NOT EXISTS (SELECT 1 FROM gl_accounts WHERE system_key = 'materials_expense');
INSERT INTO gl_accounts (code, name, account_type, parent_id, is_group)
SELECT '6950', 'Miscellaneous expenses', 'expense', p.id, false
FROM gl_accounts p WHERE p.code = '6000' AND p.is_group
ON CONFLICT (code) DO NOTHING;
-- What already posted to inventory posts again to the expense.
SELECT gl_queue_source('vendor_invoice', id) FROM vendor_invoices;
SELECT gl_queue_source('transaction', id) FROM accounting_transactions
WHERE purchase_order_id IS NOT NULL AND type = 'expense' AND gl_account_id IS NULL;

-- ---------------------------------------------------------------------------
-- 0.5.57: money to the baisa. The Omani rial has 1,000 baisa, so 12.345 OMR
-- is an everyday price, but every money column held 2 decimals and rounded
-- it to 12.35. Each one widens to 3 decimals and one more digit, so the
-- largest amount it holds is unchanged (NUMERIC(12, 2) -> (13, 3),
-- (14, 2) -> (15, 3)) and no stored value changes. The tables above already
-- say so for a new database; this converts an existing one. Only columns
-- still at 2 decimals are touched, so re-running is a no-op. Quantities
-- (invoice and sales-order lines) stay at 2 decimals: they aren't money.
-- Changing a column's type fires no row triggers, so the journal's "never
-- edited" guard isn't involved.
DO $$
DECLARE
  r RECORD;
BEGIN
  FOR r IN
    SELECT c.table_name, c.column_name, c.numeric_precision
    FROM information_schema.columns c
    WHERE c.table_schema = current_schema()
      AND c.data_type = 'numeric'
      AND c.numeric_scale = 2
      AND (c.table_name, c.column_name) IN (VALUES
        ('procurement_products', 'unit_price'), ('procurement_products', 'shipping_cost'),
        ('procurement_products', 'customs_cost'),
        ('employee_details', 'salary'),
        ('projects', 'budget'),
        ('purchase_orders', 'unit_price'), ('purchase_orders', 'shipping_cost'),
        ('purchase_orders', 'customs_cost'),
        ('vendor_invoices', 'amount'), ('vendor_payments', 'amount'),
        ('inventory_items', 'purchase_cost'), ('inventory_items', 'current_value'),
        ('accounting_transactions', 'amount'), ('accounting_transactions', 'vat_amount'),
        ('capital_entries', 'amount'), ('investments', 'amount'), ('investment_payouts', 'amount'),
        ('government_support', 'amount'), ('capital_budgets', 'amount'), ('expense_budgets', 'amount'),
        ('recurring_expenses', 'amount'), ('recurring_income', 'amount'),
        ('invoice_line_items', 'unit_price'), ('invoice_line_items', 'line_amount'),
        ('sales_order_items', 'unit_price'), ('sales_order_items', 'line_amount'),
        ('gl_journal_lines', 'debit'), ('gl_journal_lines', 'credit')
      )
  LOOP
    EXECUTE format('ALTER TABLE %I ALTER COLUMN %I TYPE NUMERIC(%s, 3)', r.table_name, r.column_name, r.numeric_precision + 1);
  END LOOP;
END $$;

-- ---------------------------------------------------------------------------
-- 0.5.63: a vendor payment records the bank or cash account it was paid
-- from, so it posts to that account's ledger account instead of "Bank —
-- main" and shows on Accounting → Accounts (docs/erp-v6-roadmap.md, "most
-- money never reaches a bank account"). Optional: none = Bank — main, as
-- before. A customer invoice's payment already had a place for it (the
-- "paid" transaction's financial_account_id); Mark paid now fills it in.
ALTER TABLE vendor_payments ADD COLUMN IF NOT EXISTS financial_account_id INTEGER REFERENCES financial_accounts(id) ON DELETE SET NULL;

-- 0.5.64: capital entries (including the ones investments and government
-- support write) record the bank or cash account the money came into, and
-- investor payouts the one it was paid from, the same way as vendor
-- payments (0.5.63). Optional: none = Bank — main.
ALTER TABLE capital_entries ADD COLUMN IF NOT EXISTS financial_account_id INTEGER REFERENCES financial_accounts(id) ON DELETE SET NULL;
ALTER TABLE investment_payouts ADD COLUMN IF NOT EXISTS financial_account_id INTEGER REFERENCES financial_accounts(id) ON DELETE SET NULL;

-- 0.5.65: a recurring expense or income remembers the bank or cash account
-- it's paid from / into, and each transaction it posts carries it, so it
-- reaches that account on Accounting → Accounts. Payroll runs put theirs on
-- each salary's transaction (accounting_transactions.financial_account_id
-- already exists). Optional: none = Bank — main.
ALTER TABLE recurring_expenses ADD COLUMN IF NOT EXISTS financial_account_id INTEGER REFERENCES financial_accounts(id) ON DELETE SET NULL;
ALTER TABLE recurring_income ADD COLUMN IF NOT EXISTS financial_account_id INTEGER REFERENCES financial_accounts(id) ON DELETE SET NULL;

-- 0.5.69 (A4 part 1, docs/erp-v6-roadmap.md): customer invoices can be paid
-- in parts. Each payment is an income ledger row (accounting_transactions,
-- so the ledger list, its totals and the dashboards still count it) linked
-- to its invoice here, with the bank or cash account it came into. It posts
-- the bank against receivables (lib/gl/postingRules.ts). An invoice with
-- payments can't be deleted (RESTRICT) or edited (lib/invoices.ts).
ALTER TABLE accounting_transactions ADD COLUMN IF NOT EXISTS customer_invoice_id INTEGER REFERENCES issued_invoices(id) ON DELETE RESTRICT;
CREATE INDEX IF NOT EXISTS accounting_transactions_customer_invoice_idx
  ON accounting_transactions (customer_invoice_id) WHERE customer_invoice_id IS NOT NULL;

-- 0.5.72 (A6 part 1, docs/erp-v6-roadmap.md): VAT on customer invoices. Each
-- line has a VAT rate (the form fills in 5%, Oman's standard rate; 0 for a
-- zero-rated or exempt line) and its VAT, worked out when saved and stored
-- like accounting_transactions.vat_amount. line_amount stays the price
-- before VAT; an invoice's total due is its lines plus their VAT
-- (lib/invoiceSql.ts). Older lines get 0, so nothing about them changes.
ALTER TABLE invoice_line_items ADD COLUMN IF NOT EXISTS vat_rate NUMERIC(5, 2) NOT NULL DEFAULT 0;
ALTER TABLE invoice_line_items ADD COLUMN IF NOT EXISTS vat_amount NUMERIC(13, 3) NOT NULL DEFAULT 0;

-- 0.5.73 (A6 part 2): a VAT type on each invoice line, since the VAT return
-- keeps zero-rated and exempt supplies apart and leaves out what's outside
-- its scope. The rate follows from it: standard 5%, the others 0%. Lines
-- from before VAT on invoices (rate 0) are outside scope; a standard line
-- always has a rate, so re-running the UPDATE changes nothing.
ALTER TABLE invoice_line_items ADD COLUMN IF NOT EXISTS vat_type TEXT NOT NULL DEFAULT 'standard'
  CHECK (vat_type IN ('standard', 'zero_rated', 'exempt', 'out_of_scope'));
UPDATE invoice_line_items SET vat_type = 'out_of_scope' WHERE vat_type = 'standard' AND vat_rate = 0;

-- 0.5.74 (A6 part 3): VAT on vendor invoices, so purchases through POs
-- count as input VAT on the return. `amount` stays the price before VAT;
-- what's owed is amount + vat_amount. Older invoices recorded no VAT, so
-- they're outside scope with none; new ones default to standard on the form.
ALTER TABLE vendor_invoices ADD COLUMN IF NOT EXISTS vat_type TEXT NOT NULL DEFAULT 'out_of_scope'
  CHECK (vat_type IN ('standard', 'zero_rated', 'exempt', 'out_of_scope'));
ALTER TABLE vendor_invoices ADD COLUMN IF NOT EXISTS vat_rate NUMERIC(5, 2) NOT NULL DEFAULT 0;
ALTER TABLE vendor_invoices ADD COLUMN IF NOT EXISTS vat_amount NUMERIC(13, 3) NOT NULL DEFAULT 0;

-- 0.5.75 (A6 part 4): tax invoice details, from the Tax Authority's sample
-- tax invoice: a customer's VAT registration number (VATIN, for a business
-- customer), and an invoice's date of supply when it isn't the invoice
-- date. SeaGuard's own VATIN is an app setting (company_vatin).
ALTER TABLE customers ADD COLUMN IF NOT EXISTS vatin TEXT NOT NULL DEFAULT '';
ALTER TABLE issued_invoices ADD COLUMN IF NOT EXISTS supply_date DATE;

-- 0.5.77 (A5 part 1, docs/erp-v6-roadmap.md): bank statement import, for
-- reconciliation. A bank or cash account's CSV column mapping is remembered;
-- each imported statement keeps its lines (money in > 0, out < 0). A line
-- is matched to one journal line on the account's own ledger account (A5
-- part 2), and a reconciled statement locks its matches (part 4).
CREATE TABLE IF NOT EXISTS bank_statement_mappings (
  financial_account_id INTEGER PRIMARY KEY REFERENCES financial_accounts(id) ON DELETE CASCADE,
  mapping JSONB NOT NULL,
  updated_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS bank_statements (
  id SERIAL PRIMARY KEY,
  financial_account_id INTEGER NOT NULL REFERENCES financial_accounts(id) ON DELETE RESTRICT,
  file_name TEXT NOT NULL DEFAULT '',
  period_start DATE NOT NULL,
  period_end DATE NOT NULL,
  opening_balance NUMERIC(15, 3),
  closing_balance NUMERIC(15, 3),
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'reconciled')),
  imported_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  imported_by_username TEXT NOT NULL DEFAULT '',
  imported_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  reconciled_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  reconciled_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS bank_statements_account_idx ON bank_statements (financial_account_id, period_end DESC);
CREATE TABLE IF NOT EXISTS bank_statement_lines (
  id SERIAL PRIMARY KEY,
  statement_id INTEGER NOT NULL REFERENCES bank_statements(id) ON DELETE CASCADE,
  line_no INTEGER NOT NULL,
  date DATE NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  reference TEXT NOT NULL DEFAULT '',
  amount NUMERIC(15, 3) NOT NULL CHECK (amount <> 0),
  balance NUMERIC(15, 3),
  matched_line_id INTEGER REFERENCES gl_journal_lines(id) ON DELETE SET NULL,
  matched_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  matched_at TIMESTAMPTZ,
  UNIQUE (statement_id, line_no)
);
CREATE UNIQUE INDEX IF NOT EXISTS bank_statement_lines_matched_idx
  ON bank_statement_lines (matched_line_id) WHERE matched_line_id IS NOT NULL;

-- 0.5.82 (docs/erp-v6-roadmap.md "Year-end close to retained earnings"):
-- each year's close: its entry (income and expenses to Retained earnings,
-- dated 31 December), the closed period it made, and, once reopened, the
-- reversal. One live close per year; history kept.
CREATE TABLE IF NOT EXISTS gl_year_closings (
  id SERIAL PRIMARY KEY,
  year INTEGER NOT NULL CHECK (year BETWEEN 1900 AND 2200),
  entry_id INTEGER REFERENCES gl_journal_entries(id) ON DELETE RESTRICT,
  closed_period_id INTEGER NOT NULL REFERENCES closed_periods(id) ON DELETE RESTRICT,
  profit NUMERIC(16, 3) NOT NULL DEFAULT 0,
  closed_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  closed_by_username TEXT NOT NULL DEFAULT '',
  closed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  reopened_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  reopened_by_username TEXT,
  reopened_at TIMESTAMPTZ,
  reversal_entry_id INTEGER REFERENCES gl_journal_entries(id) ON DELETE RESTRICT
);
CREATE UNIQUE INDEX IF NOT EXISTS gl_year_closings_live_idx ON gl_year_closings (year) WHERE reopened_at IS NULL;

-- 0.5.84 (A7, docs/erp-v6-roadmap.md "A7: depreciation"; the user's answers
-- 2026-12-06, "1 1 1 1"). A depreciating inventory item names the
-- equipment account its cost sits in; buying one posts its cost there, not
-- to expenses, and it reaches expenses month by month through depreciation.
ALTER TABLE inventory_items ADD COLUMN IF NOT EXISTS gl_account_id INTEGER REFERENCES gl_accounts(id) ON DELETE SET NULL;

-- What the books hold for each asset: the opening (an asset already owned
-- when depreciation started: the cost brought in, 0 when its purchase is
-- already in the ledger, and the depreciation already used up), then each
-- month's depreciation. A month's amount is the schedule's total to date
-- less what's here, so a later change to cost or life catches up.
CREATE TABLE IF NOT EXISTS asset_book_entries (
  id SERIAL PRIMARY KEY,
  inventory_item_id INTEGER REFERENCES inventory_items(id) ON DELETE SET NULL,
  kind TEXT NOT NULL CHECK (kind IN ('opening', 'depreciation')),
  period_end DATE NOT NULL,
  currency TEXT NOT NULL,
  cost NUMERIC(15, 3) NOT NULL DEFAULT 0,
  depreciation NUMERIC(15, 3) NOT NULL DEFAULT 0,
  entry_id INTEGER REFERENCES gl_journal_entries(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS asset_book_entries_opening_idx ON asset_book_entries (inventory_item_id) WHERE kind = 'opening';
CREATE UNIQUE INDEX IF NOT EXISTS asset_book_entries_month_idx ON asset_book_entries (inventory_item_id, period_end) WHERE kind = 'depreciation';

-- Each month-end the nightly job has dealt with (posted, nothing to post,
-- or skipped because the month was closed: the next month catches up).
CREATE TABLE IF NOT EXISTS depreciation_runs (
  period_end DATE PRIMARY KEY,
  status TEXT NOT NULL CHECK (status IN ('posted', 'nothing', 'skipped_closed')),
  note TEXT NOT NULL DEFAULT '',
  run_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- An inventory item on a purchase order decides where that purchase's cost
-- posts, so changing its type, account, cost or currency re-queues the
-- order's ledger row and vendor invoices (like the queue triggers above).
CREATE OR REPLACE FUNCTION gl_queue_purchase_order(po INTEGER) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  IF po IS NULL THEN RETURN; END IF;
  PERFORM gl_queue_source('transaction', t.id) FROM accounting_transactions t WHERE t.purchase_order_id = po;
  PERFORM gl_queue_source('vendor_invoice', v.id) FROM vendor_invoices v WHERE v.purchase_order_id = po;
END $$;

CREATE OR REPLACE FUNCTION gl_queue_inventory_item() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  old_po INTEGER;
  new_po INTEGER;
BEGIN
  IF TG_OP = 'UPDATE'
     AND NEW.purchase_order_id IS NOT DISTINCT FROM OLD.purchase_order_id
     AND NEW.asset_type IS NOT DISTINCT FROM OLD.asset_type
     AND NEW.gl_account_id IS NOT DISTINCT FROM OLD.gl_account_id
     AND NEW.purchase_cost IS NOT DISTINCT FROM OLD.purchase_cost
     AND NEW.currency IS NOT DISTINCT FROM OLD.currency THEN
    RETURN NULL;
  END IF;
  IF TG_OP <> 'INSERT' THEN old_po := OLD.purchase_order_id; END IF;
  IF TG_OP <> 'DELETE' THEN new_po := NEW.purchase_order_id; END IF;
  PERFORM gl_queue_purchase_order(old_po);
  IF new_po IS DISTINCT FROM old_po THEN PERFORM gl_queue_purchase_order(new_po); END IF;
  RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS inventory_items_gl_queue ON inventory_items;
CREATE TRIGGER inventory_items_gl_queue AFTER INSERT OR UPDATE OR DELETE ON inventory_items
  FOR EACH ROW EXECUTE FUNCTION gl_queue_inventory_item();

-- 0.5.87 (F1, phase a; docs/erp-v6-roadmap.md "F1 + F6 with A2 / A3"; the
-- user's answers 2026-12-06, "1 1 1 1 1"): permission levels per module.
-- A Department's modules now carry a level (view / edit / approve; the rows
-- so far are view), and the Super Admin can grant a person more on top.
-- A person's level is the highest of their Departments' and their own
-- grant; Admin-level keeps full access.
ALTER TABLE department_modules ADD COLUMN IF NOT EXISTS level TEXT NOT NULL DEFAULT 'view';
ALTER TABLE department_modules DROP CONSTRAINT IF EXISTS department_modules_level_check;
ALTER TABLE department_modules ADD CONSTRAINT department_modules_level_check CHECK (level IN ('view', 'edit', 'approve'));
CREATE TABLE IF NOT EXISTS user_module_grants (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  module_key TEXT NOT NULL CHECK (module_key IN ('procurement', 'inventory', 'accounting', 'hr', 'sales')),
  level TEXT NOT NULL CHECK (level IN ('view', 'edit', 'approve')),
  granted_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  granted_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, module_key)
);

-- 0.5.88 (F6 phase b; docs/erp-v6-roadmap.md "F1 + F6 with A2 / A3"): the
-- steps a document needs before it counts, in order: the person's manager,
-- then the CEO or the Super Admin (lib/approvalsDisplay.ts plannedSteps).
-- Thresholds per document type live in app_settings
-- (approval_<type>_manager_above / _executive_above).
CREATE TABLE IF NOT EXISTS approval_steps (
  id SERIAL PRIMARY KEY,
  document_type TEXT NOT NULL,
  document_id INTEGER NOT NULL,
  step_no INTEGER NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('manager', 'executive')),
  approver_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'waiting' CHECK (status IN ('waiting', 'approved', 'rejected', 'cancelled')),
  comment TEXT NOT NULL DEFAULT '',
  decided_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  decided_by_username TEXT,
  decided_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (document_type, document_id, step_no)
);
CREATE INDEX IF NOT EXISTS approval_steps_waiting_idx ON approval_steps (document_type, document_id) WHERE status = 'waiting';

-- 0.5.89 (A2, phase c): a staff entry's last step is the accountant's check.
ALTER TABLE approval_steps DROP CONSTRAINT IF EXISTS approval_steps_kind_check;
ALTER TABLE approval_steps ADD CONSTRAINT approval_steps_kind_check CHECK (kind IN ('manager', 'executive', 'accountant'));

-- 0.5.90 (A2, phase c): a vendor bill a staff member records waits, with its
-- ledger row, for approval and the accountant's check; only an approved one
-- posts, is owed, counts for VAT, or can be paid. Existing bills: approved.
ALTER TABLE vendor_invoices ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'approved';
ALTER TABLE vendor_invoices DROP CONSTRAINT IF EXISTS vendor_invoices_status_check;
ALTER TABLE vendor_invoices ADD CONSTRAINT vendor_invoices_status_check CHECK (status IN ('approved', 'pending', 'rejected'));

-- 0.5.91 (A3, phase d; docs/erp-v6-roadmap.md "F1 + F6 with A2 / A3"; the
-- user: "the accountant puts approved items into a payment run; the CEO or
-- the Super Admin releases it; only then is it recorded and posted"). A run
-- is paid from one bank or cash account (one currency) on one date; its
-- items are approved vendor bills and investor payouts. Releasing it
-- creates the payments (vendor_payments, investment_payouts), which post.
CREATE TABLE IF NOT EXISTS payment_runs (
  id SERIAL PRIMARY KEY,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'submitted', 'released', 'cancelled')),
  financial_account_id INTEGER REFERENCES financial_accounts(id) ON DELETE SET NULL,
  currency TEXT NOT NULL,
  pay_date DATE NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  return_comment TEXT NOT NULL DEFAULT '',
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_by_username TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  submitted_at TIMESTAMPTZ,
  released_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  released_by_username TEXT,
  released_at TIMESTAMPTZ,
  cancelled_at TIMESTAMPTZ
);
CREATE TABLE IF NOT EXISTS payment_run_items (
  id SERIAL PRIMARY KEY,
  run_id INTEGER NOT NULL REFERENCES payment_runs(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('vendor_bill', 'investor_payout')),
  vendor_invoice_id INTEGER REFERENCES vendor_invoices(id) ON DELETE CASCADE,
  investment_id INTEGER REFERENCES investments(id) ON DELETE CASCADE,
  amount NUMERIC(15, 3) NOT NULL CHECK (amount > 0),
  vendor_payment_id INTEGER REFERENCES vendor_payments(id) ON DELETE SET NULL,
  payout_id INTEGER REFERENCES investment_payouts(id) ON DELETE SET NULL,
  CHECK ((kind = 'vendor_bill' AND vendor_invoice_id IS NOT NULL) OR (kind = 'investor_payout' AND investment_id IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS payment_run_items_run_idx ON payment_run_items (run_id);

-- 0.5.92 (payroll, phase e part 1; docs/erp-v6-roadmap.md "Phase (e): the
-- payroll flow", the user's answers 2026-12-06 "1 1 1 1 1").
-- A leave request's type: only unpaid leave is deducted from pay, and only
-- annual leave counts against the annual allowance. Existing ones: annual.
ALTER TABLE leave_requests ADD COLUMN IF NOT EXISTS leave_type TEXT NOT NULL DEFAULT 'annual';
ALTER TABLE leave_requests DROP CONSTRAINT IF EXISTS leave_requests_leave_type_check;
ALTER TABLE leave_requests ADD CONSTRAINT leave_requests_leave_type_check CHECK (leave_type IN ('annual', 'sick', 'unpaid'));
-- A person's bank account for salaries, kept apart from the HR record:
-- seen only by HR, the accountant and the releaser (lib/payroll.ts).
CREATE TABLE IF NOT EXISTS employee_pay_details (
  user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  bank_name TEXT NOT NULL DEFAULT '',
  iban TEXT NOT NULL DEFAULT '',
  updated_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- Fixed monthly allowances (housing, transport …), added every month.
CREATE TABLE IF NOT EXISTS employee_allowances (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  label TEXT NOT NULL,
  amount NUMERIC(13, 3) NOT NULL CHECK (amount > 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS employee_allowances_user_idx ON employee_allowances (user_id);
-- The accounts payroll posts to, by role.
UPDATE gl_accounts SET system_key = 'social_insurance_payable'
WHERE code = '2320' AND system_key IS NULL AND NOT EXISTS (SELECT 1 FROM gl_accounts WHERE system_key = 'social_insurance_payable');
UPDATE gl_accounts SET system_key = 'social_insurance_expense'
WHERE code = '6110' AND system_key IS NULL AND NOT EXISTS (SELECT 1 FROM gl_accounts WHERE system_key = 'social_insurance_expense');
UPDATE gl_accounts SET system_key = 'staff_advances'
WHERE code = '1230' AND system_key IS NULL AND NOT EXISTS (SELECT 1 FROM gl_accounts WHERE system_key = 'staff_advances');

-- 0.5.93 (payroll, phase e part 2): the monthly batch. A payroll_runs row
-- with a status is a batch (older one-click runs have none): HR prepares it
-- (draft), submits, the accountant verifies (or returns it), the CEO or the
-- Super Admin releases it (or returns it), which posts the month's salaries
-- and their payment. One live batch per month.
ALTER TABLE payroll_runs ADD COLUMN IF NOT EXISTS status TEXT;
ALTER TABLE payroll_runs DROP CONSTRAINT IF EXISTS payroll_runs_status_check;
ALTER TABLE payroll_runs ADD CONSTRAINT payroll_runs_status_check CHECK (status IS NULL OR status IN ('draft', 'submitted', 'verified', 'released', 'cancelled'));
ALTER TABLE payroll_runs ADD COLUMN IF NOT EXISTS currency TEXT;
ALTER TABLE payroll_runs ADD COLUMN IF NOT EXISTS financial_account_id INTEGER REFERENCES financial_accounts(id) ON DELETE SET NULL;
ALTER TABLE payroll_runs ADD COLUMN IF NOT EXISTS pay_date DATE;
ALTER TABLE payroll_runs ADD COLUMN IF NOT EXISTS prepared_by_username TEXT;
ALTER TABLE payroll_runs ADD COLUMN IF NOT EXISTS submitted_at TIMESTAMPTZ;
ALTER TABLE payroll_runs ADD COLUMN IF NOT EXISTS verified_by INTEGER REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE payroll_runs ADD COLUMN IF NOT EXISTS verified_by_username TEXT;
ALTER TABLE payroll_runs ADD COLUMN IF NOT EXISTS verified_at TIMESTAMPTZ;
ALTER TABLE payroll_runs ADD COLUMN IF NOT EXISTS released_by INTEGER REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE payroll_runs ADD COLUMN IF NOT EXISTS released_by_username TEXT;
ALTER TABLE payroll_runs ADD COLUMN IF NOT EXISTS released_at TIMESTAMPTZ;
ALTER TABLE payroll_runs ADD COLUMN IF NOT EXISTS return_comment TEXT NOT NULL DEFAULT '';
ALTER TABLE payroll_runs ADD COLUMN IF NOT EXISTS accrual_entry_id INTEGER REFERENCES gl_journal_entries(id) ON DELETE RESTRICT;
ALTER TABLE payroll_runs ADD COLUMN IF NOT EXISTS payment_entry_id INTEGER REFERENCES gl_journal_entries(id) ON DELETE RESTRICT;
-- A cancelled batch frees its month.
ALTER TABLE payroll_runs DROP CONSTRAINT IF EXISTS payroll_runs_run_month_key;
CREATE UNIQUE INDEX IF NOT EXISTS payroll_runs_month_live_idx ON payroll_runs (run_month) WHERE status IS NULL OR status <> 'cancelled';
-- One person's line: what HR set (basic, allowances, unpaid days, Omani,
-- one-offs), and once released the figures as paid (for the payslip).
CREATE TABLE IF NOT EXISTS payroll_lines (
  id SERIAL PRIMARY KEY,
  run_id INTEGER NOT NULL REFERENCES payroll_runs(id) ON DELETE CASCADE,
  user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  username TEXT NOT NULL,
  department_id INTEGER REFERENCES departments(id) ON DELETE SET NULL,
  basic NUMERIC(13, 3) NOT NULL,
  allowances NUMERIC(13, 3) NOT NULL DEFAULT 0,
  unpaid_days NUMERIC(5, 1) NOT NULL DEFAULT 0,
  omani BOOLEAN NOT NULL,
  gross NUMERIC(13, 3),
  si_employee NUMERIC(13, 3),
  si_employer NUMERIC(13, 3),
  net NUMERIC(13, 3),
  employer_cost NUMERIC(13, 3),
  transaction_id INTEGER REFERENCES accounting_transactions(id) ON DELETE SET NULL,
  UNIQUE (run_id, user_id)
);
CREATE TABLE IF NOT EXISTS payroll_line_items (
  id SERIAL PRIMARY KEY,
  line_id INTEGER NOT NULL REFERENCES payroll_lines(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('bonus', 'overtime', 'other_addition', 'advance_repayment', 'other_deduction')),
  label TEXT NOT NULL DEFAULT '',
  amount NUMERIC(13, 3) NOT NULL CHECK (amount > 0)
);

-- 0.5.97 (gap audit; the user: "1"): a record with others under it is no
-- longer deleted along with them. Deleting a customer deleted their invoices
-- (paid ones too), an investor their investments, an investment its
-- payouts, a supporter their support records, a vendor bill its payments,
-- and took those out of the ledger. The app now refuses first and names
-- what's there (lib/inUse.ts); here the database refuses too, as a
-- backstop. (A payment run's items still go with a bill or investment: the
-- app refuses while the run is open; a cancelled run just loses the line.)
DO $$
DECLARE r record;
BEGIN
  FOR r IN SELECT * FROM (VALUES
    ('issued_invoices', 'issued_invoices_customer_id_fkey', 'customer_id', 'customers'),
    ('investments', 'investments_investor_id_fkey', 'investor_id', 'investors'),
    ('investment_payouts', 'investment_payouts_investment_id_fkey', 'investment_id', 'investments'),
    ('government_support', 'government_support_supporter_id_fkey', 'supporter_id', 'government_supporters'),
    ('vendor_payments', 'vendor_payments_vendor_invoice_id_fkey', 'vendor_invoice_id', 'vendor_invoices')
  ) AS t(tbl, con, col, parent)
  LOOP
    IF EXISTS (SELECT 1 FROM pg_constraint WHERE conname = r.con AND conrelid = r.tbl::regclass AND confdeltype = 'c') THEN
      EXECUTE format('ALTER TABLE %I DROP CONSTRAINT %I', r.tbl, r.con);
      EXECUTE format('ALTER TABLE %I ADD CONSTRAINT %I FOREIGN KEY (%I) REFERENCES %I(id) ON DELETE RESTRICT', r.tbl, r.con, r.col, r.parent);
    END IF;
  END LOOP;
END $$;

-- 0.5.99 (gap audit; the user: "1"): scheduled jobs watched
-- (lib/jobSteps.ts). One row per step ("sweep.gl") with its last success
-- and last error, and one per job ("sweep.run") with when it last ran,
-- which the other jobs watch; `alerted_on` is the Muscat day the Super Admin
-- was last emailed about it (at most once a day each).
CREATE TABLE IF NOT EXISTS job_steps (
  step TEXT PRIMARY KEY,
  last_ok_at TIMESTAMPTZ,
  last_error TEXT,
  last_error_at TIMESTAMPTZ,
  alerted_on DATE
);

-- 0.5.100 (docs/erp-v6-roadmap.md "Investor & Government Relations", part 1;
-- the user's answers 2026-12-08): the Investor & Government Relations module.
-- It works on the same investor and government-body lists Accounting uses
-- (one list, no duplicates), and keeps the relationship itself here.
--
-- The user: "accounting staff should not see the list". So the shared lists
-- get `in_accounting`: rows already there (entered in Accounting) keep true;
-- a body the Relations team adds starts false, and Accounting's lists,
-- forms and routes don't show it until it's handed over (a button now; on
-- Committed / Approved in later parts). The profile, contact people and
-- everything else live in relation_* tables, which only the Relations
-- module reads.
ALTER TABLE department_modules DROP CONSTRAINT IF EXISTS department_modules_module_key_check;
ALTER TABLE department_modules ADD CONSTRAINT department_modules_module_key_check
  CHECK (module_key IN ('procurement', 'inventory', 'accounting', 'hr', 'sales', 'relations'));
ALTER TABLE user_module_grants DROP CONSTRAINT IF EXISTS user_module_grants_module_key_check;
ALTER TABLE user_module_grants ADD CONSTRAINT user_module_grants_module_key_check
  CHECK (module_key IN ('procurement', 'inventory', 'accounting', 'hr', 'sales', 'relations'));

ALTER TABLE investors ADD COLUMN IF NOT EXISTS in_accounting BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE government_supporters ADD COLUMN IF NOT EXISTS in_accounting BOOLEAN NOT NULL DEFAULT true;

-- One relationship profile per investor or government body (exactly one of
-- the two references), made by the triggers below whichever side adds it.
CREATE TABLE IF NOT EXISTS relation_orgs (
  id SERIAL PRIMARY KEY,
  investor_id INTEGER UNIQUE REFERENCES investors(id) ON DELETE CASCADE,
  supporter_id INTEGER UNIQUE REFERENCES government_supporters(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'prospect' CHECK (status IN ('prospect', 'engaged', 'active', 'dormant', 'declined')),
  priority TEXT NOT NULL DEFAULT 'medium' CHECK (priority IN ('high', 'medium', 'low')),
  owner_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  website TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL DEFAULT '',
  location TEXT NOT NULL DEFAULT '',
  source TEXT NOT NULL DEFAULT '',
  nda_signed_on DATE,
  notes TEXT NOT NULL DEFAULT '',
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK ((investor_id IS NULL) <> (supporter_id IS NULL))
);
CREATE INDEX IF NOT EXISTS relation_orgs_owner_idx ON relation_orgs (owner_id);
CREATE INDEX IF NOT EXISTS relation_orgs_status_idx ON relation_orgs (status);

-- The people we deal with at each one.
CREATE TABLE IF NOT EXISTS relation_contacts (
  id SERIAL PRIMARY KEY,
  org_id INTEGER NOT NULL REFERENCES relation_orgs(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  title TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  is_primary BOOLEAN NOT NULL DEFAULT false,
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS relation_contacts_org_idx ON relation_contacts (org_id);
-- At most one primary contact per organization.
CREATE UNIQUE INDEX IF NOT EXISTS relation_contacts_primary_idx ON relation_contacts (org_id) WHERE is_primary;

-- A body added in Accounting is one that put money in ("active"); one the
-- Relations team adds starts as a prospect (the app then sets its fields).
CREATE OR REPLACE FUNCTION relation_org_for_investor() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO relation_orgs (investor_id, status)
    VALUES (NEW.id, CASE WHEN NEW.in_accounting THEN 'active' ELSE 'prospect' END)
    ON CONFLICT (investor_id) DO NOTHING;
  RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS investors_relation_org ON investors;
CREATE TRIGGER investors_relation_org AFTER INSERT ON investors
  FOR EACH ROW EXECUTE FUNCTION relation_org_for_investor();

CREATE OR REPLACE FUNCTION relation_org_for_supporter() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO relation_orgs (supporter_id, status)
    VALUES (NEW.id, CASE WHEN NEW.in_accounting THEN 'active' ELSE 'prospect' END)
    ON CONFLICT (supporter_id) DO NOTHING;
  RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS government_supporters_relation_org ON government_supporters;
CREATE TRIGGER government_supporters_relation_org AFTER INSERT ON government_supporters
  FOR EACH ROW EXECUTE FUNCTION relation_org_for_supporter();

-- The ones that already exist: active if money was recorded, else prospect.
INSERT INTO relation_orgs (investor_id, status)
  SELECT i.id, CASE WHEN EXISTS (SELECT 1 FROM investments x WHERE x.investor_id = i.id) THEN 'active' ELSE 'prospect' END
  FROM investors i
  ON CONFLICT (investor_id) DO NOTHING;
INSERT INTO relation_orgs (supporter_id, status)
  SELECT s.id, CASE WHEN EXISTS (SELECT 1 FROM government_support x WHERE x.supporter_id = s.id) THEN 'active' ELSE 'prospect' END
  FROM government_supporters s
  ON CONFLICT (supporter_id) DO NOTHING;

-- The Investor & Government Relations Department gets the module at Edit
-- (its members do the work; the Super Admin can change it in Organization).
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM one_time_migrations WHERE key = 'relations_module_seed') THEN
    INSERT INTO department_modules (department_id, module_key, level)
      SELECT id, 'relations', 'edit' FROM departments WHERE lower(name) = 'investor & government relations'
    ON CONFLICT DO NOTHING;
    INSERT INTO one_time_migrations (key) VALUES ('relations_module_seed');
  END IF;
END $$;

-- 0.5.101 (docs/erp-v6-roadmap.md "Investor & Government Relations", part 2;
-- the user's "go" on the defaults, 2026-12-08): meetings and follow-ups.
-- Every meeting, call, email, visit or documents sent, with who took part
-- (our staff, their people), notes and the next step. A follow-up date
-- emails the relationship owner (or, with no owner, whoever logged it) on
-- the morning it's due (the reminder sweep). A future meeting, call or visit
-- can go on the Calendar for our attendees (calendar_event_id); the Calendar
-- shows a meeting only to its attendees, those above them and Admin-level.
CREATE TABLE IF NOT EXISTS relation_interactions (
  id SERIAL PRIMARY KEY,
  org_id INTEGER NOT NULL REFERENCES relation_orgs(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('meeting', 'call', 'email', 'visit', 'documents', 'other')),
  happened_at TIMESTAMPTZ NOT NULL,
  duration_minutes INTEGER CHECK (duration_minutes IS NULL OR duration_minutes BETWEEN 5 AND 1440),
  subject TEXT NOT NULL,
  notes TEXT NOT NULL DEFAULT '',
  next_step TEXT NOT NULL DEFAULT '',
  follow_up_on DATE,
  follow_up_done_at TIMESTAMPTZ,
  follow_up_done_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  follow_up_reminded_at TIMESTAMPTZ,
  calendar_event_id INTEGER REFERENCES events(id) ON DELETE SET NULL,
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS relation_interactions_org_idx ON relation_interactions (org_id, happened_at DESC);
CREATE INDEX IF NOT EXISTS relation_interactions_open_follow_up_idx ON relation_interactions (follow_up_on)
  WHERE follow_up_on IS NOT NULL AND follow_up_done_at IS NULL;

-- Who took part: our staff, and their people.
CREATE TABLE IF NOT EXISTS relation_interaction_users (
  interaction_id INTEGER NOT NULL REFERENCES relation_interactions(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  PRIMARY KEY (interaction_id, user_id)
);
CREATE TABLE IF NOT EXISTS relation_interaction_contacts (
  interaction_id INTEGER NOT NULL REFERENCES relation_interactions(id) ON DELETE CASCADE,
  contact_id INTEGER NOT NULL REFERENCES relation_contacts(id) ON DELETE CASCADE,
  PRIMARY KEY (interaction_id, contact_id)
);

-- 0.5.102 (docs/erp-v6-roadmap.md "Investor & Government Relations", part 3;
-- the user's "go" on the first options, 2026-12-08): funding rounds.
-- A round (equity or loan, as Accounting records investments) with a target,
-- and for equity the pre-money valuation and % offered. Each investor in it
-- moves through stages; Committed hands the investor to Accounting and tells
-- the accountant, who records the money when it arrives (Accounting →
-- Capital); the Relations team then links that investment, which makes the
-- entry Invested. Every stage change is kept.
CREATE TABLE IF NOT EXISTS funding_rounds (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  round_type TEXT NOT NULL CHECK (round_type IN ('equity', 'loan')),
  target_amount NUMERIC(13, 3) NOT NULL CHECK (target_amount > 0),
  currency TEXT NOT NULL DEFAULT 'OMR',
  pre_money_valuation NUMERIC(15, 3) CHECK (pre_money_valuation IS NULL OR pre_money_valuation > 0),
  equity_offered_pct NUMERIC(6, 3) CHECK (equity_offered_pct IS NULL OR (equity_offered_pct > 0 AND equity_offered_pct <= 100)),
  opens_on DATE,
  closes_on DATE,
  status TEXT NOT NULL DEFAULT 'planned' CHECK (status IN ('planned', 'open', 'closed', 'cancelled')),
  notes TEXT NOT NULL DEFAULT '',
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS round_investors (
  id SERIAL PRIMARY KEY,
  round_id INTEGER NOT NULL REFERENCES funding_rounds(id) ON DELETE CASCADE,
  org_id INTEGER NOT NULL REFERENCES relation_orgs(id) ON DELETE CASCADE,
  stage TEXT NOT NULL DEFAULT 'identified' CHECK (stage IN
    ('identified', 'contacted', 'meeting', 'materials', 'due_diligence', 'term_sheet', 'committed', 'invested', 'declined')),
  expected_amount NUMERIC(13, 3) CHECK (expected_amount IS NULL OR expected_amount > 0),
  committed_amount NUMERIC(13, 3) CHECK (committed_amount IS NULL OR committed_amount > 0),
  committed_on DATE,
  declined_reason TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  -- The investment the accountant recorded for it (one entry per investment).
  investment_id INTEGER UNIQUE REFERENCES investments(id) ON DELETE SET NULL,
  stage_changed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (round_id, org_id)
);
CREATE INDEX IF NOT EXISTS round_investors_org_idx ON round_investors (org_id);

CREATE TABLE IF NOT EXISTS round_investor_stages (
  id SERIAL PRIMARY KEY,
  round_investor_id INTEGER NOT NULL REFERENCES round_investors(id) ON DELETE CASCADE,
  from_stage TEXT,
  to_stage TEXT NOT NULL,
  changed_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  changed_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS round_investor_stages_entry_idx ON round_investor_stages (round_investor_id, changed_at);

-- 0.5.103 (docs/erp-v6-roadmap.md "Investor & Government Relations", part 4;
-- the user's "go" on the first options, 2026-12-08): government requests,
-- and the conditions and reporting duties that come with support or
-- investment.
-- A request to a government body (grant, in-kind support, endorsement,
-- MOU, approval or licence, pilot project, other) moves Preparing →
-- Submitted → Under review → Approved / Rejected → Received. Approved with an
-- amount hands the body to Accounting and tells the accountant; Received is
-- reached only by linking the support record the accountant made
-- (Accounting → Capital → Government support), as for investments.
CREATE TABLE IF NOT EXISTS government_requests (
  id SERIAL PRIMARY KEY,
  org_id INTEGER NOT NULL REFERENCES relation_orgs(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('grant', 'in_kind', 'endorsement', 'mou', 'approval', 'pilot', 'other')),
  title TEXT NOT NULL,
  reference TEXT NOT NULL DEFAULT '',
  currency TEXT NOT NULL DEFAULT 'OMR',
  amount_requested NUMERIC(13, 3) CHECK (amount_requested IS NULL OR amount_requested > 0),
  amount_approved NUMERIC(13, 3) CHECK (amount_approved IS NULL OR amount_approved > 0),
  stage TEXT NOT NULL DEFAULT 'preparing' CHECK (stage IN ('preparing', 'submitted', 'under_review', 'approved', 'rejected', 'received')),
  submitted_on DATE,
  decided_on DATE,
  decision_notes TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  owner_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  support_id INTEGER UNIQUE REFERENCES government_support(id) ON DELETE SET NULL,
  stage_changed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS government_requests_org_idx ON government_requests (org_id);
CREATE INDEX IF NOT EXISTS government_requests_stage_idx ON government_requests (stage);

CREATE TABLE IF NOT EXISTS government_request_stages (
  id SERIAL PRIMARY KEY,
  request_id INTEGER NOT NULL REFERENCES government_requests(id) ON DELETE CASCADE,
  from_stage TEXT,
  to_stage TEXT NOT NULL,
  changed_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  changed_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS government_request_stages_request_idx ON government_request_stages (request_id, changed_at);

-- What we owe in return (item 8): a milestone, a report or a condition, with
-- a due date, on an investor or a government body, optionally tied to one
-- request or one place in a funding round. Its owner (else the relationship
-- owner, else whoever added it) is emailed a week before it's due and on the
-- day, until it's marked done.
CREATE TABLE IF NOT EXISTS relation_obligations (
  id SERIAL PRIMARY KEY,
  org_id INTEGER NOT NULL REFERENCES relation_orgs(id) ON DELETE CASCADE,
  request_id INTEGER REFERENCES government_requests(id) ON DELETE CASCADE,
  round_investor_id INTEGER REFERENCES round_investors(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('report', 'milestone', 'condition')),
  title TEXT NOT NULL,
  details TEXT NOT NULL DEFAULT '',
  due_on DATE,
  owner_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  done_at TIMESTAMPTZ,
  done_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  early_reminded_at TIMESTAMPTZ,
  due_reminded_at TIMESTAMPTZ,
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (request_id IS NULL OR round_investor_id IS NULL)
);
CREATE INDEX IF NOT EXISTS relation_obligations_org_idx ON relation_obligations (org_id);
CREATE INDEX IF NOT EXISTS relation_obligations_open_idx ON relation_obligations (due_on) WHERE done_at IS NULL AND due_on IS NOT NULL;

-- 0.5.111: the check-in bar and the automatic check-out
-- (docs/erp-v6-roadmap.md, "The user's list of 2026-12-15"). last_seen_at:
-- the last time this person had the ERP open while checked in and not yet
-- out (their open pages report it, at most once a minute). A day still open
-- after Muscat midnight is closed at that time (the check-in time when
-- nothing came after) with auto_checked_out = true. An Admin's edit of the
-- record clears the flag: a person set the time then.
ALTER TABLE attendance_records ADD COLUMN IF NOT EXISTS last_seen_at TIMESTAMPTZ;
ALTER TABLE attendance_records ADD COLUMN IF NOT EXISTS auto_checked_out BOOLEAN NOT NULL DEFAULT false;
CREATE INDEX IF NOT EXISTS attendance_records_open_idx ON attendance_records (work_date) WHERE check_out_at IS NULL;

-- 0.5.113: Customer Relations, part 1 (docs/erp-v6-roadmap.md, "The user's
-- list of 2026-12-15", item 3; the user's answers "1 1 1 1", confirmed in the
-- terminal): Sales & CRM keeps customers AND prospects in the one `customers`
-- list, with each one's relationship profile (crm_accounts, one per
-- customer, made by the trigger below) and the people there (crm_contacts).
-- Accounting sees a customer only once it's in_accounting: every customer it
-- added, and a prospect once Sales hands it over ("Send to Accounting", or
-- its first sales order is confirmed). lib/customers.ts's Accounting reads
-- filter on it.
ALTER TABLE customers ADD COLUMN IF NOT EXISTS in_accounting BOOLEAN NOT NULL DEFAULT true;

CREATE TABLE IF NOT EXISTS crm_accounts (
  customer_id INTEGER PRIMARY KEY REFERENCES customers(id) ON DELETE CASCADE,
  org_type TEXT NOT NULL DEFAULT 'other',
  country TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'active',
  owner_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  website TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE crm_accounts DROP CONSTRAINT IF EXISTS crm_accounts_org_type_check;
ALTER TABLE crm_accounts ADD CONSTRAINT crm_accounts_org_type_check
  CHECK (org_type IN ('navy', 'coast_guard', 'port_authority', 'government', 'commercial', 'partner', 'other'));
ALTER TABLE crm_accounts DROP CONSTRAINT IF EXISTS crm_accounts_status_check;
ALTER TABLE crm_accounts ADD CONSTRAINT crm_accounts_status_check
  CHECK (status IN ('prospect', 'active', 'former', 'lost'));
CREATE INDEX IF NOT EXISTS crm_accounts_owner_idx ON crm_accounts (owner_id);
CREATE INDEX IF NOT EXISTS crm_accounts_status_idx ON crm_accounts (status);

CREATE TABLE IF NOT EXISTS crm_contacts (
  id SERIAL PRIMARY KEY,
  customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  title TEXT NOT NULL DEFAULT '',
  decision_role TEXT NOT NULL DEFAULT 'other',
  email TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  is_primary BOOLEAN NOT NULL DEFAULT false,
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE crm_contacts DROP CONSTRAINT IF EXISTS crm_contacts_decision_role_check;
ALTER TABLE crm_contacts ADD CONSTRAINT crm_contacts_decision_role_check
  CHECK (decision_role IN ('decision_maker', 'influencer', 'technical', 'user', 'procurement', 'other'));
CREATE INDEX IF NOT EXISTS crm_contacts_customer_idx ON crm_contacts (customer_id);
CREATE UNIQUE INDEX IF NOT EXISTS crm_contacts_one_primary_idx ON crm_contacts (customer_id) WHERE is_primary;

-- Every customer has its profile: one Accounting adds is a customer
-- ("active"); one Sales adds starts as a prospect.
CREATE OR REPLACE FUNCTION crm_account_for_customer() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO crm_accounts (customer_id, status)
    VALUES (NEW.id, CASE WHEN NEW.in_accounting THEN 'active' ELSE 'prospect' END)
    ON CONFLICT (customer_id) DO NOTHING;
  RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS customers_crm_account ON customers;
CREATE TRIGGER customers_crm_account AFTER INSERT ON customers
  FOR EACH ROW EXECUTE FUNCTION crm_account_for_customer();

-- The customers that already exist are customers.
INSERT INTO crm_accounts (customer_id, status) SELECT id, 'active' FROM customers ON CONFLICT (customer_id) DO NOTHING;

-- The Sales Department does the work: Sales at Edit (was View). Orders stay
-- Admin-level, as before; Edit is for customers, people and (later) the
-- pipeline. The Super Admin can change it in Organization.
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM one_time_migrations WHERE key = 'crm_sales_edit_seed') THEN
    INSERT INTO department_modules (department_id, module_key, level)
      SELECT id, 'sales', 'edit' FROM departments WHERE lower(name) = 'sales'
    ON CONFLICT (department_id, module_key) DO UPDATE SET level = 'edit' WHERE department_modules.level = 'view';
    INSERT INTO one_time_migrations (key) VALUES ('crm_sales_edit_seed');
  END IF;
END $$;

-- 0.5.114: Customer Relations, part 2: the opportunity pipeline. A possible
-- deal with a customer or prospect: what's offered, its stage, value and
-- currency, probability (a default per stage, editable), expected close
-- date, owner, where it came from, and why it was lost. Won and Lost close
-- it (closed_on). Deleting the customer (only a prospect Accounting hasn't
-- got) takes its opportunities with it.
CREATE TABLE IF NOT EXISTS crm_opportunities (
  id SERIAL PRIMARY KEY,
  customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  offering TEXT NOT NULL DEFAULT '',
  stage TEXT NOT NULL DEFAULT 'identified',
  value NUMERIC(15, 3) NOT NULL DEFAULT 0,
  currency TEXT NOT NULL DEFAULT 'OMR',
  probability INTEGER NOT NULL DEFAULT 10,
  expected_close_on DATE,
  owner_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  source TEXT NOT NULL DEFAULT 'direct',
  lost_reason TEXT NOT NULL DEFAULT '',
  closed_on DATE,
  notes TEXT NOT NULL DEFAULT '',
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE crm_opportunities DROP CONSTRAINT IF EXISTS crm_opportunities_stage_check;
ALTER TABLE crm_opportunities ADD CONSTRAINT crm_opportunities_stage_check
  CHECK (stage IN ('identified', 'qualified', 'proposal', 'negotiation', 'won', 'lost', 'on_hold'));
ALTER TABLE crm_opportunities DROP CONSTRAINT IF EXISTS crm_opportunities_source_check;
ALTER TABLE crm_opportunities ADD CONSTRAINT crm_opportunities_source_check
  CHECK (source IN ('direct', 'tender', 'referral', 'exhibition', 'partner', 'other'));
ALTER TABLE crm_opportunities DROP CONSTRAINT IF EXISTS crm_opportunities_probability_check;
ALTER TABLE crm_opportunities ADD CONSTRAINT crm_opportunities_probability_check CHECK (probability BETWEEN 0 AND 100);
ALTER TABLE crm_opportunities DROP CONSTRAINT IF EXISTS crm_opportunities_value_check;
ALTER TABLE crm_opportunities ADD CONSTRAINT crm_opportunities_value_check CHECK (value >= 0);
CREATE INDEX IF NOT EXISTS crm_opportunities_customer_idx ON crm_opportunities (customer_id);
CREATE INDEX IF NOT EXISTS crm_opportunities_stage_idx ON crm_opportunities (stage);
CREATE INDEX IF NOT EXISTS crm_opportunities_owner_idx ON crm_opportunities (owner_id);

-- 0.5.115: Customer Relations, part 3: activities and follow-ups. Every
-- meeting, call, email, demo, site visit or exhibition with a customer or
-- prospect (optionally about one of its opportunities), who took part on
-- each side, notes, the next step and a follow-up date. The follow-up is
-- for the opportunity's owner, else the customer's owner, else whoever
-- logged it: emailed on the morning it's due (the reminder sweep's
-- "sweep.crm" step) and listed under Sales → Follow-ups until marked done.
-- A future meeting, call, demo or site visit can go on the Calendar for our
-- side (calendar_event_id), the same way Investor & Government Relations
-- does it.
CREATE TABLE IF NOT EXISTS crm_activities (
  id SERIAL PRIMARY KEY,
  customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  opportunity_id INTEGER REFERENCES crm_opportunities(id) ON DELETE SET NULL,
  kind TEXT NOT NULL,
  happened_at TIMESTAMPTZ NOT NULL,
  duration_minutes INTEGER,
  subject TEXT NOT NULL,
  notes TEXT NOT NULL DEFAULT '',
  next_step TEXT NOT NULL DEFAULT '',
  follow_up_on DATE,
  follow_up_done_at TIMESTAMPTZ,
  follow_up_done_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  follow_up_reminded_at TIMESTAMPTZ,
  calendar_event_id INTEGER REFERENCES events(id) ON DELETE SET NULL,
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE crm_activities DROP CONSTRAINT IF EXISTS crm_activities_kind_check;
ALTER TABLE crm_activities ADD CONSTRAINT crm_activities_kind_check
  CHECK (kind IN ('meeting', 'call', 'email', 'demo', 'site_visit', 'exhibition', 'other'));
ALTER TABLE crm_activities DROP CONSTRAINT IF EXISTS crm_activities_duration_check;
ALTER TABLE crm_activities ADD CONSTRAINT crm_activities_duration_check
  CHECK (duration_minutes IS NULL OR duration_minutes BETWEEN 5 AND 1440);
CREATE INDEX IF NOT EXISTS crm_activities_customer_idx ON crm_activities (customer_id, happened_at DESC);
CREATE INDEX IF NOT EXISTS crm_activities_open_follow_up_idx ON crm_activities (follow_up_on)
  WHERE follow_up_on IS NOT NULL AND follow_up_done_at IS NULL;

CREATE TABLE IF NOT EXISTS crm_activity_users (
  activity_id INTEGER NOT NULL REFERENCES crm_activities(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  PRIMARY KEY (activity_id, user_id)
);
CREATE TABLE IF NOT EXISTS crm_activity_contacts (
  activity_id INTEGER NOT NULL REFERENCES crm_activities(id) ON DELETE CASCADE,
  contact_id INTEGER NOT NULL REFERENCES crm_contacts(id) ON DELETE CASCADE,
  PRIMARY KEY (activity_id, contact_id)
);

-- 0.5.116: Customer Relations, item 4: tenders, bid / no-bid. A tender
-- opportunity's details (one row per opportunity): the reference, who issues
-- it (the Tender Board's Esnad, or the Ministry of Defence's, the Royal Oman
-- Police's or another body's own tender board), the submission and
-- clarification deadlines, the bid bond, and the go / no-go decision with a
-- 1-5 scorecard (capability fit, competition, cost to bid, strategic value)
-- and who decided. No bid closes the opportunity as Lost. The owner is
-- reminded a week before the submission deadline and on the day (the sweep's
-- "sweep.crm" step); a new deadline is reminded again.
CREATE TABLE IF NOT EXISTS crm_tenders (
  opportunity_id INTEGER PRIMARY KEY REFERENCES crm_opportunities(id) ON DELETE CASCADE,
  reference TEXT NOT NULL DEFAULT '',
  issuing_body TEXT NOT NULL DEFAULT '',
  submission_deadline TIMESTAMPTZ,
  clarification_deadline DATE,
  bid_bond_required BOOLEAN NOT NULL DEFAULT false,
  bid_bond_amount NUMERIC(15, 3),
  bid_bond_currency TEXT NOT NULL DEFAULT 'OMR',
  notes TEXT NOT NULL DEFAULT '',
  decision TEXT NOT NULL DEFAULT 'pending',
  score_fit SMALLINT,
  score_competition SMALLINT,
  score_cost SMALLINT,
  score_strategic SMALLINT,
  decision_note TEXT NOT NULL DEFAULT '',
  decided_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  decided_at TIMESTAMPTZ,
  week_reminded_at TIMESTAMPTZ,
  day_reminded_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE crm_tenders DROP CONSTRAINT IF EXISTS crm_tenders_decision_check;
ALTER TABLE crm_tenders ADD CONSTRAINT crm_tenders_decision_check CHECK (decision IN ('pending', 'bid', 'no_bid'));
ALTER TABLE crm_tenders DROP CONSTRAINT IF EXISTS crm_tenders_scores_check;
ALTER TABLE crm_tenders ADD CONSTRAINT crm_tenders_scores_check CHECK (
  (score_fit IS NULL OR score_fit BETWEEN 1 AND 5) AND (score_competition IS NULL OR score_competition BETWEEN 1 AND 5)
  AND (score_cost IS NULL OR score_cost BETWEEN 1 AND 5) AND (score_strategic IS NULL OR score_strategic BETWEEN 1 AND 5));
ALTER TABLE crm_tenders DROP CONSTRAINT IF EXISTS crm_tenders_bond_check;
ALTER TABLE crm_tenders ADD CONSTRAINT crm_tenders_bond_check CHECK (bid_bond_amount IS NULL OR bid_bond_amount >= 0);
CREATE INDEX IF NOT EXISTS crm_tenders_deadline_idx ON crm_tenders (submission_deadline) WHERE decision <> 'no_bid';

-- 0.5.117: Customer Relations, item 5: quotations. Versions per opportunity
-- (1, 2, …; numbered QT-<opportunity>-<version>), each with lines
-- (quantity, unit price, discount %, VAT type as invoices have it), a
-- validity date, terms and notes. Draft → Sent → Accepted or Rejected;
-- sending a newer version marks the older open ones Superseded; a sent one
-- past its validity date shows as Expired and can't be accepted. Accepting
-- makes a draft sales order with its lines (net unit prices), marks the
-- opportunity Won and hands the customer to Accounting.
CREATE TABLE IF NOT EXISTS crm_quotes (
  id SERIAL PRIMARY KEY,
  opportunity_id INTEGER NOT NULL REFERENCES crm_opportunities(id) ON DELETE CASCADE,
  version INTEGER NOT NULL,
  quote_number TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft',
  currency TEXT NOT NULL DEFAULT 'OMR',
  quote_date DATE NOT NULL,
  valid_until DATE,
  terms TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  sent_at TIMESTAMPTZ,
  decided_at TIMESTAMPTZ,
  decided_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  reject_reason TEXT NOT NULL DEFAULT '',
  sales_order_id INTEGER REFERENCES sales_orders(id) ON DELETE SET NULL,
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (opportunity_id, version)
);
ALTER TABLE crm_quotes DROP CONSTRAINT IF EXISTS crm_quotes_status_check;
ALTER TABLE crm_quotes ADD CONSTRAINT crm_quotes_status_check
  CHECK (status IN ('draft', 'sent', 'accepted', 'rejected', 'superseded'));
CREATE INDEX IF NOT EXISTS crm_quotes_opportunity_idx ON crm_quotes (opportunity_id);
-- One accepted quotation per opportunity.
CREATE UNIQUE INDEX IF NOT EXISTS crm_quotes_one_accepted_idx ON crm_quotes (opportunity_id) WHERE status = 'accepted';

CREATE TABLE IF NOT EXISTS crm_quote_items (
  id SERIAL PRIMARY KEY,
  quote_id INTEGER NOT NULL REFERENCES crm_quotes(id) ON DELETE CASCADE,
  description TEXT NOT NULL,
  quantity NUMERIC(12, 2) NOT NULL DEFAULT 1,
  unit_price NUMERIC(13, 3) NOT NULL DEFAULT 0,
  discount_pct NUMERIC(5, 2) NOT NULL DEFAULT 0,
  vat_type TEXT NOT NULL DEFAULT 'standard',
  vat_rate NUMERIC(5, 2) NOT NULL DEFAULT 0,
  line_amount NUMERIC(13, 3) NOT NULL DEFAULT 0,
  vat_amount NUMERIC(13, 3) NOT NULL DEFAULT 0,
  sort_order INTEGER NOT NULL DEFAULT 0
);
ALTER TABLE crm_quote_items DROP CONSTRAINT IF EXISTS crm_quote_items_check;
ALTER TABLE crm_quote_items ADD CONSTRAINT crm_quote_items_check CHECK (
  quantity > 0 AND unit_price >= 0 AND discount_pct >= 0 AND discount_pct <= 100
  AND vat_type IN ('standard', 'zero_rated', 'exempt', 'out_of_scope'));
CREATE INDEX IF NOT EXISTS crm_quote_items_quote_idx ON crm_quote_items (quote_id);

-- 0.5.120: Customer Relations item 8 (docs/erp-v6-roadmap.md, "The user's
-- list of 2026-12-15", item 3 → 8; the user's "all recommended options" on
-- Telegram, 2026-12-17): the customer's profile, what to offer and when.
-- Their budget cycle (the months their fiscal year starts, budget requests
-- are prepared and the budget is approved) and the sea areas and ports they
-- operate in sit on crm_accounts; their fleet and assets and their mission
-- needs are lists of their own. The account owner is emailed 8 weeks before
-- the preparation month (the sweep's "sweep.crm" step); budget_reminded_for
-- is the first day of the window last reminded, so it's once a year.
ALTER TABLE crm_accounts ADD COLUMN IF NOT EXISTS fiscal_year_start_month SMALLINT;
ALTER TABLE crm_accounts ADD COLUMN IF NOT EXISTS budget_prep_month SMALLINT;
ALTER TABLE crm_accounts ADD COLUMN IF NOT EXISTS budget_approval_month SMALLINT;
ALTER TABLE crm_accounts ADD COLUMN IF NOT EXISTS budget_notes TEXT NOT NULL DEFAULT '';
ALTER TABLE crm_accounts ADD COLUMN IF NOT EXISTS operating_areas TEXT[] NOT NULL DEFAULT '{}';
ALTER TABLE crm_accounts ADD COLUMN IF NOT EXISTS budget_reminded_for DATE;
ALTER TABLE crm_accounts DROP CONSTRAINT IF EXISTS crm_accounts_budget_months_check;
ALTER TABLE crm_accounts ADD CONSTRAINT crm_accounts_budget_months_check CHECK (
  (fiscal_year_start_month IS NULL OR fiscal_year_start_month BETWEEN 1 AND 12)
  AND (budget_prep_month IS NULL OR budget_prep_month BETWEEN 1 AND 12)
  AND (budget_approval_month IS NULL OR budget_approval_month BETWEEN 1 AND 12));

CREATE TABLE IF NOT EXISTS crm_assets (
  id SERIAL PRIMARY KEY,
  customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  asset_type TEXT NOT NULL DEFAULT 'other',
  model TEXT NOT NULL DEFAULT '',
  quantity INTEGER NOT NULL DEFAULT 1,
  maker TEXT NOT NULL DEFAULT '',
  is_ours BOOLEAN NOT NULL DEFAULT false,
  in_service_year SMALLINT,
  replacement_year SMALLINT,
  notes TEXT NOT NULL DEFAULT '',
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE crm_assets DROP CONSTRAINT IF EXISTS crm_assets_check;
ALTER TABLE crm_assets ADD CONSTRAINT crm_assets_check CHECK (
  asset_type IN ('patrol_boat', 'interceptor', 'rhib', 'radar_sensor', 'other')
  AND quantity >= 1
  AND (in_service_year IS NULL OR in_service_year BETWEEN 1950 AND 2100)
  AND (replacement_year IS NULL OR replacement_year BETWEEN 1950 AND 2100)
  AND (in_service_year IS NULL OR replacement_year IS NULL OR replacement_year >= in_service_year));
CREATE INDEX IF NOT EXISTS crm_assets_customer_idx ON crm_assets (customer_id);
CREATE INDEX IF NOT EXISTS crm_assets_replacement_idx ON crm_assets (replacement_year) WHERE replacement_year IS NOT NULL;

CREATE TABLE IF NOT EXISTS crm_needs (
  id SERIAL PRIMARY KEY,
  customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  need TEXT NOT NULL,
  priority TEXT NOT NULL DEFAULT 'medium',
  -- The opportunity that answers it (one of this customer's); without one,
  -- or with a lost one, it's something to chase.
  opportunity_id INTEGER REFERENCES crm_opportunities(id) ON DELETE SET NULL,
  notes TEXT NOT NULL DEFAULT '',
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE crm_needs DROP CONSTRAINT IF EXISTS crm_needs_priority_check;
ALTER TABLE crm_needs ADD CONSTRAINT crm_needs_priority_check CHECK (priority IN ('high', 'medium', 'low'));
CREATE INDEX IF NOT EXISTS crm_needs_customer_idx ON crm_needs (customer_id);

-- 0.5.121: Customer Relations item 10 (docs/erp-v6-roadmap.md, "The user's
-- list of 2026-12-15", item 3 → 10; the user's "go with all recommended
-- options", 2026-12-19): exhibitions, conferences, demo days and campaigns
-- (crm_events, with our team going in crm_event_staff and a Calendar
-- meeting for them), and the leads captured there (crm_leads). A lead is
-- converted into a customer's person (a new prospect or an existing
-- customer), optionally with an opportunity linked back to the event
-- (crm_opportunities.event_id). A lead still New a week after its event
-- ends is emailed to its owner once (reminded_at; the sweep's "sweep.crm").
CREATE TABLE IF NOT EXISTS crm_events (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'exhibition',
  starts_on DATE NOT NULL,
  ends_on DATE NOT NULL,
  location TEXT NOT NULL DEFAULT '',
  cost NUMERIC(13, 3),
  currency TEXT NOT NULL DEFAULT 'OMR',
  goal TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  owner_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  calendar_event_id INTEGER REFERENCES events(id) ON DELETE SET NULL,
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE crm_events DROP CONSTRAINT IF EXISTS crm_events_check;
ALTER TABLE crm_events ADD CONSTRAINT crm_events_check CHECK (
  kind IN ('exhibition', 'conference', 'demo_day', 'campaign') AND ends_on >= starts_on AND (cost IS NULL OR cost >= 0));
CREATE INDEX IF NOT EXISTS crm_events_starts_idx ON crm_events (starts_on DESC);

CREATE TABLE IF NOT EXISTS crm_event_staff (
  event_id INTEGER NOT NULL REFERENCES crm_events(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  PRIMARY KEY (event_id, user_id)
);

CREATE TABLE IF NOT EXISTS crm_leads (
  id SERIAL PRIMARY KEY,
  event_id INTEGER NOT NULL REFERENCES crm_events(id) ON DELETE CASCADE,
  person_name TEXT NOT NULL,
  organization TEXT NOT NULL DEFAULT '',
  title TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL DEFAULT '',
  interest TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  owner_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'new',
  status_changed_at TIMESTAMPTZ,
  customer_id INTEGER REFERENCES customers(id) ON DELETE SET NULL,
  contact_id INTEGER REFERENCES crm_contacts(id) ON DELETE SET NULL,
  opportunity_id INTEGER REFERENCES crm_opportunities(id) ON DELETE SET NULL,
  reminded_at TIMESTAMPTZ,
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE crm_leads DROP CONSTRAINT IF EXISTS crm_leads_status_check;
ALTER TABLE crm_leads ADD CONSTRAINT crm_leads_status_check CHECK (status IN ('new', 'contacted', 'converted', 'discarded'));
CREATE INDEX IF NOT EXISTS crm_leads_event_idx ON crm_leads (event_id);
CREATE INDEX IF NOT EXISTS crm_leads_new_idx ON crm_leads (event_id) WHERE status = 'new' AND reminded_at IS NULL;

ALTER TABLE crm_opportunities ADD COLUMN IF NOT EXISTS event_id INTEGER REFERENCES crm_events(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS crm_opportunities_event_idx ON crm_opportunities (event_id) WHERE event_id IS NOT NULL;

-- 0.5.124: Customer Relations item 11 (docs/erp-v6-roadmap.md, "The user's
-- list of 2026-12-15", item 3 → 11; the user's answers in the terminal,
-- 2026-12-21): local partners, i.e. commission agents and referral partners,
-- and their commission. A partner is a customer-list entry of type Partner
-- with an agreement (crm_partners, one per customer): agent or referral, the
-- countries it covers, the customer types it covers, exclusive or not, its
-- usual commission (a % of a deal's value before VAT, or a fixed fee), its
-- dates and the Oman commercial agency registration number; and its due
-- diligence: three checks, then Approve on Sales, before it can go on a
-- deal. crm_commissions puts a partner on an opportunity with the terms for
-- that deal: expected while the deal is open, earned once it's Won.
-- Approving (Approve on Sales) fixes the amount; marking it paid records the
-- date and reference. An approved or paid commission is never deleted (the
-- trigger below backs up the app's own checks). The account owner is emailed
-- 60 days before an agreement ends (renewal_reminded_for is the end date last
-- reminded; the sweep's "sweep.crm").
CREATE TABLE IF NOT EXISTS crm_partners (
  customer_id INTEGER PRIMARY KEY REFERENCES customers(id) ON DELETE CASCADE,
  kind TEXT NOT NULL DEFAULT 'agent',
  territories TEXT[] NOT NULL DEFAULT '{}',
  customer_types TEXT[] NOT NULL DEFAULT '{}',
  exclusive BOOLEAN NOT NULL DEFAULT false,
  commission_basis TEXT NOT NULL DEFAULT 'percent',
  commission_percent NUMERIC(6, 3),
  commission_amount NUMERIC(15, 3),
  commission_currency TEXT NOT NULL DEFAULT 'OMR',
  starts_on DATE,
  ends_on DATE,
  registration_no TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  dd_background BOOLEAN NOT NULL DEFAULT false,
  dd_no_officials BOOLEAN NOT NULL DEFAULT false,
  dd_anti_bribery BOOLEAN NOT NULL DEFAULT false,
  dd_notes TEXT NOT NULL DEFAULT '',
  dd_decision TEXT NOT NULL DEFAULT 'pending',
  dd_decision_note TEXT NOT NULL DEFAULT '',
  dd_decided_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  dd_decided_at TIMESTAMPTZ,
  renewal_reminded_for DATE,
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE crm_partners DROP CONSTRAINT IF EXISTS crm_partners_check;
ALTER TABLE crm_partners ADD CONSTRAINT crm_partners_check CHECK (
  kind IN ('agent', 'referral')
  AND commission_basis IN ('percent', 'fixed')
  AND dd_decision IN ('pending', 'approved', 'rejected')
  AND (commission_percent IS NULL OR (commission_percent > 0 AND commission_percent <= 100))
  AND (commission_amount IS NULL OR commission_amount > 0)
  AND (starts_on IS NULL OR ends_on IS NULL OR ends_on >= starts_on)
  AND (dd_decision <> 'approved' OR (dd_background AND dd_no_officials AND dd_anti_bribery)));

CREATE TABLE IF NOT EXISTS crm_commissions (
  id SERIAL PRIMARY KEY,
  opportunity_id INTEGER NOT NULL REFERENCES crm_opportunities(id) ON DELETE CASCADE,
  partner_id INTEGER NOT NULL REFERENCES crm_partners(customer_id) ON DELETE CASCADE,
  basis TEXT NOT NULL DEFAULT 'percent',
  -- percent: of the deal's value before VAT, in the deal's currency;
  -- fixed: fixed_amount in currency.
  percent NUMERIC(6, 3),
  fixed_amount NUMERIC(15, 3),
  currency TEXT NOT NULL DEFAULT 'OMR',
  customer_paid BOOLEAN NOT NULL DEFAULT false,
  customer_paid_on DATE,
  approved_amount NUMERIC(15, 3),
  approved_currency TEXT,
  approved_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  approved_at TIMESTAMPTZ,
  paid_on DATE,
  paid_reference TEXT NOT NULL DEFAULT '',
  paid_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  paid_at TIMESTAMPTZ,
  notes TEXT NOT NULL DEFAULT '',
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (opportunity_id, partner_id)
);
ALTER TABLE crm_commissions DROP CONSTRAINT IF EXISTS crm_commissions_check;
ALTER TABLE crm_commissions ADD CONSTRAINT crm_commissions_check CHECK (
  basis IN ('percent', 'fixed')
  AND (basis <> 'percent' OR (percent IS NOT NULL AND percent > 0 AND percent <= 100))
  AND (basis <> 'fixed' OR (fixed_amount IS NOT NULL AND fixed_amount > 0))
  AND (approved_at IS NULL OR (approved_amount IS NOT NULL AND approved_amount >= 0 AND approved_currency IS NOT NULL))
  AND (paid_on IS NULL OR approved_at IS NOT NULL));
CREATE INDEX IF NOT EXISTS crm_commissions_opportunity_idx ON crm_commissions (opportunity_id);
CREATE INDEX IF NOT EXISTS crm_commissions_partner_idx ON crm_commissions (partner_id);

CREATE OR REPLACE FUNCTION crm_commissions_keep_settled() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.approved_at IS NOT NULL THEN
    RAISE EXCEPTION 'An approved or paid commission (id %) can''t be deleted', OLD.id USING ERRCODE = '23503';
  END IF;
  RETURN OLD;
END $$;
DROP TRIGGER IF EXISTS crm_commissions_keep_settled ON crm_commissions;
CREATE TRIGGER crm_commissions_keep_settled BEFORE DELETE ON crm_commissions
  FOR EACH ROW EXECUTE FUNCTION crm_commissions_keep_settled();

-- 0.5.125 (docs/erp-v6-roadmap.md "Investor & Government Relations" item 12;
-- the user's answers 2026-12-22): the cap table, in Investor & Government
-- Relations (View sees it, Edit changes it; Accounting never reads it).
-- "Include both options because right now it's just percent based equity
-- but we will move to shares as well very soon": one ledger of units.
--   - Percent-based (the start): 100% at the opening is 1,000,000 units
--     (lib/capTableDisplay.ts PERCENT_UNITS) and every entry is typed as a %;
--   - Share-based: the units are whole shares. "Switch to shares" is a
--     ledger entry (kind 'rebase') that scales every holding to the total
--     the user types, in whole shares, without changing anyone's %.
-- Holdings are never stored: they are the sum of cap_lines. Only the latest
-- entry can be undone, so the record reads as it happened.
CREATE TABLE IF NOT EXISTS cap_settings (
  id BOOLEAN PRIMARY KEY DEFAULT true CHECK (id),
  basis TEXT NOT NULL DEFAULT 'percent' CHECK (basis IN ('percent', 'shares')),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
INSERT INTO cap_settings (id) VALUES (true) ON CONFLICT (id) DO NOTHING;

-- Share classes: ordinary, or preferred with its liquidation preference
-- noted (a multiple of the money paid, and whether it also participates).
CREATE TABLE IF NOT EXISTS cap_classes (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('ordinary', 'preferred')),
  liquidation_multiple NUMERIC(6, 2) CHECK (liquidation_multiple IS NULL OR liquidation_multiple > 0),
  participating BOOLEAN NOT NULL DEFAULT false,
  notes TEXT NOT NULL DEFAULT '',
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (kind = 'preferred' OR (liquidation_multiple IS NULL AND participating = false))
);
CREATE UNIQUE INDEX IF NOT EXISTS cap_classes_name_idx ON cap_classes (lower(name));
INSERT INTO cap_classes (name, kind)
  SELECT 'Ordinary', 'ordinary' WHERE NOT EXISTS (SELECT 1 FROM cap_classes WHERE kind = 'ordinary');

-- Who holds: founders, investors (linked to their Relations profile, so a
-- funding round issues to the same holder), employees, others, and the one
-- option pool (made when the pool is first set).
CREATE TABLE IF NOT EXISTS cap_holders (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('founder', 'investor', 'employee', 'pool', 'other')),
  org_id INTEGER UNIQUE REFERENCES relation_orgs(id) ON DELETE SET NULL,
  notes TEXT NOT NULL DEFAULT '',
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (kind <> 'pool' OR org_id IS NULL)
);
CREATE UNIQUE INDEX IF NOT EXISTS cap_holders_one_pool_idx ON cap_holders ((kind)) WHERE kind = 'pool';

-- One ledger entry: the opening, a share issue, a funding round's issue
-- (round_id; unit_price is the round's price per share, or per unit while
-- percent-based), a transfer, an option pool change, options granted,
-- exercised or forfeited, or the switch to shares.
CREATE TABLE IF NOT EXISTS cap_events (
  id SERIAL PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('opening', 'issue', 'round', 'transfer', 'pool', 'grant', 'exercise', 'forfeit', 'rebase')),
  happened_on DATE NOT NULL,
  basis TEXT NOT NULL CHECK (basis IN ('percent', 'shares')),
  round_id INTEGER REFERENCES funding_rounds(id) ON DELETE RESTRICT,
  unit_price NUMERIC(24, 9) CHECK (unit_price IS NULL OR unit_price > 0),
  currency TEXT,
  note TEXT NOT NULL DEFAULT '',
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK ((kind = 'round') = (round_id IS NOT NULL)),
  CHECK (unit_price IS NULL OR currency IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS cap_events_round_idx ON cap_events (round_id);

-- SAFEs and convertible notes. Converted = a funding round's issue has a
-- line for it (cap_lines.convertible_id); otherwise outstanding or cancelled.
CREATE TABLE IF NOT EXISTS cap_convertibles (
  id SERIAL PRIMARY KEY,
  holder_id INTEGER NOT NULL REFERENCES cap_holders(id) ON DELETE RESTRICT,
  kind TEXT NOT NULL CHECK (kind IN ('safe', 'note')),
  currency TEXT NOT NULL DEFAULT 'OMR',
  amount NUMERIC(15, 3) NOT NULL CHECK (amount > 0),
  valuation_cap NUMERIC(15, 3) CHECK (valuation_cap IS NULL OR valuation_cap > 0),
  discount_pct NUMERIC(6, 3) CHECK (discount_pct IS NULL OR (discount_pct > 0 AND discount_pct < 100)),
  interest_pct NUMERIC(6, 3) CHECK (interest_pct IS NULL OR (interest_pct > 0 AND interest_pct <= 100)),
  issued_on DATE NOT NULL,
  maturity_on DATE,
  cancelled BOOLEAN NOT NULL DEFAULT false,
  notes TEXT NOT NULL DEFAULT '',
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (kind = 'note' OR interest_pct IS NULL),
  CHECK (maturity_on IS NULL OR maturity_on >= issued_on)
);
CREATE INDEX IF NOT EXISTS cap_convertibles_holder_idx ON cap_convertibles (holder_id);

-- Each holder's change in one entry: shares (in a class), options granted,
-- or the unallocated option pool. amount is the money paid for them, in the
-- entry's currency (a round's investor, a converted SAFE, a paid issue).
CREATE TABLE IF NOT EXISTS cap_lines (
  id SERIAL PRIMARY KEY,
  event_id INTEGER NOT NULL REFERENCES cap_events(id) ON DELETE CASCADE,
  holder_id INTEGER NOT NULL REFERENCES cap_holders(id) ON DELETE RESTRICT,
  instrument TEXT NOT NULL CHECK (instrument IN ('shares', 'options', 'pool')),
  class_id INTEGER REFERENCES cap_classes(id) ON DELETE RESTRICT,
  units NUMERIC(24, 6) NOT NULL CHECK (units <> 0),
  amount NUMERIC(15, 3) CHECK (amount IS NULL OR amount > 0),
  round_investor_id INTEGER REFERENCES round_investors(id) ON DELETE SET NULL,
  convertible_id INTEGER REFERENCES cap_convertibles(id) ON DELETE RESTRICT,
  CHECK ((instrument = 'shares') = (class_id IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS cap_lines_event_idx ON cap_lines (event_id);
CREATE INDEX IF NOT EXISTS cap_lines_holder_idx ON cap_lines (holder_id);
CREATE UNIQUE INDEX IF NOT EXISTS cap_lines_round_investor_idx ON cap_lines (round_investor_id) WHERE round_investor_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS cap_lines_convertible_idx ON cap_lines (convertible_id) WHERE convertible_id IS NOT NULL;
