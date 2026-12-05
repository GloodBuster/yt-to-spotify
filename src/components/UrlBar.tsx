import { useState, type FormEvent } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { ClipboardList, Layers, Link2, Loader2, Search, Sparkles } from 'lucide-react';
import type { UserPlaylist } from '@/types';

interface UrlBarProps {
  url: string;
  onUrlChange: (value: string) => void;
  playlists: UserPlaylist[];
  selectedPlaylistId: string;
  onSelectPlaylist: (playlistId: string) => void;
  preferFull: boolean;
  onPreferFullChange: (value: boolean) => void;
  loading: boolean;
  onSubmit: (options: {
    url?: string;
    manualTracklist?: string;
    forceMode?: 'single' | 'compilation';
  }) => void;
}

export function UrlBar({
  url,
  onUrlChange,
  playlists,
  selectedPlaylistId,
  onSelectPlaylist,
  preferFull,
  onPreferFullChange,
  loading,
  onSubmit,
}: UrlBarProps) {
  const [showManual, setShowManual] = useState(false);
  const [manualText, setManualText] = useState('');
  const [forceMode, setForceMode] = useState<'auto' | 'compilation'>('auto');

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (loading) return;
    if (showManual && manualText.trim()) {
      onSubmit({ url: url.trim() || undefined, manualTracklist: manualText.trim() });
      return;
    }
    if (!url.trim()) return;
    onSubmit({
      url: url.trim(),
      forceMode: forceMode === 'compilation' ? 'compilation' : undefined,
    });
  };

  return (
    <form
      onSubmit={handleSubmit}
      className="rounded-2xl border border-emerald-300/25 bg-white/[0.055] p-3.5 shadow-[0_14px_40px_-14px_rgba(4,24,22,0.55)] backdrop-blur-md sm:p-4"
    >
      <div className="grid grid-cols-1 gap-2.5 md:grid-cols-[minmax(0,1fr)_265px_auto]">
        {/* YouTube URL Input */}
        <div className="relative flex items-center">
          <Link2 className="pointer-events-none absolute left-3.5 h-4 w-4 text-emerald-300/75" />
          <input
            type="text"
            value={url}
            onChange={(e) => onUrlChange(e.target.value)}
            placeholder="Pega un link de YouTube (canción, recopilatorio OP/ED, mix o playlist)..."
            className="w-full rounded-xl border border-emerald-200/20 bg-[#0b1126]/75 py-2.5 pr-3 pl-10 text-sm text-white placeholder:text-emerald-100/45 focus:border-emerald-400 focus:outline-none focus:ring-2 focus:ring-emerald-400/25"
          />
        </div>

        {/* Target Playlist Selector */}
        <select
          value={selectedPlaylistId}
          onChange={(e) => onSelectPlaylist(e.target.value)}
          aria-label="Playlist destino de Spotify"
          className="rounded-xl border border-emerald-200/25 bg-[#0b1126]/85 px-3 py-2.5 text-xs font-semibold text-emerald-200 focus:border-emerald-400 focus:outline-none focus:ring-2 focus:ring-emerald-400/25"
        >
          {playlists.length === 0 ? (
            <option value="">Sin playlists editables</option>
          ) : (
            playlists.map((pl) => (
              <option key={pl.id} value={pl.id} className="bg-[#121735] text-white">
                {pl.name} ({pl.trackCount})
              </option>
            ))
          )}
        </select>

        {/* Submit Button */}
        <button
          type="submit"
          disabled={loading || (!url.trim() && !(showManual && manualText.trim()))}
          className="inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-emerald-400 to-teal-400 px-5 py-2.5 font-[family-name:var(--font-display)] text-sm font-bold text-[#042019] shadow-[0_6px_22px_-4px_rgba(52,211,153,0.45)] transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {loading ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" />
              Analizando…
            </>
          ) : (
            <>
              <Search className="h-4 w-4" />
              Buscar
            </>
          )}
        </button>
      </div>

      {/* Secondary Controls Row */}
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => onPreferFullChange(!preferFull)}
            className={[
              'inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 font-mono text-[11px] transition',
              preferFull
                ? 'border-emerald-300/40 bg-emerald-400/15 text-emerald-200'
                : 'border-white/10 bg-white/[0.04] text-emerald-100/65 hover:text-white',
            ].join(' ')}
          >
            <Sparkles className="h-3 w-3" />
            Priorizar Full: {preferFull ? 'ON' : 'OFF'}
          </button>

          <button
            type="button"
            onClick={() =>
              setForceMode((m) => (m === 'auto' ? 'compilation' : 'auto'))
            }
            className={[
              'inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 font-mono text-[11px] transition',
              forceMode === 'compilation'
                ? 'border-violet-300/45 bg-violet-500/20 text-violet-100'
                : 'border-white/10 bg-white/[0.04] text-emerald-100/65 hover:text-white',
            ].join(' ')}
          >
            <Layers className="h-3 w-3" />
            {forceMode === 'compilation' ? 'Forzar modo Recopilatorio' : 'Modo: Auto'}
          </button>
        </div>

        <button
          type="button"
          onClick={() => setShowManual((v) => !v)}
          className={[
            'inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 font-mono text-[11px] transition',
            showManual
              ? 'border-emerald-300/45 bg-emerald-400/20 text-emerald-100'
              : 'border-white/10 bg-white/[0.04] text-emerald-100/75 hover:border-emerald-300/30 hover:text-white',
          ].join(' ')}
        >
          <ClipboardList className="h-3.5 w-3.5" />
          {showManual ? 'Ocultar tracklist manual' : 'Pegar tracklist manual'}
        </button>
      </div>

      {/* Expandable Manual Tracklist Box */}
      <AnimatePresence>
        {showManual && (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ duration: 0.18 }}
            className="overflow-hidden"
          >
            <div className="mt-3 border-t border-emerald-300/15 pt-3">
              <label className="mb-1.5 block font-mono text-[11px] text-emerald-200/80">
                Pega un comentario con timestamps o una lista de canciones (Gemini la limpiará automáticamente):
              </label>
              <textarea
                rows={4}
                value={manualText}
                onChange={(e) => setManualText(e.target.value)}
                placeholder={'00:00 Jujutsu Kaisen OP 3\n03:18 KICK BACK - Kenshi Yonezu\n06:42 Daft Punk - Instant Crush'}
                className="w-full rounded-xl border border-emerald-200/20 bg-[#0b1126]/80 p-3 font-mono text-xs text-white placeholder:text-emerald-100/35 focus:border-emerald-400 focus:outline-none"
              />
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </form>
  );
}
