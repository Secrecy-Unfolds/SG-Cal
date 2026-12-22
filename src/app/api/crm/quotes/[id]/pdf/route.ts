import { NextRequest, NextResponse } from "next/server";
import { getCrmQuote, listCrmQuoteItems } from "@/lib/crmQuotes";
import { getCrmOpportunity } from "@/lib/crm";
import { getCustomerById } from "@/lib/customers";
import { renderQuotePdf } from "@/lib/pdf/quotePdf";
import { getCompanyVatin } from "@/lib/settings";
import { crmAccess, parseCrmId } from "@/lib/crmRoute";
import { goneMessage } from "@/lib/notFound";

export const runtime = "nodejs";

// A quotation as a PDF to send the customer (0.5.117). Anyone who can open
// Sales; no public link (send the file).
export async function GET(_req: NextRequest, { params }: { params: { id: string } }) {
  const access = await crmAccess("view");
  if (!access.ok) return access.response;
  const id = parseCrmId(params.id);
  if (!id) return NextResponse.json({ error: "Invalid id" }, { status: 400 });
  const quote = await getCrmQuote(id);
  if (!quote) return NextResponse.json({ error: goneMessage("quotation") }, { status: 404 });
  const opp = await getCrmOpportunity(quote.opportunity_id);
  if (!opp) return NextResponse.json({ error: goneMessage("opportunity") }, { status: 404 });
  const customer = await getCustomerById(opp.customer_id);
  if (!customer) return NextResponse.json({ error: goneMessage("customer") }, { status: 404 });
  const items = await listCrmQuoteItems(id);
  const buffer = await renderQuotePdf(quote, items, customer, opp.name, new Date(), await getCompanyVatin());
  return new NextResponse(new Uint8Array(buffer), {
    status: 200,
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="${quote.quote_number}.pdf"`,
    },
  });
}
