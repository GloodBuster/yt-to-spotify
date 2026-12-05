import crypto from 'node:crypto';
import { Hono } from 'hono';
import { config, getMissingEnvKeys } from '../config.js';
import {
  deleteSession,
  getUserCachedTrackCount,
  getUserPlaylists,
  upsertSession,
} from '../db.js';
import {
  clearSessionCookie,
  getActiveSession,
  readAndClearOAuthState,
  setOAuthStateCookie,
  setSessionCookie,
} from '../session.js';
import {
  buildSpotifyAuthUrl,
  exchangeSpotifyCode,
  fetchSpotifyProfile,
  syncUserPlaylistsAndTracks,
} from '../services/spotify.js';

export const authRoutes = new Hono();

authRoutes.get('/status', (c) => {
  const missingKeys = getMissingEnvKeys();
  const session = getActiveSession(c);
  if (!session) {
    return c.json({
      authenticated: false,
      hubUrl: config.hubUrl,
      missingKeys,
      user: null,
    });
  }

  const playlists = getUserPlaylists(session.spotify_user_id);
  const cachedTracks = getUserCachedTrackCount(session.spotify_user_id);

  return c.json({
    authenticated: true,
    hubUrl: config.hubUrl,
    missingKeys,
    user: {
      id: session.spotify_user_id,
      displayName: session.display_name,
      avatarUrl: session.avatar_url,
      product: session.product,
      lastSyncedAt: session.last_synced_at,
      playlistCount: playlists.filter((p) => p.is_editable === 1).length,
      cachedTracks,
    },
  });
});

authRoutes.get('/login', (c) => {
  if (!config.spotify.clientId || !config.spotify.clientSecret) {
    return c.json(
      { error: 'Faltan SPOTIFY_CLIENT_ID y SPOTIFY_CLIENT_SECRET en .env' },
      500
    );
  }
  const state = crypto.randomBytes(16).toString('hex');
  setOAuthStateCookie(c, state);
  return c.redirect(buildSpotifyAuthUrl(state));
});

authRoutes.get('/callback', async (c) => {
  const error = c.req.query('error');
  if (error) {
    return c.redirect(`${config.appUrl}/?authError=${encodeURIComponent(error)}`);
  }

  const code = c.req.query('code');
  const state = c.req.query('state');
  const expectedState = readAndClearOAuthState(c);

  if (!code || !state || !expectedState || state !== expectedState) {
    return c.redirect(`${config.appUrl}/?authError=invalid_state`);
  }

  try {
    const tokens = await exchangeSpotifyCode(code);
    const profile = await fetchSpotifyProfile(tokens.accessToken);
    const sessionId = crypto.randomBytes(24).toString('hex');

    const session = {
      id: sessionId,
      spotify_user_id: profile.id,
      display_name: profile.displayName,
      avatar_url: profile.avatarUrl,
      product: profile.product,
      access_token: tokens.accessToken,
      refresh_token: tokens.refreshToken,
      expires_at: tokens.expiresAt,
      last_synced_at: null,
      created_at: Date.now(),
    };

    upsertSession(session);
    setSessionCookie(c, sessionId);

    // Sync playlists right away in the background (or quick await) so duplicates work immediately
    try {
      await syncUserPlaylistsAndTracks(session);
    } catch (syncErr) {
      console.warn('[auth/callback] Initial playlist sync warning:', syncErr);
    }

    return c.redirect(`${config.appUrl}/`);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'oauth_failed';
    console.error('[auth/callback] Error:', err);
    return c.redirect(`${config.appUrl}/?authError=${encodeURIComponent(message)}`);
  }
});

authRoutes.post('/logout', (c) => {
  const session = getActiveSession(c);
  if (session) {
    deleteSession(session.id);
  }
  clearSessionCookie(c);
  return c.json({ ok: true });
});
