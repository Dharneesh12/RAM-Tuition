// Database adapter.
//   - Production / any env with DATABASE_URL: PostgreSQL via `pg`.
//   - Local development without DATABASE_URL: embedded PostgreSQL (PGlite),
//     persisted to frontend/.data/pglite, so the exact same SQL runs everywhere.
//   - On Vercel without DATABASE_URL we fail closed: serverless file systems are
//     ephemeral, so silently storing data there would lose it.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SCHEMA_SQL } from './schema.js';

const here = path.dirname(fileURLToPath(import.meta.url));

// Keep DATE as 'YYYY-MM-DD' strings (never shift through JS Date/timezones),
// NUMERIC and BIGINT as JS numbers.
const PARSERS = {
  1082: (v) => v, // date
  1700: (v) => (v === null ? null : parseFloat(v)), // numeric
  20: (v) => (v === null ? null : parseInt(v, 10)), // int8
};

let ready = null;

export class ConfigError extends Error {}

async function createPg(url) {
  const { default: pg } = await import('pg');
  for (const [oid, fn] of Object.entries(PARSERS)) pg.types.setTypeParser(Number(oid), fn);
  const local = /localhost|127\.0\.0\.1/.test(url);
  const pool = new pg.Pool({
    connectionString: url,
    max: process.env.VERCEL ? 3 : 10,
    idleTimeoutMillis: 10_000,
    connectionTimeoutMillis: 8_000,
    ssl: local || /sslmode=disable/.test(url) ? undefined : { rejectUnauthorized: false },
  });
  return {
    kind: 'postgres',
    async query(text, params = []) {
      const r = await pool.query(text, params);
      return r.rows;
    },
    async exec(text) {
      await pool.query(text);
    },
    async tx(fn) {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const result = await fn({ query: async (t, p = []) => (await client.query(t, p)).rows });
        await client.query('COMMIT');
        return result;
      } catch (e) {
        await client.query('ROLLBACK').catch(() => {});
        throw e;
      } finally {
        client.release();
      }
    },
  };
}

async function createPglite(dataDir) {
  const { PGlite } = await import('@electric-sql/pglite');
  if (dataDir) {
    const fs = await import('node:fs');
    fs.mkdirSync(path.dirname(dataDir), { recursive: true });
  }
  const db = dataDir ? new PGlite(dataDir, { parsers: PARSERS }) : new PGlite({ parsers: PARSERS });
  await db.waitReady;
  return {
    kind: 'pglite',
    async query(text, params = []) {
      return (await db.query(text, params)).rows;
    },
    async exec(text) {
      await db.exec(text);
    },
    async tx(fn) {
      return db.transaction(async (t) => fn({ query: async (q, p = []) => (await t.query(q, p)).rows }));
    },
    close: () => db.close(),
  };
}

async function init() {
  // Accept the names set by Vercel's Neon / Postgres / Supabase integrations.
  const url = process.env.DATABASE_URL || process.env.POSTGRES_URL || process.env.DATABASE_URL_UNPOOLED
    || process.env.POSTGRES_PRISMA_URL || process.env.POSTGRES_URL_NON_POOLING;
  let db;
  if (url) {
    db = await createPg(url);
  } else if (process.env.VERCEL || process.env.NODE_ENV === 'production') {
    throw new ConfigError('DATABASE_URL is not configured. Set it in the hosting environment.');
  } else if (process.env.RTC_DB === 'memory') {
    db = await createPglite(null);
  } else {
    db = await createPglite(process.env.RTC_DATA_DIR || path.resolve(here, '../../.data/pglite'));
  }
  await db.exec(SCHEMA_SQL);
  return db;
}

export function getDb() {
  if (!ready) {
    ready = init().catch((e) => {
      ready = null; // allow a retry on the next request
      throw e;
    });
  }
  return ready;
}

// Test helper: drop the cached connection so a fresh in-memory DB is created.
export async function resetDbForTests() {
  if (ready) {
    const db = await ready.catch(() => null);
    if (db?.close) await db.close();
  }
  ready = null;
}
