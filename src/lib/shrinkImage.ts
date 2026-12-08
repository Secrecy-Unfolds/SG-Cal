// Shrinks a profile photo in the browser before it's uploaded (0.5.38,
// docs/erp-v6-roadmap.md "Shrink profile photos when they're uploaded").
// Photos used to go up exactly as chosen (any image, up to 4 MB), and the
// Employee profile PDF only embeds a JPEG or plain PNG up to 1.5 MB
// (lib/reports/profilePhoto.ts), so a big or unusual photo showed initials.
// Now the Profile page and Users → Edit redraw the photo so its longest side
// is at most 512 px and upload it as a JPEG, which is also far quicker.
//
// It never makes an upload fail: if the browser can't read the image (e.g.
// HEIC in Chrome) or can't encode it, the original file goes up unchanged
// and the upload route's own type and size checks decide, as before. A JPEG
// that's already small (within 512 px and under 300 KB) is kept as it is too.
// Photos already uploaded aren't touched. Browser only (canvas), but nothing
// runs on import, and targetSize() is pure so it's unit-tested.

export const DEFAULT_MAX_SIDE = 512;
export const DEFAULT_QUALITY = 0.85;
// A JPEG this small that already fits within maxSide isn't re-encoded:
// there's nothing to gain, and re-encoding only loses a little quality.
export const KEEP_JPEG_BYTES = 300 * 1024;

export type Size = { width: number; height: number };

// The size to draw the photo at: the longest side at most maxSide, the shape
// kept, and never larger than the photo itself.
export function targetSize(width: number, height: number, maxSide: number): Size {
  const longest = Math.max(width, height);
  if (longest <= maxSide) return { width, height };
  const scale = maxSide / longest;
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

// "IMG_0042.HEIC" → "IMG_0042.jpg"; a name without an extension just gains one.
export function jpegFileName(name: string): string {
  const base = name.replace(/\.[^./\\]*$/, "");
  return `${base || "photo"}.jpg`;
}

type Decoded = { source: CanvasImageSource; width: number; height: number; release: () => void };

// createImageBitmap first (fast, and applies the photo's EXIF rotation);
// failing that, an <img> from an object URL, which some browsers can read
// when createImageBitmap can't. Throws if neither can.
async function decodeImage(file: File): Promise<Decoded> {
  if (typeof createImageBitmap === "function") {
    try {
      const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
      return { source: bitmap, width: bitmap.width, height: bitmap.height, release: () => bitmap.close() };
    } catch {
      // Fall through to <img>.
    }
  }
  const img = new Image();
  const url = URL.createObjectURL(file);
  try {
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error("The browser couldn't read this image"));
      img.src = url;
    });
    return { source: img, width: img.naturalWidth, height: img.naturalHeight, release: () => {} };
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function shrinkImageFile(
  file: File,
  { maxSide = DEFAULT_MAX_SIDE, quality = DEFAULT_QUALITY }: { maxSide?: number; quality?: number } = {}
): Promise<File> {
  // Not an image: leave it for the upload route to turn away with its message.
  if (!file.type.startsWith("image/")) return file;
  let decoded: Decoded | null = null;
  try {
    decoded = await decodeImage(file);
    const { width, height } = decoded;
    if (!(width > 0 && height > 0)) return file;
    if (file.type === "image/jpeg" && file.size <= KEEP_JPEG_BYTES && Math.max(width, height) <= maxSide) {
      return file;
    }

    const size = targetSize(width, height, maxSide);
    const canvas = document.createElement("canvas");
    canvas.width = size.width;
    canvas.height = size.height;
    const ctx = canvas.getContext("2d");
    if (!ctx) return file;
    // JPEG has no transparency, so a transparent PNG's see-through parts
    // would otherwise come out black.
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, size.width, size.height);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(decoded.source, 0, 0, size.width, size.height);

    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));
    if (!blob || blob.type !== "image/jpeg") return file;
    return new File([blob], jpegFileName(file.name), { type: "image/jpeg", lastModified: file.lastModified });
  } catch {
    return file;
  } finally {
    decoded?.release();
  }
}
