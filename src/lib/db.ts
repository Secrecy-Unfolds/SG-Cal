import { Pool, PoolClient, QueryResultRow, types } from "pg";

// DATE columns (oid 1082) come back as plain "YYYY-MM-DD" strings instead of
// pg's default JS Date objects — those are ambiguous for a date-only value
// (constructed as UTC midnight, which can shift a day depending on how it's
// later formatted/interpreted) and procurement's required_by/expected dates
// have no time component to justify the extra type. TIMESTAMPTZ columns
// (events' start_at etc., oid 1184) are untouched.
types.setTypeParser(1082, (value) => value);

declare global {
  // eslint-disable-next-line no-var
  var __pgPool: Pool | undefined;
}

// How long opening a new connection may take before it fails (0.4.68, the
// user's call): 10 s in production; longer under `next dev`, which talks to
// the Neon dev branch over a slower link (~1.2 s per new connection
// measured from here) and may have to wake it from scale-to-zero first.
// There used to be no limit at all — on 2026-11-10 a dropped connection
// attempt hung a request for 69 s before pg gave up, the button spinning
// the whole time. On timeout pg-pool rejects ("timeout exceeded when trying
// to connect") and the request fails through the normal error path.
export function connectTimeoutMs(nodeEnv: string | undefined): number {
  return nodeEnv === "production" ? 10_000 : 30_000;
}

// How long an unused connection stays open for reuse (0.4.69, the user's
// call). Under `next dev`, 60 s: each new connection to the Neon dev branch
// costs ~1.2 s from here, so keeping them a minute removes most of the lag
// between clicks — and stays well under the 5 min after which Neon suspends
// the dev compute. Production keeps pg-pool's 10 s default: connecting is
// fast there, and on Vercel a long-idle connection in a paused instance can
// be silently dead by the next request.
export function idleTimeoutMs(nodeEnv: string | undefined): number {
  return nodeEnv === "production" ? 10_000 : 60_000;
}

function createPool() {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error("DATABASE_URL is not set");
  }
  return new Pool({
    connectionString,
    // rejectUnauthorized: false is intentional, not a leftover — this targets
    // Vercel's provisioned Neon Postgres (see SETUP.md), whose pooled
    // connection endpoint presents a cert chain that Node's default trust
    // store doesn't always validate cleanly in serverless environments.
    // Traffic is still TLS-encrypted; only certificate-chain validation is
    // skipped. sslmode=disable (e.g. local dev) opts out of TLS entirely.
    ssl: connectionString.includes("sslmode=disable")
      ? false
      : { rejectUnauthorized: false },
    connectionTimeoutMillis: connectTimeoutMs(process.env.NODE_ENV),
    idleTimeoutMillis: idleTimeoutMs(process.env.NODE_ENV),
  });
}

// Lazily created so importing this module (e.g. during `next build`'s route
// analysis) never requires DATABASE_URL to be set — only actually running a
// query does. Reused across invocations in the same server instance.
function getPool(): Pool {
  if (!global.__pgPool) {
    global.__pgPool = createPool();
  }
  return global.__pgPool;
}

export async function query<T extends QueryResultRow = any>(text: string, params?: any[]) {
  const res = await getPool().query<T>(text, params);
  return res;
}

// v3's Process/Strategy/Idea module is the first write path in this app
// that genuinely needs multi-statement atomicity (creating a step is an
// event-insert + step-insert + prerequisite-edge-inserts sequence that
// must not half-complete) — every other write path so far has been a
// single bare query() call. `fn` receives a client bound to one
// transaction; use it (not the pooled `query()` above) for every
// statement inside the callback so they share the same connection.
export async function withTransaction<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await getPool().connect();
  try {
    await client.query("BEGIN");
    const result = await fn(client);
    await client.query("COMMIT");
    return result;
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}
