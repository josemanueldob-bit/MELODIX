/*
 * SPDX-License-Identifier: GPL-3.0-or-later
 * Copyright (C) 2026 Colaboradores de MeloDix
 */

import { useEffect, useRef } from 'react';
import type { SonataAudioEngine } from '../audio/engine';

interface SpectrumVisualizerProps {
  engine: SonataAudioEngine | null;
  isPlaying: boolean;
  muted?: boolean;
  volume?: number;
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
  if (g.includes('electr') || g.includes('house') || g.includes('techno')) base = 126;
  else if (g.includes('funk')) base = 118;
  else if (g.includes('urbano') || g.includes('reggaet') || g.includes('reguet') || g.includes('dembow')) base = 96;
  else if (g.includes('hip-hop') || g.includes('rap') || g.includes('trap')) base = 90;
  else if (g.includes('corrido') || g.includes('regional')) base = 106;
  else if (g.includes('salsa') || g.includes('merengue')) base = 120;
  else if (g.includes('bachata')) base = 124;
  else if (g.includes('rock')) base = 118;
  else if (g.includes('indie')) base = 102;
  else if (g.includes('pop')) base = 114;
  else if (g.includes('r&b') || g.includes('soul') || g.includes('rom')) base = 84;
  return base + ((seed % 5) - 2);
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

/** Precompute logarithmic FFT bin ranges for studio-accurate visual balance. */
function buildLogBandRanges(barCount: number, binCount: number): Array<[number, number]> {
  const minBin = 1;
  const maxBin = Math.max(minBin + 1, Math.min(binCount - 1, Math.floor(binCount * 0.78)));
  const ranges: Array<[number, number]> = [];
  for (let i = 0; i < barCount; i += 1) {
    const t0 = i / barCount;
    const t1 = (i + 1) / barCount;
    const lo = Math.floor(minBin * Math.pow(maxBin / minBin, t0));
    const hiRaw = Math.ceil(minBin * Math.pow(maxBin / minBin, t1));
    const start = Math.max(0, Math.min(binCount - 1, lo));
    const end = Math.max(start + 1, Math.min(binCount, hiRaw));
    ranges.push([start, end]);
  }
  return ranges;
}

export function SpectrumVisualizer({
  engine,
  isPlaying,
  muted = false,
  volume = 1,
  bpm,
  currentTimeSec = 0,
  trackId,
  genre,
}: SpectrumVisualizerProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const songTimeRef = useRef(currentTimeSec);
  const lastTrackIdRef = useRef(trackId);
  const paletteRef = useRef<ThemePalette | null>(null);

  const isAudible = isPlaying && !muted && volume > 0.001;

  useEffect(() => {
    if (lastTrackIdRef.current !== trackId) {
      lastTrackIdRef.current = trackId;
      songTimeRef.current = currentTimeSec;
      return;
    }
    if (!isPlaying || Math.abs(currentTimeSec - songTimeRef.current) > 0.3) {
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

    const barCount = 40;
    const buffer = new Uint8Array(128);
    const logBands = buildLogBandRanges(barCount, buffer.length);
    const smoothed = new Float32Array(barCount);
    const peaks = new Float32Array(barCount);
    const bandValues = new Float32Array(barCount);

    const restingLevel = (i: number) =>
      isAudible ? 0.08 + 0.06 * Math.sin((i / (barCount - 1)) * Math.PI) : 0.04;

    for (let i = 0; i < barCount; i += 1) {
      const rest = restingLevel(i);
      smoothed[i] = rest;
      peaks[i] = rest + 0.015;
    }

    const seed = hashTrackId(trackId);
    const effectiveBpm = resolveEffectiveBpm(bpm, genre, seed);
    const volScale = isAudible ? 0.58 + 0.42 * Math.sqrt(Math.max(0, Math.min(1, volume))) : 0;
    let rollingPeak = 0.52;
    let bassEnergyAvg = 0.16;
    let beatFlash = 0;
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

      const hasLiveSignal = isAudible && engine ? engine.getFrequencyData(buffer) : false;
      const baselineY = logicalHeight - 18;
      const maxBarArea = baselineY - 10;
      const reflectionArea = 12;
      const gap = 3;
      const horizontalPad = 4;
      const usableWidth = logicalWidth - horizontalPad * 2;
      const barWidth = Math.max(3.5, (usableWidth - gap * (barCount - 1)) / barCount);

      let frameBeat = 0;
      let frameMax = 0;

      if (isAudible && hasLiveSignal) {
        // Compute averaged logarithmic frequency bands
        for (let i = 0; i < barCount; i += 1) {
          const [start, end] = logBands[i];
          let sum = 0;
          let peakBin = 0;
          for (let b = start; b < end; b += 1) {
            const v = buffer[b] / 255;
            sum += v;
            if (v > peakBin) peakBin = v;
          }
          const avg = sum / Math.max(1, end - start);
          // Mild presence tilt so upper mids & hi-hats read cleanly alongside bass
          const tilt = 0.92 + (i / (barCount - 1)) * 0.42;
          const combined = (avg * 0.65 + peakBin * 0.35) * tilt;
          bandValues[i] = combined;
          if (combined > frameMax) frameMax = combined;
        }

        // Adaptive rolling gain so both quiet ballads and loud tracks stay expressive
        if (frameMax > rollingPeak) {
          rollingPeak = rollingPeak + (frameMax - rollingPeak) * 0.25;
        } else {
          rollingPeak = Math.max(0.32, rollingPeak - dtSec * 0.09);
        }

        // Real bass onset detector (low bins ~40-220Hz)
        let bassSum = 0;
        const bassBins = Math.min(10, buffer.length);
        for (let b = 1; b < bassBins; b += 1) {
          bassSum += buffer[b] / 255;
        }
        const bassNow = bassSum / Math.max(1, bassBins - 1);
        const flux = Math.max(0, bassNow - bassEnergyAvg * 1.12);
        bassEnergyAvg = bassEnergyAvg * 0.9 + bassNow * 0.1;
        frameBeat = Math.min(1, flux * 3.6);
      } else if (isAudible) {
        // Tighter, more musical rhythm fallback for cross-origin iframe / native ExoPlayer streams
        const songTime = songTimeRef.current;
        const beat = songTime * (effectiveBpm / 60);
        const beatFrac = beat - Math.floor(beat);
        const barStep = Math.floor(beat) % 4;
        const phraseBar = Math.floor(beat / 4) % 16;
        const eighthFrac = beat * 2 - Math.floor(beat * 2);
        const sixteenthFrac = beat * 4 - Math.floor(beat * 4);

        const isUrban = /reguet|reggaet|trap|urbano|hip|rap|dembow|funk/i.test(genre ?? '');
        const isElectronic = /electr|house|techno|edm/i.test(genre ?? '');

        const kickSharp = isElectronic ? 7.4 : 6.4;
        const mainKick =
          Math.exp(-beatFrac * kickSharp) *
          (barStep === 0 ? 1.0 : barStep === 2 ? 0.9 : isElectronic ? 0.85 : 0.22);
        const dembowSync =
          Math.exp(-(((beat + 0.25) % 0.5) * 2) * 6.8) * (barStep === 1 || barStep === 3 ? 0.55 : 0.92);
        const kick = isUrban ? Math.max(mainKick, dembowSync * 0.82) : mainKick;
        const snare =
          barStep === 1 || barStep === 3 ? Math.exp(-beatFrac * 8.2) * 0.92 : 0.04;
        const hat =
          Math.exp(-eighthFrac * 10.5) * 0.52 +
          Math.exp(-sixteenthFrac * 14.0) * (isUrban ? 0.34 : 0.18);
        const sectionEnergy =
          phraseBar >= 8 && phraseBar < 14
            ? 0.94
            : phraseBar >= 4 && phraseBar < 8
              ? 0.82
              : 0.64;

        frameBeat = kick * 0.85;

        for (let i = 0; i < barCount; i += 1) {
          const norm = i / (barCount - 1);
          const phase = (seed % 31) * 0.37 + i * 0.58;
          let raw = 0;
          if (i <= 7) {
            const bell = 1 - Math.abs(i - 2.5) / 6.2;
            const sub = 0.06 + 0.12 * Math.max(0, Math.sin(songTime * 4.1 + phase));
            raw = sub + kick * 0.86 * Math.max(0.45, bell);
          } else if (i <= 18) {
            const bassGroove =
              0.09 +
              0.22 * Math.pow(Math.max(0, Math.sin(beat * Math.PI * 0.5 + i * 0.42 + phase)), 1.5);
            raw = bassGroove + snare * 0.6 + kick * 0.2;
          } else if (i <= 29) {
            const vocal =
              0.08 +
              0.3 * Math.pow(Math.abs(Math.sin(beat * Math.PI * 0.75 + i * 0.29 + (seed % 13))), 1.7) +
              0.14 * Math.max(0, Math.sin(songTime * 5.9 + phase));
            raw = vocal + snare * 0.26;
          } else {
            const airTaper = 1 - (norm - 0.74) * 0.78;
            raw =
              (0.04 + hat * 0.6 + 0.15 * Math.max(0, Math.sin(songTime * 12.4 + phase))) *
              Math.max(0.42, airTaper);
          }
          bandValues[i] = Math.max(0.04, Math.min(0.98, raw * sectionEnergy * volScale));
        }
      }

      if (frameBeat > beatFlash) beatFlash = frameBeat;
      else beatFlash = Math.max(0, beatFlash - dtSec * 3.8);

      // Ambient aura — completely calm when muted or paused
      const aura = ctx.createRadialGradient(
        logicalWidth * 0.5,
        baselineY,
        8,
        logicalWidth * 0.5,
        baselineY * 0.65,
        logicalWidth * 0.56,
      );
      const auraAlpha = isAudible ? 0.1 + beatFlash * 0.2 : 0.035;
      aura.addColorStop(0, `rgba(${palette.rgbHover}, ${auraAlpha.toFixed(3)})`);
      aura.addColorStop(1, `rgba(${palette.rgbHover}, 0)`);
      ctx.fillStyle = aura;
      ctx.fillRect(0, 0, logicalWidth, logicalHeight);

      // Studio reference gridlines
      ctx.strokeStyle = `rgba(${palette.rgbSoft}, ${isAudible ? 0.08 : 0.045})`;
      ctx.lineWidth = 1;
      for (const ratio of [0.33, 0.66]) {
        const gy = Math.round(baselineY - maxBarArea * ratio) + 0.5;
        ctx.beginPath();
        ctx.moveTo(horizontalPad, gy);
        ctx.lineTo(logicalWidth - horizontalPad, gy);
        ctx.stroke();
      }

      // Horizon baseline
      ctx.strokeStyle = `rgba(${palette.rgbBright}, ${isAudible ? 0.3 + beatFlash * 0.22 : 0.14})`;
      ctx.beginPath();
      ctx.moveTo(horizontalPad, baselineY + 0.5);
      ctx.lineTo(logicalWidth - horizontalPad, baselineY + 0.5);
      ctx.stroke();

      // Bar gradient
      const barGradient = ctx.createLinearGradient(0, baselineY, 0, 6);
      if (isAudible) {
        barGradient.addColorStop(0, palette.deep);
        barGradient.addColorStop(0.38, palette.primary);
        barGradient.addColorStop(0.76, palette.bright);
        barGradient.addColorStop(1, palette.soft);
      } else {
        barGradient.addColorStop(0, `rgba(${palette.rgbHover}, 0.16)`);
        barGradient.addColorStop(1, `rgba(${palette.rgbBright}, 0.3)`);
      }

      const reflGradient = ctx.createLinearGradient(
        0,
        baselineY + 1,
        0,
        baselineY + reflectionArea + 2,
      );
      reflGradient.addColorStop(0, `rgba(${palette.rgbBright}, ${isAudible ? 0.28 : 0.06})`);
      reflGradient.addColorStop(1, `rgba(${palette.rgbHover}, 0)`);

      let stillAnimatingDown = false;

      for (let i = 0; i < barCount; i += 1) {
        let target = 0.04;
        if (isAudible) {
          if (hasLiveSignal) {
            const norm = bandValues[i] / Math.max(0.3, rollingPeak);
            const curved = Math.pow(Math.max(0, Math.min(1, norm)), 0.88);
            const punch = i < 10 ? beatFlash * 0.12 : beatFlash * 0.03;
            target = Math.max(0.05, Math.min(0.98, (curved + punch) * volScale));
          } else {
            target = Math.max(0.05, Math.min(0.97, bandValues[i]));
          }
        }

        const attack = target > smoothed[i] ? 0.62 : 0.22;
        smoothed[i] += (target - smoothed[i]) * (isAudible ? attack : 0.14);

        if (!isAudible && Math.abs(smoothed[i] - target) > 0.002) {
          stillAnimatingDown = true;
        }

        if (smoothed[i] >= peaks[i]) {
          peaks[i] = smoothed[i];
        } else {
          peaks[i] = Math.max(smoothed[i], peaks[i] - (isAudible ? 0.011 : 0.014));
          if (!isAudible && Math.abs(peaks[i] - smoothed[i]) > 0.003) {
            stillAnimatingDown = true;
          }
        }

        const barH = Math.max(3, smoothed[i] * maxBarArea);
        const x = horizontalPad + i * (barWidth + gap);
        const y = baselineY - barH;
        const radius = Math.min(barWidth / 2, barH / 2);

        ctx.save();
        if (isAudible && smoothed[i] > 0.34) {
          ctx.shadowColor = `rgba(${palette.rgbBright}, ${(0.36 + beatFlash * 0.28).toFixed(2)})`;
          ctx.shadowBlur = 7 + beatFlash * 5;
        }
        ctx.fillStyle = barGradient;
        ctx.beginPath();
        ctx.roundRect(x, y, barWidth, barH, [radius, radius, 1.5, 1.5]);
        ctx.fill();
        ctx.restore();

        const reflH = Math.max(1.5, Math.min(reflectionArea, barH * 0.24));
        ctx.fillStyle = reflGradient;
        ctx.beginPath();
        ctx.roundRect(x, baselineY + 2, barWidth, reflH, [1, 1, 2, 2]);
        ctx.fill();

        if (peaks[i] > 0.075) {
          const peakY = Math.max(3, baselineY - peaks[i] * maxBarArea - 4);
          ctx.fillStyle = isAudible
            ? `rgba(${palette.rgbSoft}, 0.94)`
            : `rgba(${palette.rgbSoft}, 0.26)`;
          ctx.beginPath();
          ctx.roundRect(x, peakY, barWidth, 2, 1);
          ctx.fill();
        }
      }

      // When muted or paused, stop looping once bars settle completely flat to save CPU/battery
      if (isAudible || stillAnimatingDown) {
        rafId = window.requestAnimationFrame(drawFrame);
      } else {
        rafId = 0;
      }
    };

    rafId = window.requestAnimationFrame(drawFrame);
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [engine, isPlaying, isAudible, volume, bpm, trackId, genre]);

  return (
    <canvas
      ref={canvasRef}
      data-testid="spectrum-visualizer"
      aria-label={
        muted || volume <= 0.001
          ? 'Visualizador de espectro silenciado'
          : 'Visualizador de espectro de audio'
      }
      className="h-[96px] w-full max-w-[440px] rounded-xl bg-[#0A0713]/75 px-3 py-2 border border-[#352759] shadow-inner shadow-black/40"
    />
  );
}
