/*
 * SPDX-License-Identifier: GPL-3.0-or-later
 * Copyright (C) 2026 Colaboradores de MeloDix
 */

import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import {
  normalizeCatalogText,
  spanishCatalogStore,
  type CatalogArtistRecord,
  type CatalogTrackRecord,
} from './server/spanishCatalog.ts';
import {
  latinCatalogStore,
  type LatinArtistRecord,
} from './server/latinCatalog.ts';
import { attachTogetherWebSocketServer } from './server/togetherWs.ts';
import { registerTvAuthPairingRoutes } from './server/tvAuthPairing.ts';
import { registerVideoClipRoutes } from './server/videoClipLookup.ts';
import {
  createConcurrencyLimiter,
  createNegativeCache,
  findSegmentForTime,
  installGlobalProcessGuards,
  parseHlsSegments,
} from './server/runtimeGuards.ts';
import {
  createIpRateLimiter,
  extractBearerToken,
  getClientIp,
  isAllowedCoverCorsOrigin,
  loadFirebaseServerAuthConfig,
  validatePublicHttpsUrl,
  verifyFirebaseIdToken,
} from './server/authSecurity.ts';
import { normalizeMusicGenre } from './src/utils/genre.ts';
import {
  buildCleanStreamQuery,
  extractPrimaryArtistToken,
  isExactTrackMatch,
  normalizeMatchText,
} from './src/utils/streamMatching.ts';

installGlobalProcessGuards();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = process.env.PORT !== undefined && process.env.PORT !== '' ? Number(process.env.PORT) : 3000;
const HOST = process.env.MELODIX_HOST || '0.0.0.0';
const APP_ROOT = process.env.MELODIX_APP_ROOT
  ? path.resolve(process.env.MELODIX_APP_ROOT)
  : __dirname;
const FETCH_TIMEOUT_MS = 6500;
const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

interface ApiTrack {
  id: string;
  canonicalId?: string;
  trackNumber?: number;
  title: string;
  artist: string;
  collaborators?: string[];
  artistBrowseId?: string;
  album: string;
  genre: string;
  durationSec: number;
  year: number;
  releaseDate?: string;
  originallySingle?: boolean;
  singleReleaseDate?: string;
  singleTitle?: string;
  coverUrl?: string;
  sourceType: 'stream';
  streamUrl?: string;
  ytVideoId?: string;
  altYtVideoIds?: string[];
  streamProvider: 'YouTube Music' | 'JioSaavn' | 'Audius';
  isPreview: false;
  formatLabel: string;
  sampleRateLabel: string;
}

interface ApiArtistSummary {
  browseId: string;
  name: string;
  subtitle: string;
  avatarUrl?: string;
}

interface ApiArtistAlbum {
  browseId: string;
  title: string;
  year: string;
  releaseDate?: string;
  typeLabel: string;
  trackCount?: number;
  isStandaloneSingle?: boolean;
  coverUrl?: string;
}

interface AudiusTrackRaw {
  id?: string;
  title?: string;
  duration?: number;
  genre?: string;
  release_date?: string;
  user?: { name?: string };
  artwork?: { '150x150'?: string; '480x480'?: string };
}

interface SaavnSongRaw {
  id?: string;
  name?: string;
  title?: string;
  duration?: string | number;
  year?: string;
  primaryArtists?: string;
  featuredArtists?: string;
  artists?: {
    primary?: { name?: string }[];
    featured?: { name?: string }[];
  };
  album?: { name?: string };
  image?: { quality?: string; link?: string; url?: string }[];
  downloadUrl?: { quality?: string; link?: string; url?: string }[];
}

interface LrcLibRecord {
  id?: number;
  trackName?: string;
  artistName?: string;
  albumName?: string;
  duration?: number;
  instrumental?: boolean;
  plainLyrics?: string | null;
  syncedLyrics?: string | null;
}

function decodeHtmlEntities(text: string): string {
  return text
    .replace(/&quot;/g, '"')
    .replace(/&#039;/g, "'")
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .trim();
}

function parseDurationText(raw: string | undefined | null): number {
  if (!raw) return 0;
  const match = raw.match(/(\d{1,2}:)?\d{1,2}:\d{2}/);
  if (!match) return 0;
  const parts = match[0].split(':').map((n) => Number(n));
  if (parts.some((n) => !Number.isFinite(n))) return 0;
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  return 0;
}

async function fetchJson<T>(url: string, init?: RequestInit, timeoutMs = FETCH_TIMEOUT_MS): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: {
      'User-Agent': USER_AGENT,
      Accept: 'application/json',
      ...(init?.headers ?? {}),
    },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status}`);
  }
  return (await res.json()) as T;
}

function upgradeYtThumb(url: string | undefined, size = 'w544-h544'): string | undefined {
  if (!url) return undefined;
  return url.replace(/w\d+-h\d+/, size);
}

const genreLookupCache = new Map<string, string>();
let ytSearchCooldownUntil = 0;
let ytWebCooldownUntil = 0;

function isYtSearchCoolingDown(): boolean {
  return Date.now() < ytSearchCooldownUntil;
}

function tripYtSearchCooldown(ms = 3 * 60 * 1000): void {
  ytSearchCooldownUntil = Math.max(ytSearchCooldownUntil, Date.now() + ms);
}

function isYtWebCoolingDown(): boolean {
  return Date.now() < ytWebCooldownUntil;
}

function tripYtWebCooldown(ms = 3 * 60 * 1000): void {
  ytWebCooldownUntil = Math.max(ytWebCooldownUntil, Date.now() + ms);
}

interface DeezerSearchResponse {
  data?: Array<{
    id?: number;
    title?: string;
    duration?: number;
    artist?: { id?: number; name?: string; picture_medium?: string; picture_big?: string };
    album?: { title?: string; cover_medium?: string; cover_big?: string };
  }>;
}

async function searchDeezer(
  query: string,
  limit = 16,
  timeoutMs = 2000,
): Promise<{ artist: ApiArtistSummary | null; tracks: ApiTrack[] }> {
  try {
    const payload = await fetchJson<DeezerSearchResponse>(
      `https://api.deezer.com/search?q=${encodeURIComponent(query)}&limit=${limit}`,
      undefined,
      timeoutMs,
    );
    const items = payload.data ?? [];
    const currentYear = new Date().getFullYear();
    const normQ = normalizeCatalogText(query);
    let matchedArtist: ApiArtistSummary | null = null;
    const tracks: ApiTrack[] = [];
    for (const item of items) {
      if (!item?.id || !item.title || !item.artist?.name) continue;
      const dur = Number(item.duration) || 0;
      if (dur < 45 || dur > 900) continue;
      const artistName = item.artist.name.trim();
      if (!matchedArtist && normQ) {
        const na = normalizeCatalogText(artistName);
        if (na && (na === normQ || na.includes(normQ) || normQ.includes(na))) {
          matchedArtist = {
            browseId: `dz-${item.artist.id ?? encodeURIComponent(artistName)}`,
            name: artistName,
            subtitle: 'Artista',
            avatarUrl: item.artist.picture_big || item.artist.picture_medium,
          };
        }
      }
      const title = item.title.trim();
      const album = item.album?.title?.trim() || title;
      tracks.push({
        id: `dz-${item.id}`,
        title,
        artist: artistName,
        album,
        genre: inferServerMusicGenre({ title, artist: artistName, album }),
        durationSec: dur,
        year: currentYear,
        coverUrl: item.album?.cover_big || item.album?.cover_medium,
        sourceType: 'stream',
        streamProvider: 'YouTube Music',
        isPreview: false,
        formatLabel: 'Audio HD · Completa',
        sampleRateLabel: 'Catálogo HD · Completa',
      });
    }
    return { artist: matchedArtist, tracks };
  } catch {
    return { artist: null, tracks: [] };
  }
}

function compactNormText(input: string): string {
  return normalizeCatalogText(input).replace(/\s+/g, '');
}

function levenshteinDistance(a: string, b: string): number {
  if (a === b) return 0;
  const al = a.length;
  const bl = b.length;
  if (al === 0) return bl;
  if (bl === 0) return al;
  let prev = new Array<number>(bl + 1);
  let curr = new Array<number>(bl + 1);
  for (let j = 0; j <= bl; j++) prev[j] = j;
  for (let i = 1; i <= al; i++) {
    curr[0] = i;
    const ca = a.charCodeAt(i - 1);
    for (let j = 1; j <= bl; j++) {
      const cost = ca === b.charCodeAt(j - 1) ? 0 : 1;
      curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
    }
    const tmp = prev;
    prev = curr;
    curr = tmp;
  }
  return prev[bl];
}

function parseArtistAudienceScore(subtitle?: string): number {
  if (!subtitle) return 0;
  const lower = subtitle.toLowerCase();
  const match = lower.match(/(\d+(?:[.,]\d+)?)\s*(k|m|mil|millones?)?/);
  if (!match) return 0;
  const rawNum = match[1];
  const unit = match[2] ?? '';
  let num = 0;
  if (unit === 'm' || unit.startsWith('mill')) {
    num = parseFloat(rawNum.replace(',', '.')) * 1_000_000;
  } else if (unit === 'k' || unit === 'mil') {
    num = parseFloat(rawNum.replace(',', '.')) * 1_000;
  } else {
    num = parseFloat(rawNum.replace(/\./g, '').replace(',', '.'));
  }
  return Number.isFinite(num) ? num : 0;
}

interface RankedDeezerArtist {
  id: number;
  name: string;
  nbFan: number;
  avatarUrl?: string;
  matchTier: number;
}

function scoreArtistMatch(query: string, candidateName: string): number {
  const normQ = normalizeCatalogText(query);
  const normC = normalizeCatalogText(candidateName);
  if (!normQ || !normC) return 0;
  const compactQ = normQ.replace(/\s+/g, '');
  const compactC = normC.replace(/\s+/g, '');
  if (normC === normQ || compactC === compactQ) return 5;
  if (normC.startsWith(normQ) || (compactQ.length >= 2 && compactC.startsWith(compactQ))) return 4;
  if (normC.includes(normQ) || (compactQ.length >= 3 && compactC.includes(compactQ))) return 3;
  if (normQ.length >= 4 && normQ.includes(normC) && normC.length >= 3) return 2;
  const maxDist = compactQ.length <= 4 ? 1 : compactQ.length <= 8 ? 2 : 3;
  if (Math.abs(compactC.length - compactQ.length) <= maxDist && levenshteinDistance(compactQ, compactC) <= maxDist) {
    return 1;
  }
  return 0;
}

function pickBestDeezerArtist(
  query: string,
  artists: Array<{ id?: number; name?: string; nb_fan?: number; picture_big?: string; picture_medium?: string }>,
): RankedDeezerArtist | null {
  const scored: RankedDeezerArtist[] = [];
  for (const a of artists) {
    if (!a?.id || !a.name) continue;
    const name = a.name.trim();
    if (normalizeCatalogText(name) === 'morad') continue;
    const tier = scoreArtistMatch(query, name);
    scored.push({
      id: a.id,
      name,
      nbFan: typeof a.nb_fan === 'number' ? a.nb_fan : 0,
      avatarUrl: a.picture_big || a.picture_medium,
      matchTier: tier,
    });
  }
  if (scored.length === 0) return null;
  scored.sort((a, b) => {
    const aStrong = a.matchTier >= 4 ? 1 : 0;
    const bStrong = b.matchTier >= 4 ? 1 : 0;
    if (aStrong !== bStrong) return bStrong - aStrong;
    if (aStrong && bStrong) {
      if (Math.abs(a.nbFan - b.nbFan) > 500) return b.nbFan - a.nbFan;
      return b.matchTier - a.matchTier;
    }
    if (a.matchTier !== b.matchTier) return b.matchTier - a.matchTier;
    return b.nbFan - a.nbFan;
  });
  return scored[0] ?? null;
}

function computeDidYouMean(
  rawQuery: string,
  candidates: Array<{ name: string; popularity?: number }>,
  requireExactFromTopArtist = false,
): string | null {
  const normQ = normalizeCatalogText(rawQuery);
  if (!normQ || normQ.length < 2) return null;
  const compactQ = normQ.replace(/\s+/g, '');

  // If the user already typed an exact normalized match (case/accent-insensitive) of a real candidate, no prompt needed
  for (const c of candidates) {
    if (requireExactFromTopArtist && (c.popularity ?? 0) < 10_000) continue;
    const nc = normalizeCatalogText(c.name);
    if (nc === normQ) return null;
  }

  let best: { name: string; score: number } | null = null;
  for (const c of candidates) {
    const cleanName = c.name.trim();
    const nc = normalizeCatalogText(cleanName);
    if (!nc || nc === normQ || nc === 'morad') continue;
    const cc = nc.replace(/\s+/g, '');
    const pop = Math.max(10, c.popularity ?? 10);
    const popBoost = Math.min(35, Math.log10(pop) * 5.5);

    let score = 0;
    if (cc === compactQ) {
      // Missing/extra space (e.g. "jcreyes" -> "JC Reyes")
      score = 95 + popBoost;
    } else if (nc.startsWith(normQ) && nc.length - normQ.length <= 10) {
      // Prefix completion (e.g. "la pan" -> "La Pantera", "jc rey" -> "JC Reyes")
      score = 80 - (nc.length - normQ.length) * 1.2 + popBoost;
    } else {
      const maxDist = compactQ.length <= 4 ? 1 : compactQ.length <= 8 ? 2 : 3;
      const dist = levenshteinDistance(compactQ, cc);
      if (dist <= maxDist) {
        score = 75 - dist * 12 + popBoost;
      }
    }

    if (score >= 60 && (!best || score > best.score)) {
      best = { name: cleanName, score };
    }
  }
  return best ? best.name : null;
}

const NOISE_YT_SUGGEST_RE =
  /\b(rosa|selva|pelicula|película|capitulo|capítulo|en espanol|en español|karaoke|letra|lyrics|tutorial|como dibujar|dibujo|significado|historia|biografia|biografía|reaccion|reacción|entrevista|podcast|live|en vivo|directo)\b/i;

async function fetchGoogleYtSuggestions(query: string, timeoutMs = 650): Promise<string[]> {
  try {
    const url = `https://suggestqueries.google.com/complete/search?client=firefox&ds=yt&hl=es&q=${encodeURIComponent(query)}`;
    const res = await fetch(url, {
      headers: { 'User-Agent': 'Mozilla/5.0' },
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) return [];
    const json = (await res.json()) as unknown;
    if (!Array.isArray(json) || !Array.isArray(json[1])) return [];
    return (json[1] as unknown[])
      .filter((x): x is string => typeof x === 'string')
      .map((s) => s.trim())
      .filter((s) => s.length >= 2 && s.length <= 64 && !NOISE_YT_SUGGEST_RE.test(s))
      .slice(0, 8);
  } catch {
    return [];
  }
}

async function fetchDeezerArtistFallback(
  query: string,
  timeoutMs = 1500,
): Promise<ApiArtistSummary | null> {
  try {
    const payload = await fetchJson<{
      data?: Array<{ id?: number; name?: string; nb_fan?: number; picture_big?: string; picture_medium?: string }>;
    }>(
      `https://api.deezer.com/search/artist?q=${encodeURIComponent(query)}&limit=8`,
      undefined,
      timeoutMs,
    );
    const best = pickBestDeezerArtist(query, payload.data ?? []);
    if (!best) return null;
    const fans = best.nbFan > 0 ? ` · ${best.nbFan.toLocaleString('es-ES')} fans` : '';
    return {
      browseId: `dz-${best.id}`,
      name: best.name,
      subtitle: `Artista${fans}`,
      avatarUrl: best.avatarUrl,
    };
  } catch {
    return null;
  }
}

function inferServerMusicGenre(meta?: { title?: string; artist?: string; album?: string }): string {
  if (meta?.artist) {
    const primary = meta.artist.split(/\s*(?:,|&|\by\b|\bfeat\.?\b|\bft\.?\b)\s*/i)[0]?.trim() || meta.artist;
    const latArtist = latinCatalogStore.findArtist(primary) ?? latinCatalogStore.findArtist(meta.artist);
    if (latArtist?.primaryGenre) {
      return normalizeMusicGenre(latArtist.primaryGenre, meta);
    }
    const catArtist = spanishCatalogStore.findArtist(primary) ?? spanishCatalogStore.findArtist(meta.artist);
    if (catArtist?.category) {
      return normalizeMusicGenre(catArtist.category === 'Urbano y Rap' ? 'Urbano' : catArtist.category, meta);
    }
  }
  return normalizeMusicGenre(undefined, meta);
}

async function resolveRealMusicGenre(
  title: string,
  artist: string,
  album?: string,
): Promise<string> {
  const local = inferServerMusicGenre({ title, artist, album });
  if (local !== 'Música') return local;

  const cleanArt = artist
    .replace(/\s*-\s*Topic$/i, '')
    .split(/\s*(?:,|&|\by\b|\bfeat\.?\b|\bft\.?\b)\s*/i)[0]
    ?.trim() || artist.trim();
  const cleanTitle = title
    .replace(/\([^)]*\)|\[[^\]]*\]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  const cacheKey = `${normalizeCatalogText(cleanArt)}::${normalizeCatalogText(cleanTitle)}`;
  const cached = genreLookupCache.get(cacheKey);
  if (cached) return cached;

  const artistCacheKey = `artist::${normalizeCatalogText(cleanArt)}`;
  const artistCached = genreLookupCache.get(artistCacheKey);

  try {
    const term = `${cleanTitle} ${cleanArt}`.trim();
    const url = `https://itunes.apple.com/search?term=${encodeURIComponent(term)}&entity=song&limit=4&country=es`;
    const payload = await fetchJson<{
      results?: Array<{ artistName?: string; trackName?: string; primaryGenreName?: string }>;
    }>(url, undefined, 2500);

    const normArt = normalizeCatalogText(cleanArt);
    const results = payload.results ?? [];
    const matched =
      results.find((r) => {
        const ra = normalizeCatalogText(r.artistName ?? '');
        return ra && normArt && (ra.includes(normArt) || normArt.includes(ra));
      }) ?? results[0];

    let resolved = matched?.primaryGenreName
      ? normalizeMusicGenre(matched.primaryGenreName, { title, artist, album })
      : 'Música';

    if (resolved === 'Música' && cleanArt) {
      const artUrl = `https://itunes.apple.com/search?term=${encodeURIComponent(cleanArt)}&entity=musicArtist&limit=3&country=es`;
      const artPayload = await fetchJson<{
        results?: Array<{ artistName?: string; primaryGenreName?: string }>;
      }>(artUrl, undefined, 2200).catch(() => ({ results: [] }));
      const artMatch =
        artPayload.results?.find((r) => {
          const ra = normalizeCatalogText(r.artistName ?? '');
          return ra && normArt && (ra.includes(normArt) || normArt.includes(ra));
        }) ?? artPayload.results?.[0];
      if (artMatch?.primaryGenreName) {
        resolved = normalizeMusicGenre(artMatch.primaryGenreName, { title, artist, album });
      }
    }

    if (resolved === 'Música' && artistCached) {
      resolved = artistCached;
    }

    if (resolved !== 'Música') {
      if (genreLookupCache.size > 1500) {
        const first = genreLookupCache.keys().next().value;
        if (first) genreLookupCache.delete(first);
      }
      genreLookupCache.set(cacheKey, resolved);
      genreLookupCache.set(artistCacheKey, resolved);
    }
    return resolved;
  } catch {
    return artistCached || 'Música';
  }
}

function mapAudiusTrack(item: AudiusTrackRaw): ApiTrack | null {
  if (!item?.id || !item.title) return null;
  const dur = typeof item.duration === 'number' ? Math.round(item.duration) : 180;
  if (dur < 60) return null;
  const yearMatch = item.release_date?.slice(0, 4);
  const year = yearMatch && /^\d{4}$/.test(yearMatch) ? Number(yearMatch) : new Date().getFullYear();
  const title = item.title.trim();
  const artist = item.user?.name?.trim() || 'Artista Audius';
  return {
    id: `aud-${item.id}`,
    title,
    artist,
    album: 'Audius Streaming',
    genre: item.genre?.trim() || inferServerMusicGenre({ title, artist }),
    durationSec: dur,
    year,
    coverUrl: item.artwork?.['480x480'] || item.artwork?.['150x150'],
    sourceType: 'stream',
    streamUrl: `https://api.audius.co/v1/tracks/${encodeURIComponent(item.id)}/stream?app_name=MeloDix`,
    streamProvider: 'Audius',
    isPreview: false,
    formatLabel: 'MP3 · Completa',
    sampleRateLabel: 'Audius · Completa',
  };
}

function mapSaavnSong(item: SaavnSongRaw): ApiTrack | null {
  const rawTitle = item?.name || item?.title;
  if (!item?.id || !rawTitle) return null;
  const durationSec = Number(item.duration) || 0;
  if (durationSec < 60) return null;

  const downloads = item.downloadUrl ?? [];
  const pickUrl = (d?: { link?: string; url?: string }) => d?.url || d?.link || '';
  const bestAudio =
    pickUrl(downloads.find((d) => d.quality === '320kbps')) ||
    pickUrl(downloads.find((d) => d.quality === '160kbps')) ||
    pickUrl(downloads.find((d) => d.quality === '96kbps')) ||
    pickUrl(downloads[downloads.length - 1]);

  if (!bestAudio) return null;

  const images = item.image ?? [];
  const pickImg = (i?: { link?: string; url?: string }) => i?.url || i?.link || '';
  const coverUrl =
    pickImg(images.find((i) => i.quality === '500x500')) ||
    pickImg(images[images.length - 1]) ||
    undefined;

  const year = item.year && /^\d{4}$/.test(item.year) ? Number(item.year) : new Date().getFullYear();
  const title = decodeHtmlEntities(rawTitle);
  const newArtists = [
    ...(item.artists?.primary ?? []).map((a) => a.name ?? ''),
    ...(item.artists?.featured ?? []).map((a) => a.name ?? ''),
  ];
  const artistParts = [
    ...(item.primaryArtists ? decodeHtmlEntities(item.primaryArtists).split(',') : []),
    ...(item.featuredArtists ? decodeHtmlEntities(item.featuredArtists).split(',') : []),
    ...newArtists.map((n) => (n ? decodeHtmlEntities(n) : '')),
  ]
    .map((part) => part.trim())
    .filter(Boolean);
  const dedupedArtists = Array.from(new Set(artistParts));
  const artist = dedupedArtists.length > 0 ? dedupedArtists.join(', ') : 'Artista';
  const album = decodeHtmlEntities(item.album?.name || 'Catálogo');

  return {
    id: `sv-${item.id}`,
    title,
    artist,
    album,
    genre: inferServerMusicGenre({ title, artist, album }),
    durationSec,
    year,
    coverUrl,
    sourceType: 'stream',
    streamUrl: bestAudio,
    streamProvider: 'JioSaavn',
    isPreview: false,
    formatLabel: 'AAC 320 · Completa',
    sampleRateLabel: 'Audio HD · Completa',
  };
}

async function searchSaavn(query: string, timeoutMs = 4500): Promise<ApiTrack[]> {
  const params = new URLSearchParams({ query, limit: '10' });
  const payload = await fetchJson<{ data?: { results?: SaavnSongRaw[] } }>(
    `https://saavn.sumit.co/api/search/songs?${params.toString()}`,
    undefined,
    timeoutMs,
  );
  return (payload.data?.results ?? [])
    .map(mapSaavnSong)
    .filter((t): t is ApiTrack => Boolean(t));
}

type YtmSearchMode = 'songs' | 'videos' | 'all';

const YTM_SEARCH_PARAMS: Record<YtmSearchMode, string | undefined> = {
  songs: 'EgWKAQIIAWoKEAMQBBAJEAoQBQ%3D%3D',
  videos: 'EgWKAQIQAWoKEAMQBBAJEAoQBQ%3D%3D',
  all: undefined,
};

async function searchYouTubeMusic(
  query: string,
  limit = 22,
  mode: YtmSearchMode = 'songs',
  timeoutMs = 2200,
): Promise<ApiTrack[]> {
  if (isYtSearchCoolingDown()) return [];
  const paramsToken = YTM_SEARCH_PARAMS[mode];
  let payload: {
    contents?: {
      tabbedSearchResultsRenderer?: {
        tabs?: Array<{
          tabRenderer?: {
            content?: {
              sectionListRenderer?: {
                contents?: Array<{
                  musicCardShelfRenderer?: {
                    title?: {
                      runs?: Array<{
                        text?: string;
                        navigationEndpoint?: { watchEndpoint?: { videoId?: string } };
                      }>;
                    };
                    subtitle?: { runs?: Array<{ text?: string }> };
                    thumbnail?: {
                      musicThumbnailRenderer?: {
                        thumbnail?: { thumbnails?: Array<{ url?: string }> };
                      };
                    };
                  };
                  musicShelfRenderer?: {
                    contents?: Array<{
                      musicResponsiveListItemRenderer?: {
                        playlistItemData?: { videoId?: string };
                        thumbnail?: {
                          musicThumbnailRenderer?: {
                            thumbnail?: { thumbnails?: Array<{ url?: string }> };
                          };
                        };
                        flexColumns?: Array<{
                          musicResponsiveListItemFlexColumnRenderer?: {
                            text?: {
                              runs?: Array<{
                                text?: string;
                                navigationEndpoint?: {
                                  browseEndpoint?: { browseId?: string };
                                };
                              }>;
                            };
                          };
                        }>;
                      };
                    }>;
                  };
                }>;
              };
            };
          };
        }>;
      };
    };
  };
  try {
    payload = await fetchJson('https://music.youtube.com/youtubei/v1/search?prettyPrint=false', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        context: {
          client: {
            clientName: 'WEB_REMIX',
            clientVersion: '1.20250101.01.00',
            hl: 'es',
            gl: 'ES',
          },
        },
        query,
        ...(paramsToken ? { params: paramsToken } : {}),
      }),
    }, timeoutMs);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.includes('403') || msg.includes('429') || (err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError'))) {
      tripYtSearchCooldown();
    }
    throw err;
  }

  const shelves =
    payload.contents?.tabbedSearchResultsRenderer?.tabs?.[0]?.tabRenderer?.content
      ?.sectionListRenderer?.contents ?? [];

  const tracks: ApiTrack[] = [];
  const seenIds = new Set<string>();
  const currentYear = new Date().getFullYear();

  for (const shelf of shelves) {
    // Capture Top Result card when it is a song/video
    const card = shelf.musicCardShelfRenderer;
    const cardVid = card?.title?.runs?.[0]?.navigationEndpoint?.watchEndpoint?.videoId;
    if (card && cardVid && !seenIds.has(cardVid)) {
      const cardTitle = (card.title?.runs ?? []).map((r) => r.text ?? '').join('').trim();
      const cardSub = (card.subtitle?.runs ?? []).map((r) => r.text ?? '').join('').trim();
      const cardParts = cardSub.split('•').map((s) => s.trim()).filter(Boolean);
      const dur = parseDurationText(cardParts[cardParts.length - 1]);
      if (cardTitle && (dur === 0 || (dur >= 35 && dur <= 1200))) {
        const thumbs = card.thumbnail?.musicThumbnailRenderer?.thumbnail?.thumbnails ?? [];
        const cleanArtist =
          cardParts.find((p) => !/^(canci[oó]n|v[ií]deo|song|video|\d+:\d+)/i.test(p)) ||
          'Artista';
        seenIds.add(cardVid);
        tracks.push({
          id: `yt-${cardVid}`,
          title: cardTitle,
          artist: cleanArtist,
          album: cardTitle,
          genre: inferServerMusicGenre({ title: cardTitle, artist: cleanArtist }),
          durationSec: dur > 0 ? dur : 200,
          year: currentYear,
          coverUrl: upgradeYtThumb(thumbs[thumbs.length - 1]?.url),
          sourceType: 'stream',
          ytVideoId: cardVid,
          streamProvider: 'YouTube Music',
          isPreview: false,
          formatLabel: 'Audio HD · Completa',
          sampleRateLabel: 'Streaming · Completa',
        });
      }
    }

    for (const row of shelf.musicShelfRenderer?.contents ?? []) {
      const m = row.musicResponsiveListItemRenderer;
      const vid = m?.playlistItemData?.videoId;
      if (!vid || seenIds.has(vid)) continue;

      const title =
        m?.flexColumns?.[0]?.musicResponsiveListItemFlexColumnRenderer?.text?.runs
          ?.map((r) => r.text ?? '')
          .join('')
          .trim() || '';
      if (!title) continue;

      const subRuns =
        m?.flexColumns?.[1]?.musicResponsiveListItemFlexColumnRenderer?.text?.runs ?? [];
      const subText = subRuns.map((r) => r.text ?? '').join('').trim();
      const subParts = subText
        .split('•')
        .map((s) => s.trim())
        .filter((p) => p && !/^(canci[oó]n|v[ií]deo|song|video)$/i.test(p));

      const lastPart = subParts[subParts.length - 1] ?? '';
      const parsedDur = parseDurationText(lastPart);
      if (parsedDur > 0 && (parsedDur < 35 || parsedDur > 1200)) continue;
      const durationSec = parsedDur > 0 ? parsedDur : 210;

      const artist = subParts[0] || 'Artista';
      const artistBrowseId = subRuns.find(
        (r) => r.navigationEndpoint?.browseEndpoint?.browseId?.startsWith('UC'),
      )?.navigationEndpoint?.browseEndpoint?.browseId;
      const albumCandidate = subParts.length >= 3 ? subParts[1] : undefined;
      const album =
        albumCandidate && !/^\d[\d\s,.]*([km]\s*)?(reproducciones|views)/i.test(albumCandidate)
          ? albumCandidate
          : title;
      const thumbs = m?.thumbnail?.musicThumbnailRenderer?.thumbnail?.thumbnails ?? [];
      const coverUrl = upgradeYtThumb(thumbs[thumbs.length - 1]?.url);

      seenIds.add(vid);
      tracks.push({
        id: `yt-${vid}`,
        title,
        artist,
        artistBrowseId,
        album,
        genre: inferServerMusicGenre({ title, artist, album }),
        durationSec,
        year: currentYear,
        coverUrl,
        sourceType: 'stream',
        ytVideoId: vid,
        streamProvider: 'YouTube Music',
        isPreview: false,
        formatLabel: mode === 'videos' ? 'Video HD · Completa' : 'Audio HD · Completa',
        sampleRateLabel: 'Streaming · Completa',
      });

      if (tracks.length >= limit) return tracks;
    }
  }

  return tracks;
}

async function searchYouTubeWeb(
  query: string,
  limit = 14,
  timeoutMs = 2000,
): Promise<ApiTrack[]> {
  if (isYtWebCoolingDown()) return [];
  try {
    const payload = await fetchJson<{
      contents?: {
        twoColumnSearchResultsRenderer?: {
          primaryContents?: {
            sectionListRenderer?: {
              contents?: Array<{
                itemSectionRenderer?: {
                  contents?: Array<{
                    videoRenderer?: {
                      videoId?: string;
                      title?: { runs?: Array<{ text?: string }> };
                      longBylineText?: {
                        runs?: Array<{
                          text?: string;
                          navigationEndpoint?: { browseEndpoint?: { browseId?: string } };
                        }>;
                      };
                      lengthText?: { simpleText?: string };
                      thumbnail?: { thumbnails?: Array<{ url?: string }> };
                    };
                  }>;
                };
              }>;
            };
          };
        };
      };
    }>(
      'https://www.youtube.com/youtubei/v1/search?prettyPrint=false',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          context: {
            client: {
              clientName: 'WEB',
              clientVersion: '2.20250101.01.00',
              hl: 'es',
              gl: 'ES',
            },
          },
          query,
        }),
      },
      timeoutMs,
    );

    const sections =
      payload.contents?.twoColumnSearchResultsRenderer?.primaryContents?.sectionListRenderer
        ?.contents ?? [];
    const results: ApiTrack[] = [];
    const seenIds = new Set<string>();
    const currentYear = new Date().getFullYear();

    for (const sec of sections) {
      for (const item of sec.itemSectionRenderer?.contents ?? []) {
        const v = item.videoRenderer;
        if (!v?.videoId || seenIds.has(v.videoId)) continue;
        const title = (v.title?.runs ?? []).map((r) => r.text ?? '').join('').trim();
        if (!title) continue;
        const lower = title.toLowerCase();
        if (/(full album|album completo|\bplaylist\b|\b1 hora\b|\bmix\b.*hora)/i.test(lower)) {
          continue;
        }
        const durSec = parseDurationText(v.lengthText?.simpleText);
        if (durSec < 40 || durSec > 900) continue; // Skip Shorts, previews, and multi-hour compilations
        const rawArtist =
          (v.longBylineText?.runs ?? []).map((r) => r.text ?? '').join('').trim() || 'Artista';
        const artist = rawArtist.replace(/\s*-\s*Topic$/i, '').trim() || 'Artista';
        const artistBrowseId = (v.longBylineText?.runs ?? []).find((r) =>
          r.navigationEndpoint?.browseEndpoint?.browseId?.startsWith('UC'),
        )?.navigationEndpoint?.browseEndpoint?.browseId;
        const thumbs = v.thumbnail?.thumbnails ?? [];
        const coverUrl =
          thumbs[thumbs.length - 1]?.url ||
          `https://i.ytimg.com/vi/${v.videoId}/hqdefault.jpg`;

        seenIds.add(v.videoId);
        results.push({
          id: `yt-${v.videoId}`,
          title,
          artist,
          artistBrowseId,
          album: title,
          genre: inferServerMusicGenre({ title, artist }),
          durationSec: durSec,
          year: currentYear,
          coverUrl,
          sourceType: 'stream',
          ytVideoId: v.videoId,
          streamProvider: 'YouTube Music',
          isPreview: false,
          formatLabel: 'Audio HD · Completa',
          sampleRateLabel: 'Streaming · Completa',
        });

        if (results.length >= limit) return results;
      }
    }

    return results;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.includes('403') || msg.includes('429') || (err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError'))) {
      tripYtWebCooldown();
    }
    return [];
  }
}

async function fetchSearchArtistCard(query: string): Promise<ApiArtistSummary | null> {
  if (isYtSearchCoolingDown()) return null;
  try {
    const payload = await fetchJson<{
      contents?: {
        tabbedSearchResultsRenderer?: {
          tabs?: Array<{
            tabRenderer?: {
              content?: {
                sectionListRenderer?: {
                  contents?: Array<{
                    musicCardShelfRenderer?: {
                      title?: {
                        runs?: Array<{
                          text?: string;
                          navigationEndpoint?: {
                            browseEndpoint?: {
                              browseId?: string;
                              browseEndpointContextSupportedConfigs?: {
                                browseEndpointContextMusicConfig?: { pageType?: string };
                              };
                            };
                          };
                        }>;
                      };
                      subtitle?: { runs?: Array<{ text?: string }> };
                      thumbnail?: {
                        musicThumbnailRenderer?: {
                          thumbnail?: { thumbnails?: Array<{ url?: string }> };
                        };
                      };
                    };
                    musicShelfRenderer?: {
                      contents?: Array<{
                        musicResponsiveListItemRenderer?: {
                          navigationEndpoint?: {
                            browseEndpoint?: { browseId?: string };
                          };
                          thumbnail?: {
                            musicThumbnailRenderer?: {
                              thumbnail?: { thumbnails?: Array<{ url?: string }> };
                            };
                          };
                          flexColumns?: Array<{
                            musicResponsiveListItemFlexColumnRenderer?: {
                              text?: { runs?: Array<{ text?: string }> };
                            };
                          }>;
                        };
                      }>;
                    };
                  }>;
                };
              };
            };
          }>;
        };
      };
    }>(
      'https://music.youtube.com/youtubei/v1/search?prettyPrint=false',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          context: {
            client: {
              clientName: 'WEB_REMIX',
              clientVersion: '1.20250101.01.00',
              hl: 'es',
              gl: 'ES',
            },
          },
          query,
        }),
      },
      1900,
    );

    const shelves =
      payload.contents?.tabbedSearchResultsRenderer?.tabs?.[0]?.tabRenderer?.content
        ?.sectionListRenderer?.contents ?? [];

    for (const s of shelves) {
      const card = s.musicCardShelfRenderer;
      if (card) {
        const titleRun = card.title?.runs?.[0];
        const browseId = titleRun?.navigationEndpoint?.browseEndpoint?.browseId;
        const pageType =
          titleRun?.navigationEndpoint?.browseEndpoint?.browseEndpointContextSupportedConfigs
            ?.browseEndpointContextMusicConfig?.pageType;
        const subtitle = (card.subtitle?.runs ?? []).map((r) => r.text ?? '').join('').trim();
        const isArtist =
          pageType === 'MUSIC_PAGE_TYPE_ARTIST' ||
          browseId?.startsWith('UC') ||
          subtitle.toLowerCase().includes('artista');
        if (browseId && isArtist) {
          const thumbs = card.thumbnail?.musicThumbnailRenderer?.thumbnail?.thumbnails ?? [];
          return {
            browseId,
            name: (card.title?.runs ?? []).map((r) => r.text ?? '').join('').trim(),
            subtitle: subtitle || 'Artista',
            avatarUrl: upgradeYtThumb(thumbs[thumbs.length - 1]?.url),
          };
        }
      }
    }

    // Fallback: Artists filter search
    const artistPayload = await fetchJson<{
      contents?: {
        tabbedSearchResultsRenderer?: {
          tabs?: Array<{
            tabRenderer?: {
              content?: {
                sectionListRenderer?: {
                  contents?: Array<{
                    musicShelfRenderer?: {
                      contents?: Array<{
                        musicResponsiveListItemRenderer?: {
                          navigationEndpoint?: { browseEndpoint?: { browseId?: string } };
                          thumbnail?: {
                            musicThumbnailRenderer?: {
                              thumbnail?: { thumbnails?: Array<{ url?: string }> };
                            };
                          };
                          flexColumns?: Array<{
                            musicResponsiveListItemFlexColumnRenderer?: {
                              text?: { runs?: Array<{ text?: string }> };
                            };
                          }>;
                        };
                      }>;
                    };
                  }>;
                };
              };
            };
          }>;
        };
      };
    }>(
      'https://music.youtube.com/youtubei/v1/search?prettyPrint=false',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          context: {
            client: {
              clientName: 'WEB_REMIX',
              clientVersion: '1.20250101.01.00',
              hl: 'es',
              gl: 'ES',
            },
          },
          query,
          params: 'EgWKAQIgAWoKEAMQBBAJEAoQBQ%3D%3D',
        }),
      },
      1600,
    );

    const artistShelf =
      artistPayload.contents?.tabbedSearchResultsRenderer?.tabs?.[0]?.tabRenderer?.content
        ?.sectionListRenderer?.contents?.[0]?.musicShelfRenderer?.contents?.[0]
        ?.musicResponsiveListItemRenderer;
    const artBrowseId = artistShelf?.navigationEndpoint?.browseEndpoint?.browseId;
    const artName = (
      artistShelf?.flexColumns?.[0]?.musicResponsiveListItemFlexColumnRenderer?.text?.runs ?? []
    )
      .map((r) => r.text ?? '')
      .join('')
      .trim();
    const artSub = (
      artistShelf?.flexColumns?.[1]?.musicResponsiveListItemFlexColumnRenderer?.text?.runs ?? []
    )
      .map((r) => r.text ?? '')
      .join('')
      .trim();
    if (
      artBrowseId &&
      artName &&
      normalizeMatchText(artName).includes(normalizeMatchText(query).split(' ')[0] ?? '')
    ) {
      const thumbs = artistShelf?.thumbnail?.musicThumbnailRenderer?.thumbnail?.thumbnails ?? [];
      return {
        browseId: artBrowseId,
        name: artName,
        subtitle: artSub || 'Artista',
        avatarUrl: upgradeYtThumb(thumbs[thumbs.length - 1]?.url),
      };
    }

    return null;
  } catch {
    return null;
  }
}

async function fetchYouTubeMusicHome(): Promise<ApiTrack[]> {
  try {
    const payload = await fetchJson<{
      contents?: {
        singleColumnBrowseResultsRenderer?: {
          tabs?: Array<{
            tabRenderer?: {
              content?: {
                sectionListRenderer?: {
                  contents?: Array<{
                    musicCarouselShelfRenderer?: {
                      contents?: Array<{
                        musicResponsiveListItemRenderer?: {
                          playlistItemData?: { videoId?: string };
                          thumbnail?: {
                            musicThumbnailRenderer?: {
                              thumbnail?: { thumbnails?: Array<{ url?: string }> };
                            };
                          };
                          flexColumns?: Array<{
                            musicResponsiveListItemFlexColumnRenderer?: {
                              text?: { runs?: Array<{ text?: string }> };
                            };
                          }>;
                        };
                        musicTwoRowItemRenderer?: {
                          navigationEndpoint?: { watchEndpoint?: { videoId?: string } };
                          title?: { runs?: Array<{ text?: string }> };
                          subtitle?: { runs?: Array<{ text?: string }> };
                          thumbnailRenderer?: {
                            musicThumbnailRenderer?: {
                              thumbnail?: { thumbnails?: Array<{ url?: string }> };
                            };
                          };
                        };
                      }>;
                    };
                  }>;
                };
              };
            };
          }>;
        };
      };
    }>('https://music.youtube.com/youtubei/v1/browse?prettyPrint=false', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        context: {
          client: {
            clientName: 'WEB_REMIX',
            clientVersion: '1.20250101.01.00',
            hl: 'es',
            gl: 'ES',
          },
        },
        browseId: 'FEmusic_home',
      }),
    });

    const sections =
      payload.contents?.singleColumnBrowseResultsRenderer?.tabs?.[0]?.tabRenderer?.content
        ?.sectionListRenderer?.contents ?? [];

    const collected: ApiTrack[] = [];
    const seen = new Set<string>();
    const currentYear = new Date().getFullYear();

    for (const sec of sections) {
      for (const item of sec.musicCarouselShelfRenderer?.contents ?? []) {
        const list = item.musicResponsiveListItemRenderer;
        const twoRow = item.musicTwoRowItemRenderer;
        const vid =
          list?.playlistItemData?.videoId || twoRow?.navigationEndpoint?.watchEndpoint?.videoId;
        if (!vid || seen.has(vid)) continue;

        const title = (
          list?.flexColumns?.[0]?.musicResponsiveListItemFlexColumnRenderer?.text?.runs ??
          twoRow?.title?.runs ??
          []
        )
          .map((r) => r.text ?? '')
          .join('')
          .trim();
        if (!title) continue;

        const sub = (
          list?.flexColumns?.[1]?.musicResponsiveListItemFlexColumnRenderer?.text?.runs ??
          twoRow?.subtitle?.runs ??
          []
        )
          .map((r) => r.text ?? '')
          .join('')
          .trim();

        const artist = sub.split('•')[0]?.trim() || 'Varios artistas';
        const thumbs =
          (
            list?.thumbnail?.musicThumbnailRenderer ??
            twoRow?.thumbnailRenderer?.musicThumbnailRenderer
          )?.thumbnail?.thumbnails ?? [];
        const coverUrl = upgradeYtThumb(thumbs[thumbs.length - 1]?.url);

        seen.add(vid);
        collected.push({
          id: `yt-${vid}`,
          title,
          artist,
          album: 'Mixes de canciones',
          genre: inferServerMusicGenre({ title, artist }),
          durationSec: 214, // Updated dynamically on playback metadata load
          year: currentYear,
          coverUrl,
          sourceType: 'stream',
          ytVideoId: vid,
          streamProvider: 'YouTube Music',
          isPreview: false,
          formatLabel: 'Audio HD · Completa',
          sampleRateLabel: 'Streaming · Completa',
        });
      }
    }

    return collected;
  } catch {
    return [];
  }
}

interface SoundCloudTranscoding {
  url?: string;
  snipped?: boolean;
  quality?: string;
  format?: { protocol?: string; mime_type?: string };
}

interface SoundCloudTrackRaw {
  id?: number;
  title?: string;
  genre?: string;
  tag_list?: string;
  description?: string;
  duration?: number;
  full_duration?: number;
  playback_count?: number;
  likes_count?: number;
  policy?: string;
  user?: { username?: string; full_name?: string; verified?: boolean };
  media?: { transcodings?: SoundCloudTranscoding[] };
}

interface SoundCloudStreamMeta {
  scId: string;
  transcodingUrl: string;
  isProgressive: boolean;
  durationSec: number;
  savedAtMs: number;
}

let cachedScClientId: { value: string; expiresAt: number } | null = null;
let scClientIdInFlight: Promise<string | null> | null = null;
const scTrackMetaCache = new Map<string, SoundCloudStreamMeta>();
const scSearchNegativeCache = new Map<string, number>();
const SC_SEARCH_NEG_TTL_MS = 10 * 60 * 1000;
const scPlaylistCache = new Map<
  string,
  { initUrl: string; segUrls: string[]; segDurations: number[]; expiresAt: number }
>();
const scPlaylistInFlight = new Map<
  string,
  Promise<{ initUrl: string; segUrls: string[]; segDurations: number[] } | null>
>();
const scInitCache = new Map<string, { data: Buffer; savedAtMs: number }>();
const scIntroCache = new Map<string, { data: Buffer; contentType: string; savedAtMs: number }>();
const scFullBufferCache = new Map<
  string,
  { data: Buffer; contentType: string; savedAtMs: number; hits: number; lastAccessMs: number }
>();
const scIntroInFlight = new Map<string, Promise<{ data: Buffer; contentType: string; savedAtMs: number } | null>>();
const scFullInFlight = new Map<string, Promise<{ data: Buffer; contentType: string; savedAtMs: number; hits: number; lastAccessMs: number } | null>>();
const ytStreamCache = new Map<string, { payload: Record<string, unknown>; expiresAt: number }>();
const ytStreamNegativeCache = createNegativeCache(3 * 60 * 1000, 400);
const resolveStreamNegativeCache = createNegativeCache(5 * 60 * 1000, 600);
const resolveConcurrencyLimiter = createConcurrencyLimiter(8);

function storeScFullBuffer(scId: string, data: Buffer, contentType: string): void {
  const MAX_ENTRIES = 20;
  const MAX_TOTAL_BYTES = 64 * 1024 * 1024;
  const now = Date.now();
  const prev = scFullBufferCache.get(scId);
  scFullBufferCache.set(scId, {
    data,
    contentType,
    savedAtMs: now,
    hits: (prev?.hits ?? 0) + 1,
    lastAccessMs: now,
  });
  let totalBytes = 0;
  for (const entry of scFullBufferCache.values()) totalBytes += entry.data.length;
  while (scFullBufferCache.size > MAX_ENTRIES || totalBytes > MAX_TOTAL_BYTES) {
    // Evict coldest entry (lowest hit count, breaking ties by oldest access)
    let evictKey: string | null = null;
    let evictScore = Number.POSITIVE_INFINITY;
    for (const [k, v] of scFullBufferCache) {
      if (k === scId) continue;
      const score = v.hits * 10 * 60 * 1000 + v.lastAccessMs;
      if (score < evictScore) {
        evictScore = score;
        evictKey = k;
      }
    }
    if (!evictKey) break;
    totalBytes -= scFullBufferCache.get(evictKey)?.data.length ?? 0;
    scFullBufferCache.delete(evictKey);
  }
}

async function getSoundCloudClientId(forceRefresh = false): Promise<string | null> {
  if (!forceRefresh && cachedScClientId && cachedScClientId.expiresAt > Date.now()) {
    return cachedScClientId.value;
  }
  if (!forceRefresh && scClientIdInFlight) return scClientIdInFlight;

  const task = (async (): Promise<string | null> => {
    try {
      const homeRes = await fetch('https://soundcloud.com', {
        headers: { 'User-Agent': USER_AGENT },
        signal: AbortSignal.timeout(4500),
      });
      if (!homeRes.ok) return null;
      const html = await homeRes.text();
      const jsUrls = Array.from(
        html.matchAll(/https:\/\/a-v2\.sndcdn\.com\/assets\/[^"]+\.js/g),
      ).map((m) => m[0]);
      for (const jsUrl of jsUrls.slice(-5).reverse()) {
        try {
          const jsRes = await fetch(jsUrl, {
            headers: { 'User-Agent': USER_AGENT },
            signal: AbortSignal.timeout(4000),
          });
          if (!jsRes.ok) continue;
          const js = await jsRes.text();
          const match = js.match(/client_id:"([a-zA-Z0-9]{20,40})"/);
          if (match?.[1]) {
            cachedScClientId = {
              value: match[1],
              expiresAt: Date.now() + 12 * 60 * 60 * 1000,
            };
            return match[1];
          }
        } catch {
          // Try next bundle
        }
      }
      return null;
    } catch {
      return null;
    } finally {
      scClientIdInFlight = null;
    }
  })();

  scClientIdInFlight = task;
  return task;
}

function pickBestScTranscoding(
  track: SoundCloudTrackRaw,
  preferHighBitrate = true,
): SoundCloudTranscoding | null {
  const list = track.media?.transcodings ?? [];
  const prog = list.find(
    (tr) => tr.url && !tr.snipped && tr.format?.protocol === 'progressive',
  );
  // Never fall back to 'lq' (low-bitrate ~64kbps HE-AAC sounds muffled/underwater)
  const hlsMp4Sq = list.find(
    (tr) =>
      tr.url &&
      !tr.snipped &&
      tr.format?.protocol === 'hls' &&
      (tr.format?.mime_type ?? '').includes('mp4') &&
      tr.quality === 'sq',
  );
  if (preferHighBitrate) {
    if (hlsMp4Sq) return hlsMp4Sq;
    if (prog) return prog;
    return null;
  }
  if (prog) return prog;
  if (hlsMp4Sq) return hlsMp4Sq;
  return null;
}

function isDisallowedScFallbackTitle(
  candidateTitle: string,
  targetTitle: string,
  extra?: {
    userName?: string;
    genre?: string;
    tags?: string;
    description?: string;
    targetArtist?: string;
  },
): boolean {
  const norm = (s: string) =>
    String(s || '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '');
  const cand = norm(candidateTitle);
  const target = norm(targetTitle);
  const targetArtist = norm(extra?.targetArtist ?? '');
  const user = norm(extra?.userName ?? '');
  const metaText = `${cand} ${norm(extra?.genre ?? '')} ${norm(extra?.tags ?? '')} ${norm((extra?.description ?? '').slice(0, 400))}`;

  const titleChecks: Array<[RegExp, RegExp]> = [
    [/\b(mashup|mash\s*up|megamix|mixtape|mix\b|blend|flip|transition|open\s*show|set\b|session)\b/i, /\b(mashup|mash\s*up|mix|session)\b/i],
    [/\b(techno|hard\s*bounce|hardstyle|afro\s*house|afrohouse|tech\s*house|house|drum\s*and\s*bass|dnb|jersey|guaracha|funk|ph[o]?nk|psytrance|dubstep|edm|8bit|8-bit|lofi|lo-fi|ambient|cumbia\s+version|mambo\s+remix)\b/i, /\b(techno|house|funk|drill|jersey|guaracha|lofi|lo-fi|ambient|remix|cumbia|mambo)\b/i],
    [/\b(slowed|sped\s*up|spedup|nightcore|8d(?:\s*audio)?|16d|bass\s*boost(?:ed)?|reverb|chipmunk|pitch(?:ed)?|underwater|muffled|low\s*pass|audio\s*dan[ao]{1,2}o?)\b/i, /\b(slowed|sped\s*up|spedup|nightcore|8d)\b/i],
    [/\b(filter\s*copy|filtered|filtrado|sin\s*copyright|copyright|reupload|tiktok|remake|loop|bajada|subida|preview|snippet|demo|free\s*dl|free\s*download|free\s*dowload|dowload)\b/i, /\b(filter|tiktok|demo)\b/i],
    [/\b(type\s*beat|typebeat|instrumental|karaoke|acapella|acapela|a\s*cappella|stems|cover|parodia|tribute|tributo|reaction|reaccion|live\s*session|en\s*vivo|en\s*directo|ao\s*vivo|acoustic|acustic[oa]|unplugged|orchestral|piano|guitar\s*cover)\b/i, /\b(beat|instrumental|karaoke|cover|live|vivo|directo|acoustic|acustic[oa]|unplugged|orchestral|piano)\b/i],
    [/\b(remix|bootleg|rework|extended|edit|dirty\s*short|dirty\b|short\b|intro\b|outro\b|vip\b|club\b|radio\s*edit|reprod|dj\b|bpm\b)\b/i, /\b(remix|bootleg|rework|extended|edit|vip|club|dj|intro|outro|dirty|short)\b/i],
  ];
  for (const [badRe, allowRe] of titleChecks) {
    if (badRe.test(cand) && !allowRe.test(target)) return true;
  }

  // Reject unrequested DJ/remix/bootleg tags, genre, or download links in SoundCloud metadata
  if (extra) {
    const metaBanned: Array<[RegExp, RegExp]> = [
      [/\b(remix|mashup|mash\s*up|bootleg|rework|extended\s*mix|dirty\s*short|open\s*show|afro\s*house|afrohouse|tech\s*house|hardstyle|megamix|dj\s*pool|djpool)\b/i, /\b(remix|mashup|bootleg|extended|house|hardstyle)\b/i],
      [/(?:mediafire\.com|fangate\.eu|hypeddit\.com|toneden\.io|dropbox\.com\/s\/|free\s*d(?:own)?l(?:oad)?|free\s*dowload|pitched\s*for\s*copyright|dj_[a-z0-9]+)/i, /$^/],
    ];
    for (const [badRe, allowRe] of metaBanned) {
      if (badRe.test(metaText) && !allowRe.test(target)) return true;
    }
    if (user && !/\bdj\b/i.test(targetArtist)) {
      if (/(?:^|\b)dj[\s._-]|[\s._-]dj(?:\b|$)|djpool|toolsdj/i.test(user)) return true;
    }
    // Reject mashup "A x B" titles when the target track/artist doesn't use " x "
    if (/\s+x\s+/i.test(cand) && !/\s+x\s+/i.test(target) && !/\s+x\s+/i.test(targetArtist)) {
      return true;
    }
  }
  return false;
}

function hasUnrelatedExtraTitleTokens(
  candTitle: string,
  targetTitle: string,
  targetArtist: string,
): boolean {
  const allowedNeutral = new Set([
    'official', 'oficial', 'audio', 'original', 'full', 'song', 'cancion', 'tema',
    'video', 'lyric', 'lyrics', 'letra', 'music', 'studio', 'single', 'version',
    'explicit', 'clean', 'hq', 'hd', '4k', 'mp3', 'wav', 'master', 'feat', 'ft',
    'con', 'and', 'with', 'the', 'los', 'las', 'del', 'por', 'para', 'una', 'uno',
  ]);
  const allowedTokens = new Set<string>([
    ...normalizeMatchText(targetTitle).split(' ').filter(Boolean),
    ...normalizeMatchText(targetArtist).split(' ').filter(Boolean),
    ...Array.from(allowedNeutral),
  ]);
  const candTokens = normalizeMatchText(candTitle).split(' ').filter((w) => w.length >= 2);
  let extraCount = 0;
  for (const tok of candTokens) {
    if (!allowedTokens.has(tok)) extraCount += 1;
  }
  // Strict: unverified community uploads must not sneak in another artist/song name (e.g. "Love Beny jr Clarent")
  return extraCount >= 2;
}

function stripTitleDecorations(raw: string): string {
  return raw
    .replace(
      /\s*[\(\[]\s*(?:official|oficial|video|audio|lyric(?:s)?|letra|hd|hq|4k|remaster(?:ed|izado|izada)?|visualizer|music\s*video|videoclip|mv|en\s+directo|en\s+vivo|ao\s+vivo|a\s+colors\s+show|deluxe|bonus\s+track|explicit|clean|radio\s+edit|extended|album\s+version|versi[oó]n\s+[aá]lbum|feat\.?|ft\.?|con\s+[^)\]]*)[^)\]]*[\)\]]/gi,
      ' ',
    )
    .replace(
      /\s+-\s+(?:remaster(?:ed|izado|izada)?(?:\s+\d{4})?|en\s+directo(?:\s+.*)?|en\s+vivo(?:\s+.*)?|ao\s+vivo(?:\s+.*)?|a\s+colors\s+show|gira\s+\d+\s+aniversario.*|single|ep|radio\s+edit|explicit|clean|deluxe|bonus\s+track|versi[oó]n\s+[aá]lbum)\s*$/gi,
      ' ',
    )
    .replace(/\s+(?:feat\.?|ft\.?)\s+.*$/i, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

async function searchSoundCloudDirectTrack(
  title: string,
  artist: string,
  targetDurationSec?: number,
  timeoutMs = 3500,
  preferHighBitrate = true,
): Promise<{
  scId: string;
  streamUrl: string;
  durationSec: number;
  formatLabel: string;
  sampleRateLabel: string;
} | null> {
  const cleanTitleRaw = stripTitleDecorations(title) || title;
  const cleanTitle = normalizeMatchText(cleanTitleRaw);
  const primaryArtist = extractPrimaryArtistToken(artist);
  if (!cleanTitle || !primaryArtist) return null;

  const negKey = `${primaryArtist}::${cleanTitle}::${preferHighBitrate ? 'hq' : 'lq'}`;
  const negExp = scSearchNegativeCache.get(negKey);
  if (negExp && negExp > Date.now()) return null;

  const titleTokens = cleanTitle.split(' ').filter((w) => w.length >= 2);
  const artistTokens = primaryArtist.split(' ').filter((w) => w.length >= 2);
  const hasFullTitleMatch = (normCand: string): boolean => {
    if (normCand.includes(cleanTitle)) return true;
    if (titleTokens.length === 0) return false;
    const matched = titleTokens.filter((tok) => normCand.includes(tok)).length;
    return matched === titleTokens.length;
  };
  const hasArtistMatch = (text: string): boolean => {
    if (!text) return false;
    if (text.includes(primaryArtist)) return true;
    if (artistTokens.length >= 2) {
      return artistTokens.every((tok) => text.includes(tok));
    }
    const compactText = text.replace(/\s+/g, '');
    const compactArtist = primaryArtist.replace(/\s+/g, '');
    return compactArtist.length >= 4 && compactText.includes(compactArtist);
  };

  const clientId = await getSoundCloudClientId();
  if (!clientId) return null;

  const query = `${cleanTitleRaw} ${primaryArtist}`.trim();
  try {
    let res = await fetch(
      `https://api-v2.soundcloud.com/search/tracks?q=${encodeURIComponent(query)}&client_id=${encodeURIComponent(clientId)}&limit=25`,
      {
        headers: { 'User-Agent': USER_AGENT },
        signal: AbortSignal.timeout(timeoutMs),
      },
    );
    if (res.status === 401 || res.status === 403) {
      const freshId = await getSoundCloudClientId(true);
      if (!freshId) return null;
      res = await fetch(
        `https://api-v2.soundcloud.com/search/tracks?q=${encodeURIComponent(query)}&client_id=${encodeURIComponent(freshId)}&limit=25`,
        {
          headers: { 'User-Agent': USER_AGENT },
          signal: AbortSignal.timeout(timeoutMs),
        },
      );
    }
    if (!res.ok) return null;
    const payload = (await res.json()) as { collection?: SoundCloudTrackRaw[] };
    const candidates = payload.collection ?? [];

    const scored: Array<{ track: SoundCloudTrackRaw; tr: SoundCloudTranscoding; score: number }> = [];
    for (const item of candidates) {
      if (!item.id || !item.title || item.policy === 'SNIP') continue;
      const tr = pickBestScTranscoding(item, preferHighBitrate);
      if (!tr?.url) continue;
      const durSec = Math.round((item.full_duration ?? item.duration ?? 0) / 1000);
      if (!Number.isFinite(durSec) || durSec < 75 || durSec > 900) continue;
      if (
        isDisallowedScFallbackTitle(item.title, title, {
          userName: item.user?.username,
          genre: item.genre,
          tags: item.tag_list,
          description: item.description,
          targetArtist: artist,
        })
      ) {
        continue;
      }

      const normCandTitle = normalizeMatchText(item.title);
      const normCandUser = normalizeMatchText(item.user?.username ?? '');
      if (!hasFullTitleMatch(normCandTitle)) continue;

      const isOfficialUploader = hasArtistMatch(normCandUser);
      const isVerified = Boolean(item.user?.verified);
      const hasArtistInTitle = hasArtistMatch(normCandTitle);
      if (!isOfficialUploader && !hasArtistInTitle) continue;

      // Strict LastWave-grade guard for unverified community uploads: avoid bootlegs/wrong artists
      if (!isOfficialUploader && !isVerified) {
        if ((item.playback_count ?? 0) < 500) continue;
        if (hasUnrelatedExtraTitleTokens(item.title, cleanTitleRaw, artist)) continue;
      }

      const hasTargetDur = Boolean(targetDurationSec && targetDurationSec > 60);
      const durDiff = hasTargetDur ? Math.abs(durSec - targetDurationSec!) : 0;
      const isExactOfficial = isOfficialUploader && normCandTitle === cleanTitle;
      const maxDurDiff = isExactOfficial && durSec >= 100 ? 20 : 15;
      if (hasTargetDur && durDiff > maxDurDiff) {
        continue;
      }
      if (!isOfficialUploader && !hasTargetDur && durSec < 110) continue;

      let score = 0;
      if (isOfficialUploader) score += 80;
      if (isVerified) score += 25;
      if (preferHighBitrate) {
        score += tr.format?.protocol === 'hls' ? 20 : 10;
      } else {
        score += tr.format?.protocol === 'progressive' ? 20 : 12;
      }
      if (normCandTitle === cleanTitle) score += 45;
      else if (normCandTitle.includes(cleanTitle)) score += 20;
      if (/\b(original|audio|official|oficial|studio)\b/i.test(item.title)) score += 18;
      if (normCandUser === primaryArtist) score += 35;
      if (hasTargetDur) {
        if (durDiff <= 3) score += 60;
        else if (durDiff <= 8) score += 35;
        else if (durDiff <= 15) score += 10;
        else score -= 30;
      }
      const extraLen = Math.max(0, normCandTitle.length - cleanTitle.length - primaryArtist.length);
      score -= Math.min(25, Math.floor(extraLen / 8));
      score += Math.min(18, Math.log10(Math.max(10, item.playback_count ?? 10)) * 2.8);
      scored.push({ track: item, tr, score });
    }

    if (scored.length === 0) {
      if (scSearchNegativeCache.size > 1000) {
        const oldest = scSearchNegativeCache.keys().next().value;
        if (oldest) scSearchNegativeCache.delete(oldest);
      }
      scSearchNegativeCache.set(negKey, Date.now() + SC_SEARCH_NEG_TTL_MS);
      return null;
    }
    scored.sort((a, b) => b.score - a.score);
    const best = scored[0];
    const scId = String(best.track.id);
    const durationSec = Math.round((best.track.full_duration ?? best.track.duration ?? 0) / 1000);
    const isProgressive = best.tr.format?.protocol === 'progressive';
    if (scTrackMetaCache.size > 500) {
      const oldest = scTrackMetaCache.keys().next().value;
      if (oldest) scTrackMetaCache.delete(oldest);
    }
    scTrackMetaCache.set(scId, {
      scId,
      transcodingUrl: best.tr.url!,
      isProgressive,
      durationSec,
      savedAtMs: Date.now(),
    });
    return {
      scId,
      streamUrl: `/api/music/sc-stream?id=${scId}`,
      durationSec,
      formatLabel: isProgressive ? 'MP3 · Completa' : 'AAC 160 · Completa',
      sampleRateLabel: 'Streaming · Completa',
    };
  } catch {
    return null;
  }
}

async function resolveScPlaylist(
  scId: string,
): Promise<{ initUrl: string; segUrls: string[]; segDurations: number[] } | null> {
  const cached = scPlaylistCache.get(scId);
  if (cached && cached.expiresAt > Date.now()) {
    return { initUrl: cached.initUrl, segUrls: cached.segUrls, segDurations: cached.segDurations };
  }
  const pending = scPlaylistInFlight.get(scId);
  if (pending) return pending;

  const task = (async (): Promise<{ initUrl: string; segUrls: string[]; segDurations: number[] } | null> => {
    try {
      let clientId = await getSoundCloudClientId();
      if (!clientId) return null;

      let meta = scTrackMetaCache.get(scId);
      if (!meta) {
        let trRes = await fetch(
          `https://api-v2.soundcloud.com/tracks/${encodeURIComponent(scId)}?client_id=${encodeURIComponent(clientId)}`,
          { headers: { 'User-Agent': USER_AGENT }, signal: AbortSignal.timeout(4500) },
        );
        if (trRes.status === 401 || trRes.status === 403) {
          clientId = await getSoundCloudClientId(true);
          if (!clientId) return null;
          trRes = await fetch(
            `https://api-v2.soundcloud.com/tracks/${encodeURIComponent(scId)}?client_id=${encodeURIComponent(clientId)}`,
            { headers: { 'User-Agent': USER_AGENT }, signal: AbortSignal.timeout(4500) },
          );
        }
        if (!trRes.ok) return null;
        const raw = (await trRes.json()) as SoundCloudTrackRaw;
        const tr = pickBestScTranscoding(raw);
        if (!tr?.url) return null;
        meta = {
          scId,
          transcodingUrl: tr.url,
          isProgressive: tr.format?.protocol === 'progressive',
          durationSec: Math.round((raw.full_duration ?? raw.duration ?? 0) / 1000),
          savedAtMs: Date.now(),
        };
        scTrackMetaCache.set(scId, meta);
      }

      if (meta.isProgressive) {
        const progRes = await fetch(`${meta.transcodingUrl}?client_id=${encodeURIComponent(clientId)}`, {
          headers: { 'User-Agent': USER_AGENT },
          signal: AbortSignal.timeout(4500),
        });
        if (!progRes.ok) return null;
        const progJson = (await progRes.json()) as { url?: string };
        if (!progJson.url) return null;
        const result = { initUrl: '', segUrls: [progJson.url], segDurations: [meta.durationSec || 0] };
        scPlaylistCache.set(scId, { ...result, expiresAt: Date.now() + 10 * 60 * 1000 });
        return result;
      }

      let mRes = await fetch(`${meta.transcodingUrl}?client_id=${encodeURIComponent(clientId)}`, {
        headers: { 'User-Agent': USER_AGENT },
        signal: AbortSignal.timeout(4500),
      });
      if (mRes.status === 401 || mRes.status === 403) {
        clientId = await getSoundCloudClientId(true);
        if (!clientId) return null;
        mRes = await fetch(`${meta.transcodingUrl}?client_id=${encodeURIComponent(clientId)}`, {
          headers: { 'User-Agent': USER_AGENT },
          signal: AbortSignal.timeout(4500),
        });
      }
      if (!mRes.ok) return null;
      const mJson = (await mRes.json()) as { url?: string };
      if (!mJson.url) return null;

      const plRes = await fetch(mJson.url, {
        headers: { 'User-Agent': USER_AGENT },
        signal: AbortSignal.timeout(4500),
      });
      if (!plRes.ok) return null;
      const plText = await plRes.text();
      const parsed = parseHlsSegments(plText);
      if (!parsed) return null;

      if (scPlaylistCache.size > 200) {
        const oldest = scPlaylistCache.keys().next().value;
        if (oldest) scPlaylistCache.delete(oldest);
      }
      scPlaylistCache.set(scId, { ...parsed, expiresAt: Date.now() + 12 * 60 * 1000 });
      return parsed;
    } catch {
      return null;
    } finally {
      scPlaylistInFlight.delete(scId);
    }
  })();

  scPlaylistInFlight.set(scId, task);
  return task;
}

async function warmScIntro(scId: string): Promise<{ data: Buffer; contentType: string; savedAtMs: number } | null> {
  const existing = scIntroCache.get(scId);
  if (existing && Date.now() - existing.savedAtMs < 30 * 60 * 1000) return existing;
  const pending = scIntroInFlight.get(scId);
  if (pending) return pending;

  const task = (async () => {
    try {
      const playlist = await resolveScPlaylist(scId);
      if (!playlist || !playlist.initUrl || playlist.segUrls.length === 0) return null;
      const [initBuf, seg0Buf] = await Promise.all([
        fetch(playlist.initUrl, { headers: { 'User-Agent': USER_AGENT }, signal: AbortSignal.timeout(5000) })
          .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error('init'))))
          .then((b) => Buffer.from(b)),
        fetch(playlist.segUrls[0], { headers: { 'User-Agent': USER_AGENT }, signal: AbortSignal.timeout(5000) })
          .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error('seg0'))))
          .then((b) => Buffer.from(b)),
      ]);
      const entry = {
        data: Buffer.concat([initBuf, seg0Buf]),
        contentType: 'audio/mp4',
        savedAtMs: Date.now(),
      };
      if (scInitCache.size >= 64) {
        const oldest = scInitCache.keys().next().value;
        if (oldest) scInitCache.delete(oldest);
      }
      scInitCache.set(scId, { data: initBuf, savedAtMs: Date.now() });
      if (scIntroCache.size >= 48) {
        const oldest = scIntroCache.keys().next().value;
        if (oldest) scIntroCache.delete(oldest);
      }
      scIntroCache.set(scId, entry);
      return entry;
    } catch {
      return null;
    } finally {
      scIntroInFlight.delete(scId);
    }
  })();

  scIntroInFlight.set(scId, task);
  return task;
}

async function enrichTracksWithDirectStream(
  tracks: ApiTrack[],
  maxToEnrich = 8,
  opts?: { includeSoundCloud?: boolean; saavnTimeoutMs?: number; skipFallbackQuery?: boolean },
): Promise<ApiTrack[]> {
  const head = tracks.slice(0, maxToEnrich);
  const tail = tracks.slice(maxToEnrich);
  const includeSoundCloud = opts?.includeSoundCloud ?? true;
  const saavnTimeoutMs = opts?.saavnTimeoutMs ?? 2000;
  const skipFallbackQuery = opts?.skipFallbackQuery ?? false;

  const enrichedHead = await Promise.all(
    head.map(async (track) => {
      if (track.streamUrl) return track;
      try {
        const primaryQuery = buildCleanStreamQuery(track.title, track.artist) || `${track.title} ${track.artist}`;
        let candidates = await searchSaavn(primaryQuery, saavnTimeoutMs);
        let match = candidates.find((cand) =>
          isExactTrackMatch({
            targetTitle: track.title,
            targetArtist: track.artist,
            targetDurationSec: track.durationSec > 60 ? track.durationSec : undefined,
            candidateTitle: cand.title,
            candidateArtist: cand.artist,
            candidateDurationSec: cand.durationSec,
          }),
        );
        if (!match && !skipFallbackQuery) {
          const fallbackQuery = `${normalizeMatchText(track.title)} ${extractPrimaryArtistToken(track.artist)}`.trim();
          if (fallbackQuery && fallbackQuery !== primaryQuery) {
            candidates = await searchSaavn(fallbackQuery, Math.min(1800, saavnTimeoutMs));
            match = candidates.find((cand) =>
              isExactTrackMatch({
                targetTitle: track.title,
                targetArtist: track.artist,
                targetDurationSec: track.durationSec > 60 ? track.durationSec : undefined,
                candidateTitle: cand.title,
                candidateArtist: cand.artist,
                candidateDurationSec: cand.durationSec,
              }),
            );
          }
        }
        if (match?.streamUrl) {
          return {
            ...track,
            streamUrl: match.streamUrl,
            durationSec: match.durationSec > 60 ? match.durationSec : track.durationSec,
            formatLabel: 'AAC 320 · Completa',
            sampleRateLabel: 'Streaming HD · Completa',
          };
        }
        if (includeSoundCloud) {
          // Fallback: unencrypted full-length SoundCloud AAC/MP3 when track is missing from JioSaavn (e.g. Quiero más - La Pantera)
          const scMatch = await searchSoundCloudDirectTrack(
            track.title,
            track.artist,
            track.durationSec > 45 ? track.durationSec : undefined,
            2400,
          );
          if (scMatch?.streamUrl) {
            return {
              ...track,
              streamUrl: scMatch.streamUrl,
              durationSec: scMatch.durationSec > 60 ? scMatch.durationSec : track.durationSec,
              formatLabel: scMatch.formatLabel,
              sampleRateLabel: scMatch.sampleRateLabel,
            };
          }
        }
      } catch {
        // Keep YouTube Music full-length stream when lookups time out
      }
      return track;
    }),
  );

  return [...enrichedHead, ...tail];
}

async function fetchAudiusTrending(genre?: string): Promise<ApiTrack[]> {
  const params = new URLSearchParams({ limit: '16', app_name: 'MeloDix' });
  if (genre && genre !== 'Todos') {
    params.set('genre', genre);
  }
  const payload = await fetchJson<{ data?: AudiusTrackRaw[] }>(
    `https://api.audius.co/v1/tracks/trending?${params.toString()}`,
    undefined,
    2500,
  );
  return (payload.data ?? []).map(mapAudiusTrack).filter((t): t is ApiTrack => Boolean(t));
}

async function searchAudius(query: string, timeoutMs = 1200, limit = 10): Promise<ApiTrack[]> {
  const params = new URLSearchParams({ query, limit: String(limit), app_name: 'MeloDix' });
  const payload = await fetchJson<{ data?: AudiusTrackRaw[] }>(
    `https://api.audius.co/v1/tracks/search?${params.toString()}`,
    undefined,
    timeoutMs,
  );
  return (payload.data ?? []).map(mapAudiusTrack).filter((t): t is ApiTrack => Boolean(t));
}

function mapCatalogTrackToApiTrack(
  tr: CatalogTrackRecord,
  artist: CatalogArtistRecord | LatinArtistRecord,
  isLatin = false,
): ApiTrack {
  const fallbackGenre = 'primaryGenre' in artist ? artist.primaryGenre : artist.category;
  return {
    id: tr.id,
    canonicalId: tr.canonicalId,
    trackNumber: tr.trackNumber,
    title: tr.title,
    artist: tr.artist,
    collaborators: tr.collaborators ?? [],
    artistBrowseId: isLatin ? `lat-cat-${artist.slug}` : `es-cat-${artist.slug}`,
    album: tr.album,
    genre: tr.genre || fallbackGenre,
    durationSec: tr.durationSec > 0 ? tr.durationSec : 180,
    year: tr.year,
    releaseDate: tr.releaseDate,
    originallySingle: tr.originallySingle,
    singleReleaseDate: tr.singleReleaseDate,
    singleTitle: tr.singleTitle,
    coverUrl: tr.coverUrl || artist.avatarUrl,
    sourceType: 'stream',
    streamProvider: 'YouTube Music',
    isPreview: false,
    formatLabel: 'Audio HD · Completa',
    sampleRateLabel: isLatin
      ? `${'country' in artist ? artist.country : 'Latam'} · Completa`
      : 'Catálogo ES · Completa',
  };
}

interface ResolvedStreamMedia {
  ytVideoId?: string;
  altYtVideoIds?: string[];
  scTrackId?: string;
  saavnId?: string;
  audiusId?: string;
  streamUrl?: string;
  durationSec?: number;
  formatLabel?: string;
  sampleRateLabel?: string;
}

const resolvedMediaCache = new Map<string, ResolvedStreamMedia>();
const resolvedMediaInFlight = new Map<string, Promise<ResolvedStreamMedia | null>>();
const resolvedStreamInFlight = new Map<string, Promise<ResolvedStreamMedia | null>>();

function isUnwantedYtFallbackTitle(candidateTitle: string, targetTitle: string): boolean {
  const cand = candidateTitle.toLowerCase();
  const target = targetTitle.toLowerCase();
  const checks: Array<[RegExp, RegExp]> = [
    [/\b(reacci[oó]n|reaction|reacting|reacciona)\b/i, /\b(reacci[oó]n|reaction)\b/i],
    [
      /\b(type\s*beat|typebeat|free\s*beat|beat\s*uso\s*libre|instrumental|karaoke|pista|acapella|a\s*cappella)\b/i,
      /\b(beat|instrumental|karaoke|acapella)\b/i,
    ],
    [
      /\b(cover|tutorial|guitar|piano|drum\s*cover|parodia|parody|mashup|review|opini[oó]n)\b/i,
      /\b(cover|tutorial|parodia|mashup)\b/i,
    ],
    [
      /\b(slowed|sped\s*up|nightcore|8d\s*audio|bass\s*boosted|chopped|reverb|pitch(?:ed)?|underwater|muffled)\b/i,
      /\b(slowed|sped\s*up|nightcore|8d)\b/i,
    ],
    [
      /\b(filter\s*copy|filtrado|sin\s*copyright|copyright|reupload|tiktok|remake|bajada|subida)\b/i,
      /\b(filter|tiktok)\b/i,
    ],
    [/\b(remix|bootleg)\b/i, /\b(remix|bootleg)\b/i],
    [/\b(teaser|trailer|preview|adelanto|fragmento|snippet|short)\b/i, /\b(teaser|trailer|snippet)\b/i],
  ];
  for (const [badRe, allowRe] of checks) {
    if (badRe.test(cand) && !allowRe.test(target)) return true;
  }
  if (!/\s[x×]\s/i.test(target) && normTextHasMashupX(cand, target)) {
    return true;
  }
  return false;
}

function normTextHasMashupX(candidateLower: string, targetLower: string): boolean {
  const cleanTarget = targetLower.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').trim();
  if (!cleanTarget) return false;
  const beforeX = new RegExp(`\\S+\\s+[x×]\\s+${cleanTarget}`, 'i');
  const afterX = new RegExp(`${cleanTarget}\\s+[x×]\\s+\\S+`, 'i');
  return beforeX.test(candidateLower) || afterX.test(candidateLower);
}

type ServerProviderKey = 'saavn' | 'sc' | 'audius' | 'ytmusic' | 'ytweb';
const SERVER_PROVIDER_COOLDOWN_MS = 90 * 1000;
const serverProviderHealth = new Map<ServerProviderKey, { failures: number; lastFailMs: number }>();

function isServerProviderCooling(key: ServerProviderKey): boolean {
  const entry = serverProviderHealth.get(key);
  if (!entry || entry.failures < 2) return false;
  return Date.now() - entry.lastFailMs < SERVER_PROVIDER_COOLDOWN_MS;
}

function recordServerProviderResult(key: ServerProviderKey, ok: boolean): void {
  if (ok) {
    serverProviderHealth.delete(key);
    return;
  }
  const prev = serverProviderHealth.get(key);
  const within = prev && Date.now() - prev.lastFailMs < SERVER_PROVIDER_COOLDOWN_MS;
  serverProviderHealth.set(key, {
    failures: (within ? prev.failures : 0) + 1,
    lastFailMs: Date.now(),
  });
}

function scoreStudioPreference(title: string, artist: string): { score: number; kind: 'studio' | 'video' | 'lyrics'; badge: string } {
  const rawLower = title.toLowerCase();
  const artistLower = artist.toLowerCase();
  if (/-\s*topic/i.test(artistLower)) {
    return { score: 75, kind: 'studio', badge: 'Audio de estudio' };
  }
  if (/(official audio|audio oficial|studio audio|album version|provided to youtube)/i.test(rawLower)) {
    return { score: 70, kind: 'studio', badge: 'Audio de estudio' };
  }
  if (/(letra|lyrics|lyric video)/i.test(rawLower)) {
    return { score: 8, kind: 'lyrics', badge: 'Letra' };
  }
  if (/(v[ií]deo oficial|official video|official music video|music video|videoclip|\bmv\b)/i.test(rawLower)) {
    return { score: 22, kind: 'video', badge: 'Videoclip' };
  }
  if (/(visualizer|audio)/i.test(rawLower) && !/(video|videoclip|mv|live|vivo)/i.test(rawLower)) {
    return { score: 52, kind: 'studio', badge: 'Audio oficial' };
  }
  return { score: 34, kind: 'studio', badge: 'Audio' };
}

function collectAltYtVideoIds(params: {
  targetTitle: string;
  targetArtist: string;
  targetDurationSec?: number;
  candidates: ApiTrack[];
  excludeIds?: Set<string>;
  limit?: number;
}): string[] {
  const { targetTitle, targetArtist, targetDurationSec, candidates, excludeIds, limit = 5 } = params;
  const normTitle = normalizeMatchText(targetTitle);
  const primaryArtist = extractPrimaryArtistToken(targetArtist);
  const scored: Array<{ id: string; score: number }> = [];
  const seen = new Set<string>();

  for (const cand of candidates) {
    const vid = cand.ytVideoId;
    if (!vid || seen.has(vid) || excludeIds?.has(vid)) continue;
    seen.add(vid);
    if (cand.durationSec > 0 && cand.durationSec < 55) continue;
    if (isUnwantedYtFallbackTitle(cand.title, targetTitle)) continue;
    if (
      targetDurationSec &&
      targetDurationSec > 60 &&
      cand.durationSec > 60 &&
      Math.abs(cand.durationSec - targetDurationSec) > 45
    ) {
      continue;
    }

    const normCandTitle = normalizeMatchText(cand.title);
    const normCandArtist = normalizeMatchText(cand.artist);
    const combined = `${normCandTitle} ${normCandArtist}`;
    const hasTitle = Boolean(normTitle) && (normCandTitle.includes(normTitle) || combined.includes(normTitle));
    if (!hasTitle) continue;
    const hasArtist = !primaryArtist || combined.includes(primaryArtist);
    if (!hasArtist) continue;

    let score = scoreStudioPreference(cand.title, cand.artist).score;
    if (cand.artist.toLowerCase().includes(primaryArtist) && !/-\s*topic/i.test(cand.artist)) {
      score += 18;
    }
    if (targetDurationSec && targetDurationSec > 60 && cand.durationSec > 60) {
      const diff = Math.abs(cand.durationSec - targetDurationSec);
      if (diff <= 10) score += 45;
      else if (diff <= 20) score += 30;
      else if (diff <= 35) score += 12;
    }
    if (normCandTitle === normTitle) score += 15;
    scored.push({ id: vid, score });
  }

  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, limit).map((item) => item.id);
}

function dedupeTracks(lists: ApiTrack[][]): ApiTrack[] {
  const seenKeys = new Set<string>();
  const seenIds = new Set<string>();
  const out: ApiTrack[] = [];
  for (const list of lists) {
    for (const track of list) {
      if (seenIds.has(track.id)) continue;
      const key = `${normalizeMatchText(track.title)}::${normalizeMatchText(track.artist)}`;
      if (!seenKeys.has(key) && track.durationSec >= 35 && track.durationSec <= 1200) {
        seenIds.add(track.id);
        seenKeys.add(key);
        out.push(track);
      }
    }
  }
  return out;
}

export async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  app.use((_req: Request, res: Response, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader(
      'Permissions-Policy',
      'camera=(), microphone=(self), geolocation=(), payment=(), usb=()',
    );
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
    next();
  });
  app.use(express.json({ limit: '64kb' }));

  const firebaseServerAuth = loadFirebaseServerAuthConfig(APP_ROOT);
  const catalogSyncCooldowns = new Map<string, number>();
  const CATALOG_SYNC_COOLDOWN_MS = 5 * 60 * 1000;
  const catalogSyncRateLimiter = createIpRateLimiter({
    windowMs: 60_000,
    maxRequests: 6,
    message: 'Demasiadas sincronizaciones seguidas. Espera un minuto.',
  });
  const translateRateLimiter = createIpRateLimiter({
    windowMs: 60_000,
    maxRequests: 15,
    message: 'Demasiadas solicitudes de traducción. Espera un momento.',
  });
  const coverRateLimiter = createIpRateLimiter({
    windowMs: 60_000,
    maxRequests: 120,
    message: 'Demasiadas solicitudes de portadas. Espera un momento.',
  });

  const requireVerifiedFirebaseUser = async (
    req: Request,
    res: Response,
    next: express.NextFunction,
  ): Promise<void> => {
    const token = extractBearerToken(req);
    if (!token) {
      res.status(401).json({ error: 'Inicia sesión para actualizar la discografía.' });
      return;
    }
    const verified = await verifyFirebaseIdToken(token, firebaseServerAuth.projectId);
    if (!verified) {
      res.status(401).json({ error: 'Tu sesión no es válida o ha caducado. Inicia sesión de nuevo.' });
      return;
    }
    if (!verified.emailVerified) {
      res.status(403).json({ error: 'Necesitas una cuenta verificada para esta acción.' });
      return;
    }
    next();
  };

  const checkArtistSyncCooldown = (catalog: 'latin' | 'spanish', artistParam: string): number => {
    const now = Date.now();
    if (catalogSyncCooldowns.size > 500) {
      for (const [k, expiresAt] of catalogSyncCooldowns) {
        if (expiresAt <= now) catalogSyncCooldowns.delete(k);
      }
    }
    const key = `${catalog}:${artistParam.toLowerCase()}`;
    const expiresAt = catalogSyncCooldowns.get(key) ?? 0;
    if (expiresAt > now) {
      return Math.max(1, Math.ceil((expiresAt - now) / 1000));
    }
    catalogSyncCooldowns.set(key, now + CATALOG_SYNC_COOLDOWN_MS);
    return 0;
  };

  // Lightweight anti-bot rate limiter for metadata API routes (invisible to normal listeners)
  const apiRateBuckets = new Map<string, { count: number; resetAt: number }>();
  const API_RATE_WINDOW_MS = 60_000;
  const API_RATE_MAX_REQUESTS = 180;
  app.use('/api/music', (req: Request, res: Response, next) => {
    if (
      req.path === '/stream' ||
      req.path === '/sc-stream' ||
      req.path === '/cover' ||
      req.path === '/warm'
    ) {
      next();
      return;
    }
    const clientIp = getClientIp(req);
    const now = Date.now();
    if (apiRateBuckets.size > 2000) {
      for (const [k, v] of apiRateBuckets) {
        if (v.resetAt <= now) apiRateBuckets.delete(k);
      }
      if (apiRateBuckets.size > 2000) {
        const oldest = apiRateBuckets.keys().next().value;
        if (oldest) apiRateBuckets.delete(oldest);
      }
    }
    const bucket = apiRateBuckets.get(clientIp);
    if (!bucket || bucket.resetAt <= now) {
      apiRateBuckets.set(clientIp, { count: 1, resetAt: now + API_RATE_WINDOW_MS });
      next();
      return;
    }
    bucket.count += 1;
    if (bucket.count > API_RATE_MAX_REQUESTS) {
      res.setHeader('Retry-After', String(Math.ceil((bucket.resetAt - now) / 1000)));
      res.status(429).json({ error: 'Demasiadas peticiones seguidas. Espera un momento.' });
      return;
    }
    next();
  });

  // Lightweight gzip compression for JSON/text/JS/SVG responses (skips binary audio/image streams)
  app.use((req: Request, res: Response, next) => {
    if (
      req.method === 'HEAD' ||
      req.path === '/api/music/stream' ||
      req.path === '/api/music/sc-stream' ||
      req.path === '/api/music/cover'
    ) {
      next();
      return;
    }
    const accept = String(req.headers['accept-encoding'] || '');
    if (!/\bgzip\b/i.test(accept)) {
      next();
      return;
    }
    const origJson = res.json.bind(res);
    res.json = ((body: unknown) => {
      if (res.headersSent || res.getHeader('Content-Encoding')) {
        return origJson(body);
      }
      const raw = JSON.stringify(body);
      const buf = Buffer.from(raw, 'utf8');
      if (buf.length < 1024) {
        return origJson(body);
      }
      zlib.gzip(buf, (err, compressed) => {
        if (err || res.headersSent) {
          if (!res.headersSent) origJson(body);
          return;
        }
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.setHeader('Content-Encoding', 'gzip');
        res.setHeader('Vary', 'Accept-Encoding');
        res.setHeader('Content-Length', String(compressed.length));
        res.end(compressed);
      });
      return res;
    }) as typeof res.json;
    next();
  });

  // In-memory LRU/TTL cache for artist and album profiles (repeat opens drop from ~1.4s to ~3ms)
  const PROFILE_CACHE_MAX = 220;
  const artistProfileCache = new Map<string, { body: unknown; expiresAt: number }>();
  const albumProfileCache = new Map<string, { body: unknown; expiresAt: number }>();

  const attachProfileCache = (
    cache: Map<string, { body: unknown; expiresAt: number }>,
    ttlMs: number,
    skipRefreshParam = false,
  ) => {
    return (req: Request, res: Response, next: () => void) => {
      if (skipRefreshParam && req.query.refresh === '1') {
        next();
        return;
      }
      const idPart = typeof req.query.id === 'string' ? req.query.id.trim().slice(0, 80) : '';
      const namePart =
        typeof req.query.name === 'string' ? normalizeCatalogText(req.query.name.trim().slice(0, 100)) : '';
      const titlePart =
        typeof req.query.title === 'string' ? normalizeCatalogText(req.query.title.trim().slice(0, 120)) : '';
      const artistPart =
        typeof req.query.artist === 'string' ? normalizeCatalogText(req.query.artist.trim().slice(0, 120)) : '';
      const cacheKey = `${idPart}::${namePart}::${titlePart}::${artistPart}`;
      if (cacheKey === '::::::') {
        next();
        return;
      }
      const maxAgeSec = Math.max(60, Math.round(ttlMs / 1000));
      const hit = cache.get(cacheKey);
      if (hit && hit.expiresAt > Date.now()) {
        res.setHeader('Cache-Control', `public, max-age=${maxAgeSec}, stale-while-revalidate=3600`);
        res.setHeader('X-MeloDix-Cache', 'HIT');
        res.json(hit.body);
        return;
      }
      const prevJson = res.json.bind(res);
      res.json = ((body: unknown) => {
        if (
          res.statusCode >= 200 &&
          res.statusCode < 300 &&
          body &&
          typeof body === 'object' &&
          !('error' in (body as Record<string, unknown>))
        ) {
          if (cache.size >= PROFILE_CACHE_MAX) {
            const oldestKey = cache.keys().next().value;
            if (oldestKey) cache.delete(oldestKey);
          }
          cache.set(cacheKey, { body, expiresAt: Date.now() + ttlMs });
          res.setHeader('Cache-Control', `public, max-age=${maxAgeSec}, stale-while-revalidate=3600`);
          res.setHeader('X-MeloDix-Cache', 'MISS');
        }
        return prevJson(body);
      }) as typeof res.json;
      next();
    };
  };

  app.use('/api/music/artist', attachProfileCache(artistProfileCache, 15 * 60 * 1000, true));
  app.use('/api/music/album', attachProfileCache(albumProfileCache, 30 * 60 * 1000, false));

  app.post('/api/music/genres/resolve', async (req: Request, res: Response) => {
    const items = Array.isArray(req.body?.tracks) ? req.body.tracks.slice(0, 30) : [];
    const resolved: Record<string, string> = {};
    await Promise.all(
      items.map(async (item: unknown) => {
        if (!item || typeof item !== 'object') return;
        const rec = item as { key?: unknown; title?: unknown; artist?: unknown; album?: unknown };
        const title = typeof rec.title === 'string' ? rec.title.trim().slice(0, 120) : '';
        const artist = typeof rec.artist === 'string' ? rec.artist.trim().slice(0, 120) : '';
        const album = typeof rec.album === 'string' ? rec.album.trim().slice(0, 120) : undefined;
        const key = typeof rec.key === 'string' ? rec.key : `${artist.toLowerCase()}::${title.toLowerCase()}`;
        if (!title && !artist) return;
        const genre = await resolveRealMusicGenre(title, artist, album);
        if (genre && genre !== 'Música') {
          resolved[key] = genre;
        }
      }),
    );
    res.json({ resolved });
  });

  // First-10-seconds (~384 KB at 320kbps) in-RAM audio intro cache + seamless Range proxy
  const INTRO_CACHE_BYTES = 393216;
  const INTRO_CACHE_MAX_ITEMS = 96;
  const INTRO_CACHE_TTL_MS = 4 * 60 * 60 * 1000;

  interface IntroAudioChunk {
    data: Buffer;
    contentType: string;
    totalSize: number;
    savedAtMs: number;
  }

  const introChunkCache = new Map<string, IntroAudioChunk>();
  const introChunkInFlight = new Map<string, Promise<IntroAudioChunk | null>>();
  let introWarmActive = 0;
  const introWarmQueue: string[] = [];

  const isAllowedAudioProxyUrl = (rawUrl: string): URL | null => {
    try {
      const parsed = new URL(rawUrl);
      if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
      if (parsed.username || parsed.password) return null;
      const host = parsed.hostname.toLowerCase();
      const allowed =
        host === 'saavncdn.com' ||
        host.endsWith('.saavncdn.com') ||
        host === 'jiosaavn.com' ||
        host.endsWith('.jiosaavn.com') ||
        host === 'audius.co' ||
        host.endsWith('.audius.co') ||
        host.endsWith('.soundhelix.com') ||
        host === 'soundhelix.com' ||
        (parsed.protocol === 'https:' &&
          host.endsWith('.googlevideo.com') &&
          parsed.pathname === '/videoplayback');
      if (!allowed) return null;
      if (parsed.protocol === 'http:' && host.endsWith('saavncdn.com')) {
        parsed.protocol = 'https:';
      }
      return parsed;
    } catch {
      return null;
    }
  };

  const isAllowedAudioRedirectUrl = (rawUrl: string, originParsed: URL): URL | null => {
    const direct = isAllowedAudioProxyUrl(rawUrl);
    if (direct) return direct;
    try {
      const originHost = originParsed.hostname.toLowerCase();
      const isAudiusOrigin = originHost === 'audius.co' || originHost.endsWith('.audius.co');
      if (!isAudiusOrigin) return null;
      const redirected = new URL(rawUrl);
      if (redirected.protocol !== 'https:' || redirected.username || redirected.password) return null;
      const rHost = redirected.hostname.toLowerCase();
      // Audius creator nodes redirect audio streams to Cloudflare R2 signed URLs
      if (rHost.endsWith('.r2.cloudflarestorage.com')) {
        return redirected;
      }
      return null;
    } catch {
      return null;
    }
  };

  const storeIntroChunk = (key: string, chunk: IntroAudioChunk) => {
    const existing = introChunkCache.get(key);
    if (
      existing &&
      Date.now() - existing.savedAtMs <= INTRO_CACHE_TTL_MS &&
      existing.data.length > chunk.data.length
    ) {
      return;
    }
    if (introChunkCache.has(key)) {
      introChunkCache.delete(key);
    } else if (introChunkCache.size >= INTRO_CACHE_MAX_ITEMS) {
      const oldest = introChunkCache.keys().next().value;
      if (oldest) introChunkCache.delete(oldest);
    }
    introChunkCache.set(key, chunk);
  };

  const getValidIntroChunk = (key: string): IntroAudioChunk | null => {
    const existing = introChunkCache.get(key);
    if (!existing) return null;
    if (Date.now() - existing.savedAtMs > INTRO_CACHE_TTL_MS) {
      introChunkCache.delete(key);
      return null;
    }
    // Refresh LRU order
    introChunkCache.delete(key);
    introChunkCache.set(key, existing);
    return existing;
  };

  const warmIntroChunk = (rawUrl: string): Promise<IntroAudioChunk | null> => {
    const parsed = isAllowedAudioProxyUrl(rawUrl);
    if (!parsed) return Promise.resolve(null);
    const key = parsed.toString();
    const cached = getValidIntroChunk(key);
    if (cached) return Promise.resolve(cached);

    const pending = introChunkInFlight.get(key);
    if (pending) return pending;

    const promise = (async (): Promise<IntroAudioChunk | null> => {
      try {
        const res = await fetch(key, {
          headers: {
            Range: `bytes=0-${INTRO_CACHE_BYTES - 1}`,
            'User-Agent': 'Mozilla/5.0',
          },
          signal: AbortSignal.timeout(4500),
          redirect: 'follow',
        });
        if (!res.ok && res.status !== 206) return null;
        if (!isAllowedAudioRedirectUrl(res.url || key, parsed)) return null;
        const arrayBuf = await res.arrayBuffer();
        const data = Buffer.from(arrayBuf);
        if (data.length === 0) return null;

        let totalSize = data.length;
        const contentRange = res.headers.get('content-range');
        if (contentRange) {
          const match = /\/(\d+)\s*$/.exec(contentRange);
          if (match) totalSize = Number(match[1]);
        } else {
          const cl = Number(res.headers.get('content-length') || 0);
          if (Number.isFinite(cl) && cl >= data.length) totalSize = cl;
        }
        const contentType = res.headers.get('content-type') || 'audio/mp4';
        const chunk: IntroAudioChunk = {
          data: data.length > INTRO_CACHE_BYTES ? data.subarray(0, INTRO_CACHE_BYTES) : data,
          contentType,
          totalSize: Math.max(totalSize, data.length),
          savedAtMs: Date.now(),
        };
        storeIntroChunk(key, chunk);
        return chunk;
      } catch {
        return null;
      } finally {
        introChunkInFlight.delete(key);
      }
    })();

    introChunkInFlight.set(key, promise);
    return promise;
  };

  const pumpIntroWarmQueue = () => {
    while (introWarmActive < 3 && introWarmQueue.length > 0) {
      const nextUrl = introWarmQueue.shift()!;
      introWarmActive += 1;
      void warmIntroChunk(nextUrl).finally(() => {
        introWarmActive -= 1;
        pumpIntroWarmQueue();
      });
    }
  };

  const scheduleIntroWarm = (urls: Array<string | undefined | null>) => {
    for (const raw of urls) {
      if (!raw) continue;
      const scMatch = /^\/api\/music\/sc-stream\?id=(\d{4,14})$/.exec(raw.trim());
      if (scMatch) {
        void warmScIntro(scMatch[1]);
        continue;
      }
      const parsed = isAllowedAudioProxyUrl(raw);
      if (!parsed) continue;
      const key = parsed.toString();
      if (getValidIntroChunk(key) || introChunkInFlight.has(key) || introWarmQueue.includes(key)) {
        continue;
      }
      if (introWarmQueue.length < 24) {
        introWarmQueue.push(key);
      }
    }
    pumpIntroWarmQueue();
  };

  app.get('/api/music/sc-stream', async (req: Request, res: Response) => {
    const scId = typeof req.query.id === 'string' ? req.query.id.trim() : '';
    if (!/^\d{4,14}$/.test(scId)) {
      res.status(400).end('Invalid id');
      return;
    }

    if (req.query.warm === '1') {
      const existing = scFullBufferCache.get(scId) ?? scIntroCache.get(scId);
      if (existing) {
        res.json({ ok: true, cached: true });
        return;
      }
      void warmScIntro(scId);
      res.json({ ok: true, cached: false });
      return;
    }

    const rangeHeader = typeof req.headers.range === 'string' ? req.headers.range : '';
    const isHeadRequest = req.method === 'HEAD';
    const startSecRaw = typeof req.query.startSec === 'string' ? Number(req.query.startSec) : 0;
    const requestedStartSec =
      Number.isFinite(startSecRaw) && startSecRaw > 0 ? Math.max(0, startSecRaw) : 0;

    const serveScFullEntry = (
      entry: { data: Buffer; contentType: string; hits: number; lastAccessMs: number },
      cacheStatus: 'HIT' | 'MISS' = 'HIT',
    ) => {
      entry.hits += 1;
      entry.lastAccessMs = Date.now();
      const total = entry.data.length;
      const rangeMatch = /^bytes=(\d*)-(\d*)$/i.exec(rangeHeader.trim());
      if (rangeMatch) {
        const start = rangeMatch[1] ? Math.max(0, Number(rangeMatch[1])) : 0;
        const end = rangeMatch[2] ? Math.min(total - 1, Number(rangeMatch[2])) : total - 1;
        if (!Number.isFinite(start) || !Number.isFinite(end) || start >= total || end < start) {
          res.status(416).setHeader('Content-Range', `bytes */${total}`).end();
          return;
        }
        res.status(206);
        res.setHeader('Content-Type', entry.contentType);
        res.setHeader('Accept-Ranges', 'bytes');
        res.setHeader('Content-Range', `bytes ${start}-${end}/${total}`);
        res.setHeader('Content-Length', String(end - start + 1));
        res.setHeader('Cache-Control', 'public, max-age=3600');
        res.setHeader('X-MeloDix-Intro-Cache', cacheStatus);
        res.setHeader('X-MeloDix-Seekable', 'full');
        if (isHeadRequest) {
          res.end();
          return;
        }
        res.end(entry.data.subarray(start, end + 1));
        return;
      }
      res.status(200);
      res.setHeader('Content-Type', entry.contentType);
      res.setHeader('Accept-Ranges', 'bytes');
      res.setHeader('Content-Length', String(total));
      res.setHeader('Cache-Control', 'public, max-age=3600');
      res.setHeader('X-MeloDix-Intro-Cache', cacheStatus);
      res.setHeader('X-MeloDix-Seekable', 'full');
      if (isHeadRequest) {
        res.end();
        return;
      }
      res.end(entry.data);
    };

    // Fast path: full track already buffered in RAM -> instant HTTP 206 Range seeking
    const full = scFullBufferCache.get(scId);
    if (full && requestedStartSec === 0 && Date.now() - full.savedAtMs < 60 * 60 * 1000) {
      serveScFullEntry(full);
      return;
    }

    const abortController = new AbortController();
    const onClose = () => {
      if (!res.writableEnded) abortController.abort();
    };
    res.on('close', onClose);

    try {
      const playlist = await resolveScPlaylist(scId);
      if (!playlist || playlist.segUrls.length === 0) {
        if (!res.headersSent) res.status(404).end('Track unavailable');
        return;
      }

      // Progressive MP3 single-file path
      if (!playlist.initUrl) {
        const upstreamHeaders: Record<string, string> = { 'User-Agent': USER_AGENT };
        if (rangeHeader) upstreamHeaders.Range = rangeHeader;
        const upstream = await fetch(playlist.segUrls[0], {
          method: isHeadRequest ? 'HEAD' : 'GET',
          headers: upstreamHeaders,
          signal: abortController.signal,
          redirect: 'follow',
        });
        if (!upstream.ok && upstream.status !== 206) {
          if (!res.headersSent) res.status(upstream.status || 502).end();
          return;
        }
        res.status(upstream.status);
        res.setHeader('Content-Type', upstream.headers.get('content-type') || 'audio/mpeg');
        res.setHeader('Accept-Ranges', 'bytes');
        const cr = upstream.headers.get('content-range');
        const cl = upstream.headers.get('content-length');
        if (cr) res.setHeader('Content-Range', cr);
        if (cl) res.setHeader('Content-Length', cl);
        if (isHeadRequest) {
          res.end();
          return;
        }
        if (upstream.body) {
          const reader = upstream.body.getReader();
          try {
            while (!abortController.signal.aborted && !res.writableEnded && !res.destroyed) {
              const { done, value } = await reader.read();
              if (done) break;
              if (abortController.signal.aborted || res.writableEnded || res.destroyed) break;
              if (value && value.byteLength > 0 && !res.write(Buffer.from(value.buffer, value.byteOffset, value.byteLength))) {
                await new Promise<void>((resolve) => {
                  const doneDrain = () => resolve();
                  res.once('drain', doneDrain);
                  res.once('close', doneDrain);
                });
              }
            }
          } finally {
            reader.releaseLock();
          }
        }
        if (!res.writableEnded) res.end();
        return;
      }

      if (isHeadRequest) {
        res.status(200);
        res.setHeader('Content-Type', 'audio/mp4');
        res.setHeader('Accept-Ranges', 'bytes');
        res.setHeader('X-MeloDix-Seekable', 'segment');
        res.end();
        return;
      }

      // iOS Safari / WebKit sends `Range: bytes=0-1` (and follow-up Range requests) before playing audio.
      // Buffer the full fMP4 into RAM in parallel batches so Safari gets exact HTTP 206 Content-Range
      // and instant byte-range seeking with zero silence.
      const rangeMatchForFmp4 =
        requestedStartSec === 0 ? /^bytes=(\d*)-(\d*)$/i.exec(rangeHeader.trim()) : null;
      if (rangeMatchForFmp4) {
        const rangeStart = rangeMatchForFmp4[1] ? Number(rangeMatchForFmp4[1]) : 0;
        const rangeEnd = rangeMatchForFmp4[2] ? Number(rangeMatchForFmp4[2]) : null;
        const isTinyProbe = rangeStart === 0 && rangeEnd !== null && rangeEnd <= 65535;
        const isMidStreamRange = rangeStart > 0;
        if (isTinyProbe || isMidStreamRange) {
          const existedBefore = Boolean(scFullBufferCache.get(scId));
          let fullPromise = scFullInFlight.get(scId);
          if (!fullPromise) {
            fullPromise = (async () => {
              try {
                const cachedInit = scInitCache.get(scId);
                const initValid = Boolean(cachedInit && Date.now() - cachedInit.savedAtMs < 30 * 60 * 1000);
                const fetchBuf = (url: string): Promise<Buffer | null> =>
                  fetch(url, {
                    headers: { 'User-Agent': USER_AGENT },
                    signal: AbortSignal.timeout(3000),
                  })
                    .then((r) => (r.ok ? r.arrayBuffer() : null))
                    .then((b) => (b ? Buffer.from(b) : null))
                    .catch(() => null);

                const initBuf = initValid ? cachedInit!.data : await fetchBuf(playlist.initUrl!);
                if (!initBuf) return null;
                if (!initValid) {
                  if (scInitCache.size >= 64) {
                    const oldest = scInitCache.keys().next().value;
                    if (oldest) scInitCache.delete(oldest);
                  }
                  scInitCache.set(scId, { data: initBuf, savedAtMs: Date.now() });
                }

                const parts: Buffer[] = [initBuf];
                let totalLen = initBuf.length;
                const BATCH = 12;
                for (let i = 0; i < playlist.segUrls.length; i += BATCH) {
                  const batchUrls = playlist.segUrls.slice(i, i + BATCH);
                  const batchBufs = await Promise.all(batchUrls.map((u) => fetchBuf(u)));
                  for (const buf of batchBufs) {
                    if (!buf) return null;
                    parts.push(buf);
                    totalLen += buf.length;
                    if (totalLen >= 18 * 1024 * 1024) return null;
                  }
                }
                const combined = Buffer.concat(parts, totalLen);
                storeScFullBuffer(scId, combined, 'audio/mp4');
                return scFullBufferCache.get(scId) ?? null;
              } catch {
                return null;
              } finally {
                scFullInFlight.delete(scId);
              }
            })();
            scFullInFlight.set(scId, fullPromise);
          }

          const resolvedFull = await fullPromise;
          if (resolvedFull && !abortController.signal.aborted && !res.writableEnded && !res.destroyed) {
            serveScFullEntry(resolvedFull, existedBefore ? 'HIT' : 'MISS');
            return;
          }
        }
      }

      // Unencrypted fMP4 AAC HLS path: instant segment-level seeking via ?startSec=N
      const targetSeg = findSegmentForTime(
        playlist.segDurations,
        playlist.segUrls.length,
        requestedStartSec,
      );
      const isSegmentSeek = targetSeg.index > 0;

      // Prefetch helper that always swallows aborts so disconnecting mid-track never crashes Node
      const fetchSeg = (url: string): Promise<Buffer | null> =>
        fetch(url, { headers: { 'User-Agent': USER_AGENT }, signal: abortController.signal })
          .then((r) => (r.ok ? r.arrayBuffer() : null))
          .then((b) => (b ? Buffer.from(b) : null))
          .catch(() => null);

      let headChunk: Buffer | null = null;
      let introHit = false;
      if (!isSegmentSeek) {
        const cachedIntro = scIntroCache.get(scId);
        introHit = Boolean(cachedIntro && Date.now() - cachedIntro.savedAtMs < 30 * 60 * 1000);
        const introEntry = introHit ? cachedIntro! : await warmScIntro(scId);
        headChunk = introEntry?.data ?? null;
      } else {
        const cachedInit = scInitCache.get(scId);
        const initValid = Boolean(cachedInit && Date.now() - cachedInit.savedAtMs < 30 * 60 * 1000);
        const [initBuf, startSegBuf] = await Promise.all([
          initValid ? Promise.resolve(cachedInit!.data) : fetchSeg(playlist.initUrl),
          fetchSeg(playlist.segUrls[targetSeg.index]),
        ]);
        if (initBuf && !initValid) {
          if (scInitCache.size >= 64) {
            const oldest = scInitCache.keys().next().value;
            if (oldest) scInitCache.delete(oldest);
          }
          scInitCache.set(scId, { data: initBuf, savedAtMs: Date.now() });
        }
        if (initBuf && startSegBuf) {
          headChunk = Buffer.concat([initBuf, startSegBuf]);
        }
      }

      if (!headChunk) {
        if (!res.headersSent) res.status(502).end('Failed to load audio segment');
        return;
      }
      if (abortController.signal.aborted || res.writableEnded || res.destroyed) {
        return;
      }

      res.status(200);
      res.setHeader('Content-Type', 'audio/mp4');
      res.setHeader('Accept-Ranges', 'none');
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('X-MeloDix-Intro-Cache', introHit ? 'HIT' : 'MISS');
      res.setHeader('X-MeloDix-Seekable', 'segment');
      res.setHeader('X-MeloDix-Seek-Start', String(targetSeg.startSec));
      res.write(headChunk);

      const collected: Buffer[] = isSegmentSeek ? [] : [headChunk];
      let totalBytes = isSegmentSeek ? 0 : headChunk.length;
      let completedAll = !isSegmentSeek;

      const loopStartIdx = targetSeg.index + 1;
      const PREFETCH_WINDOW = 6;
      const inflightSegs = new Map<number, Promise<Buffer | null>>();
      const scheduleSegWindow = (fromIdx: number) => {
        const endIdx = Math.min(playlist.segUrls.length, fromIdx + PREFETCH_WINDOW);
        for (let k = fromIdx; k < endIdx; k += 1) {
          if (!inflightSegs.has(k)) {
            inflightSegs.set(k, fetchSeg(playlist.segUrls[k]));
          }
        }
      };
      scheduleSegWindow(loopStartIdx);

      for (let i = loopStartIdx; i < playlist.segUrls.length; i += 1) {
        if (abortController.signal.aborted || res.writableEnded || res.destroyed) {
          completedAll = false;
          break;
        }
        scheduleSegWindow(i + 1);
        const currPromise = inflightSegs.get(i) ?? fetchSeg(playlist.segUrls[i]);
        inflightSegs.delete(i);
        const segBuf = await currPromise;
        if (!segBuf || abortController.signal.aborted || res.writableEnded || res.destroyed) {
          completedAll = false;
          break;
        }
        if (!isSegmentSeek) {
          collected.push(segBuf);
          totalBytes += segBuf.length;
        }
        if (!res.write(segBuf)) {
          await new Promise<void>((resolve) => {
            const doneDrain = () => resolve();
            res.once('drain', doneDrain);
            res.once('close', doneDrain);
          });
        }
      }
      inflightSegs.clear();

      // Store full song in hot-priority RAM buffer (~3MB/track) for instant replay & byte-range seeking
      if (completedAll && totalBytes > 0 && totalBytes < 18 * 1024 * 1024) {
        storeScFullBuffer(scId, Buffer.concat(collected, totalBytes), 'audio/mp4');
      }

      if (!res.writableEnded) res.end();
    } catch {
      if (!res.headersSent) res.status(502).end();
      else if (!res.writableEnded) res.end();
    } finally {
      res.off('close', onClose);
    }
  });

  app.get('/api/music/warm', (req: Request, res: Response) => {
    const rawUrl = typeof req.query.url === 'string' ? req.query.url.trim() : '';
    const parsed = isAllowedAudioProxyUrl(rawUrl);
    if (!parsed) {
      res.status(400).json({ ok: false });
      return;
    }
    const key = parsed.toString();
    if (getValidIntroChunk(key)) {
      res.json({ ok: true, cached: true });
      return;
    }
    scheduleIntroWarm([key]);
    res.json({ ok: true, cached: false });
  });

  app.get('/api/music/stream', async (req: Request, res: Response) => {
    const rawUrl = typeof req.query.url === 'string' ? req.query.url.trim() : '';
    const parsed = isAllowedAudioProxyUrl(rawUrl);
    if (!parsed) {
      res.status(403).end('Host not allowed');
      return;
    }
    const targetUrl = parsed.toString();
    const isHeadRequest = req.method === 'HEAD';
    const rangeHeader = typeof req.headers.range === 'string' ? req.headers.range : '';
    let reqStart = 0;
    let reqEnd: number | null = null;
    const rangeMatch = /^bytes=(\d*)-(\d*)$/i.exec(rangeHeader.trim());
    if (rangeMatch) {
      reqStart = rangeMatch[1] ? Number(rangeMatch[1]) : 0;
      reqEnd = rangeMatch[2] ? Number(rangeMatch[2]) : null;
      if (!Number.isFinite(reqStart) || reqStart < 0) reqStart = 0;
      if (reqEnd !== null && (!Number.isFinite(reqEnd) || reqEnd < reqStart)) reqEnd = null;
    }
    const hasValidRange = Boolean(rangeMatch);

    const abortController = new AbortController();
    const onClose = () => {
      if (!res.writableEnded) {
        abortController.abort();
      }
    };
    res.on('close', onClose);

    const pipeReadable = async (body: ReadableStream<Uint8Array>, onChunk?: (buf: Buffer) => void) => {
      const reader = body.getReader();
      try {
        while (!abortController.signal.aborted && !res.writableEnded && !res.destroyed) {
          const { done, value } = await reader.read();
          if (done) break;
          if (abortController.signal.aborted || res.writableEnded || res.destroyed) break;
          if (!value || value.byteLength === 0) continue;
          const buf = Buffer.from(value.buffer, value.byteOffset, value.byteLength);
          onChunk?.(buf);
          if (!res.write(buf)) {
            await new Promise<void>((resolve) => {
              const doneDrain = () => resolve();
              res.once('drain', doneDrain);
              res.once('close', doneDrain);
            });
          }
        }
      } finally {
        reader.releaseLock();
      }
    };

    try {
      const cached = getValidIntroChunk(targetUrl);
      if (cached && reqStart < cached.data.length) {
        const totalSize = cached.totalSize;
        const effectiveEnd = reqEnd !== null ? Math.min(reqEnd, totalSize - 1) : totalSize - 1;
        const contentLength = Math.max(0, effectiveEnd - reqStart + 1);
        const cachedEnd = Math.min(effectiveEnd + 1, cached.data.length);

        res.status(hasValidRange ? 206 : 200);
        res.setHeader('Content-Type', cached.contentType);
        res.setHeader('Accept-Ranges', 'bytes');
        res.setHeader('Content-Length', String(contentLength));
        res.setHeader('Cache-Control', 'public, max-age=3600');
        res.setHeader('X-MeloDix-Intro-Cache', 'HIT');
        if (hasValidRange) {
          res.setHeader('Content-Range', `bytes ${reqStart}-${effectiveEnd}/${totalSize}`);
        }
        if (isHeadRequest) {
          res.end();
          return;
        }
        // Serve first ~10 seconds straight from RAM in <2ms
        res.write(cached.data.subarray(reqStart, cachedEnd));

        // Seamlessly continue streaming the rest of the song from the provider on the exact same response
        if (effectiveEnd >= cached.data.length && !abortController.signal.aborted) {
          const fetchTail = () =>
            fetch(targetUrl, {
              headers: {
                Range: `bytes=${cached.data.length}-${effectiveEnd}`,
                'User-Agent': 'Mozilla/5.0',
              },
              signal: abortController.signal,
              redirect: 'follow',
            });
          let tailRes = await fetchTail().catch(() => null);
          if (
            (!tailRes || (!tailRes.ok && tailRes.status !== 206)) &&
            !abortController.signal.aborted
          ) {
            tailRes = await fetchTail().catch(() => null);
          }
          if (
            !tailRes ||
            (!tailRes.ok && tailRes.status !== 206) ||
            !tailRes.body ||
            !isAllowedAudioRedirectUrl(tailRes.url || targetUrl, parsed)
          ) {
            // Destroy instead of res.end() so clients detect truncation rather than ending the track at ~0:10
            if (!res.writableEnded) res.destroy();
            return;
          }
          if (tailRes.status === 206) {
            await pipeReadable(tailRes.body);
          } else if (tailRes.status === 200) {
            // Upstream ignored Range: skip the already-sent intro bytes instead of duplicating them
            let toSkip = cached.data.length;
            const reader = tailRes.body.getReader();
            try {
              while (!abortController.signal.aborted) {
                const { done, value } = await reader.read();
                if (done) break;
                if (!value || value.byteLength === 0) continue;
                let buf = Buffer.from(value.buffer, value.byteOffset, value.byteLength);
                if (toSkip > 0) {
                  if (buf.length <= toSkip) {
                    toSkip -= buf.length;
                    continue;
                  }
                  buf = buf.subarray(toSkip);
                  toSkip = 0;
                }
                if (!res.write(buf)) {
                  await new Promise<void>((resolve) => {
                    const doneDrain = () => resolve();
                    res.once('drain', doneDrain);
                    res.once('close', doneDrain);
                  });
                }
              }
            } finally {
              reader.releaseLock();
            }
          }
        }
        if (!res.writableEnded) res.end();
        return;
      }

      // Cache miss or seek past intro — stream directly from provider and capture first 10s if starting at 0
      const upstreamHeaders: Record<string, string> = { 'User-Agent': 'Mozilla/5.0' };
      if (hasValidRange) upstreamHeaders.Range = rangeHeader;
      const upstream = await fetch(targetUrl, {
        method: isHeadRequest ? 'HEAD' : 'GET',
        headers: upstreamHeaders,
        signal: abortController.signal,
        redirect: 'follow',
      });
      if (!upstream.ok && upstream.status !== 206) {
        if (!res.headersSent) res.status(upstream.status || 502).end();
        return;
      }
      if (!isAllowedAudioRedirectUrl(upstream.url || targetUrl, parsed)) {
        if (!res.headersSent) res.status(403).end();
        return;
      }

      const contentType = upstream.headers.get('content-type') || 'audio/mp4';
      const contentRange = upstream.headers.get('content-range');
      const contentLength = upstream.headers.get('content-length');
      res.status(upstream.status);
      res.setHeader('Content-Type', contentType);
      res.setHeader('Accept-Ranges', 'bytes');
      res.setHeader('Cache-Control', 'public, max-age=3600');
      res.setHeader('X-MeloDix-Intro-Cache', 'MISS');
      if (contentRange) res.setHeader('Content-Range', contentRange);
      if (contentLength) res.setHeader('Content-Length', contentLength);
      if (isHeadRequest) {
        res.end();
        return;
      }

      const shouldCaptureIntro =
        reqStart === 0 &&
        (reqEnd === null || reqEnd >= 16383) &&
        (upstream.status === 200 || (upstream.status === 206 && Boolean(contentRange?.startsWith('bytes 0-'))));
      const captureParts: Buffer[] = [];
      let captureBytes = 0;

      if (upstream.body) {
        await pipeReadable(
          upstream.body,
          shouldCaptureIntro
            ? (buf) => {
                if (captureBytes >= INTRO_CACHE_BYTES) return;
                const remaining = INTRO_CACHE_BYTES - captureBytes;
                const slice = buf.length > remaining ? buf.subarray(0, remaining) : buf;
                captureParts.push(Buffer.from(slice));
                captureBytes += slice.length;
              }
            : undefined,
        );
      }

      if (shouldCaptureIntro && captureBytes > 0) {
        let totalSize = captureBytes;
        if (contentRange) {
          const m = /\/(\d+)\s*$/.exec(contentRange);
          if (m) totalSize = Number(m[1]);
        } else if (contentLength) {
          const cl = Number(contentLength);
          if (Number.isFinite(cl) && cl >= captureBytes) totalSize = cl;
        }
        // Only cache a real intro chunk (or full tiny file), never a 2-byte Range probe
        if (captureBytes >= 16384 || captureBytes === totalSize) {
          storeIntroChunk(targetUrl, {
            data: Buffer.concat(captureParts, captureBytes),
            contentType,
            totalSize: Math.max(totalSize, captureBytes),
            savedAtMs: Date.now(),
          });
        }
      }

      if (!res.writableEnded) res.end();
    } catch {
      if (!res.headersSent) {
        res.status(502).end();
      } else if (!res.writableEnded) {
        res.end();
      }
    } finally {
      res.off('close', onClose);
    }
  });

  const exploreCache = new Map<string, { payload: Record<string, unknown>; expiresAt: number; staleAt: number }>();
  const exploreInFlight = new Map<string, Promise<Record<string, unknown>>>();

  async function buildExplorePayload(genre?: string): Promise<Record<string, unknown>> {
    const [homeRes, urbanHitsRes, globalHitsRes, audiusRes] = await Promise.allSettled([
      fetchYouTubeMusicHome(),
      searchYouTubeMusic('éxitos urbanos 2026', 16, 'songs', 1800),
      searchYouTubeMusic('top hits pop electrónica 2026', 16, 'songs', 1800),
      fetchAudiusTrending(genre),
    ]);

    const homeTracks = homeRes.status === 'fulfilled' ? homeRes.value : [];
    const urbanHits = urbanHitsRes.status === 'fulfilled' ? urbanHitsRes.value : [];
    const globalHits = globalHitsRes.status === 'fulfilled' ? globalHitsRes.value : [];
    const audius = audiusRes.status === 'fulfilled' ? audiusRes.value : [];

    let combinedCharts = dedupeTracks([urbanHits, globalHits, homeTracks]);
    let rawMixes = dedupeTracks([homeTracks, urbanHits, globalHits]).slice(0, 9);

    if (combinedCharts.length < 6) {
      const dzFallback = await searchDeezer(
        genre && genre !== 'Todos' ? genre : 'éxitos latinos 2026',
        16,
        1500,
      );
      combinedCharts = dedupeTracks([combinedCharts, dzFallback.tracks]);
      rawMixes = dedupeTracks([rawMixes, dzFallback.tracks]).slice(0, 9);
    }

    // Fast bounded direct-stream enrichment (skip slow SoundCloud scrapes during initial HTTP response)
    const toEnrich = dedupeTracks([combinedCharts.slice(0, 8), rawMixes.slice(0, 6)]);
    const enrichedUnion = await Promise.race([
      enrichTracksWithDirectStream(toEnrich, Math.min(8, toEnrich.length), {
        includeSoundCloud: false,
        saavnTimeoutMs: 1100,
        skipFallbackQuery: true,
      }),
      new Promise<ApiTrack[]>((resolve) => setTimeout(() => resolve(toEnrich), 1300)),
    ]);
    const streamById = new Map<string, ApiTrack>();
    for (const item of enrichedUnion) {
      if (item.streamUrl) streamById.set(item.id, item);
    }
    const applyStream = (t: ApiTrack): ApiTrack => streamById.get(t.id) ?? t;
    const enrichedCharts = combinedCharts.map(applyStream);
    const enrichedMixes = rawMixes.map(applyStream);

    const featured = enrichedCharts[0] ?? audius[0] ?? null;
    const moreForYou = enrichedCharts.slice(1, 4);
    const forgottenFavorites = dedupeTracks([globalHits.slice(3), urbanHits.slice(4), audius]).slice(0, 8);

    const payload: Record<string, unknown> = {
      featured,
      moreForYou,
      mixes: enrichedMixes,
      forgottenFavorites,
      charts: enrichedCharts,
      audius,
      partialError: enrichedCharts.length === 0 && audius.length === 0,
    };

    if (!payload.partialError) {
      const cacheKey = genre && genre !== 'Todos' ? genre.toLowerCase() : 'all';
      const now = Date.now();
      if (exploreCache.size >= 40 && !exploreCache.has(cacheKey)) {
        const oldest = exploreCache.keys().next().value;
        if (oldest) exploreCache.delete(oldest);
      }
      exploreCache.set(cacheKey, {
        payload,
        staleAt: now + 3 * 60 * 1000,
        expiresAt: now + 15 * 60 * 1000,
      });
    }

    scheduleIntroWarm([
      featured?.streamUrl,
      ...moreForYou.map((t) => t.streamUrl),
      ...enrichedCharts.slice(0, 10).map((t) => t.streamUrl),
      ...enrichedMixes.slice(0, 6).map((t) => t.streamUrl),
      ...audius.slice(0, 4).map((t) => t.streamUrl),
    ]);

    return payload;
  }

  function getOrRefreshExplore(genre?: string): Promise<Record<string, unknown>> {
    const cacheKey = genre && genre !== 'Todos' ? genre.toLowerCase() : 'all';
    const existing = exploreInFlight.get(cacheKey);
    if (existing) return existing;
    const task = buildExplorePayload(genre).finally(() => {
      exploreInFlight.delete(cacheKey);
    });
    exploreInFlight.set(cacheKey, task);
    return task;
  }

  app.get('/api/music/explore', async (req: Request, res: Response) => {
    const genre = typeof req.query.genre === 'string' ? req.query.genre.slice(0, 40) : undefined;
    const cacheKey = genre && genre !== 'Todos' ? genre.toLowerCase() : 'all';
    const cached = exploreCache.get(cacheKey);
    const now = Date.now();

    if (cached && now < cached.expiresAt) {
      res.setHeader('Cache-Control', 'public, max-age=60, stale-while-revalidate=300');
      res.json(cached.payload);
      if (now >= cached.staleAt) {
        void getOrRefreshExplore(genre);
      }
      return;
    }

    const payload = await getOrRefreshExplore(genre);
    res.setHeader('Cache-Control', 'public, max-age=60, stale-while-revalidate=300');
    res.json(payload);
  });

  app.get('/api/catalog/spanish/artists', (req: Request, res: Response) => {
    const category = typeof req.query.category === 'string' ? req.query.category.trim().slice(0, 40) : undefined;
    const query = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 80) : undefined;
    res.json(spanishCatalogStore.getOverview(category, query));
  });

  app.get('/api/catalog/latin/artists', (req: Request, res: Response) => {
    const country = typeof req.query.country === 'string' ? req.query.country.trim().slice(0, 50) : undefined;
    const genre = typeof req.query.genre === 'string' ? req.query.genre.trim().slice(0, 60) : undefined;
    const q = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 80) : undefined;
    res.json(latinCatalogStore.getOverview({ country, genre, q }));
  });

  app.get('/api/catalog/latin/collaborations', (req: Request, res: Response) => {
    const country = typeof req.query.country === 'string' ? req.query.country.trim().slice(0, 50) : undefined;
    const genre = typeof req.query.genre === 'string' ? req.query.genre.trim().slice(0, 60) : undefined;
    const q = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 80) : undefined;
    const rawKind = typeof req.query.kind === 'string' ? req.query.kind : 'all';
    const kind =
      rawKind === 'collabs' || rawKind === 'singles' || rawKind === 'sessions' ? rawKind : 'all';
    const limit = Number(req.query.limit) || 60;

    const items = latinCatalogStore.getCollaborationsAndSingles({ country, genre, q, kind, limit });
    res.json({
      items: items.map(({ artist, track, releaseType }) => ({
        track: mapCatalogTrackToApiTrack(track, artist, true),
        primaryArtist: artist.name,
        primaryArtistSlug: artist.slug,
        country: artist.country,
        releaseType,
      })),
    });
  });

  app.post(
    '/api/catalog/latin/sync',
    catalogSyncRateLimiter,
    requireVerifiedFirebaseUser,
    async (req: Request, res: Response) => {
      const artistParam = typeof req.query.artist === 'string' ? req.query.artist.trim().slice(0, 80) : '';
      if (!artistParam) {
        res.status(400).json({ error: 'Se requiere el parámetro artist.' });
        return;
      }
      const retryAfter = checkArtistSyncCooldown('latin', artistParam);
      if (retryAfter > 0) {
        res.setHeader('Retry-After', String(retryAfter));
        res.status(429).json({ error: 'Este artista se sincronizó hace poco. Inténtalo más tarde.' });
        return;
      }
      const prevCount = latinCatalogStore.findArtist(artistParam)?.releaseCount ?? 0;
      const artist = await latinCatalogStore.hydrateArtist(artistParam, true);
      if (!artist) {
        res.status(404).json({ error: 'Artista no encontrado en el catálogo latinoamericano.' });
        return;
      }
      res.json({
        slug: artist.slug,
        name: artist.name,
        country: artist.country,
        addedReleases: Math.max(0, artist.releaseCount - prevCount),
        releaseCount: artist.releaseCount,
        uniqueTrackCount: artist.uniqueTrackCount,
      });
    },
  );

  app.post(
    '/api/catalog/spanish/sync',
    catalogSyncRateLimiter,
    requireVerifiedFirebaseUser,
    async (req: Request, res: Response) => {
      const artistParam = typeof req.query.artist === 'string' ? req.query.artist.trim().slice(0, 80) : '';
      if (!artistParam) {
        res.status(400).json({ error: 'Se requiere el parámetro artist.' });
        return;
      }
      const retryAfter = checkArtistSyncCooldown('spanish', artistParam);
      if (retryAfter > 0) {
        res.setHeader('Retry-After', String(retryAfter));
        res.status(429).json({ error: 'Este artista se sincronizó hace poco. Inténtalo más tarde.' });
        return;
      }
      const result = await spanishCatalogStore.syncNewReleasesForArtist(artistParam);
      if (!result.artist) {
        res.status(404).json({ error: 'Artista no encontrado en el catálogo español.' });
        return;
      }
      res.json({
        slug: result.artist.slug,
        name: result.artist.name,
        addedReleases: result.addedReleases,
        releaseCount: result.artist.releaseCount,
        uniqueTrackCount: result.artist.uniqueTrackCount,
      });
    },
  );

  let cachedServerYtVisitorData: { value: string; expiresAt: number } | null = null;
  let inFlightServerYtVisitorData = false;
  const refreshServerYtVisitorData = () => {
    if (inFlightServerYtVisitorData) return;
    inFlightServerYtVisitorData = true;
    void fetch('https://www.youtube.com/youtubei/v1/visitor_id?prettyPrint=false', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        context: { client: { clientName: 'ANDROID_VR', clientVersion: '1.61.48', hl: 'es', gl: 'ES' } },
      }),
      signal: AbortSignal.timeout(2500),
    })
      .then((vr) => (vr.ok ? vr.json() : null))
      .then((vj) => {
        const vid = (vj as { responseContext?: { visitorData?: string } } | null)?.responseContext?.visitorData?.trim();
        if (vid && vid.length > 10) {
          cachedServerYtVisitorData = { value: vid, expiresAt: Date.now() + 30 * 60 * 1000 };
        }
      })
      .catch(() => {})
      .finally(() => {
        inFlightServerYtVisitorData = false;
      });
  };
  const getServerYtVisitorDataCached = (): string | null => {
    if (cachedServerYtVisitorData && cachedServerYtVisitorData.expiresAt > Date.now()) {
      return cachedServerYtVisitorData.value;
    }
    refreshServerYtVisitorData();
    return null;
  };

  app.get('/api/music/yt-stream', async (req: Request, res: Response) => {
    const videoId = typeof req.query.videoId === 'string' ? req.query.videoId.trim() : '';
    const altIds =
      typeof req.query.altVideoIds === 'string'
        ? req.query.altVideoIds
            .split(',')
            .map((id) => id.trim())
            .filter((id) => /^[a-zA-Z0-9_-]{6,20}$/.test(id) && id !== videoId)
            .slice(0, 4)
        : [];
    const preferCodec: 'opus' | 'aac' = req.query.codec === 'aac' ? 'aac' : 'opus';
    const rawBitrate = Number(req.query.bitrate);
    const targetBitrate: 96 | 160 | 320 = rawBitrate === 96 ? 96 : rawBitrate === 160 ? 160 : 320;
    if (!/^[a-zA-Z0-9_-]{6,20}$/.test(videoId)) {
      res.status(400).json({ error: 'Falta o es inválido videoId.' });
      return;
    }

    const clients = [
      {
        clientName: 'ANDROID_VR',
        clientVersion: '1.61.48',
        clientId: '28',
        userAgent:
          'com.google.android.apps.youtube.vr.oculus/1.61.48 (Linux; U; Android 12L; eureka-user Build/SQ3A.220605.009.A1) gzip',
        extra: { deviceMake: 'Oculus', deviceModel: 'Quest 3', androidSdkVersion: 32, osName: 'Android', osVersion: '12L' },
      },
      {
        clientName: 'IOS',
        clientVersion: '20.10.4',
        clientId: '5',
        userAgent: 'com.google.ios.youtube/20.10.4 (iPhone16,2; U; CPU iOS 18_3_2 like Mac OS X;)',
        extra: { deviceMake: 'Apple', deviceModel: 'iPhone16,2', osName: 'iPhone', osVersion: '18.3.2.22D82' },
      },
      {
        clientName: 'ANDROID',
        clientVersion: '20.10.38',
        clientId: '3',
        userAgent: 'com.google.android.youtube/20.10.38 (Linux; U; Android 15) gzip',
        extra: { androidSdkVersion: 35, osName: 'Android', osVersion: '15' },
      },
      {
        clientName: 'MWEB',
        clientVersion: '2.20250214.01.00',
        clientId: '2',
        userAgent:
          'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1',
        extra: {},
      },
    ];

    const cachedVisitorData = getServerYtVisitorDataCached();

    const firstNonNullResult = <T,>(promises: Array<Promise<T | null>>): Promise<T | null> =>
      new Promise((resolve) => {
        let remaining = promises.length;
        if (remaining === 0) {
          resolve(null);
          return;
        }
        let done = false;
        for (const p of promises) {
          p.then((val) => {
            if (done) return;
            if (val !== null) {
              done = true;
              resolve(val);
              return;
            }
            remaining -= 1;
            if (remaining === 0) {
              done = true;
              resolve(null);
            }
          }).catch(() => {
            if (done) return;
            remaining -= 1;
            if (remaining === 0) {
              done = true;
              resolve(null);
            }
          });
        }
      });

    const resolveWithClient = async (id: string, spec: (typeof clients)[number]) => {
      try {
        const r = await fetch('https://www.youtube.com/youtubei/v1/player?prettyPrint=false', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'User-Agent': spec.userAgent,
            'X-YouTube-Client-Name': spec.clientId,
            'X-YouTube-Client-Version': spec.clientVersion,
            ...(cachedVisitorData ? { 'X-Goog-Visitor-Id': cachedVisitorData } : {}),
          },
          body: JSON.stringify({
            context: {
              client: {
                clientName: spec.clientName,
                clientVersion: spec.clientVersion,
                hl: 'es',
                gl: 'ES',
                ...(cachedVisitorData ? { visitorData: cachedVisitorData } : {}),
                ...spec.extra,
              },
            },
            videoId: id,
            contentCheckOk: true,
            racyCheckOk: true,
          }),
          signal: AbortSignal.timeout(3000),
        });
        if (!r.ok) return null;
          const payload = (await r.json()) as {
            playabilityStatus?: { status?: string };
            videoDetails?: { lengthSeconds?: string };
            playerConfig?: { audioConfig?: { loudnessDb?: number; perceptualLoudnessDb?: number } };
            streamingData?: {
              hlsManifestUrl?: string;
              adaptiveFormats?: Array<{ url?: string; mimeType?: string; bitrate?: number }>;
            };
          };
          if (payload.playabilityStatus?.status !== 'OK') return null;
          const formats = (payload.streamingData?.adaptiveFormats ?? []).filter(
            (f) => Boolean(f.url) && (f.mimeType ?? '').startsWith('audio/'),
          );
          if (formats.length === 0) {
            const hlsUrl = payload.streamingData?.hlsManifestUrl?.trim();
            if (hlsUrl && /^https?:\/\//i.test(hlsUrl)) {
              const lenSec = Number(payload.videoDetails?.lengthSeconds);
              const rawLoudness =
                payload.playerConfig?.audioConfig?.loudnessDb ??
                payload.playerConfig?.audioConfig?.perceptualLoudnessDb;
              const loudnessDb =
                typeof rawLoudness === 'number' && Number.isFinite(rawLoudness) && rawLoudness >= -30 && rawLoudness <= 20
                  ? Math.round(rawLoudness * 100) / 100
                  : undefined;
              return {
                ytVideoId: id,
                streamUrl: hlsUrl,
                streamUserAgent: spec.userAgent,
                durationSec: Number.isFinite(lenSec) && lenSec > 10 ? Math.round(lenSec) : undefined,
                loudnessDb,
                formatLabel: 'HLS · Completa',
                sampleRateLabel: 'YouTube Music · Completa',
              };
            }
            return null;
          }
          const sorted = [...formats].sort((a, b) => (b.bitrate ?? 0) - (a.bitrate ?? 0));
          const hqOpus = sorted.filter((f) => (f.mimeType ?? '').startsWith('audio/webm') && (f.bitrate ?? 0) >= 110000);
          const midOpus = sorted.filter(
            (f) => (f.mimeType ?? '').startsWith('audio/webm') && (f.bitrate ?? 0) >= 60000 && (f.bitrate ?? 0) < 115000,
          );
          const anyOpus = sorted.filter((f) => (f.mimeType ?? '').startsWith('audio/webm') && (f.bitrate ?? 0) >= 48000);
          const hqMp4 = sorted.filter(
            (f) =>
              (f.mimeType ?? '').startsWith('audio/mp4') &&
              !(f.mimeType ?? '').includes('mp4a.40.5') &&
              (f.bitrate ?? 0) >= 96000,
          );
          const anyMp4 = sorted.filter((f) => (f.mimeType ?? '').startsWith('audio/mp4'));
          const best =
            preferCodec === 'aac'
              ? hqMp4[0] ?? anyMp4[0] ?? hqOpus[0] ?? anyOpus[0] ?? sorted[0]
              : targetBitrate === 96
                ? midOpus[0] ?? hqOpus[0] ?? hqMp4[0] ?? anyOpus[0] ?? sorted[0]
                : hqOpus[0] ?? hqMp4[0] ?? anyOpus[0] ?? anyMp4[0] ?? sorted[0];
          if (!best?.url) return null;
          const rawLoudness =
            payload.playerConfig?.audioConfig?.loudnessDb ??
            payload.playerConfig?.audioConfig?.perceptualLoudnessDb;
          const loudnessDb =
            typeof rawLoudness === 'number' && Number.isFinite(rawLoudness) && rawLoudness >= -30 && rawLoudness <= 20
              ? Math.round(rawLoudness * 100) / 100
              : undefined;
          const lenSec = Number(payload.videoDetails?.lengthSeconds);
          const isOpus = (best.mimeType ?? '').startsWith('audio/webm');
          const kbps = Math.round((best.bitrate ?? 0) / 1000);
          return {
            ytVideoId: id,
            streamUrl: best.url,
            streamUserAgent: spec.userAgent,
            durationSec: Number.isFinite(lenSec) && lenSec > 10 ? Math.round(lenSec) : undefined,
            loudnessDb,
            formatLabel: isOpus ? (kbps >= 110 ? 'Opus · 160 kbps' : 'Opus · Ligero') : kbps >= 110 ? 'AAC · 128 kbps' : 'AAC · Completa',
            sampleRateLabel: 'YouTube Music · Completa',
          };
      } catch {
        return null;
      }
    };

    const cacheKey = `${videoId}:${preferCodec}:${targetBitrate}`;
    const cachedYtStream = ytStreamCache.get(cacheKey);
    if (cachedYtStream && cachedYtStream.expiresAt > Date.now()) {
      res.setHeader('Cache-Control', 'public, max-age=600');
      res.json(cachedYtStream.payload);
      return;
    }
    if (ytStreamNegativeCache.has(cacheKey)) {
      res.status(404).json({ error: 'Stream directo no disponible', cached: true });
      return;
    }

    const resolveId = (id: string) =>
      firstNonNullResult(clients.map((spec) => resolveWithClient(id, spec)));

    const storeYtCache = (payload: Record<string, unknown>) => {
      ytStreamNegativeCache.delete(cacheKey);
      if (ytStreamCache.size > 400) {
        const oldest = ytStreamCache.keys().next().value;
        if (oldest) ytStreamCache.delete(oldest);
      }
      ytStreamCache.set(cacheKey, { payload, expiresAt: Date.now() + 20 * 60 * 1000 });
    };

    const resolvedAny = await resolveConcurrencyLimiter.run(async () => {
      const primaryResolved = await resolveId(videoId);
      if (primaryResolved) return primaryResolved;
      if (altIds.length > 0) {
        return firstNonNullResult(altIds.map((candidateId) => resolveId(candidateId)));
      }
      return null;
    });
    if (resolvedAny) {
      storeYtCache(resolvedAny);
      res.setHeader('Cache-Control', 'public, max-age=600');
      res.json(resolvedAny);
      return;
    }
    ytStreamNegativeCache.mark(cacheKey);
    res.status(404).json({ error: 'Stream directo no disponible' });
  });

  app.get('/api/music/resolve', async (req: Request, res: Response) => {
    const title = typeof req.query.title === 'string' ? req.query.title.trim().slice(0, 140) : '';
    const artist = typeof req.query.artist === 'string' ? req.query.artist.trim().slice(0, 120) : '';
    const collab = typeof req.query.collab === 'string' ? req.query.collab.trim().slice(0, 120) : '';
    const preferRaw = typeof req.query.prefer === 'string' ? req.query.prefer : '';
    const qualityMode = req.query.quality === 'data' ? 'data' : 'high';
    const preferYt = preferRaw === 'yt';
    const preferAltYt = preferRaw === 'alt-yt';
    const preferStream = preferRaw === 'stream';
    const forceResolve = req.query.force === '1';
    const weakSignal =
      req.query.signal === 'weak' || (qualityMode === 'data' && Number(req.query.bitrate) === 96);
    const resolveDeadlineMs = weakSignal ? 2200 : 850;
    const scTrackIdRaw = typeof req.query.scTrackId === 'string' ? req.query.scTrackId.trim() : '';
    const knownScTrackId = /^[0-9]{4,16}$/.test(scTrackIdRaw) ? scTrackIdRaw : '';
    const audiusIdRaw = typeof req.query.audiusId === 'string' ? req.query.audiusId.trim() : '';
    const knownAudiusId = /^[A-Za-z0-9_-]{3,32}$/.test(audiusIdRaw) ? audiusIdRaw : '';
    const attachPermanentIds = <T extends ResolvedStreamMedia>(payload: T): T => {
      if (!payload?.streamUrl) return payload;
      let scTrackId = payload.scTrackId;
      let audiusId = payload.audiusId;
      if (!scTrackId && /\/api\/music\/sc-stream/i.test(payload.streamUrl)) {
        const m = /[?&]id=([0-9]{4,16})(?:&|$)/.exec(payload.streamUrl);
        if (m) scTrackId = m[1];
      }
      if (!audiusId) {
        const m = /audius\.co\/v1\/tracks\/([A-Za-z0-9_-]{3,32})\/stream/i.exec(payload.streamUrl);
        if (m) audiusId = m[1];
      }
      if (scTrackId === payload.scTrackId && audiusId === payload.audiusId) return payload;
      return {
        ...payload,
        ...(scTrackId ? { scTrackId } : {}),
        ...(audiusId ? { audiusId } : {}),
      };
    };
    const rawBitrate = Number(req.query.bitrate);
    const targetBitrate: 96 | 160 | 320 =
      rawBitrate === 96 ? 96 : rawBitrate === 160 ? 160 : qualityMode === 'data' ? 160 : 320;
    const adaptResolvedForQuality = <T extends ResolvedStreamMedia>(payload: T): T => {
      const withIds = attachPermanentIds(payload);
      if (!withIds?.streamUrl || !/saavncdn\.com|jiosaavn/i.test(withIds.streamUrl)) return withIds;
      if (qualityMode === 'data') {
        if (targetBitrate === 96) {
          const ultraLightUrl = withIds.streamUrl.replace(/_(?:320|160)(\.(?:mp4|m4a))(\?|$)/i, '_96$1$2');
          return {
            ...withIds,
            streamUrl: ultraLightUrl,
            formatLabel: ultraLightUrl !== withIds.streamUrl ? 'Audio Ligero · 96 kbps' : withIds.formatLabel,
          };
        }
        const lightUrl = withIds.streamUrl.replace(/_320(\.(?:mp4|m4a))(\?|$)/i, '_160$1$2');
        return {
          ...withIds,
          streamUrl: lightUrl,
          formatLabel: lightUrl !== withIds.streamUrl ? 'Audio Ligero · 160 kbps' : withIds.formatLabel,
        };
      }
      return withIds;
    };
    const durationHintRaw = Number(req.query.duration);
    const targetDurationSec =
      Number.isFinite(durationHintRaw) && durationHintRaw > 45 && durationHintRaw < 1200
        ? Math.round(durationHintRaw)
        : undefined;
    const excludeRaw = typeof req.query.exclude === 'string' ? req.query.exclude : '';
    const excludeIds = new Set(
      excludeRaw
        .split(',')
        .map((id) => id.trim())
        .filter((id) => /^[a-zA-Z0-9_-]{6,20}$/.test(id))
        .slice(0, 12),
    );

    if (!title || !artist) {
      res.status(400).json({ error: 'Faltan title o artist para resolver el audio.' });
      return;
    }

    const cacheKey = `${normalizeCatalogText(artist)}::${normalizeCatalogText(title)}`;
    const cached = resolvedMediaCache.get(cacheKey);

    // Direct permanent-ID fast path: skips all external search when the shared track directory already knows the ID
    if (!forceResolve && !preferYt && !preferAltYt && (knownScTrackId || knownAudiusId)) {
      const directPayload: ResolvedStreamMedia = knownScTrackId
        ? {
            ytVideoId: cached?.ytVideoId,
            altYtVideoIds: cached?.altYtVideoIds,
            scTrackId: knownScTrackId,
            streamUrl: `/api/music/sc-stream?id=${knownScTrackId}`,
            durationSec: targetDurationSec ?? cached?.durationSec,
            formatLabel: 'MP3 · Completa',
            sampleRateLabel: 'Streaming · Completa',
          }
        : {
            ytVideoId: cached?.ytVideoId,
            altYtVideoIds: cached?.altYtVideoIds,
            audiusId: knownAudiusId,
            streamUrl: `https://api.audius.co/v1/tracks/${encodeURIComponent(knownAudiusId)}/stream?app_name=MeloDix`,
            durationSec: targetDurationSec ?? cached?.durationSec,
            formatLabel: 'MP3 · Completa',
            sampleRateLabel: 'Streaming · Completa',
          };
      if (!cached?.streamUrl) {
        if (resolvedMediaCache.size > 1000 && !resolvedMediaCache.has(cacheKey)) {
          const oldest = resolvedMediaCache.keys().next().value;
          if (oldest) resolvedMediaCache.delete(oldest);
        }
        resolvedMediaCache.set(cacheKey, directPayload);
      }
      if (directPayload.streamUrl) scheduleIntroWarm([directPayload.streamUrl]);
      res.setHeader('Cache-Control', 'public, max-age=14400');
      res.json(adaptResolvedForQuality(directPayload));
      return;
    }
    const effectiveTargetDurationSec =
      targetDurationSec ??
      (cached?.durationSec && cached.durationSec > 45 && cached.durationSec < 1200
        ? Math.round(cached.durationSec)
        : undefined);
    const cachedStreamDurOk =
      !effectiveTargetDurationSec ||
      !cached?.durationSec ||
      Math.abs(cached.durationSec - effectiveTargetDurationSec) <= 25;
    const cachedYtUsable = Boolean(cached?.ytVideoId && !excludeIds.has(cached.ytVideoId));
    const cachedAltsUsable = (cached?.altYtVideoIds ?? []).filter((id) => !excludeIds.has(id));
    if (
      cached &&
      !preferAltYt &&
      ((preferYt && cachedYtUsable) ||
        (preferStream && cached.streamUrl && cachedStreamDurOk) ||
        (!preferYt && !preferStream && (cachedYtUsable || (cached.streamUrl && cachedStreamDurOk))))
    ) {
      const adapted = adaptResolvedForQuality({
        ...cached,
        ytVideoId: cachedYtUsable ? cached.ytVideoId : cachedAltsUsable[0],
        altYtVideoIds: cachedAltsUsable,
      });
      if (adapted.streamUrl) scheduleIntroWarm([adapted.streamUrl]);
      res.setHeader('Cache-Control', 'public, max-age=14400');
      res.json(adapted);
      return;
    }
    if (preferAltYt && cachedAltsUsable.length > 0 && excludeIds.size > 0) {
      const nextId = cachedAltsUsable[0];
      res.setHeader('Cache-Control', 'public, max-age=1800');
      res.json({
        ytVideoId: nextId,
        altYtVideoIds: cachedAltsUsable.slice(1),
        durationSec: cached?.durationSec,
        formatLabel: cached?.formatLabel ?? 'Audio HD · Completa',
        sampleRateLabel: cached?.sampleRateLabel ?? 'Streaming · Completa',
      });
      return;
    }

    if (preferStream && resolveStreamNegativeCache.has(cacheKey)) {
      res.status(404).json({ error: 'No se encontró una fuente reproducible para esta canción.', cached: true });
      return;
    }

    const inFlightMap = preferStream ? resolvedStreamInFlight : resolvedMediaInFlight;
    const existing = inFlightMap.get(cacheKey);
    if (existing && !preferYt && !preferAltYt && excludeIds.size === 0) {
      const resolved = await existing;
      if (!resolved) {
        res.status(404).json({ error: 'No se encontró una fuente reproducible para esta canción.' });
        return;
      }
      const adapted = adaptResolvedForQuality(resolved);
      if (adapted.streamUrl) scheduleIntroWarm([adapted.streamUrl]);
      res.setHeader('Cache-Control', 'public, max-age=3600');
      res.json(adapted);
      return;
    }

    const cleanSaavnQuery = buildCleanStreamQuery(title, artist) || `${title} ${artist}`;
    const shortArtistQuery = `${normalizeMatchText(title)} ${extractPrimaryArtistToken(artist)}`.trim();
    const queryText = collab ? `${cleanSaavnQuery} ${collab.split(',')[0]}` : cleanSaavnQuery;
    const runTask = () =>
      resolveConcurrencyLimiter.run(async (): Promise<ResolvedStreamMedia | null> => {
      try {
        const pickExactYt = (list: ApiTrack[]) => {
          const allowed = excludeIds.size > 0 ? list.filter((c) => !c.ytVideoId || !excludeIds.has(c.ytVideoId)) : list;
          const matches = allowed.filter((c) =>
            isExactTrackMatch({
              targetTitle: title,
              targetArtist: artist,
              targetDurationSec,
              candidateTitle: c.title,
              candidateArtist: c.artist,
              candidateDurationSec: c.durationSec,
            }),
          );
          if (matches.length <= 1) return matches[0];
          // Prefer studio audio (Topic / Official Audio) over music videos with spoken intros
          return [...matches].sort((a, b) => {
            const sa = scoreStudioPreference(a.title, a.artist).score;
            const sb = scoreStudioPreference(b.title, b.artist).score;
            if (sb !== sa) return sb - sa;
            if (targetDurationSec && targetDurationSec > 60) {
              return Math.abs((a.durationSec || 0) - targetDurationSec) - Math.abs((b.durationSec || 0) - targetDurationSec);
            }
            return 0;
          })[0];
        };

        const pickExactSaavn = (list: ApiTrack[]) =>
          list.find((cand) =>
            isExactTrackMatch({
              targetTitle: title,
              targetArtist: artist,
              targetDurationSec,
              candidateTitle: cand.title,
              candidateArtist: cand.artist,
              candidateDurationSec: cand.durationSec,
            }),
          );

        const buildResolved = (
          exactYt: ApiTrack | undefined,
          exactSaavn: ApiTrack | undefined,
          altYtVideoIds?: string[],
        ): ResolvedStreamMedia | null => {
          if (!exactYt && !exactSaavn && (!altYtVideoIds || altYtVideoIds.length === 0)) return null;
          const cleanAlts = (altYtVideoIds ?? []).filter(
            (id) => id && id !== exactYt?.ytVideoId && !excludeIds.has(id),
          );
          return {
            ytVideoId: exactYt?.ytVideoId ?? cleanAlts[0],
            ...(cleanAlts.length > 0 ? { altYtVideoIds: cleanAlts } : {}),
            streamUrl: exactSaavn?.streamUrl ?? exactYt?.streamUrl,
            durationSec:
              exactSaavn && exactSaavn.durationSec > 60
                ? exactSaavn.durationSec
                : exactYt?.durationSec,
            formatLabel: exactSaavn?.streamUrl
              ? 'AAC 320 · Completa'
              : exactYt?.formatLabel ?? 'Audio HD · Completa',
            sampleRateLabel: exactSaavn?.streamUrl
              ? 'Streaming HD · Completa'
              : exactYt?.sampleRateLabel ?? 'Streaming · Completa',
          };
        };

        const storeCache = (resolved: ResolvedStreamMedia | null) => {
          if (!resolved || (!resolved.ytVideoId && !resolved.streamUrl)) return;
          if (resolvedMediaCache.size > 1000) {
            const firstKey = resolvedMediaCache.keys().next().value;
            if (firstKey) resolvedMediaCache.delete(firstKey);
          }
          const prev = resolvedMediaCache.get(cacheKey);
          const mergedAlts = Array.from(
            new Set([...(resolved.altYtVideoIds ?? []), ...(prev?.altYtVideoIds ?? [])]),
          )
            .filter((id) => id && id !== (prev?.ytVideoId ?? resolved.ytVideoId))
            .slice(0, 6);
          resolvedMediaCache.set(cacheKey, {
            ytVideoId: prev?.ytVideoId ?? resolved.ytVideoId,
            ...(mergedAlts.length > 0 ? { altYtVideoIds: mergedAlts } : {}),
            streamUrl: resolved.streamUrl ?? prev?.streamUrl,
            durationSec: resolved.durationSec ?? prev?.durationSec,
            formatLabel: resolved.formatLabel ?? prev?.formatLabel,
            sampleRateLabel: resolved.sampleRateLabel ?? prev?.sampleRateLabel,
          });
          if (resolved.streamUrl) {
            scheduleIntroWarm([resolved.streamUrl]);
          }
        };

        if (preferStream) {
          const cleanTitleOnly = stripTitleDecorations(title) || title;
          const cleanQuery = `${cleanTitleOnly} ${extractPrimaryArtistToken(artist) || artist}`.trim();

          let saavnFailed = isServerProviderCooling('saavn');
          const saavnTask = saavnFailed
            ? Promise.resolve<ResolvedStreamMedia | null>(null)
            : searchSaavn(cleanSaavnQuery, 2400)
                .then((list) => {
                  recordServerProviderResult('saavn', true);
                  const hit = pickExactSaavn(list);
                  if (!hit?.streamUrl) return null;
                  return buildResolved(undefined, hit);
                })
                .catch(() => {
                  saavnFailed = true;
                  recordServerProviderResult('saavn', false);
                  return null;
                });

          let scFailed = isServerProviderCooling('sc');
          const scTask = scFailed
            ? Promise.resolve<ResolvedStreamMedia | null>(null)
            : searchSoundCloudDirectTrack(
                cleanTitleOnly,
                artist,
                effectiveTargetDurationSec,
                3200,
                qualityMode === 'high',
              )
                .then((scDirect) => {
                  // A valid HTTP response with no matching track is a catalog miss, not an outage.
                  recordServerProviderResult('sc', true);
                  if (!scDirect?.streamUrl) return null;
                  return {
                    streamUrl: scDirect.streamUrl,
                    durationSec:
                      effectiveTargetDurationSec &&
                      scDirect.durationSec > 60 &&
                      Math.abs(scDirect.durationSec - effectiveTargetDurationSec) <= 25
                        ? scDirect.durationSec
                        : effectiveTargetDurationSec ?? (scDirect.durationSec > 60 ? scDirect.durationSec : undefined),
                    formatLabel: scDirect.formatLabel,
                    sampleRateLabel: scDirect.sampleRateLabel,
                  } as ResolvedStreamMedia;
                })
                .catch(() => {
                  scFailed = true;
                  recordServerProviderResult('sc', false);
                  return null;
                });

          let audFailed = isServerProviderCooling('audius');
          const audTask = audFailed
            ? Promise.resolve<ResolvedStreamMedia | null>(null)
            : searchAudius(cleanQuery || shortArtistQuery || cleanSaavnQuery, 2400, 15)
                .then((audCandidates) => {
                  recordServerProviderResult('audius', true);
                  const validAudius = audCandidates.filter((cand) => {
                    if (!cand.streamUrl || isDisallowedScFallbackTitle(cand.title, title)) return false;
                    if (effectiveTargetDurationSec && effectiveTargetDurationSec > 60) {
                      return Math.abs(cand.durationSec - effectiveTargetDurationSec) <= 25;
                    }
                    return cand.durationSec >= 105;
                  });
                  const audDirect = pickExactSaavn(validAudius);
                  if (!audDirect?.streamUrl) return null;
                  return {
                    streamUrl: audDirect.streamUrl,
                    durationSec:
                      effectiveTargetDurationSec &&
                      audDirect.durationSec > 60 &&
                      Math.abs(audDirect.durationSec - effectiveTargetDurationSec) <= 25
                        ? audDirect.durationSec
                        : effectiveTargetDurationSec ?? (audDirect.durationSec > 60 ? audDirect.durationSec : undefined),
                    formatLabel: audDirect.formatLabel,
                    sampleRateLabel: audDirect.sampleRateLabel,
                  } as ResolvedStreamMedia;
                })
                .catch(() => {
                  audFailed = true;
                  recordServerProviderResult('audius', false);
                  return null;
                });

          // Fast winner racing with hard 880ms ceiling: return Saavn immediately, SC after 90ms grace,
          // Audius after 120ms grace, and keep slower providers warming cache in the background.
          const winner = await new Promise<ResolvedStreamMedia | null>((resolve) => {
            let settled = false;
            let remaining = 3;
            let saavnDone = false;
            let scDone = false;
            let graceTimer: ReturnType<typeof setTimeout> | null = null;
            let deadlineTimer: ReturnType<typeof setTimeout> | null = null;
            let bestFallback: ResolvedStreamMedia | null = null;
            const finish = (val: ResolvedStreamMedia | null) => {
              if (settled) return;
              settled = true;
              if (graceTimer) {
                clearTimeout(graceTimer);
                graceTimer = null;
              }
              if (deadlineTimer) {
                clearTimeout(deadlineTimer);
                deadlineTimer = null;
              }
              resolve(val);
            };
            const scheduleGrace = (ms: number) => {
              if (settled || graceTimer) return;
              graceTimer = setTimeout(() => {
                graceTimer = null;
                if (bestFallback) finish(bestFallback);
              }, ms);
            };
            deadlineTimer = setTimeout(() => {
              deadlineTimer = null;
              finish(bestFallback);
            }, resolveDeadlineMs);

            void saavnTask.then((res) => {
              saavnDone = true;
              if (res?.streamUrl) {
                finish(res);
                return;
              }
              if (bestFallback) {
                finish(bestFallback);
                return;
              }
              remaining -= 1;
              if (remaining === 0) finish(null);
            });

            void scTask.then((res) => {
              scDone = true;
              if (res?.streamUrl) {
                if (saavnDone) {
                  finish(res);
                  return;
                }
                bestFallback = res;
                scheduleGrace(90);
              }
              remaining -= 1;
              if (remaining === 0) finish(bestFallback);
            });

            void audTask.then((res) => {
              if (res?.streamUrl && !bestFallback) {
                if (saavnDone && scDone) {
                  finish(res);
                  return;
                }
                bestFallback = res;
                scheduleGrace(120);
              }
              remaining -= 1;
              if (remaining === 0) finish(bestFallback);
            });
          });

          // Let slower providers finish populating cache in the background for instant future plays;
          // only mark negative cache when all direct providers settled cleanly with zero hits.
          void Promise.all([saavnTask, scTask, audTask]).then(([saavnRes, scRes, audRes]) => {
            const best = saavnRes ?? scRes ?? audRes;
            if (best?.streamUrl) {
              storeCache(best);
              resolveStreamNegativeCache.delete(cacheKey);
            } else if (!targetDurationSec && !saavnFailed && !scFailed && !audFailed) {
              resolveStreamNegativeCache.mark(cacheKey);
            }
          });
          if (winner) {
            storeCache(winner);
            return winner;
          }
          return null;
        }

        if (preferAltYt) {
          const webQuery = `${title} ${extractPrimaryArtistToken(artist) || artist}`.trim();
          const [webRes, ytVidRes, ytSongRes] = await Promise.allSettled([
            searchYouTubeWeb(webQuery, 12, 2600),
            searchYouTubeMusic(webQuery, 10, 'videos', 2400),
            searchYouTubeMusic(`${artist} ${title}`, 10, 'songs', 2200),
          ]);
          const rawPool: ApiTrack[] = [
            ...(webRes.status === 'fulfilled' ? webRes.value : []),
            ...(ytVidRes.status === 'fulfilled' ? ytVidRes.value : []),
            ...(ytSongRes.status === 'fulfilled' ? ytSongRes.value : []),
          ];
          const rankedAlts = collectAltYtVideoIds({
            targetTitle: title,
            targetArtist: artist,
            targetDurationSec,
            candidates: rawPool,
            excludeIds,
            limit: 6,
          });
          const bestAltTrack = rankedAlts[0]
            ? rawPool.find((c) => c.ytVideoId === rankedAlts[0])
            : undefined;
          const fast = buildResolved(bestAltTrack, undefined, rankedAlts);
          if (fast) {
            storeCache({
              ...fast,
              altYtVideoIds: rankedAlts,
            });
          }
          return fast;
        }

        // Fast hedged YouTube lookup: start YT Music immediately, hedge YT Web after 900ms if slow
        let ytResolved = false;
        let rawYtMusicPool: ApiTrack[] = [];
        const ytMusicPromise = searchYouTubeMusic(`${artist} ${title}`, 10, 'songs', 2200)
          .then((list) => {
            rawYtMusicPool = list;
            const deduped = dedupeTracks([list]);
            if (deduped.length > 0) ytResolved = true;
            return deduped;
          })
          .catch(() => [] as ApiTrack[]);

        if (preferYt) {
          let rawYtWebPool: ApiTrack[] = [];
          const ytWebFallback = new Promise<ApiTrack[]>((resolve) => {
            const hedge = setTimeout(() => {
              if (ytResolved) {
                resolve([]);
                return;
              }
              void searchYouTubeWeb(queryText, 10, 1800)
                .then((list) => {
                  rawYtWebPool = list;
                  resolve(dedupeTracks([list]));
                })
                .catch(() => resolve([]));
            }, isYtSearchCoolingDown() ? 0 : 380);
            void ytMusicPromise.then((list) => {
              if (list.length > 0) {
                clearTimeout(hedge);
                resolve(list);
              }
            });
          });
          const ytList = await Promise.race([
            ytMusicPromise.then((l) => (l.length > 0 ? l : ytWebFallback)),
            ytWebFallback.then((l) => (l.length > 0 ? l : ytMusicPromise)),
          ]);
          const chosen = pickExactYt(ytList);
          const alts = collectAltYtVideoIds({
            targetTitle: title,
            targetArtist: artist,
            targetDurationSec: targetDurationSec ?? chosen?.durationSec,
            candidates: [...rawYtMusicPool, ...rawYtWebPool],
            excludeIds: new Set([...excludeIds, ...(chosen?.ytVideoId ? [chosen.ytVideoId] : [])]),
            limit: 4,
          });
          const fast = buildResolved(chosen, undefined, alts);
          storeCache(fast);
          return fast;
        }

        let saavnDirectFailed = isServerProviderCooling('saavn');
        const saavnPromise = saavnDirectFailed
          ? Promise.resolve<ApiTrack | undefined>(undefined)
          : searchSaavn(cleanSaavnQuery, 950)
              .then((list) => {
                recordServerProviderResult('saavn', true);
                return pickExactSaavn(list);
              })
              .catch(() => {
                saavnDirectFailed = true;
                recordServerProviderResult('saavn', false);
                return undefined;
              });

        // Race Saavn, YouTube Music, SoundCloud, and Audius simultaneously so mobile/web never
        // stalls 4-5s or returns 404 when YouTube Music is empty or slow.
        const cleanTitleOnly = stripTitleDecorations(title) || title;
        const cleanDirectQuery = `${cleanTitleOnly} ${extractPrimaryArtistToken(artist) || artist}`.trim();
        let scDirectFailed = isServerProviderCooling('sc');
        let audDirectFailed = isServerProviderCooling('audius');

        const scDirectPromise: Promise<ResolvedStreamMedia | null> = scDirectFailed
          ? Promise.resolve(null)
          : searchSoundCloudDirectTrack(
              cleanTitleOnly,
              artist,
              effectiveTargetDurationSec,
              2800,
              qualityMode === 'high',
            )
              .then((scDirect) => {
                recordServerProviderResult('sc', true);
                if (!scDirect?.streamUrl) return null;
                return {
                  streamUrl: scDirect.streamUrl,
                  durationSec:
                    effectiveTargetDurationSec &&
                    scDirect.durationSec > 60 &&
                    Math.abs(scDirect.durationSec - effectiveTargetDurationSec) <= 25
                      ? scDirect.durationSec
                      : effectiveTargetDurationSec ?? (scDirect.durationSec > 60 ? scDirect.durationSec : undefined),
                  formatLabel: scDirect.formatLabel,
                  sampleRateLabel: scDirect.sampleRateLabel,
                } as ResolvedStreamMedia;
              })
              .catch(() => {
                scDirectFailed = true;
                recordServerProviderResult('sc', false);
                return null;
              });

        const audDirectPromise: Promise<ResolvedStreamMedia | null> = audDirectFailed
          ? Promise.resolve(null)
          : searchAudius(cleanDirectQuery || shortArtistQuery || cleanSaavnQuery, 2400, 12)
              .then((audCandidates) => {
                recordServerProviderResult('audius', true);
                const validAudius = audCandidates.filter((cand) => {
                  if (!cand.streamUrl || isDisallowedScFallbackTitle(cand.title, title)) return false;
                  if (effectiveTargetDurationSec && effectiveTargetDurationSec > 60) {
                    return Math.abs(cand.durationSec - effectiveTargetDurationSec) <= 25;
                  }
                  return cand.durationSec >= 105;
                });
                const audDirect = pickExactSaavn(validAudius);
                if (!audDirect?.streamUrl) return null;
                return {
                  streamUrl: audDirect.streamUrl,
                  durationSec:
                    effectiveTargetDurationSec &&
                    audDirect.durationSec > 60 &&
                    Math.abs(audDirect.durationSec - effectiveTargetDurationSec) <= 25
                      ? audDirect.durationSec
                      : effectiveTargetDurationSec ?? (audDirect.durationSec > 60 ? audDirect.durationSec : undefined),
                  formatLabel: audDirect.formatLabel,
                  sampleRateLabel: audDirect.sampleRateLabel,
                } as ResolvedStreamMedia;
              })
              .catch(() => {
                audDirectFailed = true;
                recordServerProviderResult('audius', false);
                return null;
              });

        // Return immediately if Saavn or YT Music yields an exact match; enforce a hard 880ms ceiling
        // so no cold resolve exceeds 1s, while keeping SoundCloud/Audius behind official sources.
        let rawHedgeWebPool: ApiTrack[] = [];
        const earlyWinner = await new Promise<
          | { kind: 'saavn'; match: ApiTrack }
          | { kind: 'yt'; list: ApiTrack[] }
          | { kind: 'direct'; resolved: ResolvedStreamMedia }
          | null
        >((resolve) => {
          let settled = false;
          let remaining = 4;
          let hedgeTimer: ReturnType<typeof setTimeout> | null = null;
          let deadlineTimer: ReturnType<typeof setTimeout> | null = null;
          let bestDirect: ResolvedStreamMedia | null = null;
          let saavnDone = false;
          let ytDone = false;

          const clearTimers = () => {
            if (hedgeTimer) {
              clearTimeout(hedgeTimer);
              hedgeTimer = null;
            }
            if (deadlineTimer) {
              clearTimeout(deadlineTimer);
              deadlineTimer = null;
            }
          };

          const finish = (
            val:
              | { kind: 'saavn'; match: ApiTrack }
              | { kind: 'yt'; list: ApiTrack[] }
              | { kind: 'direct'; resolved: ResolvedStreamMedia }
              | null,
          ) => {
            if (settled) return;
            settled = true;
            clearTimers();
            resolve(val);
          };

          deadlineTimer = setTimeout(() => {
            deadlineTimer = null;
            finish(bestDirect ? { kind: 'direct', resolved: bestDirect } : null);
          }, resolveDeadlineMs);

          hedgeTimer = setTimeout(() => {
            hedgeTimer = null;
            if (settled || ytResolved || bestDirect) return;
            void searchYouTubeWeb(queryText, 10, 500)
              .then((list) => {
                rawHedgeWebPool = list;
                const deduped = dedupeTracks([list]);
                if (deduped.length > 0 && pickExactYt(deduped)) {
                  finish({ kind: 'yt', list: deduped });
                }
              })
              .catch(() => {});
          }, 380);

          void saavnPromise.then((saavnMatch) => {
            saavnDone = true;
            if (saavnMatch?.streamUrl) {
              finish({ kind: 'saavn', match: saavnMatch });
              return;
            }
            remaining -= 1;
            if (ytDone && bestDirect) {
              finish({ kind: 'direct', resolved: bestDirect });
              return;
            }
            if (remaining === 0) {
              finish(bestDirect ? { kind: 'direct', resolved: bestDirect } : null);
            }
          });

          void ytMusicPromise.then((ytList) => {
            ytDone = true;
            if (ytList.length > 0 && pickExactYt(ytList)) {
              finish({ kind: 'yt', list: ytList });
              return;
            }
            remaining -= 1;
            if (saavnDone && bestDirect) {
              finish({ kind: 'direct', resolved: bestDirect });
              return;
            }
            if (remaining === 0) {
              finish(bestDirect ? { kind: 'direct', resolved: bestDirect } : null);
            }
          });

          void scDirectPromise.then((scHit) => {
            if (scHit?.streamUrl) {
              bestDirect = scHit;
              // LastWave-style priority: only return SoundCloud/Audius fallback in normal mode
              // after JioSaavn and YouTube Music have both finished without a match (or deadline hits).
              if (saavnDone && ytDone) {
                finish({ kind: 'direct', resolved: scHit });
                return;
              }
            }
            remaining -= 1;
            if (remaining === 0) {
              finish(bestDirect ? { kind: 'direct', resolved: bestDirect } : null);
            }
          });

          void audDirectPromise.then((audHit) => {
            if (audHit?.streamUrl && !bestDirect) {
              bestDirect = audHit;
              if (saavnDone && ytDone) {
                finish({ kind: 'direct', resolved: audHit });
                return;
              }
            }
            remaining -= 1;
            if (remaining === 0) {
              finish(bestDirect ? { kind: 'direct', resolved: bestDirect } : null);
            }
          });
        });

        // Enrich cache in the background when all providers settle
        void Promise.all([ytMusicPromise, saavnPromise, scDirectPromise, audDirectPromise]).then(
          ([ytList, saavnMatch, scHit, audHit]) => {
            const chosen = pickExactYt(ytList);
            const alts = collectAltYtVideoIds({
              targetTitle: title,
              targetArtist: artist,
              targetDurationSec: targetDurationSec ?? saavnMatch?.durationSec ?? chosen?.durationSec,
              candidates: [...rawYtMusicPool, ...rawHedgeWebPool],
              excludeIds: new Set([...excludeIds, ...(chosen?.ytVideoId ? [chosen.ytVideoId] : [])]),
              limit: 5,
            });
            const full = buildResolved(chosen, saavnMatch, alts);
            if (full) storeCache(full);
            const directHit = scHit ?? audHit;
            if (directHit?.streamUrl && !full?.streamUrl) {
              storeCache(directHit);
            } else if (
              !targetDurationSec &&
              !full?.streamUrl &&
              !directHit?.streamUrl &&
              !saavnDirectFailed &&
              !scDirectFailed &&
              !audDirectFailed
            ) {
              resolveStreamNegativeCache.mark(cacheKey);
            }
          },
        );

        if (earlyWinner?.kind === 'saavn') {
          const fast = buildResolved(undefined, earlyWinner.match);
          storeCache(fast);
          return fast;
        }

        if (earlyWinner?.kind === 'direct') {
          storeCache(earlyWinner.resolved);
          return earlyWinner.resolved;
        }

        if (earlyWinner?.kind === 'yt') {
          // LastWave-style instant return: once YouTube Music resolves an official match, return immediately
          // while background Promise.all enriches the cache with JioSaavn/direct stream if available.
          const chosen = pickExactYt(earlyWinner.list);
          const alts = collectAltYtVideoIds({
            targetTitle: title,
            targetArtist: artist,
            targetDurationSec: targetDurationSec ?? chosen?.durationSec,
            candidates: [...rawYtMusicPool, ...rawHedgeWebPool],
            excludeIds: new Set([...excludeIds, ...(chosen?.ytVideoId ? [chosen.ytVideoId] : [])]),
            limit: 4,
          });
          const fast = buildResolved(chosen, undefined, alts);
          storeCache(fast);
          return fast;
        }

        // Hit the 880ms deadline with no match yet — return quickly while background enrichment finishes into RAM cache
        return null;
      } finally {
        if (!preferYt && !preferAltYt && excludeIds.size === 0) {
          inFlightMap.delete(cacheKey);
        }
      }
      });

    const task = runTask();
    if (!preferYt && !preferAltYt && excludeIds.size === 0) {
      inFlightMap.set(cacheKey, task);
    }
    try {
      const resolved = await task;
      if (!resolved) {
        res.status(404).json({ error: 'No se encontró una fuente reproducible para esta canción.' });
        return;
      }
      if (resolved.streamUrl) {
        resolveStreamNegativeCache.delete(cacheKey);
      }
      const adapted = adaptResolvedForQuality(resolved);
      if (adapted.streamUrl) scheduleIntroWarm([adapted.streamUrl]);
      res.setHeader('Cache-Control', 'public, max-age=3600');
      res.json(adapted);
    } catch {
      res.status(502).json({ error: 'No se pudo resolver la reproducción de esta pista.' });
    }
  });

  app.post('/api/music/resolve-batch', async (req: Request, res: Response) => {
    const body = req.body as {
      tracks?: unknown;
      prefer?: unknown;
      quality?: unknown;
      bitrate?: unknown;
    };
    if (!Array.isArray(body?.tracks) || body.tracks.length === 0) {
      res.status(400).json({ error: 'Se requiere un array tracks no vacío.', results: [] });
      return;
    }
    const preferStream = body.prefer === 'stream';
    const preferYt = body.prefer === 'yt';
    const qualityMode = body.quality === 'data' ? 'data' : 'high';
    const rawBitrate = Number(body.bitrate);
    const targetBitrate: 96 | 160 | 320 =
      rawBitrate === 96 ? 96 : rawBitrate === 160 ? 160 : qualityMode === 'data' ? 160 : 320;

    type BatchItemInput = {
      id?: unknown;
      title?: unknown;
      artist?: unknown;
      durationSec?: unknown;
      scTrackId?: unknown;
      audiusId?: unknown;
    };
    const items = (body.tracks as BatchItemInput[]).slice(0, 30);

    const resolveSingleBatchItem = async (raw: BatchItemInput) => {
      const id = typeof raw?.id === 'string' ? raw.id.trim().slice(0, 100) : '';
      const title = typeof raw?.title === 'string' ? raw.title.trim().slice(0, 140) : '';
      const artist = typeof raw?.artist === 'string' ? raw.artist.trim().slice(0, 120) : '';
      if (!title || !artist) {
        return { id, title, artist, ok: false as const, error: 'missing_fields' };
      }
      const durNum = Number(raw?.durationSec);
      const targetDurationSec =
        Number.isFinite(durNum) && durNum > 45 && durNum < 1200 ? Math.round(durNum) : undefined;
      const scTrackId =
        typeof raw?.scTrackId === 'string' && /^[0-9]{4,16}$/.test(raw.scTrackId.trim())
          ? raw.scTrackId.trim()
          : '';
      const audiusId =
        typeof raw?.audiusId === 'string' && /^[A-Za-z0-9_-]{3,32}$/.test(raw.audiusId.trim())
          ? raw.audiusId.trim()
          : '';

      if (scTrackId || audiusId) {
        const directUrl = scTrackId
          ? `/api/music/sc-stream?id=${scTrackId}`
          : `https://api.audius.co/v1/tracks/${encodeURIComponent(audiusId)}/stream?app_name=MeloDix`;
        scheduleIntroWarm([directUrl]);
        return {
          id,
          title,
          artist,
          ok: true as const,
          resolved: {
            streamUrl: directUrl,
            ...(scTrackId ? { scTrackId } : { audiusId }),
            durationSec: targetDurationSec,
            formatLabel: 'MP3 · Completa',
            sampleRateLabel: 'Streaming · Completa',
          },
        };
      }

      const cacheKey = `${normalizeCatalogText(artist)}::${normalizeCatalogText(title)}`;
      const cached = resolvedMediaCache.get(cacheKey);
      if (
        cached &&
        ((preferYt && cached.ytVideoId) ||
          (preferStream && cached.streamUrl) ||
          (!preferStream && !preferYt && (cached.streamUrl || cached.ytVideoId)))
      ) {
        let outUrl = cached.streamUrl;
        if (outUrl && qualityMode === 'data' && /saavncdn\.com|jiosaavn/i.test(outUrl)) {
          outUrl =
            targetBitrate === 96
              ? outUrl.replace(/_(?:320|160)(\.(?:mp4|m4a))(\?|$)/i, '_96$1$2')
              : outUrl.replace(/_320(\.(?:mp4|m4a))(\?|$)/i, '_160$1$2');
        }
        if (outUrl) scheduleIntroWarm([outUrl]);
        return {
          id,
          title,
          artist,
          ok: true as const,
          resolved: { ...cached, ...(outUrl ? { streamUrl: outUrl } : {}) },
        };
      }

      const cleanTitle = stripTitleDecorations(title) || title;
      const cleanQuery = buildCleanStreamQuery(cleanTitle, artist) || `${cleanTitle} ${artist}`;
      const shortQuery = `${normalizeMatchText(cleanTitle)} ${extractPrimaryArtistToken(artist) || artist}`.trim();

      const resolved = await resolveConcurrencyLimiter.run(async (): Promise<ResolvedStreamMedia | null> => {
        const saavnP =
          preferYt || isServerProviderCooling('saavn')
            ? Promise.resolve<ResolvedStreamMedia | null>(null)
            : searchSaavn(cleanQuery, 2200)
              .then((list) => {
                recordServerProviderResult('saavn', true);
                const hit = list.find((cand) =>
                  isExactTrackMatch({
                    targetTitle: cleanTitle,
                    targetArtist: artist,
                    targetDurationSec,
                    candidateTitle: cand.title,
                    candidateArtist: cand.artist,
                    candidateDurationSec: cand.durationSec,
                  }),
                );
                if (!hit?.streamUrl) return null;
                return {
                  streamUrl: hit.streamUrl,
                  durationSec: hit.durationSec,
                  formatLabel: 'AAC 320 · Completa',
                  sampleRateLabel: 'Streaming HD · Completa',
                };
              })
              .catch(() => {
                recordServerProviderResult('saavn', false);
                return null;
              });

        const scP =
          preferYt || isServerProviderCooling('sc')
            ? Promise.resolve<ResolvedStreamMedia | null>(null)
            : searchSoundCloudDirectTrack(cleanTitle, artist, targetDurationSec, 2600, qualityMode === 'high')
              .then((sc) => {
                recordServerProviderResult('sc', true);
                if (!sc?.streamUrl) return null;
                const scMatch = /[?&]id=([0-9]{4,16})(?:&|$)/.exec(sc.streamUrl);
                return {
                  streamUrl: sc.streamUrl,
                  ...(scMatch ? { scTrackId: scMatch[1] } : {}),
                  durationSec: targetDurationSec ?? (sc.durationSec > 60 ? sc.durationSec : undefined),
                  formatLabel: sc.formatLabel,
                  sampleRateLabel: sc.sampleRateLabel,
                };
              })
              .catch(() => {
                recordServerProviderResult('sc', false);
                return null;
              });

        const audP =
          preferYt || isServerProviderCooling('audius')
            ? Promise.resolve<ResolvedStreamMedia | null>(null)
            : searchAudius(shortQuery || cleanQuery, 2000, 10)
              .then((list) => {
                recordServerProviderResult('audius', true);
                const hit = list.find(
                  (cand) =>
                    Boolean(cand.streamUrl) &&
                    !isDisallowedScFallbackTitle(cand.title, cleanTitle) &&
                    isExactTrackMatch({
                      targetTitle: cleanTitle,
                      targetArtist: artist,
                      targetDurationSec,
                      candidateTitle: cand.title,
                      candidateArtist: cand.artist,
                      candidateDurationSec: cand.durationSec,
                    }),
                );
                if (!hit?.streamUrl) return null;
                const am = /audius\.co\/v1\/tracks\/([A-Za-z0-9_-]{3,32})\/stream/i.exec(hit.streamUrl);
                return {
                  streamUrl: hit.streamUrl,
                  ...(am ? { audiusId: am[1] } : {}),
                  durationSec: hit.durationSec,
                  formatLabel: hit.formatLabel,
                  sampleRateLabel: hit.sampleRateLabel,
                };
              })
              .catch(() => {
                recordServerProviderResult('audius', false);
                return null;
              });

        const ytP = preferStream
          ? Promise.resolve<ResolvedStreamMedia | null>(null)
          : searchYouTubeMusic(cleanQuery, 8, 'songs', 1800)
              .then((list) => {
                const matches = list
                  .filter((c) =>
                    c.ytVideoId &&
                    isExactTrackMatch({
                      targetTitle: cleanTitle,
                      targetArtist: artist,
                      targetDurationSec,
                      candidateTitle: c.title,
                      candidateArtist: c.artist,
                      candidateDurationSec: c.durationSec,
                    }),
                  )
                  .sort(
                    (a, b) =>
                      scoreStudioPreference(b.title, b.artist).score -
                      scoreStudioPreference(a.title, a.artist).score,
                  );
                const hit = matches[0];
                if (!hit?.ytVideoId) return null;
                return {
                  ytVideoId: hit.ytVideoId,
                  durationSec: hit.durationSec,
                  formatLabel: hit.formatLabel,
                  sampleRateLabel: hit.sampleRateLabel,
                };
              })
              .catch(() => null);

        const [saavnHit, scHit, audHit, ytHit] = await Promise.all([saavnP, scP, audP, ytP]);
        // LastWave-style priority: official JioSaavn/YouTube Music always beat community SoundCloud/Audius uploads
        const chosen: ResolvedStreamMedia | null = saavnHit ?? ytHit ?? scHit ?? audHit;
        if (!chosen) return null;
        if (resolvedMediaCache.size > 1000 && !resolvedMediaCache.has(cacheKey)) {
          const oldest = resolvedMediaCache.keys().next().value;
          if (oldest) resolvedMediaCache.delete(oldest);
        }
        const prev = resolvedMediaCache.get(cacheKey);
        resolvedMediaCache.set(cacheKey, {
          ytVideoId: chosen.ytVideoId ?? prev?.ytVideoId,
          altYtVideoIds: prev?.altYtVideoIds,
          scTrackId: chosen.scTrackId ?? prev?.scTrackId,
          audiusId: chosen.audiusId ?? prev?.audiusId,
          streamUrl: chosen.streamUrl ?? prev?.streamUrl,
          durationSec: chosen.durationSec ?? prev?.durationSec,
          formatLabel: chosen.formatLabel ?? prev?.formatLabel,
          sampleRateLabel: chosen.sampleRateLabel ?? prev?.sampleRateLabel,
        });
        if (chosen.streamUrl) scheduleIntroWarm([chosen.streamUrl]);
        return chosen;
      });

      if (!resolved) {
        return { id, title, artist, ok: false as const, error: 'not_found' };
      }
      return { id, title, artist, ok: true as const, resolved };
    };

    const results = new Array(items.length);
    let nextIdx = 0;
    const WORKERS = preferYt ? Math.min(6, items.length) : Math.min(4, items.length);
    const worker = async () => {
      while (nextIdx < items.length) {
        const i = nextIdx;
        nextIdx += 1;
        results[i] = await resolveSingleBatchItem(items[i]);
      }
    };
    await Promise.all(Array.from({ length: WORKERS }, () => worker()));
    res.json({ results });
  });

  app.get('/api/music/sources', async (req: Request, res: Response) => {
    const title = typeof req.query.title === 'string' ? req.query.title.trim().slice(0, 140) : '';
    const artist = typeof req.query.artist === 'string' ? req.query.artist.trim().slice(0, 120) : '';
    const collab = typeof req.query.collab === 'string' ? req.query.collab.trim().slice(0, 120) : '';
    const durationHintRaw = Number(req.query.duration);
    const targetDurationSec =
      Number.isFinite(durationHintRaw) && durationHintRaw > 45 && durationHintRaw < 1200
        ? Math.round(durationHintRaw)
        : undefined;

    if (!title || !artist) {
      res.status(400).json({ error: 'Faltan title o artist.' });
      return;
    }

    const cleanTitleOnly = stripTitleDecorations(title) || title;
    const primaryArtist = extractPrimaryArtistToken(artist) || artist;
    const cleanQuery = `${cleanTitleOnly} ${primaryArtist}`.trim();
    const ytQuery = collab ? `${cleanQuery} ${collab.split(',')[0]}` : `${artist} ${title}`;

    const [ytSongsRes, ytVideosRes, ytWebRes, saavnRes, scRes, audRes] = await Promise.allSettled([
      isServerProviderCooling('ytmusic')
        ? Promise.resolve([] as ApiTrack[])
        : searchYouTubeMusic(ytQuery, 8, 'songs', 2400).catch(() => [] as ApiTrack[]),
      isServerProviderCooling('ytmusic')
        ? Promise.resolve([] as ApiTrack[])
        : searchYouTubeMusic(cleanQuery, 6, 'videos', 2400).catch(() => [] as ApiTrack[]),
      isServerProviderCooling('ytweb')
        ? Promise.resolve([] as ApiTrack[])
        : searchYouTubeWeb(cleanQuery, 8, 2600).catch(() => [] as ApiTrack[]),
      isServerProviderCooling('saavn')
        ? Promise.resolve([] as ApiTrack[])
        : searchSaavn(buildCleanStreamQuery(title, artist) || cleanQuery, 2200).catch(() => [] as ApiTrack[]),
      isServerProviderCooling('sc')
        ? Promise.resolve(null)
        : searchSoundCloudDirectTrack(cleanTitleOnly, artist, targetDurationSec, 3200).catch(() => null),
      isServerProviderCooling('audius')
        ? Promise.resolve([] as ApiTrack[])
        : searchAudius(cleanQuery, 2200, 10).catch(() => [] as ApiTrack[]),
    ]);

    type SourceOption = {
      id: string;
      provider: 'YouTube Music' | 'YouTube' | 'JioSaavn' | 'SoundCloud' | 'Audius';
      kind: 'studio' | 'video' | 'lyrics' | 'stream';
      badge: string;
      title: string;
      artist: string;
      durationSec: number;
      formatLabel: string;
      ytVideoId?: string;
      streamUrl?: string;
      score: number;
    };

    const options: SourceOption[] = [];
    const seenYt = new Set<string>();
    const seenStream = new Set<string>();
    const normTitle = normalizeMatchText(cleanTitleOnly);

    const addYtList = (list: ApiTrack[], provider: 'YouTube Music' | 'YouTube') => {
      for (const item of list) {
        if (!item.ytVideoId || seenYt.has(item.ytVideoId)) continue;
        if (item.durationSec > 0 && item.durationSec < 50) continue;
        if (isUnwantedYtFallbackTitle(item.title, title)) continue;
        if (isDisallowedScFallbackTitle(item.title, title)) continue;
        const normCandTitle = normalizeMatchText(item.title);
        const normCandArtist = normalizeMatchText(item.artist);
        const combined = `${normCandTitle} ${normCandArtist}`;
        if (normTitle && !combined.includes(normTitle)) continue;
        if (primaryArtist && !combined.includes(primaryArtist)) continue;
        if (targetDurationSec && item.durationSec > 60 && Math.abs(item.durationSec - targetDurationSec) > 45) continue;

        seenYt.add(item.ytVideoId);
        const pref = scoreStudioPreference(item.title, item.artist);
        const durDiff =
          targetDurationSec && item.durationSec > 60 ? Math.abs(item.durationSec - targetDurationSec) : 20;
        const durBonus = durDiff <= 5 ? 35 : durDiff <= 15 ? 20 : durDiff <= 30 ? 8 : 0;
        options.push({
          id: `yt-${item.ytVideoId}`,
          provider,
          kind: pref.kind,
          badge: pref.badge,
          title: item.title,
          artist: item.artist,
          durationSec: item.durationSec,
          formatLabel: item.formatLabel || 'Audio HD · Completa',
          ytVideoId: item.ytVideoId,
          score: pref.score + durBonus + (provider === 'YouTube Music' ? 12 : 0),
        });
      }
    };

    addYtList(ytSongsRes.status === 'fulfilled' ? ytSongsRes.value : [], 'YouTube Music');
    addYtList(ytVideosRes.status === 'fulfilled' ? ytVideosRes.value : [], 'YouTube');
    addYtList(ytWebRes.status === 'fulfilled' ? ytWebRes.value : [], 'YouTube');

    const saavnList = saavnRes.status === 'fulfilled' ? saavnRes.value : [];
    const exactSaavn = saavnList.find((cand) =>
      isExactTrackMatch({
        targetTitle: title,
        targetArtist: artist,
        targetDurationSec,
        candidateTitle: cand.title,
        candidateArtist: cand.artist,
        candidateDurationSec: cand.durationSec,
      }),
    );
    if (exactSaavn?.streamUrl && !seenStream.has(exactSaavn.streamUrl)) {
      seenStream.add(exactSaavn.streamUrl);
      options.push({
        id: `saavn-${exactSaavn.id}`,
        provider: 'JioSaavn',
        kind: 'stream',
        badge: 'Stream directo',
        title: exactSaavn.title,
        artist: exactSaavn.artist,
        durationSec: exactSaavn.durationSec,
        formatLabel: exactSaavn.formatLabel || 'AAC 320 · Completa',
        streamUrl: exactSaavn.streamUrl,
        score: 98,
      });
    }

    const scMatch = scRes.status === 'fulfilled' ? scRes.value : null;
    if (scMatch?.streamUrl && !seenStream.has(scMatch.streamUrl)) {
      seenStream.add(scMatch.streamUrl);
      options.push({
        id: `sc-${scMatch.scId}`,
        provider: 'SoundCloud',
        kind: 'stream',
        badge: 'Stream directo',
        title: cleanTitleOnly,
        artist,
        durationSec: scMatch.durationSec,
        formatLabel: scMatch.formatLabel,
        streamUrl: scMatch.streamUrl,
        score: 90,
      });
    }

    const audList = audRes.status === 'fulfilled' ? audRes.value : [];
    for (const cand of audList) {
      if (!cand.streamUrl || seenStream.has(cand.streamUrl)) continue;
      if (isDisallowedScFallbackTitle(cand.title, title)) continue;
      if (targetDurationSec && cand.durationSec > 60 && Math.abs(cand.durationSec - targetDurationSec) > 30) continue;
      if (!isExactTrackMatch({
        targetTitle: title,
        targetArtist: artist,
        targetDurationSec,
        candidateTitle: cand.title,
        candidateArtist: cand.artist,
        candidateDurationSec: cand.durationSec,
      })) continue;
      seenStream.add(cand.streamUrl);
      options.push({
        id: `audius-${cand.id}`,
        provider: 'Audius',
        kind: 'stream',
        badge: 'Stream directo',
        title: cand.title,
        artist: cand.artist,
        durationSec: cand.durationSec,
        formatLabel: cand.formatLabel || 'MP3 · Completa',
        streamUrl: cand.streamUrl,
        score: 84,
      });
      break;
    }

    options.sort((a, b) => b.score - a.score);
    const trimmed = options.slice(0, 12).map(({ score: _score, ...rest }) => rest);
    res.setHeader('Cache-Control', 'public, max-age=300');
    res.json({ sources: trimmed });
  });

  interface SuggestPayload {
    queries: string[];
    artist: ApiArtistSummary | null;
    items: Array<{
      id: string;
      kind: 'track' | 'album';
      title: string;
      subtitle: string;
      coverUrl?: string;
      artist: string;
      artistBrowseId?: string;
      albumId?: string;
      year?: string;
      track?: ApiTrack;
    }>;
    didYouMean: string | null;
  }

  const suggestCache = new Map<string, { payload: SuggestPayload; expiresAt: number }>();
  const suggestInFlight = new Map<string, Promise<SuggestPayload>>();

  app.get('/api/music/suggest', async (req: Request, res: Response) => {
    const rawQ = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 80) : '';
    const normQ = normalizeCatalogText(rawQ);
    if (!rawQ || normQ.length < 2) {
      res.json({ queries: [], artist: null, items: [], didYouMean: null });
      return;
    }

    const cached = suggestCache.get(normQ);
    if (cached && cached.expiresAt > Date.now()) {
      res.setHeader('Cache-Control', 'public, max-age=300');
      res.json(cached.payload);
      return;
    }

    const existing = suggestInFlight.get(normQ);
    if (existing) {
      const payload = await existing;
      res.setHeader('Cache-Control', 'public, max-age=300');
      res.json(payload);
      return;
    }

    const task = (async (): Promise<SuggestPayload> => {
      const esLocal = spanishCatalogStore.searchSongs(rawQ, 6);
      const latLocal = latinCatalogStore.searchSongs(rawQ, 6);

      const [dzArtistRes, dzTrackRes, ytSuggestRes] = await Promise.allSettled([
        fetchJson<{
          data?: Array<{
            id?: number;
            name?: string;
            nb_fan?: number;
            picture_big?: string;
            picture_medium?: string;
          }>;
        }>(
          `https://api.deezer.com/search/artist?q=${encodeURIComponent(rawQ)}&limit=6`,
          undefined,
          700,
        ),
        fetchJson<{
          data?: Array<{
            id?: number;
            title?: string;
            duration?: number;
            rank?: number;
            artist?: { id?: number; name?: string; picture_medium?: string; picture_big?: string };
            album?: { id?: number; title?: string; cover_medium?: string; cover_big?: string };
          }>;
        }>(
          `https://api.deezer.com/search/track?q=${encodeURIComponent(rawQ)}&limit=6`,
          undefined,
          700,
        ),
        fetchGoogleYtSuggestions(rawQ, 650),
      ]);

      const dzArtists = dzArtistRes.status === 'fulfilled' ? dzArtistRes.value.data ?? [] : [];
      const dzTracks = dzTrackRes.status === 'fulfilled' ? dzTrackRes.value.data ?? [] : [];
      const ytSuggs = ytSuggestRes.status === 'fulfilled' ? ytSuggestRes.value : [];

      const bestDzArtist = pickBestDeezerArtist(rawQ, dzArtists);

      let artist: ApiArtistSummary | null = null;
      if (esLocal.matchedArtist) {
        artist = {
          browseId: `es-cat-${esLocal.matchedArtist.slug}`,
          name: esLocal.matchedArtist.name,
          subtitle: 'Artista',
          avatarUrl: bestDzArtist?.avatarUrl || esLocal.matchedArtist.avatarUrl,
        };
      } else if (latLocal.matchedArtist) {
        artist = {
          browseId: `lat-cat-${latLocal.matchedArtist.slug}`,
          name: latLocal.matchedArtist.name,
          subtitle: 'Artista',
          avatarUrl: bestDzArtist?.avatarUrl || latLocal.matchedArtist.avatarUrl,
        };
      } else if (bestDzArtist && bestDzArtist.matchTier >= 1) {
        artist = {
          browseId: `dz-${bestDzArtist.id}`,
          name: bestDzArtist.name,
          subtitle: 'Artista',
          avatarUrl: bestDzArtist.avatarUrl,
        };
      }

      // Build up to 4 music-focused query completions prioritizing the matched artist
      const queryPool: string[] = [];
      const seenQueries = new Set<string>();
      const pushQuery = (q: string) => {
        const cleaned = q.trim();
        const key = normalizeCatalogText(cleaned);
        if (!cleaned || key.length < 2 || seenQueries.has(key)) return;
        if (key === 'morad') return;
        seenQueries.add(key);
        queryPool.push(cleaned);
      };

      if (artist) {
        pushQuery(artist.name.toLowerCase());
      }
      // Prefer music-related track titles or artist+track pairs from Deezer matching the prefix
      const normArtist = artist ? normalizeCatalogText(artist.name) : '';
      const compactQ = compactNormText(rawQ);
      for (const dt of dzTracks) {
        const title = dt.title?.trim() ?? '';
        const artName = dt.artist?.name?.trim() ?? '';
        if (!title || !artName) continue;
        const cleanTitle = title.replace(/\s*\((?:feat|ft|con)\.[^)]+\)/gi, '').replace(/\s*\[[^\]]+\]/g, '').trim();
        const nArt = normalizeCatalogText(artName);
        if (artist && nArt === normArtist && cleanTitle.length <= 28) {
          pushQuery(`${artist.name.toLowerCase()} ${cleanTitle.toLowerCase()}`);
        } else if (normalizeCatalogText(cleanTitle).startsWith(normQ) || compactNormText(cleanTitle).startsWith(compactQ)) {
          pushQuery(cleanTitle.toLowerCase());
        }
        if (queryPool.length >= 4) break;
      }
      // Fill remaining slots with clean YouTube query suggestions containing the artist or prefix
      if (queryPool.length < 4 && normArtist) {
        for (const s of ytSuggs) {
          if (normalizeCatalogText(s).includes(normArtist)) {
            pushQuery(s);
            if (queryPool.length >= 4) break;
          }
        }
      }
      if (queryPool.length < 4) {
        for (const s of ytSuggs) {
          pushQuery(s);
          if (queryPool.length >= 4) break;
        }
      }
      if (queryPool.length < 4) {
        for (const item of [...esLocal.tracks, ...latLocal.tracks]) {
          pushQuery(item.track.title.toLowerCase());
          if (queryPool.length >= 4) break;
        }
      }

      // Build up to 2 compact preview items (prefer 1 album + 1 top track if available)
      const items: SuggestPayload['items'] = [];
      const seenItems = new Set<string>();
      const currentYear = String(new Date().getFullYear());

      const artistTracks = normArtist
        ? dzTracks.filter((t) => normalizeCatalogText(t.artist?.name ?? '').includes(normArtist))
        : [];
      const prioritizedTracks = artistTracks.length > 0 ? artistTracks : dzTracks;
      const bestTrackForArtist = prioritizedTracks[0];

      let albumTitleKey = '';
      if (bestTrackForArtist?.album?.id && bestTrackForArtist.album.title && bestTrackForArtist.artist?.name) {
        const albTitle = bestTrackForArtist.album.title.trim();
        albumTitleKey = normalizeCatalogText(albTitle);
        const albKey = `alb::${albumTitleKey}`;
        if (!seenItems.has(albKey)) {
          seenItems.add(albKey);
          items.push({
            id: `dz-alb-${bestTrackForArtist.album.id}`,
            kind: 'album',
            title: albTitle,
            subtitle: `Álbum · ${bestTrackForArtist.artist.name.trim()}`,
            coverUrl: bestTrackForArtist.album.cover_big || bestTrackForArtist.album.cover_medium,
            artist: bestTrackForArtist.artist.name.trim(),
            artistBrowseId: bestTrackForArtist.artist.id ? `dz-${bestTrackForArtist.artist.id}` : artist?.browseId,
            albumId: `dz-alb-${bestTrackForArtist.album.id}`,
            year: currentYear,
          });
        }
      }

      for (const dt of prioritizedTracks) {
        if (items.length >= 2) break;
        if (!dt.id || !dt.title || !dt.artist?.name) continue;
        const dur = Number(dt.duration) || 180;
        const titleNorm = normalizeCatalogText(dt.title);
        // Skip duplicating the exact same song title as the album card when another track is available
        if (albumTitleKey && titleNorm === albumTitleKey && prioritizedTracks.length > 1) continue;
        const key = `tr::${titleNorm}::${normalizeCatalogText(dt.artist.name)}`;
        if (seenItems.has(key)) continue;
        seenItems.add(key);
        const artName = dt.artist.name.trim();
        const title = dt.title.trim();
        const albumTitle = dt.album?.title?.trim() || title;
        const apiTrack: ApiTrack = {
          id: `dz-${dt.id}`,
          title,
          artist: artName,
          album: albumTitle,
          genre: inferServerMusicGenre({ title, artist: artName, album: albumTitle }),
          durationSec: dur,
          year: Number(currentYear),
          coverUrl: dt.album?.cover_big || dt.album?.cover_medium,
          sourceType: 'stream',
          streamProvider: 'YouTube Music',
          isPreview: false,
          formatLabel: 'Audio HD · Completa',
          sampleRateLabel: 'Catálogo HD · Completa',
          artistBrowseId: dt.artist.id ? `dz-${dt.artist.id}` : undefined,
        };
        items.push({
          id: apiTrack.id,
          kind: 'track',
          title,
          subtitle: `Canción · ${artName}`,
          coverUrl: apiTrack.coverUrl,
          artist: artName,
          artistBrowseId: apiTrack.artistBrowseId,
          track: apiTrack,
        });
      }

      // Compute "didYouMean" prioritizing the matched artist over track titles & tiny channels
      const candidates: Array<{ name: string; popularity?: number }> = [];
      if (artist) {
        candidates.push({ name: artist.name, popularity: 2_000_000 });
      }
      if (esLocal.matchedArtist) candidates.push({ name: esLocal.matchedArtist.name, popularity: 1_500_000 });
      if (latLocal.matchedArtist) candidates.push({ name: latLocal.matchedArtist.name, popularity: 1_800_000 });
      for (const a of dzArtists) {
        if (a.name && (a.nb_fan ?? 0) >= 500) {
          candidates.push({ name: a.name.trim(), popularity: a.nb_fan ?? 500 });
        }
      }
      for (const dt of dzTracks.slice(0, 3)) {
        if (dt.title) candidates.push({ name: dt.title.trim(), popularity: 300 });
      }
      const didYouMean = computeDidYouMean(rawQ, candidates, true);

      const payload: SuggestPayload = {
        queries: queryPool.slice(0, 4),
        artist,
        items: items.slice(0, 2),
        didYouMean,
      };
      if (payload.queries.length > 0 || payload.artist || payload.items.length > 0) {
        if (suggestCache.size > 300) {
          const oldest = suggestCache.keys().next().value;
          if (oldest) suggestCache.delete(oldest);
        }
        suggestCache.set(normQ, { payload, expiresAt: Date.now() + 5 * 60 * 1000 });
      }
      return payload;
    })();

    suggestInFlight.set(normQ, task);
    try {
      const payload = await task;
      res.setHeader('Cache-Control', 'public, max-age=180');
      res.json(payload);
    } finally {
      suggestInFlight.delete(normQ);
    }
  });

  type SearchApiPayload = {
    artist: ApiArtistSummary | null;
    tracks: ApiTrack[];
    didYouMean: string | null;
  };
  const searchCache = new Map<string, { payload: SearchApiPayload; expiresAt: number }>();
  const searchInFlight = new Map<string, Promise<SearchApiPayload>>();
  const audiusQueryCache = new Map<string, { tracks: ApiTrack[]; expiresAt: number }>();

  app.get('/api/music/search', async (req: Request, res: Response) => {
    const rawQ = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 100) : '';
    const source = typeof req.query.source === 'string' ? req.query.source : 'all';

    if (!rawQ) {
      res.status(400).json({ error: 'Falta el término de búsqueda.', tracks: [], artist: null, didYouMean: null });
      return;
    }

    const cacheKey = `${source}::${normalizeCatalogText(rawQ)}`;
    const cached = searchCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      res.setHeader('Cache-Control', 'public, max-age=300');
      res.json(cached.payload);
      return;
    }

    const existingInFlight = searchInFlight.get(cacheKey);
    if (existingInFlight) {
      const payload = await existingInFlight;
      res.setHeader('Cache-Control', 'public, max-age=300');
      res.json(payload);
      return;
    }

    const task = (async (): Promise<SearchApiPayload> => {
      const wantYt = source === 'all' || source === 'ytmusic';
      const wantAudius = source === 'all' || source === 'audius';
      const audiusCacheKey = normalizeCatalogText(rawQ);
      const cachedAudius = audiusQueryCache.get(audiusCacheKey);
      const spanishMatch = source !== 'audius' ? spanishCatalogStore.searchSongs(rawQ, 12) : { matchedArtist: null, tracks: [] };
      const latinMatch = source !== 'audius' ? latinCatalogStore.searchSongs(rawQ, 14) : { matchedArtist: null, tracks: [] };

      const audiusPromise: Promise<ApiTrack[]> = !wantAudius
        ? Promise.resolve([])
        : cachedAudius && cachedAudius.expiresAt > Date.now()
          ? Promise.resolve(cachedAudius.tracks)
          : (() => {
              const reqPromise = searchAudius(rawQ)
                .then((tracks) => {
                  audiusQueryCache.set(audiusCacheKey, {
                    tracks,
                    expiresAt: Date.now() + 15 * 60_000,
                  });
                  if (audiusQueryCache.size > 200) {
                    const firstKey = audiusQueryCache.keys().next().value;
                    if (firstKey) audiusQueryCache.delete(firstKey);
                  }
                  return tracks;
                })
                .catch(() => [] as ApiTrack[]);
              // On combined searches, never let Audius (~650ms) stall fast catalog/YTM/Deezer/Saavn results
              const budgetMs = source === 'audius' ? 1000 : 260;
              return Promise.race([
                reqPromise,
                new Promise<ApiTrack[]>((resolve) => setTimeout(() => resolve([]), budgetMs)),
              ]);
            })();

      const [ytSongsRes, saavnRes, audRes, artistRes, deezerRes, deezerArtistRes] =
        await Promise.allSettled([
          wantYt ? searchYouTubeMusic(rawQ, 22, 'songs', 900) : Promise.resolve([]),
          wantYt ? searchSaavn(rawQ, 700) : Promise.resolve([]),
          audiusPromise,
          wantYt
            ? Promise.race([
                fetchSearchArtistCard(rawQ),
                new Promise<ApiArtistSummary | null>((resolve) => setTimeout(() => resolve(null), 600)),
              ])
            : Promise.resolve(null),
          wantYt ? searchDeezer(rawQ, 18, 750) : Promise.resolve({ artist: null, tracks: [] }),
          wantYt && !spanishMatch.matchedArtist && !latinMatch.matchedArtist
            ? fetchDeezerArtistFallback(rawQ, 500)
            : Promise.resolve(null),
        ]);

      let ytSongs = ytSongsRes.status === 'fulfilled' ? ytSongsRes.value : [];
      let ytExtra: ApiTrack[] = [];
      if (wantYt && ytSongs.length < 4 && !isYtSearchCoolingDown()) {
        const [allRes, webRes] = await Promise.allSettled([
          searchYouTubeMusic(rawQ, 16, 'all', 1500),
          searchYouTubeWeb(rawQ, 12, 1500),
        ]);
        ytExtra = [
          ...(allRes.status === 'fulfilled' ? allRes.value : []),
          ...(webRes.status === 'fulfilled' ? webRes.value : []),
        ];
      }

      const saavnTracks = saavnRes.status === 'fulfilled' ? saavnRes.value : [];
      const audiusTracks = audRes.status === 'fulfilled' ? audRes.value : [];
      const deezerData = deezerRes.status === 'fulfilled' ? deezerRes.value : { artist: null, tracks: [] };
      const deezerArtist = deezerArtistRes.status === 'fulfilled' ? deezerArtistRes.value : null;
      const ytArtist = artistRes.status === 'fulfilled' ? artistRes.value : null;

      // Pick the most relevant & popular artist card (avoid tiny 15-sub channels like "La Pan" beating "La Pantera")
      let artistCard: ApiArtistSummary | null = ytArtist ?? deezerArtist ?? deezerData.artist ?? null;
      if (ytArtist && deezerArtist) {
        const ytAud = parseArtistAudienceScore(ytArtist.subtitle);
        const dzAud = parseArtistAudienceScore(deezerArtist.subtitle);
        const ytMatch = scoreArtistMatch(rawQ, ytArtist.name);
        const dzMatch = scoreArtistMatch(rawQ, deezerArtist.name);
        if (
          (ytAud < 5_000 && dzAud >= 1_500 && dzMatch >= 3) ||
          (dzAud > ytAud * 10 && dzMatch >= 3 && ytMatch <= 4)
        ) {
          artistCard = deezerArtist;
        }
      }

      // Never expose Morad as an independent artist card; prefer verified Spanish/Latin catalog cards
      if (spanishMatch.matchedArtist) {
        artistCard = {
          browseId: `es-cat-${spanishMatch.matchedArtist.slug}`,
          name: spanishMatch.matchedArtist.name,
          subtitle: `${spanishMatch.matchedArtist.category} · ${spanishMatch.matchedArtist.releaseCount} lanzamientos`,
          avatarUrl: artistCard?.avatarUrl || spanishMatch.matchedArtist.avatarUrl,
        };
      } else if (latinMatch.matchedArtist) {
        const la = latinMatch.matchedArtist;
        artistCard = {
          browseId: `lat-cat-${la.slug}`,
          name: la.name,
          subtitle: `${la.country} · ${la.primaryGenre}${la.releaseCount > 0 ? ` · ${la.releaseCount} lanzamientos` : ''}`,
          avatarUrl: artistCard?.avatarUrl || la.avatarUrl,
        };
      } else if (artistCard && normalizeCatalogText(artistCard.name) === 'morad') {
        artistCard = null;
      }

      const rawYtPool: ApiTrack[] = [...ytSongs, ...ytExtra];
      const mergedYtBase = dedupeTracks([ytSongs, ytExtra]);

      // Attach verified JioSaavn 320kbps MP4 streams + clean alternate YouTube video IDs
      const mergedYt = mergedYtBase.map((yt, idx) => {
        const match = saavnTracks.find((sv) =>
          isExactTrackMatch({
            targetTitle: yt.title,
            targetArtist: yt.artist,
            targetDurationSec: yt.durationSec > 60 ? yt.durationSec : undefined,
            candidateTitle: sv.title,
            candidateArtist: sv.artist,
            candidateDurationSec: sv.durationSec,
          }),
        );
        const altYtVideoIds =
          idx < 10
            ? collectAltYtVideoIds({
                targetTitle: yt.title,
                targetArtist: yt.artist,
                targetDurationSec: match?.durationSec && match.durationSec > 60 ? match.durationSec : yt.durationSec,
                candidates: rawYtPool,
                excludeIds: yt.ytVideoId ? new Set([yt.ytVideoId]) : undefined,
                limit: 4,
              })
            : [];
        const baseWithAlts: ApiTrack =
          altYtVideoIds.length > 0 ? { ...yt, altYtVideoIds } : yt;
        if (match?.streamUrl) {
          return {
            ...baseWithAlts,
            streamUrl: match.streamUrl,
            durationSec: match.durationSec > 60 ? match.durationSec : baseWithAlts.durationSec,
            formatLabel: 'AAC 320 · Completa',
            sampleRateLabel: 'Streaming HD · Completa',
          };
        }
        return baseWithAlts;
      });

      const mergedDeezer = deezerData.tracks.map((dz) => {
        const match = saavnTracks.find((sv) =>
          isExactTrackMatch({
            targetTitle: dz.title,
            targetArtist: dz.artist,
            targetDurationSec: dz.durationSec > 60 ? dz.durationSec : undefined,
            candidateTitle: sv.title,
            candidateArtist: sv.artist,
            candidateDurationSec: sv.durationSec,
          }),
        );
        if (match?.streamUrl) {
          return {
            ...dz,
            streamUrl: match.streamUrl,
            durationSec: match.durationSec > 60 ? match.durationSec : dz.durationSec,
            formatLabel: 'AAC 320 · Completa',
            sampleRateLabel: 'Streaming HD · Completa',
          };
        }
        return dz;
      });

      const catalogTracks: ApiTrack[] = [
        ...spanishMatch.tracks.map(({ artist, track }) => mapCatalogTrackToApiTrack(track, artist, false)),
        ...latinMatch.tracks.map(({ artist, track }) => mapCatalogTrackToApiTrack(track, artist, true)),
      ];

      let combined: ApiTrack[] = [];
      if (source === 'audius') {
        combined = dedupeTracks([audiusTracks]);
      } else if (source === 'ytmusic') {
        combined = dedupeTracks([mergedYt, catalogTracks, mergedDeezer, saavnTracks]);
      } else {
        combined = dedupeTracks([
          mergedYt.slice(0, 16),
          catalogTracks.slice(0, 10),
          mergedDeezer.slice(0, 14),
          audiusTracks.slice(0, 6),
          mergedYt.slice(16),
          saavnTracks.slice(0, 6),
          catalogTracks.slice(10),
        ]);
      }

      // Compute "didYouMean" if query had typos, missing spaces, or partial artist prefix
      const dymCandidates: Array<{ name: string; popularity?: number }> = [];
      if (artistCard) {
        dymCandidates.push({
          name: artistCard.name,
          popularity: Math.max(100_000, parseArtistAudienceScore(artistCard.subtitle)),
        });
      }
      if (deezerArtist) {
        dymCandidates.push({
          name: deezerArtist.name,
          popularity: Math.max(50_000, parseArtistAudienceScore(deezerArtist.subtitle)),
        });
      }
      if (ytArtist) {
        dymCandidates.push({
          name: ytArtist.name,
          popularity: parseArtistAudienceScore(ytArtist.subtitle),
        });
      }
      if (spanishMatch.matchedArtist) {
        dymCandidates.push({ name: spanishMatch.matchedArtist.name, popularity: 500_000 });
      }
      if (latinMatch.matchedArtist) {
        dymCandidates.push({ name: latinMatch.matchedArtist.name, popularity: 800_000 });
      }
      for (const tr of combined.slice(0, 8)) {
        dymCandidates.push({ name: tr.artist, popularity: 10_000 });
        dymCandidates.push({ name: tr.title, popularity: 5_000 });
      }
      const didYouMean = computeDidYouMean(rawQ, dymCandidates, true);

      // Return search results immediately; extra stream/genre enrichment runs in background
      const payload: SearchApiPayload = { artist: artistCard, tracks: combined, didYouMean };
      if (combined.length > 0 || artistCard) {
        if (searchCache.size > 300) {
          const oldestKey = searchCache.keys().next().value;
          if (oldestKey) searchCache.delete(oldestKey);
        }
        searchCache.set(cacheKey, {
          payload,
          expiresAt: Date.now() + 30 * 60 * 1000,
        });
      }
      return payload;
    })();

    searchInFlight.set(cacheKey, task);
    try {
      const payload = await task;
      res.setHeader('Cache-Control', 'public, max-age=120');
      res.json(payload);
      scheduleIntroWarm(payload.tracks.slice(0, 8).map((t) => t.streamUrl));
    } finally {
      searchInFlight.delete(cacheKey);
    }
  });

  app.get('/api/music/artist', async (req: Request, res: Response) => {
    let browseId = typeof req.query.id === 'string' ? req.query.id.trim().slice(0, 80) : '';
    const nameQuery = typeof req.query.name === 'string' ? req.query.name.trim().slice(0, 100) : '';
    const refreshCatalog = req.query.refresh === '1';

    if (!browseId && !nameQuery) {
      res.status(400).json({ error: 'Se requiere el identificador o nombre del artista.' });
      return;
    }

    try {
      if (browseId.startsWith('dz-')) {
        const dzId = browseId.slice(3).trim();
        if (/^\d+$/.test(dzId)) {
          const [infoRes, topRes, albRes, relRes] = await Promise.allSettled([
            fetchJson<{ id?: number; name?: string; nb_fan?: number; nb_album?: number; picture_big?: string; picture_xl?: string }>(
              `https://api.deezer.com/artist/${dzId}`,
              undefined,
              2200,
            ),
            fetchJson<{
              data?: Array<{
                id?: number;
                title?: string;
                duration?: number;
                artist?: { name?: string };
                album?: { title?: string; cover_big?: string; cover_medium?: string };
              }>;
            }>(`https://api.deezer.com/artist/${dzId}/top?limit=20`, undefined, 2200),
            fetchJson<{
              data?: Array<{
                id?: number;
                title?: string;
                release_date?: string;
                record_type?: string;
                cover_big?: string;
                cover_medium?: string;
              }>;
            }>(`https://api.deezer.com/artist/${dzId}/albums?limit=30`, undefined, 2200),
            fetchJson<{
              data?: Array<{
                id?: number;
                name?: string;
                nb_fan?: number;
                picture_medium?: string;
                picture_big?: string;
              }>;
            }>(`https://api.deezer.com/artist/${dzId}/related?limit=10`, undefined, 2000),
          ]);

          const info = infoRes.status === 'fulfilled' ? infoRes.value : null;
          const artistName = info?.name || nameQuery || 'Artista';
          const avatarUrl = info?.picture_xl || info?.picture_big;
          const currentYear = new Date().getFullYear();

          const topTracks: ApiTrack[] = (
            topRes.status === 'fulfilled' ? topRes.value.data ?? [] : []
          )
            .filter((t): t is NonNullable<typeof t> & { id: number; title: string } => Boolean(t?.id && t?.title))
            .map((t) => ({
              id: `dz-${t.id}`,
              title: t.title.trim(),
              artist: t.artist?.name?.trim() || artistName,
              artistBrowseId: browseId,
              album: t.album?.title?.trim() || t.title.trim(),
              genre: inferServerMusicGenre({ title: t.title, artist: artistName, album: t.album?.title }),
              durationSec: Number(t.duration) || 180,
              year: currentYear,
              coverUrl: t.album?.cover_big || t.album?.cover_medium || avatarUrl,
              sourceType: 'stream' as const,
              streamProvider: 'YouTube Music' as const,
              isPreview: false as const,
              formatLabel: 'Audio HD · Completa',
              sampleRateLabel: 'Catálogo HD · Completa',
            }));

          const rawAlbums = albRes.status === 'fulfilled' ? albRes.value.data ?? [] : [];
          const albums: ApiArtistAlbum[] = [];
          const singles: ApiArtistAlbum[] = [];
          for (const alb of rawAlbums) {
            if (!alb?.id || !alb.title) continue;
            const year = alb.release_date?.slice(0, 4) || '';
            const rType = alb.record_type === 'album' ? 'Álbum' : alb.record_type === 'ep' ? 'EP' : 'Single';
            const mapped: ApiArtistAlbum = {
              browseId: `dz-alb-${alb.id}`,
              title: alb.title.trim(),
              year,
              releaseDate: alb.release_date,
              typeLabel: rType,
              isStandaloneSingle: rType === 'Single',
              coverUrl: alb.cover_big || alb.cover_medium || avatarUrl,
            };
            if (rType === 'Álbum') albums.push(mapped);
            else singles.push(mapped);
          }

          const relatedArtists: ApiArtistSummary[] = (
            relRes.status === 'fulfilled' ? relRes.value.data ?? [] : []
          )
            .filter((a) => Boolean(a?.id && a?.name))
            .map((a) => ({
              browseId: `dz-${a.id}`,
              name: a.name!.trim(),
              subtitle:
                typeof a.nb_fan === 'number' && a.nb_fan > 0
                  ? `${a.nb_fan.toLocaleString('es-ES')} fans`
                  : 'Artista',
              avatarUrl: a.picture_big || a.picture_medium,
            }));

          const fansLabel =
            typeof info?.nb_fan === 'number' && info.nb_fan > 0
              ? `${info.nb_fan.toLocaleString('es-ES')} fans`
              : '';

          res.setHeader('Cache-Control', 'public, max-age=300');
          res.json({
            browseId,
            name: artistName,
            description: [fansLabel, albums.length > 0 ? `${albums.length} álbumes` : '', singles.length > 0 ? `${singles.length} singles/EPs` : '']
              .filter(Boolean)
              .join(' · '),
            avatarUrl,
            bannerUrl: albums[0]?.coverUrl || avatarUrl,
            topTracks,
            albums,
            singles,
            collaborationTracks: [],
            relatedArtists,
          });
          return;
        }
      }

      let catalogArtist = spanishCatalogStore.findArtist(browseId) ?? spanishCatalogStore.findArtist(nameQuery);
      if (catalogArtist && refreshCatalog) {
        const synced = await spanishCatalogStore.syncNewReleasesForArtist(catalogArtist.slug);
        if (synced.artist) catalogArtist = synced.artist;
      }

      if (catalogArtist) {
        const [ytCardRes, ytTracksRes] = await Promise.allSettled([
          Promise.race([
            fetchSearchArtistCard(catalogArtist.name),
            new Promise<null>((resolve) => setTimeout(() => resolve(null), 900)),
          ]),
          Promise.race([
            searchYouTubeMusic(catalogArtist.name, 14, 'songs'),
            new Promise<ApiTrack[]>((resolve) => setTimeout(() => resolve([]), 900)),
          ]),
        ]);

        const ytCard = ytCardRes.status === 'fulfilled' ? ytCardRes.value : null;
        const ytSongs = ytTracksRes.status === 'fulfilled' ? ytTracksRes.value : [];

        const catalogAlbums: ApiArtistAlbum[] = [];
        const catalogSingles: ApiArtistAlbum[] = [];
        const catalogSampleTracks: ApiTrack[] = [];

        for (const rel of catalogArtist.releases) {
          const mappedRel: ApiArtistAlbum = {
            browseId: rel.id,
            title: rel.title,
            year: String(rel.year),
            releaseDate: rel.releaseDate,
            typeLabel: rel.releaseType,
            trackCount: rel.trackCount,
            isStandaloneSingle: rel.isStandaloneSingle,
            coverUrl: rel.coverUrl || catalogArtist.avatarUrl,
          };
          if (rel.releaseType === 'Álbum') {
            catalogAlbums.push(mappedRel);
          } else {
            catalogSingles.push(mappedRel);
          }
          if (catalogSampleTracks.length < 24 && rel.tracks.length > 0) {
            const takeCount = rel.releaseType === 'Álbum' ? 3 : 1;
            for (const tr of rel.tracks.slice(0, takeCount)) {
              catalogSampleTracks.push(mapCatalogTrackToApiTrack(tr, catalogArtist, false));
            }
          }
        }

        const mergedTopTracks = dedupeTracks([
          ytSongs.filter((t) =>
            normalizeMatchText(t.artist).includes(normalizeMatchText(catalogArtist!.name).split(' ')[0] ?? ''),
          ),
          catalogSampleTracks,
        ]).slice(0, 24);

        const crossCollabs = latinCatalogStore
          .findCollaborationsForArtist(catalogArtist.name)
          .map(({ artist, track }) => mapCatalogTrackToApiTrack(track, artist, true));

        res.json({
          browseId: `es-cat-${catalogArtist.slug}`,
          name: catalogArtist.name,
          category: catalogArtist.category,
          country: 'España',
          isSpanishCatalog: true,
          slug: catalogArtist.slug,
          releaseCount: catalogArtist.releaseCount,
          uniqueTrackCount: catalogArtist.uniqueTrackCount,
          description: `Catálogo musical español verificado · ${catalogArtist.category} · ${catalogArtist.releaseCount} lanzamientos y ${catalogArtist.uniqueTrackCount} canciones registradas.`,
          monthlyListeners: ytCard?.subtitle && ytCard.subtitle !== 'Artista' ? ytCard.subtitle : undefined,
          avatarUrl: ytCard?.avatarUrl || catalogArtist.avatarUrl,
          bannerUrl: catalogAlbums[0]?.coverUrl || ytCard?.avatarUrl || catalogArtist.avatarUrl,
          topTracks: mergedTopTracks,
          albums: catalogAlbums,
          singles: catalogSingles,
          collaborationTracks: crossCollabs,
          relatedArtists: [],
        });
        return;
      }

      let latinArtist = latinCatalogStore.findArtist(browseId) ?? latinCatalogStore.findArtist(nameQuery);
      if (latinArtist && (!latinArtist.hydrated || latinArtist.releases.length === 0 || refreshCatalog)) {
        const hydrated = await latinCatalogStore.hydrateArtist(latinArtist.slug, refreshCatalog);
        if (hydrated) latinArtist = hydrated;
      }

      if (latinArtist) {
        const [ytCardRes, ytTracksRes] = await Promise.allSettled([
          Promise.race([
            fetchSearchArtistCard(latinArtist.name),
            new Promise<null>((resolve) => setTimeout(() => resolve(null), 900)),
          ]),
          Promise.race([
            searchYouTubeMusic(latinArtist.name, 14, 'songs'),
            new Promise<ApiTrack[]>((resolve) => setTimeout(() => resolve([]), 900)),
          ]),
        ]);

        const ytCard = ytCardRes.status === 'fulfilled' ? ytCardRes.value : null;
        const ytSongs = ytTracksRes.status === 'fulfilled' ? ytTracksRes.value : [];

        const catalogAlbums: ApiArtistAlbum[] = [];
        const catalogSingles: ApiArtistAlbum[] = [];
        const catalogSampleTracks: ApiTrack[] = [];

        for (const rel of latinArtist.releases) {
          const mappedRel: ApiArtistAlbum = {
            browseId: rel.id,
            title: rel.title,
            year: String(rel.year),
            releaseDate: rel.releaseDate,
            typeLabel: rel.releaseType,
            trackCount: rel.trackCount,
            isStandaloneSingle: rel.isStandaloneSingle,
            coverUrl: rel.coverUrl || latinArtist.avatarUrl,
          };
          if (rel.releaseType === 'Álbum') {
            catalogAlbums.push(mappedRel);
          } else {
            catalogSingles.push(mappedRel);
          }
          if (catalogSampleTracks.length < 28 && rel.tracks.length > 0) {
            const takeCount = rel.releaseType === 'Álbum' ? 3 : 1;
            for (const tr of rel.tracks.slice(0, takeCount)) {
              catalogSampleTracks.push(mapCatalogTrackToApiTrack(tr, latinArtist, true));
            }
          }
        }

        const mergedTopTracks = dedupeTracks([
          ytSongs.filter((t) =>
            normalizeMatchText(t.artist).includes(normalizeMatchText(latinArtist!.name).split(' ')[0] ?? ''),
          ),
          catalogSampleTracks,
        ]).slice(0, 28);

        const collabMatches = latinCatalogStore
          .findCollaborationsForArtist(latinArtist.name, latinArtist.slug)
          .map(({ artist, track }) => mapCatalogTrackToApiTrack(track, artist, true));

        res.json({
          browseId: `lat-cat-${latinArtist.slug}`,
          name: latinArtist.name,
          category: latinArtist.primaryGenre,
          country: latinArtist.country,
          regionGroup: latinArtist.regionGroup,
          genres: latinArtist.genres,
          isLatinCatalog: true,
          slug: latinArtist.slug,
          releaseCount: latinArtist.releaseCount,
          uniqueTrackCount: latinArtist.uniqueTrackCount,
          description: `${latinArtist.country} · ${latinArtist.genres.join(' · ')} · ${latinArtist.releaseCount} lanzamientos y ${latinArtist.uniqueTrackCount} canciones registradas.`,
          monthlyListeners: ytCard?.subtitle && ytCard.subtitle !== 'Artista' ? ytCard.subtitle : undefined,
          avatarUrl: ytCard?.avatarUrl || latinArtist.avatarUrl || catalogAlbums[0]?.coverUrl,
          bannerUrl: catalogAlbums[0]?.coverUrl || ytCard?.avatarUrl || latinArtist.avatarUrl,
          topTracks: mergedTopTracks,
          albums: catalogAlbums,
          singles: catalogSingles,
          collaborationTracks: collabMatches,
          relatedArtists: [],
        });
        return;
      }

      let prefetchedSearchSongs: ApiTrack[] | null = null;
      if (!browseId && nameQuery) {
        const [foundCard, parallelSongs] = await Promise.all([
          fetchSearchArtistCard(nameQuery),
          searchYouTubeMusic(nameQuery, 20, 'songs'),
        ]);
        if (foundCard?.browseId) browseId = foundCard.browseId;
        prefetchedSearchSongs = parallelSongs;
      }

      if (!browseId) {
        const fallbackTracks = (prefetchedSearchSongs ?? (await searchYouTubeMusic(nameQuery, 12))).slice(0, 20);
        res.json({
          browseId: `search-${encodeURIComponent(nameQuery)}`,
          name: nameQuery,
          description: '',
          topTracks: fallbackTracks,
          albums: [],
          singles: [],
          relatedArtists: [],
        });
        return;
      }

      const [browsePayload, searchSongs] = await Promise.all([
        fetchJson<{
          header?: {
            musicImmersiveHeaderRenderer?: {
              title?: { runs?: Array<{ text?: string }> };
              description?: { runs?: Array<{ text?: string }> };
              monthlyListenerCount?: { runs?: Array<{ text?: string }> };
              subscriptionButton?: {
                subscribeButtonRenderer?: { subscriberCountText?: { runs?: Array<{ text?: string }> } };
              };
              thumbnail?: { musicThumbnailRenderer?: { thumbnail?: { thumbnails?: Array<{ url?: string }> } } };
            };
            musicVisualHeaderRenderer?: {
              title?: { runs?: Array<{ text?: string }> };
              thumbnail?: { musicThumbnailRenderer?: { thumbnail?: { thumbnails?: Array<{ url?: string }> } } };
              foregroundThumbnail?: { musicThumbnailRenderer?: { thumbnail?: { thumbnails?: Array<{ url?: string }> } } };
            };
          };
          contents?: {
            singleColumnBrowseResultsRenderer?: {
              tabs?: Array<{
                tabRenderer?: {
                  content?: {
                    sectionListRenderer?: {
                      contents?: Array<{
                        musicShelfRenderer?: {
                          contents?: Array<{
                            musicResponsiveListItemRenderer?: {
                              playlistItemData?: { videoId?: string };
                              thumbnail?: { musicThumbnailRenderer?: { thumbnail?: { thumbnails?: Array<{ url?: string }> } } };
                              flexColumns?: Array<{
                                musicResponsiveListItemFlexColumnRenderer?: {
                                  text?: {
                                    runs?: Array<{
                                      text?: string;
                                      navigationEndpoint?: { browseEndpoint?: { browseId?: string } };
                                    }>;
                                  };
                                };
                              }>;
                            };
                          }>;
                        };
                        musicCarouselShelfRenderer?: {
                          header?: {
                            musicCarouselShelfBasicHeaderRenderer?: {
                              title?: { runs?: Array<{ text?: string }> };
                            };
                          };
                          contents?: Array<{
                            musicTwoRowItemRenderer?: {
                              title?: { runs?: Array<{ text?: string }> };
                              subtitle?: { runs?: Array<{ text?: string }> };
                              navigationEndpoint?: { browseEndpoint?: { browseId?: string } };
                              thumbnailRenderer?: { musicThumbnailRenderer?: { thumbnail?: { thumbnails?: Array<{ url?: string }> } } };
                            };
                          }>;
                        };
                      }>;
                    };
                  };
                };
              }>;
            };
          };
        }>('https://music.youtube.com/youtubei/v1/browse?prettyPrint=false', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            context: {
              client: {
                clientName: 'WEB_REMIX',
                clientVersion: '1.20250101.01.00',
                hl: 'es',
                gl: 'ES',
              },
            },
            browseId,
          }),
        }),
        prefetchedSearchSongs !== null
          ? Promise.resolve(prefetchedSearchSongs)
          : nameQuery
            ? searchYouTubeMusic(nameQuery, 16)
            : Promise.resolve([]),
      ]);

      const hdr =
        browsePayload.header?.musicImmersiveHeaderRenderer ??
        browsePayload.header?.musicVisualHeaderRenderer;
      const artistName =
        (hdr?.title?.runs ?? []).map((r) => r.text ?? '').join('').trim() || nameQuery || 'Artista';
      const imm = browsePayload.header?.musicImmersiveHeaderRenderer;
      const vis = browsePayload.header?.musicVisualHeaderRenderer;
      const thumbs =
        imm?.thumbnail?.musicThumbnailRenderer?.thumbnail?.thumbnails ??
        vis?.foregroundThumbnail?.musicThumbnailRenderer?.thumbnail?.thumbnails ??
        vis?.thumbnail?.musicThumbnailRenderer?.thumbnail?.thumbnails ??
        [];
      const bannerUrl = thumbs[thumbs.length - 1]?.url;
      const avatarUrl = upgradeYtThumb(thumbs[0]?.url ?? bannerUrl, 'w544-h544-l90-rj');
      const monthlyListeners = (imm?.monthlyListenerCount?.runs ?? [])
        .map((r) => r.text ?? '')
        .join('')
        .trim();
      const subscribers = (
        imm?.subscriptionButton?.subscribeButtonRenderer?.subscriberCountText?.runs ?? []
      )
        .map((r) => r.text ?? '')
        .join('')
        .trim();
      const description = (imm?.description?.runs ?? []).map((r) => r.text ?? '').join('').trim();

      const secs =
        browsePayload.contents?.singleColumnBrowseResultsRenderer?.tabs?.[0]?.tabRenderer?.content
          ?.sectionListRenderer?.contents ?? [];

      const shelfSongs: ApiTrack[] = [];
      const albums: ApiArtistAlbum[] = [];
      const singles: ApiArtistAlbum[] = [];
      const relatedArtists: ApiArtistSummary[] = [];
      const currentYear = new Date().getFullYear();

      for (const sec of secs) {
        if (sec.musicShelfRenderer) {
          for (const row of sec.musicShelfRenderer.contents ?? []) {
            const m = row.musicResponsiveListItemRenderer;
            const vid = m?.playlistItemData?.videoId;
            if (!vid) continue;
            const title = (
              m?.flexColumns?.[0]?.musicResponsiveListItemFlexColumnRenderer?.text?.runs ?? []
            )
              .map((r) => r.text ?? '')
              .join('')
              .trim();
            if (!title) continue;
            const artistRuns =
              m?.flexColumns?.[1]?.musicResponsiveListItemFlexColumnRenderer?.text?.runs ?? [];
            const trackArtist =
              artistRuns.map((r) => r.text ?? '').join('').trim() || artistName;
            const albumName =
              (m?.flexColumns?.[3]?.musicResponsiveListItemFlexColumnRenderer?.text?.runs ?? [])
                .map((r) => r.text ?? '')
                .join('')
                .trim() || title;
            const songThumbs =
              m?.thumbnail?.musicThumbnailRenderer?.thumbnail?.thumbnails ?? [];
            const matchingDur = searchSongs.find(
              (s) => s.ytVideoId === vid || normalizeMatchText(s.title) === normalizeMatchText(title),
            )?.durationSec;

            shelfSongs.push({
              id: `yt-${vid}`,
              title,
              artist: trackArtist,
              artistBrowseId: browseId,
              album: albumName,
              genre: inferServerMusicGenre({ title, artist: trackArtist, album: albumName }),
              durationSec: matchingDur ?? 210,
              year: currentYear,
              coverUrl: upgradeYtThumb(songThumbs[songThumbs.length - 1]?.url),
              sourceType: 'stream',
              ytVideoId: vid,
              streamProvider: 'YouTube Music',
              isPreview: false,
              formatLabel: 'Audio HD · Completa',
              sampleRateLabel: 'Streaming · Completa',
            });
          }
        }

        if (sec.musicCarouselShelfRenderer) {
          const heading = (
            sec.musicCarouselShelfRenderer.header?.musicCarouselShelfBasicHeaderRenderer?.title
              ?.runs ?? []
          )
            .map((r) => r.text ?? '')
            .join('')
            .toLowerCase();

          for (const item of sec.musicCarouselShelfRenderer.contents ?? []) {
            const two = item.musicTwoRowItemRenderer;
            if (!two) continue;
            const itemTitle = (two.title?.runs ?? []).map((r) => r.text ?? '').join('').trim();
            const itemSub = (two.subtitle?.runs ?? []).map((r) => r.text ?? '').join('').trim();
            const itemBrowseId = two.navigationEndpoint?.browseEndpoint?.browseId;
            const itemThumbs = two.thumbnailRenderer?.musicThumbnailRenderer?.thumbnail?.thumbnails ?? [];
            const cover = upgradeYtThumb(itemThumbs[itemThumbs.length - 1]?.url);
            if (!itemTitle || !itemBrowseId) continue;

            if (heading.includes('álbum') || heading.includes('album')) {
              albums.push({
                browseId: itemBrowseId,
                title: itemTitle,
                year: itemSub || String(currentYear),
                typeLabel: 'Álbum',
                coverUrl: cover,
              });
            } else if (heading.includes('single') || heading.includes('ep')) {
              singles.push({
                browseId: itemBrowseId,
                title: itemTitle,
                year: itemSub || String(currentYear),
                typeLabel: 'Single / EP',
                coverUrl: cover,
              });
            } else if (heading.includes('guste') || heading.includes('similar')) {
              relatedArtists.push({
                browseId: itemBrowseId,
                name: itemTitle,
                subtitle: itemSub || 'Artista',
                avatarUrl: cover,
              });
            }
          }
        }
      }

      const initialTracks = dedupeTracks([shelfSongs, searchSongs]);
      let finalCandidateTracks = initialTracks;
      if (initialTracks.length < 12) {
        const extraSongs = await Promise.race([
          searchYouTubeMusic(artistName, 20, 'songs'),
          new Promise<ApiTrack[]>((resolve) => setTimeout(() => resolve([]), 1200)),
        ]);
        finalCandidateTracks = dedupeTracks([initialTracks, extraSongs]);
      }
      const fastTopTracks = finalCandidateTracks.slice(0, 40);

      res.json({
        browseId,
        name: artistName,
        description,
        monthlyListeners,
        subscribers,
        bannerUrl,
        avatarUrl,
        topTracks: fastTopTracks,
        albums: albums.slice(0, 16),
        singles: singles.slice(0, 16),
        relatedArtists: relatedArtists.slice(0, 8),
      });

      // Pre-warm direct stream URLs in the background without blocking first paint
      void (async () => {
        try {
          const warmed = await enrichTracksWithDirectStream(fastTopTracks, 6, {
            includeSoundCloud: true,
            saavnTimeoutMs: 1400,
            skipFallbackQuery: true,
          });
          scheduleIntroWarm(warmed.slice(0, 6).map((t) => t.streamUrl));
        } catch {
          // Best-effort pre-warm
        }
      })();
    } catch {
      res.status(502).json({ error: 'No se pudo cargar el perfil del artista.' });
    }
  });

  const albumCache = new Map<string, { payload: Record<string, unknown>; expiresAt: number }>();
  const albumInFlight = new Map<string, Promise<Record<string, unknown> | null>>();
  const ALBUM_CACHE_TTL_MS = 15 * 60 * 1000;
  const setAlbumCache = (key: string, payload: Record<string, unknown>) => {
    if (albumCache.size > 250) {
      const oldest = albumCache.keys().next().value;
      if (oldest) albumCache.delete(oldest);
    }
    albumCache.set(key, { payload, expiresAt: Date.now() + ALBUM_CACHE_TTL_MS });
  };

  app.get('/api/music/album', async (req: Request, res: Response) => {
    const browseId = typeof req.query.id === 'string' ? req.query.id.trim().slice(0, 80) : '';
    const title = typeof req.query.title === 'string' ? req.query.title.trim().slice(0, 120) : '';
    const artist = typeof req.query.artist === 'string' ? req.query.artist.trim().slice(0, 120) : '';
    const albumCacheKey = `${browseId.toLowerCase()}::${normalizeCatalogText(title)}::${normalizeCatalogText(artist)}`;

    const cachedAlbum = albumCache.get(albumCacheKey);
    if (cachedAlbum && cachedAlbum.expiresAt > Date.now()) {
      res.setHeader('Cache-Control', 'public, max-age=600');
      res.json(cachedAlbum.payload);
      return;
    }

    const pendingAlbum = albumInFlight.get(albumCacheKey);
    if (pendingAlbum) {
      const shared = await pendingAlbum;
      if (shared) {
        res.setHeader('Cache-Control', 'public, max-age=600');
        res.json(shared);
        return;
      }
    }

    try {
      if (browseId.startsWith('dz-alb-')) {
        const albId = browseId.slice(7).trim();
        if (/^\d+$/.test(albId)) {
          const alb = await fetchJson<{
            title?: string;
            release_date?: string;
            record_type?: string;
            cover_big?: string;
            cover_xl?: string;
            genres?: { data?: Array<{ name?: string }> };
            artist?: { id?: number; name?: string };
            tracks?: {
              data?: Array<{
                id?: number;
                title?: string;
                duration?: number;
                artist?: { name?: string };
              }>;
            };
          }>(`https://api.deezer.com/album/${albId}`, undefined, 900);

          const albTitle = alb.title || title || 'Álbum';
          const albArtist = alb.artist?.name || artist || 'Artista';
          const albArtistId = alb.artist?.id ? `dz-${alb.artist.id}` : undefined;
          const coverUrl = alb.cover_xl || alb.cover_big;
          const year = alb.release_date?.slice(0, 4) || '';
          const genreName = alb.genres?.data?.[0]?.name || inferServerMusicGenre({ title: albTitle, artist: albArtist });
          const tracks: ApiTrack[] = (alb.tracks?.data ?? [])
            .filter((t) => Boolean(t?.id && t?.title))
            .map((t, idx) => ({
              id: `dz-${t.id}`,
              trackNumber: idx + 1,
              title: t.title!.trim(),
              artist: t.artist?.name?.trim() || albArtist,
              artistBrowseId: albArtistId,
              album: albTitle,
              genre: genreName,
              durationSec: Number(t.duration) || 180,
              year: year ? Number(year) : new Date().getFullYear(),
              releaseDate: alb.release_date,
              coverUrl,
              sourceType: 'stream' as const,
              streamProvider: 'YouTube Music' as const,
              isPreview: false as const,
              formatLabel: 'Audio HD · Completa',
              sampleRateLabel: 'Catálogo HD · Completa',
            }));

          const payload = {
            title: albTitle,
            artistName: albArtist,
            artistId: albArtistId,
            coverUrl,
            year,
            releaseDate: alb.release_date,
            typeLabel: alb.record_type === 'album' ? 'Álbum' : alb.record_type === 'ep' ? 'EP' : 'Single',
            genre: genreName,
            tracks,
          };
          setAlbumCache(albumCacheKey, payload);
          res.setHeader('Cache-Control', 'public, max-age=600');
          res.json(payload);
          return;
        }
      }

      const catalogRelease = spanishCatalogStore.findRelease(browseId, title, artist);
      if (catalogRelease) {
        const { artist: catArtist, release } = catalogRelease;
        const tracks = release.tracks.map((tr) => mapCatalogTrackToApiTrack(tr, catArtist, false));
        const payload = {
          title: release.title,
          artistName: catArtist.name,
          artistId: `es-cat-${catArtist.slug}`,
          coverUrl: release.coverUrl || catArtist.avatarUrl,
          year: String(release.year),
          releaseDate: release.releaseDate,
          typeLabel: release.releaseType,
          genre: release.genre,
          isSpanishCatalog: true,
          tracks,
        };
        setAlbumCache(albumCacheKey, payload);
        res.setHeader('Cache-Control', 'public, max-age=600');
        res.json(payload);
        return;
      }

      const latinRelease = latinCatalogStore.findRelease(browseId, title, artist);
      if (latinRelease) {
        const { artist: latArtist, release } = latinRelease;
        const tracks = release.tracks.map((tr) => mapCatalogTrackToApiTrack(tr, latArtist, true));
        const payload = {
          title: release.title,
          artistName: latArtist.name,
          artistId: `lat-cat-${latArtist.slug}`,
          coverUrl: release.coverUrl || latArtist.avatarUrl,
          year: String(release.year),
          releaseDate: release.releaseDate,
          typeLabel: release.releaseType,
          genre: release.genre || latArtist.primaryGenre,
          isLatinCatalog: true,
          tracks,
        };
        setAlbumCache(albumCacheKey, payload);
        res.setHeader('Cache-Control', 'public, max-age=600');
        res.json(payload);
        return;
      }

      if (browseId.startsWith('MPREb_')) {
        const payload = await fetchJson<{
          header?: {
            musicResponsiveHeaderRenderer?: {
              title?: { runs?: Array<{ text?: string }> };
              subtitle?: { runs?: Array<{ text?: string }> };
              thumbnail?: { musicThumbnailRenderer?: { thumbnail?: { thumbnails?: Array<{ url?: string }> } } };
            };
          };
          contents?: {
            twoColumnBrowseResultsRenderer?: {
              tabs?: Array<{
                tabRenderer?: {
                  content?: {
                    sectionListRenderer?: {
                      contents?: Array<{
                        musicResponsiveHeaderRenderer?: {
                          title?: { runs?: Array<{ text?: string }> };
                          thumbnail?: { musicThumbnailRenderer?: { thumbnail?: { thumbnails?: Array<{ url?: string }> } } };
                        };
                        musicShelfRenderer?: {
                          contents?: Array<{
                            musicResponsiveListItemRenderer?: {
                              playlistItemData?: { videoId?: string };
                              fixedColumns?: Array<{
                                musicResponsiveListItemFixedColumnRenderer?: {
                                  text?: { runs?: Array<{ text?: string }> };
                                };
                              }>;
                              flexColumns?: Array<{
                                musicResponsiveListItemFlexColumnRenderer?: {
                                  text?: { runs?: Array<{ text?: string }> };
                                };
                              }>;
                            };
                          }>;
                        };
                      }>;
                    };
                  };
                };
              }>;
              secondaryContents?: {
                sectionListRenderer?: {
                  contents?: Array<{
                    musicShelfRenderer?: {
                      contents?: Array<{
                        musicResponsiveListItemRenderer?: {
                          playlistItemData?: { videoId?: string };
                          fixedColumns?: Array<{
                            musicResponsiveListItemFixedColumnRenderer?: {
                              text?: { runs?: Array<{ text?: string }> };
                            };
                          }>;
                          flexColumns?: Array<{
                            musicResponsiveListItemFlexColumnRenderer?: {
                              text?: { runs?: Array<{ text?: string }> };
                            };
                          }>;
                        };
                      }>;
                    };
                  }>;
                };
              };
            };
          };
        }>('https://music.youtube.com/youtubei/v1/browse?prettyPrint=false', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            context: {
              client: {
                clientName: 'WEB_REMIX',
                clientVersion: '1.20250101.01.00',
                hl: 'es',
                gl: 'ES',
              },
            },
            browseId,
          }),
        });

        const twoCol = payload.contents?.twoColumnBrowseResultsRenderer;
        const headerBlock =
          twoCol?.tabs?.[0]?.tabRenderer?.content?.sectionListRenderer?.contents?.[0]
            ?.musicResponsiveHeaderRenderer ?? payload.header?.musicResponsiveHeaderRenderer;
        const albumTitle =
          (headerBlock?.title?.runs ?? []).map((r) => r.text ?? '').join('').trim() || title || 'Álbum';
        const albumThumbs =
          headerBlock?.thumbnail?.musicThumbnailRenderer?.thumbnail?.thumbnails ?? [];
        const albumCover = upgradeYtThumb(albumThumbs[albumThumbs.length - 1]?.url);

        const rows =
          twoCol?.secondaryContents?.sectionListRenderer?.contents?.[0]?.musicShelfRenderer
            ?.contents ??
          twoCol?.tabs?.[0]?.tabRenderer?.content?.sectionListRenderer?.contents?.find(
            (c) => c.musicShelfRenderer,
          )?.musicShelfRenderer?.contents ??
          [];

        const parsedTracks: ApiTrack[] = [];
        const seenTrackIds = new Set<string>();
        const seenRowKeys = new Set<string>();
        for (const r of rows) {
          const m = r.musicResponsiveListItemRenderer;
          const vid = m?.playlistItemData?.videoId;
          if (!vid) continue;
          const tTitle = (
            m?.flexColumns?.[0]?.musicResponsiveListItemFlexColumnRenderer?.text?.runs ?? []
          )
            .map((x) => x.text ?? '')
            .join('')
            .trim();
          const tArtist =
            (m?.flexColumns?.[1]?.musicResponsiveListItemFlexColumnRenderer?.text?.runs ?? [])
              .map((x) => x.text ?? '')
              .join('')
              .trim() || artist || 'Artista';
          const durText = (
            m?.fixedColumns?.[0]?.musicResponsiveListItemFixedColumnRenderer?.text?.runs ?? []
          )
            .map((x) => x.text ?? '')
            .join('')
            .trim();
          const durSec = parseDurationText(durText) || 180;
          if (!tTitle) continue;
          const rowKey = `${vid}::${normalizeMatchText(tTitle)}::${normalizeMatchText(tArtist)}`;
          if (seenRowKeys.has(rowKey)) continue;
          seenRowKeys.add(rowKey);

          const trackNumber = parsedTracks.length + 1;
          const baseId = `yt-${vid}`;
          let trackId = baseId;
          if (seenTrackIds.has(trackId)) {
            trackId = `${baseId}-t${trackNumber}`;
            let suffix = 2;
            while (seenTrackIds.has(trackId)) {
              trackId = `${baseId}-t${trackNumber}-${suffix}`;
              suffix += 1;
            }
          }
          seenTrackIds.add(trackId);

          parsedTracks.push({
            id: trackId,
            trackNumber,
            title: tTitle,
            artist: tArtist,
            album: albumTitle,
            genre: inferServerMusicGenre({ title: tTitle, artist: tArtist, album: albumTitle }),
            durationSec: durSec,
            year: new Date().getFullYear(),
            coverUrl: albumCover,
            sourceType: 'stream',
            ytVideoId: vid,
            streamProvider: 'YouTube Music',
            isPreview: false,
            formatLabel: 'Audio HD · Completa',
            sampleRateLabel: 'Streaming · Completa',
          });
        }

        if (parsedTracks.length > 0) {
          const payload = { title: albumTitle, coverUrl: albumCover, tracks: parsedTracks };
          setAlbumCache(albumCacheKey, payload);
          res.setHeader('Cache-Control', 'public, max-age=600');
          res.json(payload);
          void (async () => {
            try {
              const warmed = await enrichTracksWithDirectStream(parsedTracks, 6, {
                includeSoundCloud: true,
                saavnTimeoutMs: 1400,
                skipFallbackQuery: true,
              });
              scheduleIntroWarm(warmed.slice(0, 6).map((t) => t.streamUrl));
            } catch {
              // Best-effort pre-warm
            }
          })();
          return;
        }
      }

      const fallbackTask = (async () => {
        const fallbackTracks = await searchYouTubeMusic(`${title} ${artist}`.trim(), 12, 'songs', 1300);
        const payload = { title: title || 'Álbum', tracks: fallbackTracks };
        if (fallbackTracks.length > 0) {
          setAlbumCache(albumCacheKey, payload);
        }
        return payload;
      })();
      albumInFlight.set(albumCacheKey, fallbackTask);
      const fallbackPayload = await fallbackTask.finally(() => {
        albumInFlight.delete(albumCacheKey);
      });
      res.setHeader('Cache-Control', 'public, max-age=300');
      res.json(fallbackPayload);
      const fallbackTracks = fallbackPayload.tracks as ApiTrack[];
      void (async () => {
        try {
          const warmed = await enrichTracksWithDirectStream(fallbackTracks, 6, {
            includeSoundCloud: true,
            saavnTimeoutMs: 1400,
            skipFallbackQuery: true,
          });
          scheduleIntroWarm(warmed.slice(0, 6).map((t) => t.streamUrl));
        } catch {
          // Best-effort pre-warm
        }
      })();
    } catch {
      res.status(502).json({ error: 'No se pudo cargar el álbum.', tracks: [] });
    }
  });

  app.get('/api/music/import-playlist', async (req: Request, res: Response) => {
    const rawId = typeof req.query.id === 'string' ? req.query.id.trim() : '';
    const playlistId = rawId.replace(/^VL/i, '').slice(0, 80);
    if (!/^[A-Za-z0-9_-]{10,80}$/.test(playlistId)) {
      res.status(400).json({ error: 'ID de playlist inválido.', title: '', tracks: [] });
      return;
    }

    const browseId = `VL${playlistId}`;
    try {
      type YtRuns = { runs?: Array<{ text?: string }> };
      type YtThumb = { thumbnails?: Array<{ url?: string }> };
      type YtRow = {
        musicResponsiveListItemRenderer?: {
          playlistItemData?: { videoId?: string };
          thumbnail?: { musicThumbnailRenderer?: { thumbnail?: YtThumb } };
          fixedColumns?: Array<{ musicResponsiveListItemFixedColumnRenderer?: { text?: YtRuns } }>;
          flexColumns?: Array<{ musicResponsiveListItemFlexColumnRenderer?: { text?: YtRuns } }>;
        };
      };
      type YtSection = {
        musicResponsiveHeaderRenderer?: {
          title?: YtRuns;
          thumbnail?: { musicThumbnailRenderer?: { thumbnail?: YtThumb } };
        };
        musicShelfRenderer?: { contents?: YtRow[] };
        musicPlaylistShelfRenderer?: { contents?: YtRow[] };
      };
      const payload = await fetchJson<{
        header?: {
          musicEditablePlaylistDetailHeaderRenderer?: {
            header?: {
              musicDetailHeaderRenderer?: { title?: YtRuns; thumbnail?: { croppedSquareThumbnailRenderer?: { thumbnail?: YtThumb } } };
            };
          };
          musicDetailHeaderRenderer?: { title?: YtRuns; thumbnail?: { croppedSquareThumbnailRenderer?: { thumbnail?: YtThumb } } };
          musicResponsiveHeaderRenderer?: { title?: YtRuns; thumbnail?: { musicThumbnailRenderer?: { thumbnail?: YtThumb } } };
        };
        contents?: {
          twoColumnBrowseResultsRenderer?: {
            tabs?: Array<{ tabRenderer?: { content?: { sectionListRenderer?: { contents?: YtSection[] } } } }>;
            secondaryContents?: { sectionListRenderer?: { contents?: YtSection[] } };
          };
          singleColumnBrowseResultsRenderer?: {
            tabs?: Array<{ tabRenderer?: { content?: { sectionListRenderer?: { contents?: YtSection[] } } } }>;
          };
        };
      }>('https://music.youtube.com/youtubei/v1/browse?prettyPrint=false', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          context: {
            client: {
              clientName: 'WEB_REMIX',
              clientVersion: '1.20250101.01.00',
              hl: 'es',
              gl: 'ES',
            },
          },
          browseId,
        }),
      });

      const twoCol = payload.contents?.twoColumnBrowseResultsRenderer;
      const singleCol = payload.contents?.singleColumnBrowseResultsRenderer;
      const leftSections = twoCol?.tabs?.[0]?.tabRenderer?.content?.sectionListRenderer?.contents ?? [];
      const rightSections = twoCol?.secondaryContents?.sectionListRenderer?.contents ?? [];
      const singleSections = singleCol?.tabs?.[0]?.tabRenderer?.content?.sectionListRenderer?.contents ?? [];

      const respHeader =
        leftSections.find((s) => s.musicResponsiveHeaderRenderer)?.musicResponsiveHeaderRenderer ??
        payload.header?.musicResponsiveHeaderRenderer;
      const detailHeader =
        payload.header?.musicEditablePlaylistDetailHeaderRenderer?.header?.musicDetailHeaderRenderer ??
        payload.header?.musicDetailHeaderRenderer;

      const playlistTitle =
        (respHeader?.title?.runs ?? detailHeader?.title?.runs ?? [])
          .map((r) => r.text ?? '')
          .join('')
          .trim() || 'Lista importada';

      const headerThumbs =
        respHeader?.thumbnail?.musicThumbnailRenderer?.thumbnail?.thumbnails ??
        detailHeader?.thumbnail?.croppedSquareThumbnailRenderer?.thumbnail?.thumbnails ??
        [];
      const playlistCover = upgradeYtThumb(headerThumbs[headerThumbs.length - 1]?.url);

      const allSections = [...rightSections, ...leftSections, ...singleSections];
      const rows =
        allSections.find((s) => s.musicPlaylistShelfRenderer?.contents?.length)?.musicPlaylistShelfRenderer?.contents ??
        allSections.find((s) => s.musicShelfRenderer?.contents?.length)?.musicShelfRenderer?.contents ??
        [];

      const parsedTracks: ApiTrack[] = [];
      const seenIds = new Set<string>();
      for (const r of rows) {
        const m = r.musicResponsiveListItemRenderer;
        const vid = m?.playlistItemData?.videoId;
        if (!vid || seenIds.has(vid)) continue;
        seenIds.add(vid);
        const tTitle = (m?.flexColumns?.[0]?.musicResponsiveListItemFlexColumnRenderer?.text?.runs ?? [])
          .map((x) => x.text ?? '')
          .join('')
          .trim();
        const rawMeta = (m?.flexColumns?.[1]?.musicResponsiveListItemFlexColumnRenderer?.text?.runs ?? [])
          .map((x) => x.text ?? '')
          .join('')
          .trim();
        const tArtist = rawMeta.split(/\s*[•·]\s*/)[0]?.trim() || 'Artista';
        const durText = (m?.fixedColumns?.[0]?.musicResponsiveListItemFixedColumnRenderer?.text?.runs ?? [])
          .map((x) => x.text ?? '')
          .join('')
          .trim();
        const rowThumbs = m?.thumbnail?.musicThumbnailRenderer?.thumbnail?.thumbnails ?? [];
        const rowCover = upgradeYtThumb(rowThumbs[rowThumbs.length - 1]?.url) ?? playlistCover;
        if (!tTitle) continue;
        parsedTracks.push({
          id: `yt-${vid}`,
          trackNumber: parsedTracks.length + 1,
          title: tTitle,
          artist: tArtist,
          album: playlistTitle,
          genre: inferServerMusicGenre({ title: tTitle, artist: tArtist, album: playlistTitle }),
          durationSec: parseDurationText(durText) || 180,
          year: new Date().getFullYear(),
          coverUrl: rowCover,
          sourceType: 'stream',
          ytVideoId: vid,
          streamProvider: 'YouTube Music',
          isPreview: false,
          formatLabel: 'Audio HD · Completa',
          sampleRateLabel: 'Streaming · Completa',
        });
        if (parsedTracks.length >= 100) break;
      }

      if (parsedTracks.length === 0) {
        res.status(404).json({
          error: 'No se encontraron canciones públicas en ese enlace. Verifica que la playlist sea pública o pega las canciones en texto.',
          title: playlistTitle,
          tracks: [],
        });
        return;
      }

      res.json({ title: playlistTitle, coverUrl: playlistCover, tracks: parsedTracks });
    } catch {
      res.status(502).json({
        error: 'No se pudo leer la playlist de YouTube. Asegúrate de que sea pública o importa mediante texto/archivo.',
        title: '',
        tracks: [],
      });
    }
  });

  const lyricsTranslateCache = new Map<
    string,
    { lines: string[]; sourceLang: string; targetLang: string; expiresAt: number }
  >();

  app.post('/api/music/lyrics/translate', translateRateLimiter, async (req: Request, res: Response) => {
    try {
      const body = req.body as {
        lines?: unknown;
        targetLang?: unknown;
        mode?: unknown;
      };
      if (!Array.isArray(body?.lines) || body.lines.length === 0) {
        res.status(400).json({ error: 'Faltan las líneas de la letra.', lines: [] });
        return;
      }
      const mode = body.mode === 'romanize' ? 'romanize' : 'translate';
      const rawTarget = typeof body.targetLang === 'string' ? body.targetLang.trim().toLowerCase() : 'es';
      const targetLang = /^[a-z]{2}(?:-[a-z]{2})?$/.test(rawTarget) ? rawTarget : 'es';
      const lines = body.lines
        .slice(0, 200)
        .map((line) => (typeof line === 'string' ? line.replace(/\r?\n/g, ' ').slice(0, 240) : ''));

      const joined = lines.join('\n');
      if (joined.length > 7500) {
        res.status(400).json({ error: 'La letra es demasiado larga para traducir.', lines: [] });
        return;
      }

      const joinedHash = crypto.createHash('sha256').update(joined).digest('hex').slice(0, 24);
      const cacheKey = `${mode}::${targetLang}::${joinedHash}::${joined.length}`;
      const cached = lyricsTranslateCache.get(cacheKey);
      if (cached && cached.expiresAt > Date.now() && cached.lines.length === lines.length) {
        res.setHeader('Cache-Control', 'public, max-age=1800');
        res.json({
          lines: cached.lines,
          sourceLang: cached.sourceLang,
          targetLang: cached.targetLang,
          mode,
        });
        return;
      }

      if (mode === 'romanize') {
        // Use explicit delimiter per non-empty line so Google returns exact line-aligned transliterations
        const sep = '\n';
        const nonEmptyIndices: number[] = [];
        const nonEmptyTexts: string[] = [];
        for (let i = 0; i < lines.length; i += 1) {
          const t = lines[i].trim();
          if (t) {
            nonEmptyIndices.push(i);
            nonEmptyTexts.push(t);
          }
        }
        const outLines = lines.map((l) => l);
        let sourceLang = 'auto';
        const chunkSize = 24;
        for (let start = 0; start < nonEmptyTexts.length; start += chunkSize) {
          const slice = nonEmptyTexts.slice(start, start + chunkSize);
          const q = slice.map((t) => `${t} ||`).join(' ');
          const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=en&dt=rm&q=${encodeURIComponent(q)}`;
          const r = await fetch(url, { signal: AbortSignal.timeout(6000) });
          if (!r.ok) throw new Error('Romanization upstream failed');
          const data = (await r.json()) as unknown[];
          if (typeof data?.[2] === 'string' && sourceLang === 'auto') sourceLang = data[2];
          const segs = Array.isArray(data?.[0]) ? (data[0] as unknown[][]) : [];
          const rmJoined = segs
            .map((seg) => (typeof seg?.[3] === 'string' ? seg[3] : typeof seg?.[2] === 'string' ? seg[2] : ''))
            .filter(Boolean)
            .join(' ')
            .trim();
          const rmParts = rmJoined
            ? rmJoined
                .split(/\s*\|\s*\|\s*/)
                .map((s) => s.replace(/^\|+\s*|\s*\|+$/g, '').trim())
            : [];
          for (let j = 0; j < slice.length; j += 1) {
            const origIdx = nonEmptyIndices[start + j];
            const candidate = rmParts[j];
            outLines[origIdx] = candidate && candidate.length > 0 ? candidate : slice[j];
          }
        }
        void sep;
        lyricsTranslateCache.set(cacheKey, {
          lines: outLines,
          sourceLang,
          targetLang: 'latin',
          expiresAt: Date.now() + 30 * 60_000,
        });
        if (lyricsTranslateCache.size > 200) {
          const first = lyricsTranslateCache.keys().next().value;
          if (first) lyricsTranslateCache.delete(first);
        }
        res.json({ lines: outLines, sourceLang, targetLang: 'latin', mode });
        return;
      }

      const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=${encodeURIComponent(targetLang)}&dt=t&q=${encodeURIComponent(joined)}`;
      const r = await fetch(url, { signal: AbortSignal.timeout(6000) });
      if (!r.ok) {
        if (r.status === 429) {
          res.status(429).json({
            error: 'El servicio de traducción está saturado temporalmente. Inténtalo de nuevo en unos segundos.',
            lines: [],
          });
          return;
        }
        res.status(502).json({ error: 'No se pudo traducir la letra en este momento.', lines: [] });
        return;
      }
      const data = (await r.json()) as unknown[];
      const segs = Array.isArray(data?.[0]) ? (data[0] as unknown[][]) : [];
      const translatedText = segs.map((seg) => (typeof seg?.[0] === 'string' ? seg[0] : '')).join('');
      const sourceLang = typeof data?.[2] === 'string' ? data[2] : 'auto';
      const splitLines = translatedText.split('\n');
      const aligned = lines.map((orig, i) => (splitLines[i] !== undefined ? splitLines[i].trim() : orig));

      lyricsTranslateCache.set(cacheKey, {
        lines: aligned,
        sourceLang,
        targetLang,
        expiresAt: Date.now() + 30 * 60_000,
      });
      if (lyricsTranslateCache.size > 200) {
        const first = lyricsTranslateCache.keys().next().value;
        if (first) lyricsTranslateCache.delete(first);
      }

      res.json({ lines: aligned, sourceLang, targetLang, mode });
    } catch {
      res.status(502).json({ error: 'No se pudo procesar la letra en este momento.', lines: [] });
    }
  });

  const lyricsSearchCache = new Map<
    string,
    { tracks: Array<ApiTrack & { lyricMatch?: string }>; expiresAt: number }
  >();

  function normalizeLyricMatchText(text: string): string {
    return text
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^\p{L}\p{N}\s]+/gu, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function findBestLyricSnippet(plainLyrics: string, rawQuery: string): { score: number; snippet?: string } {
    const lines = plainLyrics
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l.length > 0 && !l.startsWith('['));
    if (lines.length === 0) return { score: 0 };
    const normQuery = normalizeLyricMatchText(rawQuery);
    const queryTokens = normQuery.split(' ').filter((tok) => tok.length >= 2);
    if (queryTokens.length === 0) return { score: 0 };

    const fullNorm = normalizeLyricMatchText(lines.join(' '));
    let exactBonus = 0;
    if (normQuery.length >= 6 && fullNorm.includes(normQuery)) {
      exactBonus = 100;
    }

    let bestScore = 0;
    let bestSnippet: string | undefined;
    for (let i = 0; i < lines.length; i += 1) {
      const windowText = i + 1 < lines.length ? `${lines[i]} / ${lines[i + 1]}` : lines[i];
      const normSingle = normalizeLyricMatchText(lines[i]);
      const normWindow = normalizeLyricMatchText(windowText);
      if (normQuery.length >= 6 && normSingle.includes(normQuery)) {
        return { score: 150, snippet: lines[i].slice(0, 110) };
      }
      if (normQuery.length >= 6 && normWindow.includes(normQuery)) {
        const s = 120;
        if (s > bestScore) {
          bestScore = s;
          bestSnippet = windowText.slice(0, 120);
        }
        continue;
      }
      let hits = 0;
      for (const tok of queryTokens) {
        if (normSingle.includes(tok)) hits += 1;
      }
      const ratio = hits / queryTokens.length;
      if (ratio >= 0.6) {
        const score = Math.round(ratio * 60) + (hits >= 3 ? 10 : 0);
        if (score > bestScore) {
          bestScore = score;
          bestSnippet = lines[i].slice(0, 110);
        }
      }
    }
    return { score: bestScore + exactBonus, snippet: bestSnippet };
  }

  app.get('/api/music/search-by-lyrics', async (req: Request, res: Response) => {
    const q = String(req.query.q ?? '').trim();
    if (q.length < 3) {
      res.status(400).json({ error: 'Escribe al menos 3 caracteres de la letra.', tracks: [] });
      return;
    }
    const cleanQuery = q.slice(0, 160);
    const cacheKey = normalizeLyricMatchText(cleanQuery);
    const cached = lyricsSearchCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      res.setHeader('Cache-Control', 'public, max-age=600');
      res.json({ tracks: cached.tracks });
      return;
    }

    try {
      let candidates = await searchYouTubeMusic(cleanQuery, 12, 'songs', 2200);
      if (candidates.length === 0) {
        candidates = await searchYouTubeMusic(`${cleanQuery} lyrics`, 10, 'all', 2200);
      }

      const topForVerify = candidates.slice(0, 6);
      const verified = await Promise.all(
        topForVerify.map(async (track, idx) => {
          let matchScore = 0;
          let lyricMatch: string | undefined;
          try {
            const url = new URL('https://lrclib.net/api/get');
            url.searchParams.set('track_name', track.title);
            url.searchParams.set('artist_name', track.artist);
            const lrRes = await fetch(url.toString(), {
              signal: AbortSignal.timeout(1600),
              headers: { 'User-Agent': 'MeloDix/2.5.1 (LyricsSearch)' },
            });
            if (lrRes.ok) {
              const lrData = (await lrRes.json()) as { plainLyrics?: string; syncedLyrics?: string };
              const rawLyrics = lrData.plainLyrics || lrData.syncedLyrics || '';
              if (rawLyrics) {
                const resMatch = findBestLyricSnippet(rawLyrics, cleanQuery);
                matchScore = resMatch.score;
                lyricMatch = resMatch.snippet;
              }
            }
          } catch {
            // Keep candidate without snippet if LRCLIB times out
          }
          return { track, lyricMatch, matchScore, idx };
        }),
      );

      verified.sort((a, b) => {
        if (b.matchScore !== a.matchScore) return b.matchScore - a.matchScore;
        return a.idx - b.idx;
      });

      const rest = candidates.slice(6).map((t) => ({ ...t }));
      const finalTracks: Array<ApiTrack & { lyricMatch?: string }> = [
        ...verified.map((v) => ({
          ...v.track,
          ...(v.lyricMatch ? { lyricMatch: v.lyricMatch } : {}),
        })),
        ...rest,
      ];

      if (finalTracks.length > 0) {
        if (lyricsSearchCache.size > 120) {
          const oldest = lyricsSearchCache.keys().next().value;
          if (oldest) lyricsSearchCache.delete(oldest);
        }
        lyricsSearchCache.set(cacheKey, {
          tracks: finalTracks,
          expiresAt: Date.now() + 10 * 60_000,
        });
      }

      res.setHeader('Cache-Control', 'public, max-age=300');
      res.json({ tracks: finalTracks });
    } catch {
      res.status(502).json({ error: 'No se pudo buscar por letra en este momento.', tracks: [] });
    }
  });

  function parseIsoDurationSec(iso: unknown): number {
    if (typeof iso !== 'string') return 0;
    const m = iso.match(/^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/i);
    if (!m) return 0;
    return Number(m[1] || 0) * 3600 + Number(m[2] || 0) * 60 + Number(m[3] || 0);
  }

  function decodeHtmlEntities(str: string): string {
    return str
      .replace(/&amp;/g, '&')
      .replace(/&quot;/g, '"')
      .replace(/&#39;|&apos;/g, "'")
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
      .replace(/&#(\d+);/g, (_, dec) => String.fromCharCode(parseInt(dec, 10)));
  }

  app.get('/api/music/import-external-playlist', async (req: Request, res: Response) => {
    const rawUrl = typeof req.query.url === 'string' ? req.query.url.trim() : '';
    if (!rawUrl || rawUrl.length > 500) {
      res.status(400).json({ error: 'Falta el enlace de Spotify o Apple Music.', entries: [] });
      return;
    }

    // Support Spotify URIs like spotify:playlist:ID or URLs
    const spotifyUriMatch = rawUrl.match(/^spotify:(playlist|album):([A-Za-z0-9]{15,32})$/i);
    let parsedUrl: URL | null = null;
    if (!spotifyUriMatch) {
      try {
        parsedUrl = new URL(rawUrl.startsWith('http') ? rawUrl : `https://${rawUrl}`);
      } catch {
        res.status(400).json({ error: 'El enlace no es válido.', entries: [] });
        return;
      }
    }

    try {
      // ---------- SPOTIFY PUBLIC PLAYLIST / ALBUM ----------
      const spotifyPathMatch = parsedUrl && parsedUrl.hostname.toLowerCase().endsWith('spotify.com')
        ? parsedUrl.pathname.match(/(?:\/intl-[a-z-]+)?\/(playlist|album)\/([A-Za-z0-9]{15,32})/i)
        : null;
      const spType = (spotifyUriMatch?.[1] || spotifyPathMatch?.[1] || '').toLowerCase();
      const spId = spotifyUriMatch?.[2] || spotifyPathMatch?.[2] || '';

      if (spType && spId) {
        const embedUrl = `https://open.spotify.com/embed/${spType}/${spId}`;
        const r = await fetch(embedUrl, {
          headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/125.0 Safari/537.36' },
          signal: AbortSignal.timeout(8000),
        });
        if (!r.ok) {
          res.status(502).json({ error: 'No se pudo acceder a Spotify. Asegúrate de que la lista sea pública.', entries: [] });
          return;
        }
        const html = await r.text();
        const nextMatch = html.match(/<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/);
        if (!nextMatch) {
          res.status(502).json({ error: 'No se encontraron canciones en ese enlace de Spotify.', entries: [] });
          return;
        }
        const nextJson = JSON.parse(nextMatch[1]) as {
          props?: {
            pageProps?: {
              state?: {
                data?: {
                  entity?: {
                    name?: string;
                    title?: string;
                    subtitle?: string;
                    visualIdentity?: { image?: Array<{ url?: string }> };
                    trackList?: Array<{
                      title?: string;
                      subtitle?: string;
                      duration?: number;
                    }>;
                  };
                };
              };
            };
          };
        };
        const entity = nextJson.props?.pageProps?.state?.data?.entity;
        const list = entity?.trackList ?? [];
        const entries = list
          .slice(0, 100)
          .map((item) => ({
            title: String(item.title || '').trim(),
            artist: String(item.subtitle || (spType === 'album' ? entity?.subtitle || '' : '')).replace(/\u00a0/g, ' ').trim(),
            durationSec: typeof item.duration === 'number' ? Math.round(item.duration / 1000) : 0,
          }))
          .filter((item) => item.title.length > 0);
        if (entries.length === 0) {
          res.status(404).json({ error: 'La playlist de Spotify está vacía o es privada.', entries: [] });
          return;
        }
        res.json({
          provider: 'spotify',
          title: String(entity?.name || entity?.title || 'Playlist de Spotify').trim(),
          coverUrl: entity?.visualIdentity?.image?.[0]?.url,
          entries,
        });
        return;
      }

      // ---------- APPLE MUSIC PUBLIC PLAYLIST / ALBUM ----------
      if (parsedUrl && parsedUrl.hostname.toLowerCase() === 'music.apple.com') {
        const cleanPath = parsedUrl.pathname;
        if (!/\/(playlist|album)\//i.test(cleanPath)) {
          res.status(400).json({ error: 'Pega un enlace de playlist o álbum de Apple Music.', entries: [] });
          return;
        }
        const targetUrl = `https://music.apple.com${cleanPath}`;
        const r = await fetch(targetUrl, {
          headers: {
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/125.0 Safari/537.36',
            'Accept-Language': 'es-ES,es;q=0.9,en;q=0.8',
          },
          signal: AbortSignal.timeout(8000),
        });
        if (!r.ok) {
          res.status(502).json({ error: 'No se pudo leer ese enlace de Apple Music. Verifica que sea público.', entries: [] });
          return;
        }
        const html = await r.text();
        let title = 'Playlist de Apple Music';
        let entries: Array<{ title: string; artist: string; durationSec?: number }> = [];

        // Try serialized-server-data first (contains exact track + artistName)
        const ssrMatch = html.match(/<script[^>]*id="serialized-server-data"[^>]*>([\s\S]*?)<\/script>/i);
        if (ssrMatch) {
          try {
            const ssrJson = JSON.parse(ssrMatch[1]) as unknown;
            const seen = new Set<string>();
            const walk = (node: unknown) => {
              if (!node || typeof node !== 'object' || entries.length >= 100) return;
              if (Array.isArray(node)) {
                for (const el of node) walk(el);
                return;
              }
              const obj = node as Record<string, unknown>;
              if (
                typeof obj.title === 'string' &&
                (typeof obj.artistName === 'string' || typeof obj.subtitle === 'string') &&
                (obj.duration !== undefined || obj.trackNumber !== undefined || typeof obj.playAction === 'object')
              ) {
                const t = obj.title.trim();
                const a = String(obj.artistName || obj.subtitle || '').trim();
                const key = `${t.toLowerCase()}::${a.toLowerCase()}`;
                if (t && a && !seen.has(key) && t.length <= 140 && a.length <= 100) {
                  seen.add(key);
                  entries.push({
                    title: t,
                    artist: a,
                    durationSec: typeof obj.duration === 'number' ? Math.round(obj.duration / 1000) : 0,
                  });
                }
              }
              for (const val of Object.values(obj)) {
                walk(val);
              }
            };
            walk(ssrJson);
          } catch {
            // Fall through to ld+json
          }
        }

        const ldMatch =
          html.match(/<script[^>]*id="schema:music-(?:playlist|album)"[^>]*>([\s\S]*?)<\/script>/i) ||
          html.match(/<script[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/i);
        if (ldMatch) {
          try {
            const ld = JSON.parse(ldMatch[1]) as {
              name?: string;
              byArtist?: { name?: string } | Array<{ name?: string }>;
              track?: Array<{
                name?: string;
                duration?: string;
                byArtist?: { name?: string } | Array<{ name?: string }>;
              }>;
            };
            if (ld.name) title = decodeHtmlEntities(String(ld.name).trim());
            if (entries.length === 0 && Array.isArray(ld.track)) {
              const fallbackArtist = Array.isArray(ld.byArtist)
                ? ld.byArtist.map((a) => a.name).filter(Boolean).join(', ')
                : ld.byArtist?.name || '';
              entries = ld.track
                .slice(0, 100)
                .map((tr) => {
                  const trArtist = Array.isArray(tr.byArtist)
                    ? tr.byArtist.map((a) => a.name).filter(Boolean).join(', ')
                    : tr.byArtist?.name || fallbackArtist;
                  return {
                    title: decodeHtmlEntities(String(tr.name || '').trim()),
                    artist: decodeHtmlEntities(String(trArtist || '').trim()),
                    durationSec: parseIsoDurationSec(tr.duration),
                  };
                })
                .filter((tr) => tr.title.length > 0);
            }
          } catch {
            // Ignore malformed ld+json
          }
        }

        const ogTitleMatch = html.match(/<meta[^>]*property="og:title"[^>]*content="([^"]+)"/i);
        if (ogTitleMatch && title === 'Playlist de Apple Music') {
          title = decodeHtmlEntities(ogTitleMatch[1].replace(/\s*[-–|]\s*Apple Music.*$/i, '').trim());
        }

        if (entries.length === 0) {
          res.status(404).json({ error: 'No se encontraron canciones en ese enlace de Apple Music.', entries: [] });
          return;
        }

        res.json({
          provider: 'apple_music',
          title,
          entries: entries.slice(0, 100),
        });
        return;
      }

      res.status(400).json({ error: 'Usa un enlace público de YouTube Music, Spotify o Apple Music.', entries: [] });
    } catch {
      res.status(502).json({ error: 'No se pudo conectar con Spotify/Apple Music. Comprueba que la lista sea pública.', entries: [] });
    }
  });

  const MAX_COVER_BYTES = 5 * 1024 * 1024;
  const MAX_COVER_REDIRECTS = 3;
  app.get('/api/music/cover', coverRateLimiter, async (req: Request, res: Response) => {
    const rawUrl = typeof req.query.url === 'string' ? req.query.url.trim() : '';
    if (!rawUrl || rawUrl.length > 1000) {
      res.status(400).end();
      return;
    }

    let targetUrl = await validatePublicHttpsUrl(rawUrl);
    if (!targetUrl) {
      res.status(403).end();
      return;
    }

    const abortController = new AbortController();
    const timeoutId = setTimeout(() => abortController.abort(), 5000);
    try {
      let upstream: globalThis.Response | null = null;
      for (let hop = 0; hop <= MAX_COVER_REDIRECTS; hop += 1) {
        const current = await fetch(targetUrl.toString(), {
          headers: { 'User-Agent': USER_AGENT, Accept: 'image/*' },
          redirect: 'manual',
          signal: abortController.signal,
        });
        if (current.status >= 300 && current.status < 400) {
          const location = current.headers.get('location');
          if (!location || hop === MAX_COVER_REDIRECTS) {
            res.status(403).end();
            return;
          }
          let resolvedNext: string;
          try {
            resolvedNext = new URL(location, targetUrl).toString();
          } catch {
            res.status(403).end();
            return;
          }
          const validatedNext = await validatePublicHttpsUrl(resolvedNext);
          if (!validatedNext) {
            res.status(403).end();
            return;
          }
          targetUrl = validatedNext;
          continue;
        }
        upstream = current;
        break;
      }

      if (!upstream || !upstream.ok) {
        res.status(upstream?.status || 502).end();
        return;
      }

      const ct = (upstream.headers.get('content-type') || '').toLowerCase();
      if (!ct.startsWith('image/') || ct.startsWith('image/svg+xml')) {
        res.status(415).end();
        return;
      }

      const contentLength = Number(upstream.headers.get('content-length') || '0');
      if (Number.isFinite(contentLength) && contentLength > MAX_COVER_BYTES) {
        res.status(413).end();
        return;
      }

      if (!upstream.body) {
        res.status(502).end();
        return;
      }

      const reader = upstream.body.getReader();
      const chunks: Buffer[] = [];
      let totalBytes = 0;
      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          if (!value || value.byteLength === 0) continue;
          totalBytes += value.byteLength;
          if (totalBytes > MAX_COVER_BYTES) {
            abortController.abort();
            res.status(413).end();
            return;
          }
          chunks.push(Buffer.from(value.buffer, value.byteOffset, value.byteLength));
        }
      } finally {
        reader.releaseLock();
      }

      const allowedOrigin = isAllowedCoverCorsOrigin(
        typeof req.headers.origin === 'string' ? req.headers.origin : undefined,
        req.headers.host,
      );
      res.setHeader('Content-Type', ct);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'public, max-age=86400');
      if (allowedOrigin) {
        res.setHeader('Access-Control-Allow-Origin', allowedOrigin);
        res.setHeader('Vary', 'Origin');
      }
      res.send(Buffer.concat(chunks, totalBytes));
    } catch {
      if (!res.headersSent) res.status(502).end();
    } finally {
      clearTimeout(timeoutId);
    }
  });

  const lyricsCache = new Map<
    string,
    {
      found: boolean;
      instrumental: boolean;
      syncedLyrics: string | null;
      plainLyrics: string | null;
      matchedTrack?: string;
      matchedArtist?: string;
      matchedDurationSec?: number | null;
      source?: string;
    }
  >();

  function cleanLyricsTrackTitle(raw: string): string {
    return raw
      .replace(/\((?:official\s*(?:video|audio|music\s*video|lyric\s*video)|video\s*oficial|audio\s*oficial|lyric\s*video|letra|explicit|clean|remastered[^)]*|deluxe[^)]*|en\s+vivo[^)]*|live[^)]*|electronic)\)/gi, '')
      .replace(/\[(?:official[^\]]*|video\s*oficial|explicit|clean|remastered[^\]]*|lyric[^\]]*|deluxe[^\]]*)\]/gi, '')
      .replace(/\((?:feat\.?|ft\.?|con|with)\s+[^)]+\)/gi, '')
      .replace(/\s+(?:feat\.?|ft\.?)\s+[^-–—]+$/i, '')
      .replace(/\s+-\s*(?:remix|en vivo|live|ac[uú]stico|acoustic|deluxe|single version|radio edit).*$/i, '')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function extractArtistSearchVariants(raw: string): string[] {
    const base = raw.replace(/\s*-\s*Topic$/i, '').trim();
    if (!base) return [];
    const parts = base
      .split(/\s*(?:,|&|\by\b|\bx\b|\bfeat\.?\b|\bft\.?\b|\bwith\b|\bcon\b)\s*/i)
      .map((s) => s.trim())
      .filter((s) => s.length >= 2);
    return Array.from(new Set([parts[0], base, ...parts.slice(1, 3)].filter(Boolean)));
  }

  const LYRIC_VARIANT_PENALTY_RE =
    /\b(slowed|sped\s*up|speed\s*up|nightcore|reverb|8d|remix|live|en\s+vivo|acoustic|ac[uú]stico|cover|karaoke|instrumental|tribute)\b/i;

  function scoreLyricsCandidate(
    c: LrcLibRecord,
    targetArtist?: string,
    targetTrack?: string,
    targetDurationSec?: number,
    targetAlbum?: string,
  ): number {
    let score = 0;
    if (c.syncedLyrics && c.syncedLyrics.trim()) score += 100;
    else if (c.plainLyrics && c.plainLyrics.trim()) score += 20;
    else if (c.instrumental) score += 10;
    else return -999;

    const primaryArt = targetArtist ? extractArtistSearchVariants(targetArtist)[0] ?? targetArtist : '';
    const normArt = primaryArt ? normalizeMatchText(primaryArt) : '';
    const candArt = normalizeMatchText(c.artistName ?? '');
    if (normArt && candArt) {
      if (candArt === normArt) score += 60;
      else if (candArt.includes(normArt) || normArt.includes(candArt)) score += 35;
      else score -= 35;
    }

    const normTitle = targetTrack ? normalizeMatchText(cleanLyricsTrackTitle(targetTrack) || targetTrack) : '';
    const candTitle = normalizeMatchText(cleanLyricsTrackTitle(c.trackName ?? '') || c.trackName || '');
    if (normTitle && candTitle) {
      if (candTitle === normTitle) score += 40;
      else if (candTitle.includes(normTitle) || normTitle.includes(candTitle)) score += 18;
      else score -= 25;
    }

    // Penalize remix/slowed/live/cover versions when the target track doesn't ask for them
    const rawTarget = `${targetTrack ?? ''} ${targetAlbum ?? ''}`;
    const rawCand = `${c.trackName ?? ''} ${c.albumName ?? ''}`;
    if (LYRIC_VARIANT_PENALTY_RE.test(rawCand) && !LYRIC_VARIANT_PENALTY_RE.test(rawTarget)) {
      score -= 60;
    }

    if (targetAlbum && c.albumName) {
      const na = normalizeMatchText(targetAlbum);
      const ca = normalizeMatchText(c.albumName);
      if (na && ca && (ca === na || ca.includes(na) || na.includes(ca))) {
        score += 12;
      }
    }

    if (
      typeof targetDurationSec === 'number' &&
      targetDurationSec >= 15 &&
      typeof c.duration === 'number' &&
      c.duration > 0
    ) {
      const diff = Math.abs(c.duration - targetDurationSec);
      if (diff <= 1.2) score += 95;
      else if (diff <= 2.5) score += 75;
      else if (diff <= 4.5) score += 45;
      else if (diff <= 8) score += 10;
      else if (diff <= 15) score -= 35;
      else score -= 80;
    }

    return score;
  }

  function pickBestLyricsCandidate(
    candidates: LrcLibRecord[],
    targetArtist?: string,
    targetTrack?: string,
    targetDurationSec?: number,
    targetAlbum?: string,
  ): LrcLibRecord | undefined {
    if (!Array.isArray(candidates) || candidates.length === 0) return undefined;
    let best: LrcLibRecord | undefined;
    let bestScore = -Infinity;
    for (const c of candidates) {
      const s = scoreLyricsCandidate(c, targetArtist, targetTrack, targetDurationSec, targetAlbum);
      if (s > bestScore) {
        bestScore = s;
        best = c;
      }
    }
    return best;
  }

  async function fetchLyricsOvhFallback(
    trackVariants: string[],
    artistVariants: string[],
  ): Promise<{ plainLyrics: string; matchedArtist: string; matchedTrack: string } | null> {
    for (const art of artistVariants.slice(0, 2)) {
      for (const ttl of trackVariants.slice(0, 2)) {
        try {
          const data = await fetchJson<{ lyrics?: string }>(
            `https://api.lyrics.ovh/v1/${encodeURIComponent(art)}/${encodeURIComponent(ttl)}`,
            undefined,
            3500,
          );
          if (data?.lyrics && data.lyrics.trim().length > 20) {
            return {
              plainLyrics: data.lyrics.replace(/\r\n/g, '\n').trim(),
              matchedArtist: art,
              matchedTrack: ttl,
            };
          }
        } catch {
          // Continue to next variant
        }
      }
    }
    return null;
  }

  // ---------------------------------------------------------------------------
  // Discovery: Top 100 by Country, Infinite Radio & Followed Artist Releases
  // ---------------------------------------------------------------------------
  const ALLOWED_TOP100_COUNTRIES = new Set([
    'es', 'mx', 'ar', 'co', 'cl', 'pe', 'us', 'br', 'gb', 'fr', 'it', 'de', 'pt', 'jp', 'kr',
  ]);
  const top100Cache = new Map<string, { expiresAt: number; tracks: ApiTrack[]; source: string }>();
  const radioCache = new Map<string, { expiresAt: number; tracks: ApiTrack[]; relatedArtists: ApiArtistSummary[] }>();
  const followedReleasesCache = new Map<string, { expiresAt: number; releases: Array<Record<string, unknown>> }>();

  app.get('/api/music/top100', async (req: Request, res: Response) => {
    const rawCountry = typeof req.query.country === 'string' ? req.query.country.trim().toLowerCase() : 'es';
    const country = ALLOWED_TOP100_COUNTRIES.has(rawCountry) ? rawCountry : 'es';
    const forceFresh = req.query.fresh === '1';
    const cached = top100Cache.get(country);
    if (!forceFresh && cached && cached.expiresAt > Date.now()) {
      res.json({ country, source: cached.source, tracks: cached.tracks });
      return;
    }

    const normChartKey = (value: string): string =>
      String(value || '')
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .normalize('NFC')
        .replace(/[^\p{L}\p{N}\s]/gu, ' ')
        .replace(/\s+/g, ' ')
        .trim();

    const dedupeTracks = (list: ApiTrack[]): ApiTrack[] => {
      const seen = new Set<string>();
      const out: ApiTrack[] = [];
      for (const item of list) {
        const key = `${normChartKey(item.title)}|${normChartKey(item.artist)}`;
        if (key === '|' || seen.has(key)) continue;
        seen.add(key);
        out.push({
          ...item,
          trackNumber: out.length + 1,
          sampleRateLabel: `Top ${out.length + 1} · ${country.toUpperCase()}`,
        });
      }
      return out.slice(0, 100);
    };

    let tracks: ApiTrack[] = [];
    let source = 'apple-music';

    // 1. Primary source: Apple Music Most Played Top 100 (real streaming charts per country)
    type AppleChartResult = {
      id?: string;
      name?: string;
      artistName?: string;
      releaseDate?: string;
      artworkUrl100?: string;
      genres?: Array<{ name?: string; genreId?: string }>;
    };
    const appleUrl = `https://rss.marketingtools.apple.com/api/v2/${country}/music/most-played/100/songs.json`;
    let appleResults: AppleChartResult[] = [];
    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        const data = await fetchJson<{ feed?: { results?: AppleChartResult[] } }>(
          appleUrl,
          undefined,
          6500,
        );
        const list = data?.feed?.results ?? [];
        if (list.length > 0) {
          appleResults = list;
          break;
        }
      } catch {
        if (attempt === 0) {
          await new Promise((resolve) => setTimeout(resolve, 350));
        }
      }
    }

    if (appleResults.length > 0) {
      // Enrich real durations, album titles and specific genres in a single batch lookup
      const lookupById = new Map<
        string,
        {
          collectionName?: string;
          trackTimeMillis?: number;
          primaryGenreName?: string;
          artworkUrl100?: string;
          releaseDate?: string;
        }
      >();
      try {
        const ids = appleResults
          .map((item) => item.id?.trim())
          .filter((id): id is string => Boolean(id && /^\d+$/.test(id)));
        if (ids.length > 0) {
          const lookup = await fetchJson<{
            results?: Array<{
              trackId?: number;
              collectionName?: string;
              trackTimeMillis?: number;
              primaryGenreName?: string;
              artworkUrl100?: string;
              releaseDate?: string;
            }>;
          }>(
            `https://itunes.apple.com/lookup?id=${encodeURIComponent(ids.join(','))}&country=${country}`,
            undefined,
            5500,
          );
          for (const row of lookup?.results ?? []) {
            if (row?.trackId) {
              lookupById.set(String(row.trackId), row);
            }
          }
        }
      } catch {
        // Non-fatal: still return full Apple Music chart order and covers
      }

      const currentYear = new Date().getFullYear();
      tracks = dedupeTracks(
        appleResults
          .map((item, idx): ApiTrack | null => {
            const title = item.name?.trim();
            const artist = item.artistName?.trim();
            if (!title || !artist) return null;
            const id = item.id?.trim() || `${country}-${idx + 1}`;
            const meta = lookupById.get(id);
            const rawImg = meta?.artworkUrl100 || item.artworkUrl100;
            const coverUrl = rawImg ? rawImg.replace(/\/\d+x\d+bb\./i, '/600x600bb.') : undefined;
            const album = meta?.collectionName?.trim() || title;
            const specificGenre =
              meta?.primaryGenreName?.trim() ||
              item.genres?.find((g) => g.genreId !== '34' && g.name)?.name?.trim() ||
              item.genres?.[0]?.name?.trim() ||
              '';
            const durationMs = Number(meta?.trackTimeMillis);
            const durationSec =
              Number.isFinite(durationMs) && durationMs > 15_000
                ? Math.round(durationMs / 1000)
                : 200;
            const releaseDate = (meta?.releaseDate || item.releaseDate)?.slice(0, 10);
            const year = releaseDate ? Number(releaseDate.slice(0, 4)) || currentYear : currentYear;

            return {
              id: `top-${country}-${id}`,
              trackNumber: idx + 1,
              title,
              artist,
              album,
              genre: specificGenre || inferServerMusicGenre({ title, artist, album }),
              durationSec,
              year,
              releaseDate,
              coverUrl,
              sourceType: 'stream' as const,
              streamProvider: 'YouTube Music' as const,
              isPreview: false as const,
              formatLabel: 'Audio HD · Completa',
              sampleRateLabel: `Top ${idx + 1} · ${country.toUpperCase()}`,
            };
          })
          .filter((t): t is ApiTrack => Boolean(t)),
      );
    }

    // 2. Serve stale cache for this country if Apple Music temporarily rate-limits
    if (tracks.length < 20 && cached && cached.tracks.length >= 20) {
      res.json({ country, source: cached.source, tracks: cached.tracks });
      return;
    }

    // 3. Fallback: Legacy iTunes Store per-country RSS
    if (tracks.length < 20) {
      source = 'itunes';
      try {
        const rss = await fetchJson<{
          feed?: {
            entry?: Array<{
              id?: { attributes?: { 'im:id'?: string } };
              'im:name'?: { label?: string };
              'im:artist'?: { label?: string };
              'im:collection'?: { 'im:name'?: { label?: string } };
              'im:image'?: Array<{ label?: string; attributes?: { height?: string } }>;
              'im:releaseDate'?: { label?: string };
              category?: { attributes?: { label?: string; term?: string } };
            }>;
          };
        }>(`https://itunes.apple.com/${country}/rss/topsongs/limit=100/json`, undefined, 6000);

        const entries = rss?.feed?.entry ?? [];
        const currentYear = new Date().getFullYear();
        tracks = dedupeTracks(
          entries
            .map((entry, idx): ApiTrack | null => {
              const title = entry['im:name']?.label?.trim();
              const artist = entry['im:artist']?.label?.trim();
              if (!title || !artist) return null;
              const id = entry.id?.attributes?.['im:id'] || `${country}-${idx + 1}`;
              const imgs = entry['im:image'] ?? [];
              const bestImg = imgs[imgs.length - 1]?.label || imgs[0]?.label;
              const coverUrl = bestImg ? bestImg.replace(/\/\d+x\d+bb\./i, '/600x600bb.') : undefined;
              const album = entry['im:collection']?.['im:name']?.label?.trim() || title;
              const rawGenre = entry.category?.attributes?.label?.trim() || '';
              const releaseDate = entry['im:releaseDate']?.label?.slice(0, 10);
              const year = releaseDate ? Number(releaseDate.slice(0, 4)) || currentYear : currentYear;

              return {
                id: `top-${country}-${id}`,
                trackNumber: idx + 1,
                title,
                artist,
                album,
                genre: rawGenre || inferServerMusicGenre({ title, artist, album }),
                durationSec: 200,
                year,
                releaseDate,
                coverUrl,
                sourceType: 'stream' as const,
                streamProvider: 'YouTube Music' as const,
                isPreview: false as const,
                formatLabel: 'Audio HD · Completa',
                sampleRateLabel: `Top ${idx + 1} · ${country.toUpperCase()}`,
              };
            })
            .filter((t): t is ApiTrack => Boolean(t)),
        );
      } catch {
        tracks = [];
      }
    }

    // 4. Last-resort fallback: Deezer global chart
    if (tracks.length < 20) {
      source = 'deezer';
      try {
        const dz = await fetchJson<{
          data?: Array<{
            id?: number;
            title?: string;
            duration?: number;
            artist?: { id?: number; name?: string };
            album?: { title?: string; cover_big?: string; cover_medium?: string };
          }>;
        }>('https://api.deezer.com/chart/0/tracks?limit=100', undefined, 5000);
        const items = dz?.data ?? [];
        const currentYear = new Date().getFullYear();
        tracks = dedupeTracks(
          items
            .filter((t) => Boolean(t?.id && t?.title && t?.artist?.name))
            .map((t, idx) => ({
              id: `dz-${t.id}`,
              trackNumber: idx + 1,
              title: t.title!.trim(),
              artist: t.artist!.name!.trim(),
              artistBrowseId: t.artist?.id ? `dz-${t.artist.id}` : undefined,
              album: t.album?.title?.trim() || t.title!.trim(),
              genre: inferServerMusicGenre({ title: t.title, artist: t.artist?.name, album: t.album?.title }),
              durationSec: Number(t.duration) || 180,
              year: currentYear,
              coverUrl: t.album?.cover_big || t.album?.cover_medium,
              sourceType: 'stream' as const,
              streamProvider: 'YouTube Music' as const,
              isPreview: false as const,
              formatLabel: 'Audio HD · Completa',
              sampleRateLabel: `Top ${idx + 1} · ${country.toUpperCase()}`,
            })),
        );
      } catch {
        // Keep whatever we have
      }
    }

    if (tracks.length > 0) {
      top100Cache.set(country, {
        expiresAt: Date.now() + 30 * 60 * 1000,
        tracks,
        source,
      });
    }

    res.json({ country, source, tracks });
  });

  app.get('/api/music/radio', async (req: Request, res: Response) => {
    const seedArtist = typeof req.query.artist === 'string' ? req.query.artist.trim().slice(0, 120) : '';
    const extraArtistsRaw = typeof req.query.artists === 'string' ? req.query.artists.trim().slice(0, 300) : '';
    const seedTitle = typeof req.query.title === 'string' ? req.query.title.trim().slice(0, 120) : '';
    const mood = typeof req.query.mood === 'string' ? req.query.mood.trim().toLowerCase() : '';
    const rawLimit = Number(req.query.limit);
    const limit = Number.isFinite(rawLimit) && rawLimit > 0 ? Math.min(30, Math.round(rawLimit)) : 20;
    const excludeRaw = typeof req.query.exclude === 'string' ? req.query.exclude : '';
    const excludeSet = new Set(
      excludeRaw
        .split(',')
        .map((s) => normalizeCatalogText(s))
        .filter(Boolean),
    );

    const seedArtists = Array.from(
      new Set(
        [seedArtist, ...extraArtistsRaw.split(',').map((a) => a.trim())]
          .filter((a) => a.length >= 2)
          .slice(0, 4),
      ),
    );

    if (seedArtists.length === 0 && !mood) {
      res.json({ tracks: [], relatedArtists: [] });
      return;
    }

    const cacheKey = `${seedArtists.map((a) => normalizeCatalogText(a)).join('|')}::${mood}::${limit}`;
    const cached = radioCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      const filtered = cached.tracks.filter((t) => {
        const sig = normalizeCatalogText(`${t.artist} ${t.title}`);
        return !excludeSet.has(normalizeCatalogText(t.id)) && !excludeSet.has(sig);
      });
      res.json({ tracks: filtered.slice(0, limit), relatedArtists: cached.relatedArtists });
      return;
    }

    const currentYear = new Date().getFullYear();
    const relatedArtistsMap = new Map<string, ApiArtistSummary>();
    const artistPools: ApiTrack[][] = [];

    // Helper to look up a Deezer artist id by name
    const findDzArtistId = async (name: string): Promise<number | null> => {
      try {
        const data = await fetchJson<{ data?: Array<{ id?: number; name?: string }> }>(
          `https://api.deezer.com/search/artist?q=${encodeURIComponent(name)}&limit=1`,
          undefined,
          2800,
        );
        return data?.data?.[0]?.id ?? null;
      } catch {
        return null;
      }
    };

    const seedIds = (
      await Promise.all(seedArtists.map((name) => findDzArtistId(name)))
    ).filter((id): id is number => typeof id === 'number');

    const targetRelatedIds: Array<{ id: number; name: string }> = [];
    const seenDzIds = new Set<number>();

    await Promise.all(
      seedIds.map(async (dzId) => {
        seenDzIds.add(dzId);
        try {
          const rel = await fetchJson<{
            data?: Array<{
              id?: number;
              name?: string;
              nb_fan?: number;
              picture_big?: string;
              picture_medium?: string;
            }>;
          }>(`https://api.deezer.com/artist/${dzId}/related?limit=10`, undefined, 3000);
          for (const a of rel?.data ?? []) {
            if (!a?.id || !a?.name) continue;
            const browseId = `dz-${a.id}`;
            if (!relatedArtistsMap.has(browseId)) {
              relatedArtistsMap.set(browseId, {
                browseId,
                name: a.name.trim(),
                subtitle:
                  typeof a.nb_fan === 'number' && a.nb_fan > 0
                    ? `${a.nb_fan.toLocaleString('es-ES')} fans`
                    : 'Artista similar',
                avatarUrl: a.picture_big || a.picture_medium,
              });
            }
            if (!seenDzIds.has(a.id) && targetRelatedIds.length < 10) {
              seenDzIds.add(a.id);
              targetRelatedIds.push({ id: a.id, name: a.name.trim() });
            }
          }
        } catch {
          // Ignore individual related lookup error
        }
      }),
    );

    // Pick top tracks from up to 6 related artists + 1 seed artist (for cohesive vibe)
    const fetchIds: Array<{ id: number; max: number }> = [
      ...targetRelatedIds.slice(0, 6).map((a) => ({ id: a.id, max: 4 })),
      ...seedIds.slice(0, 2).map((id) => ({ id, max: 2 })),
    ];

    await Promise.all(
      fetchIds.map(async ({ id, max }) => {
        try {
          const top = await fetchJson<{
            data?: Array<{
              id?: number;
              title?: string;
              duration?: number;
              artist?: { id?: number; name?: string };
              album?: { title?: string; cover_big?: string; cover_medium?: string };
            }>;
          }>(`https://api.deezer.com/artist/${id}/top?limit=${max + 2}`, undefined, 3000);
          const pool: ApiTrack[] = [];
          for (const t of top?.data ?? []) {
            if (!t?.id || !t?.title || !t?.artist?.name) continue;
            const normT = normalizeCatalogText(t.title);
            if (seedTitle && normT === normalizeCatalogText(seedTitle)) continue;
            pool.push({
              id: `dz-${t.id}`,
              title: t.title.trim(),
              artist: t.artist.name.trim(),
              artistBrowseId: t.artist?.id ? `dz-${t.artist.id}` : `dz-${id}`,
              album: t.album?.title?.trim() || t.title.trim(),
              genre: inferServerMusicGenre({
                title: t.title,
                artist: t.artist.name,
                album: t.album?.title,
              }),
              durationSec: Number(t.duration) || 180,
              year: currentYear,
              coverUrl: t.album?.cover_big || t.album?.cover_medium,
              sourceType: 'stream' as const,
              streamProvider: 'YouTube Music' as const,
              isPreview: false as const,
              formatLabel: 'Audio HD · Completa',
              sampleRateLabel: 'Radio similar',
            });
            if (pool.length >= max) break;
          }
          if (pool.length > 0) artistPools.push(pool);
        } catch {
          // Ignore individual artist top tracks failure
        }
      }),
    );

    // Fallback mood search on Deezer if no related tracks were found
    if (artistPools.length === 0) {
      const moodQueryMap: Record<string, string> = {
        chill: 'chill lo-fi acoustic',
        energy: 'workout hits pop electronic',
        focus: 'instrumental focus study ambient',
        party: 'regueton party dance hits',
        night: 'late night r&b chill latin',
      };
      const query = moodQueryMap[mood] || seedArtist || 'latin hits';
      try {
        const s = await fetchJson<{
          data?: Array<{
            id?: number;
            title?: string;
            duration?: number;
            artist?: { id?: number; name?: string };
            album?: { title?: string; cover_big?: string; cover_medium?: string };
          }>;
        }>(`https://api.deezer.com/search/track?q=${encodeURIComponent(query)}&limit=18`, undefined, 3500);
        const pool: ApiTrack[] = (s?.data ?? [])
          .filter((t) => Boolean(t?.id && t?.title && t?.artist?.name))
          .map((t) => ({
            id: `dz-${t.id}`,
            title: t.title!.trim(),
            artist: t.artist!.name!.trim(),
            artistBrowseId: t.artist?.id ? `dz-${t.artist.id}` : undefined,
            album: t.album?.title?.trim() || t.title!.trim(),
            genre: inferServerMusicGenre({ title: t.title, artist: t.artist?.name, album: t.album?.title }),
            durationSec: Number(t.duration) || 180,
            year: currentYear,
            coverUrl: t.album?.cover_big || t.album?.cover_medium,
            sourceType: 'stream' as const,
            streamProvider: 'YouTube Music' as const,
            isPreview: false as const,
            formatLabel: 'Audio HD · Completa',
            sampleRateLabel: 'Radio similar',
          }));
        if (pool.length > 0) artistPools.push(pool);
      } catch {
        // Ignore fallback failure
      }
    }

    // Round-robin interleave for great variety across artists
    const interleaved: ApiTrack[] = [];
    const seenSig = new Set<string>();
    const maxLen = artistPools.reduce((m, p) => Math.max(m, p.length), 0);
    for (let i = 0; i < maxLen; i += 1) {
      for (const pool of artistPools) {
        const item = pool[i];
        if (!item) continue;
        const sig = normalizeCatalogText(`${item.artist} ${item.title}`);
        if (seenSig.has(sig)) continue;
        seenSig.add(sig);
        interleaved.push(item);
      }
    }

    const relatedArtists = Array.from(relatedArtistsMap.values()).slice(0, 12);
    if (interleaved.length > 0) {
      if (radioCache.size >= 200 && !radioCache.has(cacheKey)) {
        const oldest = radioCache.keys().next().value;
        if (oldest) radioCache.delete(oldest);
      }
      radioCache.set(cacheKey, {
        expiresAt: Date.now() + 20 * 60 * 1000,
        tracks: interleaved,
        relatedArtists,
      });
    }

    const filtered = interleaved.filter((t) => {
      const sig = normalizeCatalogText(`${t.artist} ${t.title}`);
      return !excludeSet.has(normalizeCatalogText(t.id)) && !excludeSet.has(sig);
    });

    res.json({ tracks: filtered.slice(0, limit), relatedArtists });
  });

  app.get('/api/music/followed-releases', async (req: Request, res: Response) => {
    const rawArtists = typeof req.query.artists === 'string' ? req.query.artists : '';
    const artistNames = Array.from(
      new Set(
        rawArtists
          .split(',')
          .map((s) => s.trim().slice(0, 80))
          .filter((s) => s.length >= 2),
      ),
    ).slice(0, 8);

    if (artistNames.length === 0) {
      res.json({ releases: [] });
      return;
    }

    const cacheKey = artistNames.map((n) => normalizeCatalogText(n)).sort().join('|');
    const cached = followedReleasesCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      res.json({ releases: cached.releases });
      return;
    }

    const releases: Array<{
      id: string;
      browseId: string;
      artistName: string;
      artistBrowseId?: string;
      avatarUrl?: string;
      title: string;
      releaseDate: string;
      typeLabel: string;
      coverUrl?: string;
    }> = [];

    await Promise.all(
      artistNames.map(async (name) => {
        try {
          const searchRes = await fetchJson<{
            data?: Array<{ id?: number; name?: string; picture_medium?: string; picture_big?: string }>;
          }>(`https://api.deezer.com/search/artist?q=${encodeURIComponent(name)}&limit=1`, undefined, 2800);
          const artist = searchRes?.data?.[0];
          if (!artist?.id) return;

          const albRes = await fetchJson<{
            data?: Array<{
              id?: number;
              title?: string;
              release_date?: string;
              record_type?: string;
              cover_big?: string;
              cover_medium?: string;
            }>;
          }>(`https://api.deezer.com/artist/${artist.id}/albums?limit=15`, undefined, 3000);

          const sorted = (albRes?.data ?? [])
            .filter((a) => Boolean(a?.id && a?.title && a?.release_date))
            .sort((a, b) => String(b.release_date).localeCompare(String(a.release_date)));

          const picked = sorted.slice(0, 2);
          for (const alb of picked) {
            const rType = alb.record_type === 'album' ? 'Álbum' : alb.record_type === 'ep' ? 'EP' : 'Single';
            releases.push({
              id: `rel-dz-${alb.id}`,
              browseId: `dz-alb-${alb.id}`,
              artistName: artist.name?.trim() || name,
              artistBrowseId: `dz-${artist.id}`,
              avatarUrl: artist.picture_big || artist.picture_medium,
              title: alb.title!.trim(),
              releaseDate: alb.release_date!,
              typeLabel: rType,
              coverUrl: alb.cover_big || alb.cover_medium || artist.picture_big,
            });
          }
        } catch {
          // Ignore single artist failure
        }
      }),
    );

    releases.sort((a, b) => b.releaseDate.localeCompare(a.releaseDate));
    const uniqueReleases = releases.slice(0, 12);

    if (uniqueReleases.length > 0) {
      if (followedReleasesCache.size >= 200 && !followedReleasesCache.has(cacheKey)) {
        const oldest = followedReleasesCache.keys().next().value;
        if (oldest) followedReleasesCache.delete(oldest);
      }
      followedReleasesCache.set(cacheKey, {
        expiresAt: Date.now() + 60 * 60 * 1000,
        releases: uniqueReleases,
      });
    }

    res.json({ releases: uniqueReleases });
  });

  app.get('/api/music/lyrics', async (req: Request, res: Response) => {
    const track = typeof req.query.track === 'string' ? req.query.track.trim().slice(0, 120) : '';
    const artist = typeof req.query.artist === 'string' ? req.query.artist.trim().slice(0, 120) : '';
    const album = typeof req.query.album === 'string' ? req.query.album.trim().slice(0, 120) : '';
    const rawDuration = typeof req.query.duration === 'string' ? Number(req.query.duration) : 0;
    const targetDurationSec =
      Number.isFinite(rawDuration) && rawDuration >= 15 && rawDuration <= 3600
        ? Math.round(rawDuration)
        : 0;

    if (!track) {
      res.status(400).json({ error: 'Se requiere el nombre de la canción.' });
      return;
    }

    const cleanTrack = cleanLyricsTrackTitle(track) || track;
    const deAccentedTrack = cleanTrack.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    const trackVariants = Array.from(new Set([cleanTrack, track, deAccentedTrack].filter(Boolean)));
    const artistVariants = extractArtistSearchVariants(artist);
    const primaryArtist = artistVariants[0] || '';
    const durationBucket = targetDurationSec > 0 ? Math.round(targetDurationSec / 2) * 2 : 0;

    const cacheKey = `${normalizeCatalogText(primaryArtist)}::${normalizeCatalogText(cleanTrack)}::${durationBucket}`;
    const cached = lyricsCache.get(cacheKey);
    if (cached && cached.found) {
      res.json(cached);
      return;
    }

    try {
      const gathered: LrcLibRecord[] = [];
      const addCandidates = (list: LrcLibRecord[]) => {
        if (Array.isArray(list)) {
          for (const item of list) {
            if (item && (item.syncedLyrics || item.plainLyrics || item.instrumental)) {
              gathered.push(item);
            }
          }
        }
      };

      const hasCloseSyncedMatch = () => {
        const best = pickBestLyricsCandidate(gathered, primaryArtist || artist, cleanTrack, targetDurationSec, album);
        if (!best || !best.syncedLyrics) return false;
        if (targetDurationSec <= 0) return true;
        return typeof best.duration === 'number' && Math.abs(best.duration - targetDurationSec) <= 2.5;
      };

      const searchParams = new URLSearchParams({ track_name: track });
      if (artist) searchParams.set('artist_name', artist);
      if (album && album !== 'Audius Streaming' && album !== 'Mixes de canciones') {
        searchParams.set('album_name', album);
      }

      const candidates = await fetchJson<LrcLibRecord[]>(
        `https://lrclib.net/api/search?${searchParams.toString()}`,
      ).catch(() => []);
      addCandidates(candidates);

      if (!hasCloseSyncedMatch() && (cleanTrack !== track || (primaryArtist && primaryArtist !== artist))) {
        const cleanParams = new URLSearchParams({ track_name: cleanTrack });
        if (primaryArtist) cleanParams.set('artist_name', primaryArtist);
        const cleanCandidates = await fetchJson<LrcLibRecord[]>(
          `https://lrclib.net/api/search?${cleanParams.toString()}`,
        ).catch(() => []);
        addCandidates(cleanCandidates);
      }

      // Direct LRCLIB /api/get lookup with exact duration match when available
      if (!hasCloseSyncedMatch() && primaryArtist) {
        const getParams = new URLSearchParams({
          artist_name: primaryArtist,
          track_name: cleanTrack,
        });
        if (album && album !== 'Audius Streaming' && album !== 'Mixes de canciones') {
          getParams.set('album_name', album);
        }
        if (targetDurationSec > 0) {
          getParams.set('duration', String(targetDurationSec));
        }
        const directGet = await fetchJson<LrcLibRecord>(
          `https://lrclib.net/api/get?${getParams.toString()}`,
        ).catch(() => null);
        if (directGet && (directGet.syncedLyrics || directGet.plainLyrics || directGet.instrumental)) {
          gathered.push(directGet);
        }
      }

      if (!hasCloseSyncedMatch() && artistVariants.length > 0) {
        const broad = await fetchJson<LrcLibRecord[]>(
          `https://lrclib.net/api/search?q=${encodeURIComponent(`${cleanTrack} ${primaryArtist || artist}`)}`,
        ).catch(() => []);
        addCandidates(broad);
      }

      let match = pickBestLyricsCandidate(gathered, primaryArtist || artist, cleanTrack, targetDurationSec, album);

      if (!match) {
        const titleOnly = await fetchJson<LrcLibRecord[]>(
          `https://lrclib.net/api/search?q=${encodeURIComponent(cleanTrack)}`,
        ).catch(() => []);
        match = pickBestLyricsCandidate(titleOnly, primaryArtist || artist, cleanTrack, targetDurationSec, album);
      }

      if (!match || (!match.syncedLyrics && !match.plainLyrics && !match.instrumental)) {
        const ovh = await fetchLyricsOvhFallback(trackVariants, artistVariants);
        if (ovh) {
          const ovhPayload = {
            found: true,
            instrumental: false,
            syncedLyrics: null,
            plainLyrics: ovh.plainLyrics,
            matchedTrack: ovh.matchedTrack,
            matchedArtist: ovh.matchedArtist,
            matchedDurationSec: null,
            source: 'Lyrics.ovh',
          };
          if (lyricsCache.size > 800) {
            const first = lyricsCache.keys().next().value;
            if (first) lyricsCache.delete(first);
          }
          lyricsCache.set(cacheKey, ovhPayload);
          res.json(ovhPayload);
          return;
        }

        res.json({
          found: false,
          instrumental: false,
          syncedLyrics: null,
          plainLyrics: null,
          matchedDurationSec: null,
          source: 'LRCLIB',
        });
        return;
      }

      const payload = {
        found: true,
        instrumental: Boolean(match.instrumental),
        syncedLyrics: match.syncedLyrics ?? null,
        plainLyrics: match.plainLyrics ?? null,
        matchedTrack: match.trackName ?? track,
        matchedArtist: match.artistName ?? artist,
        matchedDurationSec: typeof match.duration === 'number' && match.duration > 0 ? Math.round(match.duration) : null,
        source: 'LRCLIB',
      };
      if (lyricsCache.size > 800) {
        const first = lyricsCache.keys().next().value;
        if (first) lyricsCache.delete(first);
      }
      lyricsCache.set(cacheKey, payload);
      res.json(payload);
    } catch {
      res.status(502).json({
        found: false,
        instrumental: false,
        syncedLyrics: null,
        plainLyrics: null,
        error: 'No se pudo consultar el servicio de letras.',
      });
    }
  });

  let apkStatusCache: {
    checkedAt: number;
    available: boolean;
    downloadUrl: string;
    version: string;
    sizeBytes: number | null;
    releasesPageUrl: string;
    actionsPageUrl: string;
    desktopAvailable?: boolean;
    desktopWindowsUrl?: string;
    desktopPortableUrl?: string;
    desktopLinuxUrl?: string;
    desktopWindowsSizeBytes?: number | null;
    desktopPortableSizeBytes?: number | null;
    desktopLinuxSizeBytes?: number | null;
    releaseNotes?: string;
    publishedAt?: string | null;
    tvDownloadUrl?: string;
    tvSizeBytes?: number | null;
  } | null = null;

  app.get('/api/releases/apk-status', async (req: Request, res: Response) => {
    const repoSlug = 'josemanueldob-bit/MELODIX';
    const fallbackUrl = `https://github.com/${repoSlug}/releases/latest/download/MeloDix.apk`;
    const fallbackWinUrl = `https://github.com/${repoSlug}/releases/latest/download/MeloDix-Windows-Setup.exe`;
    const fallbackWinPortableUrl = `https://github.com/${repoSlug}/releases/latest/download/MeloDix-Windows-Portable.exe`;
    const fallbackLinuxUrl = `https://github.com/${repoSlug}/releases/latest/download/MeloDix-Linux.AppImage`;
    const releasesPageUrl = `https://github.com/${repoSlug}/releases`;
    const actionsPageUrl = `https://github.com/${repoSlug}/actions`;
    const forceFresh = req.query.fresh === '1';

    if (!forceFresh && apkStatusCache && Date.now() - apkStatusCache.checkedAt < 120_000) {
      res.json(apkStatusCache);
      return;
    }

    try {
      const ghRes = await fetch(`https://api.github.com/repos/${repoSlug}/releases/latest`, {
        headers: {
          'User-Agent': USER_AGENT,
          Accept: 'application/vnd.github+json',
        },
        signal: AbortSignal.timeout(4500),
      });

      if (ghRes.ok) {
        const release = (await ghRes.json()) as {
          tag_name?: string;
          html_url?: string;
          body?: string;
          published_at?: string;
          assets?: Array<{
            name?: string;
            browser_download_url?: string;
            size?: number;
          }>;
        };
        const assets = release.assets ?? [];
        const isTvApkName = (name: string): boolean => {
          const n = name.toLowerCase();
          return n.endsWith('.apk') && (n.includes('tv') || n.includes('leanback'));
        };
        const mobileApks = assets.filter((a) => {
          const n = (a.name ?? '').toLowerCase();
          return n.endsWith('.apk') && !isTvApkName(n) && Boolean(a.browser_download_url);
        });
        const apkAsset =
          mobileApks.find((a) => (a.name ?? '').toLowerCase() === 'melodix.apk') ||
          mobileApks.find((a) => (a.name ?? '').toLowerCase().includes('universal')) ||
          mobileApks[0];
        const tvApks = assets.filter((a) => isTvApkName(a.name ?? '') && Boolean(a.browser_download_url));
        const tvApkAsset =
          tvApks.find((a) => (a.name ?? '').toLowerCase() === 'melodix-tv.apk') ||
          tvApks[0];
        const winSetupAsset = assets.find((a) =>
          (a.name ?? '').toLowerCase().includes('setup') && (a.name ?? '').toLowerCase().endsWith('.exe'),
        );
        const winPortableAsset = assets.find((a) =>
          (a.name ?? '').toLowerCase().includes('portable') && (a.name ?? '').toLowerCase().endsWith('.exe'),
        );
        const linuxAsset = assets.find((a) => (a.name ?? '').toLowerCase().endsWith('.appimage'));

        if (
          release.tag_name ||
          apkAsset?.browser_download_url ||
          tvApkAsset?.browser_download_url ||
          winSetupAsset?.browser_download_url ||
          linuxAsset?.browser_download_url
        ) {
          apkStatusCache = {
            checkedAt: Date.now(),
            available: Boolean(apkAsset?.browser_download_url),
            downloadUrl: apkAsset?.browser_download_url || fallbackUrl,
            version: release.tag_name || 'v2.5.1',
            sizeBytes: typeof apkAsset?.size === 'number' ? apkAsset.size : null,
            releasesPageUrl: release.html_url || releasesPageUrl,
            actionsPageUrl,
            desktopAvailable: Boolean(
              winSetupAsset?.browser_download_url || winPortableAsset?.browser_download_url || linuxAsset?.browser_download_url,
            ),
            desktopWindowsUrl: winSetupAsset?.browser_download_url || fallbackWinUrl,
            desktopPortableUrl: winPortableAsset?.browser_download_url || fallbackWinPortableUrl,
            desktopLinuxUrl: linuxAsset?.browser_download_url || fallbackLinuxUrl,
            desktopWindowsSizeBytes: typeof winSetupAsset?.size === 'number' ? winSetupAsset.size : null,
            desktopPortableSizeBytes: typeof winPortableAsset?.size === 'number' ? winPortableAsset.size : null,
            desktopLinuxSizeBytes: typeof linuxAsset?.size === 'number' ? linuxAsset.size : null,
            releaseNotes: typeof release.body === 'string' ? release.body.trim().slice(0, 2000) : '',
            publishedAt: release.published_at || null,
            ...(tvApkAsset?.browser_download_url
              ? {
                  tvDownloadUrl: tvApkAsset.browser_download_url,
                  tvSizeBytes: typeof tvApkAsset.size === 'number' ? tvApkAsset.size : null,
                }
              : {}),
          };
          res.json(apkStatusCache);
          return;
        }
      }
    } catch {
      // Fallback to status = unavailable below
    }

    apkStatusCache = {
      checkedAt: Date.now(),
      available: false,
      downloadUrl: fallbackUrl,
      version: '',
      sizeBytes: null,
      releasesPageUrl,
      actionsPageUrl,
      desktopAvailable: false,
      desktopWindowsUrl: fallbackWinUrl,
      desktopPortableUrl: fallbackWinPortableUrl,
      desktopLinuxUrl: fallbackLinuxUrl,
      releaseNotes: '',
      publishedAt: null,
    };
    res.json(apkStatusCache);
  });

  const portalCandidates = [
    path.resolve(APP_ROOT, 'public/descargas.html'),
    path.resolve(APP_ROOT, 'dist/descargas.html'),
  ];
  const servePortalPage = (_req: Request, res: Response) => {
    const target = portalCandidates.find((p) => fs.existsSync(p));
    if (target) {
      res.sendFile(target);
      return;
    }
    res.redirect('/');
  };
  app.get('/web', servePortalPage);
  app.get('/descargas', servePortalPage);

  registerTvAuthPairingRoutes(app, APP_ROOT);
  registerVideoClipRoutes(app);

  const httpServer = http.createServer(app);
  attachTogetherWebSocketServer(httpServer, APP_ROOT);

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const hmrDisabled = process.env.DISABLE_HMR === 'true';
    const vite = await createViteServer({
      server: hmrDisabled
        ? { middlewareMode: true, hmr: false, ws: false }
        : { middlewareMode: true, hmr: { server: httpServer } },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(APP_ROOT, 'dist');
    const isElectronServer = process.env.MELODIX_ELECTRON === '1';
    if (isElectronServer) {
      const killerSw = [
        'self.addEventListener("install", () => { self.skipWaiting(); });',
        'self.addEventListener("activate", (event) => {',
        '  event.waitUntil((async () => {',
        '    try {',
        '      const keys = await caches.keys();',
        '      await Promise.all(keys.filter((k) => /workbox|precache/i.test(k)).map((k) => caches.delete(k)));',
        '    } catch {}',
        '    try { await self.registration.unregister(); } catch {}',
        '    try {',
        '      const clients = await self.clients.matchAll({ type: "window" });',
        '      for (const client of clients) { client.navigate(client.url); }',
        '    } catch {}',
        '  })());',
        '});',
      ].join('\n');
      app.get('/sw.js', (_req, res) => {
        res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
        res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
        res.send(killerSw);
      });
    }
    app.use(
      express.static(distPath, {
        maxAge: isElectronServer ? 0 : '1h',
        setHeaders: (res, filePath) => {
          if (filePath.includes(`${path.sep}assets${path.sep}`) && !filePath.endsWith('index.html')) {
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          } else if (filePath.endsWith('index.html') || filePath.endsWith('sw.js')) {
            res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
          }
        },
      }),
    );
    const escapeHtmlAttr = (raw: string): string =>
      raw
        .replace(/&/g, '&amp;')
        .replace(/"/g, '&quot;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');

    const safePreviewImage = (raw: unknown): string | null => {
      if (typeof raw !== 'string') return null;
      const trimmed = raw.trim();
      if (!/^https:\/\//i.test(trimmed) || trimmed.length > 360) return null;
      try {
        const parsed = new URL(trimmed);
        return parsed.protocol === 'https:' ? parsed.toString() : null;
      } catch {
        return null;
      }
    };

    const indexHtmlPath = path.join(distPath, 'index.html');
    let cachedIndexHtml: string | null = null;

    app.get('*', (req: Request, res: Response) => {
      if (!fs.existsSync(indexHtmlPath)) {
        res.status(404).send('Build not found');
        return;
      }
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');

      const qTitle = typeof req.query.title === 'string' ? req.query.title.trim().slice(0, 80) : '';
      const qArtist = typeof req.query.artist === 'string' ? req.query.artist.trim().slice(0, 60) : '';
      const qPlaylist = typeof req.query.playlist === 'string' ? req.query.playlist.trim().slice(0, 60) : '';
      const qFriend = typeof req.query.friend === 'string' ? req.query.friend.trim().slice(0, 32) : '';
      const qFrom = typeof req.query.from === 'string' ? req.query.from.trim().slice(0, 40) : '';
      const qCover = safePreviewImage(req.query.cover);

      if (!qTitle && !qPlaylist && !qFriend) {
        res.sendFile(indexHtmlPath);
        return;
      }

      if (!cachedIndexHtml || isElectronServer) {
        cachedIndexHtml = fs.readFileSync(indexHtmlPath, 'utf8');
      }

      let ogTitle = 'MeloDix — Música gratis sin anuncios';
      let ogDesc =
        'Escucha música gratis sin anuncios en Android, PC y Web. Importa listas de Spotify o YouTube y canta con letras sincronizadas.';
      if (qTitle) {
        ogTitle = qArtist ? `${qTitle} — ${qArtist} | MeloDix` : `${qTitle} | MeloDix`;
        ogDesc = `Escucha "${qTitle}"${qArtist ? ` de ${qArtist}` : ''} gratis y sin anuncios en MeloDix.`;
      } else if (qPlaylist) {
        ogTitle = `Playlist: ${qPlaylist} | MeloDix`;
        ogDesc = `Abre la playlist "${qPlaylist}" en MeloDix y escúchala gratis al instante sin anuncios.`;
      } else if (qFriend) {
        ogTitle = qFrom
          ? `${qFrom} te invitó a MeloDix`
          : 'Únete con tu amigo en MeloDix';
        ogDesc = 'Toca este enlace para añadiros como amigos y escuchar música sincronizada gratis en MeloDix.';
      }

      const safeTitle = escapeHtmlAttr(ogTitle);
      const safeDesc = escapeHtmlAttr(ogDesc);
      const safeImg = qCover ? escapeHtmlAttr(qCover) : null;

      let html = cachedIndexHtml
        .replace(/<title>[\s\S]*?<\/title>/i, `<title>${safeTitle}</title>`)
        .replace(
          /<meta\s+property="og:title"\s+content="[^"]*"\s*\/?>/i,
          `<meta property="og:title" content="${safeTitle}" />`,
        )
        .replace(
          /<meta\s+property="og:description"\s+content="[^"]*"\s*\/?>/i,
          `<meta property="og:description" content="${safeDesc}" />`,
        )
        .replace(
          /<meta\s+name="twitter:title"\s+content="[^"]*"\s*\/?>/i,
          `<meta name="twitter:title" content="${safeTitle}" />`,
        )
        .replace(
          /<meta\s+name="twitter:description"\s+content="[^"]*"\s*\/?>/i,
          `<meta name="twitter:description" content="${safeDesc}" />`,
        );

      if (safeImg) {
        html = html
          .replace(
            /<meta\s+property="og:image"\s+content="[^"]*"\s*\/?>/i,
            `<meta property="og:image" content="${safeImg}" />`,
          )
          .replace(
            /<meta\s+name="twitter:image"\s+content="[^"]*"\s*\/?>/i,
            `<meta name="twitter:image" content="${safeImg}" />`,
          );
      }

      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.send(html);
    });
  }

  return await new Promise<{ port: number; server: http.Server }>((resolve, reject) => {
    httpServer.once('error', reject);
    httpServer.listen(PORT, HOST, () => {
      httpServer.off('error', reject);
      const addr = httpServer.address() as AddressInfo | null;
      const boundPort = addr?.port ?? PORT;
      console.log(`MeloDix server listening on http://localhost:${boundPort}`);
      // Pre-warm home/explore feed shortly after boot so the first visitor gets instant data
      setTimeout(() => {
        void getOrRefreshExplore(undefined).catch(() => {});
      }, 400);
      resolve({ port: boundPort, server: httpServer });
    });
  });
}

if (process.env.MELODIX_ELECTRON !== '1') {
  void startServer();
}
