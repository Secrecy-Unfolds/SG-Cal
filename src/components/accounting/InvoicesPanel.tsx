"use client";

import { useState } from "react";
import InvoicesClient from "@/components/accounting/InvoicesClient";
import CustomersClient from "@/components/accounting/CustomersClient";
import type { CustomerRow } from "@/lib/customers";
import type { IssuedInvoiceRow } from "@/lib/invoices";
import type { BankAccountOption } from "@/lib/financialAccounts";
import type { PaginatedResult } from "@/lib/pagination";
import type { ProjectWithTeams } from "@/lib/projects";
import FolderTabs from "@/components/hud/FolderTabs";
import TabFade from "@/components/hud/TabFade";

type SubTab = "invoices" | "customers";

export default function InvoicesPanel({
  invoices,
  bankAccounts,
  customers,
  customersPage,
  projects,
  isAdmin,
}: {
  invoices: PaginatedResult<IssuedInvoiceRow>;
  // 0.5.63: Mark paid's "Paid into" choices.
  bankAccounts: BankAccountOption[];
  // Full, unpaginated list — InvoicesClient's customer picker and its "add a
  // customer first" empty-state check need every customer, not just the
  // current page of the Customers sub-tab.
  customers: CustomerRow[];
  customersPage: PaginatedResult<CustomerRow>;
  // v4 per-record narrowing — feeds the New Invoice modal's Team/Project picker.
  projects: ProjectWithTeams[];
  isAdmin: boolean;
}) {
  const [subTab, setSubTab] = useState<SubTab>("invoices");

  return (
    <div>
      <FolderTabs
        tabs={[
          { key: "invoices", label: "Invoices" },
          { key: "customers", label: "Customers" },
        ]}
        active={subTab}
        onChange={setSubTab}
      />

      <TabFade tabKey={subTab}>
        {subTab === "invoices" && (
          <InvoicesClient
            initial={invoices}
            bankAccounts={bankAccounts}
            customers={customers}
            projects={projects}
            isAdmin={isAdmin}
          />
        )}
        {subTab === "customers" && <CustomersClient initial={customersPage} isAdmin={isAdmin} />}
      </TabFade>
    </div>
  );
}
