/*
 * SPDX-License-Identifier: GPL-3.0-or-later
 * Copyright (C) 2026 Colaboradores de MeloDix
 */

import { useEffect, useState } from 'react';
import {
  Check,
  Download,
  Heart,
  ListPlus,
  Loader2,
  Music2,
  Pause,
  Play,
  Plus,
  Trash2,
} from 'lucide-react';
import type { NavView, Track } from '../types/music';
import {
  downloadTrackOffline,
  getOfflineTrackIds,
  removeOfflineTrack,
  subscribeOfflineCache,
} from '../services/offlineCache';
import { formatDuration } from '../utils/playerLogic';

const FALLBACK_ART = '/pwa-512x512.png';

interface TrackListProps {
  tracks: Track[];
  currentTrackId: string | null;
  isPlaying: boolean;
  favoriteIds: string[];
  activeView: NavView;
  searchQuery: string;
  onPlayTrack: (track: Track, openLyrics?: boolean) => void;
  onPrefetchTrack?: (track: Track) => void;
  onToggleFavorite: (trackId: string) => void;
  onOpenAddToPlaylist: (track: Track) => void;
  onRemoveFromPlaylist?: (trackId: string) => void;
  onResetFilters: () => void;
  onGoToExplore: () => void;
  onOpenArtist: (artistName: string, artistId?: string) => void;
}

export function TrackList({
  tracks,
  currentTrackId,
  isPlaying,
  favoriteIds,
  activeView,
  searchQuery,
  onPlayTrack,
  onPrefetchTrack,
  onToggleFavorite,
  onOpenAddToPlaylist,
  onRemoveFromPlaylist,
  onResetFilters,
  onGoToExplore,
  onOpenArtist,
}: TrackListProps) {
  const favSet = new Set(favoriteIds);
  const [offlineIds, setOfflineIds] = useState<Set<string>>(() => new Set(getOfflineTrackIds()));
  const [downloadingIds, setDownloadingIds] = useState<Set<string>>(() => new Set());
  const [offlineMsg, setOfflineMsg] = useState('');

  useEffect(() => {
    const sync = () => setOfflineIds(new Set(getOfflineTrackIds()));
    sync();
    return subscribeOfflineCache(sync);
  }, []);

  const showOfflineMsg = (msg: string) => {
    setOfflineMsg(msg);
    window.setTimeout(() => setOfflineMsg((c) => (c === msg ? '' : c)), 3000);
  };

  const handleToggleOffline = async (track: Track) => {
    if (offlineIds.has(track.id)) {
      await removeOfflineTrack(track.id);
      showOfflineMsg(`"${track.title}" eliminada de descargas offline.`);
      return;
    }
    setDownloadingIds((prev) => new Set(prev).add(track.id));
    try {
      await downloadTrackOffline(track);
      showOfflineMsg(`"${track.title}" descargada offline (+ .lrc).`);
    } catch (err) {
      showOfflineMsg(err instanceof Error ? err.message : 'No se pudo descargar esta canción.');
    } finally {
      setDownloadingIds((prev) => {
        const next = new Set(prev);
        next.delete(track.id);
        return next;
      });
    }
  };

  if (tracks.length === 0) {
    let title = 'No hay pistas guardadas en esta vista';
    let description = 'Explora los lanzamientos en vivo y marca canciones o añádelas a tus listas.';
    let actionLabel = 'Ir a Explorar';
    let onAction = onGoToExplore;

    if (searchQuery.trim()) {
      title = `Sin resultados para "${searchQuery.trim()}"`;
      description = 'Prueba con otro título, artista, álbum o restablece los filtros actuales.';
      actionLabel = 'Limpiar búsqueda';
      onAction = onResetFilters;
    } else if (activeView.type === 'favorites') {
      title = 'Aún no tienes pistas favoritas';
      description = 'Marca el corazón en cualquier canción para guardarla aquí al instante.';
      actionLabel = 'Explorar música';
      onAction = onGoToExplore;
    } else if (activeView.type === 'playlist') {
      title = 'Esta lista está vacía';
      description = 'Añade canciones desde Explorar o Inicio usando el botón de lista en cada pista.';
      actionLabel = 'Explorar canciones';
      onAction = onGoToExplore;
    }

    return (
      <div className="rounded-xl border border-[#282142] bg-[#130F21] px-6 py-14 text-center flex flex-col items-center gap-3">
        <span className="flex h-11 w-11 items-center justify-center rounded-lg bg-[#1D1733] text-[#C084FC]">
          <Music2 className="h-5 w-5" aria-hidden="true" />
        </span>
        <h3 className="font-display text-lg font-semibold text-[#F5F3FF]">{title}</h3>
        <p className="max-w-md text-sm text-[#A79EC4]">{description}</p>
        <button
          type="button"
          onClick={onAction}
          className="mt-2 px-4 py-2 rounded-lg bg-[#9333EA] hover:bg-[#7E22CE] text-white text-sm font-semibold transition-colors whitespace-nowrap"
        >
          {actionLabel}
        </button>
      </div>
    );
  }

  return (
    <div className="rounded-xl border border-[#282142] bg-[#130F21] overflow-hidden">
      {offlineMsg && (
        <div className="px-4 py-2 border-b border-[#282142] bg-[#1B1330] text-xs font-medium text-[#E9D5FF]">
          {offlineMsg}
        </div>
      )}
      <div className="hidden md:grid grid-cols-[44px_minmax(220px,2fr)_minmax(140px,1.2fr)_120px_80px_118px] items-center gap-4 px-4 py-3 border-b border-[#282142] text-xs font-medium text-[#A79EC4]">
        <span className="text-center">#</span>
        <span>Título</span>
        <span>Álbum</span>
        <span>Género</span>
        <span className="text-right">Duración</span>
        <span className="text-right">Acciones</span>
      </div>

      <div className="divide-y divide-[#1D1733]">
        {tracks.map((track, idx) => {
          const isCurrent = track.id === currentTrackId;
          const isFav = favSet.has(track.id);

          return (
            <div
              key={track.id}
              data-track-id={track.id}
              onPointerDown={() => onPrefetchTrack?.(track)}
              onMouseEnter={() => onPrefetchTrack?.(track)}
              className={`grid grid-cols-[40px_1fr_auto] md:grid-cols-[44px_minmax(220px,2fr)_minmax(140px,1.2fr)_120px_80px_118px] items-center gap-3 md:gap-4 px-3 md:px-4 py-2.5 transition-colors ${
                isCurrent ? 'bg-[#1D1733]' : 'hover:bg-[#18132B]'
              }`}
            >
              <div className="flex items-center justify-center">
                <button
                  type="button"
                  onClick={() => onPlayTrack(track)}
                  aria-label={
                    isCurrent && isPlaying
                      ? `Pausar "${track.title}"`
                      : `Reproducir "${track.title}"`
                  }
                  className={`h-8 w-8 rounded-md flex items-center justify-center transition-colors ${
                    isCurrent
                      ? 'bg-[#9333EA] text-white'
                      : 'text-[#A79EC4] hover:bg-[#241C3F] hover:text-[#F5F3FF]'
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
              </div>

              <div className="flex items-center gap-3 min-w-0">
                <div className="h-10 w-10 shrink-0 rounded-md overflow-hidden bg-[#1D1733] border border-[#322952] flex items-center justify-center">
                  <img
                    src={track.coverUrl || FALLBACK_ART}
                    alt={`Portada de ${track.album}`}
                    referrerPolicy="no-referrer"
                    onError={(e) => {
                      if (e.currentTarget.src !== window.location.origin + FALLBACK_ART) {
                        e.currentTarget.src = FALLBACK_ART;
                      }
                    }}
                    className="h-full w-full object-cover"
                  />
                </div>
                <div className="min-w-0">
                  <button
                    type="button"
                    onClick={() => onPlayTrack(track, true)}
                    className={`block text-left text-sm font-medium truncate w-full transition-colors ${
                      isCurrent ? 'text-[#C084FC]' : 'text-[#F5F3FF] hover:text-[#C084FC]'
                    }`}
                  >
                    {track.title}
                  </button>
                  <p className="text-xs text-[#A79EC4] truncate">
                    <button
                      type="button"
                      onClick={() => onOpenArtist(track.artist, track.artistBrowseId)}
                      className="hover:text-[#F5F3FF] hover:underline transition-colors"
                    >
                      {track.artist}
                    </button>
                    <span className="md:hidden"> · {formatDuration(track.durationSec)}</span>
                  </p>
                </div>
              </div>

              <div className="hidden md:block text-sm text-[#DDD6FE] truncate">{track.album}</div>

              <div className="hidden md:block text-xs text-[#A79EC4] truncate">{track.genre}</div>

              <div className="hidden md:block text-right font-mono text-xs tabular-nums text-[#A79EC4]">
                {formatDuration(track.durationSec)}
              </div>

              <div className="flex items-center justify-end gap-1">
                <button
                  type="button"
                  onClick={() => onToggleFavorite(track.id)}
                  aria-label={
                    isFav
                      ? `Quitar "${track.title}" de favoritos`
                      : `Marcar "${track.title}" como favorita`
                  }
                  aria-pressed={isFav}
                  className={`p-2 rounded-md transition-colors ${
                    isFav
                      ? 'text-[#C084FC] hover:bg-[#241C3F]'
                      : 'text-[#8B7FA8] hover:text-[#F5F3FF] hover:bg-[#241C3F]'
                  }`}
                >
                  <Heart className={`h-4 w-4 ${isFav ? 'fill-current' : ''}`} />
                </button>

                <button
                  type="button"
                  onClick={() => void handleToggleOffline(track)}
                  disabled={downloadingIds.has(track.id)}
                  title={
                    offlineIds.has(track.id)
                      ? 'Guardada offline (pulsa para eliminar)'
                      : 'Descargar offline (audio + .lrc)'
                  }
                  aria-label={
                    offlineIds.has(track.id)
                      ? `Eliminar "${track.title}" de descargas offline`
                      : `Descargar "${track.title}" offline`
                  }
                  className={`p-2 rounded-md transition-colors ${
                    offlineIds.has(track.id)
                      ? 'text-emerald-300 hover:bg-[#241C3F]'
                      : 'text-[#8B7FA8] hover:text-[#F5F3FF] hover:bg-[#241C3F]'
                  }`}
                >
                  {downloadingIds.has(track.id) ? (
                    <Loader2 className="h-4 w-4 animate-spin text-[#C084FC]" aria-hidden="true" />
                  ) : offlineIds.has(track.id) ? (
                    <Check className="h-4 w-4" aria-hidden="true" />
                  ) : (
                    <Download className="h-4 w-4" aria-hidden="true" />
                  )}
                </button>

                {activeView.type === 'playlist' && onRemoveFromPlaylist ? (
                  <button
                    type="button"
                    onClick={() => onRemoveFromPlaylist(track.id)}
                    aria-label={`Quitar "${track.title}" de esta lista`}
                    className="p-2 rounded-md text-[#8B7FA8] hover:text-[#F87171] hover:bg-[#241C3F] transition-colors"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => onOpenAddToPlaylist(track)}
                    aria-label={`Añadir "${track.title}" a una lista`}
                    className="p-2 rounded-md text-[#8B7FA8] hover:text-[#F5F3FF] hover:bg-[#241C3F] transition-colors"
                  >
                    {activeView.type === 'library' ? (
                      <ListPlus className="h-4 w-4" />
                    ) : (
                      <Plus className="h-4 w-4" />
                    )}
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
