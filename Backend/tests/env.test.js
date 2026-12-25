import { describe, it, expect } from 'vitest';
import {
  parseStrictInt,
  parseStrictFloat,
  parseStrictBool,
  assertEmbeddingDimensions,
  validateProductionConfig,
  REQUIRED_EMBEDDING_DIMENSIONS,
} from '../src/config/env.js';

// ---------------------------------------------------------------
// parseStrictInt
// ---------------------------------------------------------------

describe('parseStrictInt', () => {
  it('parses a valid integer', () => {
    expect(parseStrictInt('768', 'X')).toBe(768);
    expect(parseStrictInt('0', 'X')).toBe(0);
    expect(parseStrictInt('-5', 'X')).toBe(-5);
    expect(parseStrictInt('  42  ', 'X')).toBe(42);
  });

  it('rejects "768junk"', () => {
    expect(() => parseStrictInt('768junk', 'X')).toThrow(/must be an integer/);
  });

  it('rejects "12.5"', () => {
    expect(() => parseStrictInt('12.5', 'X')).toThrow(/must be an integer/);
  });

  it('rejects empty and whitespace-only strings', () => {
    expect(() => parseStrictInt('', 'X')).toThrow();
    expect(() => parseStrictInt('   ', 'X')).toThrow();
  });

  it('rejects a number that is not a string', () => {
    expect(() => parseStrictInt(42, 'X')).toThrow(/must be a string/);
  });

  it('rejects unsafe integers', () => {
    expect(() => parseStrictInt('9007199254740992', 'X')).toThrow(
      /safe integer/
    );
  });

  it('rejects "1e3" (not a plain integer literal)', () => {
    expect(() => parseStrictInt('1e3', 'X')).toThrow(/must be an integer/);
  });
});

// ---------------------------------------------------------------
// parseStrictFloat
// ---------------------------------------------------------------

describe('parseStrictFloat', () => {
  it('parses valid floats', () => {
    expect(parseStrictFloat('0.5', 'X')).toBe(0.5);
    expect(parseStrictFloat('-0.25', 'X')).toBe(-0.25);
    expect(parseStrictFloat('1e-3', 'X')).toBeCloseTo(0.001);
    expect(parseStrictFloat('.75', 'X')).toBe(0.75);
    expect(parseStrictFloat('42', 'X')).toBe(42);
  });

  it('rejects "0.5garbage"', () => {
    expect(() => parseStrictFloat('0.5garbage', 'X')).toThrow(/must be a number/);
  });

  it('rejects empty strings', () => {
    expect(() => parseStrictFloat('', 'X')).toThrow();
  });

  it('rejects "Infinity"', () => {
    expect(() => parseStrictFloat('Infinity', 'X')).toThrow(/must be a number/);
  });

  it('rejects "NaN"', () => {
    expect(() => parseStrictFloat('NaN', 'X')).toThrow(/must be a number/);
  });
});

// ---------------------------------------------------------------
// parseStrictBool
// ---------------------------------------------------------------

describe('parseStrictBool', () => {
  it('parses true/1', () => {
    expect(parseStrictBool('true', 'X')).toBe(true);
    expect(parseStrictBool('TRUE', 'X')).toBe(true);
    expect(parseStrictBool('  1 ', 'X')).toBe(true);
  });

  it('parses false/0', () => {
    expect(parseStrictBool('false', 'X')).toBe(false);
    expect(parseStrictBool('FALSE', 'X')).toBe(false);
    expect(parseStrictBool('0', 'X')).toBe(false);
  });

  it('rejects arbitrary text', () => {
    expect(() => parseStrictBool('yes', 'X')).toThrow();
    expect(() => parseStrictBool('maybe', 'X')).toThrow();
    expect(() => parseStrictBool('on', 'X')).toThrow();
    expect(() => parseStrictBool('2', 'X')).toThrow();
  });

  it('rejects empty strings', () => {
    expect(() => parseStrictBool('', 'X')).toThrow();
  });
});

// ---------------------------------------------------------------
// assertEmbeddingDimensions
// ---------------------------------------------------------------

describe('assertEmbeddingDimensions', () => {
  it('accepts exactly 768', () => {
    expect(() => assertEmbeddingDimensions(768)).not.toThrow();
    expect(REQUIRED_EMBEDDING_DIMENSIONS).toBe(768);
  });

  it('rejects 1536 and 3072', () => {
    expect(() => assertEmbeddingDimensions(1536)).toThrow(/must be 768/);
    expect(() => assertEmbeddingDimensions(3072)).toThrow(/must be 768/);
  });

  it('rejects 0 and negatives', () => {
    expect(() => assertEmbeddingDimensions(0)).toThrow();
    expect(() => assertEmbeddingDimensions(-1)).toThrow();
  });
});

// ---------------------------------------------------------------
// validateProductionConfig — pure, called with object literals
// ---------------------------------------------------------------

function prodConfig(overrides = {}) {
  return {
    NODE_ENV: 'production',
    COOKIE_SECURE: true,
    COOKIE_SAME_SITE: 'lax',
    CSRF_ENABLED: false,
    CSRF_SECRET: '',
    CORS_ORIGIN: 'https://app.example.com',
    JWT_SECRET: 'a'.repeat(40),
    ...overrides,
  };
}

describe('validateProductionConfig', () => {
  it('passes for development regardless of settings', () => {
    expect(() =>
      validateProductionConfig({ NODE_ENV: 'development', COOKIE_SECURE: false })
    ).not.toThrow();
  });

  it('passes for a valid same-site production deployment', () => {
    expect(() => validateProductionConfig(prodConfig())).not.toThrow();
  });

  it('rejects COOKIE_SECURE=false', () => {
    expect(() =>
      validateProductionConfig(prodConfig({ COOKIE_SECURE: false }))
    ).toThrow(/COOKIE_SECURE must be true/);
  });

  it('rejects COOKIE_SAME_SITE=none without CSRF_ENABLED', () => {
    expect(() =>
      validateProductionConfig(
        prodConfig({ COOKIE_SAME_SITE: 'none', CSRF_ENABLED: false })
      )
    ).toThrow(/requires CSRF_ENABLED=true/);
  });

  it('rejects CSRF_ENABLED without a long enough CSRF_SECRET', () => {
    expect(() =>
      validateProductionConfig(
        prodConfig({ CSRF_ENABLED: true, CSRF_SECRET: 'short' })
      )
    ).toThrow(/CSRF_SECRET must be at least 32 characters/);
  });

  it('rejects a short JWT_SECRET', () => {
    expect(() =>
      validateProductionConfig(prodConfig({ JWT_SECRET: 'too-short' }))
    ).toThrow(/JWT_SECRET must be at least 32 characters/);
  });

  it('rejects a localhost CORS origin', () => {
    expect(() =>
      validateProductionConfig(
        prodConfig({ CORS_ORIGIN: 'https://localhost:5173' })
      )
    ).toThrow(/must not be a localhost URL/);
  });

  it('rejects a non-https CORS origin', () => {
    expect(() =>
      validateProductionConfig(
        prodConfig({ CORS_ORIGIN: 'http://app.example.com' })
      )
    ).toThrow(/must use https/);
  });

  it('rejects a malformed CORS origin', () => {
    expect(() =>
      validateProductionConfig(prodConfig({ CORS_ORIGIN: 'not-a-url' }))
    ).toThrow(/well-formed URL/);
  });

  it('accepts a valid cross-site deployment with CSRF configured', () => {
    expect(() =>
      validateProductionConfig(
        prodConfig({
          COOKIE_SAME_SITE: 'none',
          CSRF_ENABLED: true,
          CSRF_SECRET: 'a'.repeat(48),
        })
      )
    ).not.toThrow();
  });
});