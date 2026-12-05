import { useCallback, useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { AlertCircle, CheckCircle2, Disc3, Loader2, Music2, Sparkles, X } from 'lucide-react';
import {
  addTracksToPlaylist,
  fetchAuthStatus,
  fetchHistory,
  fetchPlaylists,
  logoutSpotify,
  resolveYoutube,
  syncPlaylists,
} from '@/api/client';
import type {
  AuthStatusResponse,
  HistoryEntry,
  ResolveResponse,
  SpotifyTrackMatch,
  UserPlaylist,
} from '@/types';
import { Header } from '@/components/Header';
import { UrlBar } from '@/components/UrlBar';
import { SingleTrackView } from '@/components/SingleTrackView';
import { BatchTrackView } from '@/components/BatchTrackView';
import { SidePanel } from '@/components/SidePanel';

const PLAYLIST_STORAGE_KEY = 'gb-music-target-playlist';

export function App() {
  const [auth, setAuth] = useState<AuthStatusResponse | null>(null);
  const [bootLoading, setBootLoading] = useState(true);
  const [playlists, setPlaylists] = useState<UserPlaylist[]>([]);
  const [selectedPlaylistId, setSelectedPlaylistId] = useState<string>('');
  const [history, setHistory] = useState<HistoryEntry[]>([]);

  const [url, setUrl] = useState('');
  const [preferFull, setPreferFull] = useState(true);
  const [resolving, setResolving] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [adding, setAdding] = useState(false);
  const [addingTrackId, setAddingTrackId] = useState<string | null>(null);
  const [result, setResult] = useState<ResolveResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const showToast = (msg: string) => {
    setToast(msg);
    window.setTimeout(() => {
      setToast((curr) => (curr === msg ? null : curr));
    }, 4000);
  };

  const loadWorkspaceData = useCallback(async () => {
    const status = await fetchAuthStatus();
    setAuth(status);

    if (status.authenticated) {
      const [plData, histData] = await Promise.all([
        fetchPlaylists(),
        fetchHistory(),
      ]);
      setPlaylists(plData.playlists);
      setHistory(histData.history);

      const savedId = window.localStorage.getItem(PLAYLIST_STORAGE_KEY);
      const validSaved = plData.playlists.find((p) => p.id === savedId);
      setSelectedPlaylistId(validSaved?.id ?? plData.playlists[0]?.id ?? '');
    }
  }, []);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const authError = params.get('authError');
    if (authError) {
      setError(`Error al conectar Spotify: ${authError}`);
      window.history.replaceState({}, '', '/');
    }

    loadWorkspaceData()
      .catch((err) => {
        setError(err instanceof Error ? err.message : 'No se pudo cargar la sesión.');
      })
      .finally(() => setBootLoading(false));
  }, [loadWorkspaceData]);

  const handleSelectPlaylist = (playlistId: string) => {
    setSelectedPlaylistId(playlistId);
    try {
      window.localStorage.setItem(PLAYLIST_STORAGE_KEY, playlistId);
    } catch {
      // ignore
    }
  };

  const handleSync = async () => {
    setSyncing(true);
    setError(null);
    try {
      const res = await syncPlaylists();
      setPlaylists(res.playlists);
      const status = await fetchAuthStatus();
      setAuth(status);
      showToast(`Sincronizadas ${res.playlistCount} playlists (${res.trackCount} canciones en caché).`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al sincronizar playlists.');
    } finally {
      setSyncing(false);
    }
  };

  const handleLogout = async () => {
    await logoutSpotify();
    setAuth((prev) => (prev ? { ...prev, authenticated: false, user: null } : null));
    setPlaylists([]);
    setHistory([]);
    setResult(null);
  };

  const handleResolve = async (options: {
    url?: string;
    manualTracklist?: string;
    forceMode?: 'single' | 'compilation';
  }) => {
    setResolving(true);
    setError(null);
    try {
      const data = await resolveYoutube({
        ...options,
        preferFull,
      });
      setResult(data);
      const hist = await fetchHistory();
      setHistory(hist.history);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo analizar el enlace.');
    } finally {
      setResolving(false);
    }
  };

  const handleLoadMorePlaylist = async () => {
    if (!result?.source.url || !result.source.nextPageToken || loadingMore) return;
    setLoadingMore(true);
    setError(null);
    try {
      const next = await resolveYoutube({
        url: result.source.url,
        pageToken: result.source.nextPageToken,
        preferFull,
      });
      setResult((prev) => {
        if (!prev) return next;
        const offset = prev.items.length;
        const appended = next.items.map((it, i) => ({ ...it, index: offset + i }));
        return {
          ...prev,
          source: {
            ...prev.source,
            nextPageToken: next.source.nextPageToken,
            totalResults: next.source.totalResults ?? prev.source.totalResults,
            sourceNote: prev.source.totalResults
              ? `Playlist YT · ${offset + appended.length} de ${prev.source.totalResults} cargados`
              : next.source.sourceNote,
          },
          items: [...prev.items, ...appended],
        };
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo cargar el siguiente lote.');
    } finally {
      setLoadingMore(false);
    }
  };

  const targetPlaylist = playlists.find((p) => p.id === selectedPlaylistId);

  const markTracksAsOwnedInResult = (addedIds: Set<string>, playlist: UserPlaylist) => {
    setResult((prev) => {
      if (!prev) return prev;
      const patch = (t: SpotifyTrackMatch): SpotifyTrackMatch => {
        if (!addedIds.has(t.id)) return t;
        if (t.inPlaylists.some((p) => p.playlistId === playlist.id)) return t;
        return {
          ...t,
          inPlaylists: [...t.inPlaylists, { playlistId: playlist.id, name: playlist.name }],
        };
      };
      return {
        ...prev,
        items: prev.items.map((item) => ({
          ...item,
          bestMatch: item.bestMatch ? patch(item.bestMatch) : null,
          alternatives: item.alternatives.map(patch),
        })),
      };
    });
  };

  const handleAddTracks = async (tracks: SpotifyTrackMatch[], singleId?: string) => {
    if (!targetPlaylist || tracks.length === 0) return;
    if (singleId) setAddingTrackId(singleId);
    else setAdding(true);
    setError(null);
    try {
      await addTracksToPlaylist(
        targetPlaylist.id,
        tracks.map((t) => ({
          id: t.id,
          uri: t.uri,
          name: t.name,
          artist: t.artists[0] ?? t.artistText,
        }))
      );
      markTracksAsOwnedInResult(new Set(tracks.map((t) => t.id)), targetPlaylist);
      setPlaylists((prev) =>
        prev.map((p) =>
          p.id === targetPlaylist.id
            ? { ...p, trackCount: p.trackCount + tracks.length }
            : p
        )
      );
      showToast(
        tracks.length === 1
          ? `Agregada "${tracks[0].name}" a ${targetPlaylist.name}`
          : `Agregadas ${tracks.length} canciones a ${targetPlaylist.name}`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error agregando a Spotify.');
    } finally {
      if (singleId) setAddingTrackId(null);
      else setAdding(false);
    }
  };

  const handleSwapMatch = (itemIndex: number, chosen: SpotifyTrackMatch) => {
    setResult((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        items: prev.items.map((item) => {
          if (item.index !== itemIndex || !item.bestMatch) return item;
          const pool = [item.bestMatch, ...item.alternatives].filter(
            (t) => t.id !== chosen.id
          );
          return {
            ...item,
            bestMatch: chosen,
            alternatives: pool,
          };
        }),
      };
    });
  };

  const isSingleMode = result?.mode === 'single' && result.items.length === 1;
  const singleItem = isSingleMode ? result.items[0] : null;

  return (
    <div className="relative min-h-dvh overflow-x-hidden bg-gradient-to-br from-[#121735] via-[#16183d] to-[#0e222e] text-emerald-50">
      {/* Emerald Studio Ambient Glow */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0"
        style={{
          background: `
            radial-gradient(720px 360px at 14% 0%, rgba(16, 185, 129, 0.28), transparent 66%),
            radial-gradient(640px 340px at 88% 8%, rgba(139, 92, 246, 0.28), transparent 68%),
            radial-gradient(520px 320px at 50% 100%, rgba(20, 184, 166, 0.18), transparent 72%)
          `,
        }}
      />

      <div className="relative z-10 mx-auto flex min-h-dvh max-w-6xl flex-col px-4 py-4 sm:px-7 sm:py-5 lg:h-dvh lg:overflow-hidden">
        <div className="shrink-0">
          <Header
            auth={auth}
            syncing={syncing}
            onSync={handleSync}
            onLogout={handleLogout}
          />
        </div>

        {/* Missing Keys Warning (helpful on first run) */}
        {auth && auth.missingKeys.length > 0 && (
          <div className="mt-4 shrink-0 flex items-center gap-2.5 rounded-xl border border-amber-300/35 bg-amber-500/15 px-4 py-3 text-xs text-amber-100">
            <AlertCircle className="h-4 w-4 shrink-0 text-amber-300" />
            <span>
              Faltan variables en <code className="font-mono">.env</code>:{' '}
              <strong>{auth.missingKeys.join(', ')}</strong>
            </span>
          </div>
        )}

        <main className="mt-4 flex min-h-0 flex-1 flex-col">
          {bootLoading ? (
            <div className="grid flex-1 place-items-center text-sm text-emerald-200/75">
              Cargando GloodBuster Music…
            </div>
          ) : !auth?.authenticated ? (
            /* Welcome / Connect Spotify Card */
            <motion.section
              initial={{ opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              className="mx-auto my-auto max-w-xl rounded-3xl border border-emerald-300/25 bg-gradient-to-br from-[#1f2352]/80 via-[#182745]/85 to-[#102935]/90 p-6 text-center shadow-[0_24px_60px_-16px_rgba(4,24,22,0.75)] sm:p-8"
            >
              <div className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-gradient-to-br from-emerald-300 to-teal-500 text-[#052019] shadow-[0_0_32px_rgba(52,211,153,0.45)]">
                <Music2 className="h-7 w-7 stroke-[2.3]" />
              </div>
              <h2 className="mt-5 font-[family-name:var(--font-display)] text-2xl font-bold tracking-tight text-white sm:text-3xl">
                De YouTube a tu Spotify en 1 clic
              </h2>
              <p className="mt-2.5 text-sm leading-relaxed text-emerald-100/80">
                Pega cualquier video, recopilatorio de openings/endings, mix o playlist de
                YouTube. Detectamos las canciones con Gemini, revisamos cuáles ya tienes en
                tus playlists y las agregamos al instante.
              </p>

              <div className="mt-5 flex flex-wrap justify-center gap-2 font-mono text-[11px] text-emerald-200/90">
                <span className="rounded-full border border-emerald-300/25 bg-emerald-400/10 px-3 py-1">
                  ✓ Prioridad Full Version
                </span>
                <span className="rounded-full border border-emerald-300/25 bg-emerald-400/10 px-3 py-1">
                  ✓ Detector Multi-Playlist
                </span>
                <span className="rounded-full border border-violet-300/25 bg-violet-400/10 px-3 py-1">
                  ✓ Recopilatorios &amp; Playlists YT
                </span>
              </div>

              <a
                href="/api/auth/login"
                className="mt-7 inline-flex items-center justify-center gap-2.5 rounded-xl bg-gradient-to-r from-emerald-400 to-green-400 px-6 py-3 font-[family-name:var(--font-display)] text-sm font-bold text-[#042019] shadow-[0_10px_28px_-6px_rgba(52,211,153,0.55)] transition hover:brightness-110"
              >
                <Sparkles className="h-4 w-4" />
                Conectar con Spotify
              </a>
            </motion.section>
          ) : (
            /* Authenticated Emerald Studio Workspace */
            <div className="flex min-h-0 flex-1 flex-col gap-4">
              <div className="shrink-0">
                <UrlBar
                  url={url}
                  onUrlChange={setUrl}
                  playlists={playlists}
                  selectedPlaylistId={selectedPlaylistId}
                  onSelectPlaylist={handleSelectPlaylist}
                  preferFull={preferFull}
                  onPreferFullChange={setPreferFull}
                  loading={resolving}
                  onSubmit={handleResolve}
                />
              </div>

              <div className="grid min-h-0 flex-1 grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,0.9fr)]">
                {/* Main Result Column with smooth transitions */}
                <div className="flex min-h-0 min-w-0 flex-col">
                  <AnimatePresence mode="wait">
                    {resolving ? (
                      <motion.div
                        key="resolving-skeleton"
                        initial={{ opacity: 0, y: 8 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: -6 }}
                        transition={{ duration: 0.2 }}
                        className="rounded-2xl border border-emerald-300/25 bg-gradient-to-br from-[#1f2352]/80 via-[#182745]/85 to-[#102935]/90 p-5 shadow-[0_18px_46px_-18px_rgba(4,24,22,0.7)]"
                      >
                        <div className="flex items-center gap-2.5 font-mono text-xs text-emerald-200">
                          <Loader2 className="h-4 w-4 animate-spin text-emerald-300" />
                          <span>Analizando enlace con YouTube + Gemini y buscando en Spotify…</span>
                        </div>
                        <div className="mt-5 flex items-center gap-4">
                          <div className="h-24 w-24 shrink-0 animate-pulse rounded-xl bg-white/10" />
                          <div className="flex-1 space-y-2.5">
                            <div className="h-3 w-2/3 animate-pulse rounded bg-white/10" />
                            <div className="h-6 w-1/2 animate-pulse rounded bg-white/15" />
                            <div className="h-3.5 w-1/3 animate-pulse rounded bg-emerald-300/15" />
                            <div className="mt-3 flex gap-2">
                              <div className="h-8 w-40 animate-pulse rounded-xl bg-emerald-400/20" />
                              <div className="h-8 w-28 animate-pulse rounded-xl bg-white/10" />
                            </div>
                          </div>
                        </div>
                        <div className="mt-4 h-16 w-full animate-pulse rounded-xl bg-white/[0.06]" />
                      </motion.div>
                    ) : !result ? (
                      <motion.div
                        key="empty-state"
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        exit={{ opacity: 0, y: -6 }}
                        transition={{ duration: 0.18 }}
                        className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-emerald-300/25 bg-white/[0.03] px-6 py-14 text-center"
                      >
                        <Disc3 className="h-10 w-10 text-emerald-300/65" />
                        <h2 className="mt-3 font-[family-name:var(--font-display)] text-lg font-semibold text-white">
                          Pega un enlace de YouTube para empezar
                        </h2>
                        <p className="mt-1.5 max-w-md text-xs leading-relaxed text-emerald-100/70">
                          Funciona con videos de una canción (cualquier género), recopilatorios
                          de openings/endings con timestamps en descripción o comentarios, o
                          playlists enteras de YouTube.
                        </p>
                      </motion.div>
                    ) : isSingleMode && singleItem ? (
                      <motion.div
                        key={`single-${result.source.url ?? result.source.title}`}
                        initial={{ opacity: 0, y: 10 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: -6 }}
                        transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
                        className="min-w-0"
                      >
                        <SingleTrackView
                          source={result.source}
                          extractedTitle={singleItem.extracted.title}
                          extractedArtist={singleItem.extracted.artist}
                          track={singleItem.bestMatch}
                          targetPlaylist={targetPlaylist}
                          adding={adding}
                          onAddTrack={(track) => handleAddTracks([track])}
                        />
                      </motion.div>
                    ) : (
                      <motion.div
                        key={`batch-${result.source.url ?? result.source.title}`}
                        initial={{ opacity: 0, y: 10 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: -6 }}
                        transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
                        className="flex min-h-0 min-w-0 flex-1 flex-col"
                      >
                        <BatchTrackView
                          source={result.source}
                          items={result.items}
                          targetPlaylist={targetPlaylist}
                          addingBatch={adding}
                          addingTrackId={addingTrackId}
                          loadingMore={loadingMore}
                          onSwapMatch={handleSwapMatch}
                          onAddBatch={handleAddTracks}
                          onAddSingle={(track) => handleAddTracks([track], track.id)}
                          onLoadMore={handleLoadMorePlaylist}
                        />
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>

                {/* Right Side Panel (Alternatives + History) */}
                <SidePanel
                  alternatives={singleItem?.alternatives ?? []}
                  history={history}
                  onPickAlternative={(alt) => {
                    if (singleItem) handleSwapMatch(singleItem.index, alt);
                  }}
                  onSelectHistoryUrl={(histUrl) => {
                    setUrl(histUrl);
                    handleResolve({ url: histUrl });
                  }}
                />
              </div>
            </div>
          )}
        </main>
      </div>

      {/* Floating Toasts (zero layout shift!) */}
      <div className="pointer-events-none fixed right-5 bottom-5 z-50 flex max-w-sm flex-col items-end gap-2.5">
        <AnimatePresence>
          {error && (
            <motion.div
              key="floating-error"
              initial={{ opacity: 0, y: 14, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 10, scale: 0.96 }}
              transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
              className="pointer-events-auto flex items-center gap-2.5 rounded-xl border border-rose-400/45 bg-[#2a1224]/95 px-4 py-3 text-xs font-medium text-rose-100 shadow-[0_14px_38px_rgba(0,0,0,0.5)] backdrop-blur-md"
            >
              <AlertCircle className="h-4 w-4 shrink-0 text-rose-300" />
              <span className="leading-snug">{error}</span>
              <button
                type="button"
                onClick={() => setError(null)}
                aria-label="Cerrar error"
                className="ml-1 rounded-md p-0.5 text-rose-200/75 transition hover:bg-white/10 hover:text-white"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </motion.div>
          )}

          {toast && (
            <motion.div
              key="floating-toast"
              initial={{ opacity: 0, y: 14, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 10, scale: 0.96 }}
              transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
              className="pointer-events-auto flex items-center gap-2.5 rounded-xl border border-emerald-300/45 bg-[#0c2926]/95 px-4 py-3 text-xs font-medium text-emerald-100 shadow-[0_14px_38px_rgba(4,24,22,0.6)] backdrop-blur-md"
            >
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-300" />
              <span className="leading-snug">{toast}</span>
              <button
                type="button"
                onClick={() => setToast(null)}
                aria-label="Cerrar aviso"
                className="ml-1 rounded-md p-0.5 text-emerald-200/70 transition hover:bg-white/10 hover:text-white"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
}
