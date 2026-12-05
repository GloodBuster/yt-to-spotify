import { Hono } from 'hono';
import {
  getUserCachedTrackCount,
  getUserPlaylists,
  recordAddedTracksInCache,
} from '../db.js';
import { getActiveSession } from '../session.js';
import {
  addTracksToSpotifyPlaylist,
  syncUserPlaylistsAndTracks,
} from '../services/spotify.js';

export const playlistRoutes = new Hono();

playlistRoutes.get('/', (c) => {
  const session = getActiveSession(c);
  if (!session) {
    return c.json({ error: 'No autenticado con Spotify.' }, 401);
  }

  const all = getUserPlaylists(session.spotify_user_id);
  const editable = all.filter((p) => p.is_editable === 1);

  return c.json({
    playlists: editable.map((p) => ({
      id: p.playlist_id,
      name: p.name,
      imageUrl: p.image_url,
      trackCount: p.track_count,
    })),
    cachedTracks: getUserCachedTrackCount(session.spotify_user_id),
    lastSyncedAt: session.last_synced_at,
  });
});

playlistRoutes.post('/sync', async (c) => {
  const session = getActiveSession(c);
  if (!session) {
    return c.json({ error: 'No autenticado con Spotify.' }, 401);
  }

  try {
    const summary = await syncUserPlaylistsAndTracks(session);
    const editable = getUserPlaylists(session.spotify_user_id).filter(
      (p) => p.is_editable === 1
    );

    return c.json({
      ok: true,
      ...summary,
      lastSyncedAt: Date.now(),
      playlists: editable.map((p) => ({
        id: p.playlist_id,
        name: p.name,
        imageUrl: p.image_url,
        trackCount: p.track_count,
      })),
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Error sincronizando playlists';
    return c.json({ error: message }, 500);
  }
});

playlistRoutes.post('/:id/add', async (c) => {
  const session = getActiveSession(c);
  if (!session) {
    return c.json({ error: 'No autenticado con Spotify.' }, 401);
  }

  const playlistId = c.req.param('id');
  const body = (await c.req.json().catch(() => null)) as {
    tracks?: Array<{ id: string; uri: string; name: string; artist: string }>;
  } | null;

  const tracks = body?.tracks ?? [];
  if (!playlistId || tracks.length === 0) {
    return c.json({ error: 'Debes enviar al menos una canción para agregar.' }, 400);
  }

  try {
    const uris = tracks.map((t) => t.uri || `spotify:track:${t.id}`);
    await addTracksToSpotifyPlaylist(session, playlistId, uris);
    recordAddedTracksInCache(
      session.spotify_user_id,
      playlistId,
      tracks.map((t) => ({ trackId: t.id, title: t.name, artist: t.artist }))
    );

    return c.json({
      ok: true,
      addedCount: tracks.length,
      playlistId,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Error al agregar a Spotify';
    return c.json({ error: message }, 500);
  }
});
