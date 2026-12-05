import { config } from '../config.js';
import type { YoutubeVideoDetails } from './youtube.js';

export interface ExtractedTrackCandidate {
  title: string;
  artist: string;
  searchQuery: string;
  altSearchQuery?: string;
  timestamp?: string;
  sourceLabel?: string;
  requestedVariant?: string | null;
}

export interface GeminiExtractionResult {
  mode: 'single' | 'compilation';
  sourceNote: string;
  noTracklistFound?: boolean;
  tracks: ExtractedTrackCandidate[];
}

async function callGeminiJson<T>(prompt: string): Promise<T | null> {
  if (!config.gemini.apiKey) return null;

  const modelsToTry = Array.from(
    new Set([
      config.gemini.model,
      'gemini-3.5-flash-lite',
      'gemini-3.5-flash',
      'gemini-flash-lite-latest',
      'gemini-flash-latest',
    ])
  );

  for (const model of modelsToTry) {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
      model
    )}:generateContent?key=${encodeURIComponent(config.gemini.apiKey)}`;

    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        generationConfig: {
          temperature: 0.15,
          responseMimeType: 'application/json',
        },
      }),
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      console.warn(`[gemini:${model}] API error ${res.status}: ${errText.slice(0, 200)}`);
      if (res.status === 404 || res.status === 503 || res.status === 429) continue;
      return null;
    }

    const data = (await res.json()) as {
      candidates?: Array<{
        content?: { parts?: Array<{ text?: string }> };
      }>;
    };

    const rawText = data.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!rawText) return null;

    try {
      return JSON.parse(rawText) as T;
    } catch {
      const stripped = rawText.replace(/^```json\s*/i, '').replace(/```\s*$/, '').trim();
      try {
        return JSON.parse(stripped) as T;
      } catch {
        return null;
      }
    }
  }

  return null;
}

function fallbackCleanTitle(rawTitle: string, channelTitle: string): ExtractedTrackCandidate {
  const cleaned = rawTitle
    .replace(/\[.*?\]/g, ' ')
    .replace(/\((?:official\s*(?:music\s*)?video|lyrics?|audio|hd|4k|mv|visualizer|full(?:\s*ver(?:sion)?)?|sub\s*español|amv)\)/gi, ' ')
    .replace(/\b(?:official\s*(?:music\s*)?video|official\s*audio|lyrics?|hd|4k|60fps|mv)\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  const split = cleaned.split(/\s[-–—|]\s/);
  if (split.length >= 2) {
    const artist = split[0].trim();
    const title = split.slice(1).join(' - ').trim();
    return {
      title,
      artist,
      searchQuery: `${title} ${artist}`.trim(),
      requestedVariant: null,
    };
  }

  const fallbackArtist = channelTitle.replace(/\s*-\s*Topic$/i, '').replace(/VEVO$/i, '').trim();
  return {
    title: cleaned || rawTitle,
    artist: fallbackArtist,
    searchQuery: `${cleaned || rawTitle} ${fallbackArtist}`.trim(),
    requestedVariant: null,
  };
}

function fallbackExtractTimestamps(text: string): ExtractedTrackCandidate[] {
  const lines = text.split(/\r?\n/);
  const out: ExtractedTrackCandidate[] = [];
  const regex = /^(?:\d+[\).\s-]+)?(?:\[|\()?((?:\d{1,2}:)?\d{1,2}:\d{2})(?:\]|\))?\s*[-–—:|]?\s*(.+)$/;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    const m = line.match(regex);
    if (!m) continue;
    const timestamp = m[1];
    const rest = m[2].trim();
    if (rest.length < 3) continue;
    const cleaned = fallbackCleanTitle(rest, '');
    out.push({
      ...cleaned,
      timestamp,
      sourceLabel: rest,
    });
    if (out.length >= 40) break;
  }
  return out;
}

export async function analyzeYoutubeVideoWithGemini(
  video: YoutubeVideoDetails,
  forceMode?: 'single' | 'compilation'
): Promise<GeminiExtractionResult> {
  const commentsBlock =
    video.topComments.length > 0
      ? video.topComments.map((c, idx) => `--- Comentario ${idx + 1} ---\n${c}`).join('\n')
      : '(sin comentarios relevantes)';

  const modeInstruction =
    forceMode === 'single'
      ? 'El usuario indicó explícitamente que es UNA SOLA CANCIÓN (mode = "single"). Devuelve exactamente 1 elemento.'
      : forceMode === 'compilation'
        ? 'El usuario indicó que es un RECOPILATORIO / MIX (mode = "compilation"). Extrae todas las canciones distintas que aparezcan en descripción o comentarios (hasta 35).'
        : 'Decide si el video es una sola canción ("single") o un recopilatorio/mix/álbum con múltiples canciones ("compilation") usando título, duración, descripción y comentarios.';

  const prompt = `Eres un experto en identificación musical para búsquedas en Spotify (cualquier género: rock, pop, electrónica, rap, OST de videojuegos, J-Rock, openings/endings de anime, etc.).

Analiza la siguiente metadata de un video de YouTube y extrae la canción o lista de canciones reales tal como aparecen en Spotify.
${modeInstruction}

Reglas estrictas:
1. Limpia todo el ruido de YouTube ([Official Video], 4K, Lyrics, AMV, Sub Español, Full, HD, etc.).
2. Si el título o tracklist referencia un anime/juego (ej. "Jujutsu Kaisen OP 3" o "Naruto Shippuden Opening 16") sin escribir el nombre real de la canción, traduce a la canción real + artista original (ej. title: "Ao no Sumika", artist: "Tatsuya Kitani").
3. Para "searchQuery", construye la mejor consulta limpia para Spotify (ej. "Ao no Sumika Tatsuya Kitani" o "パパパ 斉藤朱夏"). Si la canción es japonesa/coreana/no-latina, pon también "altSearchQuery" en la escritura alternativa (Romaji/inglés si searchQuery está en japonés, o japonés original si searchQuery está en Romaji — ej. searchQuery: "パパパ 斉藤朱夏", altSearchQuery: "Papapa Shuka Saito"). No incluyas "TV Size" a menos que el video pida explícitamente una variante especial (Acoustic, Live, Cover, Remix -> ponlo en "requestedVariant", de lo contrario null).
4. En recopilatorios, revisa tanto la descripción como los comentarios buscando listas reales con timestamps. Si es claramente un recopilatorio/top/mix pero NO existe una lista de canciones real (solo comentarios sueltos opinando sobre 1 canción), NO devuelvas esa canción al azar como si fuera todo el video: devuelve "mode": "compilation", "noTracklistFound": true, "tracks": [] y "sourceNote": "Recopilatorio sin tracklist en descripción ni comentarios".
5. Mantén "sourceNote" siempre breve (máximo 55 caracteres).
6. Responde ÚNICAMENTE con un objeto JSON válido con este formato exacto:
{
  "mode": "single" | "compilation",
  "noTracklistFound": false,
  "sourceNote": "Nota breve (<= 55 chars, ej. 'Título oficial', 'Tracklist en descripción')",
  "tracks": [
    {
      "title": "Nombre real de la canción",
      "artist": "Artista principal",
      "searchQuery": "Consulta limpia para Spotify",
      "altSearchQuery": "Consulta alternativa en Romaji/japonés/inglés (opcional)",
      "timestamp": "00:00 (opcional, solo si aplica)",
      "sourceLabel": "Texto original de anime/referencia si ayuda al usuario (opcional)",
      "requestedVariant": null
    }
  ]
}

Datos del video:
- Título: ${video.title}
- Canal: ${video.channelTitle}
- Duración (segundos): ${video.durationSeconds}
- Tags: ${video.tags.join(', ') || '(ninguno)'}
- Descripción:
${video.description || '(vacía)'}

- Comentarios destacados:
${commentsBlock}`;

  const parsed = await callGeminiJson<GeminiExtractionResult>(prompt);

  if (parsed && parsed.noTracklistFound) {
    return {
      mode: 'compilation',
      noTracklistFound: true,
      sourceNote: (parsed.sourceNote || 'Recopilatorio sin tracklist en texto').slice(0, 70),
      tracks: [],
    };
  }

  if (parsed && Array.isArray(parsed.tracks) && parsed.tracks.length > 0) {
    const cleanTracks = parsed.tracks
      .filter((t) => t && typeof t.title === 'string' && t.title.trim().length > 0)
      .slice(0, 35)
      .map((t) => ({
        title: t.title.trim(),
        artist: (t.artist ?? '').trim(),
        searchQuery: (t.searchQuery || `${t.title} ${t.artist ?? ''}`).trim(),
        altSearchQuery: t.altSearchQuery ? String(t.altSearchQuery).trim() : undefined,
        timestamp: t.timestamp ? String(t.timestamp).trim() : undefined,
        sourceLabel: t.sourceLabel ? String(t.sourceLabel).trim() : undefined,
        requestedVariant: t.requestedVariant ? String(t.requestedVariant).trim() : null,
      }));

    if (cleanTracks.length > 0) {
      return {
        mode:
          forceMode ??
          (parsed.mode === 'compilation' || cleanTracks.length > 1 ? 'compilation' : 'single'),
        sourceNote: (parsed.sourceNote || 'Identificado con Gemini').slice(0, 70),
        tracks: cleanTracks,
      };
    }
  }

  // Deterministic fallback if Gemini unavailable
  if (forceMode === 'compilation' || video.looksLikeCompilation) {
    const fromDesc = fallbackExtractTimestamps(video.description);
    const fromComments = video.topComments.flatMap((c) => fallbackExtractTimestamps(c));
    const best = fromDesc.length >= fromComments.length ? fromDesc : fromComments;
    if (best.length >= 2) {
      return {
        mode: 'compilation',
        sourceNote: 'Timestamps extraídos automáticamente',
        tracks: best.slice(0, 35),
      };
    }
    if (video.durationSeconds >= 600) {
      return {
        mode: 'compilation',
        noTracklistFound: true,
        sourceNote: 'Recopilatorio sin tracklist en texto',
        tracks: [],
      };
    }
  }

  return {
    mode: 'single',
    sourceNote: 'Identificado desde título del video (modo respaldo)',
    tracks: [fallbackCleanTitle(video.title, video.channelTitle)],
  };
}

export async function parseManualTracklistWithGemini(
  rawText: string
): Promise<ExtractedTrackCandidate[]> {
  const trimmed = rawText.trim().slice(0, 10000);
  if (!trimmed) return [];

  const prompt = `Extrae la lista de canciones reales para buscar en Spotify a partir del siguiente texto pegado por el usuario (puede tener timestamps, nombres de anime/juegos, numeración o líneas desordenadas).

Reglas:
- Si menciona un anime/juego (ej. "Attack on Titan OP 1"), pon el título real y artista original ("Guren no Yumiya", "Linked Horizon").
- Máximo 35 canciones, sin duplicados.
- Responde SOLO con JSON válido:
{
  "tracks": [
    {
      "title": "Nombre real de la canción",
      "artist": "Artista principal",
      "searchQuery": "Consulta limpia para Spotify",
      "timestamp": "00:00 (opcional)",
      "sourceLabel": "Referencia breve (opcional)",
      "requestedVariant": null
    }
  ]
}

Texto del usuario:
${trimmed}`;

  const parsed = await callGeminiJson<{ tracks?: ExtractedTrackCandidate[] }>(prompt);
  if (parsed?.tracks && parsed.tracks.length > 0) {
    return parsed.tracks
      .filter((t) => t && typeof t.title === 'string' && t.title.trim().length > 0)
      .slice(0, 35)
      .map((t) => ({
        title: t.title.trim(),
        artist: (t.artist ?? '').trim(),
        searchQuery: (t.searchQuery || `${t.title} ${t.artist ?? ''}`).trim(),
        altSearchQuery: t.altSearchQuery ? String(t.altSearchQuery).trim() : undefined,
        timestamp: t.timestamp ? String(t.timestamp).trim() : undefined,
        sourceLabel: t.sourceLabel ? String(t.sourceLabel).trim() : undefined,
        requestedVariant: t.requestedVariant ? String(t.requestedVariant).trim() : null,
      }));
  }

  const fromTs = fallbackExtractTimestamps(trimmed);
  if (fromTs.length > 0) return fromTs;

  return trimmed
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 2)
    .slice(0, 35)
    .map((l) => fallbackCleanTitle(l, ''));
}

export async function cleanYoutubePlaylistTitlesWithGemini(
  items: Array<{ title: string; channelTitle: string }>
): Promise<ExtractedTrackCandidate[]> {
  if (items.length === 0) return [];
  const slice = items.slice(0, 35);

  const numbered = slice
    .map((it, idx) => `${idx + 1}. "${it.title}" (Canal: ${it.channelTitle})`)
    .join('\n');

  const prompt = `Limpia esta lista de títulos de videos de una playlist de YouTube y devuelve el título real y artista principal de cada canción para buscar en Spotify (cualquier género musical, incluyendo openings/endings de anime y OSTs).
Mantén exactamente el mismo orden y cantidad (${slice.length} elementos).

Responde SOLO con JSON válido:
{
  "tracks": [
    {
      "title": "Nombre real de la canción",
      "artist": "Artista principal",
      "searchQuery": "Consulta limpia para Spotify",
      "sourceLabel": "Nota breve si es OP/ED/OST (opcional)",
      "requestedVariant": null
    }
  ]
}

Lista de videos:
${numbered}`;

  const parsed = await callGeminiJson<{ tracks?: ExtractedTrackCandidate[] }>(prompt);
  if (parsed?.tracks && parsed.tracks.length === slice.length) {
    return parsed.tracks.map((t, i) => ({
      title: (t.title || slice[i].title).trim(),
      artist: (t.artist || '').trim(),
      searchQuery: (t.searchQuery || `${t.title} ${t.artist || ''}`).trim(),
      sourceLabel: t.sourceLabel ? String(t.sourceLabel).trim() : undefined,
      requestedVariant: t.requestedVariant ? String(t.requestedVariant).trim() : null,
    }));
  }

  return slice.map((it) => fallbackCleanTitle(it.title, it.channelTitle));
}
