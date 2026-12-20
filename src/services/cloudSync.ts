/*
 * SPDX-License-Identifier: GPL-3.0-or-later
 * Copyright (C) 2026 Colaboradores de MeloDix
 */

import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import type { User } from 'firebase/auth';
import type {
  AccentTheme,
  AppLanguage,
  AppPreferences,
  EqPresetId,
  FollowedArtist,
  ListeningEvent,
  LyricsAlign,
  LyricsFontSize,
  Playlist,
  PreferredSource,
  SeasonTheme,
  StartupView,
  Track,
} from '../types/music';
import { isValidAccentTheme } from '../utils/accentTheme';
import { normalizeMusicGenre, sanitizeFormatLabel } from '../utils/genre';
import { isValidLanguage } from '../utils/i18n';
import { sanitizeCachedStreamTrack } from '../utils/playerLogic';
import { isValidSeasonTheme } from '../utils/season';
import { OperationType, handleFirestoreError } from './firebase';
import { db } from './firestoreDb';

function safeId(raw: string, fallback = 'item'): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128);
  return cleaned || fallback;
}

function clip(val: string | undefined, max: number, fallback = ''): string {
  return (val ?? fallback).slice(0, max);
}

function sanitizeAppPreferencesPayload(
  raw: unknown,
  fallback?: AppPreferences,
): Partial<AppPreferences> | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const p = raw as Record<string, unknown>;
  const out: Partial<AppPreferences> = {};

  if (typeof p.autoOpenLyricsOnPlay === 'boolean') out.autoOpenLyricsOnPlay = p.autoOpenLyricsOnPlay;
  else if (fallback) out.autoOpenLyricsOnPlay = fallback.autoOpenLyricsOnPlay;

  if (typeof p.lyricsAdaptiveColor === 'boolean') out.lyricsAdaptiveColor = p.lyricsAdaptiveColor;
  else if (fallback) out.lyricsAdaptiveColor = fallback.lyricsAdaptiveColor;

  if (p.lyricsAlign === 'right' || p.lyricsAlign === 'center' || p.lyricsAlign === 'left') {
    out.lyricsAlign = p.lyricsAlign as LyricsAlign;
  } else if (fallback) {
    out.lyricsAlign = fallback.lyricsAlign;
  }

  if (p.lyricsFontSize === 'normal' || p.lyricsFontSize === 'large' || p.lyricsFontSize === 'cinema') {
    out.lyricsFontSize = p.lyricsFontSize as LyricsFontSize;
  } else if (fallback) {
    out.lyricsFontSize = fallback.lyricsFontSize;
  }

  if (typeof p.lyricsShowTimestamps === 'boolean') out.lyricsShowTimestamps = p.lyricsShowTimestamps;
  else if (fallback) out.lyricsShowTimestamps = fallback.lyricsShowTimestamps;

  if (
    p.defaultStartupView === 'home' ||
    p.defaultStartupView === 'explore' ||
    p.defaultStartupView === 'library'
  ) {
    out.defaultStartupView = p.defaultStartupView as StartupView;
  } else if (fallback) {
    out.defaultStartupView = fallback.defaultStartupView;
  }

  if (typeof p.trackListeningStats === 'boolean') out.trackListeningStats = p.trackListeningStats;
  else if (fallback) out.trackListeningStats = fallback.trackListeningStats;

  if (typeof p.reducedMotion === 'boolean') out.reducedMotion = p.reducedMotion;
  else if (fallback) out.reducedMotion = fallback.reducedMotion;

  if (p.preferredSource === 'all' || p.preferredSource === 'ytmusic' || p.preferredSource === 'audius') {
    out.preferredSource = p.preferredSource as PreferredSource;
  } else if (fallback) {
    out.preferredSource = fallback.preferredSource;
  }

  if (typeof p.showSpectrumVisualizer === 'boolean') {
    out.showSpectrumVisualizer = p.showSpectrumVisualizer;
  } else if (fallback) {
    out.showSpectrumVisualizer = fallback.showSpectrumVisualizer;
  }

  if (typeof p.crossfadeVisualGlow === 'boolean') out.crossfadeVisualGlow = p.crossfadeVisualGlow;
  else if (fallback) out.crossfadeVisualGlow = fallback.crossfadeVisualGlow;

  if (typeof p.compactCards === 'boolean') out.compactCards = p.compactCards;
  else if (fallback) out.compactCards = fallback.compactCards;

  if (isValidAccentTheme(p.accentTheme)) out.accentTheme = p.accentTheme as AccentTheme;
  else if (fallback) out.accentTheme = fallback.accentTheme;

  if (isValidLanguage(p.language)) out.language = p.language as AppLanguage;
  else if (fallback) out.language = fallback.language;

  if (isValidSeasonTheme(p.seasonOverride)) out.seasonOverride = p.seasonOverride as SeasonTheme;
  else if (fallback && fallback.seasonOverride) out.seasonOverride = fallback.seasonOverride;

  return Object.keys(out).length > 0 ? out : undefined;
}

function buildStrictAppPreferencesMap(prefs: AppPreferences): AppPreferences {
  const sanitized = sanitizeAppPreferencesPayload(prefs, prefs);
  return {
    autoOpenLyricsOnPlay: Boolean(sanitized?.autoOpenLyricsOnPlay ?? prefs.autoOpenLyricsOnPlay),
    lyricsAdaptiveColor: Boolean(sanitized?.lyricsAdaptiveColor ?? prefs.lyricsAdaptiveColor),
    lyricsAlign: sanitized?.lyricsAlign ?? prefs.lyricsAlign,
    lyricsFontSize: sanitized?.lyricsFontSize ?? prefs.lyricsFontSize,
    lyricsShowTimestamps: Boolean(sanitized?.lyricsShowTimestamps ?? prefs.lyricsShowTimestamps),
    defaultStartupView: sanitized?.defaultStartupView ?? prefs.defaultStartupView,
    trackListeningStats: Boolean(sanitized?.trackListeningStats ?? prefs.trackListeningStats),
    reducedMotion: Boolean(sanitized?.reducedMotion ?? prefs.reducedMotion),
    preferredSource: sanitized?.preferredSource ?? prefs.preferredSource,
    showSpectrumVisualizer: Boolean(sanitized?.showSpectrumVisualizer ?? prefs.showSpectrumVisualizer),
    crossfadeVisualGlow: Boolean(sanitized?.crossfadeVisualGlow ?? prefs.crossfadeVisualGlow),
    compactCards: Boolean(sanitized?.compactCards ?? prefs.compactCards),
    accentTheme: sanitized?.accentTheme ?? prefs.accentTheme,
    language: sanitized?.language ?? prefs.language,
    seasonOverride: sanitized?.seasonOverride ?? prefs.seasonOverride ?? 'auto',
  };
}

export const CLOUD_HYDRATE_TTL_MS = 15 * 60 * 1000;
const FULL_LOGS_TTL_MS = 30 * 60 * 1000;
const RECENT_STARTUP_DAYS = 7;

const fullLogsInFlight = new Map<string, Promise<ListeningEvent[]>>();

function hydrateTimestampKey(uid: string): string {
  return `melodix_cloud_hydrate_at_v1_${uid}`;
}

function fullLogsTimestampKey(uid: string): string {
  return `melodix_full_logs_at_v1_${uid}`;
}

function toLocalDateKeyLocal(ms: number): string {
  const d = new Date(ms);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function parseDailyPlayLogDoc(
  docId: string,
  d: Record<string, unknown>,
  mergeEvent: (ev: ListeningEvent) => void,
): void {
  const eventsObj = d.events;
  if (!eventsObj || typeof eventsObj !== 'object') return;
  for (const [evKey, rawEv] of Object.entries(eventsObj as Record<string, unknown>)) {
    if (!rawEv || typeof rawEv !== 'object') continue;
    const ev = rawEv as Record<string, unknown>;
    if (typeof ev.trackId === 'string' && typeof ev.title === 'string' && typeof ev.listenedSec === 'number') {
      mergeEvent({
        id: typeof ev.id === 'string' ? ev.id : evKey,
        trackId: ev.trackId,
        title: ev.title,
        artist: typeof ev.artist === 'string' ? ev.artist : 'Artista',
        album: typeof ev.album === 'string' ? ev.album : '',
        genre: typeof ev.genre === 'string' ? ev.genre : 'Streaming',
        ...(typeof ev.coverUrl === 'string' ? { coverUrl: ev.coverUrl } : {}),
        durationSec: typeof ev.durationSec === 'number' ? ev.durationSec : 180,
        listenedSec: ev.listenedSec,
        dateKey: typeof ev.dateKey === 'string' ? ev.dateKey : docId,
        hour: typeof ev.hour === 'number' ? ev.hour : 12,
        playedAtMs: typeof ev.playedAtMs === 'number' ? ev.playedAtMs : Date.now(),
      });
    }
  }
}

export interface CloudUserHydration {
  skipped?: boolean;
  recentCutoffDateKey?: string;
  preferences?: {
    volume: number;
    eqPreset: EqPresetId;
    eqGains: [number, number, number, number, number];
    autoOpenLyricsOnPlay: boolean;
    appPreferences?: Partial<AppPreferences>;
  };
  playlists: Playlist[];
  favoriteIds: string[];
  savedTracks: Track[];
  listeningEvents: ListeningEvent[];
  followedArtists: FollowedArtist[];
}

export async function loadFullDailyPlayLogs(
  uidRaw: string,
  options?: { force?: boolean },
): Promise<ListeningEvent[]> {
  const uid = safeId(uidRaw);
  const tsKey = fullLogsTimestampKey(uid);
  if (!options?.force) {
    try {
      const rawTs = typeof localStorage !== 'undefined' ? localStorage.getItem(tsKey) : null;
      const lastMs = rawTs ? Number(rawTs) : 0;
      if (Number.isFinite(lastMs) && lastMs > 0 && Date.now() - lastMs < FULL_LOGS_TTL_MS) {
        return [];
      }
    } catch {
      // Ignore storage access errors
    }
  }

  const existing = fullLogsInFlight.get(uid);
  if (existing) return existing;

  const dailyPath = `users/${uid}/dailyPlayLogs`;
  const promise = (async () => {
    const listeningEventMap = new Map<string, ListeningEvent>();
    const mergeEvent = (ev: ListeningEvent) => {
      const prev = listeningEventMap.get(ev.id);
      if (!prev || ev.listenedSec > prev.listenedSec) {
        listeningEventMap.set(ev.id, ev);
      }
    };
    try {
      const dq = query(
        collection(db, 'users', uid, 'dailyPlayLogs'),
        where('ownerId', '==', uid),
        limit(90),
      );
      const dSnap = await getDocs(dq);
      dSnap.forEach((docSnap) => {
        parseDailyPlayLogDoc(docSnap.id, docSnap.data(), mergeEvent);
      });
      try {
        if (typeof localStorage !== 'undefined') {
          localStorage.setItem(tsKey, String(Date.now()));
        }
      } catch {
        // Ignore storage write errors
      }
    } catch (error) {
      console.warn(`No se pudieron cargar dailyPlayLogs completos en ${dailyPath}:`, error);
    }
    return Array.from(listeningEventMap.values()).sort((a, b) => b.playedAtMs - a.playedAtMs);
  })().finally(() => {
    fullLogsInFlight.delete(uid);
  });

  fullLogsInFlight.set(uid, promise);
  return promise;
}

export async function ensureAndLoadUserCloudData(
  user: User,
  localDefaults: {
    volume: number;
    eqPreset: EqPresetId;
    eqGains: [number, number, number, number, number];
    autoOpenLyricsOnPlay: boolean;
    appPreferences?: AppPreferences;
  },
  options?: { forceRefresh?: boolean },
): Promise<CloudUserHydration> {
  const uid = safeId(user.uid);
  const hydrateKey = hydrateTimestampKey(uid);
  if (!options?.forceRefresh) {
    try {
      const rawTs = typeof localStorage !== 'undefined' ? localStorage.getItem(hydrateKey) : null;
      const lastMs = rawTs ? Number(rawTs) : 0;
      if (Number.isFinite(lastMs) && lastMs > 0 && Date.now() - lastMs < CLOUD_HYDRATE_TTL_MS) {
        return {
          skipped: true,
          playlists: [],
          favoriteIds: [],
          savedTracks: [],
          listeningEvents: [],
          followedArtists: [],
        };
      }
    } catch {
      // Ignore storage access errors
    }
  }

  const userDocPath = `users/${uid}`;
  const userRef = doc(db, 'users', uid);

  let preferences: CloudUserHydration['preferences'];

  try {
    const snap = await getDoc(userRef);
    if (!snap.exists()) {
      const payload: Record<string, unknown> = {
        uid,
        email: clip(user.email || `${uid}@melodix.local`, 254, `${uid}@melodix.local`),
        displayName: clip(
          user.displayName || user.email?.split('@')[0] || 'Oyente MeloDix',
          80,
          'Oyente MeloDix',
        ),
        volume: Math.max(0, Math.min(1, localDefaults.volume)),
        eqPreset: clip(localDefaults.eqPreset, 24, 'flat'),
        eqGains: [...localDefaults.eqGains],
        autoOpenLyricsOnPlay: Boolean(localDefaults.autoOpenLyricsOnPlay),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      if (localDefaults.appPreferences) {
        payload.appPreferences = buildStrictAppPreferencesMap(localDefaults.appPreferences);
      }
      await setDoc(userRef, payload);
    } else {
      const data = snap.data();
      const cloudAppPrefs = sanitizeAppPreferencesPayload(data.appPreferences);
      preferences = {
        volume: typeof data.volume === 'number' ? Math.max(0, Math.min(1, data.volume)) : localDefaults.volume,
        eqPreset: (typeof data.eqPreset === 'string' ? data.eqPreset : localDefaults.eqPreset) as EqPresetId,
        eqGains:
          Array.isArray(data.eqGains) && data.eqGains.length === 5
            ? (data.eqGains as [number, number, number, number, number])
            : localDefaults.eqGains,
        autoOpenLyricsOnPlay:
          typeof data.autoOpenLyricsOnPlay === 'boolean'
            ? data.autoOpenLyricsOnPlay
            : localDefaults.autoOpenLyricsOnPlay,
        ...(cloudAppPrefs ? { appPreferences: cloudAppPrefs } : {}),
      };
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, userDocPath);
  }

  const playlistsPath = `users/${uid}/playlists`;
  const playlists: Playlist[] = [];
  try {
    const pq = query(
      collection(db, 'users', uid, 'playlists'),
      where('ownerId', '==', uid),
      limit(100),
    );
    const pSnap = await getDocs(pq);
    pSnap.forEach((docSnap) => {
      const d = docSnap.data();
      if (typeof d.name === 'string' && Array.isArray(d.trackIds)) {
        playlists.push({
          id: docSnap.id,
          name: d.name,
          description: typeof d.description === 'string' ? d.description : 'Lista personalizada',
          trackIds: d.trackIds.filter((id): id is string => typeof id === 'string'),
          createdAt: Date.now(),
        });
      }
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, playlistsPath);
  }

  const tracksPath = `users/${uid}/libraryTracks`;
  const savedTracks: Track[] = [];
  const favoriteIds: string[] = [];
  try {
    const tq = query(
      collection(db, 'users', uid, 'libraryTracks'),
      where('ownerId', '==', uid),
      limit(300),
    );
    const tSnap = await getDocs(tq);
    tSnap.forEach((docSnap) => {
      const d = docSnap.data();
      if (typeof d.title === 'string' && typeof d.artist === 'string') {
        const albumText = typeof d.album === 'string' ? d.album : d.title;
        const track: Track = {
          id: docSnap.id,
          title: d.title,
          artist: d.artist,
          ...(typeof d.artistBrowseId === 'string' ? { artistBrowseId: d.artistBrowseId } : {}),
          album: albumText,
          genre: normalizeMusicGenre(typeof d.genre === 'string' ? d.genre : undefined, {
            title: d.title,
            artist: d.artist,
            album: albumText,
          }),
          durationSec: typeof d.durationSec === 'number' ? d.durationSec : 180,
          year: typeof d.year === 'number' ? d.year : new Date().getFullYear(),
          ...(typeof d.coverUrl === 'string' ? { coverUrl: d.coverUrl } : {}),
          ...(typeof d.streamUrl === 'string' ? { streamUrl: d.streamUrl } : {}),
          ...(typeof d.ytVideoId === 'string' ? { ytVideoId: d.ytVideoId } : {}),
          sourceType: 'stream',
          streamProvider: (d.streamProvider as Track['streamProvider']) || 'YouTube Music',
          isPreview: false,
          formatLabel: sanitizeFormatLabel(
            typeof d.formatLabel === 'string' ? d.formatLabel : undefined,
          ),
          sampleRateLabel: 'Audio HD · Completa',
        };
        const cleanedTrack = sanitizeCachedStreamTrack(track);
        savedTracks.push(cleanedTrack);
        if (d.isFavorite === true) {
          favoriteIds.push(cleanedTrack.id);
        }
      }
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, tracksPath);
  }

  const listeningEventMap = new Map<string, ListeningEvent>();
  const mergeEvent = (ev: ListeningEvent) => {
    const prev = listeningEventMap.get(ev.id);
    if (!prev || ev.listenedSec > prev.listenedSec) {
      listeningEventMap.set(ev.id, ev);
    }
  };

  // Load only the last 7 days on startup (zero composite index needed, avoids scanning 90 large docs on every boot).
  // Full 90-day history is fetched lazily via loadFullDailyPlayLogs() when opening Stats / Wrapped.
  const nowMs = Date.now();
  const recentDateKeys: string[] = [];
  for (let offset = 0; offset < RECENT_STARTUP_DAYS; offset += 1) {
    recentDateKeys.push(toLocalDateKeyLocal(nowMs - offset * 86_400_000));
  }
  const recentCutoffDateKey = recentDateKeys[recentDateKeys.length - 1];
  const dailyPath = `users/${uid}/dailyPlayLogs`;
  try {
    const snaps = await Promise.all(
      recentDateKeys.map((dk) => getDoc(doc(db, 'users', uid, 'dailyPlayLogs', dk))),
    );
    for (const docSnap of snaps) {
      if (docSnap.exists()) {
        parseDailyPlayLogDoc(docSnap.id, docSnap.data(), mergeEvent);
      }
    }
  } catch (error) {
    console.warn(`No se pudieron cargar dailyPlayLogs recientes en ${dailyPath}:`, error);
  }

  // One-time migration from legacy playEvents into dailyPlayLogs (avoids reading up to 400 old docs on every reload)
  const legacyMigrationKey = `melodix_legacy_play_events_migrated_v1_${uid}`;
  let alreadyMigratedLegacy = false;
  try {
    alreadyMigratedLegacy =
      typeof localStorage !== 'undefined' && localStorage.getItem(legacyMigrationKey) === '1';
  } catch {
    alreadyMigratedLegacy = false;
  }

  if (!alreadyMigratedLegacy) {
    const eventsPath = `users/${uid}/playEvents`;
    try {
      const eq = query(
        collection(db, 'users', uid, 'playEvents'),
        where('ownerId', '==', uid),
        limit(400),
      );
      const eSnap = await getDocs(eq);
      const existingDailyIds = new Map<string, number>();
      for (const [id, ev] of listeningEventMap.entries()) {
        existingDailyIds.set(id, ev.listenedSec);
      }
      const legacyEvents: ListeningEvent[] = [];
      eSnap.forEach((docSnap) => {
        const d = docSnap.data();
        if (typeof d.trackId === 'string' && typeof d.title === 'string' && typeof d.listenedSec === 'number') {
          const ev: ListeningEvent = {
            id: docSnap.id,
            trackId: d.trackId,
            title: d.title,
            artist: typeof d.artist === 'string' ? d.artist : 'Artista',
            album: typeof d.album === 'string' ? d.album : '',
            genre: typeof d.genre === 'string' ? d.genre : 'Streaming',
            ...(typeof d.coverUrl === 'string' ? { coverUrl: d.coverUrl } : {}),
            durationSec: typeof d.durationSec === 'number' ? d.durationSec : 180,
            listenedSec: d.listenedSec,
            dateKey: typeof d.dateKey === 'string' ? d.dateKey : '2026-12-18',
            hour: typeof d.hour === 'number' ? d.hour : 12,
            playedAtMs: typeof d.playedAtMs === 'number' ? d.playedAtMs : Date.now(),
          };
          legacyEvents.push(ev);
          mergeEvent(ev);
        }
      });

      // Only persist events that qualify for dailyPlayLogs (>= 8s) and are missing or longer than existing daily entries
      const eventsToMigrate = legacyEvents.filter(
        (ev) => ev.listenedSec >= 8 && ev.listenedSec > (existingDailyIds.get(ev.id) ?? -1),
      );
      if (eventsToMigrate.length > 0) {
        await syncDailyListeningEvents(uid, eventsToMigrate);
      }

      try {
        if (typeof localStorage !== 'undefined') {
          localStorage.setItem(legacyMigrationKey, '1');
        }
      } catch {
        // Ignore storage write errors
      }
    } catch (error) {
      console.warn(`No se pudieron migrar playEvents en ${eventsPath}:`, error);
    }
  }

  const listeningEvents = Array.from(listeningEventMap.values()).sort(
    (a, b) => b.playedAtMs - a.playedAtMs,
  );

  const followedPath = `users/${uid}/followedArtists`;
  const followedArtists: FollowedArtist[] = [];
  try {
    const fq = query(
      collection(db, 'users', uid, 'followedArtists'),
      where('ownerId', '==', uid),
      limit(200),
    );
    const fSnap = await getDocs(fq);
    fSnap.forEach((docSnap) => {
      const d = docSnap.data();
      if (typeof d.name === 'string' && d.name.trim()) {
        followedArtists.push({
          id: docSnap.id,
          name: d.name.trim(),
          ...(typeof d.browseId === 'string' && d.browseId.trim() ? { browseId: d.browseId.trim() } : {}),
          ...(typeof d.avatarUrl === 'string' && d.avatarUrl.trim() ? { avatarUrl: d.avatarUrl.trim() } : {}),
          ...(typeof d.subtitle === 'string' && d.subtitle.trim() ? { subtitle: d.subtitle.trim() } : {}),
          followedAtMs: typeof d.followedAtMs === 'number' && d.followedAtMs > 0 ? d.followedAtMs : Date.now(),
        });
      }
    });
    followedArtists.sort((a, b) => b.followedAtMs - a.followedAtMs);
  } catch (error) {
    console.warn(`No se pudieron cargar followedArtists en ${followedPath}:`, error);
  }

  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(hydrateKey, String(Date.now()));
    }
  } catch {
    // Ignore storage write errors
  }

  return {
    recentCutoffDateKey,
    preferences,
    playlists,
    favoriteIds,
    savedTracks,
    listeningEvents,
    followedArtists,
  };
}

export async function syncUserPreferences(
  uidRaw: string,
  prefs: {
    volume: number;
    eqPreset: EqPresetId;
    eqGains: [number, number, number, number, number];
    autoOpenLyricsOnPlay: boolean;
    appPreferences?: AppPreferences;
  },
): Promise<void> {
  const uid = safeId(uidRaw);
  const path = `users/${uid}`;
  const payload: Record<string, unknown> = {
    volume: Math.max(0, Math.min(1, prefs.volume)),
    eqPreset: clip(prefs.eqPreset, 24, 'flat'),
    eqGains: [...prefs.eqGains],
    autoOpenLyricsOnPlay: Boolean(prefs.autoOpenLyricsOnPlay),
    updatedAt: serverTimestamp(),
  };
  if (prefs.appPreferences) {
    payload.appPreferences = buildStrictAppPreferencesMap(prefs.appPreferences);
  }
  try {
    await updateDoc(doc(db, 'users', uid), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function syncPlaylistUpsert(uidRaw: string, playlist: Playlist, isNew = false): Promise<void> {
  const uid = safeId(uidRaw);
  const pid = safeId(playlist.id);
  const path = `users/${uid}/playlists/${pid}`;
  const ref = doc(db, 'users', uid, 'playlists', pid);
  const boundedTrackIds = playlist.trackIds
    .slice(0, 500)
    .map((id) => safeId(id, ''))
    .filter((id) => id.length > 0);
  const cleanName = clip(playlist.name.trim() || 'Lista', 100, 'Lista');
  const cleanDesc = clip((playlist.description ?? '').trim() || 'Lista personalizada', 240, 'Lista personalizada');

  const updatePayload = {
    name: cleanName,
    description: cleanDesc,
    trackIds: boundedTrackIds,
    updatedAt: serverTimestamp(),
  };

  try {
    if (isNew) {
      await setDoc(ref, {
        id: pid,
        ownerId: uid,
        ...updatePayload,
        createdAt: serverTimestamp(),
      });
      return;
    }
    try {
      await updateDoc(ref, updatePayload);
    } catch (updateErr) {
      if (isMissingOrPermissionError(updateErr)) {
        await setDoc(ref, {
          id: pid,
          ownerId: uid,
          ...updatePayload,
          createdAt: serverTimestamp(),
        });
        return;
      }
      throw updateErr;
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function syncPlaylistDelete(uidRaw: string, playlistId: string): Promise<void> {
  const uid = safeId(uidRaw);
  const pid = safeId(playlistId);
  const path = `users/${uid}/playlists/${pid}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'playlists', pid));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function syncSavedTrack(
  uidRaw: string,
  track: Track,
  isFavorite: boolean,
): Promise<void> {
  const uid = safeId(uidRaw);
  const tid = safeId(track.id);
  const path = `users/${uid}/libraryTracks/${tid}`;
  const ref = doc(db, 'users', uid, 'libraryTracks', tid);

  const payload: Record<string, unknown> = {
    id: tid,
    ownerId: uid,
    title: clip((track.title || '').trim() || 'Sin título', 240, 'Sin título'),
    artist: clip((track.artist || '').trim() || 'Artista', 200, 'Artista'),
    album: clip((track.album || track.title || 'Álbum').trim(), 200, 'Álbum'),
    genre: clip((track.genre || 'Streaming').trim(), 80, 'Streaming'),
    durationSec: Math.max(0, Math.min(36000, Math.round(Number(track.durationSec) || 180))),
    year: Math.max(1900, Math.min(2100, Math.round(Number(track.year) || new Date().getFullYear()))),
    streamProvider: clip((track.streamProvider || 'YouTube Music').trim(), 40, 'YouTube Music'),
    formatLabel: clip((track.formatLabel || 'Streaming').trim(), 60, 'Streaming'),
    sampleRateLabel: clip((track.sampleRateLabel || 'Completa').trim(), 60, 'Completa'),
    isFavorite: Boolean(isFavorite),
    updatedAt: serverTimestamp(),
  };

  if (track.artistBrowseId?.trim()) payload.artistBrowseId = clip(track.artistBrowseId.trim(), 120);
  if (track.coverUrl?.trim()) payload.coverUrl = clip(track.coverUrl.trim(), 600);
  if (track.streamUrl?.trim()) payload.streamUrl = clip(track.streamUrl.trim(), 800);
  if (track.ytVideoId?.trim()) payload.ytVideoId = clip(track.ytVideoId.trim(), 40);

  try {
    await setDoc(ref, payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

function isMissingOrPermissionError(error: unknown): boolean {
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code?: unknown }).code)
      : '';
  const msg = error instanceof Error ? error.message.toLowerCase() : String(error).toLowerCase();
  return (
    code === 'not-found' ||
    code === 'permission-denied' ||
    msg.includes('no document to update') ||
    msg.includes('missing or insufficient permissions')
  );
}

function buildListeningEventPayload(
  uid: string,
  eid: string,
  event: ListeningEvent,
  clampedSec: number,
): Record<string, unknown> {
  const rawDuration = Number(event.durationSec);
  const safeDuration = Number.isFinite(rawDuration)
    ? Math.max(0, Math.min(36000, Math.round(rawDuration)))
    : 180;
  const rawHour = Number(event.hour);
  const safeHour = Number.isFinite(rawHour)
    ? Math.max(0, Math.min(23, Math.round(rawHour)))
    : new Date().getHours();
  const rawPlayedAtMs = Number(event.playedAtMs);
  const safePlayedAtMs = Number.isFinite(rawPlayedAtMs)
    ? Math.max(1, Math.round(rawPlayedAtMs))
    : Date.now();
  const safeDateKey =
    typeof event.dateKey === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(event.dateKey)
      ? event.dateKey
      : (() => {
          const d = new Date(safePlayedAtMs);
          return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
        })();
  const cleanTrackId = clip(
    typeof event.trackId === 'string' ? event.trackId.trim() : '',
    128,
  ) || 'unknown';
  const cleanTitle = clip(
    typeof event.title === 'string' ? event.title.trim() : '',
    240,
  ) || 'Sin título';
  const cleanArtist = clip(
    typeof event.artist === 'string' ? event.artist.trim() : '',
    200,
  ) || 'Artista';
  const cleanAlbum = clip(typeof event.album === 'string' ? event.album.trim() : '', 200);
  const cleanGenre = clip(
    typeof event.genre === 'string' ? event.genre.trim() : '',
    80,
  ) || 'Streaming';

  const payload: Record<string, unknown> = {
    id: eid,
    ownerId: uid,
    trackId: cleanTrackId,
    title: cleanTitle,
    artist: cleanArtist,
    album: cleanAlbum,
    genre: cleanGenre,
    durationSec: safeDuration,
    listenedSec: clampedSec,
    dateKey: safeDateKey,
    hour: safeHour,
    playedAtMs: safePlayedAtMs,
    playedAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  if (typeof event.coverUrl === 'string' && event.coverUrl.trim().length > 0) {
    payload.coverUrl = clip(event.coverUrl.trim(), 600);
  }
  return payload;
}

export async function syncListeningEvent(
  uidRaw: string,
  event: ListeningEvent,
  mode: boolean | 'create' | 'update' | 'upsert',
): Promise<void> {
  const uid = safeId(uidRaw);
  const eid = safeId(event.id);
  const path = `users/${uid}/playEvents/${eid}`;
  const ref = doc(db, 'users', uid, 'playEvents', eid);
  const rawSec = Number(event.listenedSec);
  const clampedSec = Number.isFinite(rawSec)
    ? Math.max(1, Math.min(7200, Math.round(rawSec)))
    : 1;
  const resolvedMode = mode === true ? 'update' : mode === false ? 'create' : mode;
  let op: OperationType =
    resolvedMode === 'update' ? OperationType.UPDATE : resolvedMode === 'create' ? OperationType.CREATE : OperationType.WRITE;

  try {
    if (resolvedMode === 'upsert') {
      op = OperationType.GET;
      const snap = await getDoc(ref);
      if (!snap.exists()) {
        op = OperationType.CREATE;
        await setDoc(ref, buildListeningEventPayload(uid, eid, event, clampedSec));
      } else {
        const prevSec = typeof snap.data().listenedSec === 'number' ? snap.data().listenedSec : 0;
        if (clampedSec > prevSec) {
          op = OperationType.UPDATE;
          await updateDoc(ref, {
            listenedSec: clampedSec,
            updatedAt: serverTimestamp(),
          });
        }
      }
    } else if (resolvedMode === 'update') {
      try {
        await updateDoc(ref, {
          listenedSec: clampedSec,
          updatedAt: serverTimestamp(),
        });
      } catch (updateErr) {
        if (isMissingOrPermissionError(updateErr)) {
          const snap = await getDoc(ref).catch(() => null);
          if (snap && !snap.exists()) {
            op = OperationType.CREATE;
            await setDoc(ref, buildListeningEventPayload(uid, eid, event, clampedSec));
            return;
          }
        }
        throw updateErr;
      }
    } else {
      try {
        await setDoc(ref, buildListeningEventPayload(uid, eid, event, clampedSec));
      } catch (createErr) {
        if (isMissingOrPermissionError(createErr)) {
          const snap = await getDoc(ref).catch(() => null);
          if (snap?.exists()) {
            const prevSec = typeof snap.data().listenedSec === 'number' ? snap.data().listenedSec : 0;
            if (clampedSec > prevSec) {
              op = OperationType.UPDATE;
              await updateDoc(ref, {
                listenedSec: clampedSec,
                updatedAt: serverTimestamp(),
              });
            }
            return;
          }
        }
        throw createErr;
      }
    }
  } catch (error) {
    handleFirestoreError(error, op, path);
  }
}

const DATE_KEY_REGEX = /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/;

function buildCompactDailyEvent(event: ListeningEvent): Record<string, unknown> {
  const eid = safeId(event.id);
  const rawSec = Number(event.listenedSec);
  const clampedSec = Number.isFinite(rawSec)
    ? Math.max(1, Math.min(7200, Math.round(rawSec)))
    : 1;
  const dateKey = DATE_KEY_REGEX.test(event.dateKey)
    ? event.dateKey
    : new Date(event.playedAtMs || Date.now()).toISOString().slice(0, 10);
  const out: Record<string, unknown> = {
    id: eid,
    trackId: clip(event.trackId, 128, 'trk'),
    title: clip(event.title, 200, 'Sin título'),
    artist: clip(event.artist, 160, 'Artista'),
    album: clip(event.album, 160),
    genre: clip(normalizeMusicGenre(event.genre, { title: event.title, artist: event.artist, album: event.album }), 60, 'Streaming'),
    durationSec: Math.max(0, Math.min(36000, Math.round(Number(event.durationSec) || 180))),
    listenedSec: clampedSec,
    dateKey,
    hour: Math.max(0, Math.min(23, Math.round(Number(event.hour) || 0))),
    playedAtMs: Math.max(0, Math.round(Number(event.playedAtMs) || Date.now())),
  };
  if (typeof event.coverUrl === 'string' && event.coverUrl.trim().length > 0) {
    out.coverUrl = clip(event.coverUrl.trim(), 500);
  }
  return out;
}

/**
 * Persists a batch of listening events grouped into 1 document per day (`users/{uid}/dailyPlayLogs/{dateKey}`).
 * Uses `setDoc(..., { merge: true })` so events from mobile and desktop on the same day safely deep-merge
 * without overwriting each other.
 */
export async function syncDailyListeningEvents(
  uidRaw: string,
  events: ListeningEvent[],
): Promise<string[]> {
  if (!events || events.length === 0) return [];
  const uid = safeId(uidRaw);
  const byDate = new Map<string, Record<string, Record<string, unknown>>>();
  const syncedIds: string[] = [];

  for (const ev of events) {
    if (!ev || typeof ev.listenedSec !== 'number' || ev.listenedSec < 8) continue;
    const compact = buildCompactDailyEvent(ev);
    const dk = String(compact.dateKey);
    if (!DATE_KEY_REGEX.test(dk)) continue;
    let bucket = byDate.get(dk);
    if (!bucket) {
      bucket = {};
      byDate.set(dk, bucket);
    }
    if (Object.keys(bucket).length >= 350) continue;
    const eid = String(compact.id);
    bucket[eid] = compact;
    syncedIds.push(ev.id);
  }

  for (const [dateKey, eventsMap] of byDate.entries()) {
    if (Object.keys(eventsMap).length === 0) continue;
    const path = `users/${uid}/dailyPlayLogs/${dateKey}`;
    const ref = doc(db, 'users', uid, 'dailyPlayLogs', dateKey);
    try {
      await setDoc(
        ref,
        {
          dateKey,
          ownerId: uid,
          events: eventsMap,
          updatedAt: serverTimestamp(),
        },
        { merge: true },
      );
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, path);
    }
  }

  return syncedIds;
}

export async function syncFollowedArtistUpsert(
  uidRaw: string,
  artist: FollowedArtist,
): Promise<void> {
  const uid = safeId(uidRaw);
  const aid = safeId(artist.id, 'art_unknown');
  const path = `users/${uid}/followedArtists/${aid}`;
  const ref = doc(db, 'users', uid, 'followedArtists', aid);
  const cleanName = clip((artist.name || '').trim() || 'Artista', 120, 'Artista');
  const safeMs =
    typeof artist.followedAtMs === 'number' && Number.isFinite(artist.followedAtMs) && artist.followedAtMs > 0
      ? Math.round(artist.followedAtMs)
      : Date.now();

  const optionalFields: Record<string, string> = {};
  if (artist.browseId?.trim()) optionalFields.browseId = clip(artist.browseId.trim(), 120);
  if (artist.avatarUrl?.trim()) optionalFields.avatarUrl = clip(artist.avatarUrl.trim(), 600);
  if (artist.subtitle?.trim()) optionalFields.subtitle = clip(artist.subtitle.trim(), 120);

  const updatePayload = {
    name: cleanName,
    ...optionalFields,
    followedAtMs: safeMs,
    updatedAt: serverTimestamp(),
  };

  let op: OperationType = OperationType.UPDATE;
  try {
    try {
      await updateDoc(ref, updatePayload);
    } catch (updateErr) {
      if (isMissingOrPermissionError(updateErr)) {
        op = OperationType.CREATE;
        await setDoc(ref, {
          id: aid,
          ownerId: uid,
          ...updatePayload,
          createdAt: serverTimestamp(),
        });
        return;
      }
      throw updateErr;
    }
  } catch (error) {
    handleFirestoreError(error, op, path);
  }
}

export async function syncFollowedArtistDelete(
  uidRaw: string,
  artistId: string,
): Promise<void> {
  const uid = safeId(uidRaw);
  const aid = safeId(artistId, 'art_unknown');
  const path = `users/${uid}/followedArtists/${aid}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'followedArtists', aid));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}
