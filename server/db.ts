import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { config } from './config.js';

const dbDir = path.dirname(config.databasePath);
if (!fs.existsSync(dbDir)) {
  fs.mkdirSync(dbDir, { recursive: true });
}

export const db = new DatabaseSync(config.databasePath);

db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;

  CREATE TABLE IF NOT EXISTS sessions (
    id TEXT PRIMARY KEY,
    spotify_user_id TEXT NOT NULL,
    display_name TEXT NOT NULL,
    avatar_url TEXT,
    product TEXT,
    access_token TEXT NOT NULL,
    refresh_token TEXT NOT NULL,
    expires_at INTEGER NOT NULL,
    last_synced_at INTEGER,
    created_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS playlists (
    spotify_user_id TEXT NOT NULL,
    playlist_id TEXT NOT NULL,
    name TEXT NOT NULL,
    image_url TEXT,
    track_count INTEGER NOT NULL DEFAULT 0,
    is_editable INTEGER NOT NULL DEFAULT 1,
    snapshot_id TEXT,
    updated_at INTEGER NOT NULL,
    PRIMARY KEY (spotify_user_id, playlist_id)
  );

  CREATE TABLE IF NOT EXISTS playlist_tracks (
    spotify_user_id TEXT NOT NULL,
    playlist_id TEXT NOT NULL,
    track_id TEXT NOT NULL,
    norm_key TEXT NOT NULL,
    PRIMARY KEY (spotify_user_id, playlist_id, track_id)
  );

  CREATE INDEX IF NOT EXISTS idx_pt_user_track
    ON playlist_tracks (spotify_user_id, track_id);

  CREATE INDEX IF NOT EXISTS idx_pt_user_norm
    ON playlist_tracks (spotify_user_id, norm_key);

  CREATE TABLE IF NOT EXISTS history (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    spotify_user_id TEXT NOT NULL,
    url TEXT NOT NULL,
    kind TEXT NOT NULL,
    source_title TEXT NOT NULL,
    thumbnail_url TEXT,
    matched_count INTEGER NOT NULL DEFAULT 0,
    summary TEXT NOT NULL,
    created_at INTEGER NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_history_user_time
    ON history (spotify_user_id, created_at DESC);
`);

export interface SessionRecord {
  id: string;
  spotify_user_id: string;
  display_name: string;
  avatar_url: string | null;
  product: string | null;
  access_token: string;
  refresh_token: string;
  expires_at: number;
  last_synced_at: number | null;
  created_at: number;
}

export interface CachedPlaylist {
  playlist_id: string;
  name: string;
  image_url: string | null;
  track_count: number;
  is_editable: number;
  snapshot_id: string | null;
}

export interface HistoryItem {
  id: number;
  url: string;
  kind: string;
  source_title: string;
  thumbnail_url: string | null;
  matched_count: number;
  summary: string;
  created_at: number;
}

export function normalizeTrackKey(title: string, artist: string): string {
  const clean = (s: string) =>
    s
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/\(.*?\)|\[.*?\]/g, ' ')
      .replace(/[^a-z0-9\u3040-\u30ff\u4e00-\u9faf]+/g, ' ')
      .trim();
  return `${clean(title)}::${clean(artist)}`;
}

export function getSessionById(sessionId: string): SessionRecord | null {
  const stmt = db.prepare('SELECT * FROM sessions WHERE id = ?');
  const row = stmt.get(sessionId) as SessionRecord | undefined;
  return row ?? null;
}

export function upsertSession(session: SessionRecord): void {
  const stmt = db.prepare(`
    INSERT INTO sessions (
      id, spotify_user_id, display_name, avatar_url, product,
      access_token, refresh_token, expires_at, last_synced_at, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      display_name = excluded.display_name,
      avatar_url = excluded.avatar_url,
      product = excluded.product,
      access_token = excluded.access_token,
      refresh_token = excluded.refresh_token,
      expires_at = excluded.expires_at
  `);
  stmt.run(
    session.id,
    session.spotify_user_id,
    session.display_name,
    session.avatar_url,
    session.product,
    session.access_token,
    session.refresh_token,
    session.expires_at,
    session.last_synced_at,
    session.created_at
  );
}

export function updateSessionTokens(
  sessionId: string,
  accessToken: string,
  refreshToken: string,
  expiresAt: number
): void {
  db.prepare(
    'UPDATE sessions SET access_token = ?, refresh_token = ?, expires_at = ? WHERE id = ?'
  ).run(accessToken, refreshToken, expiresAt, sessionId);
}

export function markSessionSynced(sessionId: string, timestamp: number): void {
  db.prepare('UPDATE sessions SET last_synced_at = ? WHERE id = ?').run(timestamp, sessionId);
}

export function deleteSession(sessionId: string): void {
  db.prepare('DELETE FROM sessions WHERE id = ?').run(sessionId);
}

export function getUserPlaylists(userId: string): CachedPlaylist[] {
  return db
    .prepare(
      `SELECT playlist_id, name, image_url, track_count, is_editable, snapshot_id
       FROM playlists
       WHERE spotify_user_id = ?
       ORDER BY CASE WHEN playlist_id = '__LIKED__' THEN 0 ELSE 1 END, name COLLATE NOCASE ASC`
    )
    .all(userId) as unknown as CachedPlaylist[];
}

export function getUserCachedTrackCount(userId: string): number {
  const row = db
    .prepare('SELECT COUNT(DISTINCT track_id) AS cnt FROM playlist_tracks WHERE spotify_user_id = ?')
    .get(userId) as { cnt: number } | undefined;
  return row?.cnt ?? 0;
}

export function replaceUserPlaylistCache(
  userId: string,
  playlists: CachedPlaylist[],
  tracks: Array<{ playlistId: string; trackId: string; normKey: string }>
): void {
  const now = Date.now();
  db.exec('BEGIN');
  try {
    db.prepare('DELETE FROM playlist_tracks WHERE spotify_user_id = ?').run(userId);
    db.prepare('DELETE FROM playlists WHERE spotify_user_id = ?').run(userId);

    const insertPl = db.prepare(`
      INSERT INTO playlists (
        spotify_user_id, playlist_id, name, image_url, track_count, is_editable, snapshot_id, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `);
    for (const pl of playlists) {
      insertPl.run(
        userId,
        pl.playlist_id,
        pl.name,
        pl.image_url,
        pl.track_count,
        pl.is_editable,
        pl.snapshot_id,
        now
      );
    }

    const insertTr = db.prepare(`
      INSERT OR IGNORE INTO playlist_tracks (
        spotify_user_id, playlist_id, track_id, norm_key
      ) VALUES (?, ?, ?, ?)
    `);
    for (const tr of tracks) {
      insertTr.run(userId, tr.playlistId, tr.trackId, tr.normKey);
    }

    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

export function recordAddedTracksInCache(
  userId: string,
  playlistId: string,
  items: Array<{ trackId: string; title: string; artist: string }>
): void {
  if (items.length === 0) return;
  const insertTr = db.prepare(`
    INSERT OR IGNORE INTO playlist_tracks (spotify_user_id, playlist_id, track_id, norm_key)
    VALUES (?, ?, ?, ?)
  `);
  let added = 0;
  for (const item of items) {
    const res = insertTr.run(
      userId,
      playlistId,
      item.trackId,
      normalizeTrackKey(item.title, item.artist)
    );
    if (res.changes > 0) added += 1;
  }
  if (added > 0) {
    db.prepare(
      'UPDATE playlists SET track_count = track_count + ?, updated_at = ? WHERE spotify_user_id = ? AND playlist_id = ?'
    ).run(added, Date.now(), userId, playlistId);
  }
}

export function findPlaylistsContainingTrack(
  userId: string,
  trackId: string,
  title: string,
  artist: string
): Array<{ playlistId: string; name: string }> {
  const normKey = normalizeTrackKey(title, artist);
  const rows = db
    .prepare(
      `SELECT DISTINCT p.playlist_id AS playlistId, p.name AS name
       FROM playlist_tracks pt
       JOIN playlists p
         ON p.spotify_user_id = pt.spotify_user_id
        AND p.playlist_id = pt.playlist_id
       WHERE pt.spotify_user_id = ?
         AND (pt.track_id = ? OR (pt.norm_key = ? AND pt.norm_key != '::'))`
    )
    .all(userId, trackId, normKey) as unknown as Array<{ playlistId: string; name: string }>;
  return rows;
}

export function addHistoryEntry(
  userId: string,
  entry: Omit<HistoryItem, 'id' | 'created_at'>
): void {
  db.prepare(
    `INSERT INTO history (
      spotify_user_id, url, kind, source_title, thumbnail_url, matched_count, summary, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    userId,
    entry.url,
    entry.kind,
    entry.source_title,
    entry.thumbnail_url,
    entry.matched_count,
    entry.summary,
    Date.now()
  );

  // Keep last 25 entries per user
  db.prepare(
    `DELETE FROM history
     WHERE spotify_user_id = ?
       AND id NOT IN (
         SELECT id FROM history WHERE spotify_user_id = ? ORDER BY created_at DESC LIMIT 25
       )`
  ).run(userId, userId);
}

export function getUserHistory(userId: string): HistoryItem[] {
  return db
    .prepare(
      `SELECT id, url, kind, source_title, thumbnail_url, matched_count, summary, created_at
       FROM history
       WHERE spotify_user_id = ?
       ORDER BY created_at DESC
       LIMIT 20`
    )
    .all(userId) as unknown as HistoryItem[];
}
