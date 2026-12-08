import { NextResponse } from "next/server";
import { PayrollError } from "@/lib/payrollBatches";
import { GlError } from "@/lib/gl/errors";

// A PayrollError (or a ledger refusal, e.g. a closed period) answers with
// its own message and status; anything else is re-thrown (500, logged).
export function payrollErrorResponse(err: unknown): NextResponse {
  if (err instanceof PayrollError || err instanceof GlError) return NextResponse.json({ error: err.message }, { status: err.status });
  throw err;
}
