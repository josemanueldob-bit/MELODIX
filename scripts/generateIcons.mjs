/*
 * SPDX-License-Identifier: GPL-3.0-or-later
 * Copyright (C) 2026 Colaboradores de MeloDix
 *
 * Renders the exact architectural M emblem from DesktopStartupSplash.tsx
 * onto a sleek, studio-lit gunmetal gray background for all mobile/desktop icons.
 */

import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

// CRC32 table for valid PNG chunks
const CRC_TABLE = new Uint32Array(256);
for (let i = 0; i < 256; i += 1) {
  let c = i;
  for (let k = 0; k < 8; k += 1) {
    c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
  }
  CRC_TABLE[i] = c >>> 0;
}

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function encodePNG(width, height, rgba) {
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y += 1) {
    const rowStart = y * (width * 4 + 1);
    raw[rowStart] = 0; // filter None
    rgba.copy(raw, rowStart + 1, y * width * 4, (y + 1) * width * 4);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const idat = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([sig, pngChunk('IHDR', ihdr), pngChunk('IDAT', idat), pngChunk('IEND', Buffer.alloc(0))]);
}

function clamp01(v) {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function hex(str) {
  const v = parseInt(str.slice(1), 16);
  return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
}

function sampleStops(stops, t) {
  const ct = clamp01(t);
  for (let i = 0; i < stops.length - 1; i += 1) {
    const a = stops[i];
    const b = stops[i + 1];
    if (ct >= a.t && ct <= b.t) {
      const u = (ct - a.t) / (b.t - a.t || 1);
      return [
        lerp(a.c[0], b.c[0], u),
        lerp(a.c[1], b.c[1], u),
        lerp(a.c[2], b.c[2], u),
      ];
    }
  }
  return stops[stops.length - 1].c;
}

function linearGradient(x, y, x0, y0, x1, y1, stops) {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const lenSq = dx * dx + dy * dy || 1;
  const t = ((x - x0) * dx + (y - y0) * dy) / lenSq;
  return sampleStops(stops, t);
}

// Point in polygon (ray casting)
function pointInPoly(px, py, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i][0];
    const yi = poly[i][1];
    const xj = poly[j][0];
    const yj = poly[j][1];
    const intersect = (yi > py) !== (yj > py) && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

// Signed/unsigned distance to polygon edge (for smooth crisp shadow & rim)
function distToSegment(px, py, x1, y1, x2, y2) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const l2 = dx * dx + dy * dy;
  if (l2 === 0) return Math.hypot(px - x1, py - y1);
  let t = ((px - x1) * dx + (py - y1) * dy) / l2;
  t = clamp01(t);
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

function distToPoly(px, py, poly) {
  let minD = Infinity;
  for (let i = 0; i < poly.length; i += 1) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    const d = distToSegment(px, py, a[0], a[1], b[0], b[1]);
    if (d < minD) minD = d;
  }
  return minD;
}

// Exact vector paths from DesktopStartupSplash.tsx (viewBox 0 0 240 200)
const M_BODY = [
  [16, 178],
  [42, 22],
  [120, 96],
  [198, 22],
  [224, 178],
  [190, 178],
  [174, 84],
  [120, 138],
  [66, 84],
  [50, 178],
];

const M_LEFT_FACET = [
  [42, 22],
  [66, 84],
  [50, 178],
  [16, 178],
];

const M_RIGHT_FACET = [
  [198, 22],
  [174, 84],
  [190, 178],
  [224, 178],
];

const M_UPPER_BEVEL = [
  [42, 22],
  [120, 96],
  [198, 22],
  [195, 31],
  [120, 102],
  [45, 31],
];

const UNIFIED_BODY_STOPS = [
  { t: 0.0, c: hex('#FFFFFF') },
  { t: 0.22, c: hex('#E9D5FF') },
  { t: 0.56, c: hex('#9333EA') },
  { t: 1.0, c: hex('#4C1D95') },
];

const FACET_SHADOW_STOPS = [
  { t: 0.0, c: hex('#3B0764') },
  { t: 0.55, c: hex('#7E22CE') },
  { t: 1.0, c: hex('#D8B4FE') },
];

function compositeOver(dstR, dstG, dstB, srcR, srcG, srcB, alpha) {
  const a = clamp01(alpha);
  return [
    dstR * (1 - a) + srcR * a,
    dstG * (1 - a) + srcG * a,
    dstB * (1 - a) + srcB * a,
  ];
}

// Fast deterministic hash for ultra-fine anti-banding grain
function grain(x, y) {
  const s = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453;
  return (s - Math.floor(s)) - 0.5;
}

function renderIcon(size, mWidthFraction) {
  const rgba = Buffer.alloc(size * size * 4);
  const scale = (size * mWidthFraction) / 208; // M outer width = 224 - 16 = 208
  const offsetX = size * 0.5 - 120 * scale;
  const offsetY = size * 0.505 - 100 * scale; // slight optical balance

  const ss = 3; // 3x3 supersampling for razor-sharp edges
  const invSS = 1 / ss;
  const invSamples = 1 / (ss * ss);

  // Precompute gray backdrop per pixel (smooth, no need to supersample noise)
  for (let y = 0; y < size; y += 1) {
    const ny = y / size;
    for (let x = 0; x < size; x += 1) {
      const nx = x / size;

      // 1. Sleek studio gunmetal-graphite gray radial gradient
      const dxCenter = nx - 0.5;
      const dyCenter = ny - 0.44;
      const dCenter = Math.hypot(dxCenter, dyCenter);
      const tBg = clamp01(dCenter / 0.78);

      // Rich sculpted slate gray: bright satin graphite center -> deep titanium corners
      let r = lerp(110, 34, Math.pow(tBg, 1.15));
      let g = lerp(114, 37, Math.pow(tBg, 1.15));
      let b = lerp(124, 44, Math.pow(tBg, 1.15));

      // Overhead soft studio key light bloom
      const dKey = Math.hypot(nx - 0.5, (ny - 0.16) * 1.15);
      const keyBoost = Math.pow(clamp01(1 - dKey / 0.62), 2.2) * 32;
      r += keyBoost * 0.96;
      g += keyBoost * 0.97;
      b += keyBoost * 1.03;

      // Soft diagonal brushed satin sheen across the gray plate
      const diagCoord = nx * 0.74 + ny * 0.67;
      const sheenBand = Math.exp(-Math.pow((diagCoord - 0.52) / 0.16, 2));
      r += sheenBand * 16;
      g += sheenBand * 16;
      b += sheenBand * 18;

      // Subtle lower horizon floor reflection (grounding feel)
      const floorDist = Math.abs(ny - 0.86);
      const floorGlow = Math.exp(-Math.pow(floorDist / 0.22, 2)) * Math.exp(-Math.pow((nx - 0.5) / 0.36, 2));
      r += floorGlow * 10;
      g += floorGlow * 9;
      b += floorGlow * 14;

      // Ultra-delicate concentric harmonic studio rings (echoing splash pulse rings)
      const dRing = Math.hypot(nx - 0.5, ny - 0.5);
      const r1 = Math.exp(-Math.pow((dRing - 0.335) / 0.0022, 2)) * 0.11;
      const r2 = Math.exp(-Math.pow((dRing - 0.415) / 0.0022, 2)) * 0.06;
      const ringAlpha = r1 + r2;
      if (ringAlpha > 0.001) {
        [r, g, b] = compositeOver(r, g, b, 232, 224, 248, ringAlpha);
      }

      // Soft ambient violet bounce halo tucked behind the M
      const dHalo = Math.hypot((nx - 0.5) * 0.92, (ny - 0.505) * 1.08);
      const halo = Math.pow(clamp01(1 - dHalo / 0.46), 2.3) * 0.28;
      [r, g, b] = compositeOver(r, g, b, 147, 51, 234, halo);

      // Grounded soft shadow beneath M (two-stage analytical distance shadow)
      const svx = (x - offsetX) / scale;
      const svy = (y - offsetY - size * 0.022) / scale;
      const insideShadow = pointInPoly(svx, svy, M_BODY);
      const shadowDist = distToPoly(svx, svy, M_BODY);
      if (insideShadow) {
        [r, g, b] = compositeOver(r, g, b, 14, 10, 24, 0.48);
      } else if (shadowDist < 28) {
        const sAlpha = Math.pow(clamp01(1 - shadowDist / 28), 2.15) * 0.42;
        [r, g, b] = compositeOver(r, g, b, 14, 10, 24, sAlpha);
      }

      // Tight contact floor shadow ellipses beneath both feet + subtle center ambient bridge
      const dFootL = Math.hypot((nx - (0.5 - 87 * (scale / size))) / 0.14, (ny - (0.505 + 81 * (scale / size))) / 0.032);
      const dFootR = Math.hypot((nx - (0.5 + 87 * (scale / size))) / 0.14, (ny - (0.505 + 81 * (scale / size))) / 0.032);
      const dFloorBridge = Math.hypot((nx - 0.5) / 0.31, (ny - (0.505 + 82 * (scale / size))) / 0.048);
      if (dFootL < 1) {
        [r, g, b] = compositeOver(r, g, b, 12, 9, 22, Math.pow(1 - dFootL, 2.0) * 0.34);
      }
      if (dFootR < 1) {
        [r, g, b] = compositeOver(r, g, b, 12, 9, 22, Math.pow(1 - dFootR, 2.0) * 0.34);
      }
      if (dFloorBridge < 1) {
        [r, g, b] = compositeOver(r, g, b, 12, 9, 22, Math.pow(1 - dFloorBridge, 2.2) * 0.18);
      }

      // Subtle anti-banding brushed micro-grain
      const micro = grain(x, y) * 2.2;
      r += micro;
      g += micro;
      b += micro;

      // 2. Supersampled exact vector M emblem rendering
      let mR = 0;
      let mG = 0;
      let mB = 0;
      let mA = 0;

      // Quick bounding box check (viewBox M: x in [14, 226], y in [20, 180])
      const minPxX = 14 * scale + offsetX - 2;
      const maxPxX = 226 * scale + offsetX + 2;
      const minPxY = 20 * scale + offsetY - 2;
      const maxPxY = 180 * scale + offsetY + 2;

      if (x >= minPxX && x <= maxPxX && y >= minPxY && y <= maxPxY) {
        for (let sy = 0; sy < ss; sy += 1) {
          const py = y + (sy + 0.5) * invSS - 0.5;
          const vy = (py - offsetY) / scale;
          for (let sx = 0; sx < ss; sx += 1) {
            const px = x + (sx + 0.5) * invSS - 0.5;
            const vx = (px - offsetX) / scale;

            if (!pointInPoly(vx, vy, M_BODY)) continue;

            // Base mUnifiedBody linear gradient (x1=10%->90%, y1=0%->100% of viewBox 240x200)
            let [sr, sg, sb] = linearGradient(vx, vy, 24, 0, 216, 200, UNIFIED_BODY_STOPS);

            // Left sculpted facet shadow (0.72 opacity)
            if (pointInPoly(vx, vy, M_LEFT_FACET)) {
              const [fr, fg, fb] = linearGradient(vx, vy, 0, 200, 240, 0, FACET_SHADOW_STOPS);
              [sr, sg, sb] = compositeOver(sr, sg, sb, fr, fg, fb, 0.72);
            }

            // Right sculpted facet shadow (0.58 opacity)
            if (pointInPoly(vx, vy, M_RIGHT_FACET)) {
              const [fr, fg, fb] = linearGradient(vx, vy, 0, 200, 240, 0, FACET_SHADOW_STOPS);
              [sr, sg, sb] = compositeOver(sr, sg, sb, fr, fg, fb, 0.58);
            }

            // Crisp diagonal specular sheen sweeping smoothly across the M
            const sheenPos = vx * 0.78 + vy * 0.42 - 118;
            const sheen = Math.exp(-Math.pow(sheenPos / 26, 2)) * 0.42;
            [sr, sg, sb] = compositeOver(sr, sg, sb, 255, 255, 255, sheen);

            // Exact upper bevel highlight (0.68 opacity)
            if (pointInPoly(vx, vy, M_UPPER_BEVEL)) {
              [sr, sg, sb] = compositeOver(sr, sg, sb, 255, 255, 255, 0.68);
            }

            // Smooth inner razor rim highlight near outer edge (no step seam)
            const edgeDist = distToPoly(vx, vy, M_BODY);
            if (edgeDist < 2.2) {
              const verticalFade = lerp(0.58, 0.24, clamp01((vy - 22) / 156));
              const rimStrength = (1 - edgeDist / 2.2) * verticalFade;
              [sr, sg, sb] = compositeOver(sr, sg, sb, 248, 238, 255, rimStrength);
            }

            mR += sr;
            mG += sg;
            mB += sb;
            mA += 1;
          }
        }
      }

      if (mA > 0) {
        const cov = mA * invSamples;
        const avgR = mR / mA;
        const avgG = mG / mA;
        const avgB = mB / mA;
        [r, g, b] = compositeOver(r, g, b, avgR, avgG, avgB, cov);
      }

      const idx = (y * size + x) * 4;
      rgba[idx] = Math.round(Math.max(0, Math.min(255, r)));
      rgba[idx + 1] = Math.round(Math.max(0, Math.min(255, g)));
      rgba[idx + 2] = Math.round(Math.max(0, Math.min(255, b)));
      rgba[idx + 3] = 255;
    }
  }

  return rgba;
}

function downsample(src, srcSize, dstSize) {
  const dst = Buffer.alloc(dstSize * dstSize * 4);
  const ratio = srcSize / dstSize;
  for (let y = 0; y < dstSize; y += 1) {
    const sy0 = y * ratio;
    const sy1 = (y + 1) * ratio;
    for (let x = 0; x < dstSize; x += 1) {
      const sx0 = x * ratio;
      const sx1 = (x + 1) * ratio;
      let r = 0;
      let g = 0;
      let b = 0;
      let wSum = 0;
      for (let iy = Math.floor(sy0); iy < Math.min(srcSize, Math.ceil(sy1)); iy += 1) {
        const wy = Math.min(sy1, iy + 1) - Math.max(sy0, iy);
        for (let ix = Math.floor(sx0); ix < Math.min(srcSize, Math.ceil(sx1)); ix += 1) {
          const wx = Math.min(sx1, ix + 1) - Math.max(sx0, ix);
          const w = wx * wy;
          const sIdx = (iy * srcSize + ix) * 4;
          r += src[sIdx] * w;
          g += src[sIdx + 1] * w;
          b += src[sIdx + 2] * w;
          wSum += w;
        }
      }
      const dIdx = (y * dstSize + x) * 4;
      dst[dIdx] = Math.round(r / wSum);
      dst[dIdx + 1] = Math.round(g / wSum);
      dst[dIdx + 2] = Math.round(b / wSum);
      dst[dIdx + 3] = 255;
    }
  }
  return dst;
}

const outDir = path.resolve(process.cwd(), 'public');
fs.mkdirSync(outDir, { recursive: true });

// Standard icon (bold M ~68% width)
console.log('Rendering 1024x1024 master...');
const master = renderIcon(1024, 0.68);
fs.writeFileSync(path.join(outDir, 'pwa-512x512.png'), encodePNG(512, 512, downsample(master, 1024, 512)));
fs.writeFileSync(path.join(outDir, 'pwa-192x192.png'), encodePNG(192, 192, downsample(master, 1024, 192)));
fs.writeFileSync(path.join(outDir, 'apple-touch-icon.png'), encodePNG(180, 180, downsample(master, 1024, 180)));

// Maskable icon (M ~54% width so adaptive Android circle/squircle never clips)
console.log('Rendering 512x512 maskable icon...');
const maskable = renderIcon(1024, 0.54);
fs.writeFileSync(path.join(outDir, 'pwa-maskable-512x512.png'), encodePNG(512, 512, downsample(maskable, 1024, 512)));

// Matching crisp vector favicon SVG
const iconSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512">
  <defs>
    <radialGradient id="bgBase" cx="50%" cy="44%" r="74%">
      <stop offset="0%" stop-color="#6E727C" />
      <stop offset="52%" stop-color="#40444F" />
      <stop offset="100%" stop-color="#22252C" />
    </radialGradient>
    <radialGradient id="bgKey" cx="50%" cy="16%" r="58%">
      <stop offset="0%" stop-color="rgba(255,255,255,0.16)" />
      <stop offset="100%" stop-color="rgba(255,255,255,0)" />
    </radialGradient>
    <radialGradient id="violetHalo" cx="50%" cy="51%" r="46%">
      <stop offset="0%" stop-color="rgba(147,51,234,0.34)" />
      <stop offset="100%" stop-color="rgba(147,51,234,0)" />
    </radialGradient>
    <linearGradient id="mUnifiedBody" x1="10%" y1="0%" x2="90%" y2="100%">
      <stop offset="0%" stop-color="#FFFFFF" />
      <stop offset="22%" stop-color="#E9D5FF" />
      <stop offset="56%" stop-color="#9333EA" />
      <stop offset="100%" stop-color="#4C1D95" />
    </linearGradient>
    <linearGradient id="mFacetShadow" x1="0%" y1="100%" x2="100%" y2="0%">
      <stop offset="0%" stop-color="#3B0764" />
      <stop offset="55%" stop-color="#7E22CE" />
      <stop offset="100%" stop-color="#D8B4FE" />
    </linearGradient>
    <linearGradient id="mSheen" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="rgba(255,255,255,0)" />
      <stop offset="46%" stop-color="rgba(255,255,255,0.36)" />
      <stop offset="54%" stop-color="rgba(255,255,255,0.44)" />
      <stop offset="100%" stop-color="rgba(255,255,255,0)" />
    </linearGradient>
    <filter id="dropShadow" x="-20%" y="-20%" width="140%" height="140%">
      <feDropShadow dx="0" dy="11" stdDeviation="14" flood-color="#0E0A18" flood-opacity="0.52" />
    </filter>
    <clipPath id="mClip">
      <path d="M16 178 L42 22 L120 96 L198 22 L224 178 L190 178 L174 84 L120 138 L66 84 L50 178 Z" />
    </clipPath>
  </defs>
  <rect width="512" height="512" fill="url(#bgBase)" />
  <rect width="512" height="512" fill="url(#bgKey)" />
  <circle cx="256" cy="256" r="172" fill="none" stroke="rgba(232,224,248,0.11)" stroke-width="1.5" />
  <circle cx="256" cy="256" r="212" fill="none" stroke="rgba(232,224,248,0.06)" stroke-width="1.2" />
  <rect width="512" height="512" fill="url(#violetHalo)" />
  <g transform="translate(55, 91) scale(1.675)" filter="url(#dropShadow)">
    <path d="M16 178 L42 22 L120 96 L198 22 L224 178 L190 178 L174 84 L120 138 L66 84 L50 178 Z" fill="url(#mUnifiedBody)" />
    <path d="M42 22 L66 84 L50 178 L16 178 Z" fill="url(#mFacetShadow)" opacity="0.72" />
    <path d="M198 22 L174 84 L190 178 L224 178 Z" fill="url(#mFacetShadow)" opacity="0.58" />
    <g clip-path="url(#mClip)">
      <rect x="65" y="10" width="90" height="190" transform="skewX(-24)" fill="url(#mSheen)" />
    </g>
    <path d="M42 22 L120 96 L198 22 L195 31 L120 102 L45 31 Z" fill="#FFFFFF" opacity="0.68" />
  </g>
</svg>
`;
fs.writeFileSync(path.join(outDir, 'icon.svg'), iconSvg, 'utf8');

console.log('Done! Generated pwa-512x512.png, pwa-192x192.png, apple-touch-icon.png, pwa-maskable-512x512.png, icon.svg');
