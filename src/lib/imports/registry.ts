import type { ImportDefinition } from "@/lib/imports/context";
import { employeesImport } from "@/lib/imports/employeesImport";
import { calendarImport } from "@/lib/imports/calendarImport";
import { kpiImport } from "@/lib/imports/kpiImport";
import { plansImport } from "@/lib/imports/plansImport";
import { customersImport } from "@/lib/imports/customersImport";
import { vendorsImport } from "@/lib/imports/vendorsImport";
import { productsImport } from "@/lib/imports/productsImport";
import { inventoryImport } from "@/lib/imports/inventoryImport";
import { holidaysImport } from "@/lib/imports/holidaysImport";
import { relationContactsImport, relationGovernmentImport, relationInvestorsImport } from "@/lib/imports/relationsImport";
import { crmAccountsImport, crmContactsImport, crmLeadsImport } from "@/lib/imports/crmImport";

// Every import on the Import page (/imports), in display order within each
// group: its catalog entry (columns, which are required, what matches an
// existing record), who may run it (the same rule as its form), and how
// each row is saved. The template file is generated from the catalog, so
// the template and the importer can't disagree.
export const IMPORTS: ImportDefinition[] = [
  employeesImport,
  holidaysImport,
  calendarImport,
  kpiImport,
  plansImport,
  customersImport,
  // 0.5.119: Customer Relations (Sales → Customers) and the people there.
  crmAccountsImport,
  crmContactsImport,
  // 0.5.121: the leads met at an event.
  crmLeadsImport,
  vendorsImport,
  productsImport,
  inventoryImport,
  // 0.5.105: Investor & Government Relations.
  relationInvestorsImport,
  relationGovernmentImport,
  relationContactsImport,
];

export function importByKey(key: string): ImportDefinition | null {
  return IMPORTS.find((i) => i.catalog.key === key) ?? null;
}
