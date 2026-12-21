/*
 * SPDX-License-Identifier: GPL-3.0-or-later
 * Copyright (C) 2026 Colaboradores de MeloDix
 */

import { memo, useEffect, useRef } from 'react';

interface CanvasBackdropProps {
  primary: string;
  secondary: string;
  accent: string;
  isPlaying: boolean;
  reducedMotion?: boolean;
  paused?: boolean;
  getAudioEnergy?: () => number;
  className?: string;
}

interface OrbState {
  phaseX: number;
  phaseY: number;
  speedX: number;
  speedY: number;
  radiusRatio: number;
  colorKey: 'primary' | 'secondary' | 'accent';
  alpha: number;
}

interface ParticleState {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  alpha: number;
  twinklePhase: number;
}

const ORBS: ReadonlyArray<OrbState> = [
  { phaseX: 0.4, phaseY: 1.2, speedX: 0.22, speedY: 0.17, radiusRatio: 0.62, colorKey: 'primary', alpha: 0.42 },
  { phaseX: 2.8, phaseY: 0.6, speedX: 0.18, speedY: 0.24, radiusRatio: 0.56, colorKey: 'secondary', alpha: 0.34 },
  { phaseX: 4.5, phaseY: 3.1, speedX: 0.15, speedY: 0.19, radiusRatio: 0.48, colorKey: 'accent', alpha: 0.24 },
];

function createParticles(): ParticleState[] {
  const arr: ParticleState[] = [];
  for (let i = 0; i < 20; i += 1) {
    arr.push({
      x: Math.random(),
      y: Math.random(),
      vx: (Math.random() - 0.5) * 0.012,
      vy: -0.008 - Math.random() * 0.016,
      size: 1.2 + Math.random() * 2.2,
      alpha: 0.12 + Math.random() * 0.24,
      twinklePhase: Math.random() * Math.PI * 2,
    });
  }
  return arr;
}

function hexToRgba(hex: string, alpha: number): string {
  const cleaned = hex.trim().replace('#', '');
  const full =
    cleaned.length === 3
      ? cleaned
          .split('')
          .map((c) => c + c)
          .join('')
      : cleaned;
  if (!/^[0-9a-fA-F]{6}$/.test(full)) {
    return `rgba(147, 51, 234, ${alpha})`;
  }
  const r = parseInt(full.slice(0, 2), 16);
  const g = parseInt(full.slice(2, 4), 16);
  const b = parseInt(full.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

export const CanvasBackdrop = memo(function CanvasBackdrop({
  primary,
  secondary,
  accent,
  isPlaying,
  reducedMotion = false,
  paused = false,
  getAudioEnergy,
  className = '',
}: CanvasBackdropProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const energyFnRef = useRef(getAudioEnergy);
  const playingRef = useRef(isPlaying);
  const colorsRef = useRef({ primary, secondary, accent });
  const particlesRef = useRef<ParticleState[] | null>(null);
  const timeRef = useRef(0);
  const smoothEnergyRef = useRef(0);
  const hasDrawnRef = useRef(false);

  energyFnRef.current = getAudioEnergy;
  playingRef.current = isPlaying;
  colorsRef.current = { primary, secondary, accent };

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d', { alpha: true });
    if (!ctx) return;

    if (!particlesRef.current) {
      particlesRef.current = createParticles();
    }
    const particles = particlesRef.current;
    let rafId: number | null = null;
    let lastTs = performance.now();

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      // Keep internal resolution low for crisp smooth gradients and minimal GPU cost
      const targetW = Math.max(180, Math.min(480, Math.round(rect.width * 0.45)));
      const targetH = Math.max(180, Math.min(480, Math.round(rect.height * 0.45)));
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
        hasDrawnRef.current = false;
      }
    };

    const drawFrame = (ts: number, drawOnce: boolean) => {
      const dt = Math.min(0.08, Math.max(0, (ts - lastTs) / 1000));
      lastTs = ts;

      const playing = playingRef.current;
      const speedMul = playing ? 1 : 0.25;
      if (!drawOnce) {
        timeRef.current += dt * speedMul;
      }
      const time = timeRef.current;

      const rawEnergy = playing ? (energyFnRef.current?.() ?? 0) : 0;
      const syntheticPulse = playing ? 0.14 + Math.sin(time * 2.1) * 0.08 + Math.sin(time * 3.7) * 0.04 : 0;
      const targetEnergy = rawEnergy > 0.01 ? rawEnergy : syntheticPulse;
      smoothEnergyRef.current += (targetEnergy - smoothEnergyRef.current) * 0.08;
      const smoothEnergy = smoothEnergyRef.current;

      const w = canvas.width;
      const h = canvas.height;
      const minSide = Math.min(w, h);
      const { primary: c1, secondary: c2, accent: c3 } = colorsRef.current;
      const paletteMap = { primary: c1, secondary: c2, accent: c3 };

      ctx.clearRect(0, 0, w, h);

      ctx.globalCompositeOperation = 'screen';
      for (const orb of ORBS) {
        const cx = w * (0.5 + Math.sin(time * orb.speedX + orb.phaseX) * 0.28);
        const cy = h * (0.5 + Math.cos(time * orb.speedY + orb.phaseY) * 0.26);
        const radius = minSide * orb.radiusRatio * (1 + smoothEnergy * 0.18);
        const alpha = Math.min(0.62, orb.alpha + smoothEnergy * 0.16);
        const grad = ctx.createRadialGradient(cx, cy, 0, cx, cy, radius);
        grad.addColorStop(0, hexToRgba(paletteMap[orb.colorKey], alpha));
        grad.addColorStop(0.55, hexToRgba(paletteMap[orb.colorKey], alpha * 0.35));
        grad.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, w, h);
      }

      ctx.globalCompositeOperation = 'source-over';
      for (const p of particles) {
        if (!drawOnce) {
          p.x += p.vx * dt * speedMul;
          p.y += p.vy * dt * (speedMul + smoothEnergy * 0.5);
          if (p.y < -0.05) {
            p.y = 1.05;
            p.x = Math.random();
          }
          if (p.x < -0.05) p.x = 1.05;
          if (p.x > 1.05) p.x = -0.05;
        }
        const twinkle = 0.65 + 0.35 * Math.sin(time * 1.8 + p.twinklePhase);
        const a = p.alpha * twinkle * (playing ? 1 + smoothEnergy * 0.5 : 0.45);
        ctx.fillStyle = `rgba(245, 243, 255, ${Math.min(0.55, a)})`;
        ctx.beginPath();
        ctx.arc(p.x * w, p.y * h, p.size * (0.85 + smoothEnergy * 0.4), 0, Math.PI * 2);
        ctx.fill();
      }
      hasDrawnRef.current = true;
    };

    resize();
    if (!hasDrawnRef.current || reducedMotion) {
      drawFrame(performance.now(), true);
    }

    if (reducedMotion || paused) return;

    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(resize) : null;
    ro?.observe(canvas);

    const loop = (ts: number) => {
      if (document.hidden || document.body.dataset.melodixSheetMoving === '1') {
        rafId = requestAnimationFrame(loop);
        return;
      }
      drawFrame(ts, false);
      rafId = requestAnimationFrame(loop);
    };
    rafId = requestAnimationFrame(loop);

    return () => {
      if (rafId !== null) cancelAnimationFrame(rafId);
      ro?.disconnect();
    };
  }, [reducedMotion, paused]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className={`pointer-events-none select-none ${className}`}
    />
  );
});
