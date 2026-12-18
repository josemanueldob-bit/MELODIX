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
import type { EqPresetId, ListeningEvent, Playlist, Track } from '../types/music';
import { normalizeMusicGenre, sanitizeFormatLabel } from '../utils/genre';
import { OperationType, db, handleFirestoreError } from './firebase';

function safeId(raw: string, fallback = 'item'): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128);
  return cleaned || fallback;
}

function clip(val: string | undefined, max: number, fallback = ''): string {
  return (val ?? fallback).slice(0, max);
}

export interface CloudUserHydration {
  preferences?: {
    volume: number;
    eqPreset: EqPresetId;
    eqGains: [number, number, number, number, number];
    autoOpenLyricsOnPlay: boolean;
  };
  playlists: Playlist[];
  favoriteIds: string[];
  savedTracks: Track[];
  listeningEvents: ListeningEvent[];
}

export async function ensureAndLoadUserCloudData(
  user: User,
  localDefaults: {
    volume: number;
    eqPreset: EqPresetId;
    eqGains: [number, number, number, number, number];
    autoOpenLyricsOnPlay: boolean;
  },
): Promise<CloudUserHydration> {
  const uid = safeId(user.uid);
  const userDocPath = `users/${uid}`;
  const userRef = doc(db, 'users', uid);

  let preferences: CloudUserHydration['preferences'];

  try {
    const snap = await getDoc(userRef);
    if (!snap.exists()) {
      await setDoc(userRef, {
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
      });
    } else {
      const data = snap.data();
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
        savedTracks.push(track);
        if (d.isFavorite === true) {
          favoriteIds.push(track.id);
        }
      }
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, tracksPath);
  }

  const eventsPath = `users/${uid}/playEvents`;
  const listeningEvents: ListeningEvent[] = [];
  try {
    const eq = query(
      collection(db, 'users', uid, 'playEvents'),
      where('ownerId', '==', uid),
      limit(400),
    );
    const eSnap = await getDocs(eq);
    eSnap.forEach((docSnap) => {
      const d = docSnap.data();
      if (typeof d.trackId === 'string' && typeof d.title === 'string' && typeof d.listenedSec === 'number') {
        listeningEvents.push({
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
        });
      }
    });
    listeningEvents.sort((a, b) => b.playedAtMs - a.playedAtMs);
  } catch (error) {
    console.warn(`No se pudieron cargar playEvents en ${eventsPath}:`, error);
  }

  return {
    preferences,
    playlists,
    favoriteIds,
    savedTracks,
    listeningEvents,
  };
}

export async function syncUserPreferences(
  uidRaw: string,
  prefs: {
    volume: number;
    eqPreset: EqPresetId;
    eqGains: [number, number, number, number, number];
    autoOpenLyricsOnPlay: boolean;
  },
): Promise<void> {
  const uid = safeId(uidRaw);
  const path = `users/${uid}`;
  try {
    await updateDoc(doc(db, 'users', uid), {
      volume: Math.max(0, Math.min(1, prefs.volume)),
      eqPreset: clip(prefs.eqPreset, 24, 'flat'),
      eqGains: [...prefs.eqGains],
      autoOpenLyricsOnPlay: Boolean(prefs.autoOpenLyricsOnPlay),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function syncPlaylistUpsert(uidRaw: string, playlist: Playlist, _isNew = false): Promise<void> {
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

  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(ref, {
        id: pid,
        ownerId: uid,
        name: cleanName,
        description: cleanDesc,
        trackIds: boundedTrackIds,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        name: cleanName,
        description: cleanDesc,
        trackIds: boundedTrackIds,
        updatedAt: serverTimestamp(),
      });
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

export async function syncListeningEvent(
  uidRaw: string,
  event: ListeningEvent,
  isUpdate: boolean,
): Promise<void> {
  const uid = safeId(uidRaw);
  const eid = safeId(event.id);
  const path = `users/${uid}/playEvents/${eid}`;
  const ref = doc(db, 'users', uid, 'playEvents', eid);
  const clampedSec = Math.max(1, Math.min(7200, Math.round(event.listenedSec)));

  try {
    if (isUpdate) {
      await updateDoc(ref, {
        listenedSec: clampedSec,
        updatedAt: serverTimestamp(),
      });
    } else {
      const payload: Record<string, unknown> = {
        id: eid,
        ownerId: uid,
        trackId: clip(event.trackId, 128),
        title: clip(event.title || 'Sin título', 240, 'Sin título'),
        artist: clip(event.artist || 'Artista', 200, 'Artista'),
        album: clip(event.album || '', 200),
        genre: clip(event.genre || 'Streaming', 80, 'Streaming'),
        durationSec: Math.max(0, Math.min(36000, Math.round(event.durationSec || 180))),
        listenedSec: clampedSec,
        dateKey: /^\d{4}-\d{2}-\d{2}$/.test(event.dateKey) ? event.dateKey : '2026-12-18',
        hour: Math.max(0, Math.min(23, Math.round(event.hour))),
        playedAtMs: Math.max(1, Math.round(event.playedAtMs)),
        playedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      if (event.coverUrl) payload.coverUrl = clip(event.coverUrl, 600);
      await setDoc(ref, payload);
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}
