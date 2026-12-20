/*
 * SPDX-License-Identifier: GPL-3.0-or-later
 * Copyright (C) 2026 Colaboradores de MeloDix
 */

import { isCapacitorNative } from '../services/platform';

export interface AdaptiveRgb {
  r: number;
  g: number;
  b: number;
}

export const DEFAULT_LYRICS_RGB: AdaptiveRgb = { r: 78, g: 28, b: 146 };
const DEFAULT_MELODIX_RGB: AdaptiveRgb = { r: 62, g: 24, b: 108 };
const colorCache = new Map<string, AdaptiveRgb>();

export function getCachedDominantColor(imageUrl: string | undefined): AdaptiveRgb | null {
  if (!imageUrl) return null;
  return colorCache.get(imageUrl) ?? null;
}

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
export interface AdaptivePalette {
  primary: AdaptiveRgb;
  secondary: AdaptiveRgb;
  accent: AdaptiveRgb;
  soft: AdaptiveRgb;
}

export const DEFAULT_GLASS_PALETTE: AdaptivePalette = {
  primary: { r: 109, g: 40, b: 217 },
  secondary: { r: 56, g: 189, b: 248 },
  accent: { r: 167, g: 139, b: 250 },
  soft: { r: 233, g: 213, b: 255 },
};

const paletteCache = new Map<string, AdaptivePalette>();

export function getCachedAdaptivePalette(imageUrl: string | undefined): AdaptivePalette | null {
  if (!imageUrl) return null;
  return paletteCache.get(imageUrl) ?? null;
}

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h = 0;
  if (max === rn) h = (gn - bn) / d + (gn < bn ? 6 : 0);
  else if (max === gn) h = (bn - rn) / d + 2;
  else h = (rn - gn) / d + 4;
  return [(h / 6) * 360, s, l];
}

function hslToRgb(h: number, s: number, l: number): AdaptiveRgb {
  const hn = ((h % 360) + 360) % 360 / 360;
  if (s === 0) {
    const v = clampChannel(l * 255, 0, 255);
    return { r: v, g: v, b: v };
  }
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  const hue2rgb = (t: number) => {
    let tt = t;
    if (tt < 0) tt += 1;
    if (tt > 1) tt -= 1;
    if (tt < 1 / 6) return p + (q - p) * 6 * tt;
    if (tt < 1 / 2) return q;
    if (tt < 2 / 3) return p + (q - p) * (2 / 3 - tt) * 6;
    return p;
  };
  return {
    r: clampChannel(hue2rgb(hn + 1 / 3) * 255, 0, 255),
    g: clampChannel(hue2rgb(hn) * 255, 0, 255),
    b: clampChannel(hue2rgb(hn - 1 / 3) * 255, 0, 255),
  };
}

function hueDistance(a: number, b: number): number {
  const diff = Math.abs(a - b) % 360;
  return diff > 180 ? 360 - diff : diff;
}

/**
 * Extracts a two-tone vibrant palette from an album cover URL for the Cristal glass theme.
 * Picks a dominant hue bucket and a distinct secondary hue bucket so the translucent UI
 * reflects the song's real colors while keeping readable text contrast.
 */
export async function extractAdaptivePalette(imageUrl: string | undefined): Promise<AdaptivePalette> {
  if (!imageUrl) return DEFAULT_GLASS_PALETTE;
  const cached = paletteCache.get(imageUrl);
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

    const size = 28;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (!ctx) return DEFAULT_GLASS_PALETTE;

    ctx.drawImage(img, 0, 0, size, size);
    const { data } = ctx.getImageData(0, 0, size, size);

    // 12 hue buckets of 30 degrees each
    const buckets = Array.from({ length: 12 }, () => ({
      weight: 0,
      rSum: 0,
      gSum: 0,
      bSum: 0,
      hue: 0,
    }));

    let fallbackR = 0;
    let fallbackG = 0;
    let fallbackB = 0;
    let fallbackW = 0;

    for (let i = 0; i < data.length; i += 4) {
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];
      const a = data[i + 3];
      if (a < 180) continue;

      const [h, s, l] = rgbToHsl(r, g, b);
      if (l < 0.08 || l > 0.92) continue;

      fallbackR += r;
      fallbackG += g;
      fallbackB += b;
      fallbackW += 1;

      if (s < 0.14) continue;
      const idx = Math.floor(h / 30) % 12;
      const weight = (0.3 + s * 2.6) * (1 - Math.abs(l - 0.52) * 1.1);
      if (weight <= 0) continue;
      buckets[idx].weight += weight;
      buckets[idx].rSum += r * weight;
      buckets[idx].gSum += g * weight;
      buckets[idx].bSum += b * weight;
      buckets[idx].hue = idx * 30 + 15;
    }

    const sorted = buckets
      .filter((b) => b.weight > 0)
      .sort((a, b) => b.weight - a.weight);

    if (sorted.length === 0) {
      if (fallbackW > 0) {
        const avgR = fallbackR / fallbackW;
        const avgG = fallbackG / fallbackW;
        const avgB = fallbackB / fallbackW;
        const [fh, fs] = rgbToHsl(avgR, avgG, avgB);
        const sat = Math.max(0.28, Math.min(0.6, fs));
        const res: AdaptivePalette = {
          primary: hslToRgb(fh, sat, 0.5),
          secondary: hslToRgb(fh + 38, sat * 0.9, 0.56),
          accent: hslToRgb(fh, Math.max(0.45, sat), 0.72),
          soft: hslToRgb(fh, 0.75, 0.9),
        };
        paletteCache.set(imageUrl, res);
        return res;
      }
      paletteCache.set(imageUrl, DEFAULT_GLASS_PALETTE);
      return DEFAULT_GLASS_PALETTE;
    }

    const top = sorted[0];
    const [h1, s1] = rgbToHsl(top.rSum / top.weight, top.gSum / top.weight, top.bSum / top.weight);

    // Choose a distinct second hue bucket (at least ~45deg away if available)
    const distinct = sorted.find((b) => hueDistance(b.hue, top.hue) >= 45);
    let h2: number;
    let s2: number;
    if (distinct && distinct.weight >= top.weight * 0.14) {
      const [dh, ds] = rgbToHsl(
        distinct.rSum / distinct.weight,
        distinct.gSum / distinct.weight,
        distinct.bSum / distinct.weight,
      );
      h2 = dh;
      s2 = ds;
    } else {
      h2 = (h1 + 48) % 360;
      s2 = s1;
    }

    const primarySat = Math.max(0.48, Math.min(0.88, s1 * 1.12));
    const secondarySat = Math.max(0.46, Math.min(0.86, s2 * 1.08));

    const result: AdaptivePalette = {
      primary: hslToRgb(h1, primarySat, 0.52),
      secondary: hslToRgb(h2, secondarySat, 0.56),
      accent: hslToRgb(h1, Math.max(0.55, primarySat), 0.74),
      soft: hslToRgb(h1, Math.min(0.82, Math.max(0.48, primarySat)), 0.91),
    };

    paletteCache.set(imageUrl, result);
    return result;
  } catch {
    return DEFAULT_GLASS_PALETTE;
  }
}
