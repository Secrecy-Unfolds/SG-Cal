import { del, get, put } from "@vercel/blob";

// Private file storage for sensitive uploads (0.5.33; prepared 2026-11-24,
// user's choice "prepare now, run later"). The four sensitive kinds
// (employee documents, vendor documents, transaction receipts, plan
// deliverables) go to a PRIVATE Vercel Blob store once one is connected:
// a private file has no public link at all and can only be read with the
// store's token, so only the app's checked /api/files route can open it.
//
// A Blob store is all-public or all-private (the access setting "must match
// the store"), so this is a second store beside the existing public one
// (which keeps profile photos and product pictures). Connect it in Vercel
// with the env var PRIVATE_BLOB_READ_WRITE_TOKEN. Until that is set,
// everything below behaves exactly as before (public store), so this can
// ship first; then scripts/move-files-to-private-blob.mjs moves the files
// already uploaded. A private file's address is
// https://<store>.private.blob.vercel-storage.com/<path> (@vercel/blob's
// constructBlobUrl).

const PRIVATE_HOST = /^[a-z0-9-]+\.private\.blob\.vercel-storage\.com$/i;

export function privateBlobToken(): string | null {
  return process.env.PRIVATE_BLOB_READ_WRITE_TOKEN?.trim() || null;
}

// The public store's token (BLOB_READ_WRITE_TOKEN), passed explicitly on
// every public call (0.5.44). @vercel/blob otherwise picks its credentials
// itself, and it tries OIDC + BLOB_STORE_ID before BLOB_READ_WRITE_TOKEN: a
// store connected to the project from the Vercel dashboard (which adds
// BLOB_STORE_ID) would silently take over every public upload and delete.
// Local dev points this at the dev store via .env.development.local, so dev
// can't write to or delete production's files.
export function publicBlobToken(): string | null {
  return process.env.BLOB_READ_WRITE_TOKEN?.trim() || null;
}

// Spread into a public call's options: `{ token }` when the token is set,
// else nothing (the library's own lookup, as before).
export function publicBlobAuth(): { token?: string } {
  const token = publicBlobToken();
  return token ? { token } : {};
}

export function isPrivateBlobUrl(url: string): boolean {
  try {
    const u = new URL(url);
    return u.protocol === "https:" && PRIVATE_HOST.test(u.hostname) && u.port === "";
  } catch {
    return false;
  }
}

// Store a sensitive upload: private when the private store is connected,
// else public as before. Returns the stored file's address.
export async function putSensitiveFile(pathname: string, body: File | Blob | Buffer, contentType?: string): Promise<string> {
  const token = privateBlobToken();
  const blob = token
    ? await put(pathname, body, { access: "private", token, addRandomSuffix: true, contentType })
    : await put(pathname, body, { access: "public", addRandomSuffix: true, contentType, ...publicBlobAuth() });
  return blob.url;
}

// Delete a stored file from whichever store holds it. Best-effort, like the
// app's other Blob deletes: a failure never fails the delete of the record.
export async function deleteStoredFile(url: string): Promise<void> {
  const token = isPrivateBlobUrl(url) ? privateBlobToken() : null;
  if (isPrivateBlobUrl(url) && !token) return;
  await del(url, token ? { token } : publicBlobAuth()).catch(() => {});
}

// A private file's content, or null if it's missing or the store isn't set.
export async function readPrivateFile(url: string): Promise<{ stream: ReadableStream<Uint8Array>; contentType: string; size: number } | null> {
  const token = privateBlobToken();
  if (!token || !isPrivateBlobUrl(url)) return null;
  const result = await get(url, { access: "private", token }).catch(() => null);
  if (!result || result.statusCode !== 200) return null;
  return { stream: result.stream, contentType: result.blob.contentType, size: result.blob.size };
}
