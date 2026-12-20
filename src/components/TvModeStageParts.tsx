/*
 * SPDX-License-Identifier: GPL-3.0-or-later
 * Copyright (C) 2026 Colaboradores de MeloDix
 */

import { memo, useEffect, useMemo, useRef, type ReactNode } from 'react';
import { ArrowUpToLine, ListMusic, ListPlus, Loader2, Music, Radio, Trash2, UserRound, X } from 'lucide-react';
import { KaraokeLyricLine } from './KaraokeLyricLine';
import type { AppPreferences, LyricLine, LyricsPayload, Track } from '../types/music';
import type { AdaptiveRgb } from '../utils/coverColor';
import { getActiveLyricIndex } from '../utils/lyrics';
import { getPlaybackTimeSec, usePlaybackTimeSec } from '../utils/playbackClock';
import { formatDuration } from '../utils/playerLogic';

interface TizenTvInputDevice {
  registerKey?: (keyName: string) => void;
}

interface TizenGlobal {
  tvinputdevice?: TizenTvInputDevice;
}

const TIZEN_MEDIA_KEYS = [
  'MediaPlayPause',
  'MediaPlay',
  'MediaPause',
  'MediaStop',
  'MediaRewind',
  'MediaFastForward',
  'MediaTrackNext',
  'MediaTrackPrevious',
];

/** Safely registers hardware media keys on Samsung Tizen Smart TVs. */
export function registerTizenRemoteKeys(): void {
  if (typeof window === 'undefined') return;
  const tizen = (window as unknown as { tizen?: TizenGlobal }).tizen;
  const tvInput = tizen?.tvinputdevice;
  const reg = tvInput?.registerKey;
  if (!tvInput || typeof reg !== 'function') return;
  for (const keyName of TIZEN_MEDIA_KEYS) {
    try {
      reg.call(tvInput, keyName);
    } catch {
      // Unsupported key on this TV model — ignore safely
    }
  }
}

/** Matches Back/Return buttons across Web, Android TV, Samsung Tizen and LG webOS. */
export function isTvBackKey(e: KeyboardEvent, isTextInput: boolean): boolean {
  if (
    e.key === 'Escape' ||
    e.key === 'BrowserBack' ||
    e.key === 'GoBack' ||
    e.key === 'XF86Back' ||
    e.keyCode === 461 || // LG webOS Back
    e.keyCode === 10009 || // Samsung Tizen Return
    e.keyCode === 4 // Android TV KEYCODE_BACK
  ) {
    return true;
  }
  return e.key === 'Backspace' && !isTextInput;
}

export function isTvPlayPauseKey(e: KeyboardEvent): boolean {
  return (
    e.key === 'MediaPlayPause' ||
    e.keyCode === 10252 || // Tizen MediaPlayPause
    e.keyCode === 179 // Android KEYCODE_MEDIA_PLAY_PAUSE
  );
}

export function isTvPlayKey(e: KeyboardEvent): boolean {
  return e.key === 'MediaPlay' || e.keyCode === 415;
}

export function isTvPauseKey(e: KeyboardEvent): boolean {
  return e.key === 'MediaPause' || e.key === 'MediaStop' || e.keyCode === 19 || e.keyCode === 413;
}

export function isTvNextKey(e: KeyboardEvent): boolean {
  return e.key === 'MediaTrackNext' || e.keyCode === 87 || e.keyCode === 10233;
}

export function isTvPrevKey(e: KeyboardEvent): boolean {
  return e.key === 'MediaTrackPrevious' || e.keyCode === 88 || e.keyCode === 10232;
}

export function isTvFastForwardKey(e: KeyboardEvent): boolean {
  return e.key === 'MediaFastForward' || e.keyCode === 417 || e.keyCode === 90;
}

export function isTvRewindKey(e: KeyboardEvent): boolean {
  return e.key === 'MediaRewind' || e.keyCode === 412 || e.keyCode === 89;
}

export function getCurrentSeekTarget(deltaSec: number, durationSec: number): number {
  const cur = getPlaybackTimeSec();
  return Math.max(0, Math.min(Math.max(1, durationSec), cur + deltaSec));
}

/** Lightweight 1Hz progress bar for the bottom TV mini transport strip. */
export const TvMiniProgressBar = memo(function TvMiniProgressBar({
  durationSec,
}: {
  durationSec: number;
}) {
  const wholeSec = usePlaybackTimeSec('whole', true);
  const safeDur = Math.max(1, durationSec || 1);
  const pct = Math.max(0, Math.min(100, (wholeSec / safeDur) * 100));

  return (
    <div className="absolute top-0 left-0 right-0 h-[3px] bg-white/10 overflow-hidden">
      <div
        className="h-full w-full origin-left bg-white will-change-transform transition-transform duration-300 ease-linear"
        style={{ transform: `scaleX(${pct / 100})` }}
      />
    </div>
  );
});

/** Isolated 1Hz playback scrubber for TV Now Playing (zero re-renders when controls are hidden). */
export const TvNowPlayingProgressRow = memo(function TvNowPlayingProgressRow({
  durationSec,
  controlsVisible,
  onSeek,
  seekLabel,
}: {
  durationSec: number;
  controlsVisible: boolean;
  onSeek: (sec: number) => void;
  seekLabel: string;
}) {
  const safeDur = Math.max(1, durationSec || 1);
  const liveSec = usePlaybackTimeSec('whole', controlsVisible);
  const clampedSec = Math.min(safeDur, liveSec);

  return (
    <div className="w-full flex items-center gap-4">
      <span className="font-mono text-sm lg:text-base tabular-nums text-white/80 w-14 shrink-0">
        {formatDuration(clampedSec)}
      </span>
      <input
        type="range"
        data-tv-focusable="true"
        data-tv-range="true"
        min={0}
        max={safeDur}
        step={5}
        value={clampedSec}
        onChange={(e) => onSeek(Number(e.target.value))}
        aria-label={seekLabel}
        className="flex-1 h-2 accent-white cursor-pointer rounded-full bg-white/25"
      />
      <span className="font-mono text-sm lg:text-base tabular-nums text-white/80 w-14 text-right shrink-0">
        {formatDuration(safeDur)}
      </span>
    </div>
  );
});

/** Isolated high-precision lyrics renderer so exact playback ticks only re-render lyrics. */
export const TvNowPlayingLyricsStage = memo(function TvNowPlayingLyricsStage({
  isClipActiveOnStage,
  lyricsLoading,
  lyricsPayload,
  parsedLines,
  plainLines,
  durationSec,
  globalLyricOffsetSec,
  isPlaying,
  playbackRate,
  preferences,
  dominantRgb,
  loadingLabel,
  instrumentalLabel,
  noLyricsLabel,
  onSeek,
}: {
  isClipActiveOnStage: boolean;
  lyricsLoading: boolean;
  lyricsPayload: LyricsPayload | null;
  parsedLines: LyricLine[];
  plainLines: string[];
  durationSec: number;
  globalLyricOffsetSec: number;
  isPlaying: boolean;
  playbackRate: number;
  preferences: AppPreferences;
  dominantRgb: AdaptiveRgb;
  loadingLabel: string;
  instrumentalLabel: string;
  noLyricsLabel: string;
  onSeek: (sec: number) => void;
}) {
  const activeLyricRef = useRef<HTMLButtonElement | null>(null);
  const liveTimeSec = usePlaybackTimeSec('exact', true);
  const lyricTimeSec = Math.max(0, liveTimeSec + globalLyricOffsetSec);

  const activeLyricIndex = useMemo(() => {
    if (parsedLines.length === 0) return -1;
    return getActiveLyricIndex(parsedLines, lyricTimeSec);
  }, [parsedLines, lyricTimeSec]);

  useEffect(() => {
    if (isClipActiveOnStage || activeLyricIndex < 0) return;
    activeLyricRef.current?.scrollIntoView({
      behavior: preferences.reducedMotion ? 'auto' : 'smooth',
      block: 'center',
    });
  }, [activeLyricIndex, isClipActiveOnStage, preferences.reducedMotion]);

  if (isClipActiveOnStage) {
    return (
      <div className="pointer-events-none flex-1 min-h-0 flex items-end justify-center pb-4 lg:pb-6 px-4">
        <div className="w-full max-w-4xl text-center flex flex-col items-center gap-2">
          {lyricsLoading && (
            <div className="flex items-center justify-center gap-3 text-xl lg:text-2xl text-white/85 drop-shadow-[0_4px_20px_rgba(0,0,0,0.9)]">
              <Loader2 className="h-5 w-5 animate-spin text-white" aria-hidden="true" />
              <span>{loadingLabel}</span>
            </div>
          )}

          {!lyricsLoading && lyricsPayload?.instrumental && (
            <p className="font-display text-2xl lg:text-3xl font-semibold text-white/85 drop-shadow-[0_4px_20px_rgba(0,0,0,0.95)]">
              {instrumentalLabel}
            </p>
          )}

          {!lyricsLoading && !lyricsPayload?.instrumental && parsedLines.length > 0 && (() => {
            const safeIdx = activeLyricIndex >= 0 ? activeLyricIndex : 0;
            const activeLine = parsedLines[safeIdx];
            const nextLine = parsedLines[safeIdx + 1];
            return (
              <>
                <p
                  key={`sub-active-${safeIdx}`}
                  className={`font-display font-bold tracking-tight text-white leading-[1.16] text-balance [text-shadow:0_2px_10px_rgba(0,0,0,0.95),0_6px_30px_rgba(0,0,0,0.85)] transition-opacity duration-200 ${
                    preferences.lyricsFontSize === 'normal'
                      ? 'text-2xl sm:text-3xl lg:text-4xl'
                      : preferences.lyricsFontSize === 'cinema'
                        ? 'text-4xl sm:text-5xl lg:text-6xl'
                        : 'text-3xl sm:text-4xl lg:text-5xl'
                  }`}
                >
                  {activeLine.hasWordTiming && activeLyricIndex >= 0 ? (
                    <KaraokeLyricLine
                      line={activeLine}
                      currentTimeSec={lyricTimeSec}
                      isPlaying={isPlaying}
                      playbackRate={playbackRate}
                      reducedMotion={preferences.reducedMotion}
                      glowRgb={dominantRgb}
                    />
                  ) : (
                    activeLine.text
                  )}
                </p>
                {nextLine && (
                  <p
                    key={`sub-next-${safeIdx + 1}`}
                    className={`font-display font-medium text-white/60 leading-snug [text-shadow:0_2px_12px_rgba(0,0,0,0.9)] transition-opacity duration-200 ${
                      preferences.lyricsFontSize === 'normal'
                        ? 'text-base sm:text-lg lg:text-xl'
                        : preferences.lyricsFontSize === 'cinema'
                          ? 'text-xl sm:text-2xl lg:text-3xl'
                          : 'text-lg sm:text-xl lg:text-2xl'
                    }`}
                  >
                    {nextLine.text}
                  </p>
                )}
              </>
            );
          })()}

          {!lyricsLoading && !lyricsPayload?.instrumental && parsedLines.length === 0 && plainLines.length > 0 && (() => {
            const approxIdx = Math.min(
              plainLines.length - 1,
              Math.floor((lyricTimeSec / Math.max(1, durationSec)) * plainLines.length),
            );
            return (
              <>
                <p className="font-display text-3xl sm:text-4xl lg:text-5xl font-bold text-white leading-tight [text-shadow:0_2px_10px_rgba(0,0,0,0.95),0_6px_30px_rgba(0,0,0,0.85)]">
                  {plainLines[approxIdx]}
                </p>
                {plainLines[approxIdx + 1] && (
                  <p className="font-display text-lg sm:text-xl lg:text-2xl font-medium text-white/60 [text-shadow:0_2px_12px_rgba(0,0,0,0.9)]">
                    {plainLines[approxIdx + 1]}
                  </p>
                )}
              </>
            );
          })()}

          {!lyricsLoading &&
            !lyricsPayload?.instrumental &&
            parsedLines.length === 0 &&
            plainLines.length === 0 && (
              <p className="text-xl lg:text-2xl text-white/75 [text-shadow:0_2px_14px_rgba(0,0,0,0.9)]">
                {noLyricsLabel}
              </p>
            )}
        </div>
      </div>
    );
  }

  return (
    <div className="flex-1 min-h-0 flex items-center justify-center overflow-hidden my-4">
      <div className="w-full max-w-4xl h-full max-h-[60vh] overflow-y-auto tv-no-scrollbar tv-lyrics-mask px-6 py-24 flex flex-col gap-6">
        {lyricsLoading && (
          <div className="my-auto flex items-center justify-center gap-3 text-2xl text-white/75">
            <Loader2 className="h-6 w-6 animate-spin text-white" aria-hidden="true" />
            <span>{loadingLabel}</span>
          </div>
        )}

        {!lyricsLoading && lyricsPayload?.instrumental && (
          <p className="my-auto text-center font-display text-4xl font-semibold text-white/75">
            {instrumentalLabel}
          </p>
        )}

        {!lyricsLoading && !lyricsPayload?.instrumental && parsedLines.length > 0 && (
          parsedLines.map((line, idx) => {
            const isActive = idx === activeLyricIndex;
            const isPast = activeLyricIndex > idx;
            return (
              <button
                key={`${line.timeSec}-${idx}`}
                ref={isActive ? activeLyricRef : null}
                type="button"
                data-tv-focusable="true"
                onClick={() => onSeek(Math.max(0, line.timeSec - globalLyricOffsetSec))}
                className={`text-left font-display transition-[opacity,transform,color] duration-200 leading-tight rounded-xl px-3 py-1.5 ${
                  isActive
                    ? preferences.lyricsFontSize === 'normal'
                      ? 'text-3xl lg:text-4xl xl:text-5xl font-bold text-white drop-shadow-[0_4px_24px_rgba(255,255,255,0.22)]'
                      : preferences.lyricsFontSize === 'cinema'
                        ? 'text-5xl lg:text-6xl xl:text-7xl font-bold text-white drop-shadow-[0_4px_24px_rgba(255,255,255,0.22)]'
                        : 'text-4xl lg:text-5xl xl:text-6xl font-bold text-white drop-shadow-[0_4px_24px_rgba(255,255,255,0.22)]'
                    : isPast
                      ? 'text-2xl lg:text-3xl xl:text-4xl font-medium text-white/35 hover:text-white/70'
                      : 'text-2xl lg:text-3xl xl:text-4xl font-medium text-white/50 hover:text-white/80'
                }`}
              >
                {isActive && line.hasWordTiming ? (
                  <KaraokeLyricLine
                    line={line}
                    currentTimeSec={lyricTimeSec}
                    isPlaying={isPlaying}
                    playbackRate={playbackRate}
                    reducedMotion={preferences.reducedMotion}
                    glowRgb={dominantRgb}
                  />
                ) : (
                  line.text
                )}
              </button>
            );
          })
        )}

        {!lyricsLoading && !lyricsPayload?.instrumental && parsedLines.length === 0 && plainLines.length > 0 && (
          plainLines.map((line, idx) => (
            <p
              key={`plain-${idx}`}
              className="font-display text-3xl lg:text-4xl font-semibold text-white/80 leading-snug"
            >
              {line}
            </p>
          ))
        )}

        {!lyricsLoading &&
          !lyricsPayload?.instrumental &&
          parsedLines.length === 0 &&
          plainLines.length === 0 && (
            <p className="my-auto text-center text-2xl text-white/55">
              {noLyricsLabel}
            </p>
          )}
      </div>
    </div>
  );
});

export type SleepTimerMinutes = 0 | 15 | 30 | 45 | 60;

export const SLEEP_TIMER_OPTIONS: SleepTimerMinutes[] = [0, 15, 30, 45, 60];

export function formatSleepTimerRemaining(remainingMs: number): string {
  const totalSec = Math.max(0, Math.ceil(remainingMs / 1000));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  if (mins >= 60) {
    const hrs = Math.floor(mins / 60);
    const remMins = mins % 60;
    return `${hrs}h ${remMins}m`;
  }
  return mins > 0 ? `${mins}:${String(secs).padStart(2, '0')}` : `0:${String(secs).padStart(2, '0')}`;
}

/** Lightweight GPU-composited 3-bar equalizer indicator for active tracks on TV. */
export const TvEqualizerBars = memo(function TvEqualizerBars({
  playing,
  reducedMotion = false,
  className = '',
}: {
  playing: boolean;
  reducedMotion?: boolean;
  className?: string;
}) {
  const animate = playing && !reducedMotion;
  return (
    <span
      aria-hidden="true"
      className={`inline-flex items-end justify-center gap-[3px] h-4 w-4 ${className}`}
    >
      <span
        className={`w-[3px] rounded-full bg-current origin-bottom ${
          animate ? 'h-full tv-eq-bar-1' : playing ? 'h-3' : 'h-1.5 opacity-60'
        }`}
      />
      <span
        className={`w-[3px] rounded-full bg-current origin-bottom ${
          animate ? 'h-full tv-eq-bar-2' : playing ? 'h-4' : 'h-2.5 opacity-60'
        }`}
      />
      <span
        className={`w-[3px] rounded-full bg-current origin-bottom ${
          animate ? 'h-full tv-eq-bar-3' : playing ? 'h-2' : 'h-1.5 opacity-60'
        }`}
      />
    </span>
  );
});

/** Crisp 10-foot transient HUD feedback pill for remote control actions. */
export const TvRemoteOsd = memo(function TvRemoteOsd({
  message,
  icon,
  lowPower = false,
}: {
  message: string | null;
  icon?: ReactNode;
  lowPower?: boolean;
}) {
  if (!message) return null;
  return (
    <div
      role="status"
      aria-live="polite"
      className={`pointer-events-none fixed top-24 left-1/2 -translate-x-1/2 z-[190] flex items-center gap-3 rounded-2xl border border-white/20 px-6 py-3.5 text-white shadow-[0_16px_48px_rgba(0,0,0,0.65)] ${
        lowPower ? 'bg-[#0D0A14]/96' : 'bg-[#0D0A14]/92 backdrop-blur-md'
      }`}
    >
      {icon}
      <span className="font-display text-lg lg:text-xl font-semibold tracking-tight whitespace-nowrap">
        {message}
      </span>
    </div>
  );
});

/** Slide-over Up Next Queue drawer for TV Now Playing (D-pad focus trapped, full queue management). */
export const TvQueueDrawer = memo(function TvQueueDrawer({
  open,
  drawerRef,
  currentTrack,
  upcomingTracks,
  fullQueue,
  isPlaying,
  reducedMotion,
  lowPower,
  infiniteRadio,
  title,
  nowPlayingLabel,
  upNextLabel,
  emptyLabel,
  closeLabel,
  playNextLabel,
  removeLabel,
  clearLabel,
  savePlaylistLabel,
  radioLabel,
  artistLabel,
  onClose,
  onSelectTrack,
  onMoveToNext,
  onRemoveTrack,
  onClearQueue,
  onSaveAsPlaylist,
  onToggleInfiniteRadio,
  onOpenArtist,
}: {
  open: boolean;
  drawerRef: React.RefObject<HTMLDivElement | null>;
  currentTrack: Track | null;
  upcomingTracks: Track[];
  fullQueue: Track[];
  isPlaying: boolean;
  reducedMotion: boolean;
  lowPower: boolean;
  infiniteRadio: boolean;
  title: string;
  nowPlayingLabel: string;
  upNextLabel: string;
  emptyLabel: string;
  closeLabel: string;
  playNextLabel: string;
  removeLabel: string;
  clearLabel: string;
  savePlaylistLabel: string;
  radioLabel: string;
  artistLabel?: string;
  onClose: () => void;
  onSelectTrack: (track: Track, queue: Track[]) => void;
  onMoveToNext: (track: Track) => void;
  onRemoveTrack: (trackId: string) => void;
  onClearQueue: () => void;
  onSaveAsPlaylist: () => void;
  onToggleInfiniteRadio: () => void;
  onOpenArtist?: (artistName: string, artistId?: string) => void;
}) {
  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={onClose}
      className={`fixed inset-0 z-[165] flex justify-end ${
        lowPower ? 'bg-black/75' : 'bg-black/60 backdrop-blur-sm'
      }`}
    >
      <div
        ref={drawerRef}
        onClick={(e) => e.stopPropagation()}
        className={`h-full w-full max-w-md lg:max-w-xl border-l border-white/15 shadow-2xl shadow-black/80 flex flex-col ${
          lowPower ? 'bg-[#0E0A16]' : 'bg-[#0E0A16]/96 backdrop-blur-xl'
        }`}
      >
        <div className="shrink-0 flex flex-col gap-3 px-6 py-5 border-b border-white/10">
          <div className="flex items-center justify-between gap-4">
            <div className="flex items-center gap-3 min-w-0">
              <ListMusic className="h-6 w-6 text-white/85 shrink-0" aria-hidden="true" />
              <h2 className="font-display text-2xl font-bold text-white truncate">{title}</h2>
            </div>
            <button
              type="button"
              data-tv-focusable="true"
              onClick={onClose}
              aria-label={closeLabel}
              className="flex h-10 w-10 items-center justify-center rounded-xl bg-white/10 hover:bg-white/20 text-white shrink-0 transition-colors"
            >
              <X className="h-5 w-5" aria-hidden="true" />
            </button>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              data-tv-focusable="true"
              onClick={onToggleInfiniteRadio}
              aria-pressed={infiniteRadio}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold transition-colors ${
                infiniteRadio
                  ? 'bg-white text-[#090611]'
                  : 'bg-white/10 text-white/80 hover:bg-white/20'
              }`}
            >
              <Radio className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{radioLabel}</span>
            </button>
            {fullQueue.length > 0 && (
              <button
                type="button"
                data-tv-focusable="true"
                onClick={onSaveAsPlaylist}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-semibold text-white transition-colors"
              >
                <ListPlus className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{savePlaylistLabel}</span>
              </button>
            )}
            {upcomingTracks.length > 0 && (
              <button
                type="button"
                data-tv-focusable="true"
                onClick={onClearQueue}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-semibold text-white/80 hover:text-white transition-colors"
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{clearLabel}</span>
              </button>
            )}
          </div>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto tv-no-scrollbar px-5 py-5 flex flex-col gap-6">
          {currentTrack && (
            <section className="flex flex-col gap-2.5">
              <p className="text-xs font-semibold uppercase tracking-wider text-white/55 px-1">
                {nowPlayingLabel}
              </p>
              <div className="flex items-center gap-3.5 rounded-2xl bg-white/[0.12] border border-white/20 p-3">
                <div className="relative h-14 w-14 rounded-xl overflow-hidden bg-[#130E1F] shrink-0">
                  {currentTrack.coverUrl ? (
                    <img
                      src={currentTrack.coverUrl}
                      alt={currentTrack.title}
                      loading="eager"
                      decoding="async"
                      referrerPolicy="no-referrer"
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <div className="flex h-full w-full items-center justify-center text-white/40">
                      <Music className="h-6 w-6" aria-hidden="true" />
                    </div>
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-base font-semibold text-white">{currentTrack.title}</p>
                  {onOpenArtist ? (
                    <button
                      type="button"
                      data-tv-focusable="true"
                      onClick={() => {
                        onOpenArtist(currentTrack.artist, currentTrack.artistBrowseId);
                        onClose();
                      }}
                      className="truncate max-w-full text-left text-sm text-white/70 hover:text-white underline-offset-2 hover:underline rounded"
                    >
                      {currentTrack.artist}
                    </button>
                  ) : (
                    <p className="truncate text-sm text-white/65">{currentTrack.artist}</p>
                  )}
                </div>
                <TvEqualizerBars playing={isPlaying} reducedMotion={reducedMotion} className="text-white mr-1 shrink-0" />
              </div>
            </section>
          )}

          <section className="flex flex-col gap-2">
            <p className="text-xs font-semibold uppercase tracking-wider text-white/55 px-1">
              {upNextLabel}
            </p>
            {upcomingTracks.length === 0 ? (
              <p className="py-8 px-2 text-base text-white/55">{emptyLabel}</p>
            ) : (
              <div className="flex flex-col gap-1.5">
                {upcomingTracks.map((track, idx) => (
                  <div
                    key={`${track.id}-${idx}`}
                    className="tv-cv-row flex items-center gap-2 rounded-2xl bg-white/[0.045] hover:bg-white/[0.1] p-2 transition-colors"
                  >
                    <button
                      type="button"
                      data-tv-focusable="true"
                      onClick={() => onSelectTrack(track, fullQueue)}
                      className="flex flex-1 min-w-0 items-center gap-3 text-left p-1 rounded-xl"
                    >
                      <span className="w-5 text-center font-mono text-xs tabular-nums text-white/45 shrink-0">
                        {idx + 1}
                      </span>
                      <div className="h-11 w-11 rounded-xl overflow-hidden bg-[#130E1F] shrink-0">
                        {track.coverUrl ? (
                          <img
                            src={track.coverUrl}
                            alt={track.title}
                            loading="lazy"
                            decoding="async"
                            referrerPolicy="no-referrer"
                            className="h-full w-full object-cover"
                          />
                        ) : (
                          <div className="flex h-full w-full items-center justify-center text-white/40">
                            <Music className="h-4 w-4" aria-hidden="true" />
                          </div>
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-semibold text-white">{track.title}</p>
                        <p className="truncate text-xs text-white/60">
                          {track.artist} · {formatDuration(track.durationSec)}
                        </p>
                      </div>
                    </button>
                    {onOpenArtist && (
                      <button
                        type="button"
                        data-tv-focusable="true"
                        onClick={() => {
                          onOpenArtist(track.artist, track.artistBrowseId);
                          onClose();
                        }}
                        aria-label={artistLabel || track.artist}
                        className="flex h-9 w-9 items-center justify-center rounded-xl bg-white/10 hover:bg-white/22 text-white/75 hover:text-white shrink-0"
                      >
                        <UserRound className="h-4 w-4" aria-hidden="true" />
                      </button>
                    )}
                    {idx > 0 && (
                      <button
                        type="button"
                        data-tv-focusable="true"
                        onClick={() => onMoveToNext(track)}
                        aria-label={playNextLabel}
                        className="flex h-9 w-9 items-center justify-center rounded-xl bg-white/10 hover:bg-white/22 text-white shrink-0"
                      >
                        <ArrowUpToLine className="h-4 w-4" aria-hidden="true" />
                      </button>
                    )}
                    <button
                      type="button"
                      data-tv-focusable="true"
                      onClick={() => onRemoveTrack(track.id)}
                      aria-label={removeLabel}
                      className="flex h-9 w-9 items-center justify-center rounded-xl bg-white/10 hover:bg-white/22 text-white/75 hover:text-white shrink-0"
                    >
                      <Trash2 className="h-4 w-4" aria-hidden="true" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
});

