/*
 * SPDX-License-Identifier: GPL-3.0-or-later
 * Copyright (C) 2026 Colaboradores de MeloDix
 */

import { memo, useEffect, useMemo, useRef } from 'react';
import type { LyricLine } from '../types/music';
import { getLineWordCharGroups } from '../utils/lyrics';

interface KaraokeLyricLineProps {
  line: LyricLine;
  currentTimeSec: number;
  isPlaying: boolean;
  playbackRate?: number;
  reducedMotion?: boolean;
  glowRgb?: { r: number; g: number; b: number };
  compact?: boolean;
}

function clamp01(value: number): number {
  if (value <= 0) return 0;
  if (value >= 1) return 1;
  return value;
}

export const KaraokeLyricLine = memo(function KaraokeLyricLine({
  line,
  currentTimeSec,
  isPlaying,
  playbackRate = 1,
  reducedMotion = false,
  glowRgb,
  compact = false,
}: KaraokeLyricLineProps) {
  const groups = useMemo(() => getLineWordCharGroups(line), [line]);
  const charRefs = useRef<(HTMLSpanElement | null)[]>([]);
  const clockRef = useRef<{ baseSec: number; basePerfMs: number }>({
    baseSec: currentTimeSec,
    basePerfMs: typeof performance !== 'undefined' ? performance.now() : 0,
  });

  // Reset char ref array length cleanly when the active line changes
  const flatChars = useMemo(() => {
    const out: Array<{ startSec: number; endSec: number }> = [];
    for (const group of groups) {
      for (const ch of group.chars) {
        out.push({ startSec: ch.startSec, endSec: ch.endSec });
      }
    }
    return out;
  }, [groups]);

  // Keep anchor clock synchronized with audio engine time updates without restarting rAF
  const safeRateRef = useRef(playbackRate > 0 ? playbackRate : 1);
  safeRateRef.current = playbackRate > 0 ? playbackRate : 1;
  const applyAtTimeRef = useRef<(t: number) => void>(() => {});

  useEffect(() => {
    clockRef.current = {
      baseSec: currentTimeSec,
      basePerfMs: typeof performance !== 'undefined' ? performance.now() : 0,
    };
    if (!isPlaying || reducedMotion) {
      applyAtTimeRef.current(currentTimeSec);
    }
  }, [currentTimeSec, isPlaying, playbackRate, reducedMotion, line.timeSec]);

  useEffect(() => {
    const gr = glowRgb ? Math.min(255, Math.round(glowRgb.r * 0.45 + 140)) : 216;
    const gg = glowRgb ? Math.min(255, Math.round(glowRgb.g * 0.45 + 140)) : 180;
    const gb = glowRgb ? Math.min(255, Math.round(glowRgb.b * 0.45 + 140)) : 254;
    const activeGlow = compact
      ? `drop-shadow(0 0 6px rgba(255, 255, 255, 0.42))`
      : `drop-shadow(0 0 11px rgba(${gr}, ${gg}, ${gb}, 0.58)) drop-shadow(0 0 4px rgba(255, 255, 255, 0.48))`;
    const litGlow = compact
      ? 'none'
      : `drop-shadow(0 2px 10px rgba(${gr}, ${gg}, ${gb}, 0.24))`;

    // Track per-character state so settled chars (-1 unlit, 1 lit) skip redundant DOM writes
    const prevState = new Int8Array(flatChars.length);
    prevState.fill(-2);
    const prevPos = new Int16Array(flatChars.length);
    prevPos.fill(-1);

    const applyAtTime = (t: number) => {
      // Slight lookahead (0.14s) matches human vocal perception
      const effectiveTime = t + 0.14;
      const els = charRefs.current;
      for (let i = 0; i < flatChars.length; i += 1) {
        const el = els[i];
        if (!el) continue;
        const timing = flatChars[i];
        if (reducedMotion) {
          const isLit = effectiveTime >= timing.startSec ? 1 : -1;
          if (prevState[i] !== isLit) {
            prevState[i] = isLit;
            el.style.backgroundPosition = isLit === 1 ? '0% 0' : '100% 0';
            el.style.transform = 'none';
            el.style.filter = 'none';
          }
          continue;
        }

        if (effectiveTime <= timing.startSec) {
          if (prevState[i] !== -1) {
            prevState[i] = -1;
            prevPos[i] = 1000;
            el.style.backgroundPosition = '100% 0';
            el.style.transform = 'none';
            el.style.filter = 'none';
          }
          continue;
        }

        const dur = timing.endSec > timing.startSec + 0.015 ? timing.endSec - timing.startSec : 0.015;
        if (effectiveTime >= timing.endSec) {
          if (prevState[i] !== 1) {
            prevState[i] = 1;
            prevPos[i] = 0;
            el.style.backgroundPosition = '0% 0';
            el.style.transform = 'translate3d(0, 0, 0) scale(1)';
            el.style.filter = litGlow;
          }
          continue;
        }

        const progress = clamp01((effectiveTime - timing.startSec) / dur);
        const posTenths = Math.round((1 - progress) * 1000);
        if (prevState[i] === 0 && prevPos[i] === posTenths) {
          continue;
        }
        prevState[i] = 0;
        prevPos[i] = posTenths;

        el.style.backgroundPosition = `${(posTenths * 0.1).toFixed(1)}% 0`;

        if (progress > 0.04 && progress < 0.98) {
          const lift = Math.sin(progress * Math.PI);
          const dy = compact ? -0.9 * lift : -2.2 * lift;
          const sc = compact ? 1 + 0.025 * lift : 1 + 0.055 * lift;
          el.style.transform = `translate3d(0, ${dy.toFixed(2)}px, 0) scale(${sc.toFixed(3)})`;
          el.style.filter = activeGlow;
        } else if (progress >= 0.98) {
          el.style.transform = 'translate3d(0, 0, 0) scale(1)';
          el.style.filter = litGlow;
        } else {
          el.style.transform = 'none';
          el.style.filter = 'none';
        }
      }
    };

    applyAtTimeRef.current = applyAtTime;
    applyAtTime(clockRef.current.baseSec);

    if (!isPlaying || reducedMotion) {
      return undefined;
    }

    let rafId = 0;
    const tick = (nowMs: number) => {
      const elapsedSec = Math.max(0, (nowMs - clockRef.current.basePerfMs) / 1000);
      applyAtTime(clockRef.current.baseSec + elapsedSec * safeRateRef.current);
      rafId = window.requestAnimationFrame(tick);
    };
    rafId = window.requestAnimationFrame(tick);

    return () => {
      window.cancelAnimationFrame(rafId);
    };
  }, [flatChars, isPlaying, reducedMotion, glowRgb, compact]);

  let flatIndex = 0;
  return (
    <span className="inline">
      {groups.map((group, gIdx) => {
        const isLastWord = gIdx === groups.length - 1;
        return (
          <span key={`kw-${line.timeSec}-${group.wordIndex}`} className="inline">
            <span className="inline-block whitespace-nowrap align-baseline">
              {group.chars.map((ct, cIdx) => {
                const refIdx = flatIndex;
                flatIndex += 1;
                return (
                  <span
                    key={`kc-${group.wordIndex}-${cIdx}`}
                    ref={(node) => {
                      charRefs.current[refIdx] = node;
                    }}
                    className="inline-block will-change-[transform,background-position]"
                    style={{
                      backgroundImage:
                        'linear-gradient(90deg, #ffffff 0%, #ffffff 44%, rgba(255, 255, 255, 0.30) 58%, rgba(255, 255, 255, 0.30) 100%)',
                      backgroundSize: '250% 100%',
                      backgroundPosition: '100% 0',
                      backgroundRepeat: 'no-repeat',
                      WebkitBackgroundClip: 'text',
                      backgroundClip: 'text',
                      color: 'transparent',
                    }}
                  >
                    {ct.ch}
                  </span>
                );
              })}
            </span>
            {!isLastWord ? ' ' : null}
          </span>
        );
      })}
    </span>
  );
});
