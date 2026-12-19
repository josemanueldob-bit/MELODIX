/*
 * SPDX-License-Identifier: GPL-3.0-or-later
 * Copyright (C) 2026 Colaboradores de MeloDix
 */

import { memo, useEffect, useRef, useState, type CSSProperties, type MouseEvent, type TouchEvent } from 'react';
import {
  ChevronDown,
  Heart,
  ListPlus,
  MicVocal,
  MoreVertical,
  Pause,
  Play,
  Repeat,
  Repeat1,
  Shuffle,
  SkipBack,
  SkipForward,
  SlidersHorizontal,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { AppLanguage, RepeatMode, Track } from '../types/music';
import { getTranslations } from '../utils/i18n';
import { formatDuration } from '../utils/playerLogic';

const FALLBACK_ART = '/pwa-512x512.png';

interface TransportBarProps {
  currentTrack: Track | null;
  isPlaying: boolean;
  currentTimeSec: number;
  volume: number;
  muted: boolean;
  shuffle: boolean;
  repeatMode: RepeatMode;
  isFavorite: boolean;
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
  onOpenArtist?: (artistName: string, artistId?: string) => void;
  hideOnMobile?: boolean;
  language?: AppLanguage;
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
  onOpenArtist,
  hideOnMobile = false,
  language = 'es',
}: TransportBarProps) {
  const bundle = getTranslations(language);
  const t = bundle.transport;
  const duration = currentTrack?.durationSec ?? 0;
  const clampedTime = Math.min(currentTimeSec, duration || 1);
  const seekPercent = duration > 0 ? Math.min(100, Math.max(0, (clampedTime / duration) * 100)) : 0;
  const effectiveVolume = muted ? 0 : volume;
  const volumePercent = Math.min(100, Math.max(0, effectiveVolume * 100));

  const touchStartRef = useRef<{ x: number; y: number; time: number; barHeight: number } | null>(null);
  const draggingRef = useRef(false);
  const swipeOpenedRef = useRef(false);
  const snapTimerRef = useRef<number | null>(null);
  const barHeightRef = useRef(68);
  const [swipeLiftPx, setSwipeLiftPx] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const [isClosingSheet, setIsClosingSheet] = useState(false);

  useEffect(() => {
    return () => {
      if (snapTimerRef.current !== null) {
        window.clearTimeout(snapTimerRef.current);
      }
    };
  }, []);

  const getMaxLiftPx = (barHeight = barHeightRef.current) => {
    if (typeof window === 'undefined') return 600;
    return Math.max(240, window.innerHeight - barHeight);
  };

  const handleTouchStart = (e: TouchEvent<HTMLElement>) => {
    if (!currentTrack || !onOpenNowPlaying) return;
    if (typeof window !== 'undefined' && window.innerWidth >= 1024) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest('input[type="range"]')) return;
    const touch = e.touches[0];
    if (!touch) return;
    if (snapTimerRef.current !== null) {
      window.clearTimeout(snapTimerRef.current);
      snapTimerRef.current = null;
    }
    const barHeight = Math.round(e.currentTarget.getBoundingClientRect().height) || 68;
    barHeightRef.current = barHeight;
    touchStartRef.current = { x: touch.clientX, y: touch.clientY, time: performance.now(), barHeight };
    draggingRef.current = false;
    swipeOpenedRef.current = false;
    setIsClosingSheet(false);
  };

  const handleTouchMove = (e: TouchEvent<HTMLElement>) => {
    const start = touchStartRef.current;
    if (!start || !currentTrack || !onOpenNowPlaying) return;
    const touch = e.touches[0];
    if (!touch) return;
    const dy = start.y - touch.clientY;
    const dx = Math.abs(touch.clientX - start.x);
    if (dy > 6 && (draggingRef.current || dy > dx * 1.05)) {
      if (!draggingRef.current) {
        draggingRef.current = true;
        setIsDragging(true);
      }
      const maxLift = getMaxLiftPx(start.barHeight);
      setSwipeLiftPx(Math.max(0, Math.min(maxLift, Math.round(dy))));
    } else if (dy <= 6 && draggingRef.current) {
      setSwipeLiftPx(0);
    }
  };

  const handleTouchEnd = (e: TouchEvent<HTMLElement>) => {
    const start = touchStartRef.current;
    const wasDragging = draggingRef.current;
    touchStartRef.current = null;
    draggingRef.current = false;
    setIsDragging(false);
    if (!start || !currentTrack || !onOpenNowPlaying) {
      setSwipeLiftPx(0);
      setIsClosingSheet(false);
      return;
    }
    const touch = e.changedTouches[0];
    if (!touch) {
      setSwipeLiftPx(0);
      setIsClosingSheet(false);
      return;
    }
    const dy = start.y - touch.clientY;
    const dx = Math.abs(touch.clientX - start.x);
    const elapsed = Math.max(1, performance.now() - start.time);
    const isFastFlick = dy >= 42 && elapsed < 260 && dy > dx * 1.05;
    const maxLift = getMaxLiftPx(start.barHeight);
    const draggedFarEnough = dy >= Math.min(130, maxLift * 0.2);

    if ((draggedFarEnough || isFastFlick) && dy > dx * 1.05) {
      swipeOpenedRef.current = true;
      setIsClosingSheet(false);
      setSwipeLiftPx(maxLift);
      snapTimerRef.current = window.setTimeout(() => {
        snapTimerRef.current = null;
        onOpenNowPlaying();
        setSwipeLiftPx(0);
        window.setTimeout(() => {
          swipeOpenedRef.current = false;
        }, 280);
      }, 210);
    } else if (wasDragging && dy > 0) {
      // Smoothly retract the emerging sheet back down to the mini-player
      setIsClosingSheet(true);
      setSwipeLiftPx(0);
      snapTimerRef.current = window.setTimeout(() => {
        snapTimerRef.current = null;
        setIsClosingSheet(false);
      }, 240);
    } else {
      setSwipeLiftPx(0);
      setIsClosingSheet(false);
    }
  };

  const handleTouchCancel = () => {
    touchStartRef.current = null;
    draggingRef.current = false;
    setIsDragging(false);
    setIsClosingSheet(false);
    setSwipeLiftPx(0);
  };

  const handleClickCapture = (e: MouseEvent<HTMLElement>) => {
    if (swipeOpenedRef.current) {
      e.preventDefault();
      e.stopPropagation();
      swipeOpenedRef.current = false;
    }
  };

  const showTransitionSheet = !hideOnMobile && Boolean(currentTrack) && (swipeLiftPx > 0 || isClosingSheet);
  const maxLiftPx = getMaxLiftPx(barHeightRef.current);
  const swipeProgress = Math.min(1, Math.max(0, swipeLiftPx / maxLiftPx));
  const miniFadeOpacity = Math.max(0, Math.min(1, 1 - swipeProgress * 1.9));
  const sheetContentOpacity = Math.max(0, Math.min(1, 0.12 + swipeProgress * 1.15));
  const sheetHeaderOpacity = Math.max(0, Math.min(1, (swipeProgress - 0.08) * 1.45));
  const coverScale = 0.88 + swipeProgress * 0.12;
  const sheetTopRadiusPx = Math.round(Math.max(0, 24 * (1 - swipeProgress * 1.1)));
  const sheetTranslateY = `calc(100% - ${barHeightRef.current + swipeLiftPx}px)`;
  const sheetTransition = isDragging ? 'none' : 'transform 220ms cubic-bezier(0.22, 1, 0.36, 1)';
  const fadeTransition = isDragging ? 'none' : 'opacity 180ms ease-out';

  return (
    <>
      {showTransitionSheet && currentTrack && (
        <>
          {/* Dimmed backdrop behind the rising sheet */}
          <div
            aria-hidden="true"
            className="lg:hidden pointer-events-none fixed inset-0 z-[38] bg-[#06030C]"
            style={{
              opacity: swipeProgress * 0.72,
              transition: fadeTransition,
            }}
          />

          {/* Interactive rising Now Playing sheet anchored seamlessly to the mini-player */}
          <div
            aria-hidden="true"
            className="lg:hidden pointer-events-none fixed inset-0 z-[39] overflow-hidden flex flex-col border-t border-white/15 bg-[#0E061E] shadow-[0_-18px_48px_rgba(0,0,0,0.72)] will-change-transform"
            style={{
              transform: `translate3d(0, ${sheetTranslateY}, 0)`,
              borderTopLeftRadius: `${sheetTopRadiusPx}px`,
              borderTopRightRadius: `${sheetTopRadiusPx}px`,
              transition: sheetTransition,
            }}
          >
            {/* Lightweight ambient cover tint (no live blur filter while dragging for 60fps on Android) */}
            <img
              src={currentTrack.coverUrl || FALLBACK_ART}
              alt=""
              referrerPolicy="no-referrer"
              className="absolute inset-0 h-full w-full object-cover scale-125 opacity-22"
            />
            <div
              className="absolute inset-0"
              style={{
                background:
                  'radial-gradient(circle at 22% 28%, rgba(124, 58, 237, 0.36) 0%, rgba(34, 14, 68, 0.9) 48%, rgba(14, 6, 30, 0.97) 100%)',
              }}
            />

            {/* Drag handle pill while expanding */}
            <div
              className="relative z-10 flex justify-center pt-2.5 shrink-0"
              style={{ opacity: Math.min(1, 0.4 + swipeProgress * 2.2) * (1 - Math.max(0, (swipeProgress - 0.85) * 6)) }}
            >
              <span className="h-1 w-10 rounded-full bg-white/35" />
            </div>

            {/* Emerging Full Now Playing content */}
            <div
              className="relative z-10 flex-1 min-h-0 flex flex-col px-5 pt-[calc(0.4rem+var(--safe-top))] pb-[calc(1.1rem+var(--safe-bottom))] gap-3 max-w-md w-full mx-auto"
              style={{
                opacity: sheetContentOpacity,
                transition: fadeTransition,
              }}
            >
              {/* Top bar matching LyricsView */}
              <div
                className="flex items-center justify-between gap-3 h-10 shrink-0"
                style={{ opacity: sheetHeaderOpacity }}
              >
                <span className="h-9 w-9 -ml-1.5 flex items-center justify-center text-white/90">
                  <ChevronDown className="h-6 w-6" />
                </span>
                <div className="min-w-0 flex-1 text-center">
                  <p className="text-[10px] font-medium uppercase tracking-[0.12em] text-white/75 truncate">
                    Reproduciendo en MeloDix
                  </p>
                  <p className="text-xs font-bold text-white truncate">
                    {currentTrack.album || currentTrack.title}
                  </p>
                </div>
                <span className="h-9 w-9 -mr-1.5 flex items-center justify-center text-white/90">
                  <MoreVertical className="h-5 w-5" />
                </span>
              </div>

              {/* Centered Artwork */}
              <div className="flex-1 min-h-0 flex flex-col items-center justify-center gap-4 w-full max-w-[344px] mx-auto">
                <div
                  className="w-[min(86vw,43dvh)] max-w-[344px] aspect-square rounded-2xl overflow-hidden shadow-[0_24px_60px_rgba(0,0,0,0.62)] ring-1 ring-white/10 bg-[#12141C] shrink-0 will-change-transform"
                  style={{
                    transform: `scale(${coverScale})`,
                    transition: isDragging ? 'none' : 'transform 220ms cubic-bezier(0.22, 1, 0.36, 1)',
                  }}
                >
                  <img
                    src={currentTrack.coverUrl || FALLBACK_ART}
                    alt=""
                    referrerPolicy="no-referrer"
                    className="h-full w-full object-cover"
                  />
                </div>
              </div>

              {/* Track Meta + Progress + Controls */}
              <div className="shrink-0 flex flex-col gap-3.5 pb-1">
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <p className="text-xl font-bold text-white truncate leading-tight">
                      {currentTrack.title}
                    </p>
                    <p className="text-sm text-white/75 truncate mt-0.5">{currentTrack.artist}</p>
                  </div>
                  <Heart
                    className={`h-6 w-6 shrink-0 ${
                      isFavorite ? 'text-[#C084FC] fill-current' : 'text-white/80'
                    }`}
                  />
                </div>

                {/* Progress bar */}
                <div className="flex flex-col gap-1.5">
                  <div className="h-1 w-full rounded-full bg-white/20 overflow-hidden">
                    <div
                      className="h-full bg-white rounded-full origin-left"
                      style={{ transform: `scaleX(${seekPercent / 100})` }}
                    />
                  </div>
                  <div className="flex items-center justify-between font-mono text-[11px] tabular-nums text-white/70">
                    <span>{formatDuration(currentTimeSec)}</span>
                    <span>{formatDuration(duration)}</span>
                  </div>
                </div>

                {/* Transport buttons */}
                <div className="flex items-center justify-between px-2 pt-1">
                  <Shuffle className={`h-5 w-5 ${shuffle ? 'text-[#C084FC]' : 'text-white/75'}`} />
                  <SkipBack className="h-7 w-7 text-white fill-current" />
                  <div className="h-16 w-16 rounded-full bg-white text-[#10091E] flex items-center justify-center shadow-xl">
                    {isPlaying ? (
                      <Pause className="h-7 w-7 fill-current" />
                    ) : (
                      <Play className="h-7 w-7 fill-current ml-0.5" />
                    )}
                  </div>
                  <SkipForward className="h-7 w-7 text-white fill-current" />
                  {repeatMode === 'one' ? (
                    <Repeat1 className="h-5 w-5 text-[#C084FC]" />
                  ) : (
                    <Repeat className={`h-5 w-5 ${repeatMode !== 'off' ? 'text-[#C084FC]' : 'text-white/75'}`} />
                  )}
                </div>
              </div>
            </div>
          </div>
        </>
      )}

      <footer
        aria-label={t.ariaLabel}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        onTouchCancel={handleTouchCancel}
        onClickCapture={handleClickCapture}
        style={
          showTransitionSheet
            ? {
                transform: `translate3d(0, -${swipeLiftPx}px, 0)`,
                opacity: miniFadeOpacity,
                transition: `${sheetTransition}, ${fadeTransition}`,
                zIndex: 40,
                borderTopLeftRadius: `${sheetTopRadiusPx}px`,
                borderTopRightRadius: `${sheetTopRadiusPx}px`,
                touchAction: 'none',
              }
            : {
                transform: 'translate3d(0, 0, 0)',
                opacity: 1,
                transition: 'transform 220ms cubic-bezier(0.22, 1, 0.36, 1), opacity 180ms ease-out',
                touchAction: 'pan-x',
              }
        }
        className={`${
          hideOnMobile ? 'hidden lg:block ' : ''
        }glass-chrome relative shrink-0 border-t border-[#2D204D] bg-gradient-to-r from-[#1A0E33] via-[#10091E] to-[#1A0E33] px-3 pt-2.5 pb-[calc(0.625rem+var(--safe-bottom))] sm:px-5 sm:pt-3 sm:pb-[calc(0.75rem+var(--safe-bottom))] lg:px-6 lg:py-3.5 xl:px-7`}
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
                onClick={onToggleFavorite}
                aria-label={
                  isFavorite
                    ? bundle.home.removeFav(currentTrack.title)
                    : bundle.home.addFav(currentTrack.title)
                }
                aria-pressed={isFavorite}
                className={`p-1.5 lg:p-2 rounded-md transition-colors ${
                  isFavorite ? 'text-[#C084FC]' : 'text-[#9687BC] hover:text-[#F5F3FF]'
                }`}
              >
                <Heart className={`h-4 w-4 lg:h-[18px] lg:w-[18px] ${isFavorite ? 'fill-current' : ''}`} />
              </button>
              {onOpenAddToPlaylist && (
                <button
                  type="button"
                  onClick={onOpenAddToPlaylist}
                  aria-label={t.addToPlaylist(currentTrack.title)}
                  className="p-1.5 lg:p-2 rounded-md text-[#9687BC] hover:text-[#F5F3FF] transition-colors"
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
                onClick={onToggleFavorite}
                aria-label={
                  isFavorite
                    ? bundle.home.removeFav(currentTrack.title)
                    : bundle.home.addFav(currentTrack.title)
                }
                aria-pressed={isFavorite}
                className={`sm:hidden p-2 rounded-md transition-colors ${
                  isFavorite ? 'text-[#1ED760]' : 'text-[#9687BC] hover:text-[#F5F3FF]'
                }`}
              >
                <Heart className={`h-5 w-5 ${isFavorite ? 'fill-current' : ''}`} />
              </button>
            )}

            <button
              type="button"
              onClick={onToggleShuffle}
              aria-label={shuffle ? t.shuffleOn : t.shuffleOff}
              aria-pressed={shuffle}
              className={`hidden sm:inline-flex p-2 lg:p-2.5 rounded-full transition-colors ${
                shuffle ? 'text-[#C084FC] bg-[#241842]' : 'text-[#A79EC4] hover:text-[#F5F3FF]'
              }`}
            >
              <Shuffle className="h-4 w-4 lg:h-[18px] lg:w-[18px]" />
            </button>

            <button
              type="button"
              onClick={onPrev}
              disabled={!currentTrack}
              aria-label={t.prev}
              className="hidden sm:inline-flex p-2 lg:p-2.5 rounded-full text-[#E9D5FF] hover:text-white disabled:opacity-40 transition-colors"
            >
              <SkipBack className="h-4 w-4 lg:h-5 lg:w-5 fill-current" />
            </button>

            <button
              type="button"
              onClick={onTogglePlay}
              disabled={!currentTrack}
              aria-label={isPlaying ? t.pause : t.play}
              data-testid="transport-play-pause"
              className="h-9 w-14 sm:h-10 sm:w-16 lg:h-11 lg:w-[4.75rem] rounded-full bg-[#9333EA] hover:bg-[#A855F7] text-white shadow-lg shadow-black/35 flex items-center justify-center disabled:opacity-40 hover:scale-105 active:scale-95 transition-all"
            >
              {isPlaying ? (
                <Pause className="h-4 w-4 lg:h-5 lg:w-5 fill-current" />
              ) : (
                <Play className="h-4 w-4 lg:h-5 lg:w-5 fill-current ml-0.5" />
              )}
            </button>

            <button
              type="button"
              onClick={onNext}
              disabled={!currentTrack}
              aria-label={t.next}
              className="hidden sm:inline-flex p-2 lg:p-2.5 rounded-full text-[#E9D5FF] hover:text-white disabled:opacity-40 transition-colors"
            >
              <SkipForward className="h-4 w-4 lg:h-5 lg:w-5 fill-current" />
            </button>

            <button
              type="button"
              onClick={onCycleRepeat}
              aria-label={t.repeatLabel(repeatMode)}
              className={`hidden sm:inline-flex p-2 lg:p-2.5 rounded-full transition-colors ${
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

        {/* Right: Lyrics, EQ & Volume (anchored to right edge on desktop) */}
        <div className="hidden md:flex items-center justify-end gap-1.5 lg:gap-2.5 min-w-0">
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
