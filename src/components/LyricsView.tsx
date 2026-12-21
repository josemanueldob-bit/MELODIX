/*
 * SPDX-License-Identifier: GPL-3.0-or-later
 * Copyright (C) 2026 Colaboradores de MeloDix
 */

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type FormEvent,
  type PointerEvent,
} from 'react';
import { usePlaybackTimeSec } from '../utils/playbackClock';
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  ArrowLeft,
  BarChart2,
  Check,
  ChevronDown,
  Compass,
  Download,
  FileText,
  Heart,
  Languages,
  ListPlus,
  Loader2,
  Maximize2,
  MicVocal,
  Minimize2,
  Moon,
  MoreHorizontal,
  MoreVertical,
  Music,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Repeat,
  Repeat1,
  Search,
  Share2,
  Shuffle,
  SkipBack,
  SkipForward,
  SlidersHorizontal,
  Sparkles,
  Type,
  UserCheck,
  X,
} from 'lucide-react';
import type {
  AppPreferences,
  ListeningEvent,
  LyricsAlign,
  LyricsFontSize,
  LyricsPayload,
  RepeatMode,
  Track,
} from '../types/music';
import {
  DEFAULT_GLASS_PALETTE,
  DEFAULT_LYRICS_RGB,
  extractAdaptivePalette,
  extractDominantColor,
  getCachedAdaptivePalette,
  getCachedDominantColor,
  type AdaptivePalette,
  type AdaptiveRgb,
} from '../utils/coverColor';
import { triggerHaptic } from '../utils/haptics';
import { formatHumanTimeSpan } from '../utils/listeningStats';
import {
  fetchLyricsCached,
  getActiveLyricIndex,
  getCachedLyrics,
  loadProLyricsPref,
  parseLrc,
  saveProLyricsPref,
  setCachedLyrics,
} from '../utils/lyrics';
import { formatDuration } from '../utils/playerLogic';
import {
  downloadTrackOffline,
  exportOfflineLrcFile,
  getOfflineLyrics,
  hasOfflineTrack,
  removeOfflineTrack,
  subscribeOfflineCache,
} from '../services/offlineCache';
import {
  clampLyricOffset,
  fetchGlobalLyricOffset,
  getCachedGlobalLyricOffset,
  loadLocalLyricOffset,
  saveGlobalLyricOffset,
  saveLocalLyricOffset,
} from '../services/lyricOffsets';
import { CanvasBackdrop } from './CanvasBackdrop';
import { KaraokeLyricLine } from './KaraokeLyricLine';
import { StatsView } from './StatsView';

const FALLBACK_ART = '/pwa-512x512.png';
const DEFAULT_RGB: AdaptiveRgb = DEFAULT_LYRICS_RGB;
const lyricsTransformCache = new Map<string, string[]>();

interface LyricsViewProps {
  track: Track | null;
  currentTimeSec?: number;
  isPlaying: boolean;
  isBuffering?: boolean;
  playbackRate?: number;
  isFavorite: boolean;
  isInPlaylist?: boolean;
  shuffle: boolean;
  repeatMode: RepeatMode;
  listeningEvents: ListeningEvent[];
  isSignedIn: boolean;
  isAdmin?: boolean;
  preferences: AppPreferences;
  onUpdatePreferences: (patch: Partial<AppPreferences>) => void;
  onOpenAuth: () => void;
  onTogglePlay: () => void;
  onPrev: () => void;
  onNext: () => void;
  onToggleShuffle: () => void;
  onCycleRepeat: () => void;
  onToggleFavorite: () => void;
  onOpenAddToPlaylist: () => void;
  onSeek: (seconds: number) => void;
  onOpenArtist: (artistName: string, artistId?: string) => void;
  onSearchPlayTrack: (query: string) => void;
  onGoToExplore: () => void;
  onMinimize?: () => void;
  onOpenEqualizer?: () => void;
  canvasBackground?: boolean;
  onToggleCanvasBackground?: () => void;
  getAudioEnergy?: () => number;
  sheetEngaged?: boolean;
  externalMobileSheet?: boolean;
  onSheetDragBegin?: (mode: 'up' | 'down', clientY: number, seedY?: number, seedTimeMs?: number) => void;
  onSheetDragMove?: (clientY: number) => void;
  onSheetDragEnd?: (clientY: number | null, cancelled: boolean) => void;
  onOpenSleepTimer?: () => void;
  sleepTimerLabel?: string | null;
  onShareTrack?: (track: Track) => void;
}

export function LyricsView({
  track,
  currentTimeSec: currentTimeSecProp,
  isPlaying,
  isBuffering = false,
  playbackRate = 1,
  isFavorite,
  isInPlaylist = false,
  shuffle,
  repeatMode,
  listeningEvents,
  isSignedIn,
  isAdmin = false,
  preferences,
  onUpdatePreferences,
  onOpenAuth,
  onTogglePlay,
  onPrev,
  onNext,
  onToggleShuffle,
  onCycleRepeat,
  onToggleFavorite,
  onOpenAddToPlaylist,
  onSeek,
  onOpenArtist,
  onSearchPlayTrack,
  onGoToExplore,
  onMinimize,
  onOpenEqualizer,
  canvasBackground = true,
  onToggleCanvasBackground,
  getAudioEnergy,
  sheetEngaged = true,
  externalMobileSheet = false,
  onSheetDragBegin,
  onSheetDragMove,
  onSheetDragEnd,
  onOpenSleepTimer,
  sleepTimerLabel = null,
  onShareTrack,
}: LyricsViewProps) {
  const liveClockSec = usePlaybackTimeSec('exact', sheetEngaged && currentTimeSecProp === undefined);
  const currentTimeSec = currentTimeSecProp ?? liveClockSec;
  const [stageTab, setStageTab] = useState<'lyrics' | 'stats'>('lyrics');
  const [payload, setPayload] = useState<LyricsPayload | null>(() =>
    track ? getCachedLyrics(track.title, track.artist, track.album) : null,
  );
  const [loading, setLoading] = useState(false);
  const [showManualSearch, setShowManualSearch] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [mobileLyricsActive, setMobileLyricsActive] = useState(false);
  const [manualTrack, setManualTrack] = useState('');
  const [manualArtist, setManualArtist] = useState('');
  const [adaptiveRgb, setAdaptiveRgb] = useState<AdaptiveRgb>(() => {
    if (!track || !preferences.lyricsAdaptiveColor) return DEFAULT_RGB;
    return getCachedDominantColor(track.coverUrl || FALLBACK_ART) ?? DEFAULT_RGB;
  });
  const [adaptivePalette, setAdaptivePalette] = useState<AdaptivePalette>(() => {
    if (!track || !preferences.lyricsAdaptiveColor) return DEFAULT_GLASS_PALETTE;
    return getCachedAdaptivePalette(track.coverUrl || FALLBACK_ART) ?? DEFAULT_GLASS_PALETTE;
  });
  const [fullscreenArtError, setFullscreenArtError] = useState(false);
  const [proLyricsEnabled, setProLyricsEnabled] = useState<boolean>(() => loadProLyricsPref());
  const [translationMode, setTranslationMode] = useState<'off' | 'translate' | 'romanize'>('off');
  const [translatedLines, setTranslatedLines] = useState<string[] | null>(null);
  const [translating, setTranslating] = useState(false);
  const [translationError, setTranslationError] = useState('');
  const [lyricOffsetSec, setLyricOffsetSec] = useState<number>(() => {
    if (!track) return 0;
    if (isAdmin) {
      return getCachedGlobalLyricOffset(track.title, track.artist) ?? 0;
    }
    return (
      loadLocalLyricOffset(track.id) ??
      getCachedGlobalLyricOffset(track.title, track.artist) ??
      0
    );
  });
  const [globalOffsetStatus, setGlobalOffsetStatus] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const [hasGlobalOffset, setHasGlobalOffset] = useState<boolean>(() => {
    if (!track) return false;
    const cached = getCachedGlobalLyricOffset(track.title, track.artist);
    return cached !== null && cached !== 0;
  });
  const pendingGlobalSaveRef = useRef<{
    timer: number;
    track: Pick<Track, 'title' | 'artist'>;
    offsetSec: number;
  } | null>(null);
  const statusClearTimerRef = useRef<number | null>(null);
  const [scrubTimeSec, setScrubTimeSec] = useState<number | null>(null);
  const scrubTimeRef = useRef<number | null>(null);
  const isPointerScrubbingRef = useRef(false);
  const scrubClearFrameRef = useRef<number | null>(null);

  const flushPendingGlobalSave = useCallback(() => {
    const pending = pendingGlobalSaveRef.current;
    if (!pending) return;
    window.clearTimeout(pending.timer);
    pendingGlobalSaveRef.current = null;
    void saveGlobalLyricOffset(pending.track, pending.offsetSec).catch(() => {
      // Best-effort flush when changing tracks or closing lyrics
    });
  }, []);

  useEffect(() => {
    flushPendingGlobalSave();
    setGlobalOffsetStatus('idle');
    scrubTimeRef.current = null;
    isPointerScrubbingRef.current = false;
    setScrubTimeSec(null);

    if (!track) {
      setLyricOffsetSec(0);
      setHasGlobalOffset(false);
      return;
    }

    const localVal = isAdmin ? null : loadLocalLyricOffset(track.id);
    const cachedGlobal = getCachedGlobalLyricOffset(track.title, track.artist);
    setHasGlobalOffset(cachedGlobal !== null && cachedGlobal !== 0);
    setLyricOffsetSec(localVal ?? cachedGlobal ?? 0);

    let cancelled = false;
    void fetchGlobalLyricOffset(track.title, track.artist).then((globalVal) => {
      if (cancelled) return;
      setHasGlobalOffset(globalVal !== 0);
      if (isAdmin || localVal === null) {
        setLyricOffsetSec(globalVal);
      }
    });

    return () => {
      cancelled = true;
    };
  }, [track?.id, track?.title, track?.artist, isAdmin, flushPendingGlobalSave]);

  useEffect(() => {
    return () => {
      flushPendingGlobalSave();
      if (statusClearTimerRef.current !== null) {
        window.clearTimeout(statusClearTimerRef.current);
      }
    };
  }, [flushPendingGlobalSave]);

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

  const lyricOffsetRef = useRef<number>(lyricOffsetSec);
  lyricOffsetRef.current = lyricOffsetSec;

  const adjustLyricOffset = useCallback(
    (deltaOrReset: number | 'reset') => {
      if (!track?.id) return;
      const prev = lyricOffsetRef.current;
      const next =
        deltaOrReset === 'reset' ? 0 : clampLyricOffset(prev + deltaOrReset);
      lyricOffsetRef.current = next;
      setLyricOffsetSec(next);

      if (isAdmin) {
        saveLocalLyricOffset(track.id, 0);
        setHasGlobalOffset(next !== 0);
        if (pendingGlobalSaveRef.current) {
          window.clearTimeout(pendingGlobalSaveRef.current.timer);
        }
        if (statusClearTimerRef.current !== null) {
          window.clearTimeout(statusClearTimerRef.current);
          statusClearTimerRef.current = null;
        }
        setGlobalOffsetStatus('saving');
        const trackSnap = { title: track.title, artist: track.artist };
        const timer = window.setTimeout(() => {
          pendingGlobalSaveRef.current = null;
          void saveGlobalLyricOffset(trackSnap, next)
            .then(() => {
              setGlobalOffsetStatus('saved');
              statusClearTimerRef.current = window.setTimeout(() => {
                setGlobalOffsetStatus('idle');
                statusClearTimerRef.current = null;
              }, 2400);
            })
            .catch(() => {
              setGlobalOffsetStatus('error');
              statusClearTimerRef.current = window.setTimeout(() => {
                setGlobalOffsetStatus('idle');
                statusClearTimerRef.current = null;
              }, 3200);
            });
        }, 1000);
        pendingGlobalSaveRef.current = { timer, track: trackSnap, offsetSec: next };
      } else {
        saveLocalLyricOffset(track.id, next);
      }
    },
    [track?.id, track?.title, track?.artist, isAdmin],
  );

  const toggleProLyrics = useCallback(() => {
    setProLyricsEnabled((prev) => {
      const next = !prev;
      saveProLyricsPref(next);
      return next;
    });
  }, []);

  const stageRef = useRef<HTMLElement | null>(null);
  const mobileCoverRef = useRef<HTMLDivElement | null>(null);
  const desktopActiveLineRef = useRef<HTMLButtonElement | null>(null);
  const mobileActiveLineRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const touchPlayDownRef = useRef<{ id: number; x: number; y: number } | null>(null);
  const lastTouchPlayToggleAtRef = useRef(0);
  const onMinimizeRef = useRef(onMinimize);
  const onNextRef = useRef(onNext);
  const onPrevRef = useRef(onPrev);
  const externalMobileSheetRef = useRef(externalMobileSheet);
  const onSheetDragBeginRef = useRef(onSheetDragBegin);
  const onSheetDragMoveRef = useRef(onSheetDragMove);
  const onSheetDragEndRef = useRef(onSheetDragEnd);
  onMinimizeRef.current = onMinimize;
  onNextRef.current = onNext;
  onPrevRef.current = onPrev;
  externalMobileSheetRef.current = externalMobileSheet;
  onSheetDragBeginRef.current = onSheetDragBegin;
  onSheetDragMoveRef.current = onSheetDragMove;
  onSheetDragEndRef.current = onSheetDragEnd;

  const handlePlayPointerDown = useCallback((e: PointerEvent<HTMLButtonElement>) => {
    if (e.pointerType !== 'touch') return;
    touchPlayDownRef.current = { id: e.pointerId, x: e.clientX, y: e.clientY };
  }, []);

  const handlePlayPointerCancel = useCallback(() => {
    touchPlayDownRef.current = null;
  }, []);

  const handlePlayPointerUp = useCallback(
    (e: PointerEvent<HTMLButtonElement>) => {
      if (e.pointerType !== 'touch') return;
      const start = touchPlayDownRef.current;
      touchPlayDownRef.current = null;
      if (!start || start.id !== e.pointerId) return;
      if (Math.hypot(e.clientX - start.x, e.clientY - start.y) > 18) return;
      lastTouchPlayToggleAtRef.current = performance.now();
      triggerHaptic(8);
      onTogglePlay();
    },
    [onTogglePlay],
  );

  const handlePlayClick = useCallback(() => {
    if (performance.now() - lastTouchPlayToggleAtRef.current < 450) return;
    onTogglePlay();
  }, [onTogglePlay]);

  const totalListenedSec = useMemo(
    () => listeningEvents.reduce((acc, ev) => acc + (ev.listenedSec || 0), 0),
    [listeningEvents],
  );

  const [isTrackOffline, setIsTrackOffline] = useState<boolean>(() =>
    hasOfflineTrack(track?.id),
  );
  const [downloadingOffline, setDownloadingOffline] = useState(false);

  useEffect(() => {
    const sync = () => setIsTrackOffline(hasOfflineTrack(track?.id));
    sync();
    return subscribeOfflineCache(sync);
  }, [track?.id]);

  const fetchLyrics = useCallback(
    async (trackTitle: string, artistName: string, albumName?: string, durationSec?: number) => {
      if (!trackTitle.trim()) return;
      const validDur =
        typeof durationSec === 'number' && Number.isFinite(durationSec) && durationSec >= 15
          ? Math.round(durationSec)
          : 0;
      const memHit = getCachedLyrics(trackTitle, artistName, albumName);
      const memMismatch =
        memHit &&
        validDur > 0 &&
        typeof memHit.matchedDurationSec === 'number' &&
        memHit.matchedDurationSec > 0 &&
        Math.abs(memHit.matchedDurationSec - validDur) >= 3;
      if (memHit && !memMismatch) {
        setPayload(memHit);
        setLoading(false);
        return;
      }
      setLoading(true);
      try {
        if (
          track?.id &&
          trackTitle.trim().toLowerCase() === track.title.trim().toLowerCase() &&
          artistName.trim().toLowerCase() === track.artist.trim().toLowerCase()
        ) {
          const cached = await getOfflineLyrics(track.id);
          if (cached) {
            setCachedLyrics(trackTitle, artistName, cached, albumName);
            setPayload(cached);
            setLoading(false);
            return;
          }
        }
        const data = await fetchLyricsCached(trackTitle, artistName, albumName, validDur || undefined);
        setPayload(data);
      } catch {
        setPayload({
          found: false,
          instrumental: false,
          syncedLyrics: null,
          plainLyrics: null,
          error: 'No se pudo consultar LRCLIB en este momento.',
        });
      } finally {
        setLoading(false);
      }
    },
    [track?.id],
  );

  // Mobile swipe-down to dismiss & swipe artwork left/right to skip track (rAF-throttled, opaque GPU drag, zero color wash)
  useEffect(() => {
    const stageEl = stageRef.current;
    if (!stageEl) return;

    let closeTimer: number | null = null;
    let skipTimer: number | null = null;
    let rafId: number | null = null;
    let active = false;
    let mode: 'none' | 'down' | 'cover' = 'none';
    let startedOnCover = false;
    let startX = 0;
    let startY = 0;
    let startT = 0;
    let dragOriginX = 0;
    let dragOriginY = 0;
    let lastX = 0;
    let lastY = 0;
    let lastT = 0;
    let vx = 0;
    let vy = 0;
    let pendingDx = 0;
    let pendingDy = 0;
    let crossedHaptic = false;

    const clearTimers = () => {
      if (closeTimer !== null) {
        window.clearTimeout(closeTimer);
        closeTimer = null;
      }
      if (skipTimer !== null) {
        window.clearTimeout(skipTimer);
        skipTimer = null;
      }
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
        rafId = null;
      }
    };

    const resetStage = (animateMs = 0) => {
      stageEl.style.transition =
        animateMs > 0
          ? `transform ${animateMs}ms cubic-bezier(0.22, 1, 0.36, 1)`
          : 'none';
      stageEl.style.transform = 'translate3d(0, 0, 0)';
      stageEl.style.opacity = '1';
      stageEl.style.borderTopLeftRadius = '';
      stageEl.style.borderTopRightRadius = '';
    };

    const resetCover = (animateMs = 0) => {
      const coverEl = mobileCoverRef.current;
      if (!coverEl) return;
      coverEl.style.transition =
        animateMs > 0
          ? `transform ${animateMs}ms cubic-bezier(0.22, 1, 0.36, 1), opacity ${animateMs}ms ease-out`
          : 'none';
      coverEl.style.transform = 'translate3d(0, 0, 0) rotate(0deg)';
      coverEl.style.opacity = '1';
    };

    const applyDragFrame = () => {
      rafId = null;
      if (!active) return;
      if (mode === 'down') {
        const clampedDy = Math.max(0, pendingDy);
        stageEl.style.transition = 'none';
        stageEl.style.transform = `translate3d(0, ${clampedDy.toFixed(1)}px, 0)`;
        // Keep sheet 100% opaque so colors never wash out against the view behind it
        stageEl.style.opacity = '1';
      } else if (mode === 'cover') {
        const coverEl = mobileCoverRef.current;
        if (!coverEl) return;
        const clampedDx = Math.max(-180, Math.min(180, pendingDx));
        const ratio = Math.min(1, Math.abs(clampedDx) / 140);
        coverEl.style.transition = 'none';
        coverEl.style.transform = `translate3d(${clampedDx.toFixed(1)}px, 0, 0) rotate(${(clampedDx * 0.032).toFixed(2)}deg)`;
        coverEl.style.opacity = (1 - ratio * 0.36).toFixed(3);
      }
    };

    const scheduleFrame = () => {
      if (rafId !== null) return;
      rafId = window.requestAnimationFrame(applyDragFrame);
    };

    const onTouchStart = (e: TouchEvent) => {
      if (window.innerWidth >= 1024 || e.touches.length !== 1) return;
      const target = e.target as HTMLElement | null;
      if (target?.closest('[data-no-swipe="true"], input, form')) return;
      const hitButton = target?.closest('button');
      if (hitButton && !hitButton.hasAttribute('data-sheet-drag-ok')) return;
      const scroller = target?.closest('.melodix-scroll') as HTMLElement | null;
      if (scroller && scroller.scrollTop > 2) return;

      const touch = e.touches[0];
      if (!touch) return;
      if (active) {
        if (mode === 'down' && externalMobileSheetRef.current && onSheetDragEndRef.current) {
          onSheetDragEndRef.current(null, true);
        }
        active = false;
        mode = 'none';
      }
      clearTimers();
      active = true;
      mode = 'none';
      crossedHaptic = false;
      startedOnCover = Boolean(mobileCoverRef.current && target && mobileCoverRef.current.contains(target));
      startX = touch.clientX;
      startY = touch.clientY;
      startT = performance.now();
      dragOriginX = touch.clientX;
      dragOriginY = touch.clientY;
      lastX = touch.clientX;
      lastY = touch.clientY;
      pendingDx = 0;
      pendingDy = 0;
      lastT = startT;
      vx = 0;
      vy = 0;
    };

    const onTouchMove = (e: TouchEvent) => {
      if (!active) return;
      if (e.touches.length === 0) {
        finish(false);
        return;
      }
      if (e.touches.length > 1) {
        if (mode !== 'none') finish(false);
        else active = false;
        return;
      }
      const touch = e.touches[0];
      if (!touch) return;
      const now = performance.now();
      const dt = now - lastT;
      if (dt > 0) {
        const instantVx = (touch.clientX - lastX) / dt;
        const instantVy = (touch.clientY - lastY) / dt;
        vx = vx * 0.4 + instantVx * 0.6;
        vy = vy * 0.4 + instantVy * 0.6;
        lastT = now;
      }
      lastX = touch.clientX;
      lastY = touch.clientY;

      const rawDx = touch.clientX - startX;
      const rawDy = touch.clientY - startY;

      if (mode === 'none') {
        if (startedOnCover && Math.abs(rawDx) > 8 && Math.abs(rawDx) > Math.abs(rawDy) * 1.15) {
          mode = 'cover';
          dragOriginX = startX;
        } else if (rawDy > 4 && rawDy > Math.abs(rawDx) * 1.0 && (onMinimizeRef.current || externalMobileSheetRef.current)) {
          mode = 'down';
          dragOriginY = startY;
          if (externalMobileSheetRef.current && onSheetDragBeginRef.current) {
            onSheetDragBeginRef.current('down', touch.clientY, startY, startT);
          } else {
            stageEl.style.borderTopLeftRadius = '24px';
            stageEl.style.borderTopRightRadius = '24px';
          }
        } else if (Math.abs(rawDx) > 18 || rawDy < -14) {
          active = false;
          return;
        } else {
          return;
        }
      }

      if (mode === 'down') {
        if (e.cancelable) e.preventDefault();
        if (externalMobileSheetRef.current && onSheetDragMoveRef.current) {
          onSheetDragMoveRef.current(touch.clientY);
        } else {
          pendingDy = Math.max(0, touch.clientY - dragOriginY);
          scheduleFrame();
        }
      } else if (mode === 'cover') {
        if (!mobileCoverRef.current) return;
        if (e.cancelable) e.preventDefault();
        pendingDx = touch.clientX - dragOriginX;
        const past = Math.abs(Math.max(-180, Math.min(180, pendingDx))) >= 68;
        if (past && !crossedHaptic) {
          crossedHaptic = true;
          triggerHaptic(6);
        } else if (!past && crossedHaptic) {
          crossedHaptic = false;
        }
        scheduleFrame();
      }
    };

    const finish = (cancelled: boolean, endClientY?: number) => {
      if (!active) return;
      const finalMode = mode;
      const dx = lastX - dragOriginX;
      const finalY = typeof endClientY === 'number' ? endClientY : lastY;
      const dy = finalY - dragOriginY;
      active = false;
      mode = 'none';
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
        rafId = null;
      }

      if (finalMode === 'down') {
        if (externalMobileSheetRef.current && onSheetDragEndRef.current) {
          onSheetDragEndRef.current(cancelled ? null : finalY, cancelled);
          return;
        }
        const viewportH = stageEl.offsetHeight || window.innerHeight;
        const threshold = Math.min(140, viewportH * 0.22);
        const shouldClose = !cancelled && Boolean(onMinimizeRef.current) && (vy > 0.48 || (vy >= -0.25 && dy >= threshold));
        if (shouldClose && onMinimizeRef.current) {
          triggerHaptic(8);
          const remaining = Math.max(0, viewportH - Math.max(0, dy));
          const speed = Math.max(1.35, Math.abs(vy));
          const durationMs = Math.max(145, Math.min(220, Math.round(remaining / speed)));
          stageEl.style.transition = `transform ${durationMs}ms cubic-bezier(0.22, 1, 0.36, 1)`;
          stageEl.style.transform = `translate3d(0, ${viewportH}px, 0)`;
          stageEl.style.opacity = '1';
          closeTimer = window.setTimeout(() => {
            closeTimer = null;
            onMinimizeRef.current?.();
            resetStage(0);
          }, durationMs);
        } else {
          resetStage(190);
        }
      } else if (finalMode === 'cover') {
        const coverEl = mobileCoverRef.current;
        const shouldNext = !cancelled && (dx <= -68 || (vx < -0.48 && dx < -24));
        const shouldPrev = !cancelled && (dx >= 68 || (vx > 0.48 && dx > 24));
        if ((shouldNext || shouldPrev) && coverEl) {
          const dir = shouldNext ? -1 : 1;
          if (!crossedHaptic) triggerHaptic(8);
          coverEl.style.transition = 'transform 160ms cubic-bezier(0.22, 1, 0.36, 1), opacity 140ms ease-out';
          coverEl.style.transform = `translate3d(${dir * 210}px, 0, 0) rotate(${dir * 7}deg)`;
          coverEl.style.opacity = '0';
          skipTimer = window.setTimeout(() => {
            skipTimer = null;
            if (shouldNext) onNextRef.current();
            else onPrevRef.current();
            resetCover(0);
          }, 135);
        } else {
          resetCover(190);
        }
      }
    };

    const onTouchEnd = (e: TouchEvent) => {
      const endTouch = e.changedTouches[0];
      finish(false, endTouch ? endTouch.clientY : undefined);
    };
    const onTouchCancel = () => {
      // Preserve momentum/position if WebView cancels a live downward sheet drag
      finish(mode !== 'down', mode === 'down' ? lastY : undefined);
    };

    stageEl.addEventListener('touchstart', onTouchStart, { passive: true });
    stageEl.addEventListener('touchmove', onTouchMove, { passive: false });
    stageEl.addEventListener('touchend', onTouchEnd, { passive: true });
    stageEl.addEventListener('touchcancel', onTouchCancel, { passive: true });

    return () => {
      if (active && mode === 'down' && externalMobileSheetRef.current && onSheetDragEndRef.current) {
        onSheetDragEndRef.current(null, true);
      }
      active = false;
      mode = 'none';
      clearTimers();
      stageEl.removeEventListener('touchstart', onTouchStart);
      stageEl.removeEventListener('touchmove', onTouchMove);
      stageEl.removeEventListener('touchend', onTouchEnd);
      stageEl.removeEventListener('touchcancel', onTouchCancel);
      resetStage(0);
      resetCover(0);
    };
  }, []);

  const durationRetryKeyRef = useRef<string>('');
  useEffect(() => {
    if (!track) {
      setPayload(null);
      setAdaptiveRgb(DEFAULT_RGB);
      durationRetryKeyRef.current = '';
      return;
    }
    const cached = getCachedLyrics(track.title, track.artist, track.album);
    const validDur =
      typeof track.durationSec === 'number' && Number.isFinite(track.durationSec) && track.durationSec >= 15
        ? Math.round(track.durationSec)
        : 0;
    const durMismatch =
      cached &&
      validDur > 0 &&
      typeof cached.matchedDurationSec === 'number' &&
      cached.matchedDurationSec > 0 &&
      Math.abs(cached.matchedDurationSec - validDur) >= 3;
    const retryKey = `${track.id}::${Math.round(validDur / 2) * 2}`;
    if (cached) {
      setPayload(cached);
    }
    setManualTrack(track.title);
    setManualArtist(track.artist);
    setShowManualSearch(false);
    setMenuOpen(false);
    setTranslationMode('off');
    setTranslatedLines(null);
    setTranslationError('');
    if (!cached || (durMismatch && durationRetryKeyRef.current !== retryKey)) {
      durationRetryKeyRef.current = retryKey;
      void fetchLyrics(track.title, track.artist, track.album, validDur || undefined);
    }
  }, [track, fetchLyrics]);

  useEffect(() => {
    setFullscreenArtError(false);
  }, [track?.coverUrl]);

  useEffect(() => {
    if (!track || !preferences.lyricsAdaptiveColor) {
      setAdaptiveRgb(DEFAULT_RGB);
      setAdaptivePalette(DEFAULT_GLASS_PALETTE);
      return;
    }
    let cancelled = false;
    const coverSrc = track.coverUrl || FALLBACK_ART;
    const cachedRgb = getCachedDominantColor(coverSrc);
    if (cachedRgb) {
      setAdaptiveRgb(cachedRgb);
    } else {
      void extractDominantColor(coverSrc).then((rgb) => {
        if (!cancelled) setAdaptiveRgb(rgb);
      });
    }
    const cachedPal = getCachedAdaptivePalette(coverSrc);
    if (cachedPal) {
      setAdaptivePalette(cachedPal);
    } else {
      void extractAdaptivePalette(coverSrc).then((pal) => {
        if (!cancelled) setAdaptivePalette(pal);
      });
    }
    return () => {
      cancelled = true;
    };
  }, [track, preferences.lyricsAdaptiveColor]);

  useEffect(() => {
    const onFullscreenChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', onFullscreenChange);
    return () => document.removeEventListener('fullscreenchange', onFullscreenChange);
  }, []);

  useEffect(() => {
    if (!menuOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    window.addEventListener('mousedown', onPointerDown);
    return () => window.removeEventListener('mousedown', onPointerDown);
  }, [menuOpen]);

  const toggleFullscreen = async () => {
    const el = stageRef.current;
    if (!el) return;
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
      } else if (el.requestFullscreen) {
        await el.requestFullscreen();
      }
    } catch {
      // Ignore fullscreen denial in restricted iframes
    }
  };

  const syncedLines = useMemo(
    () => parseLrc(payload?.syncedLyrics, track?.durationSec),
    [payload?.syncedLyrics, track?.durationSec],
  );
  const isScrubbing = scrubTimeSec !== null;
  const displayTimeSec = isScrubbing ? scrubTimeSec : currentTimeSec;
  const adjustedTimeSec = Math.max(0, displayTimeSec + lyricOffsetSec);
  const activeIndex = useMemo(
    () => getActiveLyricIndex(syncedLines, adjustedTimeSec),
    [syncedLines, adjustedTimeSec],
  );
  const glowRgbObj = useMemo(
    () => ({ r: adaptiveRgb.r, g: adaptiveRgb.g, b: adaptiveRgb.b }),
    [adaptiveRgb.r, adaptiveRgb.g, adaptiveRgb.b],
  );
  const plainLines = useMemo(
    () => (payload?.plainLyrics ? payload.plainLyrics.split(/\r?\n/) : []),
    [payload?.plainLyrics],
  );
  const targetLang = preferences.language === 'en' ? 'en' : 'es';

  const requestLyricsTransform = useCallback(
    async (mode: 'translate' | 'romanize') => {
      if (!track) return;
      if (translationMode === mode) {
        setTranslationMode('off');
        setTranslatedLines(null);
        setTranslationError('');
        return;
      }
      const sourceLines = syncedLines.length > 0 ? syncedLines.map((l) => l.text) : plainLines;
      if (sourceLines.length === 0) {
        setTranslationError('No hay letra disponible para transformar.');
        return;
      }
      const cacheKey = `${track.id}::${mode}::${targetLang}::${sourceLines.length}`;
      const cached = lyricsTransformCache.get(cacheKey);
      if (cached) {
        setTranslationMode(mode);
        setTranslatedLines(cached);
        setTranslationError('');
        return;
      }
      setTranslationMode(mode);
      setTranslating(true);
      setTranslationError('');
      try {
        const res = await fetch('/api/music/lyrics/translate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ lines: sourceLines, targetLang, mode }),
        });
        const data = (await res.json()) as { lines?: string[]; error?: string };
        if (!res.ok || !Array.isArray(data.lines)) {
          setTranslationError(data.error || 'No se pudo procesar la letra.');
          setTranslatedLines(null);
          return;
        }
        lyricsTransformCache.set(cacheKey, data.lines);
        if (lyricsTransformCache.size > 60) {
          const oldest = lyricsTransformCache.keys().next().value;
          if (oldest) lyricsTransformCache.delete(oldest);
        }
        setTranslatedLines(data.lines);
      } catch {
        setTranslationError('Error de conexión al traducir la letra.');
        setTranslatedLines(null);
      } finally {
        setTranslating(false);
      }
    },
    [track, translationMode, syncedLines, plainLines, targetLang],
  );

  const canvasPrimaryHex = `rgb(${adaptivePalette.primary.r}, ${adaptivePalette.primary.g}, ${adaptivePalette.primary.b})`;
  const canvasPrimary = `#${[adaptivePalette.primary.r, adaptivePalette.primary.g, adaptivePalette.primary.b]
    .map((n) => Math.max(0, Math.min(255, n)).toString(16).padStart(2, '0'))
    .join('')}`;
  const canvasSecondary = `#${[adaptivePalette.secondary.r, adaptivePalette.secondary.g, adaptivePalette.secondary.b]
    .map((n) => Math.max(0, Math.min(255, n)).toString(16).padStart(2, '0'))
    .join('')}`;
  const canvasAccent = `#${[r_fallback(adaptiveRgb.r), r_fallback(adaptiveRgb.g), r_fallback(adaptiveRgb.b)]
    .map((n) => Math.max(0, Math.min(255, n)).toString(16).padStart(2, '0'))
    .join('')}`;
  function r_fallback(v: number): number {
    return Math.min(255, Math.round(v * 1.18 + 20));
  }
  void canvasPrimaryHex;

  useEffect(() => {
    if (activeIndex < 0 || isScrubbing) return;
    const behavior = preferences.reducedMotion ? 'auto' : 'smooth';
    if (window.innerWidth >= 1024 && desktopActiveLineRef.current) {
      desktopActiveLineRef.current.scrollIntoView({ block: 'center', behavior });
    } else if (mobileLyricsActive && mobileActiveLineRef.current) {
      mobileActiveLineRef.current.scrollIntoView({ block: 'center', behavior });
    }
  }, [activeIndex, isScrubbing, preferences.reducedMotion, mobileLyricsActive]);

  const handleManualSearch = (e: FormEvent) => {
    e.preventDefault();
    if (!manualTrack.trim()) return;
    void fetchLyrics(manualTrack, manualArtist, undefined, track?.durationSec);
    setShowManualSearch(false);
  };

  if (stageTab === 'stats') {
    return (
      <div className="flex flex-col gap-5 px-3 pt-[calc(0.5rem+var(--safe-top))] pb-[calc(0.75rem+var(--safe-bottom))] sm:px-4 sm:pt-[calc(0.75rem+var(--safe-top))] lg:p-0">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div
            className="inline-flex items-center gap-1 rounded-full border border-[#322359] bg-[#130C21]/90 p-1 max-w-full overflow-x-auto no-scrollbar"
            role="tablist"
            aria-label="Modo de vista en Letras"
          >
            <button
              type="button"
              role="tab"
              aria-selected={false}
              onClick={() => setStageTab('lyrics')}
              className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full text-xs font-semibold text-[#B6A9D6] hover:text-white transition-colors"
            >
              <MicVocal className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Reproductor y letra</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={true}
              onClick={() => setStageTab('stats')}
              className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full text-xs font-semibold bg-[#9333EA] text-white transition-colors"
            >
              <BarChart2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Tiempo de escucha</span>
              {totalListenedSec > 0 && (
                <span className="font-mono text-[11px] opacity-85 tabular-nums">
                  · {formatHumanTimeSpan(totalListenedSec)}
                </span>
              )}
            </button>
          </div>
          {onMinimize && (
            <button
              type="button"
              onClick={onMinimize}
              className="lg:hidden inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-[#322359] bg-[#130C21] text-xs font-medium text-[#E9D5FF]"
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Volver</span>
            </button>
          )}
        </div>
        <StatsView
          events={listeningEvents}
          isSignedIn={isSignedIn}
          onOpenAuth={onOpenAuth}
          onOpenArtist={(name) => onOpenArtist(name)}
          onPlayTrackFromTitle={onSearchPlayTrack}
        />
      </div>
    );
  }

  if (!track) {
    return (
      <div className="rounded-2xl border border-[#2C204A] bg-[#140E24] px-6 py-20 text-center flex flex-col items-center gap-3.5">
        <span className="h-14 w-14 rounded-2xl bg-[#20143B] border border-[#3B2A66] flex items-center justify-center text-[#C084FC]">
          <MicVocal className="h-7 w-7" aria-hidden="true" />
        </span>
        <h2 className="font-display text-2xl font-bold text-[#F5F3FF]">
          Selecciona una canción para ver portada y letra
        </h2>
        <p className="max-w-md text-sm text-[#A79EC4]">
          Pulsa cualquier tema en Inicio o Explorar para disfrutar de su carátula inmersiva y letra sincronizada.
        </p>
        <button
          type="button"
          onClick={onGoToExplore}
          className="mt-2 inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-[#9333EA] hover:bg-[#A855F7] text-white text-sm font-semibold transition-colors"
        >
          <Compass className="h-4 w-4" aria-hidden="true" />
          <span>Ir a Explorar</span>
        </button>
      </div>
    );
  }

  const artSrc = track.coverUrl || FALLBACK_ART;
  const { r, g, b } = adaptiveRgb;
  const darkerR = Math.max(10, Math.round(r * 0.42));
  const darkerG = Math.max(8, Math.round(g * 0.42));
  const darkerB = Math.max(14, Math.round(b * 0.42));
  const midR = Math.round((r + darkerR) / 2);
  const midG = Math.round((g + darkerG) / 2);
  const midB = Math.round((b + darkerB) / 2);

  const duration = track.durationSec || 0;
  const clampedTime = Math.min(displayTimeSec, duration || 1);
  const seekPercent = duration > 0 ? Math.min(100, Math.max(0, (clampedTime / duration) * 100)) : 0;

  const mobileContextLabel =
    track.album && track.album !== track.title ? track.album : track.artist;

  const teaserLyric =
    syncedLines.length > 0
      ? (activeIndex >= 0 ? syncedLines[activeIndex]?.text : syncedLines[0]?.text) || 'Ver letra'
      : loading
        ? 'Buscando letra...'
        : payload?.plainLyrics
          ? payload.plainLyrics.split('\n').find((l) => l.trim()) || 'Ver letra'
          : payload?.instrumental
            ? 'Pista instrumental'
            : 'Toca para buscar letra';

  const alignClass =
    preferences.lyricsAlign === 'right'
      ? 'text-right items-end'
      : preferences.lyricsAlign === 'center'
        ? 'text-center items-center'
        : 'text-left items-start';

  const sizeClasses: Record<
    LyricsFontSize,
    {
      active: string;
      idle: string;
      plain: string;
      mobileActive: string;
      mobileIdle: string;
      mobilePlain: string;
    }
  > = {
    normal: {
      active: isFullscreen
        ? 'text-3xl sm:text-4xl lg:text-[42px] xl:text-[48px]'
        : 'text-2xl sm:text-3xl lg:text-[34px]',
      idle: isFullscreen
        ? 'text-2xl sm:text-3xl lg:text-[32px] xl:text-[36px]'
        : 'text-xl sm:text-2xl lg:text-[27px]',
      plain: isFullscreen
        ? 'text-2xl sm:text-3xl lg:text-[30px] xl:text-[34px]'
        : 'text-xl sm:text-2xl lg:text-[26px]',
      mobileActive: 'text-[21px] leading-[1.4]',
      mobileIdle: 'text-[19px] leading-[1.45]',
      mobilePlain: 'text-[18px] leading-[1.6]',
    },
    large: {
      active: isFullscreen
        ? 'text-4xl sm:text-5xl lg:text-[52px] xl:text-[58px]'
        : 'text-3xl sm:text-4xl lg:text-[42px]',
      idle: isFullscreen
        ? 'text-3xl sm:text-4xl lg:text-[38px] xl:text-[42px]'
        : 'text-2xl sm:text-3xl lg:text-[33px]',
      plain: isFullscreen
        ? 'text-3xl sm:text-4xl lg:text-[34px] xl:text-[38px]'
        : 'text-2xl sm:text-3xl lg:text-[31px]',
      mobileActive: 'text-[25px] leading-[1.36]',
      mobileIdle: 'text-[22px] leading-[1.42]',
      mobilePlain: 'text-[21px] leading-[1.58]',
    },
    cinema: {
      active: isFullscreen
        ? 'text-4xl sm:text-5xl lg:text-[62px] xl:text-[72px]'
        : 'text-4xl sm:text-5xl lg:text-[52px]',
      idle: isFullscreen
        ? 'text-3xl sm:text-4xl lg:text-[44px] xl:text-[50px]'
        : 'text-3xl sm:text-4xl lg:text-[40px]',
      plain: isFullscreen
        ? 'text-3xl sm:text-4xl lg:text-[40px] xl:text-[46px]'
        : 'text-3xl sm:text-4xl lg:text-[36px]',
      mobileActive: 'text-[29px] leading-[1.32]',
      mobileIdle: 'text-[26px] leading-[1.38]',
      mobilePlain: 'text-[24px] leading-[1.55]',
    },
  };

  const isGlassTheme = preferences.accentTheme === 'glass';
  const activeSizeClass = sizeClasses[preferences.lyricsFontSize].active;
  const idleSizeClass = sizeClasses[preferences.lyricsFontSize].idle;
  const plainSizeClass = sizeClasses[preferences.lyricsFontSize].plain;
  const mobileActiveSizeClass = sizeClasses[preferences.lyricsFontSize].mobileActive;
  const mobileIdleSizeClass = sizeClasses[preferences.lyricsFontSize].mobileIdle;
  const mobilePlainSizeClass = sizeClasses[preferences.lyricsFontSize].mobilePlain;

  return (
    <section
      ref={stageRef}
      data-lyrics-stage="true"
      aria-label={`Reproductor y letra de ${track.title}`}
      className={`relative overflow-hidden select-none ${
        isGlassTheme
          ? isFullscreen || externalMobileSheet
            ? 'bg-[#070812]'
            : 'bg-transparent'
          : 'bg-[#120726]'
      } ${
        isFullscreen
          ? 'h-screen w-screen rounded-none'
          : 'h-[100dvh] w-full lg:-mx-7 lg:-my-6 lg:w-auto lg:h-[calc(100vh-116px)]'
      } flex flex-col lg:flex-row lg:transition-colors lg:duration-700`}
    >
      {/* Solid blurred glass backing inside the persistent mobile sheet so Home never bleeds through Cristal theme */}
      {externalMobileSheet && isGlassTheme && (
        <div
          aria-hidden="true"
          className="lg:hidden pointer-events-none absolute inset-0 overflow-hidden bg-[#070812]"
          style={{ contain: 'strict' }}
        >
          {!fullscreenArtError && (
            <img
              src={artSrc}
              alt=""
              loading="eager"
              decoding="async"
              referrerPolicy="no-referrer"
              onError={() => setFullscreenArtError(true)}
              className="absolute -inset-12 h-[calc(100%+6rem)] w-[calc(100%+6rem)] object-cover opacity-55 blur-[28px] saturate-150 scale-110 transform-gpu will-change-transform"
            />
          )}
          <div
            className="absolute -top-[18%] -left-[12%] h-[68vmax] w-[68vmax] rounded-full opacity-75 transform-gpu"
            style={{
              background: `radial-gradient(circle, rgba(${adaptivePalette.primary.r}, ${adaptivePalette.primary.g}, ${adaptivePalette.primary.b}, 0.58) 0%, transparent 68%)`,
            }}
          />
          <div
            className="absolute -bottom-[20%] -right-[10%] h-[72vmax] w-[72vmax] rounded-full opacity-70 transform-gpu"
            style={{
              background: `radial-gradient(circle, rgba(${adaptivePalette.secondary.r}, ${adaptivePalette.secondary.g}, ${adaptivePalette.secondary.b}, 0.52) 0%, transparent 68%)`,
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

      {/* Mobile background: adaptive cover color at top fading into MeloDix purple at bottom controls */}
      <div
        aria-hidden="true"
        className="lg:hidden absolute inset-0 pointer-events-none"
        style={{
          background: isGlassTheme
            ? `linear-gradient(178deg, rgba(${r}, ${g}, ${b}, 0.28) 0%, rgba(10, 12, 22, 0.36) 55%, rgba(8, 10, 18, 0.58) 100%)`
            : `linear-gradient(178deg, rgb(${r}, ${g}, ${b}) 0%, rgb(${midR}, ${midG}, ${midB}) 36%, rgb(46, 17, 92) 64%, rgb(24, 9, 48) 84%, rgb(13, 6, 26) 100%)`,
        }}
      />
      {canvasBackground && (
        <CanvasBackdrop
          primary={canvasPrimary}
          secondary={canvasSecondary}
          accent={canvasAccent}
          isPlaying={isPlaying}
          reducedMotion={preferences.reducedMotion}
          paused={externalMobileSheet && !sheetEngaged}
          getAudioEnergy={getAudioEnergy}
          className="lg:hidden absolute inset-0 h-full w-full opacity-75"
        />
      )}

      {/* Desktop background: cohesive MeloDix deep purple or full dynamic cover backdrop in fullscreen */}
      {isFullscreen ? (
        <div
          aria-hidden="true"
          className="hidden lg:block absolute inset-0 pointer-events-none overflow-hidden"
          style={{
            background: isGlassTheme
              ? '#070812'
              : `radial-gradient(circle at 18% 50%, rgba(${r}, ${g}, ${b}, 0.28) 0%, rgba(42, 16, 84, 0.96) 44%, rgb(24, 9, 50) 76%, rgb(14, 6, 30) 100%)`,
          }}
        >
          {(isGlassTheme || preferences.lyricsAdaptiveColor) && !fullscreenArtError && (
            <img
              key={`fs-bg-${artSrc}`}
              src={artSrc}
              alt=""
              referrerPolicy="no-referrer"
              onError={() => setFullscreenArtError(true)}
              className={`absolute -inset-12 h-[calc(100%+6rem)] w-[calc(100%+6rem)] object-cover blur-[28px] saturate-150 scale-110 transform-gpu will-change-transform transition-opacity duration-700 ${
                isGlassTheme ? 'opacity-60' : 'opacity-35'
              }`}
            />
          )}
          <div
            className="glass-orb-a absolute -top-[18%] -left-[12%] h-[68vmax] w-[68vmax] rounded-full opacity-75 transform-gpu transition-[background] duration-700"
            style={{
              background: `radial-gradient(circle, rgba(${adaptivePalette.primary.r}, ${adaptivePalette.primary.g}, ${adaptivePalette.primary.b}, 0.6) 0%, transparent 68%)`,
            }}
          />
          <div
            className="glass-orb-b absolute -bottom-[20%] -right-[10%] h-[72vmax] w-[72vmax] rounded-full opacity-70 transform-gpu transition-[background] duration-700"
            style={{
              background: `radial-gradient(circle, rgba(${adaptivePalette.secondary.r}, ${adaptivePalette.secondary.g}, ${adaptivePalette.secondary.b}, 0.54) 0%, transparent 68%)`,
            }}
          />
          {canvasBackground && (
            <CanvasBackdrop
              primary={canvasPrimary}
              secondary={canvasSecondary}
              accent={canvasAccent}
              isPlaying={isPlaying}
              reducedMotion={preferences.reducedMotion}
              getAudioEnergy={getAudioEnergy}
              className="absolute inset-0 h-full w-full opacity-85"
            />
          )}
          <div
            className="absolute inset-0"
            style={{
              background: isGlassTheme
                ? 'radial-gradient(circle at 50% 0%, rgba(10, 12, 22, 0.22) 0%, rgba(7, 8, 16, 0.64) 100%)'
                : 'radial-gradient(circle at 30% 50%, rgba(14, 6, 30, 0.25) 0%, rgba(14, 6, 30, 0.72) 100%)',
            }}
          />
        </div>
      ) : (
        <div
          aria-hidden="true"
          className="hidden lg:block absolute inset-0 pointer-events-none transition-colors duration-700"
          style={{
            background: isGlassTheme
              ? `radial-gradient(circle at 20% 45%, rgba(${r}, ${g}, ${b}, 0.22) 0%, rgba(10, 12, 22, 0.16) 58%, rgba(8, 10, 18, 0.26) 100%)`
              : `radial-gradient(circle at 18% 50%, rgba(${r}, ${g}, ${b}, 0.18) 0%, rgba(42, 16, 84, 0.96) 40%, rgb(24, 9, 50) 74%, rgb(14, 6, 30) 100%)`,
          }}
        >
          {canvasBackground && (
            <CanvasBackdrop
              primary={canvasPrimary}
              secondary={canvasSecondary}
              accent={canvasAccent}
              isPlaying={isPlaying}
              reducedMotion={preferences.reducedMotion}
              getAudioEnergy={getAudioEnergy}
              className="absolute inset-0 h-full w-full opacity-75"
            />
          )}
        </div>
      )}

      {/* ===================== MOBILE SPOTIFY-STYLE NOW PLAYING ===================== */}
      <div
        style={{
          touchAction: mobileLyricsActive ? 'pan-y' : 'none',
          overscrollBehavior: 'none',
        }}
        className="lg:hidden relative z-10 flex-1 min-h-0 flex flex-col px-5 pt-[calc(0.45rem+var(--safe-top))] pb-[calc(1.1rem+var(--safe-bottom))] gap-2.5 max-w-md w-full mx-auto"
      >
        {/* Subtle native pull-down grab indicator */}
        <div
          aria-hidden="true"
          style={{ touchAction: 'none' }}
          className="mx-auto h-1 w-9 rounded-full bg-white/25 shrink-0"
        />
        {/* Top Bar: Collapse (v) · Reproduciendo · Options (⋮) */}
        <div
          style={{ touchAction: 'none' }}
          className="flex items-center justify-between gap-3 h-10 shrink-0"
        >
          <button
            type="button"
            onClick={() => (onMinimize ? onMinimize() : onGoToExplore())}
            aria-label="Minimizar reproductor móvil"
            className="h-9 w-9 -ml-1.5 rounded-full text-white/90 hover:bg-white/10 active:scale-90 flex items-center justify-center transition-[background-color,transform] duration-150 shrink-0"
          >
            <ChevronDown className="h-6 w-6" />
          </button>

          <div className="min-w-0 flex-1 text-center">
            <p className="text-[10px] font-medium uppercase tracking-[0.12em] text-white/75 truncate">
              Reproduciendo en MeloDix
            </p>
            <p className="text-xs font-bold text-white truncate">{mobileContextLabel}</p>
          </div>

          <button
            type="button"
            onClick={() => setMenuOpen((prev) => !prev)}
            aria-label="Opciones de reproducción y letra"
            aria-expanded={menuOpen}
            className="h-9 w-9 -mr-1.5 rounded-full text-white/90 hover:bg-white/10 flex items-center justify-center transition-colors shrink-0"
          >
            <MoreVertical className="h-5 w-5" />
          </button>
        </div>

        {/* Unified Mobile Content Slot */}
        <div
          className={`flex-1 min-h-0 flex flex-col ${
            mobileLyricsActive ? 'gap-3' : 'justify-between pt-2 pb-1'
          }`}
        >
        {/* Middle Stage: Artwork + Live Lyric Line OR Compact "Letra chica" inside the same slot */}
        {!mobileLyricsActive ? (
          <div className="flex-1 min-h-0 flex flex-col items-center justify-center gap-4 w-full max-w-[344px] mx-auto">
            <div
              ref={mobileCoverRef}
              style={{ touchAction: 'none' }}
              className="w-[min(86vw,43dvh)] max-w-[344px] aspect-square rounded-2xl overflow-hidden shadow-[0_24px_60px_rgba(0,0,0,0.62)] ring-1 ring-white/10 bg-[#12141C] shrink-0 will-change-transform"
            >
              <img
                src={artSrc}
                alt={`Portada de ${track.album || track.title}`}
                loading="eager"
                draggable={false}
                referrerPolicy="no-referrer"
                fetchPriority="high"
                onError={(e) => {
                  if (e.currentTarget.src !== window.location.origin + FALLBACK_ART) {
                    e.currentTarget.src = FALLBACK_ART;
                  }
                }}
                className={`h-full w-full object-cover transition-transform duration-1000 ${
                  isPlaying && !preferences.reducedMotion ? 'scale-[1.025]' : 'scale-100'
                }`}
              />
            </div>

            {/* Live Single Lyric Line right beneath the cover */}
            <button
              type="button"
              data-sheet-drag-ok="true"
              onClick={() => setMobileLyricsActive(true)}
              aria-label="Abrir letra de la canción"
              className="w-full flex items-center justify-between gap-3 py-0.5 text-left group"
            >
              <span className="text-[16px] font-semibold text-white/95 group-hover:text-white truncate">
                {proLyricsEnabled && syncedLines.length > 0 && activeIndex >= 0 && !isScrubbing ? (
                  <KaraokeLyricLine
                    line={syncedLines[activeIndex]}
                    currentTimeSec={adjustedTimeSec}
                    isPlaying={isPlaying}
                    playbackRate={playbackRate}
                    reducedMotion={preferences.reducedMotion}
                    glowRgb={glowRgbObj}
                    compact
                  />
                ) : (
                  teaserLyric
                )}
              </span>
              <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white/12 group-hover:bg-white/20 text-[11px] font-semibold text-white/95 shrink-0 transition-colors">
                {proLyricsEnabled && syncedLines.length > 0 ? (
                  <Sparkles className="h-3.5 w-3.5 text-[#E9D5FF]" aria-hidden="true" />
                ) : (
                  <MicVocal className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                <span>{proLyricsEnabled && syncedLines.length > 0 ? 'Letra Pro' : 'Letra'}</span>
              </span>
            </button>
          </div>
        ) : (
          /* Compact "Letra chica" Card directly inside the mobile Now Playing stage */
          <div className="flex-1 min-h-[210px] w-full max-w-[360px] mx-auto rounded-2xl border border-white/15 bg-[#0C0816]/62 flex flex-col overflow-hidden shadow-[0_18px_46px_rgba(0,0,0,0.42)]">
            <div className="flex items-center justify-between gap-2 px-3.5 py-2.5 border-b border-white/12 shrink-0">
              <div className="flex items-center gap-2 min-w-0">
                <img
                  src={artSrc}
                  alt=""
                  referrerPolicy="no-referrer"
                  className="h-7 w-7 rounded object-cover shrink-0 border border-white/15"
                />
                <span className="text-xs font-bold text-white truncate">
                  Letra {syncedLines.length > 0 ? 'sincronizada' : ''}
                </span>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                <div className="flex items-center rounded-full bg-white/10 p-0.5 mr-0.5" role="group" aria-label="Tamaño de letra">
                  {(
                    [
                      { id: 'normal', label: 'A' },
                      { id: 'large', label: 'A+' },
                      { id: 'cinema', label: 'A++' },
                    ] as Array<{ id: LyricsFontSize; label: string }>
                  ).map((sz) => (
                    <button
                      key={`mob-sz-${sz.id}`}
                      type="button"
                      onClick={() => onUpdatePreferences({ lyricsFontSize: sz.id })}
                      aria-pressed={preferences.lyricsFontSize === sz.id}
                      className={`px-2 py-0.5 rounded-full text-[10px] font-bold transition-colors ${
                        preferences.lyricsFontSize === sz.id
                          ? 'bg-white text-[#120B21]'
                          : 'text-white/80 hover:text-white'
                      }`}
                    >
                      {sz.label}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={toggleProLyrics}
                  aria-pressed={proLyricsEnabled}
                  aria-label="Activar o desactivar Letra Pro letra por letra"
                  className={`inline-flex items-center gap-1 px-2 py-1 rounded-full text-[10px] font-bold transition-colors ${
                    proLyricsEnabled
                      ? 'bg-white text-[#120B21]'
                      : 'bg-white/10 text-white/75 hover:text-white'
                  }`}
                >
                  <Sparkles className="h-3 w-3" aria-hidden="true" />
                  <span>Pro</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowManualSearch((prev) => !prev)}
                  aria-label="Buscar otra letra en LRCLIB"
                  className="h-7 w-7 rounded-full bg-white/10 hover:bg-white/20 text-white/85 flex items-center justify-center transition-colors"
                >
                  <Search className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setMobileLyricsActive(false)}
                  className="px-2.5 py-1 rounded-full bg-white/15 hover:bg-white/25 text-[11px] font-semibold text-white transition-colors"
                >
                  Portada
                </button>
              </div>
            </div>

            {showManualSearch && (
              <form
                onSubmit={handleManualSearch}
                className="p-2.5 border-b border-white/10 bg-black/30 flex flex-col gap-2 shrink-0"
              >
                <div className="grid grid-cols-2 gap-1.5">
                  <input
                    type="text"
                    value={manualTrack}
                    onChange={(e) => setManualTrack(e.target.value)}
                    placeholder="Título"
                    aria-label="Título para buscar letra"
                    className="rounded-lg border border-white/15 bg-black/40 px-2.5 py-1 text-xs text-white placeholder:text-white/45 focus:border-white/50 focus:outline-none"
                  />
                  <input
                    type="text"
                    value={manualArtist}
                    onChange={(e) => setManualArtist(e.target.value)}
                    placeholder="Artista"
                    aria-label="Artista para buscar letra"
                    className="rounded-lg border border-white/15 bg-black/40 px-2.5 py-1 text-xs text-white placeholder:text-white/45 focus:border-white/50 focus:outline-none"
                  />
                </div>
                <div className="flex items-center justify-end gap-1.5">
                  <button
                    type="button"
                    onClick={() => setShowManualSearch(false)}
                    className="px-2.5 py-1 rounded-md text-[11px] text-white/70 hover:text-white"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    className="px-3 py-1 rounded-md bg-white/20 hover:bg-white/30 text-[11px] font-semibold text-white"
                  >
                    Buscar
                  </button>
                </div>
              </form>
            )}

            <div className="flex-1 min-h-0 overflow-y-auto melodix-scroll lyrics-mask px-4 py-4">
              {loading ? (
                <div className="flex flex-col gap-3 py-4 animate-pulse">
                  {Array.from({ length: 6 }).map((_, i) => (
                    <div
                      key={i}
                      className="h-4 rounded bg-white/15"
                      style={{ width: `${52 + ((i * 17) % 38)}%` }}
                    />
                  ))}
                </div>
              ) : syncedLines.length > 0 ? (
                <div className="flex flex-col gap-3.5 text-left" role="list" aria-label="Letra sincronizada">
                  {syncedLines.map((line, index) => {
                    const isActive = index === activeIndex;
                    const isPast = activeIndex >= 0 && index < activeIndex;
                    const dist = activeIndex >= 0 ? Math.abs(index - activeIndex) : 0;
                    const inactiveOpacity =
                      isPast
                        ? Math.max(0.22, 0.42 - dist * 0.04)
                        : Math.max(0.32, 0.72 - dist * 0.07);
                    return (
                      <button
                        key={`m-${line.timeSec}-${index}`}
                        ref={isActive ? mobileActiveLineRef : undefined}
                        type="button"
                        onClick={() => onSeek(Math.max(0, line.timeSec - lyricOffsetSec))}
                        style={
                          !isActive
                            ? {
                                opacity: inactiveOpacity,
                              }
                            : undefined
                        }
                        className={`w-full min-w-0 max-w-full text-left break-words transition-[transform,opacity,color] duration-300 ${
                          isActive
                            ? `${mobileActiveSizeClass} text-white font-bold scale-[1.015] origin-left`
                            : `${mobileIdleSizeClass} text-white font-medium hover:opacity-95`
                        }`}
                      >
                        <span className="block min-w-0 max-w-full break-words">
                          {isActive && proLyricsEnabled ? (
                            <KaraokeLyricLine
                              line={line}
                              currentTimeSec={adjustedTimeSec}
                              isPlaying={isPlaying}
                              playbackRate={playbackRate}
                              reducedMotion={preferences.reducedMotion}
                              glowRgb={glowRgbObj}
                            />
                          ) : (
                            line.text
                          )}
                        </span>
                        {translationMode !== 'off' &&
                          translatedLines?.[index] &&
                          translatedLines[index].trim().toLowerCase() !== line.text.trim().toLowerCase() && (
                            <span className="block text-xs font-normal text-[#E9D5FF]/78 mt-1 leading-snug">
                              {translatedLines[index]}
                            </span>
                          )}
                      </button>
                    );
                  })}
                </div>
              ) : payload?.plainLyrics ? (
                <div className="flex flex-col gap-2">
                  {plainLines.map((plainLine, idx) => (
                    <div key={`mp-${idx}`}>
                      <p className={`${mobilePlainSizeClass} font-medium text-white/90`}>
                        {plainLine || '\u00A0'}
                      </p>
                      {translationMode !== 'off' &&
                        translatedLines?.[idx] &&
                        plainLine.trim() &&
                        translatedLines[idx].trim().toLowerCase() !== plainLine.trim().toLowerCase() && (
                          <p className="text-xs font-normal text-[#E9D5FF]/78 mt-0.5 leading-snug">
                            {translatedLines[idx]}
                          </p>
                        )}
                    </div>
                  ))}
                </div>
              ) : (
                <div className="h-full flex flex-col items-center justify-center text-center py-6 gap-2.5">
                  <MicVocal className="h-6 w-6 text-white/65" aria-hidden="true" />
                  <p className="text-xs font-semibold text-white">
                    {payload?.instrumental
                      ? 'Pista instrumental sin letra'
                      : 'No encontramos letra automática'}
                  </p>
                  <div className="flex items-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => fetchLyrics(track.title, track.artist, track.album, track.durationSec)}
                      className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-white/15 text-[11px] font-medium text-white"
                    >
                      <RefreshCw className="h-3 w-3" aria-hidden="true" />
                      <span>Reintentar</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowManualSearch(true)}
                      className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-white/25 text-[11px] font-semibold text-white"
                    >
                      <Search className="h-3 w-3" aria-hidden="true" />
                      <span>Buscar</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {/* Bottom Player Block: Title/Artist + Save to Favorites/Playlist (+) + Seek Bar + 5 Controls */}
        <div className="w-full max-w-[344px] mx-auto flex flex-col gap-3 shrink-0 pt-1">
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0 flex-1">
              <h2 className="font-display text-[22px] font-bold tracking-tight text-white truncate leading-tight">
                {track.title}
              </h2>
              <button
                type="button"
                onClick={() => onOpenArtist(track.artist, track.artistBrowseId)}
                className="text-sm font-medium text-white/75 hover:text-white hover:underline truncate max-w-full block text-left mt-0.5"
              >
                {track.artist}
              </button>
            </div>

            <button
              type="button"
              onClick={onOpenAddToPlaylist}
              aria-label={
                isFavorite || isInPlaylist
                  ? 'Gestionar favoritos y playlists'
                  : 'Añadir a favoritos o playlist'
              }
              title="Añadir a favoritos o playlist"
              className={`h-9 w-9 rounded-full flex items-center justify-center transition-all shrink-0 ${
                isFavorite || isInPlaylist
                  ? 'bg-[#A855F7] text-white shadow-md shadow-black/35'
                  : 'border-2 border-white/75 text-white hover:border-white hover:bg-white/10'
              }`}
            >
              {isFavorite || isInPlaylist ? (
                <Check className="h-4.5 w-4.5 stroke-[3]" />
              ) : (
                <Plus className="h-4.5 w-4.5 stroke-[2.5]" />
              )}
            </button>
          </div>

          {/* Seek Bar */}
          <div className="flex flex-col gap-1.5" data-no-swipe="true">
            <div className="relative flex items-center">
              <input
                type="range"
                min={0}
                max={duration || 1}
                step={0.1}
                value={clampedTime}
                data-no-swipe="true"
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
                aria-label="Posición de reproducción"
                style={{ '--slider-progress': `${seekPercent}%` } as CSSProperties}
                className="spotify-slider w-full touch-none"
              />
              {isBuffering && track && (
                <div
                  aria-hidden="true"
                  className="melodix-seek-buffering pointer-events-none absolute inset-x-0 top-1/2 -translate-y-1/2 h-[4px] rounded-full"
                />
              )}
            </div>
            <div className="flex items-center justify-between font-mono text-[11px] tabular-nums text-white/75">
              <span>{formatDuration(displayTimeSec)}</span>
              <span>{formatDuration(duration)}</span>
            </div>
          </div>

          {/* 5-Button Transport Controls (Large 72px Play/Pause centered + scaled flanking buttons) */}
          <div className="flex items-center justify-between gap-2 pt-1.5 pb-0.5">
            <button
              type="button"
              onClick={onToggleShuffle}
              aria-label={shuffle ? 'Desactivar aleatorio' : 'Activar aleatorio'}
              aria-pressed={shuffle}
              className={`relative p-2.5 touch-manipulation transition-colors ${
                shuffle ? 'text-[#C084FC]' : 'text-white/75 hover:text-white'
              }`}
            >
              <Shuffle className="h-[22px] w-[22px]" />
              {shuffle && (
                <span className="absolute bottom-0.5 left-1/2 -translate-x-1/2 h-1 w-1 rounded-full bg-[#C084FC]" />
              )}
            </button>

            <button
              type="button"
              onClick={onPrev}
              aria-label="Canción anterior"
              className="p-2.5 touch-manipulation text-white hover:scale-105 active:scale-95 transition-transform duration-100"
            >
              <SkipBack className="h-8 w-8 fill-current" />
            </button>

            <button
              type="button"
              onPointerDown={handlePlayPointerDown}
              onPointerUp={handlePlayPointerUp}
              onPointerCancel={handlePlayPointerCancel}
              onClick={handlePlayClick}
              aria-label={isPlaying ? 'Pausar' : 'Reproducir'}
              className="h-[72px] w-[72px] rounded-full bg-white text-[#0E1016] touch-manipulation select-none hover:scale-[1.04] active:scale-95 shadow-[0_14px_34px_rgba(0,0,0,0.48)] flex items-center justify-center transition-transform duration-100 shrink-0"
            >
              {isPlaying ? (
                <Pause className="h-8 w-8 fill-current" />
              ) : (
                <Play className="h-8 w-8 fill-current ml-1" />
              )}
            </button>

            <button
              type="button"
              onClick={onNext}
              aria-label="Siguiente canción"
              className="p-2.5 touch-manipulation text-white hover:scale-105 active:scale-95 transition-transform duration-100"
            >
              <SkipForward className="h-8 w-8 fill-current" />
            </button>

            <button
              type="button"
              onClick={onCycleRepeat}
              aria-label={`Repetición: ${repeatMode}`}
              className={`relative p-2.5 touch-manipulation transition-colors ${
                repeatMode !== 'off' ? 'text-[#C084FC]' : 'text-white/75 hover:text-white'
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
            </button>
          </div>
        </div>
        </div>
      </div>

      {/* ===================== DESKTOP LEFT ARTWORK ===================== */}
      <div
        className={`hidden lg:block relative h-full shrink-0 overflow-hidden group transition-[width] duration-300 ${
          isFullscreen ? 'w-[43%]' : 'w-[48%]'
        }`}
      >
        <img
          src={artSrc}
          alt={`Portada de ${track.album || track.title}`}
          referrerPolicy="no-referrer"
          onError={(e) => {
            if (e.currentTarget.src !== window.location.origin + FALLBACK_ART) {
              e.currentTarget.src = FALLBACK_ART;
            }
          }}
          style={{
            maskImage: 'linear-gradient(to right, black 50%, rgba(0, 0, 0, 0.58) 78%, transparent 100%)',
            WebkitMaskImage:
              'linear-gradient(to right, black 50%, rgba(0, 0, 0, 0.58) 78%, transparent 100%)',
          }}
          className={`h-full w-full object-cover transition-transform duration-1000 ${
            isPlaying && !preferences.reducedMotion ? 'scale-[1.03]' : 'scale-100'
          }`}
        />

        {/* Desktop Fullscreen-Only Quick Controls (crisp high-contrast white buttons) */}
        {isFullscreen && (
          <div className="absolute inset-x-0 bottom-0 z-20 pl-6 pr-12 py-6 flex items-end justify-between gap-4 bg-gradient-to-t from-black/85 via-black/45 to-transparent">
            <div className="min-w-0">
              <p className="font-display text-xl font-bold text-white truncate drop-shadow">
                {track.title}
              </p>
              <button
                type="button"
                onClick={() => onOpenArtist(track.artist, track.artistBrowseId)}
                className="text-sm text-white/90 hover:text-white hover:underline truncate block"
              >
                {track.artist} · {track.album}
              </button>
            </div>
            <div className="flex items-center gap-2.5 shrink-0">
              <button
                type="button"
                onClick={onTogglePlay}
                aria-label={isPlaying ? 'Pausar' : 'Reproducir'}
                className="h-11 w-11 rounded-full bg-white text-[#120B21] hover:bg-[#F5F3FF] shadow-xl shadow-black/60 flex items-center justify-center transition-transform hover:scale-105"
              >
                {isPlaying ? (
                  <Pause className="h-4 w-4 fill-current" />
                ) : (
                  <Play className="h-4 w-4 fill-current ml-0.5" />
                )}
              </button>
              <button
                type="button"
                onClick={onToggleFavorite}
                aria-label={isFavorite ? 'Quitar de favoritos' : 'Añadir a favoritos'}
                className={`h-11 w-11 rounded-full border-2 border-white flex items-center justify-center shadow-xl shadow-black/60 transition-all hover:scale-105 ${
                  isFavorite
                    ? 'bg-white text-[#120B21]'
                    : 'bg-black/45 text-white hover:bg-black/60'
                }`}
              >
                <Heart className={`h-4 w-4 stroke-[2.25] ${isFavorite ? 'fill-current' : ''}`} />
              </button>
              <button
                type="button"
                onClick={onOpenAddToPlaylist}
                aria-label="Añadir a una lista"
                className="h-11 w-11 rounded-full border-2 border-white bg-black/45 hover:bg-black/60 text-white shadow-xl shadow-black/60 flex items-center justify-center transition-all hover:scale-105"
              >
                <ListPlus className="h-4 w-4 stroke-[2.25]" />
              </button>
            </div>
          </div>
        )}
      </div>

      {/* ===================== SHARED FLOATING OPTIONS MENU (Desktop Top-Right + Mobile Dropdown) ===================== */}
      <div
        ref={menuRef}
        className="absolute top-[calc(3.25rem+var(--safe-top))] right-4 lg:top-5 lg:right-6 z-30 flex items-center gap-2"
      >
        <button
          type="button"
          onClick={() => void toggleFullscreen()}
          aria-label={isFullscreen ? 'Salir de pantalla completa' : 'Pantalla completa'}
          title={isFullscreen ? 'Salir de pantalla completa' : 'Pantalla completa'}
          className="hidden lg:flex h-9 w-9 rounded-full bg-black/40 hover:bg-black/55 border border-white/40 text-white items-center justify-center transition-colors shadow-lg shadow-black/35"
        >
          {isFullscreen ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
        </button>
        <button
          type="button"
          onClick={() => setMenuOpen((prev) => !prev)}
          aria-label="Opciones de letras"
          aria-expanded={menuOpen}
          className="hidden lg:flex h-9 w-9 rounded-full bg-black/40 hover:bg-black/55 border border-white/40 text-white items-center justify-center transition-colors shadow-lg shadow-black/35"
        >
          <MoreHorizontal className="h-4 w-4" />
        </button>

        {menuOpen && (
          <div className="absolute right-0 top-0 lg:top-11 w-64 rounded-2xl border border-white/15 bg-[#120B21]/96 backdrop-blur-sm p-2 shadow-2xl shadow-black/70 flex flex-col gap-1 text-xs">
            <button
              type="button"
              onClick={() => {
                setStageTab('stats');
                setMenuOpen(false);
              }}
              className="flex items-center gap-2.5 px-3 py-2 rounded-xl text-[#E9D5FF] hover:bg-white/10 transition-colors text-left"
            >
              <BarChart2 className="h-3.5 w-3.5 text-[#C084FC]" aria-hidden="true" />
              <span>Ver tiempo de escucha</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setMobileLyricsActive(true);
                setShowManualSearch((prev) => !prev);
                setMenuOpen(false);
              }}
              className="flex items-center gap-2.5 px-3 py-2 rounded-xl text-[#E9D5FF] hover:bg-white/10 transition-colors text-left"
            >
              <Search className="h-3.5 w-3.5 text-[#C084FC]" aria-hidden="true" />
              <span>Buscar otra letra en LRCLIB</span>
            </button>

            <button
              type="button"
              onClick={() => {
                onOpenArtist(track.artist, track.artistBrowseId);
                setMenuOpen(false);
              }}
              className="flex items-center gap-2.5 px-3 py-2 rounded-xl text-[#E9D5FF] hover:bg-white/10 transition-colors text-left"
            >
              <UserCheck className="h-3.5 w-3.5 text-[#C084FC]" aria-hidden="true" />
              <span>Ir al artista ({track.artist})</span>
            </button>

            <button
              type="button"
              onClick={() => {
                onOpenAddToPlaylist();
                setMenuOpen(false);
              }}
              className="flex items-center gap-2.5 px-3 py-2 rounded-xl text-[#E9D5FF] hover:bg-white/10 transition-colors text-left"
            >
              <ListPlus className="h-3.5 w-3.5 text-[#C084FC]" aria-hidden="true" />
              <span>Añadir a favoritos o playlist</span>
            </button>

            <button
              type="button"
              disabled={downloadingOffline}
              onClick={() => {
                if (isTrackOffline) {
                  void removeOfflineTrack(track.id);
                  setMenuOpen(false);
                  return;
                }
                setDownloadingOffline(true);
                void downloadTrackOffline(track, { lyrics: payload }).finally(() => {
                  setDownloadingOffline(false);
                });
                setMenuOpen(false);
              }}
              className="flex items-center gap-2.5 px-3 py-2 rounded-xl text-[#E9D5FF] hover:bg-white/10 transition-colors text-left"
            >
              {downloadingOffline ? (
                <Loader2 className="h-3.5 w-3.5 text-[#C084FC] animate-spin" aria-hidden="true" />
              ) : isTrackOffline ? (
                <Check className="h-3.5 w-3.5 text-emerald-300" aria-hidden="true" />
              ) : (
                <Download className="h-3.5 w-3.5 text-[#C084FC]" aria-hidden="true" />
              )}
              <span>
                {downloadingOffline
                  ? 'Descargando offline...'
                  : isTrackOffline
                    ? 'Disponible offline (quitar)'
                    : 'Descargar pista offline (.lrc)'}
              </span>
            </button>

            {isTrackOffline && (payload?.syncedLyrics || payload?.plainLyrics) && (
              <button
                type="button"
                onClick={() => {
                  void exportOfflineLrcFile(track.id);
                  setMenuOpen(false);
                }}
                className="flex items-center gap-2.5 px-3 py-2 rounded-xl text-[#E9D5FF] hover:bg-white/10 transition-colors text-left"
              >
                <FileText className="h-3.5 w-3.5 text-[#C084FC]" aria-hidden="true" />
                <span>Exportar letra (.lrc)</span>
              </button>
            )}

            {onShareTrack && (
              <button
                type="button"
                onClick={() => {
                  onShareTrack(track);
                  setMenuOpen(false);
                }}
                className="flex items-center gap-2.5 px-3 py-2 rounded-xl text-[#E9D5FF] hover:bg-white/10 transition-colors text-left"
              >
                <Share2 className="h-3.5 w-3.5 text-[#C084FC]" aria-hidden="true" />
                <span>Compartir tarjeta (Historia / Post)</span>
              </button>
            )}

            {onOpenSleepTimer && (
              <button
                type="button"
                onClick={() => {
                  onOpenSleepTimer();
                  setMenuOpen(false);
                }}
                className="flex items-center justify-between gap-2.5 px-3 py-2 rounded-xl text-[#E9D5FF] hover:bg-white/10 transition-colors text-left"
              >
                <span className="flex items-center gap-2.5">
                  <Moon className="h-3.5 w-3.5 text-[#C084FC]" aria-hidden="true" />
                  <span>Temporizador de apagado</span>
                </span>
                {sleepTimerLabel && (
                  <span className="font-mono text-[10px] font-semibold text-[#FFD98A] tabular-nums">
                    {sleepTimerLabel}
                  </span>
                )}
              </button>
            )}

            {onOpenEqualizer && (
              <button
                type="button"
                onClick={() => {
                  onOpenEqualizer();
                  setMenuOpen(false);
                }}
                className="flex items-center gap-2.5 px-3 py-2 rounded-xl text-[#E9D5FF] hover:bg-white/10 transition-colors text-left"
              >
                <SlidersHorizontal className="h-3.5 w-3.5 text-[#C084FC]" aria-hidden="true" />
                <span>Abrir ecualizador</span>
              </button>
            )}

            <div className="my-1 h-px bg-white/10" />

            <button
              type="button"
              onClick={toggleProLyrics}
              aria-pressed={proLyricsEnabled}
              className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl text-[#E9D5FF] hover:bg-white/10 transition-colors text-left"
            >
              <span className="inline-flex items-center gap-2.5">
                <Sparkles className="h-3.5 w-3.5 text-[#C084FC]" aria-hidden="true" />
                <span>Letra Pro (letra por letra)</span>
              </span>
              <span
                className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                  proLyricsEnabled ? 'bg-[#9333EA] text-white' : 'bg-white/10 text-white/60'
                }`}
              >
                {proLyricsEnabled ? 'ON' : 'OFF'}
              </span>
            </button>

            <button
              type="button"
              disabled={translating}
              onClick={() => {
                void requestLyricsTransform('translate');
                setMenuOpen(false);
              }}
              aria-pressed={translationMode === 'translate'}
              className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl text-[#E9D5FF] hover:bg-white/10 transition-colors text-left"
            >
              <span className="inline-flex items-center gap-2.5">
                <Languages className="h-3.5 w-3.5 text-[#C084FC]" aria-hidden="true" />
                <span>Traducir letra ({targetLang.toUpperCase()})</span>
              </span>
              <span
                className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                  translationMode === 'translate' ? 'bg-[#9333EA] text-white' : 'bg-white/10 text-white/60'
                }`}
              >
                {translationMode === 'translate' ? 'ON' : 'OFF'}
              </span>
            </button>

            <button
              type="button"
              disabled={translating}
              onClick={() => {
                void requestLyricsTransform('romanize');
                setMenuOpen(false);
              }}
              aria-pressed={translationMode === 'romanize'}
              className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl text-[#E9D5FF] hover:bg-white/10 transition-colors text-left"
            >
              <span className="inline-flex items-center gap-2.5">
                <Type className="h-3.5 w-3.5 text-[#C084FC]" aria-hidden="true" />
                <span>Romanizar letra</span>
              </span>
              <span
                className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                  translationMode === 'romanize' ? 'bg-[#9333EA] text-white' : 'bg-white/10 text-white/60'
                }`}
              >
                {translationMode === 'romanize' ? 'ON' : 'OFF'}
              </span>
            </button>

            {onToggleCanvasBackground && (
              <button
                type="button"
                onClick={onToggleCanvasBackground}
                aria-pressed={canvasBackground}
                className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl text-[#E9D5FF] hover:bg-white/10 transition-colors text-left"
              >
                <span className="inline-flex items-center gap-2.5">
                  <Sparkles className="h-3.5 w-3.5 text-[#C084FC]" aria-hidden="true" />
                  <span>Fondo animado Canvas</span>
                </span>
                <span
                  className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                    canvasBackground ? 'bg-[#9333EA] text-white' : 'bg-white/10 text-white/60'
                  }`}
                >
                  {canvasBackground ? 'ON' : 'OFF'}
                </span>
              </button>
            )}

            <div className="px-3 py-1.5 flex items-center justify-between gap-2">
              <span className="text-[#A79EC4]">Alineación</span>
              <div className="flex items-center gap-1">
                {(['left', 'center', 'right'] as LyricsAlign[]).map((align) => {
                  const Icon =
                    align === 'left' ? AlignLeft : align === 'center' ? AlignCenter : AlignRight;
                  const active = preferences.lyricsAlign === align;
                  return (
                    <button
                      key={align}
                      type="button"
                      onClick={() => onUpdatePreferences({ lyricsAlign: align })}
                      aria-label={`Alinear a la ${align}`}
                      className={`p-1.5 rounded-lg transition-colors ${
                        active ? 'bg-[#9333EA] text-white' : 'text-[#A79EC4] hover:bg-white/10'
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5" />
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="px-3 py-1.5 flex items-center justify-between gap-2">
              <span className="text-[#A79EC4]">Tamaño</span>
              <div className="flex items-center gap-1">
                {(
                  [
                    { id: 'normal', label: 'S' },
                    { id: 'large', label: 'M' },
                    { id: 'cinema', label: 'L' },
                  ] as Array<{ id: LyricsFontSize; label: string }>
                ).map((sz) => (
                  <button
                    key={sz.id}
                    type="button"
                    onClick={() => onUpdatePreferences({ lyricsFontSize: sz.id })}
                    className={`px-2 py-1 rounded-lg font-mono text-[11px] transition-colors ${
                      preferences.lyricsFontSize === sz.id
                        ? 'bg-[#9333EA] text-white'
                        : 'text-[#A79EC4] hover:bg-white/10'
                    }`}
                  >
                    {sz.label}
                  </button>
                ))}
              </div>
            </div>
            <div className="px-3 py-1.5 flex items-center justify-between gap-2">
              <span className="text-[#A79EC4] flex items-center gap-1.5">
                <span>Desfase</span>
                {isAdmin && globalOffsetStatus === 'saving' && (
                  <span className="text-[10px] text-[#C4B5FD]">...</span>
                )}
                {isAdmin && globalOffsetStatus === 'saved' && (
                  <span className="text-[10px] text-emerald-300 font-medium">Global</span>
                )}
                {isAdmin && globalOffsetStatus === 'error' && (
                  <span className="text-[10px] text-rose-300 font-medium">Error</span>
                )}
              </span>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => adjustLyricOffset(-0.5)}
                  aria-label="Retrasar letra 0.5 segundos"
                  className="px-2 py-1 rounded-lg bg-white/10 hover:bg-white/20 font-mono text-[11px] text-white transition-colors"
                >
                  -0.5s
                </button>
                <button
                  type="button"
                  onClick={() => adjustLyricOffset('reset')}
                  title={isAdmin ? 'Restablecer desfase global a 0.0 s para todos' : 'Restablecer desfase a 0.0 s'}
                  className={`px-1.5 py-1 rounded-lg font-mono text-[11px] tabular-nums transition-colors min-w-[42px] text-center ${
                    lyricOffsetSec !== 0
                      ? 'bg-[#9333EA] text-white font-semibold'
                      : 'text-[#C4B5FD]'
                  }`}
                >
                  {lyricOffsetSec > 0 ? `+${lyricOffsetSec.toFixed(1)}` : lyricOffsetSec.toFixed(1)}s
                </button>
                <button
                  type="button"
                  onClick={() => adjustLyricOffset(0.5)}
                  aria-label="Adelantar letra 0.5 segundos"
                  className="px-2 py-1 rounded-lg bg-white/10 hover:bg-white/20 font-mono text-[11px] text-white transition-colors"
                >
                  +0.5s
                </button>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* ===================== DESKTOP RIGHT COLUMN LYRICS ===================== */}
      <div
        className={`hidden lg:flex relative z-10 flex-1 min-h-0 flex-col justify-center ${
          isFullscreen ? 'pl-8 pr-16 xl:pl-12 xl:pr-20 py-14' : 'pl-4 pr-14 py-12'
        }`}
      >
        <div
          className={`flex items-center gap-2 pb-2 ${
            preferences.lyricsAlign === 'right'
              ? 'justify-end'
              : preferences.lyricsAlign === 'center'
                ? 'justify-center'
                : 'justify-start'
          }`}
        >
          <button
            type="button"
            onClick={toggleProLyrics}
            aria-pressed={proLyricsEnabled}
            title="Activar o desactivar animación Letra Pro (letra por letra)"
            className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold transition-all border ${
              proLyricsEnabled
                ? 'bg-white/20 border-white/35 text-white shadow-[0_0_16px_rgba(255,255,255,0.16)]'
                : 'bg-transparent border-white/15 text-white/65 hover:text-white hover:bg-white/10'
            }`}
          >
            <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Letra Pro</span>
          </button>
          <button
            type="button"
            disabled={translating}
            onClick={() => void requestLyricsTransform('translate')}
            aria-pressed={translationMode === 'translate'}
            title={`Traducir letra a ${targetLang === 'en' ? 'inglés' : 'español'}`}
            className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold transition-all border ${
              translationMode === 'translate'
                ? 'bg-[#9333EA]/80 border-[#C084FC]/60 text-white'
                : 'bg-transparent border-white/15 text-white/70 hover:text-white hover:bg-white/10'
            }`}
          >
            {translating && translationMode === 'translate' ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <Languages className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            <span>Traducir</span>
          </button>
          <button
            type="button"
            disabled={translating}
            onClick={() => void requestLyricsTransform('romanize')}
            aria-pressed={translationMode === 'romanize'}
            title="Mostrar pronunciación romanizada"
            className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold transition-all border ${
              translationMode === 'romanize'
                ? 'bg-[#9333EA]/80 border-[#C084FC]/60 text-white'
                : 'bg-transparent border-white/15 text-white/70 hover:text-white hover:bg-white/10'
            }`}
          >
            {translating && translationMode === 'romanize' ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <Type className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            <span>Romanizar</span>
          </button>
          {syncedLines.length > 0 && (
            <div
              className="inline-flex items-center rounded-full border border-white/15 bg-black/20 p-0.5 text-[11px] font-mono"
              role="group"
              aria-label="Ajustar desfase de sincronización de letra"
            >
              <button
                type="button"
                onClick={() => adjustLyricOffset(-0.5)}
                aria-label="Retrasar letra 0.5 segundos"
                title={isAdmin ? 'Retrasar letra 0.5 s para todos' : 'Retrasar letra 0.5 s'}
                className="px-2 py-0.5 rounded-full text-white/75 hover:text-white hover:bg-white/10 transition-colors"
              >
                -0.5s
              </button>
              <button
                type="button"
                onClick={() => adjustLyricOffset('reset')}
                title={
                  isAdmin
                    ? 'Se guarda globalmente para todos · Pulsa para restablecer a 0.0 s'
                    : hasGlobalOffset
                      ? 'Desfase calibrado por admin · Pulsa para restablecer en tu dispositivo'
                      : 'Restablecer desfase a 0.0 s'
                }
                className={`px-1.5 py-0.5 rounded-full tabular-nums transition-colors ${
                  lyricOffsetSec !== 0 ? 'bg-[#9333EA]/85 text-white font-semibold' : 'text-white/70 hover:text-white'
                }`}
              >
                {lyricOffsetSec > 0 ? `+${lyricOffsetSec.toFixed(1)}` : lyricOffsetSec.toFixed(1)}s
              </button>
              <button
                type="button"
                onClick={() => adjustLyricOffset(0.5)}
                aria-label="Adelantar letra 0.5 segundos"
                title={isAdmin ? 'Adelantar letra 0.5 s para todos' : 'Adelantar letra 0.5 s'}
                className="px-2 py-0.5 rounded-full text-white/75 hover:text-white hover:bg-white/10 transition-colors"
              >
                +0.5s
              </button>
              {isAdmin && globalOffsetStatus === 'saving' && (
                <span className="px-2 text-[10px] font-sans text-[#C4B5FD] whitespace-nowrap">
                  Guardando…
                </span>
              )}
              {isAdmin && globalOffsetStatus === 'saved' && (
                <span className="px-2 text-[10px] font-sans text-emerald-300 font-medium whitespace-nowrap">
                  Guardado para todos
                </span>
              )}
              {isAdmin && globalOffsetStatus === 'error' && (
                <span className="px-2 text-[10px] font-sans text-rose-300 font-medium whitespace-nowrap">
                  No se pudo guardar
                </span>
              )}
            </div>
          )}
          <button
            type="button"
            onClick={() => setShowManualSearch((prev) => !prev)}
            title="Buscar otra coincidencia de letra"
            aria-label="Buscar otra coincidencia de letra"
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-white/80 hover:text-white hover:bg-white/10 transition-colors"
          >
            <Music className="h-4 w-4" aria-hidden="true" />
            <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
        {translationError && (
          <p className="text-xs text-amber-200/90 pb-1">{translationError}</p>
        )}

        {showManualSearch && (
          <form
            onSubmit={handleManualSearch}
            className="mb-4 rounded-2xl border border-white/15 bg-[#100A1E]/88 p-3.5 flex flex-col gap-2.5 max-w-md self-end w-full"
          >
            <div className="flex items-center justify-between">
              <p className="text-xs font-semibold text-white">Buscar letra en LRCLIB</p>
              <button
                type="button"
                onClick={() => setShowManualSearch(false)}
                aria-label="Cerrar búsqueda de letra"
                className="text-white/70 hover:text-white p-0.5"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <input
                type="text"
                value={manualTrack}
                onChange={(e) => setManualTrack(e.target.value)}
                placeholder="Título"
                aria-label="Título para buscar letra"
                className="rounded-lg border border-white/15 bg-black/40 px-2.5 py-1.5 text-xs text-white placeholder:text-white/45 focus:border-white/50 focus:outline-none"
              />
              <input
                type="text"
                value={manualArtist}
                onChange={(e) => setManualArtist(e.target.value)}
                placeholder="Artista"
                aria-label="Artista para buscar letra"
                className="rounded-lg border border-white/15 bg-black/40 px-2.5 py-1.5 text-xs text-white placeholder:text-white/45 focus:border-white/50 focus:outline-none"
              />
            </div>
            <button
              type="submit"
              className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/20 hover:bg-white/30 text-xs font-semibold text-white transition-colors"
            >
              <Search className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Actualizar letra</span>
            </button>
          </form>
        )}

        <div className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden melodix-scroll lyrics-mask pl-1 pr-5 py-8">
          {loading ? (
            <div className={`flex flex-col gap-6 py-8 animate-pulse ${alignClass}`}>
              {Array.from({ length: 7 }).map((_, i) => (
                <div
                  key={i}
                  className="h-8 rounded-lg bg-white/15"
                  style={{ width: `${46 + ((i * 19) % 42)}%` }}
                />
              ))}
            </div>
          ) : syncedLines.length > 0 ? (
            <div
              className={`flex flex-col ${isFullscreen ? 'gap-7' : 'gap-6'} ${alignClass}`}
              role="list"
              aria-label="Versos sincronizados"
            >
              {syncedLines.map((line, index) => {
                const isActive = index === activeIndex;
                const isPast = activeIndex >= 0 && index < activeIndex;
                const dist = activeIndex >= 0 ? Math.abs(index - activeIndex) : 0;
                const inactiveOpacity = isPast
                  ? Math.max(0.2, 0.38 - dist * 0.04)
                  : Math.max(0.26, 0.62 - dist * 0.07);
                const blurPx =
                  proLyricsEnabled && !preferences.reducedMotion && dist >= 2
                    ? Math.min(isFullscreen ? 1.8 : 1.0, (dist - 1) * (isFullscreen ? 0.55 : 0.3))
                    : 0;
                const originClass =
                  preferences.lyricsAlign === 'right'
                    ? 'origin-right'
                    : preferences.lyricsAlign === 'center'
                      ? 'origin-center'
                      : 'origin-left';
                return (
                  <button
                    key={`${line.timeSec}-${index}`}
                    ref={isActive ? desktopActiveLineRef : undefined}
                    type="button"
                    onClick={() => onSeek(Math.max(0, line.timeSec - lyricOffsetSec))}
                    style={
                      !isActive
                        ? {
                            opacity: inactiveOpacity,
                            filter: blurPx > 0 ? `blur(${blurPx.toFixed(2)}px)` : undefined,
                          }
                        : undefined
                    }
                    className={`group w-full min-w-0 ${
                      isFullscreen ? 'max-w-4xl' : 'max-w-2xl'
                    } transition-[transform,opacity] duration-300 flex items-baseline gap-3 ${originClass} ${
                      preferences.lyricsAlign === 'right'
                        ? 'flex-row-reverse text-right'
                        : preferences.lyricsAlign === 'center'
                          ? 'justify-center text-center'
                          : 'text-left'
                    } ${
                      isActive
                        ? 'text-white scale-[1.02]'
                        : 'text-white hover:!opacity-95 hover:!blur-none'
                    }`}
                  >
                    {(preferences.lyricsShowTimestamps || false) && (
                      <span
                        className={`font-mono text-[11px] tabular-nums shrink-0 ${
                          isActive ? 'text-white/90' : 'text-white/40 group-hover:text-white/75'
                        }`}
                      >
                        {formatDuration(line.timeSec)}
                      </span>
                    )}
                    <span className="flex flex-col gap-1 min-w-0 max-w-full">
                      <span
                        className={`font-display tracking-tight leading-[1.22] break-words transition-all duration-300 ${
                          isActive
                            ? `${activeSizeClass} font-bold text-white drop-shadow-[0_4px_22px_rgba(0,0,0,0.45)]`
                            : `${idleSizeClass} font-semibold`
                        }`}
                      >
                        {isActive && proLyricsEnabled ? (
                          <KaraokeLyricLine
                            line={line}
                            currentTimeSec={adjustedTimeSec}
                            isPlaying={isPlaying}
                            playbackRate={playbackRate}
                            reducedMotion={preferences.reducedMotion}
                            glowRgb={glowRgbObj}
                          />
                        ) : (
                          line.text
                        )}
                      </span>
                      {translationMode !== 'off' &&
                        translatedLines?.[index] &&
                        translatedLines[index].trim().toLowerCase() !== line.text.trim().toLowerCase() && (
                          <span
                            className={`font-sans tracking-normal leading-snug transition-opacity ${
                              isActive
                                ? 'text-base sm:text-lg text-[#E9D5FF]/85 font-medium'
                                : 'text-sm sm:text-base text-[#DDD6FE]/62 font-normal'
                            }`}
                          >
                            {translatedLines[index]}
                          </span>
                        )}
                    </span>
                  </button>
                );
              })}
            </div>
          ) : payload?.plainLyrics ? (
            <div
              className={`flex flex-col gap-2 py-4 ${
                preferences.lyricsAlign === 'right'
                  ? 'text-right'
                  : preferences.lyricsAlign === 'center'
                    ? 'text-center'
                    : 'text-left'
              }`}
            >
              {plainLines.map((plainLine, idx) => (
                <div key={`dp-${idx}`}>
                  <p className={`font-display ${plainSizeClass} font-semibold leading-[1.5] text-white/90`}>
                    {plainLine || '\u00A0'}
                  </p>
                  {translationMode !== 'off' &&
                    translatedLines?.[idx] &&
                    plainLine.trim() &&
                    translatedLines[idx].trim().toLowerCase() !== plainLine.trim().toLowerCase() && (
                      <p className="text-sm sm:text-base text-[#E9D5FF]/78 font-normal mt-0.5 leading-snug">
                        {translatedLines[idx]}
                      </p>
                    )}
                </div>
              ))}
            </div>
          ) : (
            <div className="h-full flex flex-col items-center justify-center text-center py-12 gap-3">
              <MicVocal className="h-9 w-9 text-white/70" aria-hidden="true" />
              <h3 className="font-display text-xl font-bold text-white">
                {payload?.instrumental
                  ? 'Pista instrumental sin letra'
                  : 'No encontramos letra automática para esta pista'}
              </h3>
              <p className="text-sm text-white/70 max-w-md">
                Pulsa el icono de búsqueda arriba para probar otro título o artista en LRCLIB.
              </p>
              <div className="flex flex-wrap items-center justify-center gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => fetchLyrics(track.title, track.artist, track.album, track.durationSec)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full border border-white/25 bg-black/20 text-xs font-medium text-white hover:bg-white/15"
                >
                  <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Reintentar</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowManualSearch(true)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-white/20 hover:bg-white/30 text-white text-xs font-semibold"
                >
                  <Search className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Buscar letra</span>
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
