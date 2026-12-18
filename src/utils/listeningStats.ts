/*
 * SPDX-License-Identifier: GPL-3.0-or-later
 * Copyright (C) 2026 Colaboradores de MeloDix
 */

import type { ListeningEvent, StatsRange } from '../types/music';
import { normalizeMusicGenre } from './genre';

export interface RankedMetricItem {
  key: string;
  label: string;
  sublabel?: string;
  coverUrl?: string;
  plays: number;
  totalSec: number;
  pct: number;
}

export interface ActivityBucket {
  key: string;
  label: string;
  fullLabel: string;
  totalSec: number;
  plays: number;
}

export interface ListeningStatsSummary {
  range: StatsRange;
  totalSec: number;
  totalPlays: number;
  uniqueTracks: number;
  uniqueArtists: number;
  uniqueAlbums: number;
  dailyAvgSec: number;
  activeDays: number;
  windowDays: number;
  currentStreakDays: number;
  bestStreakDays: number;
  sessionCount: number;
  avgSessionSec: number;
  longestSessionSec: number;
  peakHourLabel: string;
  peakPeriodLabel: string;
  loyaltyPct: number;
  topArtistName: string;
  repeatTrackTitle: string;
  repeatStreakCount: number;
  sinceLabel: string;
  avgBucketSec: number;
  avgBucketPlays: number;
  activityBuckets: ActivityBucket[];
  topTracks: RankedMetricItem[];
  topArtists: RankedMetricItem[];
  topAlbums: RankedMetricItem[];
  topGenres: RankedMetricItem[];
  recentHistory: ListeningEvent[];
}

export function toLocalDateKey(ms: number): string {
  const d = new Date(ms);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function formatHumanTimeSpan(totalSec: number): string {
  if (!Number.isFinite(totalSec) || totalSec <= 0) return '0m';
  const rounded = Math.round(totalSec);
  if (rounded < 60) return `${rounded}s`;
  const totalMins = Math.floor(rounded / 60);
  const hours = Math.floor(totalMins / 60);
  const mins = totalMins % 60;
  if (hours === 0) return `${mins}m`;
  if (mins === 0) return `${hours}h`;
  return `${hours}h ${mins}m`;
}

function getRangeWindowDays(range: StatsRange, nowMs: number, events: ListeningEvent[]): number {
  if (range === 'today') return 1;
  if (range === '7d') return 7;
  if (range === '30d') return 30;
  if (range === '90d') return 90;
  if (range === '12m') return 365;
  if (events.length === 0) return 1;
  const earliest = events.reduce((min, ev) => Math.min(min, ev.playedAtMs), nowMs);
  return Math.max(1, Math.ceil((nowMs - earliest) / 86_400_000));
}

function filterEventsByRange(events: ListeningEvent[], range: StatsRange, nowMs: number): ListeningEvent[] {
  if (range === 'all') return events;
  if (range === 'today') {
    const todayKey = toLocalDateKey(nowMs);
    return events.filter((e) => e.dateKey === todayKey);
  }
  const daysMap: Record<Exclude<StatsRange, 'today' | 'all'>, number> = {
    '7d': 7,
    '30d': 30,
    '90d': 90,
    '12m': 365,
  };
  const cutoff = nowMs - daysMap[range] * 86_400_000;
  return events.filter((e) => e.playedAtMs >= cutoff);
}

function computeStreaks(dateKeys: string[], todayKey: string): { current: number; best: number } {
  if (dateKeys.length === 0) return { current: 0, best: 0 };
  const sorted = Array.from(new Set(dateKeys)).sort();
  let best = 1;
  let run = 1;

  const toDayEpoch = (key: string) => Math.floor(new Date(`${key}T12:00:00Z`).getTime() / 86_400_000);

  for (let i = 1; i < sorted.length; i += 1) {
    if (toDayEpoch(sorted[i]) - toDayEpoch(sorted[i - 1]) === 1) {
      run += 1;
      if (run > best) best = run;
    } else {
      run = 1;
    }
  }

  const todayEpoch = toDayEpoch(todayKey);
  const lastEpoch = toDayEpoch(sorted[sorted.length - 1]);
  let current = 0;
  if (todayEpoch - lastEpoch <= 1) {
    current = 1;
    for (let i = sorted.length - 2; i >= 0; i -= 1) {
      if (toDayEpoch(sorted[i + 1]) - toDayEpoch(sorted[i]) === 1) {
        current += 1;
      } else {
        break;
      }
    }
  }

  return { current, best };
}

function computeSessions(sortedAsc: ListeningEvent[]): {
  count: number;
  avgSec: number;
  longestSec: number;
} {
  if (sortedAsc.length === 0) return { count: 0, avgSec: 0, longestSec: 0 };
  const GAP_MS = 30 * 60 * 1000;
  const sessionDurations: number[] = [];
  let currentSec = sortedAsc[0].listenedSec;

  for (let i = 1; i < sortedAsc.length; i += 1) {
    const gap = sortedAsc[i].playedAtMs - sortedAsc[i - 1].playedAtMs;
    if (gap <= GAP_MS) {
      currentSec += sortedAsc[i].listenedSec;
    } else {
      sessionDurations.push(currentSec);
      currentSec = sortedAsc[i].listenedSec;
    }
  }
  sessionDurations.push(currentSec);

  const sum = sessionDurations.reduce((a, b) => a + b, 0);
  const longest = sessionDurations.reduce((a, b) => Math.max(a, b), 0);
  return {
    count: sessionDurations.length,
    avgSec: Math.round(sum / sessionDurations.length),
    longestSec: longest,
  };
}

function formatHourRangeLabel(hour: number): { hourLabel: string; periodLabel: string } {
  const h = ((hour % 24) + 24) % 24;
  const hourLabel = `${String(h).padStart(2, '0')}:00`;
  let periodLabel = 'Oyente de madrugada';
  if (h >= 6 && h < 12) periodLabel = 'Oyente de mañana';
  else if (h >= 12 && h < 18) periodLabel = 'Oyente de tarde';
  else if (h >= 18 && h <= 23) periodLabel = 'Oyente nocturno';
  return { hourLabel, periodLabel };
}

export function computeListeningStats(
  allEvents: ListeningEvent[],
  range: StatsRange,
  nowMs = Date.now(),
): ListeningStatsSummary {
  const scoped = filterEventsByRange(allEvents, range, nowMs);
  const sortedAsc = [...scoped].sort((a, b) => a.playedAtMs - b.playedAtMs);
  const sortedDesc = [...sortedAsc].reverse();

  let totalSec = 0;
  const trackMap = new Map<string, RankedMetricItem>();
  const artistMap = new Map<string, RankedMetricItem>();
  const albumMap = new Map<string, RankedMetricItem>();
  const genreMap = new Map<string, RankedMetricItem>();
  const activeDayMap = new Map<string, { sec: number; plays: number }>();
  const hourTotals = new Array<number>(24).fill(0);

  let repeatTrackTitle = '—';
  let repeatStreakCount = 0;
  let curTrackKey = '';
  let curTrackRun = 0;

  for (const ev of sortedAsc) {
    const sec = Math.max(1, Math.round(ev.listenedSec));
    totalSec += sec;
    const hr = Math.max(0, Math.min(23, Math.round(ev.hour)));
    hourTotals[hr] += sec;

    const prevDay = activeDayMap.get(ev.dateKey) ?? { sec: 0, plays: 0 };
    activeDayMap.set(ev.dateKey, { sec: prevDay.sec + sec, plays: prevDay.plays + 1 });

    // Consecutive track streak
    const tNorm = `${ev.title.toLowerCase()}::${ev.artist.toLowerCase()}`;
    if (tNorm === curTrackKey) {
      curTrackRun += 1;
    } else {
      curTrackKey = tNorm;
      curTrackRun = 1;
    }
    if (curTrackRun > repeatStreakCount) {
      repeatStreakCount = curTrackRun;
      repeatTrackTitle = ev.title;
    }

    // Track aggregation
    const prevT = trackMap.get(ev.trackId);
    trackMap.set(ev.trackId, {
      key: ev.trackId,
      label: ev.title,
      sublabel: ev.artist,
      coverUrl: ev.coverUrl || prevT?.coverUrl,
      plays: (prevT?.plays ?? 0) + 1,
      totalSec: (prevT?.totalSec ?? 0) + sec,
      pct: 0,
    });

    // Artist aggregation
    const aKey = ev.artist.toLowerCase();
    const prevA = artistMap.get(aKey);
    artistMap.set(aKey, {
      key: aKey,
      label: ev.artist,
      coverUrl: ev.coverUrl || prevA?.coverUrl,
      plays: (prevA?.plays ?? 0) + 1,
      totalSec: (prevA?.totalSec ?? 0) + sec,
      pct: 0,
    });

    // Album aggregation
    const alKey = `${ev.album.toLowerCase()}::${aKey}`;
    const prevAl = albumMap.get(alKey);
    albumMap.set(alKey, {
      key: alKey,
      label: ev.album || ev.title,
      sublabel: ev.artist,
      coverUrl: ev.coverUrl || prevAl?.coverUrl,
      plays: (prevAl?.plays ?? 0) + 1,
      totalSec: (prevAl?.totalSec ?? 0) + sec,
      pct: 0,
    });

    // Genre aggregation
    const gName = normalizeMusicGenre(ev.genre, {
      title: ev.title,
      artist: ev.artist,
      album: ev.album,
    });
    const gKey = gName.toLowerCase();
    const prevG = genreMap.get(gKey);
    genreMap.set(gKey, {
      key: gKey,
      label: gName,
      plays: (prevG?.plays ?? 0) + 1,
      totalSec: (prevG?.totalSec ?? 0) + sec,
      pct: 0,
    });
  }

  const finalizeList = (map: Map<string, RankedMetricItem>, maxItems = 25): RankedMetricItem[] => {
    const arr = Array.from(map.values()).sort((a, b) => b.totalSec - a.totalSec || b.plays - a.plays);
    const maxSec = arr[0]?.totalSec || 1;
    return arr.slice(0, maxItems).map((item) => ({
      ...item,
      pct: Math.round((item.totalSec / maxSec) * 100),
    }));
  };

  const topTracks = finalizeList(trackMap);
  const topArtists = finalizeList(artistMap);
  const topAlbums = finalizeList(albumMap);
  const topGenres = finalizeList(genreMap);

  const totalPlays = scoped.length;
  const activeDays = activeDayMap.size;
  const windowDays = getRangeWindowDays(range, nowMs, scoped);
  const dailyAvgSec = activeDays > 0 ? Math.round(totalSec / activeDays) : 0;
  const streaks = computeStreaks(Array.from(activeDayMap.keys()), toLocalDateKey(nowMs));
  const sessions = computeSessions(sortedAsc);

  let peakHour = 18;
  let peakHourSec = -1;
  hourTotals.forEach((sec, hr) => {
    if (sec > peakHourSec) {
      peakHourSec = sec;
      peakHour = hr;
    }
  });
  const { hourLabel, periodLabel } =
    totalPlays > 0
      ? formatHourRangeLabel(peakHour)
      : { hourLabel: '—', periodLabel: 'Empieza a escuchar para calcularlo' };

  const topArtist = topArtists[0];
  const loyaltyPct =
    topArtist && totalPlays > 0 ? Math.round((topArtist.plays / totalPlays) * 100) : 0;

  // Build activity buckets (24h for 'today', up to 30 daily bars for multi-day ranges)
  const activityBuckets: ActivityBucket[] = [];
  if (range === 'today') {
    const hourCounts = new Array<number>(24).fill(0);
    const hourSecs = new Array<number>(24).fill(0);
    for (const ev of sortedAsc) {
      const hr = Math.max(0, Math.min(23, Math.round(ev.hour)));
      hourCounts[hr] += 1;
      hourSecs[hr] += ev.listenedSec;
    }
    for (let h = 0; h < 24; h += 1) {
      activityBuckets.push({
        key: `h-${h}`,
        label: h % 3 === 0 ? `${String(h).padStart(2, '0')}h` : '',
        fullLabel: `${String(h).padStart(2, '0')}:00 – ${String(h).padStart(2, '0')}:59`,
        totalSec: hourSecs[h],
        plays: hourCounts[h],
      });
    }
  } else {
    const barDays = range === '7d' ? 7 : 30;
    for (let offset = barDays - 1; offset >= 0; offset -= 1) {
      const dayMs = nowMs - offset * 86_400_000;
      const key = toLocalDateKey(dayMs);
      const dayObj = activeDayMap.get(key) ?? { sec: 0, plays: 0 };
      const d = new Date(dayMs);
      const dayNum = String(d.getDate());
      const fullLabel = new Intl.DateTimeFormat('es-ES', {
        weekday: 'short',
        day: 'numeric',
        month: 'short',
      }).format(d);
      activityBuckets.push({
        key,
        label: barDays <= 7 || offset % 3 === 0 || offset === 0 ? dayNum : '',
        fullLabel,
        totalSec: dayObj.sec,
        plays: dayObj.plays,
      });
    }
  }

  const nonZeroBuckets = activityBuckets.filter((b) => b.totalSec > 0);
  const avgBucketSec =
    nonZeroBuckets.length > 0
      ? Math.round(nonZeroBuckets.reduce((s, b) => s + b.totalSec, 0) / nonZeroBuckets.length)
      : 0;
  const avgBucketPlays =
    nonZeroBuckets.length > 0
      ? Math.round(nonZeroBuckets.reduce((s, b) => s + b.plays, 0) / nonZeroBuckets.length)
      : 0;

  const firstDateLabel =
    sortedAsc.length > 0
      ? new Intl.DateTimeFormat('es-ES', {
          day: 'numeric',
          month: 'short',
          year: 'numeric',
        }).format(new Date(sortedAsc[0].playedAtMs))
      : '';

  return {
    range,
    totalSec,
    totalPlays,
    uniqueTracks: trackMap.size,
    uniqueArtists: artistMap.size,
    uniqueAlbums: albumMap.size,
    dailyAvgSec,
    activeDays,
    windowDays,
    currentStreakDays: streaks.current,
    bestStreakDays: streaks.best,
    sessionCount: sessions.count,
    avgSessionSec: sessions.avgSec,
    longestSessionSec: sessions.longestSec,
    peakHourLabel: hourLabel,
    peakPeriodLabel: periodLabel,
    loyaltyPct,
    topArtistName: topArtist?.label || '—',
    repeatTrackTitle,
    repeatStreakCount,
    sinceLabel:
      totalPlays > 0
        ? `${totalPlays} ${totalPlays === 1 ? 'reproducción' : 'reproducciones'} desde ${firstDateLabel}`
        : 'Reproduce música para registrar tu tiempo de escucha',
    avgBucketSec,
    avgBucketPlays,
    activityBuckets,
    topTracks,
    topArtists,
    topAlbums,
    topGenres,
    recentHistory: sortedDesc.slice(0, 60),
  };
}
