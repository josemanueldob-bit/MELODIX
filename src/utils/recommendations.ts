/*
 * SPDX-License-Identifier: GPL-3.0-or-later
 * Copyright (C) 2026 Colaboradores de MeloDix
 */

import type { HomeFeedData } from '../components/HomeView';
import type {
  DailyMixCard,
  DiscoveryMoodId,
  FollowedArtist,
  ListeningEvent,
  QueueVarietyMode,
  Track,
} from '../types/music';
import {
  DISCOVERY_MOODS,
  getArtistSkipPenalty,
  getTimePeriodLabel,
  getTrackDiscoverySignature,
  getTrackSkipPenalty,
  isTrackDisliked,
  normalizeDiscoveryText,
  resolveActiveMoodByHour,
  type DiscoveryFeedbackState,
} from './discoveryFeedback';
import { normalizeArtistKey } from './followedArtists';

export type RecommendationReason =
  | 'topPlayed'
  | 'followedArtist'
  | 'favorite'
  | 'topArtist'
  | 'topGenre'
  | 'trending'
  | 'mix'
  | 'similar';

export interface RecommendedTrackItem {
  track: Track;
  score: number;
  reason: RecommendationReason;
  playCount: number;
}

interface AffinityProfile {
  favSet: Set<string>;
  playedSignatures: Set<string>;
  playedIds: Set<string>;
  artistScore: Map<string, number>;
  artistDisplayNames: Map<string, string>;
  genreScore: Map<string, number>;
  trackPlays: Map<string, { count: number; seconds: number; lastPlayedMs: number }>;
  followedKeys: string[];
  followedBrowseIds: Set<string>;
  topArtistName: string | null;
  isPersonalized: boolean;
}

function buildAffinityProfile(params: {
  allTracks: Track[];
  favoriteIds: string[];
  listeningEvents: ListeningEvent[];
  followedArtists: FollowedArtist[];
}): AffinityProfile {
  const { allTracks, favoriteIds, listeningEvents, followedArtists } = params;
  const favSet = new Set(favoriteIds);
  const followedKeys = followedArtists
    .map((a) => normalizeArtistKey(a.name))
    .filter((k) => k.length > 0);
  const followedBrowseIds = new Set(
    followedArtists.map((a) => a.browseId).filter((id): id is string => Boolean(id)),
  );

  const artistScore = new Map<string, number>();
  const artistDisplayNames = new Map<string, string>();
  const genreScore = new Map<string, number>();
  const trackPlays = new Map<string, { count: number; seconds: number; lastPlayedMs: number }>();
  const playedSignatures = new Set<string>();
  const playedIds = new Set<string>();

  const nowMs = Date.now();
  const fourteenDaysMs = 14 * 24 * 60 * 60 * 1000;

  for (const ev of listeningEvents) {
    const artistKey = normalizeDiscoveryText(ev.artist || '');
    const genreKey = normalizeDiscoveryText(ev.genre || '');
    const weight = Math.max(1, Math.min(8, ev.listenedSec / 35));
    const recencyBoost = nowMs - ev.playedAtMs <= fourteenDaysMs ? 1.35 : 1;

    if (artistKey) {
      artistScore.set(artistKey, (artistScore.get(artistKey) ?? 0) + weight * recencyBoost);
      if (!artistDisplayNames.has(artistKey) && ev.artist?.trim()) {
        artistDisplayNames.set(artistKey, ev.artist.trim());
      }
    }
    if (genreKey && genreKey !== 'musica') {
      genreScore.set(genreKey, (genreScore.get(genreKey) ?? 0) + weight * 0.7 * recencyBoost);
    }
    if (ev.trackId) {
      playedIds.add(ev.trackId);
      const prev = trackPlays.get(ev.trackId) ?? { count: 0, seconds: 0, lastPlayedMs: 0 };
      trackPlays.set(ev.trackId, {
        count: prev.count + 1,
        seconds: prev.seconds + ev.listenedSec,
        lastPlayedMs: Math.max(prev.lastPlayedMs, ev.playedAtMs),
      });
    }
    const sig = getTrackDiscoverySignature({ artist: ev.artist || '', title: ev.title || '' });
    if (sig !== '::') playedSignatures.add(sig);
  }

  for (const track of allTracks) {
    if (!favSet.has(track.id)) continue;
    playedIds.add(track.id);
    const sig = getTrackDiscoverySignature(track);
    if (sig !== '::') playedSignatures.add(sig);
    const artistKey = normalizeDiscoveryText(track.artist || '');
    const genreKey = normalizeDiscoveryText(track.genre || '');
    if (artistKey) {
      artistScore.set(artistKey, (artistScore.get(artistKey) ?? 0) + 4);
      if (!artistDisplayNames.has(artistKey) && track.artist?.trim()) {
        artistDisplayNames.set(artistKey, track.artist.trim());
      }
    }
    if (genreKey && genreKey !== 'musica') {
      genreScore.set(genreKey, (genreScore.get(genreKey) ?? 0) + 2);
    }
  }

  let topArtistName: string | null = null;
  let bestScore = 0;
  for (const [k, sc] of artistScore.entries()) {
    if (sc > bestScore) {
      bestScore = sc;
      topArtistName = artistDisplayNames.get(k) ?? null;
    }
  }
  if (!topArtistName && followedArtists[0]?.name) {
    topArtistName = followedArtists[0].name;
  }

  const isPersonalized =
    favSet.size > 0 || listeningEvents.length > 0 || followedArtists.length > 0;

  return {
    favSet,
    playedSignatures,
    playedIds,
    artistScore,
    artistDisplayNames,
    genreScore,
    trackPlays,
    followedKeys,
    followedBrowseIds,
    topArtistName,
    isPersonalized,
  };
}

function matchesFollowedArtist(track: Track, profile: AffinityProfile): boolean {
  if (profile.followedKeys.length === 0 && profile.followedBrowseIds.size === 0) return false;
  if (track.artistBrowseId && profile.followedBrowseIds.has(track.artistBrowseId)) return true;
  const normArtist = normalizeArtistKey(track.artist || '');
  const collabNorms = (track.collaborators ?? []).map((c) => normalizeArtistKey(c));
  return profile.followedKeys.some(
    (key) =>
      normArtist === key ||
      normArtist.includes(key) ||
      collabNorms.some((c) => c === key || c.includes(key)),
  );
}

function moodMatchScore(track: Track, mood: Exclude<DiscoveryMoodId, 'auto'>): number {
  const def = DISCOVERY_MOODS.find((m) => m.id === mood);
  if (!def || def.keywords.length === 0) return 0;
  const hay = normalizeDiscoveryText(`${track.genre || ''} ${track.title || ''} ${track.album || ''}`);
  let hits = 0;
  for (const kw of def.keywords) {
    if (hay.includes(normalizeDiscoveryText(kw))) hits += 1;
  }
  return Math.min(24, hits * 10);
}

function dedupeCandidatePool(
  feed: HomeFeedData | null,
  allTracks: Track[],
  discoveryPool: Track[],
  feedback?: DiscoveryFeedbackState | null,
): Array<{ track: Track; chartRank: number; fromFeed: boolean; fromDiscoveryApi: boolean }> {
  const candidateMap = new Map<
    string,
    { track: Track; chartRank: number; fromFeed: boolean; fromDiscoveryApi: boolean }
  >();
  const signatureSet = new Set<string>();

  const register = (
    track: Track | null | undefined,
    chartRank: number,
    fromFeed: boolean,
    fromDiscoveryApi = false,
  ) => {
    if (!track || !track.id || !track.title) return;
    if (isTrackDisliked(track, feedback)) return;
    if (candidateMap.has(track.id)) {
      const existing = candidateMap.get(track.id)!;
      if (chartRank < existing.chartRank) existing.chartRank = chartRank;
      if (fromDiscoveryApi) existing.fromDiscoveryApi = true;
      return;
    }
    const sig = getTrackDiscoverySignature(track);
    if (sig !== '::' && signatureSet.has(sig)) return;
    signatureSet.add(sig);
    candidateMap.set(track.id, { track, chartRank, fromFeed, fromDiscoveryApi });
  };

  discoveryPool.forEach((t, idx) => register(t, idx + 1, false, true));
  if (feed) {
    register(feed.featured, 0, true);
    feed.charts.forEach((t, idx) => register(t, idx + 1, true));
    feed.moreForYou.forEach((t, idx) => register(t, idx + 2, true));
    feed.mixes.forEach((t, idx) => register(t, idx + 6, true));
    feed.forgottenFavorites.forEach((t, idx) => register(t, idx + 10, true));
    feed.audius.forEach((t, idx) => register(t, idx + 14, true));
  }
  allTracks.forEach((t, idx) => register(t, 30 + idx, false));

  return Array.from(candidateMap.values());
}

/**
 * Picks up to `limit` items while enforcing gentle per-artist diversity.
 */
function pickWithArtistDiversity(
  scored: RecommendedTrackItem[],
  limit: number,
  maxPerArtist = 2,
): RecommendedTrackItem[] {
  const picked: RecommendedTrackItem[] = [];
  const artistCounts = new Map<string, number>();

  for (const item of scored) {
    if (picked.length >= limit) break;
    const aKey = normalizeDiscoveryText(item.track.artist || '');
    const used = artistCounts.get(aKey) ?? 0;
    if (aKey && used >= maxPerArtist) continue;
    artistCounts.set(aKey, used + 1);
    picked.push(item);
  }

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
  return picked;
}

/**
 * "Volver a escuchar" — favorites, top-played songs, and trusted tracks you love.
 */
export function buildRecommendedTracks(params: {
  feed: HomeFeedData | null;
  allTracks: Track[];
  favoriteIds: string[];
  listeningEvents: ListeningEvent[];
  followedArtists?: FollowedArtist[];
  feedback?: DiscoveryFeedbackState | null;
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
    feedback = null,
    limit = 6,
  } = params;

  const profile = buildAffinityProfile({ allTracks, favoriteIds, listeningEvents, followedArtists });
  const candidates = dedupeCandidatePool(feed, allTracks, [], feedback);
  const topArtistThreshold = Math.max(3, ...Array.from(profile.artistScore.values()).map((v) => v * 0.45));
  const topGenreThreshold = Math.max(2, ...Array.from(profile.genreScore.values()).map((v) => v * 0.55));

  const scored: RecommendedTrackItem[] = [];
  for (const { track, chartRank, fromFeed } of candidates) {
    const isFav = profile.favSet.has(track.id);
    const isFollowed = matchesFollowedArtist(track, profile);
    const playInfo = profile.trackPlays.get(track.id);
    const playCount = playInfo?.count ?? 0;
    const artistKey = normalizeDiscoveryText(track.artist || '');
    const genreKey = normalizeDiscoveryText(track.genre || '');
    const aAffinity = profile.artistScore.get(artistKey) ?? 0;
    const gAffinity = profile.genreScore.get(genreKey) ?? 0;

    let score = 0;
    if (isFav) score += 42;
    if (isFollowed) score += 32;
    if (playInfo) {
      score += Math.min(55, playInfo.count * 12 + playInfo.seconds / 35);
    }
    score += Math.min(24, aAffinity * 2.1);
    score += Math.min(12, gAffinity * 1.4);
    if (fromFeed) score += Math.max(4, 24 - chartRank);
    if (track.streamUrl || track.ytVideoId) score += 3;

    // Apply skip learning penalty
    score -= getTrackSkipPenalty(track, feedback);
    score -= getArtistSkipPenalty(track.artist, feedback);

    let reason: RecommendationReason = 'mix';
    if (playCount >= 2) reason = 'topPlayed';
    else if (isFollowed) reason = 'followedArtist';
    else if (isFav) reason = 'favorite';
    else if (aAffinity >= topArtistThreshold) reason = 'topArtist';
    else if (gAffinity >= topGenreThreshold) reason = 'topGenre';
    else if (fromFeed && chartRank <= 6) reason = 'trending';

    scored.push({ track, score, reason, playCount });
  }

  scored.sort((a, b) => b.score - a.score);
  return {
    items: pickWithArtistDiversity(scored, limit, 2),
    isPersonalized: profile.isPersonalized,
  };
}

/**
 * "Descubrir nuevo" — strictly excludes already-heard and favorited tracks!
 * Pulls fresh tracks from related artists (`discoveryPool`) + unseen catalog/feed tracks.
 */
export function buildDiscoveryTracks(params: {
  feed: HomeFeedData | null;
  allTracks: Track[];
  discoveryPool: Track[];
  favoriteIds: string[];
  listeningEvents: ListeningEvent[];
  followedArtists?: FollowedArtist[];
  feedback?: DiscoveryFeedbackState | null;
  selectedMood?: DiscoveryMoodId;
  limit?: number;
}): RecommendedTrackItem[] {
  const {
    feed,
    allTracks,
    discoveryPool,
    favoriteIds,
    listeningEvents,
    followedArtists = [],
    feedback = null,
    selectedMood = 'auto',
    limit = 9,
  } = params;

  const profile = buildAffinityProfile({ allTracks, favoriteIds, listeningEvents, followedArtists });
  const activeMood = resolveActiveMoodByHour(new Date().getHours(), selectedMood);
  const candidates = dedupeCandidatePool(feed, allTracks, discoveryPool, feedback);

  const scored: RecommendedTrackItem[] = [];
  for (const { track, chartRank, fromFeed, fromDiscoveryApi } of candidates) {
    // STRICTLY exclude already-heard or favorited songs so this is real discovery
    const sig = getTrackDiscoverySignature(track);
    if (profile.favSet.has(track.id) || profile.playedIds.has(track.id) || profile.playedSignatures.has(sig)) {
      continue;
    }

    const artistKey = normalizeDiscoveryText(track.artist || '');
    const genreKey = normalizeDiscoveryText(track.genre || '');
    const aAffinity = profile.artistScore.get(artistKey) ?? 0;
    const gAffinity = profile.genreScore.get(genreKey) ?? 0;
    const isFollowed = matchesFollowedArtist(track, profile);

    let score = 0;
    if (fromDiscoveryApi) score += 38;
    if (isFollowed) score += 26;
    if (gAffinity > 0) score += Math.min(20, gAffinity * 2.2);
    // Mild affinity boost for artists user likes, but don't crowd out truly new artists
    if (aAffinity > 0) score += Math.min(10, aAffinity * 0.9);
    if (selectedMood !== 'auto') {
      score += moodMatchScore(track, activeMood) * 1.4;
    } else {
      score += moodMatchScore(track, activeMood) * 0.6;
    }
    if (fromFeed) score += Math.max(2, 18 - chartRank * 0.7);
    if (track.coverUrl) score += 4;

    // Respect skip learning strongly for new suggestions
    score -= getTrackSkipPenalty(track, feedback) * 1.5;
    score -= getArtistSkipPenalty(track.artist, feedback) * 1.25;

    let reason: RecommendationReason = 'mix';
    if (fromDiscoveryApi) reason = 'similar';
    else if (isFollowed) reason = 'followedArtist';
    else if (gAffinity > 1) reason = 'topGenre';
    else if (fromFeed && chartRank <= 8) reason = 'trending';

    scored.push({ track, score, reason, playCount: 0 });
  }

  scored.sort((a, b) => b.score - a.score);
  // Stronger artist diversity in Discovery: max 1 song per artist!
  return pickWithArtistDiversity(scored, limit, 1);
}

/**
 * Generates daily rotating mixes tailored to top artist, time of day, and active mood.
 */
export function buildDailyMixes(params: {
  feed: HomeFeedData | null;
  allTracks: Track[];
  discoveryPool: Track[];
  replayItems: RecommendedTrackItem[];
  discoveryItems: RecommendedTrackItem[];
  favoriteIds: string[];
  listeningEvents: ListeningEvent[];
  followedArtists?: FollowedArtist[];
  feedback?: DiscoveryFeedbackState | null;
  selectedMood?: DiscoveryMoodId;
}): DailyMixCard[] {
  const {
    feed,
    allTracks,
    discoveryPool,
    replayItems,
    discoveryItems,
    favoriteIds,
    listeningEvents,
    followedArtists = [],
    feedback = null,
    selectedMood = 'auto',
  } = params;

  const profile = buildAffinityProfile({ allTracks, favoriteIds, listeningEvents, followedArtists });
  const hour = new Date().getHours();
  const timeInfo = getTimePeriodLabel(hour);
  const activeMood = resolveActiveMoodByHour(hour, selectedMood);
  const moodDef = DISCOVERY_MOODS.find((m) => m.id === activeMood) ?? DISCOVERY_MOODS[0];
  const allCandidates = dedupeCandidatePool(feed, allTracks, discoveryPool, feedback).map((c) => c.track);

  // Rotate slightly per calendar day so mixes feel fresh every day
  const daySeed = new Date().toISOString().slice(0, 10);
  const dailyHash = (str: string) => {
    let h = 2166136261;
    const input = `${daySeed}::${str}`;
    for (let i = 0; i < input.length; i += 1) {
      h ^= input.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return (h >>> 0) / 4294967295;
  };

  const mixes: DailyMixCard[] = [];

  // 1. "Descubrimiento de hoy" (purely unseen tracks)
  if (discoveryItems.length >= 2) {
    mixes.push({
      id: `mix-discover-${daySeed}`,
      title: 'Descubrimiento de hoy',
      subtitle: `${discoveryItems.length} temas nuevos según tu gusto`,
      badge: 'Diario',
      gradientClass: 'from-[#5B21B6]/95 via-[#3B0764]/85 to-[#0F0A1C]',
      mood: activeMood,
      tracks: discoveryItems.map((i) => i.track),
    });
  }

  // 2. "Porque escuchas a [Top Artist]"
  if (profile.topArtistName) {
    const topKey = normalizeDiscoveryText(profile.topArtistName);
    const relatedMix = allCandidates
      .map((track) => {
        const isTop = normalizeDiscoveryText(track.artist) === topKey;
        const fromApi = discoveryPool.some((d) => d.id === track.id);
        let sc = (fromApi ? 30 : 0) + (isTop ? 18 : 0) + dailyHash(track.id) * 14;
        sc -= getTrackSkipPenalty(track, feedback);
        sc -= getArtistSkipPenalty(track.artist, feedback);
        return { track, sc };
      })
      .sort((a, b) => b.sc - a.sc)
      .slice(0, 12)
      .map((x) => x.track);
    if (relatedMix.length >= 2) {
      mixes.push({
        id: `mix-artist-${topKey}`,
        title: `Estilo ${profile.topArtistName}`,
        subtitle: 'Artistas parecidos y sus mejores temas',
        badge: 'Para ti',
        gradientClass: 'from-[#1D4ED8]/80 via-[#312E81]/85 to-[#0F0A1C]',
        mood: activeMood,
        tracks: relatedMix,
      });
    }
  }

  // 3. Time-of-day / Selected Mood mix
  const moodTracks = allCandidates
    .map((track) => {
      let sc = moodMatchScore(track, activeMood) + dailyHash(`mood:${track.id}`) * 15;
      sc -= getTrackSkipPenalty(track, feedback);
      sc -= getArtistSkipPenalty(track.artist, feedback);
      return { track, sc };
    })
    .sort((a, b) => b.sc - a.sc)
    .slice(0, 12)
    .map((x) => x.track);

  if (moodTracks.length >= 2) {
    mixes.push({
      id: `mix-mood-${activeMood}-${daySeed}`,
      title: selectedMood === 'auto' ? timeInfo.label : `Modo ${moodDef.label}`,
      subtitle: selectedMood === 'auto' ? timeInfo.subtitle : moodDef.description,
      badge: selectedMood === 'auto' ? 'Momento' : 'Ánimo',
      gradientClass: timeInfo.gradientClass,
      mood: activeMood,
      tracks: moodTracks,
    });
  }

  // 4. "Tus esenciales" (favorites + replay)
  if (replayItems.length >= 2) {
    mixes.push({
      id: `mix-essentials-${daySeed}`,
      title: 'Tus esenciales',
      subtitle: 'Las que nunca fallan cuando das Play',
      badge: 'Favoritos',
      gradientClass: 'from-[#9D174D]/85 via-[#4C1D95]/80 to-[#0F0A1C]',
      mood: activeMood,
      tracks: replayItems.map((i) => i.track),
    });
  }

  return mixes;
}

/**
 * Reorders/blends an upcoming radio pool according to the user's QueueVarietyMode.
 */
export function applyQueueVarietyMode(params: {
  candidates: Track[];
  favoriteTracks: Track[];
  mode: QueueVarietyMode;
  feedback?: DiscoveryFeedbackState | null;
  playedIds?: Set<string>;
}): Track[] {
  const { candidates, favoriteTracks, mode, feedback = null, playedIds = new Set() } = params;
  const clean = (list: Track[]) => list.filter((t) => !isTrackDisliked(t, feedback));
  const freshPool = clean(candidates).filter((t) => !playedIds.has(t.id));
  const favPool = clean(favoriteTracks).filter((t) => !playedIds.has(t.id));

  const shuffle = <T,>(arr: T[]): T[] => {
    const copy = [...arr];
    for (let i = copy.length - 1; i > 0; i -= 1) {
      const j = Math.floor(Math.random() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
  };

  const out: Track[] = [];
  const seen = new Set<string>();
  const push = (t?: Track) => {
    if (!t) return;
    const sig = getTrackDiscoverySignature(t);
    if (seen.has(t.id) || (sig !== '::' && seen.has(sig))) return;
    seen.add(t.id);
    if (sig !== '::') seen.add(sig);
    out.push(t);
  };

  if (mode === 'favorites') {
    for (const t of shuffle(favPool)) push(t);
    for (const t of freshPool) push(t);
    return out;
  }

  if (mode === 'discover') {
    for (const t of freshPool) push(t);
    return out;
  }

  // 'balanced': interleave 2 new discoveries + 1 favorite
  const sf = shuffle(favPool);
  let fi = 0;
  let di = 0;
  while (di < freshPool.length || fi < sf.length) {
    if (di < freshPool.length) push(freshPool[di++]);
    if (di < freshPool.length) push(freshPool[di++]);
    if (fi < sf.length) push(sf[fi++]);
  }
  return out;
}
