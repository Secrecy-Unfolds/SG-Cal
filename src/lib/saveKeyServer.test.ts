import { beforeEach, describe, expect, it, vi } from "vitest";

// An in-memory request_keys table standing in for Postgres — just the
// statements runOnce/withSaveKey run — plus a stand-in session.
type Row = { key: string; user_id: number; scope: string; body_hash: string; response: unknown };
const state = vi.hoisted(() => ({ table: new Map<string, Row>(), uid: 1 as number | null }));

vi.mock("@/lib/db", () => ({
  query: vi.fn(async (sql: string, params: unknown[] = []) => {
    const t = state.table;
    if (sql.startsWith("INSERT INTO request_keys")) {
      const [key, user_id, scope, body_hash] = params as [string, number, string, string];
      if (t.has(key)) return { rowCount: 0, rows: [] };
      t.set(key, { key, user_id, scope, body_hash, response: null });
      return { rowCount: 1, rows: [{ key }] };
    }
    if (sql.startsWith("SELECT user_id, scope, body_hash, response FROM request_keys")) {
      const row = t.get(params[0] as string);
      return { rowCount: row ? 1 : 0, rows: row ? [row] : [] };
    }
    if (sql.startsWith("DELETE FROM request_keys WHERE key")) {
      t.delete(params[0] as string);
      return { rowCount: 1, rows: [] };
    }
    if (sql.startsWith("UPDATE request_keys SET response")) {
      const row = t.get(params[0] as string);
      if (row) row.response = JSON.parse(params[1] as string);
      return { rowCount: row ? 1 : 0, rows: [] };
    }
    if (sql.startsWith("DELETE FROM request_keys WHERE created_at")) return { rowCount: 0, rows: [] };
    throw new Error(`unexpected SQL: ${sql}`);
  }),
}));
vi.mock("@/lib/auth", () => ({
  getSession: vi.fn(async () => (state.uid === null ? null : { uid: state.uid })),
}));

import { NextRequest, NextResponse } from "next/server";
import { runOnce, withSaveKey } from "@/lib/saveKeyServer";
import { SAVE_KEY_HEADER, newSaveKey } from "@/lib/saveKey";

beforeEach(() => {
  state.table.clear();
  state.uid = 1;
});

const created = (id: number) => async () => NextResponse.json({ created: id }, { status: 201 });
const body = async (res: Response) => res.json();

describe("runOnce", () => {
  it("runs the first save and replays its reply for a retry with the same contents", async () => {
    const key = newSaveKey();
    const first = await runOnce(key, 1, "invoice", "h", created(1));
    expect(first.status).toBe(201);
    const retry = await runOnce(key, 1, "invoice", "h", created(2));
    expect(retry.status).toBe(200);
    expect(await body(retry)).toEqual({ created: 1 });
  });

  it("refuses the same key with other contents, another user or another scope", async () => {
    const key = newSaveKey();
    await runOnce(key, 1, "invoice", "h", created(1));
    for (const [uid, scope, hash] of [
      [1, "invoice", "changed"],
      [2, "invoice", "h"],
      [1, "payout", "h"],
    ] as const) {
      const res = await runOnce(key, uid, scope, hash, created(9));
      expect(res.status).toBe(409);
      expect(await body(res)).toMatchObject({ saveUncertain: true });
    }
  });

  it("frees the key after a clean error, so the corrected save goes through", async () => {
    const key = newSaveKey();
    const bad = await runOnce(key, 1, "invoice", "h", async () => NextResponse.json({ error: "bad" }, { status: 400 }));
    expect(bad.status).toBe(400);
    expect(state.table.has(key)).toBe(false);
    expect((await runOnce(key, 1, "invoice", "h2", created(2))).status).toBe(201);
  });

  it("keeps the key after a crash, so a retry can't insert a second time", async () => {
    const key = newSaveKey();
    await expect(
      runOnce(key, 1, "invoice", "h", async () => {
        throw new Error("failed after the insert");
      })
    ).rejects.toThrow();
    const retry = await runOnce(key, 1, "invoice", "h", created(2));
    expect(retry.status).toBe(409);
    expect(await body(retry)).toMatchObject({ saveUncertain: true });
  });
});

describe("withSaveKey", () => {
  const post = (path: string, key: string | null, payload: unknown) =>
    new NextRequest(`http://localhost${path}`, {
      method: "POST",
      headers: { "content-type": "application/json", ...(key ? { [SAVE_KEY_HEADER]: key } : {}) },
      body: JSON.stringify(payload),
    });

  it("runs a save once per key, and replays it for a retry to the same URL", async () => {
    let runs = 0;
    const route = withSaveKey("goods-receipt", async () => {
      runs++;
      return NextResponse.json({ receipt: runs }, { status: 201 });
    });
    const key = newSaveKey();
    await route(post("/api/purchase-orders/1/grn", key, { qty: 5 }), {});
    const retry = await route(post("/api/purchase-orders/1/grn", key, { qty: 5 }), {});
    expect(runs).toBe(1);
    expect(await body(retry)).toEqual({ receipt: 1 });
  });

  it("never replays one parent record's reply for another (the URL is part of the scope)", async () => {
    let runs = 0;
    const route = withSaveKey("goods-receipt", async () => {
      runs++;
      return NextResponse.json({ receipt: runs }, { status: 201 });
    });
    const key = newSaveKey();
    await route(post("/api/purchase-orders/1/grn", key, { qty: 5 }), {});
    const other = await route(post("/api/purchase-orders/2/grn", key, { qty: 5 }), {});
    expect(other.status).toBe(409);
    expect(runs).toBe(1);
  });

  it("runs the route as before with no key, or no session", async () => {
    let runs = 0;
    const route = withSaveKey("invoice", async () => {
      runs++;
      return NextResponse.json({ ok: true }, { status: 201 });
    });
    await route(post("/api/invoices", null, {}), {});
    await route(post("/api/invoices", null, {}), {});
    state.uid = null;
    const key = newSaveKey();
    await route(post("/api/invoices", key, {}), {});
    await route(post("/api/invoices", key, {}), {});
    expect(runs).toBe(4);
    expect(state.table.size).toBe(0);
  });
});
