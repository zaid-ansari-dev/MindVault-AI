import dotenv from 'dotenv';

dotenv.config();

const IS_TEST = process.env.NODE_ENV === 'test';

// ---------------------------------------------------------------
// Strict parsers — exported for direct testing
// ---------------------------------------------------------------

export function parseStrictInt(raw, name) {
  if (typeof raw !== 'string') throw new Error(`Environment variable ${name} must be a string`);
  const trimmed = raw.trim();
  if (!/^[+-]?\d+$/.test(trimmed)) {
    throw new Error(`Environment variable ${name} must be an integer (got "${raw}")`);
  }
  const n = Number.parseInt(trimmed, 10);
  if (!Number.isSafeInteger(n)) {
    throw new Error(`Environment variable ${name} is outside the safe integer range`);
  }
  return n;
}

export function parseStrictFloat(raw, name) {
  if (typeof raw !== 'string') throw new Error(`Environment variable ${name} must be a string`);
  const trimmed = raw.trim();
  if (!/^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/.test(trimmed)) {
    throw new Error(`Environment variable ${name} must be a number (got "${raw}")`);
  }
  const n = Number.parseFloat(trimmed);
  if (!Number.isFinite(n)) throw new Error(`Environment variable ${name} must be a finite number`);
  return n;
}

export function parseStrictBool(raw, name) {
  if (typeof raw !== 'string') throw new Error(`Environment variable ${name} must be a string`);
  const v = raw.trim().toLowerCase();
  if (v === 'true' || v === '1') return true;
  if (v === 'false' || v === '0') return false;
  throw new Error(`Environment variable ${name} must be one of true/false/1/0 (got "${raw}")`);
}

function readRaw(name) {
  return process.env[name] === undefined ? undefined : process.env[name];
}

function requiredString(name) {
  const raw = readRaw(name);
  if (raw === undefined || raw.trim() === '') {
    if (IS_TEST) return `test-${name.toLowerCase()}`;
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return raw.trim();
}

function optionalString(name, fallback) {
  const raw = readRaw(name);
  if (raw === undefined || raw.trim() === '') return fallback;
  return raw.trim();
}

function optionalInt(name, fallback) {
  const raw = readRaw(name);
  if (raw === undefined || raw.trim() === '') return fallback;
  return parseStrictInt(raw, name);
}

function optionalFloat(name, fallback) {
  const raw = readRaw(name);
  if (raw === undefined || raw.trim() === '') return fallback;
  return parseStrictFloat(raw, name);
}

function optionalBool(name, fallback) {
  const raw = readRaw(name);
  if (raw === undefined || raw.trim() === '') return fallback;
  return parseStrictBool(raw, name);
}

// ---------------------------------------------------------------
// Embedding dimension lock
// ---------------------------------------------------------------

export const REQUIRED_EMBEDDING_DIMENSIONS = 768;

export function assertEmbeddingDimensions(dims) {
  if (dims !== REQUIRED_EMBEDDING_DIMENSIONS) {
    throw new Error(
      `GEMINI_EMBEDDING_DIMENSIONS must be ${REQUIRED_EMBEDDING_DIMENSIONS} for ` +
        `this V0.1 implementation (got ${dims}). The Prisma schema and migration ` +
        `define vector(${REQUIRED_EMBEDDING_DIMENSIONS}).`
    );
  }
}

// ---------------------------------------------------------------
// Build config
// ---------------------------------------------------------------

const nodeEnv = optionalString('NODE_ENV', 'development');

const PORT = optionalInt('PORT', 5000);
if (PORT < 1 || PORT > 65535) {
  throw new Error(`PORT must be in [1, 65535] (got ${PORT})`);
}

const MAX_UPLOAD_BYTES = optionalInt('MAX_UPLOAD_BYTES', 10 * 1024 * 1024);
if (MAX_UPLOAD_BYTES < 1024 || MAX_UPLOAD_BYTES > 100 * 1024 * 1024) {
  throw new Error(
    `MAX_UPLOAD_BYTES must be in [1024, 104857600] (got ${MAX_UPLOAD_BYTES})`
  );
}

const RAG_TOP_K = optionalInt('RAG_TOP_K', 5);
if (RAG_TOP_K < 1 || RAG_TOP_K > 50) {
  throw new Error(`RAG_TOP_K must be in [1, 50] (got ${RAG_TOP_K})`);
}

const RAG_MAX_CONTEXT_CHARS = optionalInt('RAG_MAX_CONTEXT_CHARS', 30000);
if (RAG_MAX_CONTEXT_CHARS < 500 || RAG_MAX_CONTEXT_CHARS > 200000) {
  throw new Error(
    `RAG_MAX_CONTEXT_CHARS must be in [500, 200000] (got ${RAG_MAX_CONTEXT_CHARS})`
  );
}

const RAG_MIN_SIMILARITY = optionalFloat('RAG_MIN_SIMILARITY', 0.5);
if (!(RAG_MIN_SIMILARITY >= 0 && RAG_MIN_SIMILARITY <= 1)) {
  throw new Error(
    `RAG_MIN_SIMILARITY must be in [0, 1] (got ${RAG_MIN_SIMILARITY})`
  );
}

const CHUNK_MAX_CHARS = optionalInt('CHUNK_MAX_CHARS', 2000);
if (CHUNK_MAX_CHARS < 100 || CHUNK_MAX_CHARS > 10000) {
  throw new Error(`CHUNK_MAX_CHARS must be in [100, 10000] (got ${CHUNK_MAX_CHARS})`);
}

const CHUNK_OVERLAP_CHARS = optionalInt('CHUNK_OVERLAP_CHARS', 200);
if (
  CHUNK_OVERLAP_CHARS < 0 ||
  CHUNK_OVERLAP_CHARS > Math.floor(CHUNK_MAX_CHARS / 2)
) {
  throw new Error(
    `CHUNK_OVERLAP_CHARS must be in [0, ${Math.floor(CHUNK_MAX_CHARS / 2)}] ` +
      `(got ${CHUNK_OVERLAP_CHARS})`
  );
}

const PROCESSING_LEASE_MS = optionalInt('PROCESSING_LEASE_MS', 5 * 60 * 1000);
if (PROCESSING_LEASE_MS < 10_000) {
  throw new Error(
    `PROCESSING_LEASE_MS must be >= 10000 (got ${PROCESSING_LEASE_MS})`
  );
}

const PROCESSING_HEARTBEAT_MS = optionalInt('PROCESSING_HEARTBEAT_MS', 30 * 1000);
if (
  PROCESSING_HEARTBEAT_MS < 1_000 ||
  PROCESSING_HEARTBEAT_MS >= PROCESSING_LEASE_MS
) {
  throw new Error(
    `PROCESSING_HEARTBEAT_MS must be in [1000, PROCESSING_LEASE_MS) ` +
      `(got ${PROCESSING_HEARTBEAT_MS}, lease ${PROCESSING_LEASE_MS})`
  );
}

const DB_TX_TIMEOUT_MS = optionalInt('DB_TX_TIMEOUT_MS', 60_000);
if (DB_TX_TIMEOUT_MS < 5_000 || DB_TX_TIMEOUT_MS > 300_000) {
  throw new Error(
    `DB_TX_TIMEOUT_MS must be in [5000, 300000] (got ${DB_TX_TIMEOUT_MS})`
  );
}

const COOKIE_SAME_SITE = optionalString('COOKIE_SAME_SITE', 'lax');
if (!['lax', 'strict', 'none'].includes(COOKIE_SAME_SITE)) {
  throw new Error(
    `COOKIE_SAME_SITE must be one of lax|strict|none (got "${COOKIE_SAME_SITE}")`
  );
}

const embeddingDimensions = optionalInt('GEMINI_EMBEDDING_DIMENSIONS', 768);
assertEmbeddingDimensions(embeddingDimensions);

const CSRF_ENABLED = optionalBool('CSRF_ENABLED', false);
const CSRF_SECRET = optionalString('CSRF_SECRET', '');
const CSRF_TTL_SECONDS = optionalInt('CSRF_TTL_SECONDS', 7200);
if (CSRF_TTL_SECONDS < 60) {
  throw new Error(`CSRF_TTL_SECONDS must be >= 60 (got ${CSRF_TTL_SECONDS})`);
}

const CORS_ORIGIN = optionalString('CORS_ORIGIN', 'http://localhost:5173');
let parsedOrigin;
try {
  parsedOrigin = new URL(CORS_ORIGIN);
} catch {
  throw new Error(`CORS_ORIGIN must be a well-formed URL (got "${CORS_ORIGIN}")`);
}
if (!/^https?:$/.test(parsedOrigin.protocol)) {
  throw new Error(
    `CORS_ORIGIN must use http or https (got "${parsedOrigin.protocol}")`
  );
}

const EXPECTED_TEST_DB_HOSTS = optionalString('EXPECTED_TEST_DB_HOSTS', '')
  .split(',')
  .map((s) => s.trim())
  .filter((s) => s.length > 0);

const ALLOW_DB_MIGRATION = optionalBool('ALLOW_DB_MIGRATION', false);

export const env = {
  NODE_ENV: nodeEnv,
  PORT,

  DATABASE_URL: requiredString('DATABASE_URL'),
  DIRECT_URL: optionalString('DIRECT_URL', ''),

  JWT_SECRET: requiredString('JWT_SECRET'),

  GEMINI_API_KEY: requiredString('GEMINI_API_KEY'),
  GEMINI_MODEL: optionalString('GEMINI_MODEL', 'gemini-3.6-flash'),
  GEMINI_EMBEDDING_MODEL: optionalString(
    'GEMINI_EMBEDDING_MODEL',
    'gemini-embedding-001'
  ),
  GEMINI_EMBEDDING_DIMENSIONS: embeddingDimensions,

  CORS_ORIGIN,
  COOKIE_SECURE: optionalBool('COOKIE_SECURE', false),
  COOKIE_SAME_SITE,

  CSRF_ENABLED,
  CSRF_SECRET,
  CSRF_TTL_SECONDS,

  RAG_TOP_K,
  RAG_MIN_SIMILARITY,
  RAG_MAX_CONTEXT_CHARS,

  CHUNK_MAX_CHARS,
  CHUNK_OVERLAP_CHARS,

  PROCESSING_LEASE_MS,
  PROCESSING_HEARTBEAT_MS,
  DB_TX_TIMEOUT_MS,

  UPLOAD_DIR: optionalString('UPLOAD_DIR', 'uploads'),
  MAX_UPLOAD_BYTES,

  EXPECTED_TEST_DB_HOSTS,
  ALLOW_DB_MIGRATION,
};

// ---------------------------------------------------------------
// Production validation
// ---------------------------------------------------------------

export function validateProductionConfig(cfg = env) {
  if (cfg.NODE_ENV !== 'production') return;

  const errors = [];

  if (!cfg.COOKIE_SECURE) {
    errors.push('COOKIE_SECURE must be true in production.');
  }

  if (cfg.COOKIE_SAME_SITE === 'none' && !cfg.CSRF_ENABLED) {
    errors.push(
      'COOKIE_SAME_SITE=none (cross-site cookies) requires CSRF_ENABLED=true.'
    );
  }

  if (cfg.CSRF_ENABLED) {
    if (!cfg.CSRF_SECRET || cfg.CSRF_SECRET.length < 32) {
      errors.push('CSRF_SECRET must be at least 32 characters when CSRF_ENABLED=true.');
    }
  }

  if (typeof cfg.JWT_SECRET !== 'string' || cfg.JWT_SECRET.length < 32) {
    errors.push('JWT_SECRET must be at least 32 characters in production.');
  }

  let originUrl;
  try {
    originUrl = new URL(cfg.CORS_ORIGIN);
  } catch {
    errors.push(`CORS_ORIGIN must be a well-formed URL (got "${cfg.CORS_ORIGIN}").`);
  }
  if (originUrl) {
    const host = originUrl.hostname;
    if (host === 'localhost' || host === '127.0.0.1' || host === '::1') {
      errors.push('CORS_ORIGIN must not be a localhost URL in production.');
    }
    if (originUrl.protocol !== 'https:') {
      errors.push('CORS_ORIGIN must use https in production.');
    }
  }

  if (errors.length > 0) {
    throw new Error(
      'Production configuration validation failed:\n  - ' + errors.join('\n  - ')
    );
  }
}