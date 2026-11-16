import { createHash } from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { query } from "@/lib/db";
import { SAVE_KEY_HEADER, SAVE_UNCERTAIN_ERROR, parseSaveKey } from "@/lib/saveKey";

// Server half of save keys (see lib/saveKey.ts). A create route wrapped in
// withSaveKey() runs at most once per key:
//
//   - first request with a key: the key is claimed (request_keys, primary
//     key — atomic), the route runs, and its 2xx reply is stored;
//   - the same key again, reply on record: that stored reply is sent back
//     (status 200) — nothing is created, no emails go out a second time;
//   - the same key again for another form type, another URL (a different
//     parent record) or another user: 409 with SAVE_UNCERTAIN_ERROR;
//   - the same key again but with different form contents (the user changed
//     something after the first attempt failed to answer): 409 with
//     SAVE_UNCERTAIN_ERROR — replaying the first reply would report the old
//     values as saved;
//   - the same key again, no reply on record: 409 with SAVE_UNCERTAIN_ERROR.
//     Either the first request is still running, or it threw after it may
//     already have inserted (e.g. the insert committed, then a later query
//     in the route failed). The claim is deliberately kept in that case —
//     releasing it would let the retry insert a second time.
//
// A non-2xx reply (bad input, 404, 409, closed period…) means nothing was
// created, so the claim is released and the same form can save again after
// the user fixes it. No key, an invalid key, or no session → the route runs
// exactly as it did before save keys existed.

const KEEP_DAYS = 7;

export async function runOnce(
  key: string,
  userId: number,
  scope: string,
  bodyHash: string,
  run: () => Promise<NextResponse>
): Promise<NextResponse> {
  const claim = await query(
    `INSERT INTO request_keys (key, user_id, scope, body_hash) VALUES ($1, $2, $3, $4)
     ON CONFLICT (key) DO NOTHING RETURNING key`,
    [key, userId, scope, bodyHash]
  );

  if (claim.rowCount === 0) {
    const prev = await query<{ user_id: number | null; scope: string; body_hash: string; response: unknown }>(
      "SELECT user_id, scope, body_hash, response FROM request_keys WHERE key = $1",
      [key]
    );
    const row = prev.rows[0];
    if (row && row.user_id === userId && row.scope === scope && row.body_hash === bodyHash && row.response !== null) {
      return NextResponse.json(row.response, { status: 200 });
    }
    return NextResponse.json({ error: SAVE_UNCERTAIN_ERROR, saveUncertain: true }, { status: 409 });
  }

  // A throw keeps the claim (see above) — only a clean non-2xx releases it.
  const res = await run();
  if (!res.ok) {
    await query("DELETE FROM request_keys WHERE key = $1", [key]).catch(() => {});
    return res;
  }

  const body = await res
    .clone()
    .json()
    .catch(() => ({}));
  // Best-effort: if this fails the record still exists and the key stays
  // claimed with no reply, so a retry gets the "check the list" 409.
  await query("UPDATE request_keys SET response = $2::jsonb WHERE key = $1", [key, JSON.stringify(body)]).catch(
    () => {}
  );
  // Old keys are no use (a form doesn't stay open for days); clear them now
  // and then so the table stays small without its own cron job.
  if (Math.random() < 0.02) {
    query(`DELETE FROM request_keys WHERE created_at < now() - interval '${KEEP_DAYS} days'`).catch(() => {});
  }
  return res;
}

export function withSaveKey<C = unknown>(
  scope: string,
  handler: (req: NextRequest, ctx: C) => Promise<NextResponse>
): (req: NextRequest, ctx: C) => Promise<NextResponse> {
  return async (req, ctx) => {
    const key = parseSaveKey(req.headers.get(SAVE_KEY_HEADER));
    if (!key) return handler(req, ctx);
    const session = await getSession();
    if (!session) return handler(req, ctx);
    // Hash of what the form sent, read from a copy so the route still gets
    // its own unread body.
    const bodyHash = createHash("sha256")
      .update(await req.clone().text())
      .digest("hex");
    // The URL is part of the scope (0.4.81): a nested create (a goods
    // receipt under purchase order 12, a payout under investment 3) only
    // replays for the same parent record, never another one's reply.
    return runOnce(key, session.uid, `${scope} ${req.nextUrl.pathname}`, bodyHash, () => handler(req, ctx));
  };
}
