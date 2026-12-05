import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Check,
  ExternalLink,
  Loader2,
  Music,
  Play,
  Plus,
  X,
} from 'lucide-react';
import {
  formatDuration,
  type ResolveResponse,
  type ResolvedTrackEntry,
  type SpotifyTrackMatch,
  type UserPlaylist,
} from '@/types';

interface BatchTrackViewProps {
  source: ResolveResponse['source'];
  items: ResolvedTrackEntry[];
  targetPlaylist: UserPlaylist | undefined;
  addingBatch: boolean;
  addingTrackId?: string | null;
  loadingMore?: boolean;
  onSwapMatch: (itemIndex: number, track: SpotifyTrackMatch) => void;
  onAddBatch: (tracks: SpotifyTrackMatch[]) => void;
  onAddSingle?: (track: SpotifyTrackMatch) => void;
  onLoadMore?: () => void;
}

export function BatchTrackView({
  source,
  items,
  targetPlaylist,
  addingBatch,
  addingTrackId = null,
  loadingMore = false,
  onSwapMatch,
  onAddBatch,
  onAddSingle,
  onLoadMore,
}: BatchTrackViewProps) {
  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());
  const [previewTrackId, setPreviewTrackId] = useState<string | null>(null);

  // Auto-select matched tracks that are NOT yet in targetPlaylist AND not lowConfidence
  useEffect(() => {
    const next = new Set<number>();
    for (const item of items) {
      if (!item.bestMatch || item.bestMatch.lowConfidence) continue;
      const inTarget = targetPlaylist
        ? item.bestMatch.inPlaylists.some((p) => p.playlistId === targetPlaylist.id)
        : false;
      if (!inTarget) {
        next.add(item.index);
      }
    }
    setSelectedIds(next);
  }, [items, targetPlaylist]);

  const toggleRow = (idx: number) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(idx)) next.delete(idx);
      else next.add(idx);
      return next;
    });
  };

  const selectedTracks = items
    .filter((i) => selectedIds.has(i.index) && i.bestMatch !== null)
    .map((i) => i.bestMatch as SpotifyTrackMatch);

  // Deduplicate by track ID before sending to Spotify
  const uniqueSelectedTracks = Array.from(
    new Map(selectedTracks.map((t) => [t.id, t])).values()
  );

  const matchedCount = items.filter((i) => i.bestMatch !== null).length;
  const selectableIndexes = items
    .filter(
      (i) =>
        i.bestMatch &&
        (!targetPlaylist ||
          !i.bestMatch.inPlaylists.some((p) => p.playlistId === targetPlaylist.id))
    )
    .map((i) => i.index);
  const ownedCount = matchedCount - selectableIndexes.length;
  const allNewSelected =
    selectableIndexes.length > 0 && selectableIndexes.every((idx) => selectedIds.has(idx));

  const toggleSelectAll = () => {
    if (allNewSelected) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(selectableIndexes));
    }
  };

  return (
    <motion.section
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.28 }}
      className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-2xl border border-emerald-300/25 bg-gradient-to-br from-[#1f2352]/80 via-[#182745]/85 to-[#102935]/90 p-4 shadow-[0_18px_46px_-18px_rgba(4,24,22,0.7)] sm:p-5"
    >
      {/* Pinned Header */}
      <div className="flex shrink-0 flex-wrap items-start justify-between gap-3 border-b border-emerald-300/15 pb-3.5">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span
              title={source.sourceNote}
              className="max-w-full truncate rounded-full border border-emerald-300/35 bg-emerald-400/15 px-2.5 py-0.5 font-mono text-[10.5px] font-semibold text-emerald-200"
            >
              {source.sourceNote}
            </span>
            <span className="font-mono text-[11px] text-violet-200/80">
              {matchedCount}/{items.length} en Spotify · {ownedCount} ya tienes
            </span>
            {selectableIndexes.length > 0 && (
              <button
                type="button"
                onClick={toggleSelectAll}
                className="rounded-md border border-white/15 bg-white/[0.06] px-2 py-0.5 font-mono text-[10px] font-medium text-emerald-100 transition hover:border-emerald-300/40 hover:bg-emerald-400/15"
              >
                {allNewSelected ? 'Deseleccionar todas' : `Seleccionar nuevas (${selectableIndexes.length})`}
              </button>
            )}
          </div>
          <h2
            title={source.title}
            className="mt-1.5 truncate font-[family-name:var(--font-display)] text-lg font-bold text-white sm:text-xl"
          >
            {source.title}
          </h2>
        </div>

        {targetPlaylist && (
          <button
            type="button"
            disabled={addingBatch || uniqueSelectedTracks.length === 0}
            onClick={() => onAddBatch(uniqueSelectedTracks)}
            className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-emerald-400 to-teal-400 px-4 py-2.5 font-[family-name:var(--font-display)] text-xs font-bold text-[#042019] shadow-[0_6px_22px_-4px_rgba(52,211,153,0.45)] transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-45"
          >
            {addingBatch ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Agregando…
              </>
            ) : (
              <>
                <Plus className="h-4 w-4" />
                Agregar {uniqueSelectedTracks.length} a {targetPlaylist.name}
              </>
            )}
          </button>
        )}
      </div>

      {/* Inline Spotify Embed Preview (when user clicks play on a row) */}
      <AnimatePresence>
        {previewTrackId && (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            className="mt-3 shrink-0 overflow-hidden"
          >
            <div className="relative overflow-hidden rounded-xl border border-emerald-300/25 bg-[#091224]/75">
              <button
                type="button"
                onClick={() => setPreviewTrackId(null)}
                aria-label="Cerrar preview"
                className="absolute top-2 right-2 z-10 rounded-md bg-black/60 p-1 text-white/80 hover:text-white"
              >
                <X className="h-3.5 w-3.5" />
              </button>
              <iframe
                title="Spotify row preview"
                src={`https://open.spotify.com/embed/track/${previewTrackId}?utm_source=generator&theme=0`}
                width="100%"
                height="80"
                allow="autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture"
                loading="lazy"
                className="block border-0"
              />
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Scrollable Track List inside the card */}
      {items.length === 0 ? (
        <div className="mt-4 rounded-xl border border-amber-300/25 bg-amber-500/10 p-5 text-center">
          <p className="font-[family-name:var(--font-display)] text-sm font-semibold text-amber-100">
            Este recopilatorio no tiene lista de canciones en la descripción ni en los comentarios
          </p>
          <p className="mt-1.5 text-xs leading-relaxed text-amber-100/75">
            Sin timestamps ni tracklist en texto, YouTube Data API no puede saber qué canciones suenan en el video.
            Puedes usar <strong className="text-white">Pegar tracklist manual</strong> arriba si encuentras la lista en otro comentario.
          </p>
        </div>
      ) : (
      <div className="mt-3.5 min-h-0 flex-1 space-y-2 overflow-y-auto pr-1.5">
        {items.map((item) => {
          const track = item.bestMatch;
          const inTarget =
            track && targetPlaylist
              ? track.inPlaylists.some((p) => p.playlistId === targetPlaylist.id)
              : false;
          const otherPls =
            track && targetPlaylist
              ? track.inPlaylists.filter((p) => p.playlistId !== targetPlaylist.id)
              : track?.inPlaylists ?? [];
          const isChecked = selectedIds.has(item.index);
          const allOptions = track ? [track, ...item.alternatives] : [];

          return (
            <motion.div
              key={item.index}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{
                duration: 0.2,
                delay: Math.min((item.index % 20) * 0.02, 0.25),
                ease: [0.22, 1, 0.36, 1],
              }}
              className={[
                'flex flex-col gap-2.5 rounded-xl border p-3 transition sm:flex-row sm:items-center sm:justify-between',
                inTarget
                  ? 'border-emerald-300/20 bg-emerald-950/25 opacity-80'
                  : track
                    ? 'border-white/10 bg-white/[0.045] hover:border-emerald-300/35'
                    : 'border-rose-400/20 bg-rose-950/20 opacity-75',
              ].join(' ')}
            >
              <div className="flex min-w-0 flex-1 items-center gap-3">
                <input
                  type="checkbox"
                  disabled={!track || inTarget}
                  checked={Boolean(track && !inTarget && isChecked)}
                  onChange={() => toggleRow(item.index)}
                  className="h-4 w-4 shrink-0 cursor-pointer rounded accent-emerald-400 disabled:cursor-not-allowed"
                />

                {item.extracted.timestamp && (
                  <span className="shrink-0 rounded bg-emerald-400/15 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-emerald-200">
                    {item.extracted.timestamp}
                  </span>
                )}

                <div className="h-10 w-10 shrink-0 overflow-hidden rounded-lg border border-white/10 bg-[#0b1126]">
                  {track?.albumImage ? (
                    <img
                      src={track.albumImage}
                      alt={track.name}
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <div className="grid h-full w-full place-items-center text-emerald-300/60">
                      <Music className="h-4 w-4" />
                    </div>
                  )}
                </div>

                <div className="min-w-0 flex-1">
                  {track ? (
                    <>
                      <div className="flex items-center gap-1.5">
                        <span
                          title={track.name}
                          className="truncate text-sm font-semibold text-white"
                        >
                          {track.name}
                        </span>
                        <span className="shrink-0 font-mono text-[10.5px] text-emerald-200/70">
                          {formatDuration(track.durationMs)}
                        </span>
                      </div>
                      <div
                        title={`${track.artistText}${item.extracted.sourceLabel ? ` (${item.extracted.sourceLabel})` : ''}`}
                        className="truncate text-xs text-emerald-100/75"
                      >
                        {track.artistText}
                        {item.extracted.sourceLabel && (
                          <span className="ml-2 font-mono text-[10px] text-violet-200/75">
                            ({item.extracted.sourceLabel})
                          </span>
                        )}
                      </div>
                    </>
                  ) : (
                    <>
                      <div
                        title={item.extracted.title}
                        className="truncate text-sm font-medium text-rose-200"
                      >
                        Sin match: {item.extracted.title}
                      </div>
                      <div
                        title={item.extracted.artist || 'No encontrada en Spotify'}
                        className="truncate text-xs text-rose-200/65"
                      >
                        {item.extracted.artist || 'No encontrada en Spotify'}
                      </div>
                    </>
                  )}
                </div>
              </div>

              {/* Right badges & controls */}
              <div className="flex flex-wrap items-center gap-2 sm:justify-end">
                {otherPls.length > 0 && !inTarget && (
                  <span
                    title={`También en: ${otherPls.map((p) => p.name).join(', ')}`}
                    className="rounded-full border border-emerald-300/30 bg-emerald-400/10 px-2 py-0.5 font-mono text-[10px] text-emerald-200"
                  >
                    En {otherPls[0].name}
                    {otherPls.length > 1 ? ` +${otherPls.length - 1}` : ''}
                  </span>
                )}

                {inTarget ? (
                  <span className="inline-flex items-center gap-1 rounded-full border border-emerald-300/40 bg-emerald-400/20 px-2.5 py-0.5 font-mono text-[10px] font-semibold text-emerald-100">
                    <Check className="h-3 w-3" />
                    Ya la tienes
                  </span>
                ) : track?.lowConfidence ? (
                  <span
                    title={`Buscamos "${item.extracted.artist}" pero Spotify devolvió "${track.artistText}". Puede que la original no esté en Spotify.`}
                    className="rounded-full border border-amber-300/40 bg-amber-500/15 px-2 py-0.5 font-mono text-[10px] font-semibold text-amber-200"
                  >
                    ⚠ Revisar
                  </span>
                ) : track ? (
                  <span className="rounded-full border border-sky-300/35 bg-sky-400/15 px-2 py-0.5 font-mono text-[10px] font-semibold text-sky-100">
                    Nueva
                  </span>
                ) : null}

                {allOptions.length > 1 && (
                  <select
                    aria-label="Cambiar versión de Spotify"
                    title={track ? `${track.name} (${formatDuration(track.durationMs)})` : 'Cambiar versión'}
                    value={track?.id ?? ''}
                    onChange={(e) => {
                      const chosen = allOptions.find((o) => o.id === e.target.value);
                      if (chosen) onSwapMatch(item.index, chosen);
                    }}
                    className="max-w-[130px] rounded-lg border border-white/15 bg-[#0b1126]/85 px-2 py-1 font-mono text-[10px] text-emerald-100 focus:border-emerald-400 focus:outline-none"
                  >
                    {allOptions.map((opt, idx) => (
                      <option key={opt.id} value={opt.id} className="bg-[#121735]">
                        {idx === 0 ? '★ ' : ''}
                        {opt.name} ({formatDuration(opt.durationMs)})
                      </option>
                    ))}
                  </select>
                )}

                {track && (
                  <>
                    {targetPlaylist && !inTarget && onAddSingle && (
                      <button
                        type="button"
                        disabled={addingBatch || addingTrackId === track.id}
                        onClick={() => onAddSingle(track)}
                        title={`Agregar solo "${track.name}" a ${targetPlaylist.name}`}
                        className="inline-flex h-7 items-center gap-1 rounded-lg bg-emerald-400 px-2 font-[family-name:var(--font-display)] text-[11px] font-bold text-[#042019] transition hover:brightness-110 disabled:opacity-50"
                      >
                        {addingTrackId === track.id ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Plus className="h-3.5 w-3.5 stroke-[2.6]" />
                        )}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() =>
                        setPreviewTrackId((curr) => (curr === track.id ? null : track.id))
                      }
                      title="Escuchar preview en Spotify"
                      className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-emerald-300/25 bg-emerald-400/15 text-emerald-200 transition hover:bg-emerald-400/30"
                    >
                      <Play className="h-3.5 w-3.5 fill-current" />
                    </button>
                    <a
                      href={track.externalUrl}
                      target="_blank"
                      rel="noreferrer"
                      title="Abrir en Spotify"
                      className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-white/15 bg-white/[0.06] text-emerald-100 transition hover:bg-white/15"
                    >
                      <ExternalLink className="h-3.5 w-3.5" />
                    </a>
                  </>
                )}
              </div>
            </motion.div>
          );
        })}

        {/* Safe pagination button for huge YouTube playlists (100 - 1000+ videos) */}
        {source.nextPageToken && onLoadMore && (
          <div className="pt-2 text-center">
            <button
              type="button"
              disabled={loadingMore}
              onClick={onLoadMore}
              className="inline-flex items-center gap-2 rounded-xl border border-emerald-300/35 bg-emerald-400/15 px-4 py-2 font-mono text-xs font-semibold text-emerald-100 transition hover:bg-emerald-400/25 disabled:opacity-55"
            >
              {loadingMore ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  Cargando siguientes 20…
                </>
              ) : (
                <>
                  Cargar siguientes 20 videos
                  {source.totalResults ? ` (${items.length} de ${source.totalResults})` : ''}
                </>
              )}
            </button>
          </div>
        )}
      </div>
      )}
    </motion.section>
  );
}
