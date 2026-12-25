import { describe, it, expect, vi, beforeAll, afterAll, beforeEach } from 'vitest';
import express from 'express';
import cookieParser from 'cookie-parser';
import crypto from 'node:crypto';

const mocks = vi.hoisted(() => ({
  env: {
    CSRF_ENABLED: true,
    CSRF_SECRET: 'a'.repeat(48),
    COOKIE_SECURE: false,
    COOKIE_SAME_SITE: 'lax',
    CSRF_TTL_SECONDS: 7200,
    CORS_ORIGIN: 'http://localhost:5173',
  },
}));

vi.mock('../src/config/env.js', () => ({
  env: mocks.env,
}));

let csrf;
let server;
let baseUrl;

const openServers = new Set();

async function listenAndTrack(app) {
  const s = await new Promise((resolve) => {
    const srv = app.listen(0, () => resolve(srv));
  });
  openServers.add(s);
  return { server: s, baseUrl: `http://127.0.0.1:${s.address().port}` };
}

async function fetchJson(url, options = {}) {
  const res = await fetch(url, options);
  const text = await res.text();
  let body = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = text;
  }
  return { status: res.status, body, setCookie: res.headers.get('set-cookie') };
}

async function startMainServer() {
  const app = express();
  app.use(express.json());
  app.use(cookieParser());
  csrf.mountCsrf(app);
  app.post('/mutate', (req, res) => res.json({ ok: true }));
  app.put('/mutate', (req, res) => res.json({ ok: true }));
  app.patch('/mutate', (req, res) => res.json({ ok: true }));
  app.delete('/mutate', (req, res) => res.json({ ok: true }));
  app.get('/read', (req, res) => res.json({ ok: true }));

  const { baseUrl: url } = await listenAndTrack(app);
  baseUrl = url;
}

beforeAll(async () => {
  csrf = await import('../src/middleware/csrf.js');
  await startMainServer();
});

afterAll(async () => {
  for (const s of openServers) {
    await new Promise((resolve) => s.close(resolve));
  }
  openServers.clear();
});

beforeEach(() => {
  vi.clearAllMocks();
});

// ---------------------------------------------------------------
// Pure token functions
// ---------------------------------------------------------------

describe('generateCsrfTokenForSession / verifyCsrfTokenForSession', () => {
  it('generates a token that verifies under the same session', () => {
    const session = csrf.generateCsrfSessionId();
    const token = csrf.generateCsrfTokenForSession(session);
    expect(csrf.verifyCsrfTokenForSession(token, session)).toBe(true);
  });

  it('rejects a token generated under a different session (cross-session replay)', () => {
    const sessionA = csrf.generateCsrfSessionId();
    const sessionB = csrf.generateCsrfSessionId();
    const tokenA = csrf.generateCsrfTokenForSession(sessionA);
    expect(csrf.verifyCsrfTokenForSession(tokenA, sessionB)).toBe(false);
  });

  it('rejects a token signed with a different secret', () => {
    const session = csrf.generateCsrfSessionId();
    const token = csrf.generateCsrfTokenForSession(session);
    const [issuedAt, nonce] = token.split('.');
    // Compute the expected signature using a genuinely different secret.
    const wrongSecret = 'b'.repeat(48);
    const wrongSig = crypto
      .createHmac('sha256', wrongSecret)
      .update(`${issuedAt}.${nonce}.${session}`)
      .digest('base64')
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/, '');
    const forged = `${issuedAt}.${nonce}.${wrongSig}`;
    expect(csrf.verifyCsrfTokenForSession(forged, session)).toBe(false);
  });

  it('rejects a token with a missing signature', () => {
    const session = csrf.generateCsrfSessionId();
    const [issuedAt, nonce] = csrf.generateCsrfTokenForSession(session).split('.');
    expect(csrf.verifyCsrfTokenForSession(`${issuedAt}.${nonce}`, session)).toBe(false);
  });

  it('rejects a token with an empty nonce', () => {
    const session = csrf.generateCsrfSessionId();
    const token = csrf.generateCsrfTokenForSession(session);
    const [issuedAt, , sig] = token.split('.');
    expect(csrf.verifyCsrfTokenForSession(`${issuedAt}..${sig}`, session)).toBe(false);
  });

  it('rejects non-string input', () => {
    const session = csrf.generateCsrfSessionId();
    expect(csrf.verifyCsrfTokenForSession(null, session)).toBe(false);
    expect(csrf.verifyCsrfTokenForSession(42, session)).toBe(false);
    expect(csrf.verifyCsrfTokenForSession(undefined, session)).toBe(false);
  });

  it('rejects a token with two parts', () => {
    const session = csrf.generateCsrfSessionId();
    expect(csrf.verifyCsrfTokenForSession('a.b', session)).toBe(false);
  });

  it('rejects a token with four parts', () => {
    const session = csrf.generateCsrfSessionId();
    expect(csrf.verifyCsrfTokenForSession('a.b.c.d', session)).toBe(false);
  });

  it('throws when generating for a missing session id', () => {
    expect(() => csrf.generateCsrfTokenForSession('')).toThrow();
    expect(() => csrf.generateCsrfTokenForSession(undefined)).toThrow();
  });

  it('rejects a token older than CSRF_TTL_SECONDS even if the signature is valid', () => {
    const session = csrf.generateCsrfSessionId();
    const realNow = Date.now;
    try {
      Date.now = () => realNow() - (mocks.env.CSRF_TTL_SECONDS + 60) * 1000;
      const oldToken = csrf.generateCsrfTokenForSession(session);
      Date.now = realNow;
      expect(csrf.verifyCsrfTokenForSession(oldToken, session)).toBe(false);
    } finally {
      Date.now = realNow;
    }
  });

  it('rejects a token with a malformed timestamp', () => {
    const session = csrf.generateCsrfSessionId();
    const [, nonce, sig] = csrf.generateCsrfTokenForSession(session).split('.');
    expect(csrf.verifyCsrfTokenForSession(`notanumber.${nonce}.${sig}`, session)).toBe(false);
  });
});

// ---------------------------------------------------------------
// End-to-end middleware
// ---------------------------------------------------------------

function cookiesFromSetCookie(setCookie) {
  if (!setCookie) return '';
  return setCookie
    .split(/, (?=csrf-)/)
    .map((c) => c.split(';')[0])
    .join('; ');
}

describe('CSRF middleware — end to end', () => {
  it('GET /api/csrf-token sets both cookies and returns a valid token', async () => {
    const res = await fetchJson(`${baseUrl}/api/csrf-token`, {
      headers: { origin: mocks.env.CORS_ORIGIN },
    });
    expect(res.status).toBe(200);
    expect(res.body.csrfToken).toBeTruthy();
    expect(res.setCookie).toMatch(/csrf-session=/);
    expect(res.setCookie).toMatch(/csrf-token=/);
  });

  it('sets Cache-Control: no-store on the token response', async () => {
    const res = await fetch(`${baseUrl}/api/csrf-token`, {
      headers: { origin: mocks.env.CORS_ORIGIN },
    });
    expect(res.headers.get('cache-control')).toMatch(/no-store/);
  });

  it('allows GET requests without CSRF checks', async () => {
    const res = await fetchJson(`${baseUrl}/read`);
    expect(res.status).toBe(200);
  });

  it('rejects a POST with no cookies or headers', async () => {
    const res = await fetchJson(`${baseUrl}/mutate`, {
      method: 'POST',
      headers: { origin: mocks.env.CORS_ORIGIN },
    });
    expect(res.status).toBe(403);
  });

  it('rejects a POST with no Origin and no Referer', async () => {
    const tokenRes = await fetchJson(`${baseUrl}/api/csrf-token`, {
      headers: { origin: mocks.env.CORS_ORIGIN },
    });
    const cookie = cookiesFromSetCookie(tokenRes.setCookie);
    const res = await fetchJson(`${baseUrl}/mutate`, {
      method: 'POST',
      headers: {
        cookie,
        'x-csrf-token': tokenRes.body.csrfToken,
      },
    });
    expect(res.status).toBe(403);
  });

  it('rejects a POST from an untrusted Origin', async () => {
    const tokenRes = await fetchJson(`${baseUrl}/api/csrf-token`, {
      headers: { origin: mocks.env.CORS_ORIGIN },
    });
    const cookie = cookiesFromSetCookie(tokenRes.setCookie);
    const res = await fetchJson(`${baseUrl}/mutate`, {
      method: 'POST',
      headers: {
        origin: 'http://attacker.example.com',
        cookie,
        'x-csrf-token': tokenRes.body.csrfToken,
      },
    });
    expect(res.status).toBe(403);
  });

  it('rejects a POST with matching cookies but a forged header token', async () => {
    const tokenRes = await fetchJson(`${baseUrl}/api/csrf-token`, {
      headers: { origin: mocks.env.CORS_ORIGIN },
    });
    const cookie = cookiesFromSetCookie(tokenRes.setCookie);
    const res = await fetchJson(`${baseUrl}/mutate`, {
      method: 'POST',
      headers: {
        origin: mocks.env.CORS_ORIGIN,
        cookie,
        'x-csrf-token': 'deadbeef.deadbeef.deadbeef',
      },
    });
    expect(res.status).toBe(403);
  });

  it('rejects cross-session replay (token from session A used with session B cookie)', async () => {
    const sessionA = await fetchJson(`${baseUrl}/api/csrf-token`, {
      headers: { origin: mocks.env.CORS_ORIGIN },
    });
    const sessionB = await fetchJson(`${baseUrl}/api/csrf-token`, {
      headers: { origin: mocks.env.CORS_ORIGIN },
    });
    const cookieB = cookiesFromSetCookie(sessionB.setCookie);

    const res = await fetchJson(`${baseUrl}/mutate`, {
      method: 'POST',
      headers: {
        origin: mocks.env.CORS_ORIGIN,
        cookie: cookieB,
        'x-csrf-token': sessionA.body.csrfToken,
      },
    });
    expect(res.status).toBe(403);
  });

  it('accepts a POST with matching cookies, header, and Origin', async () => {
    const tokenRes = await fetchJson(`${baseUrl}/api/csrf-token`, {
      headers: { origin: mocks.env.CORS_ORIGIN },
    });
    const cookie = cookiesFromSetCookie(tokenRes.setCookie);
    const res = await fetchJson(`${baseUrl}/mutate`, {
      method: 'POST',
      headers: {
        origin: mocks.env.CORS_ORIGIN,
        cookie,
        'x-csrf-token': tokenRes.body.csrfToken,
        'content-type': 'application/json',
      },
      body: JSON.stringify({}),
    });
    expect(res.status).toBe(200);
    expect(res.body.ok).toBe(true);
  });

  it('applies to PUT', async () => {
    const tokenRes = await fetchJson(`${baseUrl}/api/csrf-token`, {
      headers: { origin: mocks.env.CORS_ORIGIN },
    });
    const cookie = cookiesFromSetCookie(tokenRes.setCookie);
    const res = await fetchJson(`${baseUrl}/mutate`, {
      method: 'PUT',
      headers: {
        origin: mocks.env.CORS_ORIGIN,
        cookie,
        'x-csrf-token': tokenRes.body.csrfToken,
      },
    });
    expect(res.status).toBe(200);
  });

  it('applies to PATCH', async () => {
    const tokenRes = await fetchJson(`${baseUrl}/api/csrf-token`, {
      headers: { origin: mocks.env.CORS_ORIGIN },
    });
    const cookie = cookiesFromSetCookie(tokenRes.setCookie);
    const res = await fetchJson(`${baseUrl}/mutate`, {
      method: 'PATCH',
      headers: {
        origin: mocks.env.CORS_ORIGIN,
        cookie,
        'x-csrf-token': tokenRes.body.csrfToken,
      },
    });
    expect(res.status).toBe(200);
  });

  it('applies to DELETE', async () => {
    const tokenRes = await fetchJson(`${baseUrl}/api/csrf-token`, {
      headers: { origin: mocks.env.CORS_ORIGIN },
    });
    const cookie = cookiesFromSetCookie(tokenRes.setCookie);
    const res = await fetchJson(`${baseUrl}/mutate`, {
      method: 'DELETE',
      headers: {
        origin: mocks.env.CORS_ORIGIN,
        cookie,
        'x-csrf-token': tokenRes.body.csrfToken,
      },
    });
    expect(res.status).toBe(200);
  });
});

// ---------------------------------------------------------------
// Conditional mounting
// ---------------------------------------------------------------

describe('CSRF middleware — conditional mounting', () => {
  it('does not register /api/csrf-token when CSRF_ENABLED=false', async () => {
    const original = mocks.env.CSRF_ENABLED;
    mocks.env.CSRF_ENABLED = false;
    vi.resetModules();
    const fresh = await import('../src/middleware/csrf.js');

    const app = express();
    app.use(express.json());
    app.use(cookieParser());
    fresh.mountCsrf(app);
    app.get('/probe', (req, res) => res.json({ ok: true }));

    const { baseUrl: localUrl } = await listenAndTrack(app);

    try {
      const csrfRes = await fetch(`${localUrl}/api/csrf-token`);
      const postRes = await fetch(`${localUrl}/probe`, { method: 'POST' });
      expect(csrfRes.status).toBe(404);
      expect(postRes.status).toBe(404);
    } finally {
      mocks.env.CSRF_ENABLED = original;
      vi.resetModules();
    }
  });
});