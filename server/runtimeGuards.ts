/*
 * SPDX-License-Identifier: GPL-3.0-or-later
 * Copyright (C) 2026 Colaboradores de MeloDix
 */

let processGuardsInstalled = false;

/**
 * Installs idempotent global Node.js error guards so transient upstream fetch
 * rejections or socket resets never take down the Express streaming server.
 */
export function installGlobalProcessGuards(): void {
  if (processGuardsInstalled) return;
  processGuardsInstalled = true;

  process.on('unhandledRejection', (reason) => {
    const msg = reason instanceof Error ? reason.message : String(reason ?? 'unknown');
    console.warn('[MeloDix] Ignored unhandledRejection:', msg.slice(0, 220));
  });

  process.on('uncaughtException', (err) => {
    const msg = err instanceof Error ? err.message : String(err ?? 'unknown');
    console.error('[MeloDix] Caught uncaughtException:', msg.slice(0, 260));
  });
}

export interface NegativeCache {
  has: (key: string) => boolean;
  mark: (key: string) => void;
  delete: (key: string) => void;
  size: () => number;
}

/**
 * Bounded TTL cache for "not found" lookups so skipping through unavailable
 * tracks returns 404 immediately instead of re-querying external providers.
 */
export function createNegativeCache(ttlMs: number, maxEntries = 600): NegativeCache {
  const entries = new Map<string, number>();

  const prune = (now: number) => {
    if (entries.size <= maxEntries) return;
    for (const [k, expiresAt] of entries) {
      if (expiresAt <= now) entries.delete(k);
    }
    while (entries.size > maxEntries) {
      const oldest = entries.keys().next().value;
      if (oldest === undefined) break;
      entries.delete(oldest);
    }
  };

  return {
    has(key: string): boolean {
      const expiresAt = entries.get(key);
      if (expiresAt === undefined) return false;
      if (expiresAt <= Date.now()) {
        entries.delete(key);
        return false;
      }
      return true;
    },
    mark(key: string): void {
      const now = Date.now();
      entries.delete(key);
      entries.set(key, now + ttlMs);
      prune(now);
    },
    delete(key: string): void {
      entries.delete(key);
    },
    size(): number {
      return entries.size;
    },
  };
}

export interface ConcurrencyLimiter {
  run: <T>(task: () => Promise<T>) => Promise<T>;
  activeCount: () => number;
}

/**
 * Simple async semaphore to cap concurrent outbound provider resolutions.
 */
export function createConcurrencyLimiter(maxConcurrent: number): ConcurrencyLimiter {
  let active = 0;
  const waiters: Array<() => void> = [];

  const acquire = (): Promise<void> => {
    if (active < maxConcurrent) {
      active += 1;
      return Promise.resolve();
    }
    return new Promise((resolve) => {
      waiters.push(() => {
        active += 1;
        resolve();
      });
    });
  };

  const release = (): void => {
    active = Math.max(0, active - 1);
    const next = waiters.shift();
    if (next) next();
  };

  return {
    async run<T>(task: () => Promise<T>): Promise<T> {
      await acquire();
      try {
        return await task();
      } finally {
        release();
      }
    },
    activeCount: () => active,
  };
}

export interface ParsedHlsPlaylist {
  initUrl: string;
  segUrls: string[];
  segDurations: number[];
}

/**
 * Extracts init map URI, segment URLs, and per-segment durations (#EXTINF)
 * from an unencrypted SoundCloud fMP4 HLS playlist.
 */
export function parseHlsSegments(playlistText: string): ParsedHlsPlaylist | null {
  if (/EXT-X-KEY:/i.test(playlistText)) return null;
  const initMatch = playlistText.match(/EXT-X-MAP:URI="([^"]+)"/);
  const initUrl = initMatch?.[1] ?? '';
  if (!initUrl) return null;

  const lines = playlistText.split('\n').map((l) => l.trim());
  const segUrls: string[] = [];
  const segDurations: number[] = [];
  let pendingDur = 10;

  for (const line of lines) {
    if (line.startsWith('#EXTINF:')) {
      const parsed = parseFloat(line.slice(8));
      if (Number.isFinite(parsed) && parsed > 0) {
        pendingDur = parsed;
      }
    } else if (line.startsWith('https://')) {
      segUrls.push(line);
      segDurations.push(pendingDur);
      pendingDur = 10;
    }
  }

  if (segUrls.length === 0) return null;
  return { initUrl, segUrls, segDurations };
}

/**
 * Finds the segment index covering `targetSec` and the exact start time of that segment.
 */
export function findSegmentForTime(
  segDurations: number[],
  segCount: number,
  targetSec: number,
): { index: number; startSec: number } {
  if (segCount <= 0 || targetSec <= 0) {
    return { index: 0, startSec: 0 };
  }
  let acc = 0;
  for (let i = 0; i < segCount; i += 1) {
    const dur = segDurations[i] ?? 10;
    if (acc + dur > targetSec || i === segCount - 1) {
      return { index: i, startSec: Math.round(acc * 100) / 100 };
    }
    acc += dur;
  }
  return { index: Math.max(0, segCount - 1), startSec: Math.round(acc * 100) / 100 };
}
