import crypto from 'node:crypto';
import type { Context } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { config } from './config.js';
import { getSessionById, type SessionRecord } from './db.js';

const SESSION_COOKIE = 'gb_music_sid';
const OAUTH_STATE_COOKIE = 'gb_music_oauth_state';

function signValue(value: string): string {
  const sig = crypto
    .createHmac('sha256', config.sessionSecret)
    .update(value)
    .digest('base64url');
  return `${value}.${sig}`;
}

function verifySignedValue(raw: string | undefined): string | null {
  if (!raw) return null;
  const idx = raw.lastIndexOf('.');
  if (idx <= 0) return null;
  const value = raw.slice(0, idx);
  const sig = raw.slice(idx + 1);
  const expected = crypto
    .createHmac('sha256', config.sessionSecret)
    .update(value)
    .digest('base64url');

  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length) return null;
  if (!crypto.timingSafeEqual(sigBuf, expBuf)) return null;
  return value;
}

const isSecureCookie = config.appUrl.startsWith('https://');

export function setOAuthStateCookie(c: Context, state: string): void {
  setCookie(c, OAUTH_STATE_COOKIE, signValue(state), {
    httpOnly: true,
    sameSite: 'Lax',
    secure: isSecureCookie,
    path: '/',
    maxAge: 600,
  });
}

export function readAndClearOAuthState(c: Context): string | null {
  const raw = getCookie(c, OAUTH_STATE_COOKIE);
  deleteCookie(c, OAUTH_STATE_COOKIE, { path: '/' });
  return verifySignedValue(raw);
}

export function setSessionCookie(c: Context, sessionId: string): void {
  setCookie(c, SESSION_COOKIE, signValue(sessionId), {
    httpOnly: true,
    sameSite: 'Lax',
    secure: isSecureCookie,
    path: '/',
    maxAge: 60 * 60 * 24 * 30, // 30 days
  });
}

export function clearSessionCookie(c: Context): void {
  deleteCookie(c, SESSION_COOKIE, { path: '/' });
}

export function getActiveSession(c: Context): SessionRecord | null {
  const raw = getCookie(c, SESSION_COOKIE);
  const sessionId = verifySignedValue(raw);
  if (!sessionId) return null;
  return getSessionById(sessionId);
}
