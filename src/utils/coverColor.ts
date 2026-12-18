/*
 * SPDX-License-Identifier: GPL-3.0-or-later
 * Copyright (C) 2026 Colaboradores de MeloDix
 */

import { isCapacitorNative } from '../services/standaloneApi';

export interface AdaptiveRgb {
  r: number;
  g: number;
  b: number;
}

const DEFAULT_MELODIX_RGB: AdaptiveRgb = { r: 62, g: 24, b: 108 };
const colorCache = new Map<string, AdaptiveRgb>();

function clampChannel(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, Math.round(val)));
}

/**
 * Extracts a rich, dark-friendly dominant color from an album cover URL.
 * Uses the same-origin /api/music/cover proxy for remote HTTPS URLs to avoid canvas tainting.
 */
export async function extractDominantColor(imageUrl: string | undefined): Promise<AdaptiveRgb> {
  if (!imageUrl) return DEFAULT_MELODIX_RGB;
  const cached = colorCache.get(imageUrl);
  if (cached) return cached;

  const isLocal = imageUrl.startsWith('/') && !imageUrl.startsWith('//');
  const fetchSrc =
    isLocal || isCapacitorNative()
      ? imageUrl
      : `/api/music/cover?url=${encodeURIComponent(imageUrl)}`;

  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.crossOrigin = 'anonymous';
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Image load failed'));
      el.src = fetchSrc;
    });

    const size = 24;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (!ctx) return DEFAULT_MELODIX_RGB;

    ctx.drawImage(img, 0, 0, size, size);
    const { data } = ctx.getImageData(0, 0, size, size);

    let rSum = 0;
    let gSum = 0;
    let bSum = 0;
    let weightSum = 0;

    for (let i = 0; i < data.length; i += 4) {
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];
      const a = data[i + 3];
      if (a < 180) continue;

      const max = Math.max(r, g, b);
      const min = Math.min(r, g, b);
      const sat = max === 0 ? 0 : (max - min) / max;
      const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;

      // Skip nearly black or nearly white pixels; prefer rich colorful tones
      if (lum < 0.08 || lum > 0.9) continue;
      const weight = 0.35 + sat * 2.4;
      rSum += r * weight;
      gSum += g * weight;
      bSum += b * weight;
      weightSum += weight;
    }

    if (weightSum <= 0) {
      colorCache.set(imageUrl, DEFAULT_MELODIX_RGB);
      return DEFAULT_MELODIX_RGB;
    }

    let r = rSum / weightSum;
    let g = gSum / weightSum;
    let b = bSum / weightSum;

    // Deepen brightness so white lyrics always maintain strong readable contrast
    const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
    const targetMaxLum = 0.42;
    const targetMinLum = 0.16;
    if (lum > targetMaxLum) {
      const factor = targetMaxLum / lum;
      r *= factor;
      g *= factor;
      b *= factor;
    } else if (lum < targetMinLum && lum > 0.01) {
      const factor = Math.min(2.2, targetMinLum / lum);
      r *= factor;
      g *= factor;
      b *= factor;
    }

    const result: AdaptiveRgb = {
      r: clampChannel(r, 14, 155),
      g: clampChannel(g, 10, 130),
      b: clampChannel(b, 16, 155),
    };
    colorCache.set(imageUrl, result);
    return result;
  } catch {
    return DEFAULT_MELODIX_RGB;
  }
}
