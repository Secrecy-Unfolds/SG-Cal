import { NextRequest, NextResponse } from "next/server";
import { putSensitiveFile } from "@/lib/privateBlob";
import { getSession } from "@/lib/auth";
import { isAdminLevel } from "@/lib/users";
import { canModule } from "@/lib/orgModules";

export const runtime = "nodejs";

const MAX_SIZE_BYTES = 4 * 1024 * 1024; // 4MB

// Reuses the same Vercel Blob upload infrastructure Procurement's product
// pictures use (see /api/procurement/upload) — a receipt/invoice attachment
// can be an image or a PDF, unlike a product picture.
export async function POST(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  // 0.5.89 (A2): staff filing an expense claim attach its receipt too.
  if (!isAdminLevel(session.role) && !(await canModule(session, "accounting", "edit"))) {
    return NextResponse.json({ error: "Only Admin-level accounts can upload attachments" }, { status: 403 });
  }

  if (!process.env.BLOB_READ_WRITE_TOKEN) {
    return NextResponse.json(
      { error: "Attachment uploads aren't configured yet (missing BLOB_READ_WRITE_TOKEN) — see SETUP.md" },
      { status: 500 }
    );
  }

  const formData = await req.formData().catch(() => null);
  const file = formData?.get("file");
  if (!file || !(file instanceof File)) {
    return NextResponse.json({ error: "No file uploaded" }, { status: 400 });
  }
  if (!file.type.startsWith("image/") && file.type !== "application/pdf") {
    return NextResponse.json({ error: "Only image or PDF files are allowed" }, { status: 400 });
  }
  if (file.size > MAX_SIZE_BYTES) {
    return NextResponse.json({ error: "File must be 4MB or smaller" }, { status: 400 });
  }

  const safeName = file.name.replace(/[^a-zA-Z0-9.\-_]/g, "_");
  // Private store when connected, else public as before (lib/privateBlob.ts, 0.5.33).
  const storedUrl = await putSensitiveFile(`accounting/${Date.now()}-${safeName}`, file, file.type || undefined);

  return NextResponse.json({ url: storedUrl }, { status: 201 });
}
