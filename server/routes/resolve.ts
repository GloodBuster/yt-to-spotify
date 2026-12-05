import { Hono } from 'hono';
import { addHistoryEntry, getUserHistory } from '../db.js';
import { getActiveSession } from '../session.js';
import {
  analyzeYoutubeVideoWithGemini,
  cleanYoutubePlaylistTitlesWithGemini,
  parseManualTracklistWithGemini,
  type ExtractedTrackCandidate,
} from '../services/gemini.js';
import {
  searchSpotifyForCandidate,
  type SpotifyTrackMatch,
} from '../services/spotify.js';
import {
  fetchYoutubePlaylistDetails,
  fetchYoutubeVideoDetails,
  parseYoutubeUrl,
} from '../services/youtube.js';

export const resolveRoutes = new Hono();

export interface ResolvedTrackEntry {
  index: number;
  extracted: ExtractedTrackCandidate;
  bestMatch: SpotifyTrackMatch | null;
  alternatives: SpotifyTrackMatch[];
}

async function resolveCandidatesInBatches(
  session: NonNullable<ReturnType<typeof getActiveSession>>,
  candidates: ExtractedTrackCandidate[],
  preferFull: boolean
): Promise<ResolvedTrackEntry[]> {
  const results: ResolvedTrackEntry[] = [];
  const concurrency = 4;

  for (let i = 0; i < candidates.length; i += concurrency) {
    const chunk = candidates.slice(i, i + concurrency);
    const resolvedChunk = await Promise.all(
      chunk.map(async (candidate, offset) => {
        const matches = await searchSpotifyForCandidate(session, candidate, preferFull);
        return {
          index: i + offset,
          extracted: candidate,
          bestMatch: matches[0] ?? null,
          alternatives: matches.slice(1),
        };
      })
    );
    results.push(...resolvedChunk);
  }

  return results;
}

resolveRoutes.post('/resolve', async (c) => {
  const session = getActiveSession(c);
  if (!session) {
    return c.json({ error: 'Conecta tu cuenta de Spotify primero para buscar y detectar duplicados.' }, 401);
  }

  const body = (await c.req.json().catch(() => null)) as {
    url?: string;
    manualTracklist?: string;
    forceMode?: 'single' | 'compilation';
    preferFull?: boolean;
    pageToken?: string;
  } | null;

  const rawUrl = body?.url?.trim() ?? '';
  const manualTracklist = body?.manualTracklist?.trim() ?? '';
  const preferFull = body?.preferFull !== false;

  if (!rawUrl && !manualTracklist) {
    return c.json({ error: 'Pega un enlace de YouTube o un tracklist manual.' }, 400);
  }

  try {
    // 1. Manual tracklist mode (optionally attached to a URL for reference)
    if (manualTracklist) {
      const candidates = await parseManualTracklistWithGemini(manualTracklist);
      if (candidates.length === 0) {
        return c.json({ error: 'No se pudieron detectar canciones en el texto pegado.' }, 400);
      }

      const items = await resolveCandidatesInBatches(session, candidates, preferFull);
      const matchedCount = items.filter((i) => i.bestMatch !== null).length;

      addHistoryEntry(session.spotify_user_id, {
        url: rawUrl || 'manual://tracklist',
        kind: 'manual',
        source_title: `Tracklist manual (${items.length} temas)`,
        thumbnail_url: null,
        matched_count: matchedCount,
        summary: `${matchedCount}/${items.length} encontradas en Spotify`,
      });

      return c.json({
        mode: items.length > 1 ? 'compilation' : 'single',
        source: {
          kind: 'manual',
          url: rawUrl || null,
          title: `Tracklist manual (${items.length} canciones)`,
          channelTitle: 'Entrada manual',
          thumbnailUrl: null,
          sourceNote: 'Extraído del tracklist pegado con Gemini Flash',
        },
        items,
      });
    }

    // 2. Parse YouTube URL
    const parsed = parseYoutubeUrl(rawUrl);
    if (!parsed) {
      return c.json(
        {
          error:
            'El enlace no parece ser de YouTube válido (acepta youtube.com, youtu.be, music.youtube.com, Shorts o Playlists).',
        },
        400
      );
    }

    // 3. YouTube Playlist URL (real saved playlists PL... / albums OLAK..., not dynamic RD mixes)
    if (parsed.kind === 'playlist' && parsed.playlistId && !parsed.isRadioMix) {
      const playlist = await fetchYoutubePlaylistDetails(
        parsed.playlistId,
        20,
        body?.pageToken?.trim() || undefined
      );
      if (playlist.items.length === 0) {
        return c.json({ error: 'La playlist de YouTube está vacía o sus videos son privados.' }, 400);
      }

      const candidates = await cleanYoutubePlaylistTitlesWithGemini(playlist.items);
      const items = await resolveCandidatesInBatches(session, candidates, preferFull);
      const matchedCount = items.filter((i) => i.bestMatch !== null).length;

      if (!body?.pageToken) {
        addHistoryEntry(session.spotify_user_id, {
          url: parsed.canonicalUrl,
          kind: 'playlist',
          source_title: playlist.title,
          thumbnail_url: playlist.thumbnailUrl,
          matched_count: matchedCount,
          summary: `Playlist YT · ${matchedCount}/${items.length} en Spotify`,
        });
      }

      return c.json({
        mode: 'playlist',
        source: {
          kind: 'playlist',
          url: parsed.canonicalUrl,
          title: playlist.title,
          channelTitle: playlist.channelTitle,
          thumbnailUrl: playlist.thumbnailUrl,
          totalResults: playlist.totalResults,
          nextPageToken: playlist.nextPageToken,
          sourceNote:
            playlist.totalResults > items.length
              ? `Playlist YT · lote de ${items.length} (total ${playlist.totalResults})`
              : `Playlist YT · ${items.length} videos`,
        },
        items,
      });
    }

    // 4. YouTube Video URL (single song OR compilation)
    if (!parsed.videoId) {
      if (parsed.isRadioMix) {
        return c.json(
          {
            error:
              'Ese enlace es un Mix/Radio automático de YouTube (list=RD...) que YouTube no expone por API. Usa una playlist real guardada (list=PL...) o un video recopilatorio.',
          },
          400
        );
      }
      return c.json({ error: 'No se pudo leer el ID del video de YouTube.' }, 400);
    }

    const video = await fetchYoutubeVideoDetails(
      parsed.videoId,
      body?.forceMode === 'compilation'
    );
    const extraction = await analyzeYoutubeVideoWithGemini(video, body?.forceMode);
    const items = await resolveCandidatesInBatches(session, extraction.tracks, preferFull);
    const matchedCount = items.filter((i) => i.bestMatch !== null).length;

    const firstBest = items[0]?.bestMatch;
    const summary = extraction.noTracklistFound
      ? 'Recopilatorio sin tracklist en texto'
      : extraction.mode === 'single'
        ? firstBest
          ? `${firstBest.name} — ${firstBest.artistText}`
          : 'Sin resultado exacto en Spotify'
        : `Recopilatorio · ${matchedCount}/${items.length} en Spotify`;

    addHistoryEntry(session.spotify_user_id, {
      url: parsed.canonicalUrl,
      kind: extraction.mode,
      source_title: video.title,
      thumbnail_url: video.thumbnailUrl,
      matched_count: matchedCount,
      summary,
    });

    return c.json({
      mode: extraction.mode,
      source: {
        kind: extraction.mode,
        url: parsed.canonicalUrl,
        videoId: video.videoId,
        title: video.title,
        channelTitle: video.channelTitle,
        durationSeconds: video.durationSeconds,
        thumbnailUrl: video.thumbnailUrl,
        noTracklistFound: Boolean(extraction.noTracklistFound),
        sourceNote: parsed.isRadioMix
          ? `${extraction.sourceNote} · (Mix RD)`
          : extraction.sourceNote,
        looksLikeCompilation: video.looksLikeCompilation,
      },
      items,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Error analizando el enlace.';
    console.error('[resolve] Error:', err);
    return c.json({ error: message }, 500);
  }
});

resolveRoutes.get('/history', (c) => {
  const session = getActiveSession(c);
  if (!session) {
    return c.json({ history: [] });
  }
  return c.json({ history: getUserHistory(session.spotify_user_id) });
});
