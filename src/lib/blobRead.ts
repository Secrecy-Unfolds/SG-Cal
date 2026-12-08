import { isPrivateBlobUrl, readPrivateFile } from "@/lib/privateBlob";

// The one place the server reads an uploaded file back from Vercel Blob
// (0.5.32): the checked file links (lib/fileAccess.ts) and the Employee
// profile's attached documents both come through here. Only the app's own
// Blob stores are ever read, never another address, even if one got into
// the database, and redirects are refused. Since 0.5.33 a file in the
// private store (lib/privateBlob.ts) is read with that store's token;
// a file still in the public store as before.

const PUBLIC_HOST = /^[a-z0-9-]+\.public\.blob\.vercel-storage\.com$/i;

export function isOwnBlobUrl(url: string): boolean {
  if (isPrivateBlobUrl(url)) return true;
  try {
    const u = new URL(url);
    return u.protocol === "https:" && PUBLIC_HOST.test(u.hostname) && u.port === "";
  } catch {
    return false;
  }
}

// A receipt from /api/accounting/upload: one of our Blob files, in the
// "accounting/" folder (0.5.33). A transaction accepts nothing else as its
// attachment, so no other stored file can be read through its receipt link.
export function isReceiptUpload(url: string): boolean {
  if (!isOwnBlobUrl(url)) return false;
  return new URL(url).pathname.startsWith("/accounting/");
}

// The response, ready to stream; null if not ours or not available.
export async function fetchStoredFile(url: string, fetchImpl: typeof fetch = fetch): Promise<Response | null> {
  if (!isOwnBlobUrl(url)) return null;
  if (isPrivateBlobUrl(url)) {
    const file = await readPrivateFile(url);
    if (!file) return null;
    return new Response(file.stream, {
      status: 200,
      headers: { "content-type": file.contentType, "content-length": String(file.size) },
    });
  }
  const res = await fetchImpl(url, { redirect: "error", signal: AbortSignal.timeout(15_000) }).catch(() => null);
  return res?.ok && res.body ? res : null;
}

// The whole file, if it's at most `maxBytes`; else null.
export async function readStoredFileBytes(
  url: string,
  maxBytes: number,
  fetchImpl: typeof fetch = fetch
): Promise<{ bytes: Uint8Array; contentType: string } | null> {
  const res = await fetchStoredFile(url, fetchImpl);
  if (!res) return null;
  if (Number(res.headers.get("content-length") ?? "0") > maxBytes) return null;
  const bytes = new Uint8Array(await res.arrayBuffer().catch(() => new ArrayBuffer(0)));
  if (bytes.length === 0 || bytes.length > maxBytes) return null;
  return { bytes, contentType: res.headers.get("content-type")?.split(";")[0] ?? "" };
}
