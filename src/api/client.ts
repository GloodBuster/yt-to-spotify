import type {
  AuthStatusResponse,
  HistoryEntry,
  ResolveResponse,
  UserPlaylist,
} from '@/types';

async function apiJson<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    credentials: 'include',
    ...init,
    headers: {
      ...(init?.body ? { 'Content-Type': 'application/json' } : {}),
      ...(init?.headers ?? {}),
    },
  });

  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) {
    throw new Error(data.error || `Error del servidor (${res.status})`);
  }
  return data;
}

export function fetchAuthStatus(): Promise<AuthStatusResponse> {
  return apiJson<AuthStatusResponse>('/api/auth/status');
}

export function logoutSpotify(): Promise<{ ok: boolean }> {
  return apiJson<{ ok: boolean }>('/api/auth/logout', { method: 'POST' });
}

export function fetchPlaylists(): Promise<{
  playlists: UserPlaylist[];
  cachedTracks: number;
  lastSyncedAt: number | null;
}> {
  return apiJson('/api/playlists');
}

export function syncPlaylists(): Promise<{
  ok: boolean;
  playlistCount: number;
  trackCount: number;
  lastSyncedAt: number;
  playlists: UserPlaylist[];
}> {
  return apiJson('/api/playlists/sync', { method: 'POST' });
}

export function resolveYoutube(payload: {
  url?: string;
  manualTracklist?: string;
  forceMode?: 'single' | 'compilation';
  preferFull?: boolean;
  pageToken?: string;
}): Promise<ResolveResponse> {
  return apiJson<ResolveResponse>('/api/resolve', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function addTracksToPlaylist(
  playlistId: string,
  tracks: Array<{ id: string; uri: string; name: string; artist: string }>
): Promise<{ ok: boolean; addedCount: number; playlistId: string }> {
  return apiJson(`/api/playlists/${encodeURIComponent(playlistId)}/add`, {
    method: 'POST',
    body: JSON.stringify({ tracks }),
  });
}

export function fetchHistory(): Promise<{ history: HistoryEntry[] }> {
  return apiJson<{ history: HistoryEntry[] }>('/api/history');
}
