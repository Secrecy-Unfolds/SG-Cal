import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { listMyPayslips } from "@/lib/payslips";

export const runtime = "nodejs";

// The signed-in person's own payslips (0.5.94, payroll part 3), released
// months only, for Profile.
export async function GET() {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  return NextResponse.json({ payslips: await listMyPayslips(session.uid) });
}
