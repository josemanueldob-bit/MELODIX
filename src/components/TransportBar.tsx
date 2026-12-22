/*
 * SPDX-License-Identifier: GPL-3.0-or-later
 * Copyright (C) 2026 Colaboradores de MeloDix
 */

import {
  memo,
  useCallback,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type MouseEvent,
  type PointerEvent,
} from 'react';
import {
  Heart,
  Layers,
  ListPlus,
  MicVocal,
  Moon,
  MoreHorizontal,
  Pause,
  Play,
  Radio,
  Repeat,
  Repeat1,
  Shuffle,
  SkipBack,
  SkipForward,
  SlidersHorizontal,
  ThumbsDown,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { AppLanguage, QueueVarietyMode, RepeatMode, Track } from '../types/music';
import { triggerHaptic } from '../utils/haptics';
import { getTranslations } from '../utils/i18n';
import { formatDuration } from '../utils/playerLogic';
import { usePlaybackTimeSec } from '../utils/playbackClock';

const FALLBACK_ART = '/pwa-512x512.png';

interface TransportBarProps {
  currentTrack: Track | null;
  isPlaying: boolean;
  isBuffering?: boolean;
  currentTimeSec?: number;
  volume: number;
  muted: boolean;
  shuffle: boolean;
  repeatMode: RepeatMode;
  isFavorite: boolean;
  isInPlaylist?: boolean;
  isEqualizerOpen: boolean;
  isLyricsOpen: boolean;
  onTogglePlay: () => void;
  onPrev: () => void;
  onNext: () => void;
  onSeek: (seconds: number) => void;
  onChangeVolume: (volume: number) => void;
  onToggleMute: () => void;
  onToggleShuffle: () => void;
  onCycleRepeat: () => void;
  onToggleFavorite: () => void;
  onOpenAddToPlaylist?: () => void;
  onToggleEqualizer: () => void;
  onToggleLyrics: () => void;
  onOpenNowPlaying?: () => void;
  onPrefetchNowPlaying?: () => void;
  onOpenArtist?: (artistName: string, artistId?: string) => void;
  hideOnMobile?: boolean;
  language?: AppLanguage;
  queueVarietyMode?: QueueVarietyMode;
  onCycleVarietyMode?: () => void;
  onStartRadio?: () => void;
  onDislikeCurrent?: () => void;
  onFooterElChange?: (el: HTMLElement | null) => void;
  onSheetDragBegin?: (mode: 'up' | 'down', clientY: number, seedY?: number, seedTimeMs?: number) => void;
  onSheetDragMove?: (clientY: number) => void;
  onSheetDragEnd?: (clientY: number | null, cancelled: boolean) => void;
  onOpenSleepTimer?: () => void;
  sleepTimerLabel?: string | null;
  onOpenSourceSwitcher?: () => void;
  qualityBadgeLabel?: string | null;
  qualityDowngraded?: boolean;
}

export const TransportBar = memo(function TransportBar({
  currentTrack,
  isPlaying,
  isBuffering = false,
  currentTimeSec: currentTimeSecProp,
  volume,
  muted,
  shuffle,
  repeatMode,
  isFavorite,
  isEqualizerOpen,
  isLyricsOpen,
  onTogglePlay,
  onPrev,
  onNext,
  onSeek,
  onChangeVolume,
  onToggleMute,
  onToggleShuffle,
  onCycleRepeat,
  onToggleFavorite,
  onOpenAddToPlaylist,
  onToggleEqualizer,
  onToggleLyrics,
  onOpenNowPlaying,
  onPrefetchNowPlaying,
  onOpenArtist,
  hideOnMobile = false,
  language = 'es',
  queueVarietyMode = 'balanced',
  onCycleVarietyMode,
  onStartRadio,
  onDislikeCurrent,
  onFooterElChange,
  onSheetDragBegin,
  onSheetDragMove,
  onSheetDragEnd,
  onOpenSleepTimer,
  sleepTimerLabel = null,
  onOpenSourceSwitcher,
  qualityBadgeLabel = null,
  qualityDowngraded = false,
}: TransportBarProps) {
  const liveClockSec = usePlaybackTimeSec('whole', currentTimeSecProp === undefined);
  const currentTimeSec = currentTimeSecProp ?? liveClockSec;
  const [scrubTimeSec, setScrubTimeSec] = useState<number | null>(null);
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const moreMenuRef = useRef<HTMLDivElement | null>(null);
  const scrubTimeRef = useRef<number | null>(null);
  const isPointerScrubbingRef = useRef(false);
  const scrubClearFrameRef = useRef<number | null>(null);

  const canStartRadio = Boolean(currentTrack && onStartRadio);
  const canSwitchSource = Boolean(currentTrack?.sourceType === 'stream' && onOpenSourceSwitcher);
  const canDislike = Boolean(currentTrack && onDislikeCurrent);
  const canSleepTimer = Boolean(onOpenSleepTimer);
  const hasMoreActions = canStartRadio || canSwitchSource || canSleepTimer || canDislike;

  useEffect(() => {
    if (!moreMenuOpen) return;
    const handlePointerDown = (e: globalThis.MouseEvent) => {
      if (moreMenuRef.current && !moreMenuRef.current.contains(e.target as Node)) {
        setMoreMenuOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMoreMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [moreMenuOpen]);

  useEffect(() => {
    if (!hasMoreActions && moreMenuOpen) {
      setMoreMenuOpen(false);
    }
  }, [hasMoreActions, moreMenuOpen]);

  useEffect(() => {
    scrubTimeRef.current = null;
    isPointerScrubbingRef.current = false;
    setScrubTimeSec(null);
  }, [currentTrack?.id]);

  useEffect(() => {
    return () => {
      if (scrubClearFrameRef.current !== null) {
        window.cancelAnimationFrame(scrubClearFrameRef.current);
        scrubClearFrameRef.current = null;
      }
    };
  }, []);

  const commitScrub = useCallback(() => {
    isPointerScrubbingRef.current = false;
    const target = scrubTimeRef.current;
    if (target === null) return;
    scrubTimeRef.current = null;
    onSeek(target);
    if (scrubClearFrameRef.current !== null) {
      window.cancelAnimationFrame(scrubClearFrameRef.current);
    }
    scrubClearFrameRef.current = window.requestAnimationFrame(() => {
      scrubClearFrameRef.current = null;
      setScrubTimeSec(null);
    });
  }, [onSeek]);

  const displayTimeSec = scrubTimeSec !== null ? scrubTimeSec : currentTimeSec;
  const bundle = getTranslations(language);
  const t = bundle.transport;
  const duration = currentTrack?.durationSec ?? 0;
  const clampedTime = Math.min(displayTimeSec, duration || 1);
  const seekPercent = duration > 0 ? Math.min(100, Math.max(0, (clampedTime / duration) * 100)) : 0;
  const effectiveVolume = muted ? 0 : volume;
  const volumePercent = Math.min(100, Math.max(0, effectiveVolume * 100));

  const footerRef = useRef<HTMLElement | null>(null);
  const hasTrackRef = useRef(Boolean(currentTrack));
  const hideOnMobileRef = useRef(hideOnMobile);
  const onOpenNowPlayingRef = useRef(onOpenNowPlaying);
  const onPrefetchNowPlayingRef = useRef(onPrefetchNowPlaying);
  const onSheetDragBeginRef = useRef(onSheetDragBegin);
  const onSheetDragMoveRef = useRef(onSheetDragMove);
  const onSheetDragEndRef = useRef(onSheetDragEnd);
  const onNextRef = useRef(onNext);
  const onPrevRef = useRef(onPrev);
  const trackInfoRef = useRef<HTMLDivElement | null>(null);
  hasTrackRef.current = Boolean(currentTrack);
  hideOnMobileRef.current = hideOnMobile;
  onOpenNowPlayingRef.current = onOpenNowPlaying;
  onPrefetchNowPlayingRef.current = onPrefetchNowPlaying;
  onSheetDragBeginRef.current = onSheetDragBegin;
  onSheetDragMoveRef.current = onSheetDragMove;
  onSheetDragEndRef.current = onSheetDragEnd;
  onNextRef.current = onNext;
  onPrevRef.current = onPrev;

  const suppressClickRef = useRef(false);
  const clickResetTimerRef = useRef<number | null>(null);
  const touchPlayDownRef = useRef<{ id: number; x: number; y: number } | null>(null);
  const lastTouchPlayToggleAtRef = useRef(0);

  const setFooterRef = useCallback(
    (node: HTMLElement | null) => {
      footerRef.current = node;
      onFooterElChange?.(node);
    },
    [onFooterElChange],
  );

  const handlePlayPointerDown = useCallback((e: PointerEvent<HTMLButtonElement>) => {
    if (e.pointerType !== 'touch' || e.currentTarget.disabled) return;
    touchPlayDownRef.current = { id: e.pointerId, x: e.clientX, y: e.clientY };
  }, []);

  const handlePlayPointerCancel = useCallback(() => {
    touchPlayDownRef.current = null;
  }, []);

  const handlePlayPointerUp = useCallback(
    (e: PointerEvent<HTMLButtonElement>) => {
      if (e.pointerType !== 'touch' || e.currentTarget.disabled) return;
      const start = touchPlayDownRef.current;
      touchPlayDownRef.current = null;
      if (!start || start.id !== e.pointerId) return;
      const moved = Math.hypot(e.clientX - start.x, e.clientY - start.y);
      if (moved > 18) return;
      lastTouchPlayToggleAtRef.current = performance.now();
      triggerHaptic(8);
      onTogglePlay();
    },
    [onTogglePlay],
  );

  const handlePlayClick = useCallback(() => {
    if (performance.now() - lastTouchPlayToggleAtRef.current < 450) {
      return;
    }
    onTogglePlay();
  }, [onTogglePlay]);

  // Direct 1:1 non-passive touch handler:
  // - Vertical swipe UP opens the full player sheet
  // - Horizontal swipe LEFT/RIGHT skips to next/previous track seamlessly
  useEffect(() => {
    const el = footerRef.current;
    if (!el) return;

    let active = false;
    let mode: 'none' | 'up' | 'horizontal' = 'none';
    let startX = 0;
    let startY = 0;
    let startT = 0;
    let lastX = 0;
    let lastY = 0;
    let crossedHaptic = false;
    let skipResetTimer: number | null = null;

    const resetTrackInfo = (durationMs: number) => {
      const node = trackInfoRef.current;
      if (!node) return;
      node.style.transition = durationMs > 0 ? `transform ${durationMs}ms cubic-bezier(0.22, 1, 0.36, 1), opacity ${durationMs}ms ease-out` : 'none';
      node.style.transform = 'translate3d(0, 0, 0)';
      node.style.opacity = '1';
    };

    const scheduleClickReset = () => {
      if (clickResetTimerRef.current !== null) {
        window.clearTimeout(clickResetTimerRef.current);
      }
      clickResetTimerRef.current = window.setTimeout(() => {
        clickResetTimerRef.current = null;
        suppressClickRef.current = false;
      }, 360);
    };

    const onTouchStart = (e: globalThis.TouchEvent) => {
      if (!hasTrackRef.current || hideOnMobileRef.current) return;
      if (window.innerWidth >= 1024 || e.touches.length !== 1) return;
      const target = e.target as HTMLElement | null;
      if (target?.closest('[data-no-swipe="true"], input[type="range"]')) return;
      const touch = e.touches[0];
      if (!touch) return;
      if (active && mode === 'up') {
        onSheetDragEndRef.current?.(null, true);
      }
      if (skipResetTimer !== null) {
        window.clearTimeout(skipResetTimer);
        skipResetTimer = null;
      }

      onPrefetchNowPlayingRef.current?.();
      active = true;
      mode = 'none';
      crossedHaptic = false;
      startX = touch.clientX;
      startY = touch.clientY;
      startT = performance.now();
      lastX = touch.clientX;
      lastY = touch.clientY;
      suppressClickRef.current = false;
    };

    const finish = (clientX: number | null, clientY: number | null, cancelled: boolean) => {
      if (!active) return;
      const finalMode = mode;
      active = false;
      mode = 'none';
      const dx = (clientX ?? lastX) - startX;

      if (finalMode === 'up') {
        onSheetDragEndRef.current?.(clientY, cancelled);
        scheduleClickReset();
        return;
      }

      if (finalMode === 'horizontal') {
        const node = trackInfoRef.current;
        const shouldNext = !cancelled && dx <= -52;
        const shouldPrev = !cancelled && dx >= 52;
        if (shouldNext || shouldPrev) {
          if (!crossedHaptic) triggerHaptic(8);
          const dir = shouldNext ? -1 : 1;
          if (node) {
            node.style.transition = 'transform 130ms ease-out, opacity 120ms ease-out';
            node.style.transform = `translate3d(${dir * 72}px, 0, 0)`;
            node.style.opacity = '0';
          }
          skipResetTimer = window.setTimeout(() => {
            skipResetTimer = null;
            if (shouldNext) onNextRef.current();
            else onPrevRef.current();
            if (node) {
              node.style.transition = 'none';
              node.style.transform = `translate3d(${-dir * 32}px, 0, 0)`;
              node.style.opacity = '0';
              void node.offsetWidth;
              resetTrackInfo(190);
            }
          }, 115);
        } else {
          resetTrackInfo(180);
        }
        scheduleClickReset();
      }
    };

    const onTouchMove = (e: globalThis.TouchEvent) => {
      if (!active) return;
      if (!hasTrackRef.current || hideOnMobileRef.current) {
        finish(lastX, lastY, true);
        return;
      }
      if (e.touches.length === 0) {
        finish(lastX, lastY, false);
        return;
      }
      if (e.touches.length > 1) {
        if (mode !== 'none') finish(lastX, lastY, false);
        else active = false;
        return;
      }
      const touch = e.touches[0];
      if (!touch) return;
      lastX = touch.clientX;
      lastY = touch.clientY;

      const rawDx = touch.clientX - startX;
      const rawDy = startY - touch.clientY;

      if (mode === 'none') {
        if (rawDy > 4 && rawDy > Math.abs(rawDx) * 1.0 && onSheetDragBeginRef.current) {
          mode = 'up';
          suppressClickRef.current = true;
          onSheetDragBeginRef.current('up', touch.clientY, startY, startT);
        } else if (Math.abs(rawDx) > 8 && Math.abs(rawDx) > Math.abs(rawDy) * 1.2) {
          mode = 'horizontal';
          suppressClickRef.current = true;
        } else if (rawDy < -14) {
          active = false;
          return;
        } else {
          return;
        }
      }

      if (e.cancelable) {
        e.preventDefault();
      }

      if (mode === 'up') {
        onSheetDragMoveRef.current?.(touch.clientY);
      } else if (mode === 'horizontal') {
        const clamped = Math.max(-96, Math.min(96, rawDx));
        const node = trackInfoRef.current;
        if (node) {
          node.style.transition = 'none';
          node.style.transform = `translate3d(${clamped}px, 0, 0)`;
          node.style.opacity = String(Math.max(0.45, 1 - Math.abs(clamped) / 170));
        }
        const past = Math.abs(rawDx) >= 52;
        if (past && !crossedHaptic) {
          crossedHaptic = true;
          triggerHaptic(6);
        } else if (!past && crossedHaptic) {
          crossedHaptic = false;
        }
      }
    };

    const onTouchEnd = (e: globalThis.TouchEvent) => {
      const touch = e.changedTouches[0];
      finish(touch ? touch.clientX : lastX, touch ? touch.clientY : lastY, false);
    };

    const onTouchCancel = () => {
      finish(lastX, lastY, mode !== 'up');
    };

    el.addEventListener('touchstart', onTouchStart, { passive: true });
    el.addEventListener('touchmove', onTouchMove, { passive: false });
    el.addEventListener('touchend', onTouchEnd, { passive: true });
    el.addEventListener('touchcancel', onTouchCancel, { passive: true });

    return () => {
      if (active && mode === 'up') {
        onSheetDragEndRef.current?.(null, true);
      }
      active = false;
      mode = 'none';
      if (skipResetTimer !== null) {
        window.clearTimeout(skipResetTimer);
        skipResetTimer = null;
      }
      if (clickResetTimerRef.current !== null) {
        window.clearTimeout(clickResetTimerRef.current);
        clickResetTimerRef.current = null;
      }
      resetTrackInfo(0);
      el.removeEventListener('touchstart', onTouchStart);
      el.removeEventListener('touchmove', onTouchMove);
      el.removeEventListener('touchend', onTouchEnd);
      el.removeEventListener('touchcancel', onTouchCancel);
    };
  }, []);

  const handleClickCapture = (e: MouseEvent<HTMLElement>) => {
    if (suppressClickRef.current) {
      e.preventDefault();
      e.stopPropagation();
      suppressClickRef.current = false;
    }
  };

  return (
    <footer
      ref={setFooterRef}
      aria-label={t.ariaLabel}
      onClickCapture={handleClickCapture}
      style={{ touchAction: 'none', overscrollBehavior: 'none' }}
      className={`${
        hideOnMobile ? 'hidden lg:block ' : ''
      }glass-chrome relative shrink-0 border-t border-[#2D204D] bg-gradient-to-r from-[#1A0E33] via-[#10091E] to-[#1A0E33] px-3 pt-2.5 pb-[calc(0.625rem+var(--safe-bottom))] sm:px-5 sm:pt-3 sm:pb-[calc(0.75rem+var(--safe-bottom))] lg:px-6 lg:py-3.5 xl:px-7 will-change-[transform,opacity] lg:will-change-auto`}
    >
      {/* Slim mobile progress hairline at top of mini-player */}
      <div
        aria-hidden="true"
        className={`sm:hidden pointer-events-none absolute inset-x-0 top-0 h-[2px] bg-white/10 ${
          isBuffering ? 'melodix-seek-buffering' : ''
        }`}
      >
        <div
          className="h-full w-full origin-left bg-[#C084FC] transition-transform duration-200 will-change-transform"
          style={{ transform: `scaleX(${seekPercent / 100})` }}
        />
      </div>

      <div className="w-full flex items-center justify-between gap-2.5 sm:gap-4 md:grid md:grid-cols-[minmax(0,1fr)_minmax(360px,min(42vw,760px))_minmax(0,1fr)] md:items-center md:gap-5 lg:gap-8">
        {/* Left: Track Info (anchored to left edge on desktop; tapping expands Now Playing on mobile; swipe left/right skips track) */}
        <div
          ref={trackInfoRef}
          className="flex items-center gap-2.5 sm:gap-3.5 min-w-0 flex-1 md:flex-none will-change-transform"
        >
          <button
            type="button"
            disabled={!currentTrack}
            onClick={() => currentTrack && onOpenNowPlaying?.()}
            aria-label={currentTrack ? t.openLyrics(currentTrack.title) : t.noTrack}
            className="h-10 w-10 sm:h-12 sm:w-12 lg:h-14 lg:w-14 shrink-0 rounded-md lg:rounded-lg overflow-hidden bg-[#1D1433] border border-[#38275E] shadow-lg shadow-black/40 flex items-center justify-center hover:border-[#A855F7] transition-colors disabled:pointer-events-none"
          >
            <img
              src={currentTrack?.coverUrl || FALLBACK_ART}
              alt={currentTrack ? `Portada de ${currentTrack.album}` : 'Emblema de MeloDix'}
              referrerPolicy="no-referrer"
              onError={(e) => {
                if (e.currentTarget.src !== window.location.origin + FALLBACK_ART) {
                  e.currentTarget.src = FALLBACK_ART;
                }
              }}
              className="h-full w-full object-cover"
            />
          </button>
          <div className="min-w-0 flex-1 max-w-[260px] lg:max-w-[340px]">
            <button
              type="button"
              disabled={!currentTrack}
              onClick={() => currentTrack && onOpenNowPlaying?.()}
              className="block w-full text-left text-sm lg:text-[15px] font-semibold leading-snug text-[#F5F3FF] hover:text-[#C084FC] truncate transition-colors disabled:pointer-events-none"
              data-testid="now-playing-title"
            >
              {currentTrack ? currentTrack.title : t.noTrack}
            </button>
            <div className="flex items-center gap-1.5 min-w-0">
              {currentTrack && onOpenArtist ? (
                <button
                  type="button"
                  onClick={() => {
                    if (window.innerWidth < 640) {
                      onOpenNowPlaying?.();
                    } else {
                      onOpenArtist(currentTrack.artist, currentTrack.artistBrowseId);
                    }
                  }}
                  className="block max-w-full text-left text-xs lg:text-[13px] text-[#B6A9D6] hover:text-white hover:underline truncate transition-colors"
                >
                  {currentTrack.artist}
                </button>
              ) : (
                <p className="text-xs lg:text-[13px] text-[#B6A9D6] truncate">
                  {currentTrack ? currentTrack.artist : t.pickSong}
                </p>
              )}
              {currentTrack && qualityBadgeLabel && (
                <span
                  title={
                    qualityDowngraded
                      ? 'Calidad ajustada temporalmente por cobertura o cortes de red'
                      : `Calidad activa: ${qualityBadgeLabel}`
                  }
                  className={`hidden sm:inline-flex items-center shrink-0 rounded border px-1.5 py-[1px] font-mono text-[9px] leading-tight uppercase tracking-wide whitespace-nowrap ${
                    qualityDowngraded
                      ? 'border-amber-400/35 bg-amber-500/15 text-amber-300'
                      : 'border-[#382B5C] bg-[#1E1636] text-[#C4B5FD]'
                  }`}
                >
                  {qualityBadgeLabel}
                  {qualityDowngraded ? ' ↓' : ''}
                </span>
              )}
            </div>
          </div>
          {currentTrack && (
            <div className="hidden sm:flex items-center gap-1 shrink-0 pl-1">
              <button
                type="button"
                data-no-swipe="true"
                onClick={onToggleFavorite}
                aria-label={
                  isFavorite
                    ? bundle.home.removeFav(currentTrack.title)
                    : bundle.home.addFav(currentTrack.title)
                }
                aria-pressed={isFavorite}
                className={`p-1.5 lg:p-2 rounded-md touch-manipulation transition-colors ${
                  isFavorite ? 'text-[#C084FC]' : 'text-[#9687BC] hover:text-[#F5F3FF]'
                }`}
              >
                <Heart className={`h-4 w-4 lg:h-[18px] lg:w-[18px] ${isFavorite ? 'fill-current' : ''}`} />
              </button>
              {onOpenAddToPlaylist && (
                <button
                  type="button"
                  data-no-swipe="true"
                  onClick={onOpenAddToPlaylist}
                  aria-label={t.addToPlaylist(currentTrack.title)}
                  className="p-1.5 lg:p-2 rounded-md touch-manipulation text-[#9687BC] hover:text-[#F5F3FF] transition-colors"
                >
                  <ListPlus className="h-4 w-4 lg:h-[18px] lg:w-[18px]" />
                </button>
              )}
            </div>
          )}
        </div>

        {/* Center: Main Transport + Seek */}
        <div className="shrink-0 sm:flex-1 md:flex-none md:w-full flex flex-col items-center gap-1.5 lg:gap-2">
          <div className="flex items-center justify-center gap-1.5 sm:gap-3.5 lg:gap-5">
            {currentTrack && (
              <button
                type="button"
                data-no-swipe="true"
                onClick={onToggleFavorite}
                aria-label={
                  isFavorite
                    ? bundle.home.removeFav(currentTrack.title)
                    : bundle.home.addFav(currentTrack.title)
                }
                aria-pressed={isFavorite}
                className={`sm:hidden p-2 rounded-md touch-manipulation transition-colors ${
                  isFavorite ? 'text-[#1ED760]' : 'text-[#9687BC] hover:text-[#F5F3FF]'
                }`}
              >
                <Heart className={`h-5 w-5 ${isFavorite ? 'fill-current' : ''}`} />
              </button>
            )}

            <button
              type="button"
              data-no-swipe="true"
              onClick={onToggleShuffle}
              aria-label={shuffle ? t.shuffleOn : t.shuffleOff}
              aria-pressed={shuffle}
              className={`hidden sm:inline-flex p-2 lg:p-2.5 rounded-full touch-manipulation transition-colors ${
                shuffle ? 'text-[#C084FC] bg-[#241842]' : 'text-[#A79EC4] hover:text-[#F5F3FF]'
              }`}
            >
              <Shuffle className="h-4 w-4 lg:h-[18px] lg:w-[18px]" />
            </button>

            {onCycleVarietyMode && (
              <button
                type="button"
                data-no-swipe="true"
                onClick={onCycleVarietyMode}
                title={
                  queueVarietyMode === 'discover'
                    ? 'Cola: Descubrir nuevo (clic para cambiar)'
                    : queueVarietyMode === 'favorites'
                      ? 'Cola: Mis favoritos (clic para cambiar)'
                      : 'Cola: Equilibrado (clic para cambiar)'
                }
                aria-label={`Modo de variedad de cola: ${queueVarietyMode}`}
                className="hidden lg:inline-flex items-center px-2 py-1 rounded-md text-[10px] font-semibold tracking-wide border border-[#322454] bg-[#160F2A] text-[#C4B5FD] hover:text-white hover:border-[#7E22CE] transition-colors whitespace-nowrap"
              >
                {queueVarietyMode === 'discover'
                  ? 'Descubrir'
                  : queueVarietyMode === 'favorites'
                    ? 'Favoritos'
                    : 'Mix'}
              </button>
            )}

            <button
              type="button"
              data-no-swipe="true"
              onClick={onPrev}
              disabled={!currentTrack}
              aria-label={t.prev}
              className="hidden sm:inline-flex p-2 lg:p-2.5 rounded-full touch-manipulation text-[#E9D5FF] hover:text-white disabled:opacity-40 transition-colors"
            >
              <SkipBack className="h-4 w-4 lg:h-5 lg:w-5 fill-current" />
            </button>

            <button
              type="button"
              data-no-swipe="true"
              onPointerDown={handlePlayPointerDown}
              onPointerUp={handlePlayPointerUp}
              onPointerCancel={handlePlayPointerCancel}
              onClick={handlePlayClick}
              disabled={!currentTrack}
              aria-label={isPlaying ? t.pause : t.play}
              data-testid="transport-play-pause"
              className="h-9 w-14 sm:h-10 sm:w-16 lg:h-11 lg:w-[4.75rem] rounded-full bg-[#9333EA] hover:bg-[#A855F7] text-white shadow-lg shadow-black/35 flex items-center justify-center touch-manipulation select-none disabled:opacity-40 hover:scale-105 active:scale-95 transition-transform duration-100"
            >
              {isPlaying ? (
                <Pause className="h-4 w-4 lg:h-5 lg:w-5 fill-current" />
              ) : (
                <Play className="h-4 w-4 lg:h-5 lg:w-5 fill-current ml-0.5" />
              )}
            </button>

            <button
              type="button"
              data-no-swipe="true"
              onClick={onNext}
              disabled={!currentTrack}
              aria-label={t.next}
              className="hidden sm:inline-flex p-2 lg:p-2.5 rounded-full touch-manipulation text-[#E9D5FF] hover:text-white disabled:opacity-40 transition-colors"
            >
              <SkipForward className="h-4 w-4 lg:h-5 lg:w-5 fill-current" />
            </button>

            <button
              type="button"
              data-no-swipe="true"
              onClick={onCycleRepeat}
              aria-label={t.repeatLabel(repeatMode)}
              className={`hidden sm:inline-flex p-2 lg:p-2.5 rounded-full touch-manipulation transition-colors ${
                repeatMode !== 'off' ? 'text-[#C084FC] bg-[#241842]' : 'text-[#A79EC4] hover:text-[#F5F3FF]'
              }`}
            >
              {repeatMode === 'one' ? (
                <Repeat1 className="h-4 w-4 lg:h-[18px] lg:w-[18px]" />
              ) : (
                <Repeat className="h-4 w-4 lg:h-[18px] lg:w-[18px]" />
              )}
            </button>
          </div>

          <div className="hidden sm:flex w-full items-center gap-2.5 lg:gap-3">
            <span
              className="font-mono text-[11px] lg:text-xs tabular-nums text-[#B6A9D6] w-10 lg:w-11 text-right shrink-0"
              data-testid="current-time-display"
            >
              {formatDuration(displayTimeSec)}
            </span>
            <div className="relative flex-1 min-w-0 flex items-center">
              <input
                type="range"
                min={0}
                max={duration || 1}
                step={0.1}
                value={clampedTime}
                disabled={!currentTrack}
                onPointerDown={() => {
                  isPointerScrubbingRef.current = true;
                }}
                onTouchStart={() => {
                  isPointerScrubbingRef.current = true;
                }}
                onChange={(e) => {
                  const nextSec = Number(e.target.value);
                  if (!isPointerScrubbingRef.current) {
                    scrubTimeRef.current = null;
                    setScrubTimeSec(null);
                    onSeek(nextSec);
                    return;
                  }
                  scrubTimeRef.current = nextSec;
                  setScrubTimeSec(nextSec);
                }}
                onPointerUp={commitScrub}
                onPointerCancel={commitScrub}
                onTouchEnd={commitScrub}
                onTouchCancel={commitScrub}
                onKeyUp={commitScrub}
                onBlur={commitScrub}
                aria-label={t.seekLabel}
                style={{ '--slider-progress': `${seekPercent}%` } as CSSProperties}
                className="studio-slider w-full touch-none"
              />
              {isBuffering && currentTrack && (
                <div
                  aria-hidden="true"
                  className="melodix-seek-buffering pointer-events-none absolute inset-x-0 top-1/2 -translate-y-1/2 h-[4px] lg:h-[5px] rounded-full"
                />
              )}
            </div>
            <span className="font-mono text-[11px] lg:text-xs tabular-nums text-[#B6A9D6] w-10 lg:w-11 shrink-0">
              {formatDuration(duration)}
            </span>
          </div>
        </div>

        {/* Right: Essential controls (Lyrics, EQ, More menu & Volume) */}
        <div className="hidden md:flex items-center justify-end gap-1 lg:gap-1.5 min-w-0">
          <button
            type="button"
            onClick={onToggleLyrics}
            title={t.openLyricsBtn}
            aria-label={t.openLyricsBtn}
            aria-pressed={isLyricsOpen}
            className={`p-2 lg:p-2.5 rounded-full transition-colors ${
              isLyricsOpen
                ? 'text-[#C084FC] bg-[#241842]'
                : 'text-[#B6A9D6] hover:text-[#F5F3FF]'
            }`}
          >
            <MicVocal className="h-4 w-4 lg:h-[19px] lg:w-[19px]" />
          </button>

          <button
            type="button"
            onClick={onToggleEqualizer}
            title={t.openEqBtn}
            aria-label={t.openEqBtn}
            aria-pressed={isEqualizerOpen}
            className={`p-2 lg:p-2.5 rounded-full transition-colors ${
              isEqualizerOpen
                ? 'text-[#C084FC] bg-[#241842]'
                : 'text-[#B6A9D6] hover:text-[#F5F3FF]'
            }`}
          >
            <SlidersHorizontal className="h-4 w-4 lg:h-[19px] lg:w-[19px]" />
          </button>

          {hasMoreActions && (
            <div ref={moreMenuRef} className="relative">
              <button
                type="button"
                onClick={() => setMoreMenuOpen((open) => !open)}
                title={sleepTimerLabel ? `Más opciones · Temporizador ${sleepTimerLabel}` : 'Más opciones'}
                aria-label="Más opciones del reproductor"
                aria-haspopup="menu"
                aria-expanded={moreMenuOpen}
                className={`relative inline-flex items-center justify-center p-2 lg:p-2.5 rounded-full transition-colors ${
                  moreMenuOpen || sleepTimerLabel
                    ? 'text-[#C084FC] bg-[#241842]'
                    : 'text-[#B6A9D6] hover:text-[#F5F3FF]'
                }`}
              >
                <MoreHorizontal className="h-4 w-4 lg:h-[19px] lg:w-[19px]" />
                {sleepTimerLabel && !moreMenuOpen && (
                  <span
                    aria-hidden="true"
                    className="absolute top-1.5 right-1.5 h-1.5 w-1.5 rounded-full bg-[#C084FC]"
                  />
                )}
              </button>

              {moreMenuOpen && (
                <div
                  role="menu"
                  aria-label="Más opciones del reproductor"
                  className="absolute bottom-full right-0 mb-2.5 w-72 rounded-xl border border-[#352759] bg-[#161026]/95 p-1.5 shadow-2xl shadow-black/60 backdrop-blur-xl z-[90]"
                >
                  {canSwitchSource && (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setMoreMenuOpen(false);
                        onOpenSourceSwitcher?.();
                      }}
                      className="flex w-full items-center justify-between gap-2.5 rounded-lg px-3 py-2 text-left text-xs font-medium text-[#E9D5FF] hover:bg-[#241842] transition-colors"
                    >
                      <span className="flex items-center gap-2.5 min-w-0">
                        <Layers className="h-4 w-4 shrink-0 text-[#C084FC]" aria-hidden="true" />
                        <span className="truncate">Cambiar versión o fuente</span>
                      </span>
                      {qualityBadgeLabel && (
                        <span
                          className={`shrink-0 font-mono text-[10px] ${
                            qualityDowngraded ? 'text-amber-300' : 'text-[#9F92C2]'
                          }`}
                        >
                          {qualityBadgeLabel}
                        </span>
                      )}
                    </button>
                  )}

                  {canStartRadio && (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setMoreMenuOpen(false);
                        onStartRadio?.();
                      }}
                      className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-xs font-medium text-[#E9D5FF] hover:bg-[#241842] transition-colors"
                    >
                      <Radio className="h-4 w-4 shrink-0 text-[#A79EC4]" aria-hidden="true" />
                      <span className="truncate">Iniciar radio similar</span>
                    </button>
                  )}

                  {canSleepTimer && (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setMoreMenuOpen(false);
                        onOpenSleepTimer?.();
                      }}
                      className="flex w-full items-center justify-between gap-2.5 rounded-lg px-3 py-2 text-left text-xs font-medium text-[#E9D5FF] hover:bg-[#241842] transition-colors"
                    >
                      <span className="flex items-center gap-2.5 min-w-0">
                        <Moon className="h-4 w-4 shrink-0 text-[#A79EC4]" aria-hidden="true" />
                        <span className="truncate">Temporizador de apagado</span>
                      </span>
                      {sleepTimerLabel && (
                        <span className="shrink-0 font-mono text-[10px] tabular-nums text-[#C084FC]">
                          {sleepTimerLabel}
                        </span>
                      )}
                    </button>
                  )}

                  {canDislike && (canSwitchSource || canStartRadio || canSleepTimer) && (
                    <div role="separator" className="my-1 border-t border-[#2D204D]" />
                  )}

                  {canDislike && (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setMoreMenuOpen(false);
                        onDislikeCurrent?.();
                      }}
                      className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-xs font-medium text-[#E9D5FF] hover:bg-[#3A1926] hover:text-[#FCA5A5] transition-colors"
                    >
                      <ThumbsDown className="h-4 w-4 shrink-0 text-[#A79EC4]" aria-hidden="true" />
                      <span className="truncate">No me interesa</span>
                    </button>
                  )}
                </div>
              )}
            </div>
          )}

          <div className="flex items-center gap-2 lg:gap-2.5 pl-1">
            <button
              type="button"
              onClick={onToggleMute}
              aria-label={muted || volume === 0 ? t.unmute : t.mute}
              className="p-1.5 lg:p-2 rounded-full text-[#B6A9D6] hover:text-[#F5F3FF] transition-colors"
            >
              {muted || volume === 0 ? (
                <VolumeX className="h-4 w-4 lg:h-[19px] lg:w-[19px]" />
              ) : (
                <Volume2 className="h-4 w-4 lg:h-[19px] lg:w-[19px]" />
              )}
            </button>

            <input
              type="range"
              min={0}
              max={1}
              step={0.01}
              value={effectiveVolume}
              onChange={(e) => onChangeVolume(Number(e.target.value))}
              aria-label={t.masterVolume}
              style={{ '--slider-progress': `${volumePercent}%` } as CSSProperties}
              className="studio-slider w-24 lg:w-32 xl:w-40"
            />
          </div>
        </div>
      </div>
    </footer>
  );
});
