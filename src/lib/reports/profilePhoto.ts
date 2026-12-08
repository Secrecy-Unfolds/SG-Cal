// Profile photos for the Employee profile PDF (0.5.30). A photo is whatever
// the person uploaded (Profile, or Users → Edit: any image, up to 4 MB,
// stored as is in Vercel Blob), so this is careful about what it embeds:
//   - only from the app's own Blob store (https://<store>.public.blob.
//     vercel-storage.com), never another address, even if one got into the
//     database;
//   - only a whole JPEG, or a plain PNG (8-bit, not interlaced), the two
//     kinds a PDF draws reliably; WebP, HEIC, GIF etc. show initials;
//   - at most 1.5 MB per photo and 3 MB per PDF, so a many-person export
//     stays well under the 4.5 MB a download can be on the live site;
//   - 5 seconds per photo at most.
// Anything else, or any error, gives null: the profile shows initials. The
// photos uploaded so far are small JPEGs (55 and 105 KB on 2026-11-24).

export const MAX_PHOTO_BYTES = 1_500_000;
export const PHOTO_BUDGET_BYTES = 3_000_000;
const TIMEOUT_MS = 5_000;
const BLOB_HOST = /^[a-z0-9-]+\.public\.blob\.vercel-storage\.com$/i;

export type PhotoBudget = { left: number };

export function newPhotoBudget(): PhotoBudget {
  return { left: PHOTO_BUDGET_BYTES };
}

export function isAllowedPhotoUrl(url: string): boolean {
  try {
    const u = new URL(url);
    return u.protocol === "https:" && BLOB_HOST.test(u.hostname) && u.port === "";
  } catch {
    return false;
  }
}

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

// The bytes as a `data:` URI if they are a JPEG or a plain PNG; else null.
export function photoDataUri(bytes: Uint8Array): string | null {
  if (bytes.length < 64) return null;
  const isJpeg = bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  // A whole JPEG ends with the End Of Image marker (FF D9), allowing for a
  // little padding after it.
  const tail = bytes.subarray(Math.max(0, bytes.length - 32));
  const jpegEnds = tail.some((b, i) => b === 0xff && tail[i + 1] === 0xd9);
  if (isJpeg && jpegEnds) return `data:image/jpeg;base64,${Buffer.from(bytes).toString("base64")}`;

  const isPng = PNG_SIGNATURE.every((b, i) => bytes[i] === b) && Buffer.from(bytes.subarray(12, 16)).toString("latin1") === "IHDR";
  if (isPng) {
    const bitDepth = bytes[24];
    const interlaced = bytes[28] !== 0;
    const ends = Buffer.from(bytes.subarray(bytes.length - 8, bytes.length - 4)).toString("latin1") === "IEND";
    if (bitDepth === 8 && !interlaced && ends) return `data:image/png;base64,${Buffer.from(bytes).toString("base64")}`;
  }
  return null;
}

export async function fetchProfilePhoto(
  url: string | null,
  budget: PhotoBudget,
  fetchImpl: typeof fetch = fetch
): Promise<string | null> {
  if (!url || !isAllowedPhotoUrl(url) || budget.left <= 0) return null;
  try {
    const res = await fetchImpl(url, { signal: AbortSignal.timeout(TIMEOUT_MS), redirect: "error" });
    if (!res.ok) return null;
    const declared = Number(res.headers.get("content-length") ?? "0");
    if (declared > MAX_PHOTO_BYTES || declared > budget.left) return null;
    const bytes = new Uint8Array(await res.arrayBuffer());
    if (bytes.length > MAX_PHOTO_BYTES || bytes.length > budget.left) return null;
    const uri = photoDataUri(bytes);
    if (uri) budget.left -= bytes.length;
    return uri;
  } catch {
    return null;
  }
}
