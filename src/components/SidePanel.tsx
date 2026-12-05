import { Clock, Disc3, ListMusic } from 'lucide-react';
import {
  formatDuration,
  type HistoryEntry,
  type SpotifyTrackMatch,
} from '@/types';

interface SidePanelProps {
  alternatives: SpotifyTrackMatch[];
  history: HistoryEntry[];
  onPickAlternative: (track: SpotifyTrackMatch) => void;
  onSelectHistoryUrl: (url: string) => void;
}

export function SidePanel({
  alternatives,
  history,
  onPickAlternative,
  onSelectHistoryUrl,
}: SidePanelProps) {
  return (
    <aside className="flex min-h-0 min-w-0 flex-col gap-4">
      {/* Alternatives (Single track mode) */}
      {alternatives.length > 0 && (
        <section className="flex shrink-0 min-w-0 flex-col overflow-hidden rounded-2xl border border-emerald-300/20 bg-gradient-to-br from-[#1f2352]/75 to-[#112736]/85 p-4">
          <h3 className="flex items-center gap-2 font-mono text-[11px] font-semibold uppercase tracking-wider text-emerald-300">
            <Disc3 className="h-3.5 w-3.5" />
            Otras versiones en Spotify
          </h3>
          <div className="mt-2.5 max-h-[210px] space-y-1.5 overflow-y-auto pr-1">
            {alternatives.map((alt) => (
              <button
                key={alt.id}
                type="button"
                onClick={() => onPickAlternative(alt)}
                className="flex w-full items-center justify-between gap-2.5 rounded-xl border border-white/10 bg-white/[0.045] p-2.5 text-left transition hover:border-emerald-300/45 hover:bg-emerald-400/12"
              >
                <div className="min-w-0 flex-1">
                  <div title={alt.name} className="truncate text-xs font-semibold text-white">
                    {alt.name}
                  </div>
                  <div
                    title={`${alt.artistText} · ${formatDuration(alt.durationMs)}`}
                    className="truncate text-[11px] text-emerald-100/75"
                  >
                    {alt.artistText} · {formatDuration(alt.durationMs)}
                  </div>
                </div>
                <span className="shrink-0 rounded-md bg-white/10 px-1.5 py-0.5 font-mono text-[9.5px] text-emerald-200">
                  {alt.isLikelyTvSize ? 'Corta' : 'Usar'}
                </span>
              </button>
            ))}
          </div>
        </section>
      )}

      {/* History */}
      <section className="flex max-h-full min-h-0 min-w-0 flex-col overflow-hidden rounded-2xl border border-emerald-300/20 bg-gradient-to-br from-[#1f2352]/75 to-[#112736]/85 p-4">
        <h3 className="flex shrink-0 items-center gap-2 font-mono text-[11px] font-semibold uppercase tracking-wider text-violet-300">
          <Clock className="h-3.5 w-3.5" />
          Historial reciente
        </h3>

        {history.length === 0 ? (
          <p className="mt-3 text-xs text-emerald-100/60">
            Aún no has analizado enlaces. Pega cualquier video o recopilatorio de YouTube arriba.
          </p>
        ) : (
          <div className="mt-2.5 min-h-0 flex-1 space-y-1.5 overflow-y-auto pr-1">
            {history.map((item) => {
              const clickable = item.url.startsWith('http');
              return (
                <button
                  key={item.id}
                  type="button"
                  disabled={!clickable}
                  onClick={() => clickable && onSelectHistoryUrl(item.url)}
                  className="flex w-full items-start gap-2.5 rounded-xl border border-white/10 bg-white/[0.04] p-2.5 text-left transition hover:border-violet-300/40 hover:bg-white/[0.08] disabled:cursor-default disabled:opacity-80"
                >
                  <ListMusic className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-300" />
                  <div className="min-w-0 flex-1">
                    <div title={item.source_title} className="truncate text-xs font-medium text-white">
                      {item.source_title}
                    </div>
                    <div
                      title={item.summary}
                      className="truncate font-mono text-[10px] text-emerald-200/75"
                    >
                      {item.summary}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </section>
    </aside>
  );
}
