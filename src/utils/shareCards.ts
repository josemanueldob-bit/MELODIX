/*
 * SPDX-License-Identifier: GPL-3.0-or-later
 * Copyright (C) 2026 Colaboradores de MeloDix
 */

import { isCapacitorNative } from '../services/platform';
import type { Track } from '../types/music';
import type { WrappedSummary } from './wrappedStats';

export type ShareCardKind = 'track' | 'artist' | 'wrapped';
export type ShareCardFormat = 'story' | 'post';

const FALLBACK_ART = '/pwa-512x512.png';
const GENRE_COLORS = ['#C084FC', '#F472B6', '#38BDF8', '#FFD98A', '#6EE7B7'];

function resolveCoverUrl(rawUrl?: string): string {
  if (!rawUrl) return FALLBACK_ART;
  if (rawUrl.startsWith('/') || rawUrl.startsWith('data:') || rawUrl.startsWith('blob:') || isCapacitorNative()) {
    return rawUrl;
  }
  return `/api/music/cover?url=${encodeURIComponent(rawUrl)}`;
}

function loadCanvasImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.referrerPolicy = 'no-referrer';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

function truncateText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  const clean = (text || '').trim();
  if (!clean || ctx.measureText(clean).width <= maxWidth) return clean;
  let out = clean;
  while (out.length > 1 && ctx.measureText(`${out}…`).width > maxWidth) {
    out = out.slice(0, -1);
  }
  return `${out.trim()}…`;
}

function formatSec(sec: number): string {
  const safe = Math.max(0, Math.round(sec || 0));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

function paintCardBackground(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  primaryGlow: string,
  secondaryGlow: string,
): void {
  const bg = ctx.createLinearGradient(0, 0, w * 0.8, h);
  bg.addColorStop(0, '#271250');
  bg.addColorStop(0.48, '#130926');
  bg.addColorStop(1, '#06030E');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  const glowA = ctx.createRadialGradient(w * 0.22, h * 0.16, 40, w * 0.22, h * 0.16, w * 0.62);
  glowA.addColorStop(0, primaryGlow);
  glowA.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = glowA;
  ctx.fillRect(0, 0, w, h * 0.72);

  const glowB = ctx.createRadialGradient(w * 0.84, h * 0.82, 30, w * 0.84, h * 0.82, w * 0.56);
  glowB.addColorStop(0, secondaryGlow);
  glowB.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = glowB;
  ctx.fillRect(0, h * 0.35, w, h * 0.65);

  ctx.strokeStyle = 'rgba(216, 180, 254, 0.24)';
  ctx.lineWidth = 2;
  drawRoundedRect(ctx, 44, 44, w - 88, h - 88, 42);
  ctx.stroke();
}

export interface ShareCardParams {
  kind: ShareCardKind;
  format: ShareCardFormat;
  userName?: string | null;
  track?: Track | null;
  summary?: WrappedSummary | null;
}

export async function generateShareCardBlob(params: ShareCardParams): Promise<Blob | null> {
  const { kind, format, userName, track, summary } = params;
  const w = 1080;
  const h = format === 'story' ? 1920 : 1350;
  const isStory = format === 'story';

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  if (kind === 'track' && track) {
    paintCardBackground(ctx, w, h, 'rgba(168, 85, 247, 0.44)', 'rgba(244, 114, 182, 0.30)');
    const coverImg =
      (await loadCanvasImage(resolveCoverUrl(track.coverUrl))) ?? (await loadCanvasImage(FALLBACK_ART));

    // Blurred ambient cover glow behind artwork
    if (coverImg) {
      ctx.save();
      ctx.globalAlpha = 0.22;
      ctx.drawImage(coverImg, -120, isStory ? 180 : 40, w + 240, w + 240);
      ctx.restore();
    }

    // Header
    ctx.fillStyle = '#E9D5FF';
    ctx.font = '700 24px "Outfit", sans-serif';
    ctx.fillText('MELODIX · EN BUCLE', 92, isStory ? 132 : 114);
    if (userName) {
      ctx.textAlign = 'right';
      ctx.fillStyle = '#FFD98A';
      ctx.font = '600 22px "Plus Jakarta Sans", sans-serif';
      ctx.fillText(truncateText(ctx, userName, 320), w - 92, isStory ? 132 : 114);
      ctx.textAlign = 'left';
    }

    // Artwork
    const artSize = isStory ? 720 : 540;
    const artX = (w - artSize) / 2;
    const artY = isStory ? 300 : 178;

    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.65)';
    ctx.shadowBlur = 54;
    ctx.shadowOffsetY = 24;
    drawRoundedRect(ctx, artX, artY, artSize, artSize, 42);
    ctx.fillStyle = '#1E1138';
    ctx.fill();
    ctx.restore();

    ctx.save();
    drawRoundedRect(ctx, artX, artY, artSize, artSize, 42);
    ctx.clip();
    if (coverImg) {
      ctx.drawImage(coverImg, artX, artY, artSize, artSize);
    } else {
      ctx.fillStyle = '#2A184A';
      ctx.fillRect(artX, artY, artSize, artSize);
    }
    ctx.restore();

    ctx.strokeStyle = 'rgba(255,255,255,0.22)';
    ctx.lineWidth = 2;
    drawRoundedRect(ctx, artX, artY, artSize, artSize, 42);
    ctx.stroke();

    // Title & Artist
    const textTop = artY + artSize + (isStory ? 110 : 78);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#C084FC';
    ctx.font = '600 24px "Plus Jakarta Sans", sans-serif';
    ctx.fillText((track.genre || 'Música').toUpperCase(), w / 2, textTop);

    ctx.fillStyle = '#FFFFFF';
    ctx.font = `700 ${isStory ? 66 : 54}px "Outfit", sans-serif`;
    ctx.fillText(truncateText(ctx, track.title, 860), w / 2, textTop + (isStory ? 84 : 68));

    ctx.fillStyle = '#E9D5FF';
    ctx.font = `600 ${isStory ? 38 : 32}px "Plus Jakarta Sans", sans-serif`;
    ctx.fillText(truncateText(ctx, track.artist, 820), w / 2, textTop + (isStory ? 142 : 118));

    if (track.album) {
      ctx.fillStyle = '#A79EC4';
      ctx.font = '500 24px "Plus Jakarta Sans", sans-serif';
      ctx.fillText(truncateText(ctx, track.album, 780), w / 2, textTop + (isStory ? 192 : 162));
    }

    // Minimalist audio waveform progress bar
    const barW = 760;
    const barX = (w - barW) / 2;
    const barY = textTop + (isStory ? 286 : 226);
    ctx.fillStyle = 'rgba(255,255,255,0.16)';
    drawRoundedRect(ctx, barX, barY, barW, 10, 5);
    ctx.fill();
    const prog = ctx.createLinearGradient(barX, 0, barX + barW * 0.62, 0);
    prog.addColorStop(0, '#C084FC');
    prog.addColorStop(1, '#F472B6');
    ctx.fillStyle = prog;
    drawRoundedRect(ctx, barX, barY, barW * 0.62, 10, 5);
    ctx.fill();

    ctx.fillStyle = '#A79EC4';
    ctx.font = '500 22px "JetBrains Mono", monospace';
    ctx.textAlign = 'left';
    ctx.fillText('1:24', barX, barY + 42);
    ctx.textAlign = 'right';
    ctx.fillText(formatSec(track.durationSec || 210), barX + barW, barY + 42);

    ctx.textAlign = 'center';
    ctx.fillStyle = '#9E91BF';
    ctx.font = '500 22px "JetBrains Mono", monospace';
    ctx.fillText('Escuchando en MeloDix · Música libre', w / 2, h - 98);
    ctx.textAlign = 'left';
  } else if (kind === 'artist' && summary && summary.topArtists[0]) {
    const artist = summary.topArtists[0];
    const artistTracks = summary.topTracks.filter((t) =>
      t.artist.toLowerCase().includes(artist.name.toLowerCase()),
    );
    const featuredCover = artist.coverUrl || artistTracks[0]?.coverUrl || summary.topTracks[0]?.coverUrl;

    paintCardBackground(ctx, w, h, 'rgba(56, 189, 248, 0.34)', 'rgba(168, 85, 247, 0.42)');
    const img =
      (await loadCanvasImage(resolveCoverUrl(featuredCover))) ?? (await loadCanvasImage(FALLBACK_ART));

    ctx.fillStyle = '#BAE6FD';
    ctx.font = '700 24px "Outfit", sans-serif';
    ctx.fillText(`MELODIX · ARTISTA #1 (${summary.year})`, 92, isStory ? 132 : 114);
    if (userName) {
      ctx.textAlign = 'right';
      ctx.fillStyle = '#FFD98A';
      ctx.font = '600 22px "Plus Jakarta Sans", sans-serif';
      ctx.fillText(truncateText(ctx, userName, 320), w - 92, isStory ? 132 : 114);
      ctx.textAlign = 'left';
    }

    // Circular spotlight portrait
    const radius = isStory ? 265 : 205;
    const cx = w / 2;
    const cy = isStory ? 540 : 415;

    const ring = ctx.createRadialGradient(cx, cy, radius * 0.85, cx, cy, radius + 34);
    ring.addColorStop(0, 'rgba(192,132,252,0.75)');
    ring.addColorStop(1, 'rgba(192,132,252,0)');
    ctx.fillStyle = ring;
    ctx.beginPath();
    ctx.arc(cx, cy, radius + 34, 0, Math.PI * 2);
    ctx.fill();

    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
    ctx.clip();
    if (img) {
      ctx.drawImage(img, cx - radius, cy - radius, radius * 2, radius * 2);
    } else {
      ctx.fillStyle = '#241744';
      ctx.fillRect(cx - radius, cy - radius, radius * 2, radius * 2);
    }
    ctx.restore();

    ctx.strokeStyle = 'rgba(255,255,255,0.45)';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
    ctx.stroke();

    const textY = cy + radius + (isStory ? 110 : 86);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#FFD98A';
    ctx.font = '700 26px "JetBrains Mono", monospace';
    ctx.fillText('MI ARTISTA MÁS ESCUCHADO', w / 2, textY);

    ctx.fillStyle = '#FFFFFF';
    ctx.font = `700 ${isStory ? 74 : 62}px "Outfit", sans-serif`;
    ctx.fillText(truncateText(ctx, artist.name, 880), w / 2, textY + (isStory ? 92 : 76));

    // Stat pills
    const boxY = textY + (isStory ? 160 : 124);
    const boxW = 390;
    const boxH = 132;
    const gap = 36;
    const leftX = (w - boxW * 2 - gap) / 2;

    const stats = [
      { label: 'REPRODUCCIONES', value: `${artist.plays}` },
      { label: 'MINUTOS', value: `${Math.max(1, Math.round(artist.totalSec / 60))}` },
    ];
    stats.forEach((st, idx) => {
      const bx = leftX + idx * (boxW + gap);
      ctx.fillStyle = 'rgba(255,255,255,0.06)';
      drawRoundedRect(ctx, bx, boxY, boxW, boxH, 26);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.14)';
      ctx.lineWidth = 2;
      ctx.stroke();

      ctx.fillStyle = '#A79EC4';
      ctx.font = '600 18px "JetBrains Mono", monospace';
      ctx.fillText(st.label, bx + boxW / 2, boxY + 46);

      ctx.fillStyle = '#FFFFFF';
      ctx.font = '700 50px "Outfit", sans-serif';
      ctx.fillText(st.value, bx + boxW / 2, boxY + 104);
    });

    if (summary.topTracks.length > 0 && isStory) {
      ctx.textAlign = 'left';
      ctx.fillStyle = '#C084FC';
      ctx.font = '700 22px "Plus Jakarta Sans", sans-serif';
      ctx.fillText('TUS TEMAS TOP', 110, boxY + 230);
      summary.topTracks.slice(0, 3).forEach((t, idx) => {
        const ty = boxY + 292 + idx * 66;
        ctx.fillStyle = idx === 0 ? '#FFD98A' : '#A79EC4';
        ctx.font = '700 24px "JetBrains Mono", monospace';
        ctx.fillText(`${idx + 1}`, 110, ty);
        ctx.fillStyle = '#FFFFFF';
        ctx.font = '600 30px "Outfit", sans-serif';
        ctx.fillText(truncateText(ctx, `${t.title} — ${t.artist}`, 800), 156, ty);
      });
    }

    ctx.textAlign = 'center';
    ctx.fillStyle = '#9E91BF';
    ctx.font = '500 22px "JetBrains Mono", monospace';
    ctx.fillText('MeloDix · Tu resumen musical', w / 2, h - 98);
    ctx.textAlign = 'left';
  } else if (summary) {
    // Full Wrapped poster (both 9:16 Story and 4:5 Post)
    paintCardBackground(ctx, w, h, 'rgba(168, 85, 247, 0.38)', 'rgba(255, 122, 89, 0.28)');

    const topPad = isStory ? 132 : 114;
    ctx.fillStyle = '#E9D5FF';
    ctx.font = '700 26px "Outfit", sans-serif';
    ctx.fillText(`MELODIX WRAPPED · ${summary.year}`, 92, topPad);
    if (userName) {
      ctx.textAlign = 'right';
      ctx.fillStyle = '#FFD98A';
      ctx.font = '600 22px "Plus Jakarta Sans", sans-serif';
      ctx.fillText(truncateText(ctx, userName, 320), w - 92, topPad);
      ctx.textAlign = 'left';
    }

    const rawCover = summary.topTracks[0]?.coverUrl;
    const coverImg =
      (await loadCanvasImage(resolveCoverUrl(rawCover))) ?? (await loadCanvasImage(FALLBACK_ART));

    const artSize = isStory ? 410 : 330;
    const artY = isStory ? 210 : 162;
    ctx.save();
    drawRoundedRect(ctx, 92, artY, artSize, artSize, 32);
    ctx.clip();
    if (coverImg) ctx.drawImage(coverImg, 92, artY, artSize, artSize);
    else {
      ctx.fillStyle = '#241744';
      ctx.fillRect(92, artY, artSize, artSize);
    }
    ctx.restore();
    ctx.strokeStyle = 'rgba(233, 213, 255, 0.32)';
    ctx.lineWidth = 2;
    drawRoundedRect(ctx, 92, artY, artSize, artSize, 32);
    ctx.stroke();

    const metaX = 92 + artSize + 44;
    const metaW = w - metaX - 88;
    ctx.fillStyle = '#C084FC';
    ctx.font = '600 22px "Plus Jakarta Sans", sans-serif';
    ctx.fillText('Canción #1 del año', metaX, artY + 66);

    ctx.fillStyle = '#FFFFFF';
    ctx.font = `700 ${isStory ? 52 : 44}px "Outfit", sans-serif`;
    ctx.fillText(truncateText(ctx, summary.topTracks[0]?.title || 'Tu música', metaW), metaX, artY + 132);

    ctx.fillStyle = '#E9D5FF';
    ctx.font = '600 28px "Plus Jakarta Sans", sans-serif';
    ctx.fillText(
      truncateText(
        ctx,
        summary.topTracks[0]?.artist || summary.topArtists[0]?.name || 'MeloDix',
        metaW,
      ),
      metaX,
      artY + 186,
    );

    ctx.fillStyle = '#A79EC4';
    ctx.font = '500 22px "JetBrains Mono", monospace';
    ctx.fillText(`${summary.totalMinutes} min · ${summary.totalPlays} plays`, metaX, artY + 256);

    ctx.fillStyle = '#FFD98A';
    ctx.font = '600 22px "JetBrains Mono", monospace';
    ctx.fillText(truncateText(ctx, summary.archetype.title, metaW), metaX, artY + 298);

    // Genre spectrum bar
    const barY = artY + artSize + (isStory ? 68 : 42);
    if (summary.topGenres.length > 0) {
      const barW = w - 184;
      let cursor = 92;
      ctx.save();
      drawRoundedRect(ctx, 92, barY, barW, 18, 9);
      ctx.clip();
      const sumPct = summary.topGenres.reduce((s, g) => s + g.sharePct, 0) || 100;
      summary.topGenres.forEach((g, idx) => {
        const segW = (g.sharePct / sumPct) * barW;
        ctx.fillStyle = GENRE_COLORS[idx % GENRE_COLORS.length];
        ctx.fillRect(cursor, barY, Math.ceil(segW) + 1, 18);
        cursor += segW;
      });
      ctx.restore();
    }

    // Rankings
    const listY = barY + (isStory ? 96 : 74);
    const rowGap = isStory ? 94 : 74;

    ctx.fillStyle = '#C084FC';
    ctx.font = '700 24px "Plus Jakarta Sans", sans-serif';
    ctx.fillText('TOP ARTISTAS', 92, listY);
    summary.topArtists.slice(0, 5).forEach((artist, i) => {
      const y = listY + 62 + i * rowGap;
      ctx.fillStyle = i === 0 ? '#FFD98A' : '#8B7FA8';
      ctx.font = '700 26px "JetBrains Mono", monospace';
      ctx.fillText(`${i + 1}`, 92, y);
      ctx.fillStyle = '#F5F3FF';
      ctx.font = `600 ${isStory ? 34 : 28}px "Outfit", sans-serif`;
      ctx.fillText(truncateText(ctx, artist.name, 380), 140, y);
    });

    ctx.fillStyle = '#F472B6';
    ctx.font = '700 24px "Plus Jakarta Sans", sans-serif';
    ctx.fillText('TOP CANCIONES', 562, listY);
    summary.topTracks.slice(0, 5).forEach((tr, i) => {
      const y = listY + 62 + i * rowGap;
      ctx.fillStyle = i === 0 ? '#FFD98A' : '#8B7FA8';
      ctx.font = '700 26px "JetBrains Mono", monospace';
      ctx.fillText(`${i + 1}`, 562, y);
      ctx.fillStyle = '#F5F3FF';
      ctx.font = `600 ${isStory ? 34 : 28}px "Outfit", sans-serif`;
      ctx.fillText(truncateText(ctx, tr.title, 380), 610, y);
    });

    // Bottom stats
    const dividerY = isStory ? 1480 : 1084;
    ctx.strokeStyle = 'rgba(255,255,255,0.14)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(92, dividerY);
    ctx.lineTo(w - 92, dividerY);
    ctx.stroke();

    const bottomStats = [
      { label: 'Minutos', value: `${summary.totalMinutes}` },
      { label: 'Género #1', value: summary.topGenres[0]?.name || 'Música' },
      { label: 'Hora pico', value: summary.peakHourLabel },
    ];
    bottomStats.forEach((item, idx) => {
      const x = 92 + idx * 310;
      ctx.fillStyle = '#A79EC4';
      ctx.font = '500 22px "Plus Jakarta Sans", sans-serif';
      ctx.fillText(item.label, x, dividerY + 64);
      ctx.fillStyle = '#FFFFFF';
      ctx.font = `700 ${isStory ? 50 : 42}px "Outfit", sans-serif`;
      ctx.fillText(truncateText(ctx, item.value, 280), x, dividerY + 130);
    });

    ctx.textAlign = 'center';
    ctx.fillStyle = '#9E91BF';
    ctx.font = '500 22px "JetBrains Mono", monospace';
    ctx.fillText('MeloDix · Tu música libre cada diciembre', w / 2, h - 98);
    ctx.textAlign = 'left';
  } else {
    return null;
  }

  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), 'image/png');
  });
}

export function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1800);
}

export async function shareOrDownloadCard(
  blob: Blob,
  filename: string,
  title: string,
  text: string,
): Promise<'shared' | 'downloaded'> {
  try {
    const nav = navigator as Navigator & {
      canShare?: (data: ShareData) => boolean;
    };
    const file = new File([blob], filename, { type: 'image/png' });
    if (typeof nav.share === 'function' && (!nav.canShare || nav.canShare({ files: [file] }))) {
      await nav.share({ files: [file], title, text });
      return 'shared';
    }
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      return 'shared';
    }
  }
  triggerBlobDownload(blob, filename);
  return 'downloaded';
}
