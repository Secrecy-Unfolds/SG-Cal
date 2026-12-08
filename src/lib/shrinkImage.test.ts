import { afterEach, describe, expect, it, vi } from "vitest";
import { KEEP_JPEG_BYTES, jpegFileName, shrinkImageFile, targetSize } from "@/lib/shrinkImage";

// Node has no canvas or image decoding, so the browser parts are stubbed:
// createImageBitmap, Image and document.createElement("canvas").

function photo(name: string, type: string, bytes = 1000): File {
  return new File([new Uint8Array(bytes)], name, { type });
}

function fakeBitmap(width: number, height: number) {
  return { width, height, close: vi.fn() };
}

function fakeCanvas(blob: Blob | null) {
  const ctx = {
    fillStyle: "",
    imageSmoothingEnabled: false,
    imageSmoothingQuality: "low",
    fillRect: vi.fn(),
    drawImage: vi.fn(),
  };
  const canvas = {
    width: 0,
    height: 0,
    getContext: vi.fn(() => ctx),
    toBlob: vi.fn((cb: (b: Blob | null) => void) => cb(blob)),
  };
  vi.stubGlobal("document", { createElement: vi.fn(() => canvas) });
  return { canvas, ctx };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("targetSize", () => {
  it("fits a landscape photo's width to maxSide", () => {
    expect(targetSize(4000, 3000, 512)).toEqual({ width: 512, height: 384 });
  });

  it("fits a portrait photo's height to maxSide", () => {
    expect(targetSize(3024, 4032, 512)).toEqual({ width: 384, height: 512 });
  });

  it("makes a square photo maxSide by maxSide", () => {
    expect(targetSize(2048, 2048, 512)).toEqual({ width: 512, height: 512 });
  });

  it("leaves a photo already within maxSide as it is", () => {
    expect(targetSize(400, 300, 512)).toEqual({ width: 400, height: 300 });
    expect(targetSize(512, 200, 512)).toEqual({ width: 512, height: 200 });
  });

  it("never upscales a tiny photo", () => {
    expect(targetSize(32, 16, 512)).toEqual({ width: 32, height: 16 });
  });

  it("keeps a very thin photo at least 1 px wide", () => {
    expect(targetSize(10000, 2, 512)).toEqual({ width: 512, height: 1 });
  });
});

describe("jpegFileName", () => {
  it("swaps the extension for .jpg", () => {
    expect(jpegFileName("IMG_0042.HEIC")).toBe("IMG_0042.jpg");
    expect(jpegFileName("me.profile.png")).toBe("me.profile.jpg");
  });

  it("adds .jpg to a name without one", () => {
    expect(jpegFileName("avatar")).toBe("avatar.jpg");
    expect(jpegFileName("")).toBe("photo.jpg");
  });
});

describe("shrinkImageFile", () => {
  it("returns the original file when the browser can't decode it", async () => {
    vi.stubGlobal("createImageBitmap", vi.fn().mockRejectedValue(new Error("The source image could not be decoded.")));
    // No Image in node, so the <img> fall-back fails too.
    const file = photo("IMG_0042.HEIC", "image/heic");
    expect(await shrinkImageFile(file)).toBe(file);
  });

  it("returns the original file when the <img> fall-back can't read it either", async () => {
    vi.stubGlobal("createImageBitmap", vi.fn().mockRejectedValue(new Error("decode failed")));
    class FailingImage {
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      set src(_url: string) {
        queueMicrotask(() => this.onerror?.());
      }
    }
    vi.stubGlobal("Image", FailingImage);
    const revoke = vi.spyOn(URL, "revokeObjectURL");
    const file = photo("IMG_0042.HEIC", "image/heic");
    expect(await shrinkImageFile(file)).toBe(file);
    expect(revoke).toHaveBeenCalledTimes(1);
  });

  it("leaves a non-image file alone for the route to turn away", async () => {
    const decode = vi.fn();
    vi.stubGlobal("createImageBitmap", decode);
    const file = photo("notes.pdf", "application/pdf");
    expect(await shrinkImageFile(file)).toBe(file);
    expect(decode).not.toHaveBeenCalled();
  });

  it("keeps a JPEG that's already small and within maxSide", async () => {
    vi.stubGlobal("createImageBitmap", vi.fn().mockResolvedValue(fakeBitmap(400, 300)));
    const { canvas } = fakeCanvas(new Blob(["x"], { type: "image/jpeg" }));
    const file = photo("me.jpg", "image/jpeg", KEEP_JPEG_BYTES);
    expect(await shrinkImageFile(file)).toBe(file);
    expect(canvas.toBlob).not.toHaveBeenCalled();
  });

  it("redraws a big photo as a 512 px JPEG on white", async () => {
    const bitmap = fakeBitmap(4000, 2000);
    vi.stubGlobal("createImageBitmap", vi.fn().mockResolvedValue(bitmap));
    const { canvas, ctx } = fakeCanvas(new Blob(["small"], { type: "image/jpeg" }));
    const file = photo("Screenshot.png", "image/png", 3_000_000);

    const out = await shrinkImageFile(file);

    expect(out).not.toBe(file);
    expect(out.name).toBe("Screenshot.jpg");
    expect(out.type).toBe("image/jpeg");
    expect(out.size).toBe(5);
    expect([canvas.width, canvas.height]).toEqual([512, 256]);
    expect(ctx.fillStyle).toBe("#ffffff");
    expect(ctx.fillRect).toHaveBeenCalledWith(0, 0, 512, 256);
    expect(ctx.fillRect.mock.invocationCallOrder[0]).toBeLessThan(ctx.drawImage.mock.invocationCallOrder[0]);
    expect(ctx.drawImage).toHaveBeenCalledWith(bitmap, 0, 0, 512, 256);
    expect(canvas.toBlob).toHaveBeenCalledWith(expect.any(Function), "image/jpeg", 0.85);
    expect(bitmap.close).toHaveBeenCalled();
  });

  it("returns the original file when encoding gives nothing", async () => {
    const bitmap = fakeBitmap(3000, 3000);
    vi.stubGlobal("createImageBitmap", vi.fn().mockResolvedValue(bitmap));
    fakeCanvas(null);
    const file = photo("big.webp", "image/webp", 2_000_000);
    expect(await shrinkImageFile(file)).toBe(file);
    expect(bitmap.close).toHaveBeenCalled();
  });
});
