/*
 * SPDX-License-Identifier: GPL-3.0-or-later
 * Copyright (C) 2026 Colaboradores de MeloDix
 */

import type { LyricsPayload, Track } from '../types/music';
import { isCapacitorNative } from './platform';

const DB_NAME = 'melodix_offline_v1';
const DB_VERSION = 1;
const STORE_TRACKS = 'tracks';
const MIN_AUDIO_BYTES = 10 * 1024;

interface StoredOfflineRecord {
  id: string;
  track: Track;
  audioBlob: Blob;
  audioMime: string;
  audioSizeBytes: number;
  coverBlob?: Blob | null;
  lyrics?: LyricsPayload | null;
  hasSyncedLrc: boolean;
  downloadedAtMs: number;
}

export interface OfflineTrackMeta {
  id: string;
  track: Track;
  audioSizeBytes: number;
  coverSizeBytes: number;
  hasSyncedLrc: boolean;
  hasLyrics: boolean;
  downloadedAtMs: number;
}

export interface OfflineAlbumProgress {
  active: boolean;
  done: number;
  total: number;
  currentTitle: string;
  currentPercent: number;
  succeeded: number;
  failed: number;
}

type OfflineListener = () => void;

const listeners = new Set<OfflineListener>();
const metaIndex = new Map<string, OfflineTrackMeta>();
const audioObjectUrls = new Map<string, string>();
const coverObjectUrls = new Map<string, string>();
let dbPromise: Promise<IDBDatabase | null> | null = null;
let initPromise: Promise<void> | null = null;

function emitChange(): void {
  for (const listener of listeners) {
    try {
      listener();
    } catch {
      // Ignore listener errors
    }
  }
}

export function subscribeOfflineCache(listener: OfflineListener): () => void {
  listeners.add(listener);
  void ensureOfflineCacheReady();
  return () => {
    listeners.delete(listener);
  };
}

function openOfflineDb(): Promise<IDBDatabase | null> {
  if (typeof window === 'undefined' || typeof indexedDB === 'undefined') {
    return Promise.resolve(null);
  }
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_TRACKS)) {
          db.createObjectStore(STORE_TRACKS, { keyPath: 'id' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return dbPromise;
}

function recordToMeta(rec: StoredOfflineRecord): OfflineTrackMeta {
  return {
    id: rec.id,
    track: rec.track,
    audioSizeBytes: rec.audioSizeBytes || rec.audioBlob?.size || 0,
    coverSizeBytes: rec.coverBlob?.size || 0,
    hasSyncedLrc: Boolean(rec.hasSyncedLrc || rec.lyrics?.syncedLyrics),
    hasLyrics: Boolean(rec.lyrics?.syncedLyrics || rec.lyrics?.plainLyrics),
    downloadedAtMs: rec.downloadedAtMs || Date.now(),
  };
}

export function ensureOfflineCacheReady(): Promise<void> {
  if (initPromise) return initPromise;
  initPromise = (async () => {
    const db = await openOfflineDb();
    if (!db) return;
    await new Promise<void>((resolve) => {
      try {
        const tx = db.transaction(STORE_TRACKS, 'readonly');
        const store = tx.objectStore(STORE_TRACKS);
        const req = store.openCursor();
        req.onsuccess = () => {
          const cursor = req.result;
          if (!cursor) {
            resolve();
            return;
          }
          const rec = cursor.value as StoredOfflineRecord;
          if (rec && rec.id && rec.track && rec.audioBlob) {
            metaIndex.set(rec.id, recordToMeta(rec));
          }
          cursor.continue();
        };
        req.onerror = () => resolve();
      } catch {
        resolve();
      }
    });
    emitChange();
  })();
  return initPromise;
}

// Kick off indexing lazily on module load
if (typeof window !== 'undefined') {
  void ensureOfflineCacheReady();
}

export function hasOfflineTrack(trackId: string | null | undefined): boolean {
  if (!trackId) return false;
  return metaIndex.has(trackId);
}

export function getOfflineTrackIds(): string[] {
  return Array.from(metaIndex.keys());
}

export function getOfflineTracksList(): OfflineTrackMeta[] {
  return Array.from(metaIndex.values()).sort((a, b) => b.downloadedAtMs - a.downloadedAtMs);
}

export function getOfflineStorageSummary(): { count: number; totalBytes: number } {
  let totalBytes = 0;
  for (const meta of metaIndex.values()) {
    totalBytes += meta.audioSizeBytes + meta.coverSizeBytes;
  }
  return { count: metaIndex.size, totalBytes };
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB';
  if (bytes < 1024 * 1024) {
    return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  }
  if (bytes < 1024 * 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  }
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

async function getStoredRecord(trackId: string): Promise<StoredOfflineRecord | null> {
  const db = await openOfflineDb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_TRACKS, 'readonly');
      const req = tx.objectStore(STORE_TRACKS).get(trackId);
      req.onsuccess = () => resolve((req.result as StoredOfflineRecord) || null);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

function releaseObjectUrls(trackId: string): void {
  const aUrl = audioObjectUrls.get(trackId);
  if (aUrl) {
    URL.revokeObjectURL(aUrl);
    audioObjectUrls.delete(trackId);
  }
  const cUrl = coverObjectUrls.get(trackId);
  if (cUrl) {
    URL.revokeObjectURL(cUrl);
    coverObjectUrls.delete(trackId);
  }
}

export async function getOfflineTrackPlayback(trackId: string): Promise<Track | null> {
  if (!trackId) return null;
  const rec = await getStoredRecord(trackId);
  if (!rec || !rec.audioBlob || rec.audioBlob.size < MIN_AUDIO_BYTES) {
    return null;
  }

  let audioUrl = audioObjectUrls.get(trackId);
  if (!audioUrl) {
    audioUrl = URL.createObjectURL(rec.audioBlob);
    audioObjectUrls.set(trackId, audioUrl);
  }

  let coverUrl = rec.track.coverUrl;
  if (rec.coverBlob && rec.coverBlob.size > 0) {
    let cachedCover = coverObjectUrls.get(trackId);
    if (!cachedCover) {
      cachedCover = URL.createObjectURL(rec.coverBlob);
      coverObjectUrls.set(trackId, cachedCover);
    }
    coverUrl = cachedCover;
  }

  return {
    ...rec.track,
    sourceType: 'local',
    objectUrl: audioUrl,
    streamUrl: undefined,
    coverUrl,
    formatLabel: 'OFFLINE',
    sampleRateLabel: formatBytes(rec.audioSizeBytes || rec.audioBlob.size),
  };
}

export async function getOfflineCoverUrl(trackId: string): Promise<string | null> {
  const existing = coverObjectUrls.get(trackId);
  if (existing) return existing;
  const rec = await getStoredRecord(trackId);
  if (!rec?.coverBlob || rec.coverBlob.size === 0) return null;
  const url = URL.createObjectURL(rec.coverBlob);
  coverObjectUrls.set(trackId, url);
  return url;
}

export async function getOfflineLyrics(trackId?: string | null): Promise<LyricsPayload | null> {
  if (!trackId || !metaIndex.has(trackId)) return null;
  const rec = await getStoredRecord(trackId);
  if (!rec?.lyrics) return null;
  if (rec.lyrics.syncedLyrics || rec.lyrics.plainLyrics || rec.lyrics.instrumental) {
    return rec.lyrics;
  }
  return null;
}

function sanitizeFilename(raw: string): string {
  return raw
    .replace(/[<>:"/\\|?*\x00-\x1F]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 96);
}

export async function exportOfflineLrcFile(trackId: string): Promise<boolean> {
  const rec = await getStoredRecord(trackId);
  if (!rec?.lyrics) return false;
  const content = rec.lyrics.syncedLyrics || rec.lyrics.plainLyrics;
  if (!content) return false;
  const ext = rec.lyrics.syncedLyrics ? 'lrc' : 'txt';
  const baseName = sanitizeFilename(`${rec.track.artist} - ${rec.track.title}`) || 'melodix-letra';
  const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `${baseName}.${ext}`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
  return true;
}

async function resolveAudioStreamUrl(
  track: Track,
  signal?: AbortSignal,
): Promise<{ url: string; resolvedTrack: Track }> {
  const direct =
    track.streamUrl || (track.sourceType === 'local' && track.objectUrl ? track.objectUrl : '');
  if (direct && (direct.startsWith('blob:') || direct.startsWith('/api/music/'))) {
    return { url: direct, resolvedTrack: track };
  }
  if (direct && /^https?:\/\//i.test(direct)) {
    const proxied = isCapacitorNative()
      ? direct
      : `/api/music/stream?url=${encodeURIComponent(direct)}`;
    return { url: proxied, resolvedTrack: track };
  }

  const params = new URLSearchParams({
    title: track.title,
    artist: track.artist,
  });
  if (track.album) params.set('album', track.album);
  if (track.durationSec) params.set('durationSec', String(Math.round(track.durationSec)));
  if (track.ytVideoId) params.set('ytVideoId', track.ytVideoId);

  const res = await fetch(`/api/music/resolve?${params.toString()}`, { signal });
  if (!res.ok) {
    throw new Error('No se pudo resolver el audio de esta canción.');
  }
  const data = (await res.json()) as {
    streamUrl?: string;
    coverUrl?: string;
    durationSec?: number;
    ytVideoId?: string;
    formatLabel?: string;
    sampleRateLabel?: string;
  };
  if (!data.streamUrl) {
    throw new Error('Esta pista no tiene un flujo de audio descargable disponible ahora mismo.');
  }
  const nextTrack: Track = {
    ...track,
    streamUrl: data.streamUrl,
    coverUrl: data.coverUrl || track.coverUrl,
    durationSec: data.durationSec || track.durationSec,
    ytVideoId: data.ytVideoId || track.ytVideoId,
    formatLabel: data.formatLabel || track.formatLabel,
    sampleRateLabel: data.sampleRateLabel || track.sampleRateLabel,
  };
  const proxied =
    data.streamUrl.startsWith('/api/music/') || isCapacitorNative()
      ? data.streamUrl
      : `/api/music/stream?url=${encodeURIComponent(data.streamUrl)}`;
  return { url: proxied, resolvedTrack: nextTrack };
}

async function fetchLyricsForCache(
  track: Track,
  signal?: AbortSignal,
): Promise<LyricsPayload | null> {
  try {
    const params = new URLSearchParams({ track: track.title.trim() });
    if (track.artist.trim()) params.set('artist', track.artist.trim());
    if (track.album) params.set('album', track.album);
    const res = await fetch(`/api/music/lyrics?${params.toString()}`, { signal });
    if (!res.ok) return null;
    const data = (await res.json()) as LyricsPayload;
    return data?.found ? data : null;
  } catch {
    return null;
  }
}

async function fetchCoverBlobForCache(
  coverUrl: string | undefined,
  signal?: AbortSignal,
): Promise<Blob | null> {
  if (!coverUrl || !coverUrl.trim()) return null;
  try {
    const src =
      coverUrl.startsWith('/api/') || coverUrl.startsWith('/') || coverUrl.startsWith('blob:')
        ? coverUrl
        : `/api/music/cover?url=${encodeURIComponent(coverUrl)}`;
    const res = await fetch(src, { signal });
    if (!res.ok) return null;
    const blob = await res.blob();
    if (blob.size < 256) return null;
    return blob;
  } catch {
    return null;
  }
}

export async function downloadTrackOffline(
  track: Track,
  options: {
    signal?: AbortSignal;
    onProgress?: (percent: number) => void;
    lyrics?: LyricsPayload | null;
  } = {},
): Promise<OfflineTrackMeta> {
  await ensureOfflineCacheReady();
  const db = await openOfflineDb();
  if (!db) {
    throw new Error('Tu navegador no permite almacenamiento offline (IndexedDB).');
  }

  options.onProgress?.(4);
  const { url, resolvedTrack } = await resolveAudioStreamUrl(track, options.signal);

  const lyricsPromise = options.lyrics
    ? Promise.resolve(options.lyrics)
    : fetchLyricsForCache(resolvedTrack, options.signal);
  const coverPromise = fetchCoverBlobForCache(resolvedTrack.coverUrl, options.signal);

  options.onProgress?.(10);
  const audioRes = await fetch(url, { signal: options.signal });
  if (!audioRes.ok) {
    throw new Error(`No se pudo descargar el audio (HTTP ${audioRes.status}).`);
  }

  const contentType = audioRes.headers.get('content-type') || 'audio/mp4';
  const totalBytes = Number(audioRes.headers.get('content-length') || 0);

  let audioBlob: Blob;
  if (audioRes.body && typeof audioRes.body.getReader === 'function') {
    const reader = audioRes.body.getReader();
    const chunks: Uint8Array[] = [];
    let received = 0;
    try {
      while (true) {
        if (options.signal?.aborted) {
          await reader.cancel();
          throw new DOMException('Descarga cancelada', 'AbortError');
        }
        const { done, value } = await reader.read();
        if (done) break;
        if (value && value.byteLength > 0) {
          chunks.push(value);
          received += value.byteLength;
          if (totalBytes > 0) {
            const pct = Math.min(92, 10 + Math.round((received / totalBytes) * 82));
            options.onProgress?.(pct);
          } else {
            const approx = Math.min(90, 12 + Math.round((received / (3.8 * 1024 * 1024)) * 78));
            options.onProgress?.(approx);
          }
        }
      }
    } finally {
      reader.releaseLock();
    }
    audioBlob = new Blob(chunks as BlobPart[], { type: contentType });
  } else {
    audioBlob = await audioRes.blob();
  }

  if (audioBlob.size < MIN_AUDIO_BYTES) {
    throw new Error('El archivo de audio descargado está incompleto.');
  }

  options.onProgress?.(95);
  const [lyrics, coverBlob] = await Promise.all([lyricsPromise, coverPromise]);

  const record: StoredOfflineRecord = {
    id: track.id,
    track: {
      ...resolvedTrack,
      streamUrl: undefined,
      objectUrl: undefined,
    },
    audioBlob,
    audioMime: audioBlob.type || contentType,
    audioSizeBytes: audioBlob.size,
    coverBlob,
    lyrics,
    hasSyncedLrc: Boolean(lyrics?.syncedLyrics),
    downloadedAtMs: Date.now(),
  };

  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_TRACKS, 'readwrite');
    const req = tx.objectStore(STORE_TRACKS).put(record);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error || new Error('No se pudo guardar en caché offline.'));
  });

  releaseObjectUrls(track.id);
  const meta = recordToMeta(record);
  metaIndex.set(track.id, meta);
  options.onProgress?.(100);
  emitChange();
  return meta;
}

export async function removeOfflineTrack(trackId: string): Promise<void> {
  const db = await openOfflineDb();
  releaseObjectUrls(trackId);
  metaIndex.delete(trackId);
  if (db) {
    await new Promise<void>((resolve) => {
      try {
        const tx = db.transaction(STORE_TRACKS, 'readwrite');
        const req = tx.objectStore(STORE_TRACKS).delete(trackId);
        req.onsuccess = () => resolve();
        req.onerror = () => resolve();
      } catch {
        resolve();
      }
    });
  }
  emitChange();
}

export async function clearAllOfflineTracks(): Promise<void> {
  const db = await openOfflineDb();
  for (const id of Array.from(metaIndex.keys())) {
    releaseObjectUrls(id);
  }
  metaIndex.clear();
  if (db) {
    await new Promise<void>((resolve) => {
      try {
        const tx = db.transaction(STORE_TRACKS, 'readwrite');
        const req = tx.objectStore(STORE_TRACKS).clear();
        req.onsuccess = () => resolve();
        req.onerror = () => resolve();
      } catch {
        resolve();
      }
    });
  }
  emitChange();
}

export async function downloadAlbumOffline(
  tracks: Track[],
  options: {
    signal?: AbortSignal;
    onProgress?: (progress: OfflineAlbumProgress) => void;
  } = {},
): Promise<{ succeeded: number; failed: number; aborted: boolean }> {
  let succeeded = 0;
  let failed = 0;
  let aborted = false;
  const total = tracks.length;

  for (let i = 0; i < total; i += 1) {
    if (options.signal?.aborted) {
      aborted = true;
      break;
    }
    const track = tracks[i];
    if (hasOfflineTrack(track.id)) {
      succeeded += 1;
      options.onProgress?.({
        active: true,
        done: i + 1,
        total,
        currentTitle: track.title,
        currentPercent: 100,
        succeeded,
        failed,
      });
      continue;
    }

    try {
      await downloadTrackOffline(track, {
        signal: options.signal,
        onProgress: (pct) => {
          options.onProgress?.({
            active: true,
            done: i,
            total,
            currentTitle: track.title,
            currentPercent: pct,
            succeeded,
            failed,
          });
        },
      });
      succeeded += 1;
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        aborted = true;
        break;
      }
      failed += 1;
    }
  }

  options.onProgress?.({
    active: false,
    done: succeeded + failed,
    total,
    currentTitle: '',
    currentPercent: aborted ? 0 : 100,
    succeeded,
    failed,
  });
  return { succeeded, failed, aborted };
}
