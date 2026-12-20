/*
 * SPDX-License-Identifier: GPL-3.0-or-later
 * Copyright (C) 2026 Colaboradores de MeloDix
 */

import { memo, useEffect, useMemo, useState } from 'react';
import { Music } from 'lucide-react';
import type { LyricLine, Track } from '../types/music';
import { getActiveLyricIndex } from '../utils/lyrics';
import { usePlaybackTimeSec } from '../utils/playbackClock';

interface TvScreensaverOverlayProps {
  active: boolean;
  track: Track | null;
  isPlaying: boolean;
  parsedLines: LyricLine[];
  globalLyricOffsetSec: number;
  language: 'es' | 'en';
  reducedMotion: boolean;
  onDismiss: () => void;
}

const DRIFT_POINTS = [
  { x: -12, y: -8 },
  { x: 10, y: -14 },
  { x: 18, y: 6 },
  { x: -8, y: 14 },
  { x: -20, y: 2 },
  { x: 6, y: -4 },
];

/** Pure OLED #000000 ambient screensaver with gentle pixel drift to protect TV panels. */
export const TvScreensaverOverlay = memo(function TvScreensaverOverlay({
  active,
  track,
  isPlaying,
  parsedLines,
  globalLyricOffsetSec,
  language,
  reducedMotion,
  onDismiss,
}: TvScreensaverOverlayProps) {
  const [driftIdx, setDriftIdx] = useState(0);
  const [now, setNow] = useState(() => new Date());
  const wholeSec = usePlaybackTimeSec('whole', active && parsedLines.length > 0 && isPlaying);

  useEffect(() => {
    if (!active) return;
    setNow(new Date());
    const clockId = window.setInterval(() => setNow(new Date()), 20_000);
    const driftId = window.setInterval(
      () => setDriftIdx((i) => (i + 1) % DRIFT_POINTS.length),
      14_000,
    );
    return () => {
      window.clearInterval(clockId);
      window.clearInterval(driftId);
    };
  }, [active]);

  const activeLine = useMemo(() => {
    if (!active || parsedLines.length === 0) return null;
    const idx = getActiveLyricIndex(parsedLines, Math.max(0, wholeSec + globalLyricOffsetSec));
    return idx >= 0 ? parsedLines[idx]?.text ?? null : null;
  }, [active, parsedLines, wholeSec, globalLyricOffsetSec]);

  if (!active) return null;

  const locale = language === 'en' ? 'en-US' : 'es-ES';
  const timeStr = now.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' });
  const dateStr = now.toLocaleDateString(locale, {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  });
  const drift = reducedMotion ? { x: 0, y: 0 } : DRIFT_POINTS[driftIdx];

  return (
    <div
      role="dialog"
      aria-label={language === 'en' ? 'Ambient screensaver' : 'Protector de pantalla OLED'}
      onClick={onDismiss}
      className="fixed inset-0 z-[220] bg-black flex flex-col items-center justify-center p-12 cursor-none select-none overflow-hidden"
    >
      <div
        className={`flex flex-col items-center text-center gap-8 max-w-3xl will-change-transform ${
          reducedMotion ? '' : 'transition-transform duration-[4000ms] ease-in-out'
        }`}
        style={{ transform: `translate3d(${drift.x}px, ${drift.y}px, 0)` }}
      >
        <div className="flex flex-col items-center gap-1">
          <p className="font-mono text-7xl sm:text-8xl lg:text-9xl font-light tracking-tight text-white/88 tabular-nums">
            {timeStr}
          </p>
          <p className="text-lg lg:text-2xl text-white/40 capitalize">{dateStr}</p>
        </div>

        {track && (
          <div className="flex items-center gap-5 rounded-3xl bg-white/[0.04] border border-white/[0.08] px-6 py-4 max-w-xl">
            <div className="h-20 w-20 rounded-2xl overflow-hidden bg-[#0E0E12] shrink-0">
              {track.coverUrl ? (
                <img
                  src={track.coverUrl}
                  alt=""
                  referrerPolicy="no-referrer"
                  className="h-full w-full object-cover opacity-85"
                />
              ) : (
                <div className="flex h-full w-full items-center justify-center text-white/30">
                  <Music className="h-8 w-8" aria-hidden="true" />
                </div>
              )}
            </div>
            <div className="min-w-0 text-left">
              <p className="truncate font-display text-xl lg:text-2xl font-semibold text-white/85">
                {track.title}
              </p>
              <p className="truncate text-base text-white/45">
                {track.artist}
                {!isPlaying ? (language === 'en' ? ' · Paused' : ' · En pausa') : ''}
              </p>
            </div>
          </div>
        )}

        {activeLine && (
          <p className="font-display text-2xl lg:text-3xl font-medium text-white/55 leading-snug text-balance max-w-2xl">
            {activeLine}
          </p>
        )}

        <p className="text-xs tracking-widest uppercase text-white/25 pt-4">
          {language === 'en' ? 'Press any button to resume' : 'Pulsa cualquier tecla para volver'}
        </p>
      </div>
    </div>
  );
});
