import { fetchAcademicRecord } from '../lib/vsu-client.js';
import { createHash } from 'node:crypto';

const MAX_USERNAME = 80;
const MAX_PASSWORD = 160;
const MAX_BODY_BYTES = 4_096;
const ALLOWED_ORIGINS = new Set([
  'https://vsu-laude-lens.vercel.app',
  'https://vsu-lens.m1vj.com',
  'http://localhost:3000',
  'http://127.0.0.1:3000',
]);
const requestWindows = new Map();
const WINDOW_MS = 5 * 60_000;
const MAX_ATTEMPTS_PER_IDENTITY = 6;
const MAX_ATTEMPTS_PER_IP = 30;
const MAX_RATE_LIMIT_KEYS = 10_000;

function setSecurityHeaders(res) {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'");
}

function validCredentials(body) {
  return body && Object.getPrototypeOf(body) === Object.prototype
    && Object.keys(body).every((key) => key === 'username' || key === 'password')
    && typeof body.username === 'string' && typeof body.password === 'string'
    && body.username.trim().length > 0 && body.username.length <= MAX_USERNAME
    && body.password.length > 0 && body.password.length <= MAX_PASSWORD;
}

function requestBodyTooLarge(req) {
  const declared = Number(req.headers?.['content-length']);
  if (Number.isFinite(declared) && declared > MAX_BODY_BYTES) return true;
  try {
    return Buffer.byteLength(JSON.stringify(req.body ?? null), 'utf8') > MAX_BODY_BYTES;
  } catch {
    return true;
  }
}

function pruneRateLimits(now) {
  for (const [key, value] of requestWindows) {
    if (now - value.startedAt > WINDOW_MS) requestWindows.delete(key);
  }
  while (requestWindows.size >= MAX_RATE_LIMIT_KEYS) {
    requestWindows.delete(requestWindows.keys().next().value);
  }
}

function consumeWindow(key, maximum, now) {
  const existing = requestWindows.get(key);
  if (!existing || now - existing.startedAt > WINDOW_MS) {
    requestWindows.set(key, { startedAt: now, attempts: 1 });
    return false;
  }
  existing.attempts += 1;
  return existing.attempts > maximum;
}

function isRateLimited(req, username) {
  const forwarded = String(req.headers?.['x-vercel-forwarded-for'] ?? req.headers?.['x-forwarded-for'] ?? '').split(',')[0].trim();
  const ip = forwarded || req.socket?.remoteAddress || 'unknown';
  const identity = createHash('sha256').update(`${ip}\0${username.toLowerCase()}`).digest('hex');
  const now = Date.now();
  pruneRateLimits(now);
  const identityLimited = consumeWindow(`identity:${identity}`, MAX_ATTEMPTS_PER_IDENTITY, now);
  const ipLimited = consumeWindow(`ip:${ip}`, MAX_ATTEMPTS_PER_IP, now);
  return identityLimited || ipLimited;
}

export function createGradesHandler({ client = fetchAcademicRecord } = {}) {
  return async function gradesHandler(req, res) {
    setSecurityHeaders(res);
    const origin = req.headers?.origin;
    if (!ALLOWED_ORIGINS.has(origin)) {
      return res.status(403).json({ error: 'Request origin is not allowed.' });
    }
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    if (req.method === 'OPTIONS') {
      res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
      res.setHeader('Access-Control-Max-Age', '600');
      return res.status(204).end();
    }
    if (req.method !== 'POST') {
      res.setHeader('Allow', 'POST, OPTIONS');
      return res.status(405).json({ error: 'Method not allowed.' });
    }
    const contentType = String(req.headers?.['content-type'] ?? '').split(';', 1)[0].trim().toLowerCase();
    if (contentType !== 'application/json') return res.status(415).json({ error: 'Content-Type must be application/json.' });
    if (requestBodyTooLarge(req)) return res.status(413).json({ error: 'Request is too large.' });
    if (!validCredentials(req.body)) return res.status(400).json({ error: 'Enter a valid VSU username and password.' });
    if (isRateLimited(req, req.body.username.trim())) {
      res.setHeader('Retry-After', String(Math.ceil(WINDOW_MS / 1_000)));
      return res.status(429).json({ error: 'Too many login attempts. Please wait a few minutes.' });
    }

    let username = req.body.username.trim();
    let password = req.body.password;
    try {
      const data = await client({ username, password });
      return res.status(200).json(data);
    } catch (error) {
      if (error?.code === 'AUTH') return res.status(401).json({ error: 'Invalid VSU username or password.' });
      return res.status(502).json({ error: 'VSU is not responding right now. Please try again.' });
    } finally {
      username = null;
      password = null;
    }
  };
}

export default createGradesHandler();
