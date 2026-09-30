"use client";

import { useState } from "react";
import ProcurementListClient from "@/components/procurement/ProcurementListClient";
import VendorsListClient from "@/components/procurement/VendorsListClient";
import PurchaseOrdersListClient from "@/components/procurement/PurchaseOrdersListClient";
import RequisitionsListClient from "@/components/procurement/RequisitionsListClient";
import type { ProductData } from "@/components/procurement/ProductFormModal";
import type { VendorWithProductsRow } from "@/lib/procurement";
import type { PurchaseOrderRow } from "@/lib/purchaseOrders";
import type { PurchaseRequisitionRow } from "@/lib/purchaseRequisitions";
import type { PaginatedResult } from "@/lib/pagination";
import type { ProjectWithTeams } from "@/lib/projects";
import PageHeader from "@/components/hud/PageHeader";
import FolderTabs from "@/components/hud/FolderTabs";
import SiblingTeamsSummaryCard from "@/components/organization/SiblingTeamsSummaryCard";

type Tab = "products" | "vendors" | "orders" | "requisitions";

export default function ProcurementTabs({
  products,
  vendors,
  purchaseOrders,
  requisitions,
  projects,
  siblingTeams,
  actorId,
  isAdmin,
}: {
  products: PaginatedResult<ProductData>;
  vendors: PaginatedResult<VendorWithProductsRow>;
  purchaseOrders: PaginatedResult<PurchaseOrderRow>;
  requisitions: PaginatedResult<PurchaseRequisitionRow>;
  // v4 per-record narrowing — feeds Requisitions' optional Team/Project
  // picker (currently wired for Requisitions only; Purchase Orders' own
  // creation flow has no form modal — deferred).
  projects: ProjectWithTeams[];
  // v4 per-record narrowing — a Team Lead's aggregate-only summary of
  // sibling Teams' Purchase Order + Requisition counts (empty for anyone
  // else). See lib/orgScope.ts's getSiblingTeamIds/getSiblingTeamCounts.
  siblingTeams: { name: string; count: number }[];
  actorId: number;
  // Organization structure Phase 4: false for a department-module
  // "procurement" viewer — every tab renders read-only.
  isAdmin: boolean;
}) {
  const [tab, setTab] = useState<Tab>("products");

  return (
    <div>
      <PageHeader label="PROCUREMENT" title="Procurement Planning" />

      <SiblingTeamsSummaryCard teams={siblingTeams} />

      <FolderTabs
        tabs={[
          { key: "products", label: "Products" },
          { key: "vendors", label: "Vendors" },
          { key: "orders", label: "Purchase Orders" },
          { key: "requisitions", label: "Requisitions" },
        ]}
        active={tab}
        onChange={setTab}
      />

      {tab === "products" && <ProcurementListClient initial={products} isAdmin={isAdmin} />}
      {tab === "vendors" && <VendorsListClient initial={vendors} isAdmin={isAdmin} />}
      {tab === "orders" && <PurchaseOrdersListClient initial={purchaseOrders} isAdmin={isAdmin} />}
      {tab === "requisitions" && (
        <RequisitionsListClient initial={requisitions} projects={projects} actorId={actorId} isAdmin={isAdmin} />
      )}
    </div>
  );
}
