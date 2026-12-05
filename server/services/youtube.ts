import { config } from '../config.js';

export interface ParsedYoutubeUrl {
  kind: 'video' | 'playlist';
  videoId?: string;
  playlistId?: string;
  isRadioMix?: boolean;
  canonicalUrl: string;
}

export interface YoutubeVideoDetails {
  videoId: string;
  title: string;
  channelTitle: string;
  description: string;
  durationSeconds: number;
  thumbnailUrl: string | null;
  tags: string[];
  topComments: string[];
  looksLikeCompilation: boolean;
}

export interface YoutubePlaylistDetails {
  playlistId: string;
  title: string;
  channelTitle: string;
  thumbnailUrl: string | null;
  totalResults: number;
  nextPageToken: string | null;
  items: Array<{
    videoId: string;
    title: string;
    channelTitle: string;
    thumbnailUrl: string | null;
  }>;
}

export function parseYoutubeUrl(rawInput: string): ParsedYoutubeUrl | null {
  const trimmed = rawInput.trim();
  if (!trimmed) return null;

  let url: URL;
  try {
    url = new URL(trimmed.startsWith('http') ? trimmed : `https://${trimmed}`);
  } catch {
    return null;
  }

  const host = url.hostname.replace(/^www\./, '').toLowerCase();
  const isYoutubeHost =
    host === 'youtube.com' ||
    host === 'm.youtube.com' ||
    host === 'music.youtube.com' ||
    host === 'youtu.be';

  if (!isYoutubeHost) return null;

  const listParam = url.searchParams.get('list')?.trim();
  const vParam = url.searchParams.get('v')?.trim();
  const isRadioMix = Boolean(listParam && /^RD/i.test(listParam));
  const isRealPlaylist = Boolean(listParam && !isRadioMix);

  // Explicit playlist page: /playlist?list=...
  if (url.pathname === '/playlist' && listParam) {
    return {
      kind: 'playlist',
      playlistId: listParam,
      isRadioMix,
      canonicalUrl: `https://www.youtube.com/playlist?list=${listParam}`,
    };
  }

  // Video URL opened inside a real saved playlist/album (watch?v=...&list=PL... or OLAK...)
  if (isRealPlaylist && listParam && (vParam || host === 'youtu.be')) {
    return {
      kind: 'playlist',
      videoId: vParam,
      playlistId: listParam,
      isRadioMix: false,
      canonicalUrl: `https://www.youtube.com/playlist?list=${listParam}`,
    };
  }

  // Short link: youtu.be/<id>
  if (host === 'youtu.be') {
    const id = url.pathname.split('/').filter(Boolean)[0];
    if (id) {
      return {
        kind: 'video',
        videoId: id,
        playlistId: listParam,
        isRadioMix,
        canonicalUrl: `https://www.youtube.com/watch?v=${id}`,
      };
    }
  }

  // Standard watch URL
  if (vParam) {
    return {
      kind: 'video',
      videoId: vParam,
      playlistId: listParam,
      isRadioMix,
      canonicalUrl: `https://www.youtube.com/watch?v=${vParam}`,
    };
  }

  // Shorts or Embed URL: /shorts/<id> or /embed/<id>
  const parts = url.pathname.split('/').filter(Boolean);
  if ((parts[0] === 'shorts' || parts[0] === 'embed' || parts[0] === 'live') && parts[1]) {
    return {
      kind: 'video',
      videoId: parts[1],
      canonicalUrl: `https://www.youtube.com/watch?v=${parts[1]}`,
    };
  }

  return null;
}

export function parseIsoDuration(iso: string | undefined): number {
  if (!iso) return 0;
  const match = iso.match(/PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/);
  if (!match) return 0;
  const hours = Number(match[1] ?? 0);
  const minutes = Number(match[2] ?? 0);
  const seconds = Number(match[3] ?? 0);
  return hours * 3600 + minutes * 60 + seconds;
}

function countTimestamps(text: string): number {
  const matches = text.match(/(?:^|\s|\()(?:\d{1,2}:)?\d{1,2}:\d{2}(?:\)|\s|$|-)/gm);
  return matches ? matches.length : 0;
}

function detectCompilationSignals(title: string, description: string, durationSeconds: number): boolean {
  if (countTimestamps(description) >= 3) return true;
  if (durationSeconds >= 420) return true; // 7+ minutes
  const lower = title.toLowerCase();
  return /\b(mix|compilation|recopilatorio|openings|endings|op\s*&\s*ed|ost|full\s+album|medley|top\s+\d+|best\s+of|playlist|hour|minutos|songs)\b/i.test(
    lower
  );
}

async function ytFetch<T>(endpoint: string, params: Record<string, string>): Promise<T> {
  if (!config.youtubeApiKey) {
    throw new Error('Falta configurar YOUTUBE_API_KEY en el servidor.');
  }
  const url = new URL(`https://www.googleapis.com/youtube/v3/${endpoint}`);
  for (const [k, v] of Object.entries(params)) {
    url.searchParams.set(k, v);
  }
  url.searchParams.set('key', config.youtubeApiKey);

  const res = await fetch(url);
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new Error(`YouTube API error (${res.status}): ${body.slice(0, 220)}`);
  }
  return (await res.json()) as T;
}

interface YtVideosResponse {
  items?: Array<{
    id: string;
    snippet?: {
      title?: string;
      channelTitle?: string;
      description?: string;
      tags?: string[];
      thumbnails?: {
        high?: { url: string };
        medium?: { url: string };
        default?: { url: string };
      };
    };
    contentDetails?: {
      duration?: string;
    };
  }>;
}

interface YtCommentsResponse {
  items?: Array<{
    snippet?: {
      topLevelComment?: {
        snippet?: {
          textOriginal?: string;
          likeCount?: number;
        };
      };
    };
  }>;
}

export async function fetchYoutubeVideoDetails(
  videoId: string,
  forceFetchComments = false
): Promise<YoutubeVideoDetails> {
  const data = await ytFetch<YtVideosResponse>('videos', {
    part: 'snippet,contentDetails',
    id: videoId,
  });

  const item = data.items?.[0];
  if (!item?.snippet) {
    throw new Error('No se encontró ese video en YouTube (puede ser privado o inexistente).');
  }

  const title = item.snippet.title ?? 'Sin título';
  const channelTitle = item.snippet.channelTitle ?? '';
  const description = item.snippet.description ?? '';
  const durationSeconds = parseIsoDuration(item.contentDetails?.duration);
  const thumbnailUrl =
    item.snippet.thumbnails?.high?.url ??
    item.snippet.thumbnails?.medium?.url ??
    item.snippet.thumbnails?.default?.url ??
    null;

  const looksLikeCompilation = detectCompilationSignals(title, description, durationSeconds);

  let topComments: string[] = [];
  // Fetch top comments if it looks like a compilation OR has a vague title (e.g., AMV/edit/anime OP)
  const shouldFetchComments =
    forceFetchComments ||
    looksLikeCompilation ||
    countTimestamps(description) < 2;

  if (shouldFetchComments) {
    try {
      const commentsRes = await ytFetch<YtCommentsResponse>('commentThreads', {
        part: 'snippet',
        videoId,
        order: 'relevance',
        maxResults: '12',
        textFormat: 'plainText',
      });
      topComments = (commentsRes.items ?? [])
        .map((c) => c.snippet?.topLevelComment?.snippet?.textOriginal?.trim() ?? '')
        .filter((txt) => txt.length > 0)
        // Prioritize comments containing timestamps or song lists
        .sort((a, b) => countTimestamps(b) - countTimestamps(a))
        .slice(0, 6)
        .map((txt) => txt.slice(0, 2800));
    } catch {
      // Comments might be disabled on the video; fail gracefully
      topComments = [];
    }
  }

  return {
    videoId,
    title,
    channelTitle,
    description: description.slice(0, 8000),
    durationSeconds,
    thumbnailUrl,
    tags: (item.snippet.tags ?? []).slice(0, 20),
    topComments,
    looksLikeCompilation:
      looksLikeCompilation || topComments.some((c) => countTimestamps(c) >= 3),
  };
}

interface YtPlaylistResponse {
  items?: Array<{
    snippet?: {
      title?: string;
      channelTitle?: string;
      thumbnails?: {
        high?: { url: string };
        medium?: { url: string };
      };
    };
  }>;
}

interface YtPlaylistItemsResponse {
  nextPageToken?: string;
  pageInfo?: { totalResults?: number };
  items?: Array<{
    snippet?: {
      title?: string;
      videoOwnerChannelTitle?: string;
      channelTitle?: string;
      resourceId?: { videoId?: string };
      thumbnails?: {
        medium?: { url: string };
        default?: { url: string };
      };
    };
  }>;
}

export async function fetchYoutubePlaylistDetails(
  playlistId: string,
  maxItems = 20,
  pageToken?: string
): Promise<YoutubePlaylistDetails> {
  const listParams: Record<string, string> = {
    part: 'snippet',
    playlistId,
    maxResults: String(Math.min(maxItems, 50)),
  };
  if (pageToken) listParams.pageToken = pageToken;

  const [meta, listData] = await Promise.all([
    ytFetch<YtPlaylistResponse>('playlists', {
      part: 'snippet',
      id: playlistId,
    }),
    ytFetch<YtPlaylistItemsResponse>('playlistItems', listParams),
  ]);

  const plSnippet = meta.items?.[0]?.snippet;
  if (!plSnippet) {
    throw new Error('No se pudo leer la playlist de YouTube (asegúrate de que sea pública o no listada).');
  }

  const items = (listData.items ?? [])
    .map((entry) => {
      const s = entry.snippet;
      const vid = s?.resourceId?.videoId;
      const title = s?.title ?? '';
      if (!vid || !title || title === 'Deleted video' || title === 'Private video') {
        return null;
      }
      return {
        videoId: vid,
        title,
        channelTitle: s?.videoOwnerChannelTitle ?? s?.channelTitle ?? '',
        thumbnailUrl: s?.thumbnails?.medium?.url ?? s?.thumbnails?.default?.url ?? null,
      };
    })
    .filter((x): x is NonNullable<typeof x> => x !== null);

  return {
    playlistId,
    title: plSnippet.title ?? 'Playlist de YouTube',
    channelTitle: plSnippet.channelTitle ?? '',
    thumbnailUrl: plSnippet.thumbnails?.high?.url ?? plSnippet.thumbnails?.medium?.url ?? null,
    totalResults: listData.pageInfo?.totalResults ?? items.length,
    nextPageToken: listData.nextPageToken ?? null,
    items,
  };
}
