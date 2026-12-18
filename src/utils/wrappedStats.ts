/*
 * SPDX-License-Identifier: GPL-3.0-or-later
 * Copyright (C) 2026 Colaboradores de MeloDix
 */

import type { ListeningEvent } from '../types/music';
import { normalizeMusicGenre } from './genre';

export interface WrappedRankedTrack {
  trackId: string;
  title: string;
  artist: string;
  album: string;
  coverUrl?: string;
  plays: number;
  totalSec: number;
  pct: number;
}

export interface WrappedRankedArtist {
  key: string;
  name: string;
  coverUrl?: string;
  plays: number;
  totalSec: number;
  pct: number;
}

export interface WrappedRankedGenre {
  name: string;
  plays: number;
  totalSec: number;
  sharePct: number;
}

export interface WrappedMonthStat {
  monthIndex: number;
  shortLabel: string;
  fullLabel: string;
  totalSec: number;
  plays: number;
}

export interface WrappedSummary {
  year: number;
  availableYears: number[];
  totalSec: number;
  totalMinutes: number;
  totalHours: number;
  totalPlays: number;
  uniqueTracks: number;
  uniqueArtists: number;
  uniqueAlbums: number;
  uniqueGenres: number;
  activeDays: number;
  bestStreakDays: number;
  peakHour: number;
  peakHourLabel: string;
  peakPeriodLabel: string;
  hourTotals: number[];
  monthlyTotals: WrappedMonthStat[];
  topMonthLabel: string;
  topMonthSec: number;
  loyaltyPct: number;
  repeatTrackTitle: string;
  repeatStreakCount: number;
  topTracks: WrappedRankedTrack[];
  topArtists: WrappedRankedArtist[];
  topGenres: WrappedRankedGenre[];
  archetype: {
    title: string;
    subtitle: string;
  };
}

const MONTH_SHORT_ES = [
  'Ene',
  'Feb',
  'Mar',
  'Abr',
  'May',
  'Jun',
  'Jul',
  'Ago',
  'Sep',
  'Oct',
  'Nov',
  'Dic',
];

const MONTH_FULL_ES = [
  'Enero',
  'Febrero',
  'Marzo',
  'Abril',
  'Mayo',
  'Junio',
  'Julio',
  'Agosto',
  'Septiembre',
  'Octubre',
  'Noviembre',
  'Diciembre',
];

export function isWrappedSeasonActive(date = new Date(), isAdmin = false): boolean {
  if (isAdmin) return true;
  return date.getMonth() === 11 && date.getDate() <= 15;
}

export function getActiveWrappedYear(date = new Date()): number {
  return date.getFullYear();
}

export function getDaysUntilWrapped(date = new Date()): number {
  if (isWrappedSeasonActive(date, false)) return 0;
  const year =
    date.getMonth() === 11 && date.getDate() > 15 ? date.getFullYear() + 1 : date.getFullYear();
  const decStart = new Date(year, 11, 1, 0, 0, 0, 0);
  const diffMs = decStart.getTime() - date.getTime();
  return Math.max(1, Math.ceil(diffMs / 86_400_000));
}

export function getAvailableWrappedYears(
  events: ListeningEvent[],
  fallbackYear = getActiveWrappedYear(),
): number[] {
  const years = new Set<number>([fallbackYear]);
  for (const ev of events) {
    if (Number.isFinite(ev.playedAtMs) && ev.playedAtMs > 0) {
      years.add(new Date(ev.playedAtMs).getFullYear());
    }
  }
  return Array.from(years).sort((a, b) => b - a);
}

function computeBestStreak(dateKeys: string[]): number {
  if (dateKeys.length === 0) return 0;
  const sorted = Array.from(new Set(dateKeys)).sort();
  const toDayEpoch = (key: string) =>
    Math.floor(new Date(`${key}T12:00:00Z`).getTime() / 86_400_000);
  let best = 1;
  let run = 1;
  for (let i = 1; i < sorted.length; i += 1) {
    if (toDayEpoch(sorted[i]) - toDayEpoch(sorted[i - 1]) === 1) {
      run += 1;
      if (run > best) best = run;
    } else {
      run = 1;
    }
  }
  return best;
}

function resolvePeakPeriod(hour: number): { hourLabel: string; periodLabel: string } {
  const h = ((hour % 24) + 24) % 24;
  const hourLabel = `${String(h).padStart(2, '0')}:00`;
  if (h >= 6 && h < 12) return { hourLabel, periodLabel: 'Mañanas musicales' };
  if (h >= 12 && h < 18) return { hourLabel, periodLabel: 'Tardes con ritmo' };
  if (h >= 18 && h <= 23) return { hourLabel, periodLabel: 'Sesiones nocturnas' };
  return { hourLabel, periodLabel: 'Madrugadas de música' };
}

function resolveArchetype(params: {
  totalPlays: number;
  uniqueArtists: number;
  loyaltyPct: number;
  repeatStreakCount: number;
  peakHour: number;
}): { title: string; subtitle: string } {
  const { totalPlays, uniqueArtists, loyaltyPct, repeatStreakCount, peakHour } = params;
  if (totalPlays === 0) {
    return {
      title: 'Listo para sonar',
      subtitle: 'Reproduce tus primeras canciones para desbloquear tu perfil sonoro del año.',
    };
  }
  if (repeatStreakCount >= 3) {
    return {
      title: 'En Bucle',
      subtitle: 'Cuando una canción te atrapa, la repites hasta exprimir cada segundo.',
    };
  }
  if (uniqueArtists >= 8 && loyaltyPct < 35) {
    return {
      title: 'Explorador Sonoro',
      subtitle: 'Recorriste decenas de voces y estilos distintos sin quedarte en un solo lugar.',
    };
  }
  if (loyaltyPct >= 45) {
    return {
      title: 'Fan Incondicional',
      subtitle: 'Tus artistas favoritos fueron la banda sonora constante de todo tu año.',
    };
  }
  if (peakHour >= 21 || peakHour < 5) {
    return {
      title: 'Oyente Nocturno',
      subtitle: 'Tus mejores sesiones llegan cuando baja el ruido del día.',
    };
  }
  return {
    title: 'Melómano Equilibrado',
    subtitle: 'Combinaste tus temas de confianza con nuevos descubrimientos en cada sesión.',
  };
}

export function computeWrappedSummary(
  allEvents: ListeningEvent[],
  requestedYear?: number,
): WrappedSummary {
  const currentYear = new Date().getFullYear();
  const availableYears = getAvailableWrappedYears(allEvents, currentYear);
  const year =
    typeof requestedYear === 'number' && availableYears.includes(requestedYear)
      ? requestedYear
      : availableYears[0];

  const scoped = allEvents
    .filter((ev) => new Date(ev.playedAtMs).getFullYear() === year)
    .sort((a, b) => a.playedAtMs - b.playedAtMs);

  let totalSec = 0;
  const hourTotals = new Array<number>(24).fill(0);
  const monthSecs = new Array<number>(12).fill(0);
  const monthPlays = new Array<number>(12).fill(0);
  const dateKeys = new Set<string>();

  const trackMap = new Map<string, Omit<WrappedRankedTrack, 'pct'>>();
  const artistMap = new Map<string, Omit<WrappedRankedArtist, 'pct'>>();
  const albumKeys = new Set<string>();
  const genreMap = new Map<string, { name: string; plays: number; totalSec: number }>();

  let repeatTrackTitle = '—';
  let repeatStreakCount = 0;
  let curTrackKey = '';
  let curTrackRun = 0;

  for (const ev of scoped) {
    const sec = Math.max(1, Math.round(ev.listenedSec));
    totalSec += sec;

    const d = new Date(ev.playedAtMs);
    const hr = Number.isFinite(ev.hour) ? Math.max(0, Math.min(23, Math.round(ev.hour))) : d.getHours();
    hourTotals[hr] += sec;

    const mIdx = d.getMonth();
    monthSecs[mIdx] += sec;
    monthPlays[mIdx] += 1;

    if (ev.dateKey) dateKeys.add(ev.dateKey);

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

    const prevT = trackMap.get(ev.trackId);
    trackMap.set(ev.trackId, {
      trackId: ev.trackId,
      title: ev.title,
      artist: ev.artist,
      album: ev.album || ev.title,
      coverUrl: ev.coverUrl || prevT?.coverUrl,
      plays: (prevT?.plays ?? 0) + 1,
      totalSec: (prevT?.totalSec ?? 0) + sec,
    });

    const aKey = ev.artist.toLowerCase();
    const prevA = artistMap.get(aKey);
    artistMap.set(aKey, {
      key: aKey,
      name: ev.artist,
      coverUrl: ev.coverUrl || prevA?.coverUrl,
      plays: (prevA?.plays ?? 0) + 1,
      totalSec: (prevA?.totalSec ?? 0) + sec,
    });

    albumKeys.add(`${(ev.album || ev.title).toLowerCase()}::${aKey}`);

    const gName = normalizeMusicGenre(ev.genre, {
      title: ev.title,
      artist: ev.artist,
      album: ev.album,
    });
    const gKey = gName.toLowerCase();
    const prevG = genreMap.get(gKey);
    genreMap.set(gKey, {
      name: gName,
      plays: (prevG?.plays ?? 0) + 1,
      totalSec: (prevG?.totalSec ?? 0) + sec,
    });
  }

  const sortedTracks = Array.from(trackMap.values()).sort(
    (a, b) => b.totalSec - a.totalSec || b.plays - a.plays,
  );
  const maxTrackSec = sortedTracks[0]?.totalSec || 1;
  const topTracks: WrappedRankedTrack[] = sortedTracks.slice(0, 5).map((item) => ({
    ...item,
    pct: Math.round((item.totalSec / maxTrackSec) * 100),
  }));

  const sortedArtists = Array.from(artistMap.values()).sort(
    (a, b) => b.totalSec - a.totalSec || b.plays - a.plays,
  );
  const maxArtistSec = sortedArtists[0]?.totalSec || 1;
  const topArtists: WrappedRankedArtist[] = sortedArtists.slice(0, 5).map((item) => ({
    ...item,
    pct: Math.round((item.totalSec / maxArtistSec) * 100),
  }));

  const sortedGenres = Array.from(genreMap.values()).sort(
    (a, b) => b.totalSec - a.totalSec || b.plays - a.plays,
  );
  const totalGenreSec = Math.max(1, totalSec);
  const topGenres: WrappedRankedGenre[] = sortedGenres.slice(0, 5).map((item) => ({
    ...item,
    sharePct: Math.max(1, Math.round((item.totalSec / totalGenreSec) * 100)),
  }));

  let peakHour = 20;
  let peakHourSec = -1;
  hourTotals.forEach((sec, hr) => {
    if (sec > peakHourSec) {
      peakHourSec = sec;
      peakHour = hr;
    }
  });
  const { hourLabel, periodLabel } =
    scoped.length > 0
      ? resolvePeakPeriod(peakHour)
      : { hourLabel: '—', periodLabel: 'Sin datos todavía' };

  let topMonthIndex = new Date().getMonth();
  let topMonthSec = -1;
  const monthlyTotals: WrappedMonthStat[] = MONTH_SHORT_ES.map((shortLabel, idx) => {
    if (monthSecs[idx] > topMonthSec) {
      topMonthSec = monthSecs[idx];
      topMonthIndex = idx;
    }
    return {
      monthIndex: idx,
      shortLabel,
      fullLabel: MONTH_FULL_ES[idx],
      totalSec: monthSecs[idx],
      plays: monthPlays[idx],
    };
  });

  const totalPlays = scoped.length;
  const topArtist = topArtists[0];
  const loyaltyPct =
    topArtist && totalPlays > 0 ? Math.round((topArtist.plays / totalPlays) * 100) : 0;

  return {
    year,
    availableYears,
    totalSec,
    totalMinutes: totalSec > 0 ? Math.max(1, Math.round(totalSec / 60)) : 0,
    totalHours: Number((totalSec / 3600).toFixed(1)),
    totalPlays,
    uniqueTracks: trackMap.size,
    uniqueArtists: artistMap.size,
    uniqueAlbums: albumKeys.size,
    uniqueGenres: genreMap.size,
    activeDays: dateKeys.size,
    bestStreakDays: computeBestStreak(Array.from(dateKeys)),
    peakHour,
    peakHourLabel: hourLabel,
    peakPeriodLabel: periodLabel,
    hourTotals,
    monthlyTotals,
    topMonthLabel: scoped.length > 0 ? MONTH_FULL_ES[topMonthIndex] : '—',
    topMonthSec: Math.max(0, topMonthSec),
    loyaltyPct,
    repeatTrackTitle,
    repeatStreakCount,
    topTracks,
    topArtists,
    topGenres,
    archetype: resolveArchetype({
      totalPlays,
      uniqueArtists: artistMap.size,
      loyaltyPct,
      repeatStreakCount,
      peakHour,
    }),
  };
}
