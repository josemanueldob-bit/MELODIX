/*
 * SPDX-License-Identifier: GPL-3.0-or-later
 * Copyright (C) 2026 Colaboradores de MeloDix
 */

import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import {
  Check,
  Download,
  GripVertical,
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
import { triggerHaptic } from '../utils/haptics';
import { formatDuration } from '../utils/playerLogic';

const FALLBACK_ART = '/pwa-512x512.png';
const LONG_PRESS_REORDER_MS = 320;
const MOVE_CANCEL_THRESHOLD_PX = 10;

interface TrackListProps {
  tracks: Track[];
  currentTrackId: string | null;
  isPlaying: boolean;
  favoriteIds: string[];
  activeView: NavView;
  searchQuery: string;
  onPlayTrack: (track: Track, openLyrics?: boolean) => void;
  onPrefetchTrack?: (track: Track, allowAudioBytes?: boolean) => void;
  onToggleFavorite: (trackId: string) => void;
  onOpenAddToPlaylist: (track: Track) => void;
  onRemoveFromPlaylist?: (trackId: string) => void;
  onReorderTrack?: (fromTrackId: string, toTrackId: string) => void;
  onResetFilters: () => void;
  onGoToExplore: () => void;
  onOpenArtist: (artistName: string, artistId?: string) => void;
}

interface DragState {
  activeId: string;
  activeIdx: number;
  targetId: string;
  targetIdx: number;
  offsetY: number;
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
  onReorderTrack,
  onResetFilters,
  onGoToExplore,
  onOpenArtist,
}: TrackListProps) {
  const favSet = new Set(favoriteIds);
  const [offlineIds, setOfflineIds] = useState<Set<string>>(() => new Set(getOfflineTrackIds()));
  const [downloadingIds, setDownloadingIds] = useState<Set<string>>(() => new Set());
  const [offlineMsg, setOfflineMsg] = useState('');
  const [dragState, setDragState] = useState<DragState | null>(null);

  const canReorder =
    activeView.type === 'playlist' && Boolean(onReorderTrack) && tracks.length > 1;

  const listRef = useRef<HTMLDivElement | null>(null);
  const pressTimerRef = useRef<number | null>(null);
  const suppressClickUntilRef = useRef(0);
  const gestureRef = useRef<{
    pointerId: number;
    trackId: string;
    trackIdx: number;
    startX: number;
    startY: number;
    lastY: number;
    dragging: boolean;
    targetId: string;
    targetIdx: number;
    scrollEl: HTMLElement | null;
  } | null>(null);
  const tracksRef = useRef(tracks);
  tracksRef.current = tracks;
  const onReorderRef = useRef(onReorderTrack);
  onReorderRef.current = onReorderTrack;

  useEffect(() => {
    const sync = () => setOfflineIds(new Set(getOfflineTrackIds()));
    sync();
    return subscribeOfflineCache(sync);
  }, []);

  // Silently warm URL resolution (metadata only) for the top 3 visible stream tracks
  useEffect(() => {
    if (!onPrefetchTrack || tracks.length === 0) return;
    const candidates = tracks.filter((t) => t.sourceType === 'stream' && !t.streamUrl).slice(0, 3);
    if (candidates.length === 0) return;
    const timer = window.setTimeout(() => {
      for (const t of candidates) {
        onPrefetchTrack(t, false);
      }
    }, 320);
    return () => window.clearTimeout(timer);
  }, [tracks, onPrefetchTrack]);

  const clearPressTimer = () => {
    if (pressTimerRef.current !== null) {
      window.clearTimeout(pressTimerRef.current);
      pressTimerRef.current = null;
    }
  };

  useEffect(() => {
    const findScrollParent = (el: HTMLElement | null): HTMLElement | null => {
      let cur = el?.parentElement ?? null;
      while (cur) {
        const style = window.getComputedStyle(cur);
        if (/(auto|scroll)/.test(style.overflowY) && cur.scrollHeight > cur.clientHeight) {
          return cur;
        }
        cur = cur.parentElement;
      }
      return null;
    };

    const resolveTargetRow = (clientX: number, clientY: number) => {
      const container = listRef.current;
      if (!container) return null;
      const rows = Array.from(container.querySelectorAll<HTMLElement>('[data-track-id]'));
      if (rows.length === 0) return null;

      // Hit test by vertical band so dragging smoothly tracks even if pointer moves slightly sideways
      for (let i = 0; i < rows.length; i += 1) {
        const rect = rows[i].getBoundingClientRect();
        if (clientY >= rect.top && clientY <= rect.bottom) {
          const id = rows[i].getAttribute('data-track-id');
          if (id) return { id, idx: i };
        }
      }
      const firstRect = rows[0].getBoundingClientRect();
      if (clientY < firstRect.top) {
        const id = rows[0].getAttribute('data-track-id');
        if (id) return { id, idx: 0 };
      }
      const lastRect = rows[rows.length - 1].getBoundingClientRect();
      if (clientY > lastRect.bottom) {
        const id = rows[rows.length - 1].getAttribute('data-track-id');
        if (id) return { id, idx: rows.length - 1 };
      }
      // Fallback using elementFromPoint
      const hit = document.elementFromPoint(clientX, clientY)?.closest('[data-track-id]');
      const hitId = hit?.getAttribute('data-track-id');
      if (hitId) {
        const hitIdx = tracksRef.current.findIndex((t) => t.id === hitId);
        if (hitIdx >= 0) return { id: hitId, idx: hitIdx };
      }
      return null;
    };

    const handleMove = (e: PointerEvent) => {
      const g = gestureRef.current;
      if (!g || e.pointerId !== g.pointerId) return;

      const dx = Math.abs(e.clientX - g.startX);
      const dy = Math.abs(e.clientY - g.startY);

      if (!g.dragging) {
        if (dx > MOVE_CANCEL_THRESHOLD_PX || dy > MOVE_CANCEL_THRESHOLD_PX) {
          clearPressTimer();
          gestureRef.current = null;
        }
        return;
      }

      if (e.cancelable) e.preventDefault();
      g.lastY = e.clientY;

      // Edge auto-scroll while dragging near top or bottom of scroll container
      const scrollEl = g.scrollEl ?? findScrollParent(listRef.current);
      if (scrollEl) {
        g.scrollEl = scrollEl;
        const rect = scrollEl.getBoundingClientRect();
        const edgePx = 68;
        if (e.clientY < rect.top + edgePx) {
          scrollEl.scrollTop -= Math.max(4, Math.round((rect.top + edgePx - e.clientY) / 4));
        } else if (e.clientY > rect.bottom - edgePx) {
          scrollEl.scrollTop += Math.max(4, Math.round((e.clientY - (rect.bottom - edgePx)) / 4));
        }
      }

      const target = resolveTargetRow(e.clientX, e.clientY);
      if (target) {
        if (target.id !== g.targetId) {
          triggerHaptic(6);
        }
        g.targetId = target.id;
        g.targetIdx = target.idx;
      }

      setDragState({
        activeId: g.trackId,
        activeIdx: g.trackIdx,
        targetId: g.targetId,
        targetIdx: g.targetIdx,
        offsetY: Math.round(e.clientY - g.startY),
      });
    };

    const finishDrag = (cancelled: boolean, pointerId?: number) => {
      const g = gestureRef.current;
      if (!g) return;
      if (pointerId !== undefined && g.pointerId !== pointerId) return;

      clearPressTimer();
      gestureRef.current = null;

      if (g.dragging) {
        suppressClickUntilRef.current = Date.now() + 450;
        if (!cancelled && g.targetId && g.targetId !== g.trackId) {
          onReorderRef.current?.(g.trackId, g.targetId);
          triggerHaptic(12);
        }
        setDragState(null);
      }
    };

    const handleUp = (e: PointerEvent) => finishDrag(false, e.pointerId);
    const handleCancel = (e: PointerEvent) => finishDrag(true, e.pointerId);
    const handleTouchMove = (e: TouchEvent) => {
      if (gestureRef.current?.dragging && e.cancelable) {
        e.preventDefault();
      }
    };

    window.addEventListener('pointermove', handleMove, { passive: false });
    window.addEventListener('pointerup', handleUp);
    window.addEventListener('pointercancel', handleCancel);
    window.addEventListener('touchmove', handleTouchMove, { passive: false });

    return () => {
      clearPressTimer();
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleUp);
      window.removeEventListener('pointercancel', handleCancel);
      window.removeEventListener('touchmove', handleTouchMove);
    };
  }, []);

  const handleRowPointerDown = (
    e: ReactPointerEvent<HTMLDivElement>,
    track: Track,
    idx: number,
  ) => {
    onPrefetchTrack?.(track);
    if (!canReorder) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;

    const target = e.target as HTMLElement | null;
    // Do not start long-press reorder if user pressed directly on action buttons (heart/download/trash/etc.)
    if (target?.closest('[data-no-drag="true"]')) return;

    clearPressTimer();
    const pointerId = e.pointerId;
    const startX = e.clientX;
    const startY = e.clientY;
    const isGripHandle = Boolean(target?.closest('[data-drag-handle="true"]'));

    gestureRef.current = {
      pointerId,
      trackId: track.id,
      trackIdx: idx,
      startX,
      startY,
      lastY: startY,
      dragging: false,
      targetId: track.id,
      targetIdx: idx,
      scrollEl: null,
    };

    const activateDrag = () => {
      const g = gestureRef.current;
      if (!g || g.pointerId !== pointerId || g.trackId !== track.id) return;
      g.dragging = true;
      suppressClickUntilRef.current = Date.now() + 800;
      triggerHaptic(18);
      setDragState({
        activeId: track.id,
        activeIdx: idx,
        targetId: track.id,
        targetIdx: idx,
        offsetY: 0,
      });
    };

    if (isGripHandle) {
      activateDrag();
    } else {
      pressTimerRef.current = window.setTimeout(activateDrag, LONG_PRESS_REORDER_MS);
    }
  };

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

  const shouldSuppressClick = () => Date.now() < suppressClickUntilRef.current;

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
    <div
      className={`rounded-xl border border-[#282142] bg-[#130F21] overflow-hidden ${
        dragState ? 'select-none' : ''
      }`}
    >
      {offlineMsg && (
        <div className="px-4 py-2 border-b border-[#282142] bg-[#1B1330] text-xs font-medium text-[#E9D5FF]">
          {offlineMsg}
        </div>
      )}
      {dragState && (
        <div className="px-4 py-1.5 border-b border-[#A855F7]/35 bg-[#21153D] text-[11px] font-medium text-[#E9D5FF]">
          Desliza hacia arriba o abajo y suelta para colocar la canción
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

      <div ref={listRef} className="divide-y divide-[#1D1733]">
        {tracks.map((track, idx) => {
          const isCurrent = track.id === currentTrackId;
          const isFav = favSet.has(track.id);
          const isDragged = dragState?.activeId === track.id;
          const isDropTarget =
            Boolean(dragState) &&
            dragState?.targetId === track.id &&
            dragState?.activeId !== track.id;
          const dropBefore = isDropTarget && (dragState?.activeIdx ?? 0) > idx;
          const dropAfter = isDropTarget && (dragState?.activeIdx ?? 0) < idx;

          return (
            <div
              key={track.id}
              data-track-id={track.id}
              onPointerDown={(e) => handleRowPointerDown(e, track, idx)}
              onMouseEnter={() => onPrefetchTrack?.(track)}
              onContextMenu={(e) => {
                if (canReorder && (dragState || pressTimerRef.current !== null)) {
                  e.preventDefault();
                }
              }}
              style={
                isDragged
                  ? {
                      transform: `translate3d(0, ${dragState?.offsetY ?? 0}px, 0) scale(1.012)`,
                      zIndex: 30,
                      position: 'relative',
                    }
                  : undefined
              }
              className={`relative grid grid-cols-[40px_1fr_auto] md:grid-cols-[44px_minmax(220px,2fr)_minmax(140px,1.2fr)_120px_80px_118px] items-center gap-3 md:gap-4 px-3 md:px-4 py-2.5 transition-colors ${
                canReorder ? 'select-none [-webkit-touch-callout:none]' : ''
              } ${
                isDragged
                  ? 'bg-[#26174A] ring-1 ring-[#A855F7]/80 rounded-lg shadow-[0_14px_34px_rgba(0,0,0,0.6)] touch-none'
                  : isCurrent
                    ? 'bg-[#1D1733]'
                    : 'hover:bg-[#18132B]'
              }`}
            >
              {dropBefore && (
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute top-0 inset-x-2 h-0.5 rounded-full bg-[#C084FC] shadow-[0_0_8px_rgba(192,132,252,0.85)]"
                />
              )}
              {dropAfter && (
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute bottom-0 inset-x-2 h-0.5 rounded-full bg-[#C084FC] shadow-[0_0_8px_rgba(192,132,252,0.85)]"
                />
              )}

              <div className="flex items-center justify-center">
                {canReorder && isDragged ? (
                  <span
                    data-drag-handle="true"
                    className="h-8 w-8 rounded-md flex items-center justify-center text-[#E9D5FF] bg-[#9333EA]/40"
                    aria-hidden="true"
                  >
                    <GripVertical className="h-4 w-4" />
                  </span>
                ) : (
                  <button
                    type="button"
                    data-no-drag="true"
                    onClick={() => {
                      if (shouldSuppressClick()) return;
                      onPlayTrack(track);
                    }}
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
                )}
              </div>

              <div className="flex items-center gap-3 min-w-0">
                <div className="h-10 w-10 shrink-0 rounded-md overflow-hidden bg-[#1D1733] border border-[#322952] flex items-center justify-center">
                  <img
                    src={track.coverUrl || FALLBACK_ART}
                    alt={`Portada de ${track.album}`}
                    referrerPolicy="no-referrer"
                    decoding="async"
                    draggable={false}
                    onError={(e) => {
                      if (e.currentTarget.src !== window.location.origin + FALLBACK_ART) {
                        e.currentTarget.src = FALLBACK_ART;
                      }
                    }}
                    className="h-full w-full object-cover pointer-events-none"
                  />
                </div>
                <div className="min-w-0 flex-1">
                  <button
                    type="button"
                    onClick={() => {
                      if (shouldSuppressClick()) return;
                      onPlayTrack(track, true);
                    }}
                    className={`block text-left text-sm font-medium truncate w-full transition-colors ${
                      isCurrent ? 'text-[#C084FC]' : 'text-[#F5F3FF] hover:text-[#C084FC]'
                    }`}
                  >
                    {track.title}
                  </button>
                  <p className="text-xs text-[#A79EC4] truncate">
                    <button
                      type="button"
                      data-no-drag="true"
                      onClick={() => {
                        if (shouldSuppressClick()) return;
                        onOpenArtist(track.artist, track.artistBrowseId);
                      }}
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

              <div className="flex items-center justify-end gap-1" data-no-drag="true">
                {canReorder && (
                  <span
                    data-drag-handle="true"
                    title="Mantén pulsado y arrastra para mover"
                    aria-hidden="true"
                    className="hidden sm:inline-flex p-1 text-[#6F6390] hover:text-[#C084FC] cursor-grab active:cursor-grabbing"
                  >
                    <GripVertical className="h-3.5 w-3.5" />
                  </span>
                )}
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
