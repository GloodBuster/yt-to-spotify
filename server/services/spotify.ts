import { config, getSpotifyRedirectUri } from '../config.js';
import {
  findPlaylistsContainingTrack,
  markSessionSynced,
  normalizeTrackKey,
  replaceUserPlaylistCache,
  updateSessionTokens,
  type CachedPlaylist,
  type SessionRecord,
} from '../db.js';
import type { ExtractedTrackCandidate } from './gemini.js';

export const SPOTIFY_SCOPES = [
  'user-read-private',
  'playlist-read-private',
  'playlist-read-collaborative',
  'playlist-modify-public',
  'playlist-modify-private',
  'user-library-read',
  'user-library-modify',
].join(' ');

export interface SpotifyTrackMatch {
  id: string;
  uri: string;
  name: string;
  artists: string[];
  artistText: string;
  albumName: string;
  albumImage: string | null;
  durationMs: number;
  externalUrl: string;
  previewUrl: string | null;
  isLikelyTvSize: boolean;
  lowConfidence?: boolean;
  inPlaylists: Array<{ playlistId: string; name: string }>;
}

interface RawSpotifyTrack {
  id: string;
  uri: string;
  name: string;
  duration_ms: number;
  preview_url?: string | null;
  external_urls?: { spotify?: string };
  artists?: Array<{ name: string }>;
  album?: {
    name?: string;
    images?: Array<{ url: string; width?: number }>;
  };
}

export function buildSpotifyAuthUrl(state: string): string {
  const url = new URL('https://accounts.spotify.com/authorize');
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('client_id', config.spotify.clientId);
  url.searchParams.set('scope', SPOTIFY_SCOPES);
  url.searchParams.set('redirect_uri', getSpotifyRedirectUri());
  url.searchParams.set('state', state);
  return url.toString();
}

function getBasicAuthHeader(): string {
  const creds = Buffer.from(
    `${config.spotify.clientId}:${config.spotify.clientSecret}`
  ).toString('base64');
  return `Basic ${creds}`;
}

export async function exchangeSpotifyCode(code: string): Promise<{
  accessToken: string;
  refreshToken: string;
  expiresAt: number;
}> {
  const res = await fetch('https://accounts.spotify.com/api/token', {
    method: 'POST',
    headers: {
      Authorization: getBasicAuthHeader(),
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      redirect_uri: getSpotifyRedirectUri(),
    }),
  });

  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new Error(`Error al autenticar con Spotify (${res.status}): ${body.slice(0, 200)}`);
  }

  const data = (await res.json()) as {
    access_token: string;
    refresh_token: string;
    expires_in: number;
  };

  return {
    accessToken: data.access_token,
    refreshToken: data.refresh_token,
    expiresAt: Date.now() + data.expires_in * 1000 - 30_000,
  };
}

export async function ensureFreshAccessToken(session: SessionRecord): Promise<string> {
  if (Date.now() < session.expires_at) {
    return session.access_token;
  }

  const res = await fetch('https://accounts.spotify.com/api/token', {
    method: 'POST',
    headers: {
      Authorization: getBasicAuthHeader(),
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: new URLSearchParams({
      grant_type: 'refresh_token',
      refresh_token: session.refresh_token,
    }),
  });

  if (!res.ok) {
    throw new Error('Tu sesión de Spotify expiró. Por favor vuelve a conectar tu cuenta.');
  }

  const data = (await res.json()) as {
    access_token: string;
    refresh_token?: string;
    expires_in: number;
  };

  const newRefresh = data.refresh_token || session.refresh_token;
  const newExpires = Date.now() + data.expires_in * 1000 - 30_000;
  updateSessionTokens(session.id, data.access_token, newRefresh, newExpires);
  session.access_token = data.access_token;
  session.refresh_token = newRefresh;
  session.expires_at = newExpires;
  return data.access_token;
}

async function spotifyFetch(
  accessToken: string,
  pathOrUrl: string,
  init: RequestInit = {}
): Promise<Response> {
  const url = pathOrUrl.startsWith('http')
    ? pathOrUrl
    : `https://api.spotify.com/v1${pathOrUrl}`;

  const res = await fetch(url, {
    ...init,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      ...(init.body ? { 'Content-Type': 'application/json' } : {}),
      ...(init.headers ?? {}),
    },
  });

  // Handle single 429 retry if Retry-After is short
  if (res.status === 429) {
    const retrySec = Number(res.headers.get('Retry-After') ?? '1');
    if (retrySec <= 5) {
      await new Promise((r) => setTimeout(r, retrySec * 1000));
      return fetch(url, {
        ...init,
        headers: {
          Authorization: `Bearer ${accessToken}`,
          ...(init.body ? { 'Content-Type': 'application/json' } : {}),
          ...(init.headers ?? {}),
        },
      });
    }
  }

  return res;
}

export async function fetchSpotifyProfile(accessToken: string): Promise<{
  id: string;
  displayName: string;
  avatarUrl: string | null;
  product: string | null;
}> {
  const res = await spotifyFetch(accessToken, '/me');
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new Error(`No se pudo obtener tu perfil de Spotify (${res.status}): ${body.slice(0, 180)}`);
  }
  const data = (await res.json()) as {
    id: string;
    display_name?: string;
    product?: string;
    images?: Array<{ url: string }>;
  };

  return {
    id: data.id,
    displayName: data.display_name || data.id,
    avatarUrl: data.images?.[0]?.url ?? null,
    product: data.product ?? null,
  };
}

interface RawPlaylistItem {
  id: string;
  name: string;
  collaborative?: boolean;
  snapshot_id?: string;
  owner?: { id?: string };
  images?: Array<{ url: string }>;
  tracks?: { total?: number };
  items?: { total?: number };
}

interface RawPlaylistTrackEntry {
  track?: RawSpotifyTrack | null;
  item?: RawSpotifyTrack | null;
}

async function fetchPlaylistTracksPage(
  accessToken: string,
  playlistId: string,
  offset: number
): Promise<{ items: RawPlaylistTrackEntry[]; next: string | null }> {
  // Spotify 2026 prefers /items, with graceful fallback to /tracks
  const query = `?limit=100&offset=${offset}`;
  let res = await spotifyFetch(accessToken, `/playlists/${playlistId}/items${query}`);
  if (res.status === 404 || res.status === 400) {
    res = await spotifyFetch(accessToken, `/playlists/${playlistId}/tracks${query}`);
  }
  if (!res.ok) {
    return { items: [], next: null };
  }
  const data = (await res.json()) as {
    items?: RawPlaylistTrackEntry[];
    next?: string | null;
  };
  return { items: data.items ?? [], next: data.next ?? null };
}

export async function syncUserPlaylistsAndTracks(session: SessionRecord): Promise<{
  playlistCount: number;
  trackCount: number;
}> {
  const accessToken = await ensureFreshAccessToken(session);
  const playlists: CachedPlaylist[] = [];
  const allTracks: Array<{ playlistId: string; trackId: string; normKey: string }> = [];

  // 1. Fetch user playlists (paginated up to 100 playlists)
  let nextUrl: string | null = '/me/playlists?limit=50';
  let pages = 0;
  const rawPlaylists: RawPlaylistItem[] = [];

  while (nextUrl && pages < 3) {
    const res = await spotifyFetch(accessToken, nextUrl);
    if (!res.ok) break;
    const data = (await res.json()) as { items?: RawPlaylistItem[]; next?: string | null };
    rawPlaylists.push(...(data.items ?? []));
    nextUrl = data.next ?? null;
    pages += 1;
  }

  for (const pl of rawPlaylists) {
    const isEditable =
      pl.owner?.id === session.spotify_user_id || Boolean(pl.collaborative);
    playlists.push({
      playlist_id: pl.id,
      name: pl.name,
      image_url: pl.images?.[0]?.url ?? null,
      track_count: pl.items?.total ?? pl.tracks?.total ?? 0,
      is_editable: isEditable ? 1 : 0,
      snapshot_id: pl.snapshot_id ?? null,
    });
  }

  // 2. Fetch tracks for each playlist (up to 400 tracks per playlist to stay fast & polite on rate limits)
  for (const pl of playlists) {
    let offset = 0;
    let plPages = 0;
    while (plPages < 4) {
      const page = await fetchPlaylistTracksPage(accessToken, pl.playlist_id, offset);
      for (const entry of page.items) {
        const track = entry.item ?? entry.track;
        if (!track?.id || !track.name) continue;
        const primaryArtist = track.artists?.[0]?.name ?? '';
        allTracks.push({
          playlistId: pl.playlist_id,
          trackId: track.id,
          normKey: normalizeTrackKey(track.name, primaryArtist),
        });
      }
      if (!page.next || page.items.length < 100) break;
      offset += 100;
      plPages += 1;
    }
  }

  // 3. Also sync Liked Songs (always exposed as an editable target at top of list)
  let likedTotal = 0;
  const likedTracks: Array<{ playlistId: string; trackId: string; normKey: string }> = [];
  try {
    let likedOffset = 0;
    let likedPages = 0;

    while (likedPages < 12) {
      const res = await spotifyFetch(accessToken, `/me/tracks?limit=50&offset=${likedOffset}`);
      if (!res.ok) break;
      const data = (await res.json()) as {
        total?: number;
        items?: Array<{ track?: RawSpotifyTrack | null }>;
        next?: string | null;
      };
      likedTotal = data.total ?? likedTotal;
      for (const entry of data.items ?? []) {
        const t = entry.track;
        if (!t?.id || !t.name) continue;
        likedTracks.push({
          playlistId: '__LIKED__',
          trackId: t.id,
          normKey: normalizeTrackKey(t.name, t.artists?.[0]?.name ?? ''),
        });
      }
      if (!data.next || (data.items?.length ?? 0) < 50) break;
      likedOffset += 50;
      likedPages += 1;
    }
  } catch {
    // Graceful skip if library read is unavailable
  }

  playlists.unshift({
    playlist_id: '__LIKED__',
    name: '♥ Canciones que te gustan',
    image_url: null,
    track_count: likedTotal || likedTracks.length,
    is_editable: 1,
    snapshot_id: null,
  });
  allTracks.push(...likedTracks);

  replaceUserPlaylistCache(session.spotify_user_id, playlists, allTracks);
  markSessionSynced(session.id, Date.now());

  return {
    playlistCount: playlists.filter((p) => p.is_editable === 1).length,
    trackCount: new Set(allTracks.map((t) => t.trackId)).size,
  };
}

function scoreTrackCandidate(
  track: RawSpotifyTrack,
  candidate: ExtractedTrackCandidate,
  preferFull: boolean
): number {
  let score = 0;
  const nameLower = track.name.toLowerCase();
  const artistsLower = (track.artists ?? []).map((a) => a.name.toLowerCase()).join(' ');
  const wantTitle = candidate.title.toLowerCase();
  const wantArtist = candidate.artist.toLowerCase();
  const requestedVariant = (candidate.requestedVariant ?? '').toLowerCase();

  if (nameLower === wantTitle) score += 50;
  else if (nameLower.includes(wantTitle) || wantTitle.includes(nameLower)) score += 30;

  if (wantArtist && artistsLower.includes(wantArtist)) score += 35;
  else if (
    wantArtist &&
    wantArtist
      .split(/\s+/)
      .filter((w) => w.length > 2)
      .some((w) => artistsLower.includes(w))
  ) {
    score += 18;
  }

  const unwantedPatterns: Array<{ pattern: RegExp; penalty: number; keyword: string }> = [
    { pattern: /\b(tv\s*size|tv\s*edit|short\s*ver|anime\s*size)\b/i, penalty: 45, keyword: 'tv' },
    { pattern: /\b(slowed|reverb|nightcore|8d|sped\s*up)\b/i, penalty: 50, keyword: 'slowed' },
    { pattern: /\b(karaoke|instrumental|off\s*vocal|music\s*box|lullaby|piano\s*ver)\b/i, penalty: 40, keyword: 'instrumental' },
    { pattern: /\b(cover|tribute|originally\s*performed)\b/i, penalty: 30, keyword: 'cover' },
    { pattern: /\b(live|concert|remix)\b/i, penalty: 15, keyword: 'live' },
  ];

  for (const rule of unwantedPatterns) {
    if (rule.pattern.test(nameLower) && !requestedVariant.includes(rule.keyword)) {
      score -= rule.penalty;
    }
  }

  if (preferFull) {
    if (track.duration_ms >= 145_000) score += 16; // >= 2:25 likely Full
    else if (track.duration_ms > 0 && track.duration_ms <= 105_000) score -= 22; // <= 1:45 likely TV Size
  }

  return score;
}

function hasArtistOverlap(
  raw: RawSpotifyTrack,
  candidate: ExtractedTrackCandidate
): boolean {
  const wantArtist = candidate.artist.trim().toLowerCase();
  if (!wantArtist) return true; // No artist constraint known

  const spotifyArtists = (raw.artists ?? []).map((a) => a.name.toLowerCase()).join(' ');
  const spotifyAlbum = (raw.album?.name ?? '').toLowerCase();
  const haystack = `${spotifyArtists} ${spotifyAlbum}`;

  if (haystack.includes(wantArtist)) return true;

  // Also check tokens from candidate.artist and altSearchQuery (handles Romaji <-> Japanese)
  const stopWords = new Set(['the', 'and', 'feat', 'ft', 'with', 'of', 'cv', 'ver', 'version']);
  const tokens = `${wantArtist} ${(candidate.altSearchQuery ?? '').toLowerCase()}`
    .split(/[^a-z0-9\u3040-\u30ff\u4e00-\u9faf]+/)
    .filter((w) => w.length >= 2 && !stopWords.has(w))
    .filter((w) => !candidate.title.toLowerCase().includes(w));

  if (tokens.length === 0) return true;
  return tokens.some((tok) => haystack.includes(tok));
}

function mapSpotifyTrack(
  userId: string,
  raw: RawSpotifyTrack,
  candidate: ExtractedTrackCandidate
): SpotifyTrackMatch {
  const artists = (raw.artists ?? []).map((a) => a.name);
  const artistText = artists.join(', ');
  const isLikelyTvSize =
    /\b(tv\s*size|tv\s*edit|short\s*ver)\b/i.test(raw.name) ||
    (raw.duration_ms > 0 && raw.duration_ms <= 102_000);
  const lowConfidence = Boolean(candidate.artist.trim()) && !hasArtistOverlap(raw, candidate);

  return {
    id: raw.id,
    uri: raw.uri,
    name: raw.name,
    artists,
    artistText,
    albumName: raw.album?.name ?? '',
    albumImage: raw.album?.images?.[1]?.url ?? raw.album?.images?.[0]?.url ?? null,
    durationMs: raw.duration_ms,
    externalUrl: raw.external_urls?.spotify ?? `https://open.spotify.com/track/${raw.id}`,
    previewUrl: raw.preview_url ?? null,
    isLikelyTvSize,
    lowConfidence,
    inPlaylists: findPlaylistsContainingTrack(userId, raw.id, raw.name, artists[0] ?? ''),
  };
}

export async function searchSpotifyForCandidate(
  session: SessionRecord,
  candidate: ExtractedTrackCandidate,
  preferFull = true
): Promise<SpotifyTrackMatch[]> {
  const accessToken = await ensureFreshAccessToken(session);

  const runSearch = async (q: string): Promise<RawSpotifyTrack[]> => {
    const params = new URLSearchParams({
      q: q.slice(0, 140),
      type: 'track',
      limit: '10',
    });
    const res = await spotifyFetch(accessToken, `/search?${params.toString()}`);
    if (!res.ok) return [];
    const data = (await res.json()) as { tracks?: { items?: RawSpotifyTrack[] } };
    return data.tracks?.items ?? [];
  };

  let rawTracks = await runSearch(candidate.searchQuery);
  if (candidate.altSearchQuery && candidate.altSearchQuery !== candidate.searchQuery) {
    const altTracks = await runSearch(candidate.altSearchQuery);
    const seen = new Set(rawTracks.map((t) => t.id));
    for (const t of altTracks) {
      if (!seen.has(t.id)) {
        rawTracks.push(t);
        seen.add(t.id);
      }
    }
  }
  if (rawTracks.length === 0 && candidate.title) {
    rawTracks = await runSearch(candidate.title);
  }

  const ranked = [...rawTracks]
    .sort(
      (a, b) =>
        scoreTrackCandidate(b, candidate, preferFull) -
        scoreTrackCandidate(a, candidate, preferFull)
    )
    .slice(0, 6);

  return ranked.map((raw) => mapSpotifyTrack(session.spotify_user_id, raw, candidate));
}

export async function addTracksToSpotifyPlaylist(
  session: SessionRecord,
  playlistId: string,
  uris: string[]
): Promise<void> {
  if (uris.length === 0) return;
  const accessToken = await ensureFreshAccessToken(session);

  // Special case: Liked Songs ("Canciones que te gustan")
  if (playlistId === '__LIKED__') {
    for (let i = 0; i < uris.length; i += 40) {
      const chunk = uris.slice(i, i + 40);
      const query = new URLSearchParams({ uris: chunk.join(',') });
      let res = await spotifyFetch(accessToken, `/me/library?${query.toString()}`, {
        method: 'PUT',
      });
      if (res.status === 404 || res.status === 400) {
        const ids = chunk.map((u) => u.replace(/^spotify:track:/, ''));
        res = await spotifyFetch(accessToken, '/me/tracks', {
          method: 'PUT',
          body: JSON.stringify({ ids }),
        });
      }
      if (!res.ok) {
        const body = await res.text().catch(() => '');
        if (res.status === 403) {
          throw new Error(
            'Falta permiso de escritura en tu biblioteca. Cierra sesión y vuelve a conectar Spotify para habilitar "Canciones que te gustan".'
          );
        }
        throw new Error(`No se pudo guardar en Me Gusta (${res.status}): ${body.slice(0, 200)}`);
      }
    }
    return;
  }

  // Regular playlists: Spotify accepts up to 100 URIs per request
  for (let i = 0; i < uris.length; i += 100) {
    const chunk = uris.slice(i, i + 100);
    // 2026 standard endpoint /items with fallback to /tracks
    let res = await spotifyFetch(accessToken, `/playlists/${playlistId}/items`, {
      method: 'POST',
      body: JSON.stringify({ uris: chunk }),
    });
    if (res.status === 404 || res.status === 400) {
      res = await spotifyFetch(accessToken, `/playlists/${playlistId}/tracks`, {
        method: 'POST',
        body: JSON.stringify({ uris: chunk }),
      });
    }
    if (!res.ok) {
      const body = await res.text().catch(() => '');
      throw new Error(`No se pudo agregar a Spotify (${res.status}): ${body.slice(0, 200)}`);
    }
  }
}
