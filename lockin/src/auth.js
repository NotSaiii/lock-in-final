'use strict';
const crypto = require('crypto');
const { query, getSetting, setSetting } = require('./db');

const COOKIE = 'lockin_session';
const TTL_MS = 30 * 24 * 3600 * 1000;

function hashPassword(pw) {
  const salt = crypto.randomBytes(16);
  return `${salt.toString('hex')}:${crypto.scryptSync(pw, salt, 64).toString('hex')}`;
}
function verifyPassword(pw, stored) {
  if (!stored) return false;
  const [s, h] = stored.split(':');
  const hash = crypto.scryptSync(pw, Buffer.from(s, 'hex'), 64);
  const expected = Buffer.from(h, 'hex');
  return hash.length === expected.length && crypto.timingSafeEqual(hash, expected);
}

const isConfigured = async () => Boolean(await getSetting('password_hash'));
async function setPassword(pw) {
  await setSetting('password_hash', hashPassword(pw));
  await query('DELETE FROM auth_tokens');
}
async function checkPassword(pw) { return verifyPassword(pw, await getSetting('password_hash')); }

const sha = (t) => crypto.createHash('sha256').update(t).digest('hex');
async function issueToken() {
  const token = crypto.randomBytes(32).toString('base64url');
  await query('INSERT INTO auth_tokens(token_hash,expires_at) VALUES($1,$2)', [sha(token), Date.now() + TTL_MS]);
  await query('DELETE FROM auth_tokens WHERE expires_at < $1', [Date.now()]);
  return token;
}
async function validToken(token) {
  if (!token) return false;
  const r = await query('SELECT expires_at FROM auth_tokens WHERE token_hash = $1', [sha(token)]);
  return Boolean(r.length && r[0].expires_at > Date.now());
}
const revokeToken = (token) => (token ? query('DELETE FROM auth_tokens WHERE token_hash = $1', [sha(token)]) : null);

function cookieOpts(req) {
  const secure = process.env.COOKIE_SECURE
    ? process.env.COOKIE_SECURE === 'true'
    : req.secure || req.headers['x-forwarded-proto'] === 'https';
  return { httpOnly: true, sameSite: 'strict', secure, maxAge: TTL_MS, path: '/' };
}

// If APP_PASSWORD is set and no password exists yet, seed it from the environment.
async function seedFromEnv() {
  if (process.env.APP_PASSWORD && !(await isConfigured())) {
    if (process.env.APP_PASSWORD.length < 8) { console.warn('APP_PASSWORD ignored: must be at least 8 characters.'); return; }
    await setPassword(process.env.APP_PASSWORD);
    console.log('Password initialised from APP_PASSWORD.');
  }
}

// Brute-force limiter kept in the database so it also works across serverless instances.
async function limited(ip) {
  const since = Date.now() - 15 * 60 * 1000;
  await query('DELETE FROM login_attempts WHERE ts < $1', [since]);
  const r = await query('SELECT COUNT(*)::int AS n FROM login_attempts WHERE ip = $1', [ip]);
  return r[0].n >= 8;
}
const recordFail = (ip) => query('INSERT INTO login_attempts(ip,ts) VALUES($1,$2)', [ip, Date.now()]);
const clearFails = (ip) => query('DELETE FROM login_attempts WHERE ip = $1', [ip]);

async function requireAuth(req, res, next) {
  try {
    if (await validToken(req.cookies?.[COOKIE])) return next();
    res.status(401).json({ error: 'Not signed in.' });
  } catch (e) { next(e); }
}

module.exports = {
  COOKIE, isConfigured, setPassword, checkPassword, issueToken, validToken, revokeToken,
  cookieOpts, seedFromEnv, limited, recordFail, clearFails, requireAuth,
};
