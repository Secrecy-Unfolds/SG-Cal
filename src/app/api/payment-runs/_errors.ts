import { NextResponse } from "next/server";
import { PaymentRunError } from "@/lib/paymentRuns";

// A PaymentRunError answers with its own message and status; anything else
// is re-thrown (500, logged).
export function paymentRunErrorResponse(err: unknown): NextResponse {
  if (err instanceof PaymentRunError) return NextResponse.json({ error: err.message }, { status: err.status });
  throw err;
}
