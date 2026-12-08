// The ERP's module map (docs/erp-v6-roadmap.md, "ERP modules", 0.5.40): every
// module the sidebar lists, grouped along SeaGuard's value chain. The
// sidebar (components/AppShell.tsx), each planned module's placeholder page
// (components/modules/ModulePlaceholderPage.tsx), the module-map chart
// (static-pages/erp-module-map.html, kept in step by registry.test.ts) and
// the tests all read this one list, so they can't drift apart.
//
// Client-safe: no server-only imports (the sidebar is a client component).
//
// Access (the user's answer, 2026-11-26: "your recommendation"):
//   - a live module: today's rule. Admin-level sees it, anyone else when
//     their Department maps to its `liveKey` (lib/orgModules.ts), view-only;
//   - a planned module: Admin-level only, until it's built.
import type { LucideIcon } from "lucide-react";
import {
  BadgeCheck,
  Barcode,
  Boxes,
  ChartColumn,
  ChartNoAxesCombined,
  Cpu,
  DraftingCompass,
  Factory,
  FilePen,
  FileStack,
  FlaskConical,
  GraduationCap,
  Handshake,
  HardHat,
  Headset,
  KeyRound,
  Landmark,
  Layers,
  LifeBuoy,
  LockKeyhole,
  Package,
  Repeat,
  Route,
  Scale,
  ShieldHalf,
  Ship,
  ShoppingCart,
  Truck,
  UserCog,
  Users,
  Wallet,
  Wrench,
} from "lucide-react";
import type { ModuleKey } from "@/lib/orgModulesDisplay";
import { MODULE_TABS } from "@/lib/moduleTabs";

export type ModuleGroupKey =
  | "commercial"
  | "engineering"
  | "supply_chain"
  | "operations"
  | "service"
  | "finance"
  | "people"
  | "governance"
  | "insights"
  | "administration";

export type ModuleGroup = { key: ModuleGroupKey; label: string; icon: LucideIcon };

// Sidebar order: along the value chain (win the work, define the product,
// buy, build, deliver and support), then running the company.
export const MODULE_GROUPS: readonly ModuleGroup[] = [
  { key: "commercial", label: "Commercial", icon: Handshake },
  { key: "engineering", label: "Engineering", icon: DraftingCompass },
  { key: "supply_chain", label: "Supply Chain", icon: Truck },
  { key: "operations", label: "Operations", icon: Factory },
  { key: "service", label: "Service", icon: Headset },
  { key: "finance", label: "Finance", icon: Wallet },
  { key: "people", label: "People", icon: Users },
  { key: "governance", label: "Governance", icon: Scale },
  { key: "insights", label: "Insights", icon: ChartColumn },
  { key: "administration", label: "Administration", icon: KeyRound },
];

export type ErpModuleStatus = "live" | "planned";

export type ErpModule = {
  // Unique; also the module's node id in the module-map chart, so letters
  // and underscores only.
  key: string;
  label: string;
  group: ModuleGroupKey;
  href: string;
  icon: LucideIcon;
  status: ErpModuleStatus;
  // Live modules only: the module-access key (lib/orgModulesDisplay.ts),
  // which also names its sections (lib/moduleTabs.ts).
  liveKey?: ModuleKey;
  // Who owns it, in the company hierarchy's own words.
  owner: string;
  // One line: what it holds for SeaGuard.
  purpose: string;
  // Planned modules: the sections the first versions are expected to have
  // (the roadmap's "Module details"). Shown on the placeholder page.
  sections: readonly string[];
  // Live pages that hold related work today, shown on the placeholder page.
  // Admin-level pages only: the placeholder page itself is Admin-level.
  related?: readonly { label: string; href: string }[];
};

export const ERP_MODULES: readonly ErpModule[] = [
  // Commercial
  {
    key: "sales",
    label: "Sales & CRM",
    group: "commercial",
    href: "/sales",
    icon: ShoppingCart,
    status: "live",
    liveKey: "sales",
    owner: "Director of Commercial & Customer",
    purpose: "Customers, opportunities, quotations and sales orders.",
    sections: [],
  },
  {
    key: "contracts",
    label: "Contracts & Tenders",
    group: "commercial",
    href: "/contracts",
    icon: FilePen,
    status: "planned",
    owner: "Commercial, with Legal",
    purpose: "Government and defense tenders, bonds and guarantees, contracts, milestones and renewals.",
    sections: ["Tenders", "Bonds & guarantees", "Contracts", "Milestones", "Obligations & renewals"],
    related: [{ label: "Sales orders and customers", href: "/sales" }],
  },
  // Engineering
  {
    key: "plm",
    label: "Products & PLM",
    group: "engineering",
    href: "/plm",
    icon: Cpu,
    status: "planned",
    owner: "Head of Engineering (Engineering & R&D)",
    purpose:
      "The AMP product family, part numbers and revisions, engineering changes and configuration baselines.",
    sections: ["Product family", "Parts & revisions", "Engineering changes (ECR / ECO)", "Configuration baselines", "Requirements"],
    related: [{ label: "Products to buy (Procurement)", href: "/procurement?tab=products" }],
  },
  {
    key: "bom",
    label: "Bill of Materials",
    group: "engineering",
    href: "/bom",
    icon: Layers,
    status: "planned",
    owner: "Systems Engineering, with Manufacturing",
    purpose: "Multi-level BOMs per assembly revision, where-used, and the cost per platform.",
    sections: ["BOMs", "Where-used", "Cost roll-up", "BOM import"],
    related: [{ label: "Products and vendors (Procurement)", href: "/procurement" }],
  },
  {
    key: "testing",
    label: "Test & Validation",
    group: "engineering",
    href: "/testing",
    icon: FlaskConical,
    status: "planned",
    owner: "Director, Integration, Test & Validation",
    purpose: "Test plans, bench, simulation and sea-trial runs, and their results per serial and configuration.",
    sections: ["Test plans & procedures", "Test runs", "Results", "Sea-trial readiness", "Acceptance packs"],
  },
  // Supply Chain
  {
    key: "procurement",
    label: "Procurement & Vendors",
    group: "supply_chain",
    href: "/procurement",
    icon: Package,
    status: "live",
    liveKey: "procurement",
    owner: "Director of Supply Chain & Value",
    purpose: "Products to buy, vendors, requisitions, purchase orders and goods receipts.",
    sections: [],
  },
  {
    key: "inventory",
    label: "Inventory & Warehouse",
    group: "supply_chain",
    href: "/inventory",
    icon: Boxes,
    status: "live",
    liveKey: "inventory",
    owner: "Inventory Management",
    purpose: "Stock, locations and movements.",
    sections: [],
  },
  {
    key: "logistics",
    label: "Logistics",
    group: "supply_chain",
    href: "/logistics",
    icon: Route,
    status: "planned",
    owner: "Logistics (Director of Operations)",
    purpose: "Inbound shipments and customs, deliveries to customers and sea-trial sites, and export papers.",
    sections: ["Inbound shipments", "Customs clearance", "Outbound deliveries", "Export documents"],
    related: [{ label: "Purchase orders", href: "/procurement?tab=orders" }],
  },
  // Operations
  {
    key: "manufacturing",
    label: "Manufacturing & MRP",
    group: "operations",
    href: "/manufacturing",
    icon: Factory,
    status: "planned",
    owner: "Director, Manufacturing & Fabrication; Production",
    purpose: "Work centers, routings, work orders, the digital traveler and light material planning (MRP).",
    sections: ["Work orders", "Work centers", "Routings", "Digital traveler", "Material planning (MRP)"],
    related: [{ label: "Inventory", href: "/inventory" }],
  },
  {
    key: "quality",
    label: "Quality (QA/QC)",
    group: "operations",
    href: "/quality",
    icon: BadgeCheck,
    status: "planned",
    owner: "Quality Assurance",
    purpose: "Inspections, non-conformance reports (NCR), corrective actions (CAPA) and calibration.",
    sections: ["Inspections", "Non-conformances (NCR)", "Corrective actions (CAPA)", "Calibration", "Supplier quality"],
  },
  {
    key: "assets",
    label: "Assets & Serials",
    group: "operations",
    href: "/assets",
    icon: Barcode,
    status: "planned",
    owner: "Inventory Management, Maintenance",
    purpose: "Every unit by serial with its as-built configuration, and the company's own equipment.",
    sections: ["Units by serial", "As-built configuration", "Company equipment", "Maintenance & calibration plans"],
    related: [{ label: "Fixed and depreciating items (Inventory)", href: "/inventory" }],
  },
  {
    key: "hse",
    label: "HSE",
    group: "operations",
    href: "/hse",
    icon: HardHat,
    status: "planned",
    owner: "HSE (Director of Operations)",
    purpose: "Incidents and near misses, risk assessments, permits to work and the chemical register.",
    sections: ["Incidents & near misses", "Risk assessments", "Permits to work", "Safety inspections", "Chemical register"],
  },
  // Service
  {
    key: "deployments",
    label: "Projects & Deployments",
    group: "service",
    href: "/deployments",
    icon: Ship,
    status: "planned",
    owner: "Commercial & Customer, Customer Service",
    purpose: "Customer pilots, configuration, installation, deployment and acceptance.",
    sections: ["Deployment projects", "Milestones", "Units delivered", "Customer acceptance"],
    related: [{ label: "Internal projects", href: "/projects" }],
  },
  {
    key: "field_service",
    label: "Field Service & RMA",
    group: "service",
    href: "/field-service",
    icon: Wrench,
    status: "planned",
    owner: "Customer Service, Maintenance",
    purpose: "Service orders, technician visits, spare parts, returns (RMA) and warranty.",
    sections: ["Service orders", "Visits", "Returns (RMA)", "Warranty", "Spare parts used"],
  },
  {
    key: "support",
    label: "Support & SLA",
    group: "service",
    href: "/support",
    icon: LifeBuoy,
    status: "planned",
    owner: "Customer Service",
    purpose: "Customer tickets with response and resolution targets from the support contract.",
    sections: ["Tickets", "SLA targets", "Escalations", "Knowledge base"],
  },
  {
    key: "subscriptions",
    label: "Subscriptions & Licenses",
    group: "service",
    href: "/subscriptions",
    icon: Repeat,
    status: "planned",
    owner: "Commercial, with Finance",
    purpose: "Software, AI, support and maintenance subscriptions billed monthly, and license keys.",
    sections: ["Subscriptions", "Billing schedule", "Renewals", "License keys", "Our own software licenses"],
    related: [{ label: "Invoices (Accounting)", href: "/accounting?tab=invoices" }],
  },
  // Finance
  {
    key: "accounting",
    label: "Accounting & Finance",
    group: "finance",
    href: "/accounting",
    icon: Wallet,
    status: "live",
    liveKey: "accounting",
    owner: "Director of Finance (Accounting)",
    purpose: "Ledger, payroll, capital, statements and invoices.",
    sections: [],
  },
  // People
  {
    key: "hr",
    label: "HR & Payroll",
    group: "people",
    href: "/hr",
    icon: UserCog,
    status: "live",
    liveKey: "hr",
    owner: "Director of People (HR)",
    purpose: "Employees, leave, attendance and public holidays.",
    sections: [],
  },
  {
    key: "training",
    label: "Training & Certification",
    group: "people",
    href: "/training",
    icon: GraduationCap,
    status: "planned",
    owner: "HR, with the Capability Leads",
    purpose: "The competence matrix, training records, certificates with expiry dates, and customer training.",
    sections: ["Competence matrix", "Courses & sessions", "Certificates", "Customer training"],
    related: [{ label: "Employees (HR)", href: "/hr" }],
  },
  // Governance
  {
    // 0.5.100 (docs/erp-v6-roadmap.md "Investor & Government Relations"):
    // the IGR Department's module, on the investor and government-body
    // lists Accounting shares.
    key: "relations",
    label: "Investor & Government Relations",
    group: "governance",
    href: "/relations",
    icon: Landmark,
    status: "live",
    liveKey: "relations",
    owner: "Investor & Government Relations (Director of Corporate Affairs & Governance)",
    purpose: "Investors and government bodies, the people we deal with there, and where each relationship stands.",
    sections: [],
  },
  {
    key: "documents",
    label: "Documents (DMS)",
    group: "governance",
    href: "/documents",
    icon: FileStack,
    status: "planned",
    owner: "Quality / Configuration owner, Legal",
    purpose: "Controlled documents with SeaGuard's numbering, revisions, approvals, and the investor data room.",
    sections: ["Document register", "Revisions & approvals", "Classification & access", "Investor data room"],
  },
  {
    key: "compliance",
    label: "Compliance & Audit",
    group: "governance",
    href: "/compliance",
    icon: ShieldHalf,
    status: "planned",
    owner: "Internal Audit, Legal",
    purpose: "Licenses, permits and approvals with renewal dates, internal audits and the risk register.",
    sections: ["Obligations & renewals", "Internal audits", "Findings & actions", "Risk register"],
    related: [{ label: "Audit Log (system changes)", href: "/audit" }],
  },
  // Insights
  {
    key: "analytics",
    label: "Analytics (BI)",
    group: "insights",
    href: "/analytics",
    icon: ChartNoAxesCombined,
    status: "planned",
    owner: "Business Intelligence (CTO)",
    purpose: "Dashboards across modules: pipeline, cash, stock, production, quality, SLAs and recurring revenue.",
    sections: ["Commercial", "Finance", "Supply chain", "Operations", "Service"],
    related: [{ label: "Reports (PDF and CSV)", href: "/reports" }],
  },
  // Administration
  {
    key: "administration",
    label: "Access & Administration",
    group: "administration",
    href: "/administration",
    icon: LockKeyhole,
    status: "planned",
    owner: "IT (Super Admin)",
    purpose: "Roles and permissions per module, approval rules and document number series.",
    sections: ["Roles & permissions", "Approval rules", "Document numbers", "Integrations"],
    related: [{ label: "Organization", href: "/organization" }],
  },
];

// Not a sidebar entry: its own app, built last (the roadmap's Phase 8). Only
// the module-map chart shows it.
export const PORTAL_MODULE_KEY = "portal";

export function erpModuleByKey(key: string): ErpModule | null {
  return ERP_MODULES.find((m) => m.key === key) ?? null;
}

export function erpModulesInGroup(group: ModuleGroupKey): ErpModule[] {
  return ERP_MODULES.filter((m) => m.group === group);
}

function isOnPath(pathname: string, href: string): boolean {
  return pathname === href || pathname.startsWith(`${href}/`);
}

// The module whose page (or one of its detail pages, a live module's tab
// `activeOn` prefix, e.g. one Purchase Order) is open, or null.
export function erpModuleForPath(pathname: string): ErpModule | null {
  return (
    ERP_MODULES.find(
      (m) =>
        isOnPath(pathname, m.href) ||
        (m.liveKey !== undefined &&
          MODULE_TABS[m.liveKey].some((t) => t.activeOn !== undefined && pathname.startsWith(t.activeOn)))
    ) ?? null
  );
}

// Whether this viewer may open a module (see the access note at the top).
// `moduleKeys` = the live modules their Department maps to.
export function canOpenErpModule(m: ErpModule, viewer: { isAdmin: boolean; moduleKeys: readonly string[] }): boolean {
  if (viewer.isAdmin) return true;
  return m.status === "live" && m.liveKey !== undefined && viewer.moduleKeys.includes(m.liveKey);
}

export function visibleErpModules(viewer: { isAdmin: boolean; moduleKeys: readonly string[] }): ErpModule[] {
  return ERP_MODULES.filter((m) => canOpenErpModule(m, viewer));
}
