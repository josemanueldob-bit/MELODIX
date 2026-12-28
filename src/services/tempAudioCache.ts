/*
 * SPDX-License-Identifier: GPL-3.0-or-later
 * Copyright (C) 2026 Colaboradores de MeloDix
 */

import type { Track } from '../types/music';
import {
  pickStreamUrlForQuality,
  shouldAllowTempPreload,
  getNetworkQualityInfo,
  isWifiForAutoCache,
} from '../utils/streamHealth';

const TEMP_CACHE_NAME = 'melodix-temp-audio-v1';
const TEMP_META_KEY = 'melodix_temp_audio_meta_v1';
const AUTO_CACHE_FAVS_WIFI_KEY = 'melodix_auto_cache_favs_wifi_v1';
export const AUTO_CACHE_FAVS_EVENT = 'melodix:auto-cache-favs-changed';

export const MAX_QUEUE_TEMP_TRACKS = 8;
export const MAX_QUEUE_TEMP_BYTES = 55 * 1024 * 1024; // 55 MB cap for rolling queue preload
export const MAX_PINNED_FAV_TRACKS = 15;
export const MAX_PINNED_FAV_BYTES = 110 * 1024 * 1024; // 110 MB cap for Wi-Fi auto-cached favorites
const MAX_SINGLE_FILE_BYTES = 12 * 1024 * 1024; // 12 MB cap per track

interface TempCacheEntry {
  trackId: string;
  sizeBytes: number;
  lastAccessMs: number;
  contentType: string;
  pinned?: boolean;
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

export function loadAutoCacheFavoritesWifi(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem(AUTO_CACHE_FAVS_WIFI_KEY) === '1';
  } catch {
    return false;
  }
}

export function saveAutoCacheFavoritesWifi(enabled: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(AUTO_CACHE_FAVS_WIFI_KEY, enabled ? '1' : '0');
  } catch {
    // Ignore storage errors
  }
  window.dispatchEvent(new CustomEvent(AUTO_CACHE_FAVS_EVENT, { detail: { enabled } }));
  notifyListeners();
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

let activeTempTrackId: string | null = null;
const deferredTempRevokes = new Map<string, string>();

export function setActiveTempTrackId(trackId: string | null): void {
  const prev = activeTempTrackId;
  activeTempTrackId = trackId;
  if (prev && prev !== trackId) {
    const staleUrl = deferredTempRevokes.get(prev);
    if (staleUrl) {
      deferredTempRevokes.delete(prev);
      window.setTimeout(() => {
        try {
          URL.revokeObjectURL(staleUrl);
        } catch {
          // Ignore revoke errors
        }
      }, 5000);
    }
  }
}

function revokeBlobForTrack(trackId: string): void {
  const existing = blobUrlMap.get(trackId);
  if (existing) {
    blobUrlMap.delete(trackId);
    if (trackId === activeTempTrackId) {
      deferredTempRevokes.set(trackId, existing);
    } else {
      window.setTimeout(() => {
        try {
          URL.revokeObjectURL(existing);
        } catch {
          // Ignore revoke errors
        }
      }, 10_000);
    }
  }
}

async function evictIfNeeded(entries: TempCacheEntry[]): Promise<TempCacheEntry[]> {
  if (typeof caches === 'undefined') return entries;
  const cache = await caches.open(TEMP_CACHE_NAME).catch(() => null);

  const queueEntries = entries
    .filter((e) => !e.pinned)
    .sort((a, b) => a.lastAccessMs - b.lastAccessMs);
  const pinnedEntries = entries
    .filter((e) => e.pinned)
    .sort((a, b) => a.lastAccessMs - b.lastAccessMs);

  let queueBytes = queueEntries.reduce((sum, e) => sum + e.sizeBytes, 0);
  const keptQueue: TempCacheEntry[] = [];
  for (const entry of queueEntries) {
    const overLimit =
      queueEntries.length - (queueEntries.indexOf(entry) - keptQueue.length) > MAX_QUEUE_TEMP_TRACKS ||
      queueBytes > MAX_QUEUE_TEMP_BYTES;
    if (overLimit && entry.trackId !== activeTempTrackId) {
      queueBytes -= entry.sizeBytes;
      revokeBlobForTrack(entry.trackId);
      if (cache) {
        await cache.delete(buildCacheKey(entry.trackId)).catch(() => {});
      }
    } else {
      keptQueue.push(entry);
    }
  }

  let pinnedBytes = pinnedEntries.reduce((sum, e) => sum + e.sizeBytes, 0);
  const keptPinned: TempCacheEntry[] = [];
  for (const entry of pinnedEntries) {
    const overLimit =
      pinnedEntries.length - (pinnedEntries.indexOf(entry) - keptPinned.length) > MAX_PINNED_FAV_TRACKS ||
      pinnedBytes > MAX_PINNED_FAV_BYTES;
    if (overLimit && entry.trackId !== activeTempTrackId) {
      pinnedBytes -= entry.sizeBytes;
      revokeBlobForTrack(entry.trackId);
      if (cache) {
        await cache.delete(buildCacheKey(entry.trackId)).catch(() => {});
      }
    } else {
      keptPinned.push(entry);
    }
  }

  return [...keptQueue, ...keptPinned];
}

export function getTempCacheStats(): {
  count: number;
  bytes: number;
  queueCount: number;
  queueBytes: number;
  pinnedCount: number;
  pinnedBytes: number;
} {
  const entries = loadMeta();
  let queueCount = 0;
  let queueBytes = 0;
  let pinnedCount = 0;
  let pinnedBytes = 0;
  for (const e of entries) {
    if (e.pinned) {
      pinnedCount += 1;
      pinnedBytes += e.sizeBytes;
    } else {
      queueCount += 1;
      queueBytes += e.sizeBytes;
    }
  }
  return {
    count: entries.length,
    bytes: queueBytes + pinnedBytes,
    queueCount,
    queueBytes,
    pinnedCount,
    pinnedBytes,
  };
}

export function hasTempCachedTrack(trackId: string): boolean {
  if (!trackId) return false;
  if (blobUrlMap.has(trackId)) return true;
  return loadMeta().some((e) => e.trackId === trackId);
}

/**
 * Quietly caches a direct stream URL in the bounded LRU temp cache (separate from permanent offline downloads).
 * Respects Data Saver / 2G connections for queue preloads, and requires Wi-Fi for pinned favorite auto-caching.
 */
export async function cacheTempAudioTrack(
  track: Track,
  options?: { pinned?: boolean },
): Promise<boolean> {
  if (typeof window === 'undefined' || typeof caches === 'undefined') return false;
  if (!track?.id || !track.streamUrl) return false;
  if (track.sourceType !== 'stream') return false;
  // Skip proxy-only SoundCloud streams or blob/data URLs
  if (
    track.streamUrl.startsWith('blob:') ||
    track.streamUrl.startsWith('data:') ||
    track.streamUrl.startsWith('/api/music/sc-stream')
  ) {
    return false;
  }
  const wantPinned = Boolean(options?.pinned);
  if (wantPinned ? !isWifiForAutoCache() : !shouldAllowTempPreload()) return false;
  if (inFlightCache.has(track.id)) return false;

  const existingMeta = loadMeta();
  const already = existingMeta.find((e) => e.trackId === track.id);
  if (already) {
    let changed = false;
    already.lastAccessMs = Date.now();
    if (wantPinned && !already.pinned) {
      already.pinned = true;
      changed = true;
    }
    const nextMeta = changed ? await evictIfNeeded(existingMeta) : existingMeta;
    saveMeta(nextMeta);
    if (changed) notifyListeners();
    // Ensure in-memory blob URL is ready for synchronous background track transitions
    if (!blobUrlMap.has(track.id)) {
      void getTempCachedAudioUrl(track.id);
    }
    return true;
  }

  inFlightCache.add(track.id);
  try {
    const { effectiveQuality, recommendedBitrateKbps } = getNetworkQualityInfo();
    const targetUrl = pickStreamUrlForQuality(track.streamUrl, effectiveQuality, recommendedBitrateKbps);
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 28000);
    let res: Response;
    try {
      res = await fetch(targetUrl, { signal: controller.signal, mode: 'cors' });
    } finally {
      window.clearTimeout(timer);
    }

    if (!res.ok) return false;
    const contentLength = Number(res.headers.get('content-length') || 0);
    if (contentLength > MAX_SINGLE_FILE_BYTES) return false;

    const mimeHeader = res.headers.get('content-type') || 'audio/mp4';
    let blob: Blob;
    if (res.body) {
      const reader = res.body.getReader();
      const chunks: BlobPart[] = [];
      let total = 0;
      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          if (!value || value.byteLength === 0) continue;
          total += value.byteLength;
          if (total > MAX_SINGLE_FILE_BYTES) {
            controller.abort();
            return false;
          }
          chunks.push(new Uint8Array(value));
        }
      } finally {
        reader.releaseLock();
      }
      blob = new Blob(chunks, { type: mimeHeader });
    } else {
      blob = await res.blob();
    }
    if (!blob || blob.size < 24 * 1024 || blob.size > MAX_SINGLE_FILE_BYTES) return false;

    const contentType = blob.type || mimeHeader;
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
        ...(wantPinned ? { pinned: true } : {}),
      },
    ]);
    saveMeta(nextEntries);
    notifyListeners();
    return true;
  } catch {
    // Ignore CORS / abort / quota errors silently — temp cache is purely best-effort
    return false;
  } finally {
    inFlightCache.delete(track.id);
  }
}

/**
 * Hydrates already-cached audio blobs into memory so synchronous `getTempCachedAudioUrlSync()`
 * succeeds on track `ended` transitions in background.
 */
export async function warmTempCacheBlobsFromDisk(trackIds: string[]): Promise<void> {
  if (typeof window === 'undefined' || typeof caches === 'undefined' || trackIds.length === 0) return;
  const metaSet = new Set(loadMeta().map((e) => e.trackId));
  for (const id of trackIds) {
    if (!id || blobUrlMap.has(id) || !metaSet.has(id)) continue;
    await getTempCachedAudioUrl(id);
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
