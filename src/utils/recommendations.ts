/*
 * SPDX-License-Identifier: GPL-3.0-or-later
 * Copyright (C) 2026 Colaboradores de MeloDix
 */

import type { HomeFeedData } from '../components/HomeView';
import type { FollowedArtist, ListeningEvent, Track } from '../types/music';
import { normalizeArtistKey } from './followedArtists';

export type RecommendationReason =
  | 'topPlayed'
  | 'followedArtist'
  | 'favorite'
  | 'topArtist'
  | 'topGenre'
  | 'trending'
  | 'mix';

export interface RecommendedTrackItem {
  track: Track;
  score: number;
  reason: RecommendationReason;
  playCount: number;
}

function normalizeKey(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export function buildRecommendedTracks(params: {
  feed: HomeFeedData | null;
  allTracks: Track[];
  favoriteIds: string[];
  listeningEvents: ListeningEvent[];
  followedArtists?: FollowedArtist[];
  limit?: number;
}): {
  items: RecommendedTrackItem[];
  isPersonalized: boolean;
} {
  const {
    feed,
    allTracks,
    favoriteIds,
    listeningEvents,
    followedArtists = [],
    limit = 6,
  } = params;
  const favSet = new Set(favoriteIds);
  const followedKeys = followedArtists
    .map((a) => normalizeArtistKey(a.name))
    .filter((k) => k.length > 0);
  const followedBrowseIds = new Set(
    followedArtists.map((a) => a.browseId).filter((id): id is string => Boolean(id)),
  );
  const matchesFollowedArtist = (track: Track): boolean => {
    if (followedKeys.length === 0 && followedBrowseIds.size === 0) return false;
    if (track.artistBrowseId && followedBrowseIds.has(track.artistBrowseId)) return true;
    const normArtist = normalizeArtistKey(track.artist || '');
    const collabNorms = (track.collaborators ?? []).map((c) => normalizeArtistKey(c));
    return followedKeys.some(
      (key) =>
        normArtist === key ||
        normArtist.includes(key) ||
        collabNorms.some((c) => c === key || c.includes(key)),
    );
  };

  const artistScore = new Map<string, number>();
  const genreScore = new Map<string, number>();
  const trackPlays = new Map<string, { count: number; seconds: number; lastPlayedMs: number }>();

  const nowMs = Date.now();
  const fourteenDaysMs = 14 * 24 * 60 * 60 * 1000;

  for (const ev of listeningEvents) {
    const artistKey = normalizeKey(ev.artist || '');
    const genreKey = normalizeKey(ev.genre || '');
    const weight = Math.max(1, Math.min(8, ev.listenedSec / 35));
    const recencyBoost = nowMs - ev.playedAtMs <= fourteenDaysMs ? 1.35 : 1;

    if (artistKey) {
      artistScore.set(artistKey, (artistScore.get(artistKey) ?? 0) + weight * recencyBoost);
    }
    if (genreKey && genreKey !== 'musica') {
      genreScore.set(genreKey, (genreScore.get(genreKey) ?? 0) + weight * 0.7 * recencyBoost);
    }
    if (ev.trackId) {
      const prev = trackPlays.get(ev.trackId) ?? { count: 0, seconds: 0, lastPlayedMs: 0 };
      trackPlays.set(ev.trackId, {
        count: prev.count + 1,
        seconds: prev.seconds + ev.listenedSec,
        lastPlayedMs: Math.max(prev.lastPlayedMs, ev.playedAtMs),
      });
    }
  }

  // Also infer artist/genre affinity from user's favorited tracks
  for (const track of allTracks) {
    if (!favSet.has(track.id)) continue;
    const artistKey = normalizeKey(track.artist || '');
    const genreKey = normalizeKey(track.genre || '');
    if (artistKey) {
      artistScore.set(artistKey, (artistScore.get(artistKey) ?? 0) + 4);
    }
    if (genreKey && genreKey !== 'musica') {
      genreScore.set(genreKey, (genreScore.get(genreKey) ?? 0) + 2);
    }
  }

  const isPersonalized =
    favSet.size > 0 || listeningEvents.length > 0 || followedArtists.length > 0;

  // Build deduplicated candidate pool prioritizing favorites, listening matches, charts, mixes, moreForYou
  const candidateMap = new Map<string, { track: Track; chartRank: number; fromFeed: boolean }>();
  const signatureSet = new Set<string>();

  const registerCandidate = (track: Track | null | undefined, chartRank: number, fromFeed: boolean) => {
    if (!track || !track.id || !track.title) return;
    if (candidateMap.has(track.id)) {
      const existing = candidateMap.get(track.id)!;
      if (chartRank < existing.chartRank) existing.chartRank = chartRank;
      return;
    }
    const sig = `${normalizeKey(track.artist)}::${normalizeKey(track.title)}`;
    if (sig !== '::' && signatureSet.has(sig)) return;
    signatureSet.add(sig);
    candidateMap.set(track.id, { track, chartRank, fromFeed });
  };

  if (feed) {
    registerCandidate(feed.featured, 0, true);
    feed.charts.forEach((t, idx) => registerCandidate(t, idx + 1, true));
    feed.moreForYou.forEach((t, idx) => registerCandidate(t, idx + 2, true));
    feed.mixes.forEach((t, idx) => registerCandidate(t, idx + 6, true));
    feed.forgottenFavorites.forEach((t, idx) => registerCandidate(t, idx + 10, true));
    feed.audius.forEach((t, idx) => registerCandidate(t, idx + 14, true));
  }
  allTracks.forEach((t, idx) => registerCandidate(t, 30 + idx, false));

  const topArtistThreshold = Math.max(3, ...Array.from(artistScore.values()).map((v) => v * 0.45));
  const topGenreThreshold = Math.max(2, ...Array.from(genreScore.values()).map((v) => v * 0.55));

  const scored: RecommendedTrackItem[] = [];
  for (const { track, chartRank, fromFeed } of candidateMap.values()) {
    const isFav = favSet.has(track.id);
    const isFollowed = matchesFollowedArtist(track);
    const playInfo = trackPlays.get(track.id);
    const playCount = playInfo?.count ?? 0;
    const artistKey = normalizeKey(track.artist || '');
    const genreKey = normalizeKey(track.genre || '');
    const aAffinity = artistScore.get(artistKey) ?? 0;
    const gAffinity = genreScore.get(genreKey) ?? 0;

    let score = 0;
    if (isFav) score += 42;
    if (isFollowed) score += 38;
    if (playInfo) {
      score += Math.min(55, playInfo.count * 12 + playInfo.seconds / 35);
    }
    score += Math.min(28, aAffinity * 2.4);
    score += Math.min(14, gAffinity * 1.6);
    if (fromFeed) {
      score += Math.max(4, 24 - chartRank);
    }
    if (track.streamUrl || track.ytVideoId) {
      score += 3;
    }

    let reason: RecommendationReason = 'mix';
    if (playCount >= 2) {
      reason = 'topPlayed';
    } else if (isFollowed) {
      reason = 'followedArtist';
    } else if (isFav) {
      reason = 'favorite';
    } else if (aAffinity >= topArtistThreshold) {
      reason = 'topArtist';
    } else if (gAffinity >= topGenreThreshold) {
      reason = 'topGenre';
    } else if (fromFeed && chartRank <= 6) {
      reason = 'trending';
    }

    scored.push({ track, score, reason, playCount });
  }

  scored.sort((a, b) => b.score - a.score);

  // Enforce gentle artist diversity (max 2 per artist, up to 3 if followed) for a richer mix
  const picked: RecommendedTrackItem[] = [];
  const artistCounts = new Map<string, number>();
  for (const item of scored) {
    if (picked.length >= limit) break;
    const aKey = normalizeKey(item.track.artist || '');
    const used = artistCounts.get(aKey) ?? 0;
    const maxForArtist = matchesFollowedArtist(item.track) ? 3 : 2;
    if (aKey && used >= maxForArtist) continue;
    artistCounts.set(aKey, used + 1);
    picked.push(item);
  }

  // If diversity filter left slots open, fill from remaining top-scored items
  if (picked.length < limit) {
    const pickedIds = new Set(picked.map((p) => p.track.id));
    for (const item of scored) {
      if (picked.length >= limit) break;
      if (!pickedIds.has(item.track.id)) {
        picked.push(item);
        pickedIds.add(item.track.id);
      }
    }
  }

  return { items: picked, isPersonalized };
}
