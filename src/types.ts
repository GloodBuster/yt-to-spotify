export interface AuthStatusResponse {
  authenticated: boolean;
  hubUrl: string;
  missingKeys: string[];
  user: {
    id: string;
    displayName: string;
    avatarUrl: string | null;
    product: string | null;
    lastSyncedAt: number | null;
    playlistCount: number;
    cachedTracks: number;
  } | null;
}

export interface UserPlaylist {
  id: string;
  name: string;
  imageUrl: string | null;
  trackCount: number;
}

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

export interface ExtractedTrackCandidate {
  title: string;
  artist: string;
  searchQuery: string;
  timestamp?: string;
  sourceLabel?: string;
  requestedVariant?: string | null;
}

export interface ResolvedTrackEntry {
  index: number;
  extracted: ExtractedTrackCandidate;
  bestMatch: SpotifyTrackMatch | null;
  alternatives: SpotifyTrackMatch[];
}

export interface ResolveResponse {
  mode: 'single' | 'compilation' | 'playlist';
  source: {
    kind: string;
    url: string | null;
    videoId?: string;
    title: string;
    channelTitle: string;
    durationSeconds?: number;
    thumbnailUrl: string | null;
    sourceNote: string;
    looksLikeCompilation?: boolean;
    noTracklistFound?: boolean;
    totalResults?: number;
    nextPageToken?: string | null;
  };
  items: ResolvedTrackEntry[];
}

export interface HistoryEntry {
  id: number;
  url: string;
  kind: string;
  source_title: string;
  thumbnail_url: string | null;
  matched_count: number;
  summary: string;
  created_at: number;
}

export function formatDuration(ms: number): string {
  if (!ms || ms <= 0) return '--:--';
  const totalSec = Math.floor(ms / 1000);
  const min = Math.floor(totalSec / 60);
  const sec = totalSec % 60;
  return `${min}:${sec.toString().padStart(2, '0')}`;
}
