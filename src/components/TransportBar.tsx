/*
 * SPDX-License-Identifier: GPL-3.0-or-later
 * Copyright (C) 2026 Colaboradores de MeloDix
 */

import { memo, useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type MouseEvent, type PointerEvent } from 'react';
import {
  Check,
  ChevronDown,
  Heart,
  ListPlus,
  MicVocal,
  MoreVertical,
  Pause,
  Play,
  Plus,
  Radio,
  Repeat,
  Repeat1,
  Shuffle,
  SkipBack,
  SkipForward,
  SlidersHorizontal,
  Sparkles,
  ThumbsDown,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { AppLanguage, QueueVarietyMode, RepeatMode, Track } from '../types/music';
import {
  DEFAULT_GLASS_PALETTE,
  extractDominantColor,
  getCachedDominantColor,
  type AdaptivePalette,
  type AdaptiveRgb,
} from '../utils/coverColor';
import { triggerHaptic } from '../utils/haptics';
import { getTranslations } from '../utils/i18n';
import {
  getActiveLyricIndex,
  getCachedLyrics,
  loadProLyricsPref,
  parseLrc,
  subscribeLyricsCache,
} from '../utils/lyrics';
import { formatDuration } from '../utils/playerLogic';

const FALLBACK_ART = '/pwa-512x512.png';
const DEFAULT_SHEET_RGB: AdaptiveRgb = { r: 78, g: 28, b: 146 };

interface TransportBarProps {
  currentTrack: Track | null;
  isPlaying: boolean;
  currentTimeSec: number;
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
  adaptiveColorEnabled?: boolean;
  isGlassTheme?: boolean;
  glassPalette?: AdaptivePalette;
  language?: AppLanguage;
  queueVarietyMode?: QueueVarietyMode;
  onCycleVarietyMode?: () => void;
  onStartRadio?: () => void;
  onDislikeCurrent?: () => void;
}

export const TransportBar = memo(function TransportBar({
  currentTrack,
  isPlaying,
  currentTimeSec,
  volume,
  muted,
  shuffle,
  repeatMode,
  isFavorite,
  isInPlaylist = false,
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
  adaptiveColorEnabled = true,
  isGlassTheme = false,
  glassPalette = DEFAULT_GLASS_PALETTE,
  language = 'es',
  queueVarietyMode = 'balanced',
  onCycleVarietyMode,
  onStartRadio,
  onDislikeCurrent,
}: TransportBarProps) {
  const bundle = getTranslations(language);
  const t = bundle.transport;
  const duration = currentTrack?.durationSec ?? 0;
  const clampedTime = Math.min(currentTimeSec, duration || 1);
  const seekPercent = duration > 0 ? Math.min(100, Math.max(0, (clampedTime / duration) * 100)) : 0;
  const effectiveVolume = muted ? 0 : volume;
  const volumePercent = Math.min(100, Math.max(0, effectiveVolume * 100));

  const footerRef = useRef<HTMLElement | null>(null);
  const backdropRef = useRef<HTMLDivElement | null>(null);
  const sheetRef = useRef<HTMLDivElement | null>(null);
  const handleRef = useRef<HTMLDivElement | null>(null);
  const sheetContentRef = useRef<HTMLDivElement | null>(null);
  const sheetHeaderRef = useRef<HTMLDivElement | null>(null);

  const hasTrackRef = useRef(Boolean(currentTrack));
  const hideOnMobileRef = useRef(hideOnMobile);
  const onOpenNowPlayingRef = useRef(onOpenNowPlaying);
  const onPrefetchNowPlayingRef = useRef(onPrefetchNowPlaying);
  hasTrackRef.current = Boolean(currentTrack);
  hideOnMobileRef.current = hideOnMobile;
  onOpenNowPlayingRef.current = onOpenNowPlaying;
  onPrefetchNowPlayingRef.current = onPrefetchNowPlaying;

  // Keeps the rising sheet mounted across the LyricsView mount commit to eliminate blank/black flashes
  const [sheetHolding, setSheetHolding] = useState(false);
  const [sheetArtError, setSheetArtError] = useState(false);
  const coverSrcForSheet = currentTrack?.coverUrl || FALLBACK_ART;
  const [sheetRgb, setSheetRgb] = useState<AdaptiveRgb>(() => {
    if (!currentTrack || !adaptiveColorEnabled) return DEFAULT_SHEET_RGB;
    return getCachedDominantColor(coverSrcForSheet) ?? DEFAULT_SHEET_RGB;
  });

  useEffect(() => {
    setSheetArtError(false);
  }, [coverSrcForSheet]);

  useEffect(() => {
    if (!currentTrack || !adaptiveColorEnabled) {
      setSheetRgb(DEFAULT_SHEET_RGB);
      return;
    }
    const cached = getCachedDominantColor(coverSrcForSheet);
    if (cached) {
      setSheetRgb(cached);
      return;
    }
    let cancelled = false;
    void extractDominantColor(coverSrcForSheet).then((rgb) => {
      if (!cancelled) setSheetRgb(rgb);
    });
    return () => {
      cancelled = true;
    };
  }, [currentTrack?.id, coverSrcForSheet, adaptiveColorEnabled]);

  const sr = sheetRgb.r;
  const sg = sheetRgb.g;
  const sb = sheetRgb.b;
  const sDarkR = Math.max(10, Math.round(sr * 0.42));
  const sDarkG = Math.max(8, Math.round(sg * 0.42));
  const sDarkB = Math.max(14, Math.round(sb * 0.42));
  const sMidR = Math.round((sr + sDarkR) / 2);
  const sMidG = Math.round((sg + sDarkG) / 2);
  const sMidB = Math.round((sb + sDarkB) / 2);
  const sheetBgGradient = isGlassTheme
    ? `linear-gradient(178deg, rgba(${sr}, ${sg}, ${sb}, 0.28) 0%, rgba(10, 12, 22, 0.36) 55%, rgba(8, 10, 18, 0.58) 100%)`
    : `linear-gradient(178deg, rgb(${sr}, ${sg}, ${sb}) 0%, rgb(${sMidR}, ${sMidG}, ${sMidB}) 36%, rgb(46, 17, 92) 64%, rgb(24, 9, 48) 84%, rgb(13, 6, 26) 100%)`;
  const [lyricsCacheVersion, setLyricsCacheVersion] = useState(0);

  useEffect(() => subscribeLyricsCache(() => setLyricsCacheVersion((v) => v + 1)), []);

  const mobileContextLabel = currentTrack
    ? currentTrack.album && currentTrack.album !== currentTrack.title
      ? currentTrack.album
      : currentTrack.artist
    : '';
  const isSavedInLibrary = isFavorite || isInPlaylist;

  const cachedSheetLyrics = useMemo(() => {
    if (!currentTrack || lyricsCacheVersion < 0) return null;
    return getCachedLyrics(currentTrack.title, currentTrack.artist, currentTrack.album);
  }, [currentTrack?.title, currentTrack?.artist, currentTrack?.album, lyricsCacheVersion]);
  const sheetSyncedLines = useMemo(
    () => (cachedSheetLyrics?.syncedLyrics ? parseLrc(cachedSheetLyrics.syncedLyrics) : []),
    [cachedSheetLyrics?.syncedLyrics],
  );
  const sheetActiveIdx =
    sheetSyncedLines.length > 0 ? getActiveLyricIndex(sheetSyncedLines, currentTimeSec) : -1;
  const sheetHasProLyrics = useMemo(
    () => sheetSyncedLines.length > 0 && loadProLyricsPref(),
    [sheetSyncedLines.length],
  );
  const sheetTeaserLyric =
    sheetSyncedLines.length > 0
      ? (sheetActiveIdx >= 0 ? sheetSyncedLines[sheetActiveIdx]?.text : sheetSyncedLines[0]?.text) ||
        'Ver letra'
      : cachedSheetLyrics?.plainLyrics
        ? cachedSheetLyrics.plainLyrics.split('\n').find((l) => l.trim()) || 'Ver letra'
        : cachedSheetLyrics?.instrumental
          ? 'Pista instrumental'
          : 'Ver letra';

  const swipeOpenedRef = useRef(false);
  const snapTimerRef = useRef<number | null>(null);
  const handoverTimerRef = useRef<number | null>(null);
  const handoverRafRef = useRef<number | null>(null);
  const clickResetTimerRef = useRef<number | null>(null);
  const rafRef = useRef<number | null>(null);
  const touchPlayDownRef = useRef<{ id: number; x: number; y: number } | null>(null);
  const lastTouchPlayToggleAtRef = useRef(0);
  const gestureRef = useRef({
    active: false,
    dragging: false,
    pendingOpen: false,
    startX: 0,
    startY: 0,
    lastY: 0,
    lastTime: 0,
    velocityY: 0,
    barHeight: 68,
    maxLiftPx: 680,
    liftPx: 0,
  });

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

  const applySheetStyles = (liftPx: number, maxLiftPx: number, animateMs = 0, visible = true) => {
    const backdropEl = backdropRef.current;
    const sheetEl = sheetRef.current;
    const handleEl = handleRef.current;
    const contentEl = sheetContentRef.current;
    const headerEl = sheetHeaderRef.current;
    const footerEl = footerRef.current;

    const safeMax = Math.max(200, maxLiftPx);
    const clampedLift = Math.max(0, Math.min(safeMax, liftPx));
    const progress = clampedLift / safeMax;
    const isAnimated = animateMs > 0;
    const easeCurve = 'cubic-bezier(0.22, 1, 0.36, 1)';
    const transformTransition = isAnimated ? `transform ${animateMs}ms ${easeCurve}` : 'none';
    const opacityTransition = isAnimated ? `opacity ${Math.max(130, Math.round(animateMs * 0.8))}ms ease-out` : 'none';

    // Sub-pixel translate3d (no live border-radius transitions to prevent mobile GPU re-rasterization flicker)
    const sheetY = (safeMax - clampedLift).toFixed(1);

    if (backdropEl) {
      backdropEl.style.visibility = visible ? 'visible' : 'hidden';
      backdropEl.style.transition = opacityTransition;
      backdropEl.style.opacity = visible ? (progress * 0.78).toFixed(3) : '0';
    }

    if (sheetEl) {
      sheetEl.style.visibility = visible ? 'visible' : 'hidden';
      sheetEl.style.transition = isAnimated ? `${transformTransition}, ${opacityTransition}` : 'none';
      sheetEl.style.opacity = visible ? '1' : '0';
      sheetEl.style.transform = `translate3d(0, ${sheetY}px, 0)`;
    }

    if (handleEl) {
      const handleOpacity = visible
        ? Math.min(1, 0.45 + progress * 2.2) * (1 - Math.max(0, (progress - 0.84) * 6.2))
        : 0;
      handleEl.style.transition = opacityTransition;
      handleEl.style.opacity = Math.max(0, handleOpacity).toFixed(3);
    }

    if (contentEl) {
      contentEl.style.transition = 'none';
      contentEl.style.opacity = visible ? '1' : '0';
    }

    if (headerEl) {
      headerEl.style.transition = 'none';
      headerEl.style.opacity = visible ? '1' : '0';
    }

    if (footerEl) {
      footerEl.style.transition = isAnimated ? `${transformTransition}, ${opacityTransition}` : 'none';
      if (visible) {
        footerEl.style.transform = `translate3d(0, -${clampedLift.toFixed(1)}px, 0)`;
        footerEl.style.opacity = Math.max(0, Math.min(1, 1 - progress * 2.6)).toFixed(3);
        footerEl.style.zIndex = '40';
        footerEl.style.touchAction = 'none';
      } else {
        footerEl.style.transform = 'translate3d(0, 0, 0)';
        footerEl.style.opacity = '1';
        footerEl.style.zIndex = '';
        footerEl.style.touchAction = 'pan-x';
      }
    }
  };

  // Hold the completed sheet over LyricsView for 2 painted frames then fade out gently so zero flash occurs
  useEffect(() => {
    if (handoverTimerRef.current !== null) {
      window.clearTimeout(handoverTimerRef.current);
      handoverTimerRef.current = null;
    }
    if (handoverRafRef.current !== null) {
      window.cancelAnimationFrame(handoverRafRef.current);
      handoverRafRef.current = null;
    }

    if (!currentTrack) {
      const g = gestureRef.current;
      g.active = false;
      g.dragging = false;
      g.pendingOpen = false;
      g.liftPx = 0;
      g.velocityY = 0;
      swipeOpenedRef.current = false;
      setSheetHolding(false);
      applySheetStyles(0, g.maxLiftPx, 0, false);
      return;
    }

    if (hideOnMobile) {
      if (snapTimerRef.current !== null) {
        window.clearTimeout(snapTimerRef.current);
        snapTimerRef.current = null;
      }
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      const g = gestureRef.current;
      const cameFromSwipe = g.pendingOpen || swipeOpenedRef.current || sheetHolding;
      g.active = false;
      g.dragging = false;
      g.pendingOpen = false;
      g.liftPx = 0;
      g.velocityY = 0;

      if (cameFromSwipe && sheetRef.current) {
        // Keep the sheet fully covering the viewport until LyricsView is mounted and painted,
        // then remove it cleanly in one frame to avoid double-shadow/double-cover flicker.
        applySheetStyles(g.maxLiftPx, g.maxLiftPx, 0, true);
        const startedAt = performance.now();
        let readyPaintedFrames = 0;
        const waitForLyricsPaint = () => {
          const stageReady = Boolean(document.querySelector('[data-lyrics-stage="true"]'));
          if (stageReady) {
            readyPaintedFrames += 1;
          }
          if (readyPaintedFrames >= 2 || performance.now() - startedAt > 420) {
            handoverRafRef.current = null;
            applySheetStyles(0, g.maxLiftPx, 0, false);
            setSheetHolding(false);
            return;
          }
          handoverRafRef.current = window.requestAnimationFrame(waitForLyricsPaint);
        };
        handoverRafRef.current = window.requestAnimationFrame(waitForLyricsPaint);
      } else {
        setSheetHolding(false);
        applySheetStyles(0, g.maxLiftPx, 0, false);
      }
    } else if (sheetHolding) {
      setSheetHolding(false);
      applySheetStyles(0, gestureRef.current.maxLiftPx, 0, false);
    }
    return () => {
      if (handoverTimerRef.current !== null) {
        window.clearTimeout(handoverTimerRef.current);
        handoverTimerRef.current = null;
      }
      if (handoverRafRef.current !== null) {
        window.cancelAnimationFrame(handoverRafRef.current);
        handoverRafRef.current = null;
      }
    };
  }, [hideOnMobile, currentTrack?.id]);

  // Pre-attach non-passive touch listeners so vertical finger tracking is 1:1 with zero scroll hijack or React re-renders
  useEffect(() => {
    const el = footerRef.current;
    if (!el) return;

    const clearTimers = () => {
      if (snapTimerRef.current !== null) {
        window.clearTimeout(snapTimerRef.current);
        snapTimerRef.current = null;
      }
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };

    const scheduleApply = () => {
      if (rafRef.current !== null) return;
      rafRef.current = window.requestAnimationFrame(() => {
        rafRef.current = null;
        const g = gestureRef.current;
        if (g.dragging) {
          applySheetStyles(g.liftPx, g.maxLiftPx, 0, true);
        }
      });
    };

    const onTouchStart = (e: globalThis.TouchEvent) => {
      if (!hasTrackRef.current || hideOnMobileRef.current || !onOpenNowPlayingRef.current) return;
      if (window.innerWidth >= 1024) return;
      const target = e.target as HTMLElement | null;
      if (target?.closest('[data-no-swipe="true"], input[type="range"]')) return;
      const touch = e.touches[0];
      if (!touch) return;

      // Ensure LyricsView chunk is loaded (usually already prefetched on track load)
      onPrefetchNowPlayingRef.current?.();
      clearTimers();

      const barHeight = el.offsetHeight || 68;
      const maxLiftPx = Math.max(240, window.innerHeight - barHeight);
      const now = performance.now();
      const g = gestureRef.current;
      g.active = true;
      g.dragging = false;
      g.pendingOpen = false;
      g.startX = touch.clientX;
      g.startY = touch.clientY;
      g.lastY = touch.clientY;
      g.lastTime = now;
      g.velocityY = 0;
      g.barHeight = barHeight;
      g.maxLiftPx = maxLiftPx;
      g.liftPx = 0;
      swipeOpenedRef.current = false;
    };

    const onTouchMove = (e: globalThis.TouchEvent) => {
      const g = gestureRef.current;
      if (!g.active || !hasTrackRef.current || hideOnMobileRef.current) return;
      const touch = e.touches[0];
      if (!touch) return;

      const dy = g.startY - touch.clientY;
      const dx = Math.abs(touch.clientX - g.startX);
      const now = performance.now();
      const dt = now - g.lastTime;
      if (dt > 0) {
        const instantVy = (g.lastY - touch.clientY) / dt; // positive = dragging upward
        g.velocityY = g.velocityY * 0.45 + instantVy * 0.55;
        g.lastY = touch.clientY;
        g.lastTime = now;
      }

      if (!g.dragging) {
        if (dy > 4 && dy > dx * 0.85) {
          g.dragging = true;
        } else {
          return;
        }
      }

      if (e.cancelable) {
        e.preventDefault();
      }
      g.liftPx = Math.max(0, Math.min(g.maxLiftPx, dy));
      scheduleApply();
    };

    const finishGesture = (clientY: number | null, cancelled: boolean) => {
      const g = gestureRef.current;
      if (!g.active) return;
      const wasDragging = g.dragging;
      g.active = false;
      g.dragging = false;

      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }

      if (!wasDragging) return;

      const finalLift =
        clientY === null ? g.liftPx : Math.max(0, Math.min(g.maxLiftPx, g.startY - clientY));
      g.liftPx = finalLift;

      const isFlickUp = g.velocityY > 0.42 && finalLift > 18;
      const isFlickDown = g.velocityY < -0.42;
      const draggedPastThreshold = finalLift >= Math.min(125, g.maxLiftPx * 0.24);
      const shouldOpen = !cancelled && (isFlickUp || (!isFlickDown && draggedPastThreshold));

      if (shouldOpen && onOpenNowPlayingRef.current) {
        swipeOpenedRef.current = true;
        g.pendingOpen = true;
        const remaining = Math.max(0, g.maxLiftPx - finalLift);
        const speed = Math.max(1.25, Math.abs(g.velocityY));
        const durationMs = Math.max(145, Math.min(240, Math.round(remaining / speed)));
        applySheetStyles(g.maxLiftPx, g.maxLiftPx, durationMs, true);

        snapTimerRef.current = window.setTimeout(() => {
          snapTimerRef.current = null;
          // Hold sheet mounted seamlessly across the commit where LyricsView appears underneath
          setSheetHolding(true);
          onOpenNowPlayingRef.current?.();
          if (clickResetTimerRef.current !== null) {
            window.clearTimeout(clickResetTimerRef.current);
          }
          clickResetTimerRef.current = window.setTimeout(() => {
            clickResetTimerRef.current = null;
            swipeOpenedRef.current = false;
          }, 360);
          // Safety cleanup in case the view did not switch to lyrics
          snapTimerRef.current = window.setTimeout(() => {
            snapTimerRef.current = null;
            if (!hideOnMobileRef.current) {
              g.pendingOpen = false;
              g.liftPx = 0;
              setSheetHolding(false);
              applySheetStyles(0, g.maxLiftPx, 0, false);
            }
          }, 520);
        }, durationMs);
      } else {
        const durationMs = Math.max(150, Math.min(230, Math.round(130 + (finalLift / g.maxLiftPx) * 130)));
        applySheetStyles(0, g.maxLiftPx, durationMs, true);
        snapTimerRef.current = window.setTimeout(() => {
          snapTimerRef.current = null;
          g.liftPx = 0;
          applySheetStyles(0, g.maxLiftPx, 0, false);
        }, durationMs + 16);
      }
    };

    const onTouchEnd = (e: globalThis.TouchEvent) => {
      const touch = e.changedTouches[0];
      finishGesture(touch ? touch.clientY : null, false);
    };

    const onTouchCancel = () => {
      finishGesture(null, true);
    };

    el.addEventListener('touchstart', onTouchStart, { passive: true });
    el.addEventListener('touchmove', onTouchMove, { passive: false });
    el.addEventListener('touchend', onTouchEnd, { passive: true });
    el.addEventListener('touchcancel', onTouchCancel, { passive: true });

    return () => {
      clearTimers();
      if (clickResetTimerRef.current !== null) {
        window.clearTimeout(clickResetTimerRef.current);
        clickResetTimerRef.current = null;
      }
      el.removeEventListener('touchstart', onTouchStart);
      el.removeEventListener('touchmove', onTouchMove);
      el.removeEventListener('touchend', onTouchEnd);
      el.removeEventListener('touchcancel', onTouchCancel);
    };
  }, []);

  const handleClickCapture = (e: MouseEvent<HTMLElement>) => {
    if (swipeOpenedRef.current) {
      e.preventDefault();
      e.stopPropagation();
      swipeOpenedRef.current = false;
    }
  };

  const canSwipeSheet = (!hideOnMobile || sheetHolding) && Boolean(currentTrack);

  return (
    <>
      {canSwipeSheet && currentTrack && (
        <>
          {/* Pre-mounted dimmed backdrop (driven directly via DOM ref for 60/120fps tracking) */}
          <div
            ref={backdropRef}
            aria-hidden="true"
            className="lg:hidden pointer-events-none fixed inset-0 z-[38] bg-[#06030C]"
            style={{ visibility: 'hidden', opacity: 0, backfaceVisibility: 'hidden' }}
          />

          {/* Pre-mounted GPU-composited rising Now Playing sheet anchored seamlessly to the mini-player */}
          <div
            ref={sheetRef}
            aria-hidden="true"
            className={`lg:hidden pointer-events-none fixed inset-0 z-[39] overflow-hidden flex flex-col rounded-t-[24px] border-t border-white/15 ${
              isGlassTheme ? 'bg-[#070812]' : 'bg-[#120726]'
            } shadow-[0_-18px_48px_rgba(0,0,0,0.72)] will-change-transform`}
            style={{
              visibility: 'hidden',
              opacity: 0,
              transform: 'translate3d(0, 100%, 0)',
              backfaceVisibility: 'hidden',
              contain: 'layout style',
            }}
          >
            {/* Mirror App glass backdrop inside the sheet so it matches LyricsView pixel-for-pixel without revealing Home behind it */}
            {isGlassTheme && (
              <div className="pointer-events-none absolute inset-0 overflow-hidden bg-[#070812]">
                {currentTrack.coverUrl && !sheetArtError && (
                  <img
                    src={currentTrack.coverUrl}
                    alt=""
                    loading="eager"
                    decoding="async"
                    referrerPolicy="no-referrer"
                    onError={() => setSheetArtError(true)}
                    className="absolute -inset-12 h-[calc(100%+6rem)] w-[calc(100%+6rem)] object-cover opacity-55 blur-[28px] saturate-150 scale-110 transform-gpu"
                  />
                )}
                <div
                  className="absolute -top-[18%] -left-[12%] h-[68vmax] w-[68vmax] rounded-full opacity-75 transform-gpu"
                  style={{
                    background: `radial-gradient(circle, rgba(${glassPalette.primary.r}, ${glassPalette.primary.g}, ${glassPalette.primary.b}, 0.58) 0%, transparent 68%)`,
                  }}
                />
                <div
                  className="absolute -bottom-[20%] -right-[10%] h-[72vmax] w-[72vmax] rounded-full opacity-70 transform-gpu"
                  style={{
                    background: `radial-gradient(circle, rgba(${glassPalette.secondary.r}, ${glassPalette.secondary.g}, ${glassPalette.secondary.b}, 0.52) 0%, transparent 68%)`,
                  }}
                />
                <div
                  className="absolute inset-0"
                  style={{
                    background:
                      'radial-gradient(circle at 50% 0%, rgba(10, 12, 22, 0.24) 0%, rgba(7, 8, 16, 0.62) 100%)',
                  }}
                />
              </div>
            )}

            {/* Match LyricsView mobile background gradient identically from pixel 0 */}
            <div
              className="pointer-events-none absolute inset-0"
              style={{
                background: sheetBgGradient,
              }}
            />

            {/* Floating drag handle pill (0px flow height so header & artwork align identically with LyricsView) */}
            <div
              ref={handleRef}
              className="pointer-events-none absolute top-2 left-1/2 -translate-x-1/2 z-20"
              style={{ opacity: 0 }}
            >
              <span className="block h-1 w-10 rounded-full bg-white/35" />
            </div>

            {/* Emerging Full Now Playing content */}
            <div
              ref={sheetContentRef}
              className="relative z-10 flex-1 min-h-0 flex flex-col px-5 pt-[calc(0.65rem+var(--safe-top))] pb-[calc(1.1rem+var(--safe-bottom))] gap-3 max-w-md w-full mx-auto"
              style={{ opacity: 1 }}
            >
              {/* Top bar matching LyricsView */}
              <div
                ref={sheetHeaderRef}
                className="flex items-center justify-between gap-3 h-10 shrink-0"
                style={{ opacity: 1 }}
              >
                <span className="h-9 w-9 -ml-1.5 flex items-center justify-center text-white/90 shrink-0">
                  <ChevronDown className="h-6 w-6" />
                </span>
                <div className="min-w-0 flex-1 text-center">
                  <p className="text-[10px] font-medium uppercase tracking-[0.12em] text-white/75 truncate">
                    Reproduciendo en MeloDix
                  </p>
                  <p className="text-xs font-bold text-white truncate">{mobileContextLabel}</p>
                </div>
                <span className="h-9 w-9 -mr-1.5 flex items-center justify-center text-white/90 shrink-0">
                  <MoreVertical className="h-5 w-5" />
                </span>
              </div>

              {/* Unified content slot matching LyricsView spacing identically */}
              <div className="flex-1 min-h-0 flex flex-col justify-between pt-2 pb-1">
                {/* Centered Artwork + Lyric teaser placeholder so artwork Y-position matches LyricsView */}
                <div className="flex-1 min-h-0 flex flex-col items-center justify-center gap-4 w-full max-w-[344px] mx-auto">
                  <div className="w-[min(86vw,43dvh)] max-w-[344px] aspect-square rounded-2xl overflow-hidden shadow-[0_24px_60px_rgba(0,0,0,0.62)] ring-1 ring-white/10 bg-[#12141C] shrink-0">
                    <img
                      src={currentTrack.coverUrl && !sheetArtError ? currentTrack.coverUrl : FALLBACK_ART}
                      alt=""
                      loading="eager"
                      fetchPriority="high"
                      draggable={false}
                      referrerPolicy="no-referrer"
                      onError={() => setSheetArtError(true)}
                      className={`h-full w-full object-cover ${isPlaying ? 'scale-[1.025]' : 'scale-100'}`}
                    />
                  </div>

                  <div className="w-full flex items-center justify-between gap-3 py-0.5 text-left">
                    <span
                      className={`text-[16px] font-semibold truncate ${
                        sheetSyncedLines.length > 0 || cachedSheetLyrics?.plainLyrics
                          ? 'text-white/95'
                          : 'text-white/65'
                      }`}
                    >
                      {sheetTeaserLyric}
                    </span>
                    <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white/12 text-[11px] font-semibold text-white/95 shrink-0">
                      {sheetHasProLyrics ? (
                        <Sparkles className="h-3.5 w-3.5 text-[#E9D5FF]" aria-hidden="true" />
                      ) : (
                        <MicVocal className="h-3.5 w-3.5" aria-hidden="true" />
                      )}
                      <span>{sheetHasProLyrics ? 'Letra Pro' : 'Letra'}</span>
                    </span>
                  </div>
                </div>

                {/* Bottom Player Block matching LyricsView */}
                <div className="w-full max-w-[344px] mx-auto flex flex-col gap-3 shrink-0 pt-1">
                  <div className="flex items-center justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <p className="font-display text-[22px] font-bold tracking-tight text-white truncate leading-tight">
                        {currentTrack.title}
                      </p>
                      <p className="text-sm font-medium text-white/75 truncate mt-0.5">
                        {currentTrack.artist}
                      </p>
                    </div>
                    <span
                      className={`h-9 w-9 rounded-full flex items-center justify-center shrink-0 ${
                        isSavedInLibrary
                          ? 'bg-[#A855F7] text-white shadow-md shadow-black/35'
                          : 'border-2 border-white/75 text-white'
                      }`}
                    >
                      {isSavedInLibrary ? (
                        <Check className="h-4.5 w-4.5 stroke-[3]" />
                      ) : (
                        <Plus className="h-4.5 w-4.5 stroke-[2.5]" />
                      )}
                    </span>
                  </div>

                  {/* Progress bar matching .spotify-slider */}
                  <div className="flex flex-col gap-1.5">
                    <div className="relative h-3 flex items-center">
                      <div className="h-1 w-full rounded-full bg-white/25 overflow-hidden">
                        <div
                          className="h-full bg-white rounded-full origin-left"
                          style={{ transform: `scaleX(${seekPercent / 100})` }}
                        />
                      </div>
                      <span
                        className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 h-3 w-3 rounded-full bg-white shadow-[0_1px_4px_rgba(0,0,0,0.45)]"
                        style={{ left: `${seekPercent}%` }}
                      />
                    </div>
                    <div className="flex items-center justify-between font-mono text-[11px] tabular-nums text-white/75">
                      <span>{formatDuration(currentTimeSec)}</span>
                      <span>{formatDuration(duration)}</span>
                    </div>
                  </div>

                  {/* 5-Button Transport Controls matching LyricsView */}
                  <div className="flex items-center justify-between gap-2 pt-1.5 pb-0.5">
                    <span
                      className={`relative p-2.5 ${
                        shuffle ? 'text-[#C084FC]' : 'text-white/75'
                      }`}
                    >
                      <Shuffle className="h-[22px] w-[22px]" />
                      {shuffle && (
                        <span className="absolute bottom-0.5 left-1/2 -translate-x-1/2 h-1 w-1 rounded-full bg-[#C084FC]" />
                      )}
                    </span>
                    <span className="p-2.5 text-white">
                      <SkipBack className="h-8 w-8 fill-current" />
                    </span>
                    <div className="h-[72px] w-[72px] rounded-full bg-white text-[#0E1016] flex items-center justify-center shadow-[0_14px_34px_rgba(0,0,0,0.48)] shrink-0">
                      {isPlaying ? (
                        <Pause className="h-8 w-8 fill-current" />
                      ) : (
                        <Play className="h-8 w-8 fill-current ml-1" />
                      )}
                    </div>
                    <span className="p-2.5 text-white">
                      <SkipForward className="h-8 w-8 fill-current" />
                    </span>
                    <span
                      className={`relative p-2.5 ${
                        repeatMode !== 'off' ? 'text-[#C084FC]' : 'text-white/75'
                      }`}
                    >
                      {repeatMode === 'one' ? (
                        <Repeat1 className="h-[22px] w-[22px]" />
                      ) : (
                        <Repeat className="h-[22px] w-[22px]" />
                      )}
                      {repeatMode !== 'off' && (
                        <span className="absolute bottom-0.5 left-1/2 -translate-x-1/2 h-1 w-1 rounded-full bg-[#C084FC]" />
                      )}
                    </span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </>
      )}

      <footer
        ref={footerRef}
        aria-label={t.ariaLabel}
        onClickCapture={handleClickCapture}
        style={{
          transform: 'translate3d(0, 0, 0)',
          opacity: 1,
          touchAction: 'pan-x',
        }}
        className={`${
          hideOnMobile ? 'hidden lg:block ' : ''
        }glass-chrome relative shrink-0 border-t border-[#2D204D] bg-gradient-to-r from-[#1A0E33] via-[#10091E] to-[#1A0E33] px-3 pt-2.5 pb-[calc(0.625rem+var(--safe-bottom))] sm:px-5 sm:pt-3 sm:pb-[calc(0.75rem+var(--safe-bottom))] lg:px-6 lg:py-3.5 xl:px-7 will-change-transform`}
      >
      {/* Slim mobile progress hairline at top of mini-player */}
      <div
        aria-hidden="true"
        className="sm:hidden pointer-events-none absolute inset-x-0 top-0 h-[2px] bg-white/10"
      >
        <div
          className="h-full w-full origin-left bg-[#C084FC] transition-transform duration-200 will-change-transform"
          style={{ transform: `scaleX(${seekPercent / 100})` }}
        />
      </div>

      <div className="w-full flex items-center justify-between gap-2.5 sm:gap-4 md:grid md:grid-cols-[minmax(0,1fr)_minmax(360px,min(42vw,760px))_minmax(0,1fr)] md:items-center md:gap-5 lg:gap-8">
        {/* Left: Track Info (anchored to left edge on desktop; tapping expands Now Playing on mobile) */}
        <div className="flex items-center gap-2.5 sm:gap-3.5 min-w-0 flex-1 md:flex-none">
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
              {formatDuration(currentTimeSec)}
            </span>
            <input
              type="range"
              min={0}
              max={duration || 1}
              step={1}
              value={clampedTime}
              disabled={!currentTrack}
              onChange={(e) => onSeek(Number(e.target.value))}
              aria-label={t.seekLabel}
              style={{ '--slider-progress': `${seekPercent}%` } as CSSProperties}
              className="studio-slider flex-1 min-w-0"
            />
            <span className="font-mono text-[11px] lg:text-xs tabular-nums text-[#B6A9D6] w-10 lg:w-11 shrink-0">
              {formatDuration(duration)}
            </span>
          </div>
        </div>

        {/* Right: Radio, Dislike, Lyrics, EQ & Volume (anchored to right edge on desktop) */}
        <div className="hidden md:flex items-center justify-end gap-1 lg:gap-2 min-w-0">
          {currentTrack && onStartRadio && (
            <button
              type="button"
              onClick={onStartRadio}
              title="Iniciar radio similar"
              aria-label={`Radio similar a "${currentTrack.title}"`}
              className="hidden lg:inline-flex p-2 rounded-full text-[#B6A9D6] hover:text-[#C084FC] transition-colors"
            >
              <Radio className="h-4 w-4 lg:h-[18px] lg:w-[18px]" />
            </button>
          )}

          {currentTrack && onDislikeCurrent && (
            <button
              type="button"
              onClick={onDislikeCurrent}
              title="No me interesa esta canción"
              aria-label={`No me interesa "${currentTrack.title}"`}
              className="hidden lg:inline-flex p-2 rounded-full text-[#B6A9D6] hover:text-[#F87171] transition-colors"
            >
              <ThumbsDown className="h-4 w-4 lg:h-[18px] lg:w-[18px]" />
            </button>
          )}

          <button
            type="button"
            onClick={onToggleLyrics}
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
    </>
  );
});
