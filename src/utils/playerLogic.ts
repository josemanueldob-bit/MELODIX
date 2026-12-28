/*
 * SPDX-License-Identifier: GPL-3.0-or-later
 * Copyright (C) 2026 Colaboradores de Sonata Libre
 */

import type {
  EqPresetId,
  NavView,
  PersistedLibraryState,
  Playlist,
  RepeatMode,
  Track,
} from '../types/music';
import { EQ_PRESETS } from '../data/catalog';
import { sanitizeFollowedArtists } from './followedArtists';
import { getPinnedYouTubeTrack } from './streamMatching';

export function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) {
    return '0:00';
  }
  const whole = Math.floor(seconds);
  const mins = Math.floor(whole / 60);
  const secs = whole % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

export function clampEqGain(gainDb: number): number {
  if (!Number.isFinite(gainDb)) return 0;
  return Math.max(-12, Math.min(12, Math.round(gainDb * 10) / 10));
}

export function getPresetGains(presetId: EqPresetId): [number, number, number, number, number] {
  const found = EQ_PRESETS.find((p) => p.id === presetId);
  return found ? [...found.gains] : [0, 0, 0, 0, 0];
}

export function detectEqPreset(gains: readonly number[]): EqPresetId {
  for (const preset of EQ_PRESETS) {
    if (
      gains.length === preset.gains.length &&
      preset.gains.every((val, idx) => Math.abs(val - gains[idx]) < 0.05)
    ) {
      return preset.id;
    }
  }
  return 'custom';
}

export function getFilteredTracks(params: {
  tracks: Track[];
  view: NavView;
  favoriteIds: string[];
  playlists: Playlist[];
  searchQuery: string;
  selectedGenre: string;
}): Track[] {
  const { tracks, view, favoriteIds, playlists, searchQuery, selectedGenre } = params;
  const favSet = new Set(favoriteIds);

  let scoped: Track[] = tracks;
  if (view.type === 'favorites') {
    scoped = tracks.filter((t) => favSet.has(t.id));
  } else if (view.type === 'playlist') {
    const playlist = playlists.find((p) => p.id === view.playlistId);
    if (!playlist) {
      scoped = [];
    } else {
      const trackMap = new Map(tracks.map((t) => [t.id, t]));
      const seenIds = new Set<string>();
      scoped = [];
      for (const id of playlist.trackIds) {
        if (seenIds.has(id)) continue;
        const found = trackMap.get(id);
        if (found) {
          seenIds.add(id);
          scoped.push(found);
        }
      }
    }
  }

  if (selectedGenre && selectedGenre !== 'Todos') {
    scoped = scoped.filter((t) => t.genre === selectedGenre);
  }

  const q = searchQuery.trim().toLowerCase();
  if (q) {
    scoped = scoped.filter(
      (t) =>
        t.title.toLowerCase().includes(q) ||
        t.artist.toLowerCase().includes(q) ||
        t.album.toLowerCase().includes(q) ||
        t.genre.toLowerCase().includes(q),
    );
  }

  return scoped;
}

export function resolveNextTrackIndex(params: {
  queueLength: number;
  currentIndex: number;
  direction: 'next' | 'prev';
  repeatMode: RepeatMode;
  shuffle: boolean;
  randomFn?: () => number;
  autoAdvance?: boolean;
}): number | null {
  const {
    queueLength,
    currentIndex,
    direction,
    repeatMode,
    shuffle,
    randomFn = Math.random,
    autoAdvance = false,
  } = params;

  if (queueLength <= 0) return null;
  if (queueLength === 1) {
    if (autoAdvance && repeatMode === 'off') return null;
    return 0;
  }

  if (autoAdvance && repeatMode === 'one') {
    return currentIndex >= 0 && currentIndex < queueLength ? currentIndex : 0;
  }

  if (shuffle) {
    const candidates: number[] = [];
    for (let i = 0; i < queueLength; i += 1) {
      if (i !== currentIndex) candidates.push(i);
    }
    const picked = Math.floor(randomFn() * candidates.length);
    return candidates[Math.max(0, Math.min(candidates.length - 1, picked))];
  }

  const safeIndex = currentIndex < 0 ? 0 : currentIndex;

  if (direction === 'next') {
    if (safeIndex + 1 < queueLength) return safeIndex + 1;
    if (repeatMode === 'all' || !autoAdvance) return 0;
    return null;
  }

  // direction === 'prev'
  if (safeIndex - 1 >= 0) return safeIndex - 1;
  return queueLength - 1;
}

export function toggleFavoriteId(favoriteIds: string[], trackId: string): string[] {
  if (favoriteIds.includes(trackId)) {
    return favoriteIds.filter((id) => id !== trackId);
  }
  return [...favoriteIds, trackId];
}

export function createPlaylistRecord(
  name: string,
  description: string,
  nowMs = Date.now(),
): Playlist | null {
  const trimmedName = name.trim();
  if (!trimmedName) return null;
  const slug = trimmedName
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '');
  let nameHash = 2166136261;
  const loweredName = trimmedName.toLowerCase();
  for (let i = 0; i < loweredName.length; i += 1) {
    nameHash ^= loweredName.charCodeAt(i);
    nameHash = Math.imul(nameHash, 16777619);
  }
  return {
    id: `pl-${slug || `u${(nameHash >>> 0).toString(36)}`}-${nowMs.toString(36)}`,
    name: trimmedName,
    description: description.trim() || 'Lista personalizada',
    trackIds: [],
    createdAt: nowMs,
  };
}

export function addTrackToPlaylist(
  playlists: Playlist[],
  playlistId: string,
  trackId: string,
): Playlist[] {
  return playlists.map((pl) => {
    if (pl.id !== playlistId) return pl;
    if (pl.trackIds.includes(trackId)) return pl;
    return { ...pl, trackIds: [...pl.trackIds, trackId] };
  });
}

export function removeTrackFromPlaylist(
  playlists: Playlist[],
  playlistId: string,
  trackId: string,
): Playlist[] {
  return playlists.map((pl) => {
    if (pl.id !== playlistId) return pl;
    return { ...pl, trackIds: pl.trackIds.filter((id) => id !== trackId) };
  });
}

export function reorderTrackInPlaylist(
  playlists: Playlist[],
  playlistId: string,
  fromTrackId: string,
  toTrackId: string,
): Playlist[] {
  if (fromTrackId === toTrackId) return playlists;
  return playlists.map((pl) => {
    if (pl.id !== playlistId) return pl;
    const fromIdx = pl.trackIds.indexOf(fromTrackId);
    const toIdx = pl.trackIds.indexOf(toTrackId);
    if (fromIdx < 0 || toIdx < 0 || fromIdx === toIdx) return pl;
    const nextIds = pl.trackIds.slice();
    const [moved] = nextIds.splice(fromIdx, 1);
    nextIds.splice(toIdx, 0, moved);
    return { ...pl, trackIds: nextIds };
  });
}

export function updatePlaylistDetails(
  playlists: Playlist[],
  playlistId: string,
  patch: { name?: string; description?: string; coverUrl?: string | null },
): Playlist[] {
  return playlists.map((pl) => {
    if (pl.id !== playlistId) return pl;
    const nextName =
      typeof patch.name === 'string' && patch.name.trim()
        ? patch.name.trim().slice(0, 100)
        : pl.name;
    const nextDesc =
      typeof patch.description === 'string'
        ? patch.description.trim().slice(0, 240)
        : pl.description;
    let nextCover = pl.coverUrl;
    if (patch.coverUrl === null || patch.coverUrl === '') {
      nextCover = undefined;
    } else if (typeof patch.coverUrl === 'string') {
      const clean = patch.coverUrl.trim().slice(0, 600);
      nextCover = clean || undefined;
    }
    const updated: Playlist = {
      id: pl.id,
      name: nextName,
      description: nextDesc,
      trackIds: pl.trackIds,
      createdAt: pl.createdAt,
      ...(nextCover ? { coverUrl: nextCover } : {}),
    };
    return updated;
  });
}

export function sanitizePersistedState(
  raw: unknown,
  fallback: PersistedLibraryState,
): PersistedLibraryState {
  if (!raw || typeof raw !== 'object') return fallback;
  const obj = raw as Record<string, unknown>;

  const favoriteIds = Array.isArray(obj.favoriteIds)
    ? obj.favoriteIds.filter((id): id is string => typeof id === 'string')
    : fallback.favoriteIds;

  const playlists = Array.isArray(obj.playlists)
    ? obj.playlists.filter(
        (pl): pl is Playlist =>
          Boolean(pl) &&
          typeof pl === 'object' &&
          typeof (pl as Playlist).id === 'string' &&
          typeof (pl as Playlist).name === 'string' &&
          Array.isArray((pl as Playlist).trackIds),
      )
    : fallback.playlists;

  const volume =
    typeof obj.volume === 'number' && Number.isFinite(obj.volume)
      ? Math.max(0, Math.min(1, obj.volume))
      : fallback.volume;

  const eqGainsRaw = Array.isArray(obj.eqGains) ? obj.eqGains : fallback.eqGains;
  const eqGains: [number, number, number, number, number] = [
    clampEqGain(typeof eqGainsRaw[0] === 'number' ? eqGainsRaw[0] : 0),
    clampEqGain(typeof eqGainsRaw[1] === 'number' ? eqGainsRaw[1] : 0),
    clampEqGain(typeof eqGainsRaw[2] === 'number' ? eqGainsRaw[2] : 0),
    clampEqGain(typeof eqGainsRaw[3] === 'number' ? eqGainsRaw[3] : 0),
    clampEqGain(typeof eqGainsRaw[4] === 'number' ? eqGainsRaw[4] : 0),
  ];

  const eqPreset = detectEqPreset(eqGains);

  const savedStreamTracks = Array.isArray(obj.savedStreamTracks)
    ? obj.savedStreamTracks
        .filter(
          (t): t is Track =>
            Boolean(t) &&
            typeof t === 'object' &&
            typeof (t as Track).id === 'string' &&
            typeof (t as Track).title === 'string' &&
            typeof (t as Track).artist === 'string' &&
            (t as Track).sourceType === 'stream' &&
            (typeof (t as Track).streamUrl === 'string' ||
              typeof (t as Track).ytVideoId === 'string' ||
              typeof (t as Track).canonicalId === 'string'),
        )
        .map(sanitizeCachedStreamTrack)
    : [];

  const followedArtists = sanitizeFollowedArtists(obj.followedArtists);

  return {
    favoriteIds,
    playlists,
    volume,
    eqPreset,
    eqGains,
    savedStreamTracks,
    followedArtists,
  };
}

const KNOWN_BAD_STREAM_SUBSTRINGS = [
  'sc-stream?id=2372639066', // RAI Extended remix mis-matched to Quiero más
  '79f87cfb50fdbe6156af00d4abd7bdf4_320.mp4', // Sierra Norteña "La Pantera" mis-matched to La Pantera videos
  'ff73e57ebcf106c7459cb5625fcfe141_320.mp4', // Unverified JioSaavn upload for LA GRACIOSA
  '6590f02b017420bfa6fc80c033eba485_320.mp4', // Unverified JioSaavn upload for LA GRACIOSA
];

export function sanitizeCachedStreamTrack(track: Track): Track {
  if (track.sourceType !== 'stream') return track;
  const rawStream = track.streamUrl ?? '';
  const hasBadStream = KNOWN_BAD_STREAM_SUBSTRINGS.some((needle) => rawStream.includes(needle));
  const pinned = getPinnedYouTubeTrack(track.title, track.artist);
  const hasSuspiciousShortDur = !Number.isFinite(track.durationSec) || track.durationSec < 45;

  if (pinned) {
    if (
      !rawStream &&
      !hasBadStream &&
      track.ytVideoId === pinned.ytVideoId &&
      !hasSuspiciousShortDur
    ) {
      return track;
    }
    return {
      ...track,
      streamUrl: undefined,
      streamUserAgent: undefined,
      ytVideoId: pinned.ytVideoId,
      altYtVideoIds: pinned.altYtVideoIds,
      durationSec: pinned.durationSec,
      streamProvider: 'YouTube Music',
      formatLabel: 'Audio HD · Completa',
      sampleRateLabel: 'Streaming · Completa',
    };
  }

  if (!hasBadStream) {
    return hasSuspiciousShortDur ? { ...track, durationSec: 180 } : track;
  }

  return {
    ...track,
    streamUrl: undefined,
    streamUserAgent: undefined,
    durationSec: hasSuspiciousShortDur ? 180 : track.durationSec,
    formatLabel: 'Audio HD · Completa',
    sampleRateLabel: 'Streaming · Completa',
  };
}

export function stripFileExtension(fileName: string): string {
  return fileName.replace(/\.[^/.]+$/, '').trim() || 'Pista local';
}

export function getGenresFromTracks(tracks: Track[]): string[] {
  const set = new Set<string>();
  for (const t of tracks) {
    if (t.genre) set.add(t.genre);
  }
  return ['Todos', ...Array.from(set)];
}

export function validateAudioUrl(rawUrl: string): { valid: boolean; normalizedUrl?: string; error?: string } {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return { valid: false, error: 'Introduce una dirección URL de audio.' };
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return { valid: false, error: 'La URL debe empezar por http:// o https://.' };
    }
    return { valid: true, normalizedUrl: parsed.toString() };
  } catch {
    return { valid: false, error: 'El formato de la URL no es válido.' };
  }
}

export function deriveTitleFromUrl(url: string): string {
  try {
    const parsed = new URL(url);
    const segments = parsed.pathname.split('/').filter(Boolean);
    const last = segments[segments.length - 1];
    if (!last) return parsed.hostname;
    const decoded = decodeURIComponent(last);
    return stripFileExtension(decoded) || parsed.hostname;
  } catch {
    return 'Pista remota';
  }
}

