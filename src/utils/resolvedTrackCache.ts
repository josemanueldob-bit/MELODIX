/*
 * SPDX-License-Identifier: GPL-3.0-or-later
 * Copyright (C) 2026 Colaboradores de MeloDix
 */

import type { Track } from '../types/music';

export const RESOLVED_CACHE_STORAGE_KEY = 'melodix_resolved_cache_v4';
export const RESOLVED_STREAM_TTL_MS = 12 * 60 * 60 * 1000;
export const RESOLVED_YT_STREAM_TTL_MS = 4.5 * 60 * 60 * 1000;
export const RESOLVED_YT_TTL_MS = 14 * 24 * 60 * 60 * 1000;

export interface StoredResolvedEntry {
  ytVideoId?: string;
  altYtVideoIds?: string[];
  scTrackId?: string;
  saavnId?: string;
  audiusId?: string;
  streamUrl?: string;
  streamUserAgent?: string;
  durationSec?: number;
  loudnessDb?: number;
  formatLabel?: string;
  sampleRateLabel?: string;
  savedAtMs: number;
}

export function loadInitialResolvedCache(isNativePlatform: boolean): Map<string, Partial<Track>> {
  const map = new Map<string, Partial<Track>>();
  if (typeof window === 'undefined') return map;
  try {
    window.localStorage.removeItem('melodix_resolved_cache_v1');
    window.localStorage.removeItem('melodix_resolved_cache_v2');
    window.localStorage.removeItem('melodix_resolved_cache_v3');
    const raw = window.localStorage.getItem(RESOLVED_CACHE_STORAGE_KEY);
    if (!raw) return map;
    const parsed = JSON.parse(raw) as Record<string, StoredResolvedEntry>;
    if (!parsed || typeof parsed !== 'object') return map;
    const now = Date.now();
    for (const [id, entry] of Object.entries(parsed)) {
      if (!entry || typeof entry !== 'object' || typeof entry.savedAtMs !== 'number') continue;
      const age = now - entry.savedAtMs;
      const idsFresh = age < RESOLVED_YT_TTL_MS;
      const ytVideoId = idsFresh && entry.ytVideoId ? entry.ytVideoId : undefined;
      const scTrackId =
        idsFresh && typeof entry.scTrackId === 'string' && /^[0-9]{4,16}$/.test(entry.scTrackId)
          ? entry.scTrackId
          : undefined;
      const saavnId =
        idsFresh && typeof entry.saavnId === 'string' && /^[A-Za-z0-9_-]{4,32}$/.test(entry.saavnId)
          ? entry.saavnId
          : undefined;
      const audiusId =
        idsFresh && typeof entry.audiusId === 'string' && /^[A-Za-z0-9_-]{3,32}$/.test(entry.audiusId)
          ? entry.audiusId
          : undefined;
      const altYtVideoIds =
        idsFresh && Array.isArray(entry.altYtVideoIds)
          ? Array.from(
              new Set(
                entry.altYtVideoIds.filter(
                  (v): v is string => typeof v === 'string' && v.length > 0 && v !== ytVideoId,
                ),
              ),
            )
          : undefined;
      const isSignedYtStream =
        typeof entry.streamUrl === 'string' && /googlevideo\.com/i.test(entry.streamUrl);
      const streamTtl = isSignedYtStream ? RESOLVED_YT_STREAM_TTL_MS : RESOLVED_STREAM_TTL_MS;
      // HTML5 <audio> on web/mobile browsers cannot send custom User-Agent headers required by googlevideo.com
      const usableOnPlatform = !isSignedYtStream || isNativePlatform;
      const streamUrl =
        usableOnPlatform && age < streamTtl && entry.streamUrl ? entry.streamUrl : undefined;
      if (!ytVideoId && !scTrackId && !saavnId && !audiusId && !streamUrl && (!altYtVideoIds || altYtVideoIds.length === 0)) continue;
      map.set(id, {
        ...(ytVideoId ? { ytVideoId } : {}),
        ...(altYtVideoIds && altYtVideoIds.length > 0 ? { altYtVideoIds } : {}),
        ...(scTrackId ? { scTrackId } : {}),
        ...(saavnId ? { saavnId } : {}),
        ...(audiusId ? { audiusId } : {}),
        ...(streamUrl ? { streamUrl } : {}),
        ...(streamUrl && entry.streamUserAgent ? { streamUserAgent: entry.streamUserAgent } : {}),
        ...(entry.durationSec && entry.durationSec > 45 ? { durationSec: entry.durationSec } : {}),
        ...(typeof entry.loudnessDb === 'number' && Number.isFinite(entry.loudnessDb)
          ? { loudnessDb: entry.loudnessDb }
          : {}),
        ...(entry.formatLabel ? { formatLabel: entry.formatLabel } : {}),
        ...(entry.sampleRateLabel ? { sampleRateLabel: entry.sampleRateLabel } : {}),
      });
    }
  } catch {
    // Ignore storage read errors
  }
  return map;
}

export function serializeResolvedCache(
  cache: Map<string, Partial<Track>>,
  nowMs = Date.now(),
): Record<string, StoredResolvedEntry> {
  const entries: Record<string, StoredResolvedEntry> = {};
  for (const [id, data] of cache.entries()) {
    entries[id] = {
      ...(data.ytVideoId ? { ytVideoId: data.ytVideoId } : {}),
      ...(data.altYtVideoIds && data.altYtVideoIds.length > 0 ? { altYtVideoIds: data.altYtVideoIds } : {}),
      ...(data.scTrackId ? { scTrackId: data.scTrackId } : {}),
      ...(data.saavnId ? { saavnId: data.saavnId } : {}),
      ...(data.audiusId ? { audiusId: data.audiusId } : {}),
      ...(data.streamUrl ? { streamUrl: data.streamUrl } : {}),
      ...(data.streamUserAgent ? { streamUserAgent: data.streamUserAgent } : {}),
      ...(data.durationSec ? { durationSec: data.durationSec } : {}),
      ...(typeof data.loudnessDb === 'number' && Number.isFinite(data.loudnessDb)
        ? { loudnessDb: data.loudnessDb }
        : {}),
      ...(data.formatLabel ? { formatLabel: data.formatLabel } : {}),
      ...(data.sampleRateLabel ? { sampleRateLabel: data.sampleRateLabel } : {}),
      savedAtMs: nowMs,
    };
  }
  return entries;
}
