import { ArrowLeft, LogOut, Music2, RefreshCw } from 'lucide-react';
import type { AuthStatusResponse } from '@/types';

interface HeaderProps {
  auth: AuthStatusResponse | null;
  syncing: boolean;
  onSync: () => void;
  onLogout: () => void;
}

export function Header({ auth, syncing, onSync, onLogout }: HeaderProps) {
  const user = auth?.user;
  const hubUrl = auth?.hubUrl || 'https://gloodbuster.dev';

  return (
    <header className="flex flex-wrap items-center justify-between gap-3 border-b border-emerald-300/15 pb-3.5">
      <div className="flex items-center gap-3">
        <div className="grid h-10 w-10 place-items-center rounded-xl bg-gradient-to-br from-emerald-300 via-emerald-400 to-teal-500 text-[#052019] shadow-[0_0_24px_rgba(52,211,153,0.42)]">
          <Music2 className="h-5 w-5 stroke-[2.4]" />
        </div>
        <div>
          <div className="flex items-center gap-2">
            <h1 className="font-[family-name:var(--font-display)] text-lg font-bold tracking-tight text-white sm:text-xl">
              YouTube → Spotify
            </h1>
            <span className="rounded-full border border-emerald-300/30 bg-emerald-400/15 px-2 py-0.5 font-mono text-[10px] font-semibold text-emerald-200">
              MUSIC
            </span>
          </div>
          <p className="font-mono text-[11px] text-emerald-200/75">
            {user
              ? `${user.playlistCount} playlists · ${user.cachedTracks} canciones en caché`
              : 'GloodBuster Music Bridge'}
          </p>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <a
          href={hubUrl}
          className="inline-flex items-center gap-1.5 rounded-xl border border-violet-300/25 bg-purple-500/15 px-3 py-1.5 font-mono text-[11px] font-medium text-violet-200 transition hover:border-violet-200/50 hover:bg-purple-500/25 hover:text-white"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          GloodBuster Hub
        </a>

        {user && (
          <>
            <button
              type="button"
              onClick={onSync}
              disabled={syncing}
              title="Re-sincronizar tus playlists de Spotify para detectar duplicados"
              className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-300/25 bg-white/[0.06] px-3 py-1.5 font-mono text-[11px] font-medium text-emerald-100 transition hover:border-emerald-300/50 hover:bg-emerald-400/15 disabled:opacity-60"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${syncing ? 'animate-spin' : ''}`} />
              {syncing ? 'Sincronizando…' : 'Sync'}
            </button>

            <div className="inline-flex items-center gap-2 rounded-xl border border-emerald-300/20 bg-[#0c142d]/70 px-2.5 py-1">
              {user.avatarUrl ? (
                <img
                  src={user.avatarUrl}
                  alt={user.displayName}
                  className="h-6 w-6 rounded-full object-cover"
                />
              ) : (
                <span className="grid h-6 w-6 place-items-center rounded-full bg-emerald-400/25 font-mono text-[10px] font-bold text-emerald-200">
                  {user.displayName.slice(0, 2).toUpperCase()}
                </span>
              )}
              <span className="max-w-[110px] truncate text-xs font-medium text-white">
                {user.displayName}
              </span>
              <button
                type="button"
                onClick={onLogout}
                title="Cerrar sesión de Spotify"
                className="ml-0.5 rounded-md p-1 text-emerald-200/70 transition hover:bg-white/10 hover:text-white"
              >
                <LogOut className="h-3.5 w-3.5" />
              </button>
            </div>
          </>
        )}
      </div>
    </header>
  );
}
