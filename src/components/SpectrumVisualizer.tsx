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
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const logicalWidth = 400;
    const logicalHeight = 84;
    canvas.width = logicalWidth * dpr;
    canvas.height = logicalHeight * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const buffer = new Uint8Array(64);
    const barCount = 36;
    const smoothed = new Float32Array(barCount);
    const peaks = new Float32Array(barCount);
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

      ctx.clearRect(0, 0, logicalWidth, logicalHeight);

      const hasLiveSignal = isPlaying && engine ? engine.getFrequencyData(buffer) : false;
      const gap = 3.5;
      const horizontalPad = 2;
      const usableWidth = logicalWidth - horizontalPad * 2;
      const barWidth = Math.max(4, (usableWidth - gap * (barCount - 1)) / barCount);

      // Vibrant MeloDix neon violet -> magenta -> soft lavender gradient
      const gradient = ctx.createLinearGradient(0, logicalHeight, 0, 4);
      if (isPlaying) {
        gradient.addColorStop(0, '#5B21B6');
        gradient.addColorStop(0.45, '#9333EA');
        gradient.addColorStop(0.8, '#C084FC');
        gradient.addColorStop(1, '#F5D0FE');
      } else {
        gradient.addColorStop(0, '#241840');
        gradient.addColorStop(1, '#432D75');
      }

      const songTime = songTimeRef.current;
      const beat = songTime * (effectiveBpm / 60);
      const beatFrac = beat - Math.floor(beat);
      const barStep = Math.floor(beat) % 4;
      const phraseBar = Math.floor(beat / 4) % 8;
      const eighthFrac = (beat * 2) - Math.floor(beat * 2);
      const sixteenthFrac = (beat * 4) - Math.floor(beat * 4);

      // Dynamic rhythmic transients sculpted to track BPM & phrasing
      const kickDecay = Math.exp(-beatFrac * 6.2);
      const kickPulse = kickDecay * (barStep === 0 ? 1.0 : barStep === 2 ? 0.86 : 0.28);
      const dembowKick =
        Math.exp(-((beat * 2) % 1) * 5.8) * (barStep === 1 || barStep === 3 ? 0.45 : 0.85);
      const isUrban = /reguet|reggaet|trap|urbano|hip|rap|dembow|funk/i.test(genre ?? '');
      const effectiveKick = isUrban ? Math.max(kickPulse, dembowKick * 0.9) : kickPulse;

      const snarePulse =
        barStep === 1 || barStep === 3 ? Math.exp(-beatFrac * 7.2) * 0.96 : 0.08;
      const hiHatPulse =
        Math.exp(-eighthFrac * 9.5) * 0.62 + Math.exp(-sixteenthFrac * 13.0) * 0.24;

      // Verse/chorus energy wave across 8-bar sections
      const sectionGain =
        phraseBar >= 4
          ? 0.88 + 0.12 * Math.sin(songTime * 1.1 + (seed % 13))
          : 0.66 + 0.18 * Math.sin(songTime * 0.75 + (seed % 19));

      // Subtle atmospheric backdrop glow while active
      if (isPlaying) {
        const aura = ctx.createRadialGradient(
          logicalWidth * 0.5,
          logicalHeight * 0.95,
          10,
          logicalWidth * 0.5,
          logicalHeight * 0.8,
          logicalWidth * 0.55,
        );
        aura.addColorStop(0, `rgba(168, 85, 247, ${(0.08 + effectiveKick * 0.14).toFixed(3)})`);
        aura.addColorStop(1, 'rgba(168, 85, 247, 0)');
        ctx.fillStyle = aura;
        ctx.fillRect(0, 0, logicalWidth, logicalHeight);
      }

      const maxBarArea = logicalHeight - 10;

      for (let i = 0; i < barCount; i += 1) {
        let target = 0.05;
        if (isPlaying) {
          if (hasLiveSignal) {
            // Logarithmic frequency bin mapping for rich musical curve
            const norm = i / (barCount - 1);
            const binIndex = Math.min(
              buffer.length - 1,
              Math.floor(Math.pow(norm, 1.25) * 46),
            );
            const raw = buffer[binIndex] / 255;
            target = Math.max(0.06, Math.min(0.98, Math.pow(raw, 0.88) * 1.08));
          } else {
            const norm = i / (barCount - 1);
            const bandPhase = (seed % 29) * 0.41 + i * 0.61;

            if (i <= 7) {
              // Deep sub & punchy kick region
              const bell = 1 - Math.abs(i - 2.5) / 6;
              const subMotion = 0.08 + 0.14 * Math.max(0, Math.sin(songTime * 3.8 + bandPhase));
              target = subMotion + effectiveKick * 0.82 * Math.max(0.4, bell);
            } else if (i <= 17) {
              // Snare snap, bassline & harmonic chords
              const groove =
                0.1 +
                0.24 * Math.max(0, Math.sin(beat * Math.PI * 0.5 + i * 0.45 + bandPhase)) +
                0.12 * Math.max(0, Math.cos(songTime * 5.2 - i * 0.35));
              target = groove + snarePulse * 0.58 + effectiveKick * 0.18;
            } else if (i <= 27) {
              // Vocal lead & melodic contour
              const vocalWave =
                0.1 +
                0.34 * Math.pow(Math.abs(Math.sin(beat * Math.PI * 0.75 + i * 0.31 + (seed % 11))), 1.4) +
                0.16 * Math.max(0, Math.sin(songTime * 6.8 + bandPhase));
              target = vocalWave + snarePulse * 0.24;
            } else {
              // High-frequency air & hi-hat sparkle
              const airTaper = 1 - (norm - 0.75) * 0.85;
              const shimmer =
                0.05 +
                hiHatPulse * 0.58 +
                0.18 * Math.max(0, Math.sin(songTime * 11.8 + i * 0.95 + bandPhase));
              target = shimmer * Math.max(0.42, airTaper);
            }

            target = Math.max(0.06, Math.min(0.97, target * sectionGain));
          }
        }

        const attack = target > smoothed[i] ? 0.52 : 0.2;
        smoothed[i] += (target - smoothed[i]) * (isPlaying ? attack : 0.16);

        if (smoothed[i] >= peaks[i]) {
          peaks[i] = smoothed[i];
        } else {
          peaks[i] = Math.max(smoothed[i], peaks[i] - (isPlaying ? 0.011 : 0.018));
        }

        const barH = Math.max(3, smoothed[i] * maxBarArea);
        const x = horizontalPad + i * (barWidth + gap);
        const y = logicalHeight - 3 - barH;
        const radius = Math.min(barWidth / 2, barH / 2);

        ctx.save();
        if (isPlaying && smoothed[i] > 0.35) {
          ctx.shadowColor = 'rgba(192, 132, 252, 0.38)';
          ctx.shadowBlur = 7;
        }
        ctx.fillStyle = gradient;
        ctx.beginPath();
        ctx.roundRect(x, y, barWidth, barH, radius);
        ctx.fill();
        ctx.restore();

        if (isPlaying && peaks[i] > 0.16) {
          const peakY = Math.max(2, logicalHeight - 3 - peaks[i] * maxBarArea - 3);
          ctx.fillStyle = 'rgba(245, 208, 254, 0.88)';
          ctx.beginPath();
          ctx.roundRect(x, peakY, barWidth, 2, 1);
          ctx.fill();
        }
      }

      if (isPlaying || smoothed.some((v) => v > 0.06) || peaks.some((v) => v > 0.07)) {
        rafId = window.requestAnimationFrame(drawFrame);
      }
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
      className="h-[84px] w-full max-w-[400px] rounded-xl bg-[#0A0714]/90 px-2.5 py-2 border border-[#2F2152]"
    />
  );
}
