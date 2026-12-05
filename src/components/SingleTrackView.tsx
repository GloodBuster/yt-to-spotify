import { motion } from 'motion/react';
import {
  Check,
  ExternalLink,
  Loader2,
  Music,
  Plus,
  Sparkles,
} from 'lucide-react';
import {
  formatDuration,
  type ResolveResponse,
  type SpotifyTrackMatch,
  type UserPlaylist,
} from '@/types';

interface SingleTrackViewProps {
  source: ResolveResponse['source'];
  extractedTitle: string;
  extractedArtist: string;
  track: SpotifyTrackMatch | null;
  targetPlaylist: UserPlaylist | undefined;
  adding: boolean;
  onAddTrack: (track: SpotifyTrackMatch) => void;
}

export function SingleTrackView({
  source,
  extractedTitle,
  extractedArtist,
  track,
  targetPlaylist,
  adding,
  onAddTrack,
}: SingleTrackViewProps) {
  if (!track) {
    return (
      <div className="rounded-2xl border border-rose-300/25 bg-gradient-to-br from-[#231d47]/80 to-[#162235]/90 p-6 text-center">
        <p className="font-[family-name:var(--font-display)] text-base font-semibold text-white">
          No encontramos esa canción en Spotify
        </p>
        <p className="mt-1 text-xs text-emerald-100/75">
          Detectado: <span className="font-mono text-white">{extractedTitle}</span>
          {extractedArtist ? ` — ${extractedArtist}` : ''}
        </p>
        <p className="mt-2 font-mono text-[11px] text-violet-200/70">
          Puede ser un cover no oficial o un remix que solo existe en YouTube.
        </p>
      </div>
    );
  }

  const inTarget = targetPlaylist
    ? track.inPlaylists.some((p) => p.playlistId === targetPlaylist.id)
    : false;
  const otherPlaylists = targetPlaylist
    ? track.inPlaylists.filter((p) => p.playlistId !== targetPlaylist.id)
    : track.inPlaylists;

  return (
    <motion.section
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.28 }}
      className="min-w-0 overflow-hidden rounded-2xl border border-emerald-300/25 bg-gradient-to-br from-[#1f2352]/80 via-[#182745]/85 to-[#102935]/90 p-5 shadow-[0_18px_46px_-18px_rgba(4,24,22,0.7)]"
    >
      {/* Top Meta Badges */}
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 max-w-full flex-wrap items-center gap-2">
          <span
            title={source.sourceNote}
            className="inline-flex min-w-0 max-w-full items-center gap-1.5 rounded-full border border-rose-400/35 bg-rose-500/15 px-2.5 py-0.5 font-mono text-[10.5px] font-semibold text-rose-200"
          >
            <span className="shrink-0">▶</span>
            <span className="truncate">{source.sourceNote}</span>
          </span>
          {!track.isLikelyTvSize ? (
            <span className="inline-flex items-center gap-1 rounded-full border border-emerald-300/35 bg-emerald-400/15 px-2 py-0.5 font-mono text-[10px] font-semibold text-emerald-200">
              <Sparkles className="h-3 w-3" />
              Full Version
            </span>
          ) : (
            <span className="rounded-full border border-amber-300/35 bg-amber-400/15 px-2 py-0.5 font-mono text-[10px] font-semibold text-amber-200">
              TV Size / Corta
            </span>
          )}
        </div>

        {targetPlaylist && (
          <span
            className={[
              'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 font-mono text-[10.5px] font-semibold',
              inTarget
                ? 'border-emerald-300/45 bg-emerald-400/20 text-emerald-100'
                : 'border-sky-300/35 bg-sky-400/15 text-sky-100',
            ].join(' ')}
          >
            {inTarget ? `✓ Ya en "${targetPlaylist.name}"` : `Nueva para "${targetPlaylist.name}"`}
          </span>
        )}
      </div>

      {/* Low-confidence warning when Spotify artist doesn't match expected artist */}
      {track.lowConfidence && extractedArtist && (
        <div className="mt-3 rounded-xl border border-amber-300/35 bg-amber-500/15 px-3.5 py-2 text-xs text-amber-100">
          ⚠ <strong>Artista distinto:</strong> buscamos{' '}
          <span className="font-mono text-white">
            {extractedTitle} — {extractedArtist}
          </span>
          , pero Spotify devolvió <strong>{track.artistText}</strong>. Es posible que la versión
          original no esté disponible en Spotify.
        </div>
      )}

      {/* Main Track Card */}
      <div className="mt-4 flex flex-col gap-4 sm:flex-row sm:items-center">
        <div className="h-28 w-28 shrink-0 overflow-hidden rounded-xl border border-white/15 bg-[#0c142d] shadow-lg">
          {track.albumImage ? (
            <img
              src={track.albumImage}
              alt={track.albumName}
              className="h-full w-full object-cover"
            />
          ) : (
            <div className="grid h-full w-full place-items-center text-emerald-300">
              <Music className="h-10 w-10" />
            </div>
          )}
        </div>

        <div className="min-w-0 flex-1">
          <p title={source.title} className="truncate font-mono text-[11px] text-violet-200/75">
            Video: {source.title}
          </p>
          <h2
            title={track.name}
            className="mt-1 truncate font-[family-name:var(--font-display)] text-2xl font-bold tracking-tight text-white"
          >
            {track.name}
          </h2>
          <p title={track.artistText} className="mt-0.5 truncate text-sm text-emerald-200">
            {track.artistText}
            <span className="ml-2 font-mono text-xs text-emerald-100/65">
              · {formatDuration(track.durationMs)}
            </span>
          </p>

          {/* Other Playlists where this song already exists */}
          {otherPlaylists.length > 0 && (
            <div className="mt-2.5 flex flex-wrap gap-1.5">
              {otherPlaylists.map((pl) => (
                <span
                  key={pl.playlistId}
                  className="inline-flex items-center gap-1 rounded-full border border-emerald-300/35 bg-emerald-400/15 px-2.5 py-0.5 font-mono text-[10.5px] text-emerald-100"
                >
                  <Check className="h-3 w-3 text-emerald-300" />
                  También en: {pl.name}
                </span>
              ))}
            </div>
          )}

          {/* Action Buttons */}
          <div className="mt-4 flex flex-wrap items-center gap-2.5">
            {targetPlaylist && (
              <button
                type="button"
                disabled={adding || inTarget}
                onClick={() => onAddTrack(track)}
                className={[
                  'inline-flex items-center gap-2 rounded-xl px-4 py-2 font-[family-name:var(--font-display)] text-xs font-bold transition',
                  inTarget
                    ? 'border border-emerald-300/45 bg-emerald-400/15 text-emerald-100 cursor-default'
                    : 'bg-gradient-to-r from-emerald-400 to-teal-400 text-[#042019] shadow-[0_6px_22px_-4px_rgba(52,211,153,0.45)] hover:brightness-110 disabled:opacity-60',
                ].join(' ')}
              >
                {adding ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    Agregando…
                  </>
                ) : inTarget ? (
                  <>
                    <Check className="h-3.5 w-3.5" />
                    Ya está en {targetPlaylist.name}
                  </>
                ) : (
                  <>
                    <Plus className="h-3.5 w-3.5" />
                    Agregar a {targetPlaylist.name}
                  </>
                )}
              </button>
            )}

            <a
              href={track.externalUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-200/20 bg-white/[0.06] px-3.5 py-2 text-xs font-medium text-emerald-100 transition hover:border-emerald-200/45 hover:bg-white/12"
            >
              Abrir en Spotify
              <ExternalLink className="h-3.5 w-3.5" />
            </a>
          </div>
        </div>
      </div>

      {/* Official Spotify Embed Player */}
      <div className="mt-4 overflow-hidden rounded-xl border border-emerald-300/15 bg-[#091224]/60">
        <iframe
          title={`Spotify preview: ${track.name}`}
          src={`https://open.spotify.com/embed/track/${track.id}?utm_source=generator&theme=0`}
          width="100%"
          height="80"
          allow="autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture"
          loading="lazy"
          className="block border-0"
        />
      </div>
    </motion.section>
  );
}
