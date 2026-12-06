'use strict';
// One SQL dialect (PostgreSQL), two engines:
//  - DATABASE_URL set  -> real Postgres (Neon, Supabase, Vercel Postgres...). Used when hosted on Vercel.
//  - not set           -> PGlite, a real Postgres running inside Node, stored in ./data. Used on your own PC (nothing to install).
const path = require('path');
const fs = require('fs');

const URL = process.env.DATABASE_URL || process.env.POSTGRES_URL || process.env.POSTGRES_PRISMA_URL || '';
const IS_REMOTE = Boolean(URL);

let pool = null;
let lite = null;
let readyPromise = null;

function open() {
  if (!IS_REMOTE && (process.env.VERCEL || process.env.NETLIFY)) {
    throw new Error('DATABASE_URL is not set. In Vercel open Settings > Environment Variables, add DATABASE_URL (your Neon connection string), then redeploy.');
  }
  if (IS_REMOTE) {
    const { Pool } = require('pg');
    const local = /localhost|127\.0\.0\.1/.test(URL);
    pool = new Pool({
      connectionString: URL,
      ssl: local ? false : { rejectUnauthorized: false },
      max: Number(process.env.DB_POOL_MAX) || 3,
      idleTimeoutMillis: 10000,
      connectionTimeoutMillis: 15000,
      query_timeout: 20000,
    });
    pool.on('error', (e) => console.error('Postgres pool error:', e.message));
  } else {
    const { PGlite } = require('@electric-sql/pglite');
    const dir = path.resolve(process.env.DATABASE_PATH || path.join(__dirname, '..', 'data', 'pglite'));
    fs.mkdirSync(path.dirname(dir), { recursive: true });
    lite = new PGlite(dir);
  }
}

const SCHEMA = `
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);

CREATE TABLE IF NOT EXISTS sessions (
  id SERIAL PRIMARY KEY,
  subject TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('running','paused','completed')),
  started_at DOUBLE PRECISION NOT NULL,
  ended_at DOUBLE PRECISION,
  total_ms DOUBLE PRECISION NOT NULL DEFAULT 0
);
CREATE UNIQUE INDEX IF NOT EXISTS one_open_session ON sessions ((1)) WHERE status IN ('running','paused');

CREATE TABLE IF NOT EXISTS segments (
  id SERIAL PRIMARY KEY,
  session_id INTEGER NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  start_ts DOUBLE PRECISION NOT NULL,
  end_ts DOUBLE PRECISION
);
CREATE INDEX IF NOT EXISTS seg_start ON segments(start_ts);
CREATE UNIQUE INDEX IF NOT EXISTS one_open_segment ON segments ((1)) WHERE end_ts IS NULL;

CREATE TABLE IF NOT EXISTS breaks (
  id SERIAL PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('manual','pause')),
  session_id INTEGER REFERENCES sessions(id) ON DELETE SET NULL,
  start_ts DOUBLE PRECISION NOT NULL,
  end_ts DOUBLE PRECISION
);
CREATE INDEX IF NOT EXISTS brk_start ON breaks(start_ts);
CREATE UNIQUE INDEX IF NOT EXISTS one_open_break ON breaks ((1)) WHERE end_ts IS NULL;

CREATE TABLE IF NOT EXISTS email_log (
  id SERIAL PRIMARY KEY,
  created_at DOUBLE PRECISION NOT NULL,
  kind TEXT NOT NULL,
  recipient_label TEXT NOT NULL,
  recipient TEXT NOT NULL,
  subject TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('pending','sent','failed')),
  provider_id TEXT,
  error TEXT
);

CREATE TABLE IF NOT EXISTS auth_tokens (token_hash TEXT PRIMARY KEY, expires_at DOUBLE PRECISION NOT NULL);
CREATE TABLE IF NOT EXISTS login_attempts (ip TEXT NOT NULL, ts DOUBLE PRECISION NOT NULL);
`;

async function migrate() {
  if (IS_REMOTE) {
    // Fast path: tables already exist, nothing to do (the normal case after the first request).
    const t = await pool.query("SELECT to_regclass('public.login_attempts') AS t");
    if (t.rows[0].t) return;
    // First run: create tables in ONE transaction with a transaction-level lock
    // (works through Neon's pooled connections; session-level locks do not).
    const c = await pool.connect();
    try {
      await c.query('BEGIN');
      await c.query("SET LOCAL lock_timeout = '8s'");
      await c.query('SELECT pg_advisory_xact_lock(727302)');
      await c.query(SCHEMA);
      await c.query('COMMIT');
    } catch (e) {
      try { await c.query('ROLLBACK'); } catch { /* connection already gone */ }
      throw e;
    } finally { c.release(); }
  } else {
    await lite.exec(SCHEMA);
  }
}

// Resolves once the database is open and the tables exist (runs once per process).
function ready() {
  if (!readyPromise) {
    open();
    readyPromise = migrate().catch((e) => { readyPromise = null; throw e; });
  }
  return readyPromise;
}

const rowsOf = (r) => r.rows;

async function query(sql, params = []) {
  await ready();
  return rowsOf(IS_REMOTE ? await pool.query(sql, params) : await lite.query(sql, params));
}

// Runs fn(q) inside one transaction. q(sql, params) returns rows.
async function tx(fn) {
  await ready();
  if (IS_REMOTE) {
    const c = await pool.connect();
    try {
      await c.query('BEGIN');
      const out = await fn(async (sql, params = []) => (await c.query(sql, params)).rows);
      await c.query('COMMIT');
      return out;
    } catch (e) {
      try { await c.query('ROLLBACK'); } catch { /* connection already gone */ }
      throw e;
    } finally { c.release(); }
  }
  return lite.transaction(async (t) => fn(async (sql, params = []) => (await t.query(sql, params)).rows));
}

async function getSetting(key, fallback = null) {
  const r = await query('SELECT value FROM settings WHERE key = $1', [key]);
  return r.length ? r[0].value : fallback;
}
async function setSetting(key, value) {
  await query('INSERT INTO settings(key,value) VALUES($1,$2) ON CONFLICT(key) DO UPDATE SET value = EXCLUDED.value', [key, String(value)]);
}
async function allSettings() {
  const out = {};
  for (const r of await query('SELECT key, value FROM settings')) out[r.key] = r.value;
  return out;
}

module.exports = { query, tx, ready, getSetting, setSetting, allSettings, IS_REMOTE };
