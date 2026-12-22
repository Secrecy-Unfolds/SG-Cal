import { NextRequest, NextResponse } from "next/server";
import {
  approveCrmCommission,
  markCrmCommissionPaid,
  setCrmCommissionCustomerPaid,
  undoCrmCommission,
} from "@/lib/crmPartners";
import { parseCrmCommissionPaidInput } from "@/lib/crmPartnersDisplay";
import { crmAccess, crmConflict, parseCrmId } from "@/lib/crmRoute";
import { todayMuscat } from "@/lib/time";

export const runtime = "nodejs";

const GONE = "That partner is no longer on the deal (it may have been removed)";

const ACTIONS = ["customer_paid", "customer_unpaid", "approve", "paid", "undo"] as const;
type Action = (typeof ACTIONS)[number];

// A partner's commission on a deal (0.5.124):
//   customer_paid / customer_unpaid  the "customer has paid us" tick (Edit)
//   approve                          fixes the amount owed (Approve on Sales)
//   paid                             the date and reference it was paid (Edit)
//   undo                             paid → approved, approved → earned (Approve)
export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  const action = body?.action as Action;
  const access = await crmAccess(action === "approve" || action === "undo" ? "approve" : "edit");
  if (!access.ok) return access.response;
  if (!ACTIONS.includes(action)) return NextResponse.json({ error: "Unknown action" }, { status: 400 });
  const id = parseCrmId(params.id);
  if (!id) return NextResponse.json({ error: "Invalid id" }, { status: 400 });
  try {
    if (action === "undo") {
      const undone = await undoCrmCommission(id);
      if (!undone) return NextResponse.json({ error: GONE }, { status: 404 });
      return NextResponse.json({ commission: undone.row, undid: undone.undid });
    }
    let commission;
    if (action === "customer_paid" || action === "customer_unpaid") {
      commission = await setCrmCommissionCustomerPaid(id, action === "customer_paid");
    } else if (action === "approve") {
      commission = await approveCrmCommission(id, access.session.uid);
    } else {
      const parsed = parseCrmCommissionPaidInput(body, todayMuscat());
      if ("error" in parsed) return NextResponse.json({ error: parsed.error }, { status: 400 });
      commission = await markCrmCommissionPaid(id, parsed.input, access.session.uid);
    }
    if (!commission) return NextResponse.json({ error: GONE }, { status: 404 });
    return NextResponse.json({ commission });
  } catch (err) {
    const conflict = crmConflict(err);
    if (conflict) return conflict;
    throw err;
  }
}
