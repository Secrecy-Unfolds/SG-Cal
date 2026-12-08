import { afterEach, describe, expect, it, vi } from "vitest";

// lib/blobCleanup.ts (0.5.36): the daily orphaned-file sweep also covers the
// private store once PRIVATE_BLOB_READ_WRITE_TOKEN is set — same referenced
// URLs, same 7-day safety window, listed and deleted with the private token.
// "@vercel/blob" and the database are mocked; nothing touches a real store.

const DAY = 24 * 60 * 60 * 1000;
const old = () => new Date(Date.now() - 30 * DAY);
const recent = () => new Date(Date.now() - 1 * DAY);

const PUB_REF = "https://store0.public.blob.vercel-storage.com/avatars/zz-ref.png";
const PUB_OLD = "https://store0.public.blob.vercel-storage.com/avatars/zz-old.png";
const PUB_NEW = "https://store0.public.blob.vercel-storage.com/avatars/zz-new.png";
const PRIV_REF = "https://store1.private.blob.vercel-storage.com/hr/employees/zz-ref.pdf";
const PRIV_OLD = "https://store1.private.blob.vercel-storage.com/hr/employees/zz-old.pdf";
const PRIV_NEW = "https://store1.private.blob.vercel-storage.com/accounting/zz-new.png";

type ListOpts = { token?: string; cursor?: string; limit?: number };
const list = vi.fn(async (opts?: ListOpts) => {
  if (opts?.token !== "zz_private_token") {
    return { blobs: [{ url: PUB_REF, uploadedAt: old() }, { url: PUB_OLD, uploadedAt: old() }, { url: PUB_NEW, uploadedAt: recent() }], hasMore: false };
  }
  // Two pages, so the cursor is followed on the private store too.
  return opts.cursor === "zz_page2"
    ? { blobs: [{ url: PRIV_NEW, uploadedAt: recent() }], hasMore: false }
    : { blobs: [{ url: PRIV_REF, uploadedAt: old() }, { url: PRIV_OLD, uploadedAt: old() }], hasMore: true, cursor: "zz_page2" };
});
const del = vi.fn(async (..._a: unknown[]) => {});
vi.mock("@vercel/blob", () => ({
  list: (...a: unknown[]) => list(...(a as [ListOpts])),
  del: (...a: unknown[]) => del(...a),
  get: vi.fn(),
  put: vi.fn(),
}));
vi.mock("@/lib/db", () => ({ query: async () => ({ rows: [{ url: PUB_REF }, { url: PRIV_REF }] }) }));

import { sweepOrphanedBlobs } from "@/lib/blobCleanup";

afterEach(() => {
  delete process.env.PRIVATE_BLOB_READ_WRITE_TOKEN;
  delete process.env.BLOB_READ_WRITE_TOKEN;
  vi.clearAllMocks();
});

describe("sweepOrphanedBlobs", () => {
  it("names the public store explicitly when its token is set (0.5.44)", async () => {
    process.env.BLOB_READ_WRITE_TOKEN = "zz_public_token";
    await sweepOrphanedBlobs(false);
    expect(list.mock.calls[0][0]).toMatchObject({ token: "zz_public_token" });
    expect(del.mock.calls).toEqual([[[PUB_OLD], { token: "zz_public_token" }]]);
  });

  it("lists only the public store when the private one isn't connected", async () => {
    const result = await sweepOrphanedBlobs(false);
    expect(list).toHaveBeenCalledTimes(1);
    expect(list.mock.calls[0][0]).not.toHaveProperty("token");
    expect(del.mock.calls).toEqual([[[PUB_OLD]]]);
    expect(result.private).toBeNull();
    expect(result).toMatchObject({ scanned: 3, candidates: 1, deleted: 1, withinSafetyWindow: 1, failed: 0 });
    expect(result.public).toMatchObject({ scanned: 3, candidates: 1, deleted: 1, withinSafetyWindow: 1 });
  });

  it("also sweeps the private store with its token: keeps referenced and too-new files, deletes old unreferenced ones", async () => {
    process.env.PRIVATE_BLOB_READ_WRITE_TOKEN = "zz_private_token";
    const result = await sweepOrphanedBlobs(false);

    const privateLists = list.mock.calls.map((c) => c[0]).filter((o) => o?.token === "zz_private_token");
    expect(privateLists).toEqual([
      { token: "zz_private_token", cursor: undefined, limit: 1000 },
      { token: "zz_private_token", cursor: "zz_page2", limit: 1000 },
    ]);
    // Public store: unchanged call, no token. Private store: the private token.
    expect(del.mock.calls).toEqual([[[PUB_OLD]], [[PRIV_OLD], { token: "zz_private_token" }]]);
    const deletedUrls = del.mock.calls.flatMap((c) => c[0] as string[]);
    expect(deletedUrls).not.toContain(PRIV_REF);
    expect(deletedUrls).not.toContain(PRIV_NEW);

    expect(result.private).toMatchObject({ scanned: 3, candidates: 1, deleted: 1, withinSafetyWindow: 1, failed: 0 });
    expect(result).toMatchObject({ scanned: 6, candidates: 2, deleted: 2, withinSafetyWindow: 2, failed: 0, referenced: 2 });
  });

  it("deletes nothing in either store on a dry run, and lists both stores' candidates", async () => {
    process.env.PRIVATE_BLOB_READ_WRITE_TOKEN = "zz_private_token";
    const result = await sweepOrphanedBlobs(true);
    expect(del).not.toHaveBeenCalled();
    expect(result.candidateUrls).toEqual([PUB_OLD, PRIV_OLD]);
    expect(result.private?.candidateUrls).toEqual([PRIV_OLD]);
  });

  it("keeps the private token on the one-by-one fallback when the batched delete fails", async () => {
    process.env.PRIVATE_BLOB_READ_WRITE_TOKEN = "zz_private_token";
    del.mockImplementation(async (urls: unknown) => {
      if (Array.isArray(urls)) throw new Error("batch failed");
    });
    const result = await sweepOrphanedBlobs(false);
    expect(del).toHaveBeenCalledWith(PRIV_OLD, { token: "zz_private_token" });
    expect(result.private).toMatchObject({ deleted: 1, failed: 0 });
    del.mockImplementation(async () => {});
  });
});
