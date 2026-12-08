import { describe, expect, it, vi } from "vitest";
import { PDF_LOGO_WIDE_PNG } from "@/lib/pdf/logo/logoData";
import { MAX_PHOTO_BYTES, fetchProfilePhoto, isAllowedPhotoUrl, newPhotoBudget, photoDataUri } from "@/lib/reports/profilePhoto";

// lib/reports/profilePhoto.ts (0.5.30): what an uploaded profile photo must be
// before the Employee profile PDF embeds it.

const STORE = "https://abc123xyz.public.blob.vercel-storage.com/avatars/7-1-me.jpg";
const png = () => new Uint8Array(Buffer.from(PDF_LOGO_WIDE_PNG, "base64"));
const jpeg = (size = 2000) => {
  const b = new Uint8Array(size);
  b.set([0xff, 0xd8, 0xff, 0xe0], 0);
  b.set([0xff, 0xd9], size - 2);
  return b;
};
const reply = (bytes: Uint8Array, headers: Record<string, string> = {}) =>
  new Response(Buffer.from(bytes), { status: 200, headers: { "content-length": String(bytes.length), ...headers } });

describe("isAllowedPhotoUrl", () => {
  it("allows only the app's own Blob store over https", () => {
    expect(isAllowedPhotoUrl(STORE)).toBe(true);
    for (const bad of [
      "http://abc123xyz.public.blob.vercel-storage.com/a.jpg",
      "https://example.com/a.jpg",
      "https://abc.public.blob.vercel-storage.com.evil.test/a.jpg",
      "https://evil.test/?u=abc.public.blob.vercel-storage.com",
      "https://abc.public.blob.vercel-storage.com:8443/a.jpg",
      "file:///etc/passwd",
      "not a url",
    ]) {
      expect(isAllowedPhotoUrl(bad), bad).toBe(false);
    }
  });
});

describe("photoDataUri", () => {
  it("passes a whole JPEG and a plain PNG", () => {
    expect(photoDataUri(jpeg())).toMatch(/^data:image\/jpeg;base64,/);
    expect(photoDataUri(png())).toMatch(/^data:image\/png;base64,/);
  });

  it("refuses what a PDF can't draw reliably", () => {
    const cut = jpeg().subarray(0, 1500);
    const interlaced = png();
    interlaced[28] = 1;
    const webp = new Uint8Array(200);
    webp.set(Buffer.from("RIFF\0\0\0\0WEBPVP8 "), 0);
    const gif = new Uint8Array(200);
    gif.set(Buffer.from("GIF89a"), 0);
    for (const [what, bytes] of [
      ["a JPEG cut short", cut],
      ["an interlaced PNG", interlaced],
      ["a WebP", webp],
      ["a GIF", gif],
      ["almost nothing", new Uint8Array(10)],
    ] as [string, Uint8Array][]) {
      expect(photoDataUri(bytes), what).toBeNull();
    }
  });
});

describe("fetchProfilePhoto", () => {
  it("returns the photo and counts it against the PDF's budget", async () => {
    const budget = newPhotoBudget();
    const before = budget.left;
    const fetchImpl = vi.fn(async () => reply(jpeg(5000)));
    expect(await fetchProfilePhoto(STORE, budget, fetchImpl as unknown as typeof fetch)).toMatch(/^data:image\/jpeg/);
    expect(budget.left).toBe(before - 5000);
  });

  it("never asks another address", async () => {
    const fetchImpl = vi.fn();
    expect(await fetchProfilePhoto("https://example.com/me.jpg", newPhotoBudget(), fetchImpl as unknown as typeof fetch)).toBeNull();
    expect(await fetchProfilePhoto(null, newPhotoBudget(), fetchImpl as unknown as typeof fetch)).toBeNull();
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("skips a photo that is too big, or over what's left of the budget", async () => {
    const big = vi.fn(async () => reply(jpeg(64), { "content-length": String(MAX_PHOTO_BYTES + 1) }));
    expect(await fetchProfilePhoto(STORE, newPhotoBudget(), big as unknown as typeof fetch)).toBeNull();
    const spent = { left: 1000 };
    expect(await fetchProfilePhoto(STORE, spent, (async () => reply(jpeg(2000))) as unknown as typeof fetch)).toBeNull();
    expect(spent.left).toBe(1000);
  });

  it("gives null, never an error, when the download fails", async () => {
    const down = (async () => {
      throw new Error("network down");
    }) as unknown as typeof fetch;
    const missing = (async () => new Response("gone", { status: 404 })) as unknown as typeof fetch;
    expect(await fetchProfilePhoto(STORE, newPhotoBudget(), down)).toBeNull();
    expect(await fetchProfilePhoto(STORE, newPhotoBudget(), missing)).toBeNull();
  });
});
