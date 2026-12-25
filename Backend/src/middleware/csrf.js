import crypto from 'node:crypto';
import { env } from '../config/env.js';
import {
  CSRF_SESSION_COOKIE,
  CSRF_TOKEN_COOKIE,
  getCsrfSessionCookieOptions,
  getCsrfTokenCookieOptions,
} from '../config/cookies.js';

const HEADER_NAME = 'x-csrf-token';
const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

function base64url(buf) {
  return buf
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

function signForSession(issuedAt, nonce, sessionId) {
  return base64url(
    crypto
      .createHmac('sha256', env.CSRF_SECRET)
      .update(`${issuedAt}.${nonce}.${sessionId}`)
      .digest()
  );
}

export function generateCsrfSessionId() {
  return base64url(crypto.randomBytes(32));
}

export function generateCsrfTokenForSession(sessionId) {
  if (typeof sessionId !== 'string' || sessionId.length === 0) {
    throw new Error('generateCsrfTokenForSession: sessionId is required');
  }
  const issuedAt = Math.floor(Date.now() / 1000);
  const nonce = base64url(crypto.randomBytes(32));
  return `${issuedAt}.${nonce}.${signForSession(issuedAt, nonce, sessionId)}`;
}

/**
 * Verify a token against a session id and enforce server-side expiry.
 * The signature binds the token to the session; the issued-at timestamp
 * is HMAC'd too, so it cannot be altered to extend the token's life.
 */
export function verifyCsrfTokenForSession(token, sessionId) {
  if (typeof token !== 'string' || typeof sessionId !== 'string') return false;
  const parts = token.split('.');
  if (parts.length !== 3) return false;
  const [issuedAtStr, nonce, providedSig] = parts;
  if (!issuedAtStr || !nonce || !providedSig) return false;

  const issuedAt = Number.parseInt(issuedAtStr, 10);
  if (!Number.isSafeInteger(issuedAt) || issuedAt <= 0) return false;

  const now = Math.floor(Date.now() / 1000);
  const age = now - issuedAt;
  if (age < 0) return false; // reject future-dated tokens
  if (age > env.CSRF_TTL_SECONDS) return false; // server-side expiry

  const expectedSig = signForSession(issuedAtStr, nonce, sessionId);
  const a = Buffer.from(providedSig, 'utf8');
  const b = Buffer.from(expectedSig, 'utf8');
  if (a.length !== b.length) return false;
  try {
    return crypto.timingSafeEqual(a, b);
  } catch {
    return false;
  }
}

function originAllowed(req) {
  const originHeader = req.headers.origin;
  const refererHeader = req.headers.referer || req.headers.referrer;
  const expected = env.CORS_ORIGIN;

  if (typeof originHeader === 'string' && originHeader.length > 0) {
    return originHeader === expected;
  }
  if (typeof refererHeader === 'string' && refererHeader.length > 0) {
    try {
      const refUrl = new URL(refererHeader);
      return `${refUrl.protocol}//${refUrl.host}` === expected;
    } catch {
      return false;
    }
  }
  // No Origin and no Referer: reject.
  return false;
}

export function mountCsrf(app) {
  if (!env.CSRF_ENABLED) return;

  app.get('/api/csrf-token', (req, res) => {
    let sessionId = req.cookies?.[CSRF_SESSION_COOKIE];
    if (typeof sessionId !== 'string' || sessionId.length === 0) {
      sessionId = generateCsrfSessionId();
      res.cookie(CSRF_SESSION_COOKIE, sessionId, getCsrfSessionCookieOptions());
    }
    const token = generateCsrfTokenForSession(sessionId);
    res.cookie(CSRF_TOKEN_COOKIE, token, getCsrfTokenCookieOptions());
    res.set('Cache-Control', 'no-store, no-cache, must-revalidate, private');
    res.set('Pragma', 'no-cache');
    res.json({ csrfToken: token });
  });

  app.use((req, res, next) => {
    if (SAFE_METHODS.has(req.method)) return next();
    if (!originAllowed(req)) {
      return res.status(403).json({ message: 'Invalid or missing CSRF token' });
    }
    const sessionId = req.cookies?.[CSRF_SESSION_COOKIE];
    const cookieToken = req.cookies?.[CSRF_TOKEN_COOKIE];
    const headerToken = req.headers[HEADER_NAME];
    if (!sessionId || !cookieToken || !headerToken) {
      return res.status(403).json({ message: 'Invalid or missing CSRF token' });
    }
    if (cookieToken !== headerToken) {
      return res.status(403).json({ message: 'Invalid or missing CSRF token' });
    }
    if (!verifyCsrfTokenForSession(headerToken, sessionId)) {
      return res.status(403).json({ message: 'Invalid or missing CSRF token' });
    }
    next();
  });
}