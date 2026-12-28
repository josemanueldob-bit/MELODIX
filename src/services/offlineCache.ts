/*
 * SPDX-License-Identifier: GPL-3.0-or-later
 * Copyright (C) 2026 Colaboradores de MeloDix
 */

import type { LyricsPayload, Track } from '../types/music';
import { isCapacitorNative } from './platform';
import { stripCatalogNoise } from '../utils/streamMatching';

const DB_NAME = 'melodix_offline_v1';
const DB_VERSION = 1;
const STORE_TRACKS = 'tracks';
const MIN_AUDIO_BYTES = 10 * 1024;
const WIFI_SYNC_PLAYLISTS_KEY = 'melodix_offline_wifi_playlists_v1';

function detectAudioMimeFromBytes(bytes: Uint8Array, fallbackContentType?: string): string | null {
  if (bytes.length < 12) return null;
  const ct = (fallbackContentType || '').toLowerCase().split(';')[0].trim();
  // Explicitly reject non-audio responses (HTML error pages, JSON payloads, HLS playlists, XML)
  if (
    ct.startsWith('text/') ||
    ct.includes('json') ||
    ct.includes('xml') ||
    ct.includes('mpegurl') ||
    ct.includes('dash+xml')
  ) {
    return null;
  }
  const b0 = bytes[0];
  const b1 = bytes[1];
  const b2 = bytes[2];
  const b3 = bytes[3];
  const ascii4 = String.fromCharCode(b0, b1, b2, b3);
  const ascii4At4 =
    bytes.length >= 8 ? String.fromCharCode(bytes[4], bytes[5], bytes[6], bytes[7]) : '';

  // Reject HTML/JSON/M3U text signatures even if Content-Type was spoofed
  if (ascii4 === '<!DO' || ascii4 === '<htm' || ascii4 === '#EXT' || b0 === 0x7b || b0 === 0x5b) {
    return null;
  }
  // ID3v2 MP3 tag or raw MP3 frame sync (0xFF 0xE0..0xFF)
  if ((b0 === 0x49 && b1 === 0x44 && b2 === 0x33) || (b0 === 0xff && (b1 & 0xe0) === 0xe0)) {
    return 'audio/mpeg';
  }
  // ISO BMFF / MP4 / M4A / fragmented MP4 (ftyp, moov, moof, styp)
  if (ascii4At4 === 'ftyp' || ascii4At4 === 'moov' || ascii4At4 === 'moof' || ascii4At4 === 'styp') {
    return 'audio/mp4';
  }
  // Ogg / Opus
  if (ascii4 === 'OggS') return 'audio/ogg';
  // FLAC
  if (ascii4 === 'fLaC') return 'audio/flac';
  // WAV / RIFF
  if (ascii4 === 'RIFF') return 'audio/wav';
  // WebM / Matroska (EBML header)
  if (b0 === 0x1a && b1 === 0x45 && b2 === 0xdf && b3 === 0xa3) return 'audio/webm';
  // ADTS AAC fallback or trustworthy audio/* MIME
  if (ct.startsWith('audio/')) return ct;
  return null;
}

function getSafeAudioMime(rawMime?: string): string {
  const ct = (rawMime || '').toLowerCase().split(';')[0].trim();
  if (ct.startsWith('audio/')) return ct;
  return 'audio/mp4';
}

export function getWifiSyncPlaylistIds(): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(WIFI_SYNC_PLAYLISTS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === 'string' && id.length > 0) : [];
  } catch {
    return [];
  }
}

export function isPlaylistWifiSynced(playlistId: string | null | undefined): boolean {
  if (!playlistId) return false;
  return getWifiSyncPlaylistIds().includes(playlistId);
}

export function setPlaylistWifiSync(playlistId: string, enabled: boolean): string[] {
  const current = new Set(getWifiSyncPlaylistIds());
  if (enabled) current.add(playlistId);
  else current.delete(playlistId);
  const next = Array.from(current);
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(WIFI_SYNC_PLAYLISTS_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage quota errors
    }
  }
  emitChange();
  return next;
}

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

let activeOfflineTrackId: string | null = null;
const deferredRevokeUrls = new Map<string, string[]>();

export function setActiveOfflineTrackId(trackId: string | null): void {
  const prev = activeOfflineTrackId;
  activeOfflineTrackId = trackId;
  if (prev && prev !== trackId) {
    const staleUrls = deferredRevokeUrls.get(prev);
    if (staleUrls) {
      deferredRevokeUrls.delete(prev);
      window.setTimeout(() => {
        for (const u of staleUrls) {
          try {
            URL.revokeObjectURL(u);
          } catch {
            // ignore
          }
        }
      }, 5000);
    }
  }
}

function releaseObjectUrls(trackId: string): void {
  const aUrl = audioObjectUrls.get(trackId);
  const urlsToRevoke: string[] = [];
  if (aUrl) {
    audioObjectUrls.delete(trackId);
    urlsToRevoke.push(aUrl);
  }
  const cUrl = coverObjectUrls.get(trackId);
  if (cUrl) {
    coverObjectUrls.delete(trackId);
    urlsToRevoke.push(cUrl);
  }
  if (urlsToRevoke.length > 0) {
    if (trackId === activeOfflineTrackId) {
      const existing = deferredRevokeUrls.get(trackId) ?? [];
      deferredRevokeUrls.set(trackId, [...existing, ...urlsToRevoke]);
    } else {
      window.setTimeout(() => {
        for (const u of urlsToRevoke) {
          try {
            URL.revokeObjectURL(u);
          } catch {
            // ignore
          }
        }
      }, 15_000);
    }
  }
}

export async function getOfflineTrackPlayback(trackId: string): Promise<Track | null> {
  if (!trackId) return null;
  const rec = await getStoredRecord(trackId);
  if (!rec || !rec.audioBlob || rec.audioBlob.size < MIN_AUDIO_BYTES) {
    if (rec) void removeOfflineTrack(trackId);
    return null;
  }

  let verifiedMime: string | null = null;
  try {
    const head = new Uint8Array(await rec.audioBlob.slice(0, 16).arrayBuffer());
    verifiedMime = detectAudioMimeFromBytes(head, rec.audioMime || rec.audioBlob.type);
  } catch {
    verifiedMime = getSafeAudioMime(rec.audioMime || rec.audioBlob.type);
  }
  if (!verifiedMime) {
    // Auto-heal corrupt legacy offline record (e.g. saved HTML/JSON/m3u8)
    void removeOfflineTrack(trackId);
    return null;
  }

  const playableBlob =
    rec.audioBlob.type && rec.audioBlob.type.toLowerCase().startsWith('audio/')
      ? rec.audioBlob
      : new Blob([rec.audioBlob], { type: verifiedMime });

  let audioUrl = audioObjectUrls.get(trackId);
  if (!audioUrl) {
    audioUrl = URL.createObjectURL(playableBlob);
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

  type ResolvePayload = {
    streamUrl?: string;
    coverUrl?: string;
    durationSec?: number;
    loudnessDb?: number;
    ytVideoId?: string;
    scTrackId?: string;
    audiusId?: string;
    formatLabel?: string;
    sampleRateLabel?: string;
  };

  const tryFetchResolve = async (
    titleQuery: string,
    includeDuration: boolean,
  ): Promise<ResolvePayload | null> => {
    const params = new URLSearchParams({
      title: titleQuery,
      artist: track.artist,
      prefer: 'stream',
      bitrate: '160',
    });
    if (track.album) params.set('album', track.album);
    if (includeDuration && track.durationSec) {
      params.set('duration', String(Math.round(track.durationSec)));
    }
    if (track.ytVideoId) params.set('ytVideoId', track.ytVideoId);
    if (track.scTrackId) params.set('scTrackId', track.scTrackId);
    if (track.audiusId) params.set('audiusId', track.audiusId);
    if (Array.isArray(track.collaborators) && track.collaborators.length > 0) {
      params.set('collaborators', track.collaborators.slice(0, 6).join(', '));
    }
    const res = await fetch(`/api/music/resolve?${params.toString()}`, { signal });
    if (!res.ok) return null;
    const data = (await res.json()) as ResolvePayload;
    return data?.streamUrl ? data : null;
  };

  // On native Android APK, prefer direct yt-stream Opus/AAC when ytVideoId is known
  let data: ResolvePayload | null = null;
  if (isCapacitorNative() && track.ytVideoId) {
    try {
      const ytParams = new URLSearchParams({
        videoId: track.ytVideoId,
        title: track.title,
        artist: track.artist,
        bitrate: '160',
      });
      const ytRes = await fetch(`/api/music/yt-stream?${ytParams.toString()}`, { signal });
      if (ytRes.ok) {
        const ytData = (await ytRes.json()) as ResolvePayload;
        if (ytData?.streamUrl) data = ytData;
      }
    } catch {
      // Fall through to /api/music/resolve
    }
  }

  if (!data) {
    data = await tryFetchResolve(track.title, Boolean(track.durationSec));
  }
  // Retry once without strict duration (YouTube MVs can be 25-45s longer than studio audio)
  if (!data && track.durationSec) {
    data = await tryFetchResolve(track.title, false);
  }
  // Retry with stripped edition/live/remaster noise if the cleaned title differs
  const cleanedTitle = stripCatalogNoise(track.title);
  if (!data && cleanedTitle && cleanedTitle.toLowerCase() !== track.title.trim().toLowerCase()) {
    data = await tryFetchResolve(cleanedTitle, Boolean(track.durationSec));
    if (!data && track.durationSec) {
      data = await tryFetchResolve(cleanedTitle, false);
    }
  }
  // Web fallback: allow downloading YouTube-only tracks via server /api/music/yt-stream + /api/music/stream proxy
  if (!data && !isCapacitorNative() && track.ytVideoId) {
    try {
      const ytParams = new URLSearchParams({
        videoId: track.ytVideoId,
        title: track.title,
        artist: track.artist,
        bitrate: '160',
      });
      const ytRes = await fetch(`/api/music/yt-stream?${ytParams.toString()}`, { signal });
      if (ytRes.ok) {
        const ytData = (await ytRes.json()) as ResolvePayload;
        if (ytData?.streamUrl) data = ytData;
      }
    } catch {
      // Fall through to error message
    }
  }
  if (!data?.streamUrl) {
    throw new Error('Esta pista no tiene un flujo de audio descargable disponible ahora mismo.');
  }

  const nextTrack: Track = {
    ...track,
    streamUrl: data.streamUrl,
    coverUrl: data.coverUrl || track.coverUrl,
    durationSec: data.durationSec || track.durationSec,
    loudnessDb:
      typeof data.loudnessDb === 'number' && Number.isFinite(data.loudnessDb)
        ? data.loudnessDb
        : track.loudnessDb,
    ytVideoId: data.ytVideoId || track.ytVideoId,
    scTrackId: data.scTrackId || track.scTrackId,
    audiusId: data.audiusId || track.audiusId,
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

  const headerBytes = new Uint8Array(await audioBlob.slice(0, 16).arrayBuffer());
  const detectedMime = detectAudioMimeFromBytes(headerBytes, contentType);
  if (!detectedMime) {
    throw new Error('El archivo descargado no contiene audio válido reproducible.');
  }
  if (audioBlob.type !== detectedMime) {
    audioBlob = new Blob([audioBlob], { type: detectedMime });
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
    audioMime: detectedMime,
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
  if (total === 0) {
    options.onProgress?.({
      active: false,
      done: 0,
      total: 0,
      currentTitle: '',
      currentPercent: 100,
      succeeded: 0,
      failed: 0,
    });
    return { succeeded: 0, failed: 0, aborted: false };
  }

  const preparedTracks: Track[] = tracks.map((t) => ({ ...t }));
  const trackPercents = new Array<number>(total).fill(0);

  // Batch pre-resolve uncached tracks missing a direct stream URL (reduces rate-limit pressure & latency)
  const needsBatch = preparedTracks
    .map((track, index) => ({ track, index }))
    .filter(({ track }) => {
      if (hasOfflineTrack(track.id)) return false;
      const direct =
        track.streamUrl || (track.sourceType === 'local' && track.objectUrl ? track.objectUrl : '');
      return !direct;
    });

  const BATCH_SIZE = 25;
  for (let offset = 0; offset < needsBatch.length; offset += BATCH_SIZE) {
    if (options.signal?.aborted) {
      aborted = true;
      break;
    }
    const chunk = needsBatch.slice(offset, offset + BATCH_SIZE);
    try {
      const res = await fetch('/api/music/resolve-batch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prefer: 'stream',
          bitrate: 160,
          tracks: chunk.map(({ track }) => ({
            id: track.id,
            title: track.title,
            artist: track.artist,
            durationSec: track.durationSec,
            scTrackId: track.scTrackId,
            audiusId: track.audiusId,
          })),
        }),
        signal: options.signal,
      });
      if (res.ok) {
        type BatchResultItem = {
          id?: string;
          ok?: boolean;
          resolved?: {
            streamUrl?: string;
            ytVideoId?: string;
            scTrackId?: string;
            audiusId?: string;
            durationSec?: number;
            formatLabel?: string;
            sampleRateLabel?: string;
          };
        };
        const payload = (await res.json()) as { results?: BatchResultItem[] };
        if (Array.isArray(payload?.results)) {
          const byId = new Map<string, BatchResultItem>();
          for (const item of payload.results) {
            if (item?.id && item.ok && item.resolved) byId.set(item.id, item);
          }
          for (const { track, index } of chunk) {
            const hit = byId.get(track.id)?.resolved;
            if (!hit) continue;
            preparedTracks[index] = {
              ...track,
              ...(hit.streamUrl ? { streamUrl: hit.streamUrl } : {}),
              ...(hit.ytVideoId ? { ytVideoId: hit.ytVideoId } : {}),
              ...(hit.scTrackId ? { scTrackId: hit.scTrackId } : {}),
              ...(hit.audiusId ? { audiusId: hit.audiusId } : {}),
              ...(hit.durationSec ? { durationSec: hit.durationSec } : {}),
              ...(hit.formatLabel ? { formatLabel: hit.formatLabel } : {}),
              ...(hit.sampleRateLabel ? { sampleRateLabel: hit.sampleRateLabel } : {}),
            };
          }
        }
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        aborted = true;
        break;
      }
      // Graceful fallback: individual downloadTrackOffline calls will resolve on their own
    }
  }

  const emitAggregate = (currentTitle: string) => {
    const sumPct = trackPercents.reduce((acc, p) => acc + p, 0);
    const overallPct = Math.min(100, Math.round(sumPct / total));
    options.onProgress?.({
      active: true,
      done: succeeded + failed,
      total,
      currentTitle,
      currentPercent: overallPct,
      succeeded,
      failed,
    });
  };

  if (!aborted) {
    let cursor = 0;
    const concurrency = Math.min(3, total);
    const workers = Array.from({ length: concurrency }, async () => {
      while (true) {
        if (aborted || options.signal?.aborted) {
          aborted = true;
          return;
        }
        const i = cursor;
        cursor += 1;
        if (i >= total) return;

        const track = preparedTracks[i];
        if (hasOfflineTrack(track.id)) {
          succeeded += 1;
          trackPercents[i] = 100;
          emitAggregate(track.title);
          continue;
        }

        try {
          await downloadTrackOffline(track, {
            signal: options.signal,
            onProgress: (pct) => {
              trackPercents[i] = pct;
              emitAggregate(track.title);
            },
          });
          succeeded += 1;
          trackPercents[i] = 100;
          emitAggregate(track.title);
        } catch (err) {
          if (err instanceof DOMException && err.name === 'AbortError') {
            aborted = true;
            return;
          }
          failed += 1;
          trackPercents[i] = 100;
          emitAggregate(track.title);
        }
      }
    });
    await Promise.all(workers);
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
