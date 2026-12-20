/*
 * SPDX-License-Identifier: GPL-3.0-or-later
 * Copyright (C) 2026 Colaboradores de MeloDix
 */

import type { ListeningEvent, Playlist, Track } from '../types/music';

export type SmartPlaylistId = 'most_played' | 'recently_added';

const ADDED_AT_STORAGE_KEY = 'melodix_track_added_at_v1';
const MAX_ADDED_ENTRIES = 500;
const MAX_SMART_TRACKS = 50;

export function loadTrackAddedAtMap(): Record<string, number> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(ADDED_AT_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const out: Record<string, number> = {};
    for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof k === 'string' && typeof v === 'number' && Number.isFinite(v) && v > 0) {
        out[k] = v;
      }
    }
    return out;
  } catch {
    return {};
  }
}

export function recordTrackAddedTimestamps(
  trackIds: string[],
  nowMs = Date.now(),
): Record<string, number> {
  const map = loadTrackAddedAtMap();
  if (trackIds.length === 0) return map;
  let changed = false;
  for (let i = 0; i < trackIds.length; i += 1) {
    const id = trackIds[i];
    if (!id) continue;
    // Slight offset preserves order when importing/adding batches
    map[id] = nowMs + i;
    changed = true;
  }
  if (!changed || typeof window === 'undefined') return map;
  try {
    const sorted = Object.entries(map)
      .sort((a, b) => b[1] - a[1])
      .slice(0, MAX_ADDED_ENTRIES);
    const trimmed = Object.fromEntries(sorted);
    window.localStorage.setItem(ADDED_AT_STORAGE_KEY, JSON.stringify(trimmed));
    return trimmed;
  } catch {
    return map;
  }
}

export interface SmartMostPlayedResult {
  tracks: Track[];
  playCounts: Record<string, number>;
}

/**
 * Builds the dynamic "Más escuchadas" smart playlist from real listening events.
 */
export function buildMostPlayedPlaylist(params: {
  listeningEvents: ListeningEvent[];
  allKnownTracks: Track[];
  limit?: number;
}): SmartMostPlayedResult {
  const { listeningEvents, allKnownTracks, limit = MAX_SMART_TRACKS } = params;
  const knownMap = new Map<string, Track>();
  const normKeyToKnown = new Map<string, Track>();

  for (const t of allKnownTracks) {
    knownMap.set(t.id, t);
    const key = `${t.title.trim().toLowerCase()}::${t.artist.trim().toLowerCase()}`;
    if (!normKeyToKnown.has(key)) normKeyToKnown.set(key, t);
  }

  interface Bucket {
    track: Track;
    plays: number;
    listenedSec: number;
    lastPlayedAtMs: number;
  }

  const buckets = new Map<string, Bucket>();

  for (const ev of listeningEvents) {
    if (!ev || !ev.trackId || !ev.title) continue;
    // Filter out tiny accidental skips (< 8s)
    if (typeof ev.listenedSec === 'number' && ev.listenedSec < 8) continue;

    const normKey = `${ev.title.trim().toLowerCase()}::${(ev.artist || '').trim().toLowerCase()}`;
    const resolved = knownMap.get(ev.trackId) ?? normKeyToKnown.get(normKey);
    const bucketKey = resolved ? resolved.id : normKey;

    const existing = buckets.get(bucketKey);
    if (existing) {
      existing.plays += 1;
      existing.listenedSec += Math.max(0, ev.listenedSec || 0);
      if (ev.playedAtMs > existing.lastPlayedAtMs) {
        existing.lastPlayedAtMs = ev.playedAtMs;
      }
      if (!existing.track.coverUrl && ev.coverUrl) {
        existing.track = { ...existing.track, coverUrl: ev.coverUrl };
      }
      continue;
    }

    const fallbackTrack: Track = resolved ?? {
      id: ev.trackId,
      title: ev.title,
      artist: ev.artist || 'Artista',
      album: ev.album || ev.title,
      genre: ev.genre || 'Streaming',
      durationSec: Number.isFinite(ev.durationSec) && ev.durationSec > 0 ? ev.durationSec : 180,
      year: new Date().getFullYear(),
      coverUrl: ev.coverUrl,
      sourceType: 'stream',
      streamProvider: 'YouTube Music',
      isPreview: false,
      formatLabel: 'Audio HD · Completa',
      sampleRateLabel: 'Streaming · Completa',
    };

    buckets.set(bucketKey, {
      track: fallbackTrack,
      plays: 1,
      listenedSec: Math.max(0, ev.listenedSec || 0),
      lastPlayedAtMs: ev.playedAtMs || 0,
    });
  }

  const sorted = Array.from(buckets.values())
    .sort((a, b) => {
      if (b.plays !== a.plays) return b.plays - a.plays;
      if (Math.abs(b.listenedSec - a.listenedSec) > 10) return b.listenedSec - a.listenedSec;
      return b.lastPlayedAtMs - a.lastPlayedAtMs;
    })
    .slice(0, limit);

  const playCounts: Record<string, number> = {};
  const tracks: Track[] = [];
  for (const item of sorted) {
    tracks.push(item.track);
    playCounts[item.track.id] = item.plays;
  }

  return { tracks, playCounts };
}

/**
 * Builds the dynamic "Añadidas recientemente" smart playlist from favorites, playlists,
 * and saved library tracks, prioritizing explicit added-at timestamps.
 */
export function buildRecentlyAddedPlaylist(params: {
  favoriteIds: string[];
  playlists: Playlist[];
  savedStreamTracks: Track[];
  allKnownTracks: Track[];
  addedAtMap: Record<string, number>;
  limit?: number;
}): Track[] {
  const {
    favoriteIds,
    playlists,
    savedStreamTracks,
    allKnownTracks,
    addedAtMap,
    limit = MAX_SMART_TRACKS,
  } = params;

  const knownMap = new Map<string, Track>();
  for (const t of allKnownTracks) knownMap.set(t.id, t);

  const candidates = new Map<string, { track: Track; sortScore: number }>();

  const register = (trackId: string, fallbackOrderScore: number) => {
    const track = knownMap.get(trackId);
    if (!track) return;
    const explicitTs = addedAtMap[trackId];
    const score = explicitTs && explicitTs > 0 ? explicitTs : fallbackOrderScore;
    const prev = candidates.get(trackId);
    if (!prev || score > prev.sortScore) {
      candidates.set(trackId, { track, sortScore: score });
    }
  };

  // Favorites are appended at the end when toggled on, so higher index = newer
  favoriteIds.forEach((id, idx) => {
    register(id, 300_000 + idx);
  });

  // Tracks inside user playlists (ordered by playlist createdAt + track position)
  for (const pl of playlists) {
    const base = Math.max(0, Math.min(200_000, Math.floor((pl.createdAt || 0) / 10000)));
    pl.trackIds.forEach((id, idx) => {
      register(id, 100_000 + base * 0.001 + idx);
    });
  }

  // savedStreamTracks are prepended when added/imported, so lower index = newer
  savedStreamTracks.forEach((tr, idx) => {
    if (!knownMap.has(tr.id)) knownMap.set(tr.id, tr);
    register(tr.id, 50_000 - idx);
  });

  return Array.from(candidates.values())
    .sort((a, b) => b.sortScore - a.sortScore)
    .slice(0, limit)
    .map((item) => item.track);
}
