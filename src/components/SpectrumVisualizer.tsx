/*
 * SPDX-License-Identifier: GPL-3.0-or-later
 * Copyright (C) 2026 Colaboradores de MeloDix
 */

import { useEffect, useRef } from 'react';
import type { SonataAudioEngine } from '../audio/engine';

interface SpectrumVisualizerProps {
  engine: SonataAudioEngine | null;
  isPlaying: boolean;
  bpm?: number;
  currentTimeSec?: number;
  trackId?: string;
  genre?: string;
}

interface ThemePalette {
  deep: string;
  primary: string;
  hover: string;
  bright: string;
  soft: string;
  rgbHover: string;
  rgbBright: string;
  rgbSoft: string;
}

function hexToRgbTuple(hex: string, fallback: string): string {
  const clean = hex.trim().replace('#', '');
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean;
  if (!/^[0-9a-fA-F]{6}$/.test(full)) return fallback;
  const r = parseInt(full.slice(0, 2), 16);
  const g = parseInt(full.slice(2, 4), 16);
  const b = parseInt(full.slice(4, 6), 16);
  return `${r}, ${g}, ${b}`;
}

function readThemePalette(): ThemePalette {
  const styles = window.getComputedStyle(document.documentElement);
  const deep = styles.getPropertyValue('--mx-deep').trim() || '#7E22CE';
  const primary = styles.getPropertyValue('--mx-primary').trim() || '#9333EA';
  const hover = styles.getPropertyValue('--mx-hover').trim() || '#A855F7';
  const bright = styles.getPropertyValue('--mx-bright').trim() || '#C084FC';
  const soft = styles.getPropertyValue('--mx-soft').trim() || '#E9D5FF';
  return {
    deep,
    primary,
    hover,
    bright,
    soft,
    rgbHover: hexToRgbTuple(hover, '168, 85, 247'),
    rgbBright: hexToRgbTuple(bright, '192, 132, 252'),
    rgbSoft: hexToRgbTuple(soft, '233, 213, 255'),
  };
}

function resolveEffectiveBpm(bpm: number | undefined, genre: string | undefined, seed: number): number {
  if (typeof bpm === 'number' && Number.isFinite(bpm) && bpm >= 60 && bpm <= 190) {
    return bpm;
  }
  const g = (genre ?? '').toLowerCase();
  let base = 108;
  if (g.includes('electr') || g.includes('funk')) base = 124;
  else if (g.includes('urbano') || g.includes('reggaet') || g.includes('reguet')) base = 96;
  else if (g.includes('hip-hop') || g.includes('rap') || g.includes('trap')) base = 92;
  else if (g.includes('corrido') || g.includes('regional')) base = 104;
  else if (g.includes('salsa') || g.includes('merengue')) base = 116;
  else if (g.includes('bachata')) base = 122;
  else if (g.includes('rock')) base = 118;
  else if (g.includes('indie')) base = 102;
  else if (g.includes('pop')) base = 114;
  else if (g.includes('r&b') || g.includes('soul') || g.includes('rom')) base = 86;
  return base + ((seed % 7) - 3);
}

function hashTrackId(trackId: string | undefined): number {
  const input = trackId || 'melodix-default';
  let h = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function SpectrumVisualizer({
  engine,
  isPlaying,
  bpm,
  currentTimeSec = 0,
  trackId,
  genre,
}: SpectrumVisualizerProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const songTimeRef = useRef(currentTimeSec);
  const lastTrackIdRef = useRef(trackId);
  const paletteRef = useRef<ThemePalette | null>(null);

  useEffect(() => {
    if (lastTrackIdRef.current !== trackId) {
      lastTrackIdRef.current = trackId;
      songTimeRef.current = currentTimeSec;
      return;
    }
    if (!isPlaying || Math.abs(currentTimeSec - songTimeRef.current) > 0.35) {
      songTimeRef.current = currentTimeSec;
    }
  }, [currentTimeSec, isPlaying, trackId]);

  useEffect(() => {
    const refreshPalette = () => {
      paletteRef.current = readThemePalette();
    };
    refreshPalette();
    const observer = new MutationObserver(refreshPalette);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-accent', 'style', 'class'],
    });
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const logicalWidth = 440;
    const logicalHeight = 96;
    canvas.width = logicalWidth * dpr;
    canvas.height = logicalHeight * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const buffer = new Uint8Array(64);
    const barCount = 40;
    const smoothed = new Float32Array(barCount);
    const peaks = new Float32Array(barCount);
    // Gentle resting contour so the visualizer looks clearly present even when paused
    for (let i = 0; i < barCount; i += 1) {
      const wave = 0.08 + 0.07 * Math.sin((i / barCount) * Math.PI);
      smoothed[i] = wave;
      peaks[i] = wave + 0.02;
    }

    const seed = hashTrackId(trackId);
    const effectiveBpm = resolveEffectiveBpm(bpm, genre, seed);
    let lastFrameMs = performance.now();
    let rafId = 0;

    const drawFrame = (nowMs: number) => {
      const dtSec = Math.min(0.08, Math.max(0, (nowMs - lastFrameMs) / 1000));
      lastFrameMs = nowMs;

      if (isPlaying) {
        songTimeRef.current += dtSec;
      }

      const palette = paletteRef.current ?? readThemePalette();
      ctx.clearRect(0, 0, logicalWidth, logicalHeight);

      const hasLiveSignal = isPlaying && engine ? engine.getFrequencyData(buffer) : false;
      const baselineY = logicalHeight - 18;
      const maxBarArea = baselineY - 10;
      const reflectionArea = 12;
      const gap = 3;
      const horizontalPad = 4;
      const usableWidth = logicalWidth - horizontalPad * 2;
      const barWidth = Math.max(3.5, (usableWidth - gap * (barCount - 1)) / barCount);

      const songTime = songTimeRef.current;
      const beat = songTime * (effectiveBpm / 60);
      const beatFrac = beat - Math.floor(beat);
      const barStep = Math.floor(beat) % 4;
      const phraseBar = Math.floor(beat / 4) % 8;
      const eighthFrac = beat * 2 - Math.floor(beat * 2);
      const sixteenthFrac = beat * 4 - Math.floor(beat * 4);

      const kickDecay = Math.exp(-beatFrac * 6.0);
      const kickPulse = kickDecay * (barStep === 0 ? 1.0 : barStep === 2 ? 0.86 : 0.28);
      const dembowKick =
        Math.exp(-((beat * 2) % 1) * 5.6) * (barStep === 1 || barStep === 3 ? 0.45 : 0.85);
      const isUrban = /reguet|reggaet|trap|urbano|hip|rap|dembow|funk/i.test(genre ?? '');
      const effectiveKick = isUrban ? Math.max(kickPulse, dembowKick * 0.9) : kickPulse;
      const snarePulse =
        barStep === 1 || barStep === 3 ? Math.exp(-beatFrac * 7.0) * 0.95 : 0.08;
      const hiHatPulse =
        Math.exp(-eighthFrac * 9.2) * 0.62 + Math.exp(-sixteenthFrac * 12.5) * 0.24;
      const sectionGain =
        phraseBar >= 4
          ? 0.88 + 0.12 * Math.sin(songTime * 1.1 + (seed % 13))
          : 0.66 + 0.18 * Math.sin(songTime * 0.75 + (seed % 19));

      // Subtle atmospheric aura synced to the active accent color
      const aura = ctx.createRadialGradient(
        logicalWidth * 0.5,
        baselineY,
        8,
        logicalWidth * 0.5,
        baselineY * 0.65,
        logicalWidth * 0.56,
      );
      const auraAlpha = isPlaying ? 0.14 + effectiveKick * 0.14 : 0.08;
      aura.addColorStop(0, `rgba(${palette.rgbHover}, ${auraAlpha.toFixed(3)})`);
      aura.addColorStop(1, `rgba(${palette.rgbHover}, 0)`);
      ctx.fillStyle = aura;
      ctx.fillRect(0, 0, logicalWidth, logicalHeight);

      // Subtle studio reference gridlines
      ctx.strokeStyle = `rgba(${palette.rgbSoft}, 0.08)`;
      ctx.lineWidth = 1;
      for (const ratio of [0.33, 0.66]) {
        const gy = Math.round(baselineY - maxBarArea * ratio) + 0.5;
        ctx.beginPath();
        ctx.moveTo(horizontalPad, gy);
        ctx.lineTo(logicalWidth - horizontalPad, gy);
        ctx.stroke();
      }

      // Crisp horizon baseline
      ctx.strokeStyle = `rgba(${palette.rgbBright}, ${isPlaying ? 0.28 : 0.18})`;
      ctx.beginPath();
      ctx.moveTo(horizontalPad, baselineY + 0.5);
      ctx.lineTo(logicalWidth - horizontalPad, baselineY + 0.5);
      ctx.stroke();

      // Dynamic accent vertical gradient
      const barGradient = ctx.createLinearGradient(0, baselineY, 0, 6);
      if (isPlaying) {
        barGradient.addColorStop(0, palette.deep);
        barGradient.addColorStop(0.4, palette.primary);
        barGradient.addColorStop(0.78, palette.bright);
        barGradient.addColorStop(1, palette.soft);
      } else {
        barGradient.addColorStop(0, `rgba(${palette.rgbHover}, 0.22)`);
        barGradient.addColorStop(1, `rgba(${palette.rgbBright}, 0.48)`);
      }

      const reflGradient = ctx.createLinearGradient(0, baselineY + 1, 0, baselineY + reflectionArea + 2);
      reflGradient.addColorStop(0, `rgba(${palette.rgbBright}, ${isPlaying ? 0.26 : 0.12})`);
      reflGradient.addColorStop(1, `rgba(${palette.rgbHover}, 0)`);

      for (let i = 0; i < barCount; i += 1) {
        const idleTarget = 0.07 + 0.08 * Math.sin((i / (barCount - 1)) * Math.PI + Math.sin(nowMs * 0.0012 + i * 0.35) * 0.25);
        let target = idleTarget;

        if (isPlaying) {
          if (hasLiveSignal) {
            const norm = i / (barCount - 1);
            const binIndex = Math.min(
              buffer.length - 1,
              Math.floor(Math.pow(norm, 1.25) * 46),
            );
            const raw = buffer[binIndex] / 255;
            target = Math.max(0.08, Math.min(0.98, Math.pow(raw, 0.86) * 1.1));
          } else {
            const norm = i / (barCount - 1);
            const bandPhase = (seed % 29) * 0.41 + i * 0.61;
            if (i <= 8) {
              const bell = 1 - Math.abs(i - 3) / 6.5;
              const subMotion = 0.09 + 0.14 * Math.max(0, Math.sin(songTime * 3.8 + bandPhase));
              target = subMotion + effectiveKick * 0.82 * Math.max(0.4, bell);
            } else if (i <= 19) {
              const groove =
                0.11 +
                0.24 * Math.max(0, Math.sin(beat * Math.PI * 0.5 + i * 0.45 + bandPhase)) +
                0.12 * Math.max(0, Math.cos(songTime * 5.2 - i * 0.35));
              target = groove + snarePulse * 0.58 + effectiveKick * 0.18;
            } else if (i <= 30) {
              const vocalWave =
                0.11 +
                0.34 * Math.pow(Math.abs(Math.sin(beat * Math.PI * 0.75 + i * 0.31 + (seed % 11))), 1.4) +
                0.16 * Math.max(0, Math.sin(songTime * 6.8 + bandPhase));
              target = vocalWave + snarePulse * 0.24;
            } else {
              const airTaper = 1 - (norm - 0.75) * 0.85;
              const shimmer =
                0.06 +
                hiHatPulse * 0.58 +
                0.18 * Math.max(0, Math.sin(songTime * 11.8 + i * 0.95 + bandPhase));
              target = shimmer * Math.max(0.42, airTaper);
            }
            target = Math.max(0.08, Math.min(0.97, target * sectionGain));
          }
        }

        const attack = target > smoothed[i] ? 0.5 : 0.19;
        smoothed[i] += (target - smoothed[i]) * (isPlaying ? attack : 0.08);

        if (smoothed[i] >= peaks[i]) {
          peaks[i] = smoothed[i];
        } else {
          peaks[i] = Math.max(smoothed[i], peaks[i] - (isPlaying ? 0.009 : 0.006));
        }

        const barH = Math.max(4, smoothed[i] * maxBarArea);
        const x = horizontalPad + i * (barWidth + gap);
        const y = baselineY - barH;
        const radius = Math.min(barWidth / 2, barH / 2);

        // Main bar with soft accent glow
        ctx.save();
        if (isPlaying && smoothed[i] > 0.34) {
          ctx.shadowColor = `rgba(${palette.rgbBright}, 0.45)`;
          ctx.shadowBlur = 8;
        }
        ctx.fillStyle = barGradient;
        ctx.beginPath();
        ctx.roundRect(x, y, barWidth, barH, [radius, radius, 1.5, 1.5]);
        ctx.fill();
        ctx.restore();

        // Subtle mirror reflection below baseline
        const reflH = Math.max(2, Math.min(reflectionArea, barH * 0.24));
        ctx.fillStyle = reflGradient;
        ctx.beginPath();
        ctx.roundRect(x, baselineY + 2, barWidth, reflH, [1, 1, 2, 2]);
        ctx.fill();

        // Floating peak-hold cap
        if (peaks[i] > 0.12) {
          const peakY = Math.max(3, baselineY - peaks[i] * maxBarArea - 4);
          ctx.fillStyle = isPlaying
            ? `rgba(${palette.rgbSoft}, 0.92)`
            : `rgba(${palette.rgbSoft}, 0.38)`;
          ctx.beginPath();
          ctx.roundRect(x, peakY, barWidth, 2, 1);
          ctx.fill();
        }
      }

      rafId = window.requestAnimationFrame(drawFrame);
    };

    rafId = window.requestAnimationFrame(drawFrame);
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [engine, isPlaying, bpm, trackId, genre]);

  return (
    <canvas
      ref={canvasRef}
      data-testid="spectrum-visualizer"
      aria-label="Visualizador de espectro de audio"
      className="h-[96px] w-full max-w-[440px] rounded-xl bg-[#0A0713]/75 px-3 py-2 border border-[#352759] shadow-inner shadow-black/40"
    />
  );
}
