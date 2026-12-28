/*
 * SPDX-License-Identifier: GPL-3.0-or-later
 * Copyright (C) 2026 Colaboradores de MeloDix
 */

import { doc, getDoc, serverTimestamp, setDoc } from 'firebase/firestore';
import type { Track } from '../types/music';
import type { ResolvedStreamPayload } from '../utils/streamResolve';
import { auth } from './firebase';
import { db } from './firestoreDb';

const TRACK_DIR_CACHE_KEY = 'melodix_track_directory_v1';
const HIT_TTL_MS = 14 * 24 * 60 * 60 * 1000;
const MISS_TTL_MS = 6 * 60 * 60 * 1000;
const MAX_CACHE_ENTRIES = 1200;

const YT_ID_RE = /^[A-Za-z0-9_-]{11}$/;
const SC_ID_RE = /^[0-9]{4,16}$/;
const SAAVN_ID_RE = /^[A-Za-z0-9_-]{4,32}$/;
const AUDIUS_ID_RE = /^[A-Za-z0-9_-]{3,32}$/;

const SC_PROXY_ID_RE = /[?&]id=([0-9]{4,16})(?:&|$)/;
const SC_API_ID_RE = /api-v2\.soundcloud\.com\/tracks\/([0-9]{4,16})/i;
const AUDIUS_STREAM_ID_RE = /audius\.co\/v1\/tracks\/([A-Za-z0-9_-]{3,32})\/stream/i;

export interface TrackDirectoryIds {
  ytVideoId?: string;
  altYtVideoIds?: string[];
  scTrackId?: string;
  saavnId?: string;
  audiusId?: string;
  durationSec?: number;
}

interface CachedDirectoryEntry {
  ids: TrackDirectoryIds | null;
  expiresAt: number;
}

const memoryCache = new Map<string, CachedDirectoryEntry>();
const inflightLookups = new Map<string, Promise<TrackDirectoryIds | null>>();
const savedFingerprints = new Map<string, string>();
let cacheHydrated = false;
let persistTimer: number | null = null;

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
 * Deterministic Firestore document key matching ^[a-zA-Z0-9_\-]+$ (<= 120 chars)
 * so every user and device shares the exact same permanent source IDs for a song.
 */
export function buildTrackDirectoryKey(title?: string, artist?: string): string | null {
  const t = normalizeSlug(title || '');
  const a = normalizeSlug(artist || '');
  if (!t || !a) return null;
  const combined = `${a}__${t}`;
  if (combined.length <= 120) return combined;
  const hash = shortHash(combined);
  return `${combined.slice(0, 120 - hash.length - 1)}_${hash}`;
}

function cleanDuration(value: unknown): number | undefined {
  if (typeof value !== 'number' || !Number.isFinite(value)) return undefined;
  const rounded = Math.round(value);
  return rounded >= 45 && rounded <= 3600 ? rounded : undefined;
}

export function sanitizeTrackDirectoryIds(raw?: Partial<TrackDirectoryIds> | null): TrackDirectoryIds | null {
  if (!raw || typeof raw !== 'object') return null;
  const ytVideoId = typeof raw.ytVideoId === 'string' && YT_ID_RE.test(raw.ytVideoId) ? raw.ytVideoId : undefined;
  const altYtVideoIds = Array.isArray(raw.altYtVideoIds)
    ? Array.from(
        new Set(
          raw.altYtVideoIds.filter(
            (id): id is string => typeof id === 'string' && YT_ID_RE.test(id) && id !== ytVideoId,
          ),
        ),
      ).slice(0, 5)
    : undefined;
  const scTrackId = typeof raw.scTrackId === 'string' && SC_ID_RE.test(raw.scTrackId) ? raw.scTrackId : undefined;
  const saavnId = typeof raw.saavnId === 'string' && SAAVN_ID_RE.test(raw.saavnId) ? raw.saavnId : undefined;
  const audiusId = typeof raw.audiusId === 'string' && AUDIUS_ID_RE.test(raw.audiusId) ? raw.audiusId : undefined;
  const durationSec = cleanDuration(raw.durationSec);

  if (!ytVideoId && !scTrackId && !saavnId && !audiusId) return null;
  return {
    ...(ytVideoId ? { ytVideoId } : {}),
    ...(altYtVideoIds && altYtVideoIds.length > 0 ? { altYtVideoIds } : {}),
    ...(scTrackId ? { scTrackId } : {}),
    ...(saavnId ? { saavnId } : {}),
    ...(audiusId ? { audiusId } : {}),
    ...(durationSec ? { durationSec } : {}),
  };
}

export function extractPermanentIdsFromStreamUrl(url?: string | null): Partial<TrackDirectoryIds> {
  if (!url || typeof url !== 'string') return {};
  const out: Partial<TrackDirectoryIds> = {};
  if (/\/api\/music\/sc-stream/i.test(url)) {
    const match = SC_PROXY_ID_RE.exec(url);
    if (match && SC_ID_RE.test(match[1])) out.scTrackId = match[1];
  } else if (/api-v2\.soundcloud\.com\/tracks\//i.test(url)) {
    const match = SC_API_ID_RE.exec(url);
    if (match && SC_ID_RE.test(match[1])) out.scTrackId = match[1];
  }
  const audiusMatch = AUDIUS_STREAM_ID_RE.exec(url);
  if (audiusMatch && AUDIUS_ID_RE.test(audiusMatch[1])) out.audiusId = audiusMatch[1];
  return out;
}

export function extractPermanentIdsFromResolved(
  resolved: Partial<ResolvedStreamPayload & TrackDirectoryIds> | null | undefined,
): TrackDirectoryIds | null {
  if (!resolved) return null;
  const fromUrl = extractPermanentIdsFromStreamUrl(resolved.streamUrl);
  return sanitizeTrackDirectoryIds({
    ytVideoId: resolved.ytVideoId,
    altYtVideoIds: resolved.altYtVideoIds,
    scTrackId: resolved.scTrackId ?? fromUrl.scTrackId,
    saavnId: resolved.saavnId,
    audiusId: resolved.audiusId ?? fromUrl.audiusId,
    durationSec: resolved.durationSec,
  });
}

function mergeIds(base: TrackDirectoryIds | null | undefined, incoming: TrackDirectoryIds): TrackDirectoryIds {
  const ytVideoId = base?.ytVideoId ?? incoming.ytVideoId;
  const altMerged = Array.from(
    new Set([...(base?.altYtVideoIds ?? []), ...(incoming.altYtVideoIds ?? [])]),
  )
    .filter((id) => YT_ID_RE.test(id) && id !== ytVideoId)
    .slice(0, 5);
  return {
    ...(ytVideoId ? { ytVideoId } : {}),
    ...(altMerged.length > 0 ? { altYtVideoIds: altMerged } : {}),
    ...((base?.scTrackId ?? incoming.scTrackId) ? { scTrackId: base?.scTrackId ?? incoming.scTrackId } : {}),
    ...((base?.saavnId ?? incoming.saavnId) ? { saavnId: base?.saavnId ?? incoming.saavnId } : {}),
    ...((base?.audiusId ?? incoming.audiusId) ? { audiusId: base?.audiusId ?? incoming.audiusId } : {}),
    ...((cleanDuration(base?.durationSec) ?? cleanDuration(incoming.durationSec))
      ? { durationSec: cleanDuration(base?.durationSec) ?? cleanDuration(incoming.durationSec) }
      : {}),
  };
}

function hasNewPermanentIds(existing: TrackDirectoryIds | null | undefined, incoming: TrackDirectoryIds): boolean {
  if (!existing) return true;
  if (incoming.ytVideoId && !existing.ytVideoId) return true;
  if (incoming.scTrackId && !existing.scTrackId) return true;
  if (incoming.saavnId && !existing.saavnId) return true;
  if (incoming.audiusId && !existing.audiusId) return true;
  if (incoming.altYtVideoIds && incoming.altYtVideoIds.length > 0) {
    const existingSet = new Set(existing.altYtVideoIds ?? []);
    if (incoming.altYtVideoIds.some((id) => id !== existing.ytVideoId && !existingSet.has(id))) {
      return true;
    }
  }
  return false;
}

function fingerprintIds(ids: TrackDirectoryIds): string {
  return [
    ids.ytVideoId ?? '',
    (ids.altYtVideoIds ?? []).join(','),
    ids.scTrackId ?? '',
    ids.saavnId ?? '',
    ids.audiusId ?? '',
  ].join('|');
}

function hydrateCache(): void {
  if (cacheHydrated || typeof window === 'undefined') return;
  cacheHydrated = true;
  try {
    const raw = window.localStorage.getItem(TRACK_DIR_CACHE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw) as Record<string, CachedDirectoryEntry>;
    if (!parsed || typeof parsed !== 'object') return;
    const now = Date.now();
    for (const [key, entry] of Object.entries(parsed)) {
      if (!entry || typeof entry.expiresAt !== 'number' || entry.expiresAt <= now) continue;
      memoryCache.set(key, {
        ids: entry.ids ? sanitizeTrackDirectoryIds(entry.ids) : null,
        expiresAt: entry.expiresAt,
      });
    }
  } catch {
    // Ignore malformed localStorage cache
  }
}

function schedulePersistCache(): void {
  if (typeof window === 'undefined' || persistTimer !== null) return;
  persistTimer = window.setTimeout(() => {
    persistTimer = null;
    try {
      const out: Record<string, CachedDirectoryEntry> = {};
      const now = Date.now();
      for (const [key, entry] of memoryCache.entries()) {
        if (entry.expiresAt > now) {
          out[key] = entry;
        }
      }
      window.localStorage.setItem(TRACK_DIR_CACHE_KEY, JSON.stringify(out));
    } catch {
      // Ignore storage quota errors
    }
  }, 400);
}

function writeCacheEntry(key: string, ids: TrackDirectoryIds | null): void {
  hydrateCache();
  if (memoryCache.size >= MAX_CACHE_ENTRIES && !memoryCache.has(key)) {
    const oldest = memoryCache.keys().next().value;
    if (oldest) memoryCache.delete(oldest);
  }
  memoryCache.set(key, {
    ids,
    expiresAt: Date.now() + (ids ? HIT_TTL_MS : MISS_TTL_MS),
  });
  schedulePersistCache();
}

export function getCachedTrackDirectoryIds(title?: string, artist?: string): TrackDirectoryIds | null {
  const key = buildTrackDirectoryKey(title, artist);
  if (!key) return null;
  hydrateCache();
  const entry = memoryCache.get(key);
  if (!entry || entry.expiresAt <= Date.now()) return null;
  return entry.ids;
}

export function applyTrackDirectoryIds(track: Track, ids: TrackDirectoryIds | null | undefined): Track {
  if (!ids) return track;
  const nextYt = track.ytVideoId ?? ids.ytVideoId;
  const nextAlt =
    track.altYtVideoIds && track.altYtVideoIds.length > 0
      ? track.altYtVideoIds
      : ids.altYtVideoIds;
  const nextSc = track.scTrackId ?? ids.scTrackId;
  const nextSaavn = track.saavnId ?? ids.saavnId;
  const nextAudius = track.audiusId ?? ids.audiusId;
  const nextDur = track.durationSec > 45 ? track.durationSec : ids.durationSec ?? track.durationSec;

  if (
    nextYt === track.ytVideoId &&
    nextAlt === track.altYtVideoIds &&
    nextSc === track.scTrackId &&
    nextSaavn === track.saavnId &&
    nextAudius === track.audiusId &&
    nextDur === track.durationSec
  ) {
    return track;
  }

  return {
    ...track,
    ...(nextYt ? { ytVideoId: nextYt } : {}),
    ...(nextAlt && nextAlt.length > 0 ? { altYtVideoIds: nextAlt } : {}),
    ...(nextSc ? { scTrackId: nextSc } : {}),
    ...(nextSaavn ? { saavnId: nextSaavn } : {}),
    ...(nextAudius ? { audiusId: nextAudius } : {}),
    durationSec: nextDur,
  };
}

/**
 * Looks up shared permanent source IDs from Firestore with a strict timeout (default 300ms)
 * so playback is never slowed down if the network is weak or offline.
 */
export async function lookupTrackDirectoryIds(
  track: Pick<Track, 'title' | 'artist'>,
  timeoutMs = 300,
): Promise<TrackDirectoryIds | null> {
  const key = buildTrackDirectoryKey(track.title, track.artist);
  if (!key) return null;

  hydrateCache();
  const cached = memoryCache.get(key);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.ids;
  }

  const inflight = inflightLookups.get(key);
  if (inflight) {
    return Promise.race([
      inflight,
      new Promise<null>((resolve) => setTimeout(() => resolve(null), timeoutMs)),
    ]);
  }

  const task = (async (): Promise<TrackDirectoryIds | null> => {
    try {
      const snap = await getDoc(doc(db, 'trackDirectory', key));
      if (!snap.exists()) {
        writeCacheEntry(key, null);
        return null;
      }
      const clean = sanitizeTrackDirectoryIds(snap.data() as Partial<TrackDirectoryIds>);
      writeCacheEntry(key, clean);
      return clean;
    } catch {
      return null;
    } finally {
      inflightLookups.delete(key);
    }
  })();

  inflightLookups.set(key, task);
  return Promise.race([
    task,
    new Promise<null>((resolve) => setTimeout(() => resolve(null), timeoutMs)),
  ]);
}

/**
 * Quietly contributes newly discovered permanent IDs (never expiring URLs or audio files)
 * to the shared /trackDirectory collection when the user is signed in with a verified email.
 */
export async function saveTrackDirectoryIds(
  track: Pick<Track, 'title' | 'artist' | 'durationSec' | 'ytVideoId' | 'altYtVideoIds' | 'scTrackId' | 'saavnId' | 'audiusId'>,
  resolved?: Partial<ResolvedStreamPayload & TrackDirectoryIds> | null,
): Promise<void> {
  const key = buildTrackDirectoryKey(track.title, track.artist);
  if (!key) return;

  const fromResolved = extractPermanentIdsFromResolved(resolved);
  const fromTrack = sanitizeTrackDirectoryIds({
    ytVideoId: track.ytVideoId,
    altYtVideoIds: track.altYtVideoIds,
    scTrackId: track.scTrackId,
    saavnId: track.saavnId,
    audiusId: track.audiusId,
    durationSec: track.durationSec,
  });

  const combined = fromResolved
    ? mergeIds(fromTrack, fromResolved)
    : fromTrack;
  if (!combined) return;

  hydrateCache();
  const cachedEntry = memoryCache.get(key);
  const cachedIds = cachedEntry && cachedEntry.expiresAt > Date.now() ? cachedEntry.ids : null;

  // Always refresh local memory/storage cache so repeat plays stay instant even when signed out
  const mergedWithCache = mergeIds(cachedIds, combined);
  const shouldWriteRemote = hasNewPermanentIds(cachedIds, combined);
  writeCacheEntry(key, mergedWithCache);

  const user = auth.currentUser;
  if (!user?.uid || !user.emailVerified || !shouldWriteRemote) return;

  const fp = fingerprintIds(mergedWithCache);
  if (savedFingerprints.get(key) === fp) return;
  savedFingerprints.set(key, fp);

  const titleClean = String(track.title || '').trim().slice(0, 240);
  const artistClean = String(track.artist || '').trim().slice(0, 200);
  if (!titleClean || !artistClean) return;

  const payload: Record<string, unknown> = {
    trackKey: key,
    title: titleClean,
    artist: artistClean,
    updatedByUid: user.uid,
    updatedAt: serverTimestamp(),
  };
  if (mergedWithCache.ytVideoId) payload.ytVideoId = mergedWithCache.ytVideoId;
  if (mergedWithCache.altYtVideoIds && mergedWithCache.altYtVideoIds.length > 0) {
    payload.altYtVideoIds = mergedWithCache.altYtVideoIds.slice(0, 5);
  }
  if (mergedWithCache.scTrackId) payload.scTrackId = mergedWithCache.scTrackId;
  if (mergedWithCache.saavnId) payload.saavnId = mergedWithCache.saavnId;
  if (mergedWithCache.audiusId) payload.audiusId = mergedWithCache.audiusId;
  if (mergedWithCache.durationSec) payload.durationSec = mergedWithCache.durationSec;

  try {
    await setDoc(doc(db, 'trackDirectory', key), payload, { merge: true });
  } catch {
    // Never interrupt playback if Firestore is unavailable or rules deny a write
  }
}
