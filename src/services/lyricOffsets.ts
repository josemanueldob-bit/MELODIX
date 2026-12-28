/*
 * SPDX-License-Identifier: GPL-3.0-or-later
 * Copyright (C) 2026 Colaboradores de MeloDix
 */

import { deleteDoc, doc, getDoc, serverTimestamp, setDoc } from 'firebase/firestore';
import type { Track } from '../types/music';
import { OperationType, handleFirestoreError } from './firebase';
import { db } from './firestoreDb';

const GLOBAL_CACHE_KEY = 'melodix_global_lyric_offsets_v1';
const LOCAL_OVERRIDES_KEY = 'melodix_lyric_offsets_v1';
const HIT_TTL_MS = 6 * 60 * 60 * 1000;
const MISS_TTL_MS = 3 * 60 * 60 * 1000;
const MAX_CACHE_ENTRIES = 400;

interface CachedOffsetEntry {
  offsetSec: number;
  expiresAt: number;
}

const memoryCache = new Map<string, CachedOffsetEntry>();
const inflightRequests = new Map<string, Promise<number>>();
let cacheHydrated = false;

function normalizeSlug(raw: string): string {
  const lowered = raw.trim().toLowerCase();
  if (!lowered) return '';
  const ascii = lowered
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  const hasNonLatin = /[^\p{ASCII}]/u.test(
    lowered.normalize('NFD').replace(/[\u0300-\u036f]/g, ''),
  );
  if (ascii && !hasNonLatin) return ascii;
  const h = shortHash(lowered);
  return ascii ? `${ascii.slice(0, 40)}_u${h}` : `u_${h}`;
}

function shortHash(value: string): string {
  let h = 2166136261;
  for (let i = 0; i < value.length; i += 1) {
    h ^= value.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36);
}

/**
 * Normalizes a song into a deterministic Firestore doc ID matching ^[a-zA-Z0-9_\-]+$
 * so the same calibrated offset applies across search, playlists, web, mobile, and TV.
 */
export function buildLyricOffsetKey(title?: string, artist?: string): string | null {
  const t = normalizeSlug(title || '');
  const a = normalizeSlug(artist || '');
  if (!t || !a) return null;
  const combined = `${a}__${t}`;
  if (combined.length <= 120) return combined;
  const hash = shortHash(combined);
  return `${combined.slice(0, 120 - hash.length - 1)}_${hash}`;
}

export function clampLyricOffset(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(-15, Math.min(15, Math.round(value * 2) / 2));
}

function hydrateCache(): void {
  if (cacheHydrated || typeof window === 'undefined') return;
  cacheHydrated = true;
  try {
    const raw = window.localStorage.getItem(GLOBAL_CACHE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw) as Record<string, CachedOffsetEntry>;
    const now = Date.now();
    for (const [key, entry] of Object.entries(parsed)) {
      if (
        entry &&
        typeof entry.offsetSec === 'number' &&
        typeof entry.expiresAt === 'number' &&
        entry.expiresAt > now
      ) {
        memoryCache.set(key, {
          offsetSec: clampLyricOffset(entry.offsetSec),
          expiresAt: entry.expiresAt,
        });
      }
    }
  } catch {
    // Ignore malformed cache
  }
}

function persistCache(): void {
  if (typeof window === 'undefined') return;
  try {
    const obj: Record<string, CachedOffsetEntry> = {};
    const now = Date.now();
    for (const [key, entry] of memoryCache.entries()) {
      if (entry.expiresAt > now) {
        obj[key] = entry;
      }
    }
    window.localStorage.setItem(GLOBAL_CACHE_KEY, JSON.stringify(obj));
  } catch {
    // Ignore storage quota errors
  }
}

function writeCacheEntry(key: string, offsetSec: number): void {
  hydrateCache();
  const clamped = clampLyricOffset(offsetSec);
  if (memoryCache.size >= MAX_CACHE_ENTRIES && !memoryCache.has(key)) {
    const oldest = memoryCache.keys().next().value;
    if (oldest) memoryCache.delete(oldest);
  }
  memoryCache.set(key, {
    offsetSec: clamped,
    expiresAt: Date.now() + (clamped !== 0 ? HIT_TTL_MS : MISS_TTL_MS),
  });
  persistCache();
}

export function getCachedGlobalLyricOffset(title?: string, artist?: string): number | null {
  const key = buildLyricOffsetKey(title, artist);
  if (!key) return null;
  hydrateCache();
  const entry = memoryCache.get(key);
  if (!entry || entry.expiresAt <= Date.now()) return null;
  return entry.offsetSec;
}

export async function fetchGlobalLyricOffset(
  title?: string,
  artist?: string,
  forceFresh = false,
): Promise<number> {
  const key = buildLyricOffsetKey(title, artist);
  if (!key) return 0;

  if (!forceFresh) {
    const cached = getCachedGlobalLyricOffset(title, artist);
    if (cached !== null) return cached;
  }

  const inflight = inflightRequests.get(key);
  if (inflight) return inflight;

  const task = (async () => {
    try {
      const snap = await getDoc(doc(db, 'lyricOffsets', key));
      if (!snap.exists()) {
        writeCacheEntry(key, 0);
        return 0;
      }
      const data = snap.data() as { offsetSec?: unknown };
      const value = clampLyricOffset(Number(data?.offsetSec));
      writeCacheEntry(key, value);
      return value;
    } catch {
      // Never break playback or lyrics UI if Firestore is unreachable / offline
      return 0;
    } finally {
      inflightRequests.delete(key);
    }
  })();

  inflightRequests.set(key, task);
  return task;
}

export async function saveGlobalLyricOffset(
  track: Pick<Track, 'title' | 'artist'>,
  rawOffsetSec: number,
): Promise<number> {
  const key = buildLyricOffsetKey(track.title, track.artist);
  if (!key) {
    throw new Error('La canción no tiene título o artista válido para guardar el desfase.');
  }
  const offsetSec = clampLyricOffset(rawOffsetSec);
  const path = `lyricOffsets/${key}`;
  const ref = doc(db, 'lyricOffsets', key);

  try {
    if (offsetSec === 0) {
      await deleteDoc(ref);
      writeCacheEntry(key, 0);
      return 0;
    }
    await setDoc(ref, {
      trackKey: key,
      offsetSec,
      title: String(track.title || '').trim().slice(0, 240),
      artist: String(track.artist || '').trim().slice(0, 200),
      updatedAt: serverTimestamp(),
    });
    writeCacheEntry(key, offsetSec);
    return offsetSec;
  } catch (error) {
    handleFirestoreError(error, offsetSec === 0 ? OperationType.DELETE : OperationType.WRITE, path);
  }
}

export function loadLocalLyricOffset(trackId?: string): number | null {
  if (!trackId || typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(LOCAL_OVERRIDES_KEY);
    if (!raw) return null;
    const map = JSON.parse(raw) as Record<string, number>;
    if (!(trackId in map)) return null;
    const v = Number(map[trackId]);
    return Number.isFinite(v) ? clampLyricOffset(v) : null;
  } catch {
    return null;
  }
}

export function saveLocalLyricOffset(trackId: string, offsetSec: number): void {
  if (typeof window === 'undefined') return;
  try {
    const raw = window.localStorage.getItem(LOCAL_OVERRIDES_KEY);
    const map = raw ? (JSON.parse(raw) as Record<string, number>) : {};
    const clamped = clampLyricOffset(offsetSec);
    if (clamped === 0) {
      delete map[trackId];
    } else {
      map[trackId] = clamped;
      const keys = Object.keys(map);
      if (keys.length > 200) {
        delete map[keys[0]];
      }
    }
    window.localStorage.setItem(LOCAL_OVERRIDES_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage quota errors
  }
}
