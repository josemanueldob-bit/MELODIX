/*
 * SPDX-License-Identifier: GPL-3.0-or-later
 * Copyright (C) 2026 Colaboradores de MeloDix
 */

import type { Track } from '../types/music';
import { pickStreamUrlForQuality, shouldAllowTempPreload, getNetworkQualityInfo } from '../utils/streamHealth';

const TEMP_CACHE_NAME = 'melodix-temp-audio-v1';
const TEMP_META_KEY = 'melodix_temp_audio_meta_v1';
const MAX_TEMP_TRACKS = 6;
const MAX_TEMP_BYTES = 45 * 1024 * 1024; // 45 MB cap
const MAX_SINGLE_FILE_BYTES = 12 * 1024 * 1024; // 12 MB cap per track

interface TempCacheEntry {
  trackId: string;
  sizeBytes: number;
  lastAccessMs: number;
  contentType: string;
}

const blobUrlMap = new Map<string, string>();
const inFlightCache = new Set<string>();
const listeners = new Set<() => void>();

function notifyListeners(): void {
  for (const fn of listeners) {
    try {
      fn();
    } catch {
      // Ignore subscriber error
    }
  }
}

export function subscribeTempAudioCache(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

function loadMeta(): TempCacheEntry[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(TEMP_META_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (e): e is TempCacheEntry =>
        Boolean(e) &&
        typeof e === 'object' &&
        typeof (e as TempCacheEntry).trackId === 'string' &&
        typeof (e as TempCacheEntry).sizeBytes === 'number',
    );
  } catch {
    return [];
  }
}

function saveMeta(entries: TempCacheEntry[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(TEMP_META_KEY, JSON.stringify(entries));
  } catch {
    // Ignore quota errors
  }
}

function buildCacheKey(trackId: string): string {
  return `https://melodix-temp-cache.local/audio/${encodeURIComponent(trackId)}`;
}

function revokeBlobForTrack(trackId: string): void {
  const existing = blobUrlMap.get(trackId);
  if (existing) {
    try {
      URL.revokeObjectURL(existing);
    } catch {
      // Ignore revoke errors
    }
    blobUrlMap.delete(trackId);
  }
}

async function evictIfNeeded(entries: TempCacheEntry[]): Promise<TempCacheEntry[]> {
  if (typeof caches === 'undefined') return entries;
  const sorted = [...entries].sort((a, b) => a.lastAccessMs - b.lastAccessMs);
  let totalBytes = sorted.reduce((sum, e) => sum + e.sizeBytes, 0);
  const cache = await caches.open(TEMP_CACHE_NAME).catch(() => null);

  while (sorted.length > MAX_TEMP_TRACKS || totalBytes > MAX_TEMP_BYTES) {
    const victim = sorted.shift();
    if (!victim) break;
    totalBytes -= victim.sizeBytes;
    revokeBlobForTrack(victim.trackId);
    if (cache) {
      await cache.delete(buildCacheKey(victim.trackId)).catch(() => {});
    }
  }
  return sorted;
}

export function getTempCacheStats(): { count: number; bytes: number } {
  const entries = loadMeta();
  return {
    count: entries.length,
    bytes: entries.reduce((sum, e) => sum + e.sizeBytes, 0),
  };
}

/**
 * Quietly caches a direct stream URL in the bounded LRU temp cache (separate from permanent offline downloads).
 * Respects Data Saver / 2G connections so it never wastes metered bandwidth.
 */
export async function cacheTempAudioTrack(track: Track): Promise<void> {
  if (typeof window === 'undefined' || typeof caches === 'undefined') return;
  if (!track?.id || !track.streamUrl) return;
  if (track.sourceType !== 'stream') return;
  // Skip proxy-only SoundCloud streams or blob/data URLs
  if (
    track.streamUrl.startsWith('blob:') ||
    track.streamUrl.startsWith('data:') ||
    track.streamUrl.startsWith('/api/music/sc-stream')
  ) {
    return;
  }
  if (!shouldAllowTempPreload()) return;
  if (inFlightCache.has(track.id)) return;

  const existingMeta = loadMeta();
  const already = existingMeta.find((e) => e.trackId === track.id);
  if (already) {
    already.lastAccessMs = Date.now();
    saveMeta(existingMeta);
    return;
  }

  inFlightCache.add(track.id);
  try {
    const { effectiveQuality } = getNetworkQualityInfo();
    const targetUrl = pickStreamUrlForQuality(track.streamUrl, effectiveQuality);
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 14000);
    let res: Response;
    try {
      res = await fetch(targetUrl, { signal: controller.signal, mode: 'cors' });
    } finally {
      window.clearTimeout(timer);
    }

    if (!res.ok) return;
    const contentLength = Number(res.headers.get('content-length') || 0);
    if (contentLength > MAX_SINGLE_FILE_BYTES) return;

    const blob = await res.blob();
    if (!blob || blob.size < 24 * 1024 || blob.size > MAX_SINGLE_FILE_BYTES) return;

    const contentType = blob.type || res.headers.get('content-type') || 'audio/mp4';
    const cache = await caches.open(TEMP_CACHE_NAME);
    await cache.put(
      buildCacheKey(track.id),
      new Response(blob, {
        headers: {
          'Content-Type': contentType,
          'Content-Length': String(blob.size),
        },
      }),
    );

    if (!blobUrlMap.has(track.id)) {
      blobUrlMap.set(track.id, URL.createObjectURL(blob));
    }

    const nextEntries = await evictIfNeeded([
      ...loadMeta().filter((e) => e.trackId !== track.id),
      {
        trackId: track.id,
        sizeBytes: blob.size,
        lastAccessMs: Date.now(),
        contentType,
      },
    ]);
    saveMeta(nextEntries);
    notifyListeners();
  } catch {
    // Ignore CORS / abort / quota errors silently — temp cache is purely best-effort
  } finally {
    inFlightCache.delete(track.id);
  }
}

/**
 * Synchronous lookup into the already-hydrated in-memory blob map.
 * Used on track `ended` transitions so mobile background playback stays synchronous.
 */
export function getTempCachedAudioUrlSync(trackId: string): string | null {
  if (typeof window === 'undefined' || !trackId) return null;
  return blobUrlMap.get(trackId) ?? null;
}

/**
 * Returns a fast local blob URL if the track is in the temporary anti-cut cache, or null.
 */
export async function getTempCachedAudioUrl(trackId: string): Promise<string | null> {
  if (typeof window === 'undefined' || typeof caches === 'undefined' || !trackId) return null;
  const cachedBlobUrl = blobUrlMap.get(trackId);
  if (cachedBlobUrl) return cachedBlobUrl;

  try {
    const cache = await caches.open(TEMP_CACHE_NAME);
    const matched = await cache.match(buildCacheKey(trackId));
    if (!matched) return null;
    const blob = await matched.blob();
    if (!blob || blob.size < 16 * 1024) {
      await cache.delete(buildCacheKey(trackId)).catch(() => {});
      return null;
    }
    const url = URL.createObjectURL(blob);
    blobUrlMap.set(trackId, url);

    // Bump LRU access time
    const entries = loadMeta();
    const entry = entries.find((e) => e.trackId === trackId);
    if (entry) {
      entry.lastAccessMs = Date.now();
      saveMeta(entries);
    }
    return url;
  } catch {
    return null;
  }
}

export async function clearTempAudioCache(): Promise<void> {
  for (const id of Array.from(blobUrlMap.keys())) {
    revokeBlobForTrack(id);
  }
  saveMeta([]);
  if (typeof caches !== 'undefined') {
    await caches.delete(TEMP_CACHE_NAME).catch(() => {});
  }
  notifyListeners();
}
