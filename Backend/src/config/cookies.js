import { env } from './env.js';

export const COOKIE_NAME = 'token';
export const CSRF_SESSION_COOKIE = 'csrf-session';
export const CSRF_TOKEN_COOKIE = 'csrf-token';

const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;

export function getAuthCookieOptions() {
  return {
    httpOnly: true,
    secure: env.COOKIE_SECURE,
    sameSite: env.COOKIE_SAME_SITE,
    maxAge: SEVEN_DAYS_MS,
    path: '/',
  };
}

export function getClearCookieOptions() {
  return {
    httpOnly: true,
    secure: env.COOKIE_SECURE,
    sameSite: env.COOKIE_SAME_SITE,
    path: '/',
  };
}

export function getCsrfSessionCookieOptions() {
  return {
    httpOnly: true,
    secure: env.COOKIE_SECURE,
    sameSite: env.COOKIE_SAME_SITE === 'none' ? 'none' : 'lax',
    maxAge: env.CSRF_TTL_SECONDS * 1000,
    path: '/',
  };
}

export function getCsrfTokenCookieOptions() {
  return {
    httpOnly: false,
    secure: env.COOKIE_SECURE,
    sameSite: env.COOKIE_SAME_SITE === 'none' ? 'none' : 'lax',
    maxAge: env.CSRF_TTL_SECONDS * 1000,
    path: '/',
  };
}