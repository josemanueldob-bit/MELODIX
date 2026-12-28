/*
 * SPDX-License-Identifier: GPL-3.0-or-later
 * Copyright (C) 2026 Colaboradores de MeloDix
 */

import { useEffect, useState } from 'react';
import {
  ArrowLeft,
  Download,
  FileText,
  HardDrive,
  Pause,
  Play,
  Shuffle,
  Trash2,
  Wifi,
  WifiOff,
} from 'lucide-react';
import type { Playlist, Track } from '../types/music';
import {
  clearAllOfflineTracks,
  exportOfflineLrcFile,
  formatBytes,
  getOfflineCoverUrl,
  getOfflineStorageSummary,
  getOfflineTracksList,
  getWifiSyncPlaylistIds,
  removeOfflineTrack,
  setPlaylistWifiSync,
  subscribeOfflineCache,
  type OfflineTrackMeta,
} from '../services/offlineCache';
import { formatDuration } from '../utils/playerLogic';

const FALLBACK_ART = '/pwa-512x512.png';

interface OfflineDownloadsViewProps {
  currentTrackId: string | null;
  isPlaying: boolean;
  playlists?: Playlist[];
  onBack: () => void;
  onPlayTrack: (track: Track, queue: Track[], openLyrics?: boolean) => void;
  onPlayShuffled: (queue: Track[]) => void;
  onOpenArtist: (artistName: string, artistId?: string) => void;
  onGoToExplore: () => void;
}

function OfflineCoverThumb({ trackId, fallbackUrl, alt }: { trackId: string; fallbackUrl?: string; alt: string }) {
  const [src, setSrc] = useState<string>(fallbackUrl || FALLBACK_ART);

  useEffect(() => {
    let active = true;
    void getOfflineCoverUrl(trackId).then((blobUrl) => {
      if (active && blobUrl) setSrc(blobUrl);
    });
    return () => {
      active = false;
    };
  }, [trackId]);

  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => {
        if (src !== FALLBACK_ART) setSrc(FALLBACK_ART);
      }}
      className="h-full w-full object-cover"
    />
  );
}

export function OfflineDownloadsView({
  currentTrackId,
  isPlaying,
  playlists = [],
  onBack,
  onPlayTrack,
  onPlayShuffled,
  onOpenArtist,
  onGoToExplore,
}: OfflineDownloadsViewProps) {
  const [items, setItems] = useState<OfflineTrackMeta[]>(() => getOfflineTracksList());
  const [summary, setSummary] = useState(() => getOfflineStorageSummary());
  const [wifiSyncIds, setWifiSyncIds] = useState<string[]>(() => getWifiSyncPlaylistIds());
  const [confirmClear, setConfirmClear] = useState(false);
  const [toast, setToast] = useState('');

  useEffect(() => {
    const sync = () => {
      setItems(getOfflineTracksList());
      setSummary(getOfflineStorageSummary());
      setWifiSyncIds(getWifiSyncPlaylistIds());
    };
    sync();
    return subscribeOfflineCache(sync);
  }, []);

  const showToast = (msg: string) => {
    setToast(msg);
    window.setTimeout(() => {
      setToast((curr) => (curr === msg ? '' : curr));
    }, 3000);
  };

  const tracks = items.map((m) => m.track);

  return (
    <section aria-label="Descargas offline" className="flex flex-col gap-5 pb-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-2 px-3.5 py-2 rounded-full border border-[#352759] bg-[#140E24] hover:bg-[#1E1538] text-xs font-medium text-[#E9D5FF] transition-colors"
        >
          <ArrowLeft className="h-3.5 w-3.5 text-[#C084FC]" aria-hidden="true" />
          <span>Volver a Biblioteca</span>
        </button>

        {toast && (
          <div className="px-3.5 py-1.5 rounded-full border border-[#C084FC]/40 bg-[#21153D] text-xs font-medium text-[#E9D5FF]">
            {toast}
          </div>
        )}
      </div>

      {/* Hero summary */}
      <div className="rounded-3xl border border-[#2C204A] bg-gradient-to-br from-[#20133D] via-[#140E24] to-[#0E0A19] p-6 sm:p-8 flex flex-col sm:flex-row sm:items-end justify-between gap-6">
        <div className="flex items-start sm:items-center gap-4">
          <span className="h-16 w-16 sm:h-20 sm:w-20 rounded-2xl bg-[#9333EA]/20 border border-[#C084FC]/35 flex items-center justify-center text-[#C084FC] shrink-0 shadow-lg">
            <WifiOff className="h-8 w-8 sm:h-9 sm:w-9" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <p className="text-[11px] font-mono uppercase tracking-[0.14em] text-[#C084FC]">
              Caché local · Audio + Portada + .lrc
            </p>
            <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-[#F5F3FF] mt-0.5">
              Descargas offline
            </h2>
            <p className="text-xs sm:text-sm text-[#A79EC4] mt-1 flex flex-wrap items-center gap-2 font-mono tabular-nums">
              <span>
                {summary.count} {summary.count === 1 ? 'pista guardada' : 'pistas guardadas'}
              </span>
              <span aria-hidden="true">·</span>
              <span className="inline-flex items-center gap-1">
                <HardDrive className="h-3.5 w-3.5 text-[#C084FC]" aria-hidden="true" />
                {formatBytes(summary.totalBytes)}
              </span>
            </p>
          </div>
        </div>

        {tracks.length > 0 && (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => onPlayTrack(tracks[0], tracks, false)}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-[#9333EA] hover:bg-[#A855F7] text-white text-xs sm:text-sm font-semibold transition-colors"
            >
              <Play className="h-4 w-4 fill-current" />
              <span>Reproducir todo</span>
            </button>
            <button
              type="button"
              onClick={() => onPlayShuffled(tracks)}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-full border border-[#352759] bg-[#19112E] hover:bg-[#241842] text-[#E9D5FF] text-xs sm:text-sm font-medium transition-colors"
            >
              <Shuffle className="h-4 w-4 text-[#C084FC]" aria-hidden="true" />
              <span>Aleatorio</span>
            </button>
            {confirmClear ? (
              <button
                type="button"
                onClick={() => {
                  void clearAllOfflineTracks().then(() => {
                    setConfirmClear(false);
                    showToast('Se han borrado todas las descargas offline.');
                  });
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-full bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold transition-colors"
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Confirmar borrado</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setConfirmClear(true);
                  window.setTimeout(() => setConfirmClear(false), 4500);
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-full border border-white/15 bg-white/5 hover:bg-rose-500/20 hover:border-rose-400/40 text-xs font-medium text-white/80 hover:text-rose-200 transition-colors"
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Vaciar</span>
              </button>
            )}
          </div>
        )}
      </div>

      {playlists.length > 0 && (
        <div className="rounded-2xl border border-[#282142] bg-[#130F21] p-4 sm:p-5 flex flex-col gap-3">
          <div className="flex items-center gap-2 text-xs font-medium text-[#E9D5FF]">
            <Wifi className="h-4 w-4 text-[#C084FC]" aria-hidden="true" />
            <span>Auto-descarga en Wi-Fi por playlist</span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
            {playlists.map((pl) => {
              const enabled = wifiSyncIds.includes(pl.id);
              return (
                <button
                  key={pl.id}
                  type="button"
                  onClick={() => {
                    const next = setPlaylistWifiSync(pl.id, !enabled);
                    setWifiSyncIds(next);
                    showToast(
                      !enabled
                        ? `«${pl.name}» se descargará automáticamente en Wi-Fi.`
                        : `Auto-descarga desactivada para «${pl.name}».`,
                    );
                  }}
                  className={`flex items-center justify-between gap-2 px-3 py-2 rounded-xl border text-left text-xs transition-colors ${
                    enabled
                      ? 'border-[#C084FC]/50 bg-[#9333EA]/20 text-[#F5F3FF]'
                      : 'border-[#2B2246] bg-[#17112A] text-[#A79EC4] hover:text-white'
                  }`}
                >
                  <span className="truncate font-medium">{pl.name}</span>
                  <span className="shrink-0 font-mono text-[10px] uppercase tracking-wider text-[#C084FC]">
                    {enabled ? 'Wi-Fi ON' : 'OFF'}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {items.length === 0 ? (
        <div className="rounded-2xl border border-[#282142] bg-[#130F21] px-6 py-16 text-center flex flex-col items-center gap-3">
          <span className="flex h-12 w-12 items-center justify-center rounded-xl bg-[#1D1733] text-[#C084FC]">
            <Download className="h-6 w-6" aria-hidden="true" />
          </span>
          <h3 className="font-display text-lg font-semibold text-[#F5F3FF]">
            Aún no tienes canciones offline
          </h3>
          <p className="max-w-md text-sm text-[#A79EC4]">
            Pulsa el icono de descarga en cualquier canción, en la vista de Letras o el botón «Descargar álbum» para escucharlas sin conexión con su portada y archivo `.lrc`.
          </p>
          <button
            type="button"
            onClick={onGoToExplore}
            className="mt-2 px-5 py-2.5 rounded-full bg-[#9333EA] hover:bg-[#A855F7] text-white text-xs sm:text-sm font-semibold transition-colors"
          >
            Ir a Explorar
          </button>
        </div>
      ) : (
        <div className="rounded-2xl border border-[#282142] bg-[#130F21] overflow-hidden divide-y divide-[#1D1733]">
          {items.map((item, idx) => {
            const isCurrent = item.id === currentTrackId;
            return (
              <div
                key={item.id}
                className={`flex items-center gap-3 px-3.5 sm:px-4 py-3 transition-colors ${
                  isCurrent ? 'bg-[#1D1733]' : 'hover:bg-[#18132B]'
                }`}
              >
                <button
                  type="button"
                  onClick={() => onPlayTrack(item.track, tracks, false)}
                  aria-label={
                    isCurrent && isPlaying
                      ? `Pausar ${item.track.title}`
                      : `Reproducir ${item.track.title} offline`
                  }
                  className={`h-8 w-8 rounded-md flex items-center justify-center shrink-0 transition-colors ${
                    isCurrent
                      ? 'bg-[#9333EA] text-white'
                      : 'text-[#A79EC4] hover:bg-[#241C3F] hover:text-white'
                  }`}
                >
                  {isCurrent && isPlaying ? (
                    <Pause className="h-3.5 w-3.5 fill-current" />
                  ) : isCurrent ? (
                    <Play className="h-3.5 w-3.5 fill-current ml-0.5" />
                  ) : (
                    <span className="font-mono text-xs tabular-nums">{idx + 1}</span>
                  )}
                </button>

                <div className="h-11 w-11 rounded-lg overflow-hidden border border-[#322952] bg-[#1D1733] shrink-0">
                  <OfflineCoverThumb
                    trackId={item.id}
                    fallbackUrl={item.track.coverUrl}
                    alt={`Portada de ${item.track.album || item.track.title}`}
                  />
                </div>

                <div className="min-w-0 flex-1">
                  <button
                    type="button"
                    onClick={() => onPlayTrack(item.track, tracks, true)}
                    className={`block text-left text-sm font-semibold truncate w-full transition-colors ${
                      isCurrent ? 'text-[#C084FC]' : 'text-[#F5F3FF] hover:text-[#C084FC]'
                    }`}
                  >
                    {item.track.title}
                  </button>
                  <p className="text-xs text-[#A79EC4] truncate mt-0.5">
                    <button
                      type="button"
                      onClick={() => onOpenArtist(item.track.artist, item.track.artistBrowseId)}
                      className="hover:text-white hover:underline"
                    >
                      {item.track.artist}
                    </button>
                    <span className="hidden sm:inline"> · {item.track.album}</span>
                  </p>
                </div>

                <div className="hidden md:flex items-center gap-2 font-mono text-[11px] tabular-nums text-[#A79EC4] shrink-0">
                  {item.hasSyncedLrc && (
                    <span className="px-2 py-0.5 rounded-md border border-[#C084FC]/35 bg-[#9333EA]/15 text-[#E9D5FF]">
                      .LRC
                    </span>
                  )}
                  <span>{formatBytes(item.audioSizeBytes + item.coverSizeBytes)}</span>
                  <span>·</span>
                  <span>{formatDuration(item.track.durationSec)}</span>
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  {item.hasLyrics && (
                    <button
                      type="button"
                      onClick={() => {
                        void exportOfflineLrcFile(item.id).then((ok) => {
                          showToast(ok ? 'Archivo de letra exportado.' : 'Sin letra disponible.');
                        });
                      }}
                      title={item.hasSyncedLrc ? 'Exportar letra (.lrc)' : 'Exportar letra (.txt)'}
                      aria-label={`Exportar letra de ${item.track.title}`}
                      className="p-2 rounded-lg text-[#A79EC4] hover:text-[#E9D5FF] hover:bg-[#241C3F] transition-colors"
                    >
                      <FileText className="h-4 w-4" aria-hidden="true" />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      void removeOfflineTrack(item.id).then(() => {
                        showToast(`Eliminada "${item.track.title}" de descargas offline.`);
                      });
                    }}
                    title="Eliminar descarga offline"
                    aria-label={`Eliminar "${item.track.title}" de descargas offline`}
                    className="p-2 rounded-lg text-[#8B7FA8] hover:text-[#F87171] hover:bg-[#241C3F] transition-colors"
                  >
                    <Trash2 className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
