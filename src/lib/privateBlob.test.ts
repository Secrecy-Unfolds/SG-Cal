import { afterEach, describe, expect, it, vi } from "vitest";

// lib/privateBlob.ts and lib/blobRead.ts (0.5.33): sensitive uploads go to the
// private store once it's connected, and are read, served and deleted from
// whichever store holds them. Nothing here touches a real store.

const put = vi.fn(async (pathname: string, _body: unknown, opts: { access: string }) => ({
  url: `https://store1.${opts.access}.blob.vercel-storage.com/${pathname}-x1`,
}));
const del = vi.fn(async () => {});
const get = vi.fn();
vi.mock("@vercel/blob", () => ({ put: (...a: unknown[]) => put(...(a as [string, unknown, { access: string }])), del: (...a: unknown[]) => del(...(a as [])), get: (...a: unknown[]) => get(...a) }));

import { deleteStoredFile, isPrivateBlobUrl, publicBlobAuth, putSensitiveFile } from "@/lib/privateBlob";
import { fetchStoredFile, isOwnBlobUrl, isReceiptUpload } from "@/lib/blobRead";

const PRIVATE = "https://store1.private.blob.vercel-storage.com/hr/employees/7-passport-x1.pdf";
const PUBLIC = "https://store0.public.blob.vercel-storage.com/hr/employees/7-passport-x1.pdf";

afterEach(() => {
  delete process.env.PRIVATE_BLOB_READ_WRITE_TOKEN;
  delete process.env.BLOB_READ_WRITE_TOKEN;
  vi.clearAllMocks();
});

describe("addresses", () => {
  it("tells the private store, the public store and anything else apart", () => {
    expect(isPrivateBlobUrl(PRIVATE)).toBe(true);
    expect(isPrivateBlobUrl(PUBLIC)).toBe(false);
    expect(isOwnBlobUrl(PRIVATE)).toBe(true);
    expect(isOwnBlobUrl(PUBLIC)).toBe(true);
    for (const bad of ["https://evil.test/x", "http://store0.public.blob.vercel-storage.com/x", "https://store1.private.blob.vercel-storage.com.evil.test/x"]) {
      expect(isOwnBlobUrl(bad), bad).toBe(false);
    }
  });

  it("accepts as a receipt only a file uploaded to the accounting folder", () => {
    expect(isReceiptUpload("https://store0.public.blob.vercel-storage.com/accounting/1-r.png")).toBe(true);
    expect(isReceiptUpload("https://store1.private.blob.vercel-storage.com/accounting/1-r.png")).toBe(true);
    expect(isReceiptUpload(PUBLIC)).toBe(false);
    expect(isReceiptUpload("https://evil.test/accounting/x.png")).toBe(false);
  });
});

describe("putSensitiveFile", () => {
  it("stays on the public store until the private one is connected", async () => {
    expect(await putSensitiveFile("hr/a.pdf", Buffer.from("x"))).toMatch(/\.public\.blob/);
    expect(put.mock.calls[0][2]).toMatchObject({ access: "public", addRandomSuffix: true });
  });

  it("uses the private store, with its token, once connected", async () => {
    process.env.PRIVATE_BLOB_READ_WRITE_TOKEN = "zz_private_token";
    expect(await putSensitiveFile("hr/a.pdf", Buffer.from("x"))).toMatch(/\.private\.blob/);
    expect(put.mock.calls[0][2]).toMatchObject({ access: "private", token: "zz_private_token" });
  });
});

describe("publicBlobAuth (0.5.44)", () => {
  // @vercel/blob tries OIDC + BLOB_STORE_ID before BLOB_READ_WRITE_TOKEN, so
  // public calls name their store: a store connected later from the Vercel
  // dashboard can't take them over.
  it("passes the public token when it's set, and nothing otherwise", () => {
    expect(publicBlobAuth()).toEqual({});
    process.env.BLOB_READ_WRITE_TOKEN = "  zz_public_token ";
    expect(publicBlobAuth()).toEqual({ token: "zz_public_token" });
  });

  it("is on a sensitive upload while it stays public", async () => {
    process.env.BLOB_READ_WRITE_TOKEN = "zz_public_token";
    await putSensitiveFile("hr/a.pdf", Buffer.from("x"));
    expect(put.mock.calls[0][2]).toMatchObject({ access: "public", token: "zz_public_token" });
  });
});

describe("deleteStoredFile", () => {
  it("deletes from the store that holds the file", async () => {
    process.env.PRIVATE_BLOB_READ_WRITE_TOKEN = "zz_private_token";
    await deleteStoredFile(PRIVATE);
    await deleteStoredFile(PUBLIC);
    expect(del.mock.calls).toEqual([[PRIVATE, { token: "zz_private_token" }], [PUBLIC, {}]]);
  });

  it("names the public store explicitly when its token is set (0.5.44)", async () => {
    process.env.BLOB_READ_WRITE_TOKEN = "zz_public_token";
    await deleteStoredFile(PUBLIC);
    expect(del.mock.calls).toEqual([[PUBLIC, { token: "zz_public_token" }]]);
  });

  it("leaves a private file alone if the private store isn't connected here", async () => {
    await deleteStoredFile(PRIVATE);
    expect(del).not.toHaveBeenCalled();
  });
});

describe("fetchStoredFile", () => {
  it("reads a private file with the private token, never over plain https", async () => {
    process.env.PRIVATE_BLOB_READ_WRITE_TOKEN = "zz_private_token";
    get.mockResolvedValueOnce({ statusCode: 200, stream: new Response("%PDF-").body, headers: new Headers(), blob: { contentType: "application/pdf", size: 5 } });
    const fetchImpl = vi.fn();
    const res = await fetchStoredFile(PRIVATE, fetchImpl as unknown as typeof fetch);
    expect(get).toHaveBeenCalledWith(PRIVATE, { access: "private", token: "zz_private_token" });
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(res?.headers.get("content-type")).toBe("application/pdf");
    expect(await res?.text()).toBe("%PDF-");
  });

  it("gives nothing for a private file when the private store isn't connected", async () => {
    expect(await fetchStoredFile(PRIVATE)).toBeNull();
    expect(get).not.toHaveBeenCalled();
  });
});
