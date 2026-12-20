/*
 * SPDX-License-Identifier: GPL-3.0-or-later
 * Copyright (C) 2026 Colaboradores de MeloDix
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Award,
  BarChart2,
  Clock,
  Compass,
  Disc3,
  Flame,
  Gauge,
  Headphones,
  Heart,
  History,
  Mic2,
  Play,
  Repeat,
  Sparkles,
  Tag,
  UserCheck,
} from 'lucide-react';
import type { ListeningEvent, StatsRange } from '../types/music';
import { normalizeMusicGenre } from '../utils/genre';
import { computeListeningStats, formatHumanTimeSpan } from '../utils/listeningStats';
import { getActiveWrappedYear, isWrappedSeasonActive } from '../utils/wrappedStats';

const FALLBACK_ART = '/pwa-512x512.png';

type StatsSubTab = 'overview' | 'tracks' | 'artists' | 'albums' | 'genres' | 'history';

const RANGE_OPTIONS: Array<{ id: StatsRange; label: string }> = [
  { id: 'today', label: 'Hoy' },
  { id: '7d', label: '7 Días' },
  { id: '30d', label: '30 Días' },
  { id: '90d', label: '90 Días' },
  { id: '12m', label: '12 Meses' },
  { id: 'all', label: 'Todo' },
];

const SUB_TABS: Array<{ id: StatsSubTab; label: string; icon: typeof BarChart2 }> = [
  { id: 'overview', label: 'Resumen', icon: BarChart2 },
  { id: 'tracks', label: 'Top Canciones', icon: Mic2 },
  { id: 'artists', label: 'Top Artistas', icon: UserCheck },
  { id: 'albums', label: 'Top Álbumes', icon: Disc3 },
  { id: 'genres', label: 'Géneros', icon: Tag },
  { id: 'history', label: 'Historial', icon: History },
];

interface StatsViewProps {
  events: ListeningEvent[];
  isSignedIn: boolean;
  isAdmin?: boolean;
  onOpenAuth: () => void;
  onOpenArtist?: (artistName: string) => void;
  onPlayTrackFromTitle?: (query: string) => void;
  onOpenWrapped?: () => void;
}

export function StatsView({
  events,
  isSignedIn,
  isAdmin = false,
  onOpenAuth,
  onOpenArtist,
  onPlayTrackFromTitle,
  onOpenWrapped,
}: StatsViewProps) {
  const [range, setRange] = useState<StatsRange>('30d');
  const [subTab, setSubTab] = useState<StatsSubTab>('overview');
  const [chartMetric, setChartMetric] = useState<'time' | 'plays'>('time');
  const [inspectedKey, setInspectedKey] = useState<string | null>(null);
  const [resolvedGenreMap, setResolvedGenreMap] = useState<Record<string, string>>({});
  const requestedGenreKeysRef = useRef<Set<string>>(new Set());

  const enrichedEvents = useMemo(() => {
    if (Object.keys(resolvedGenreMap).length === 0) return events;
    return events.map((ev) => {
      const k = `${ev.artist.toLowerCase()}::${ev.title.toLowerCase()}`;
      const resolved = resolvedGenreMap[k];
      return resolved ? { ...ev, genre: resolved } : ev;
    });
  }, [events, resolvedGenreMap]);

  useEffect(() => {
    let cancelled = false;
    const timer = window.setTimeout(() => {
      if (cancelled) return;
      const pending: Array<{ key: string; title: string; artist: string; album?: string }> = [];
      const seenCheck = new Set<string>();
      for (const ev of enrichedEvents) {
        const key = `${ev.artist.toLowerCase()}::${ev.title.toLowerCase()}`;
        if (seenCheck.has(key) || requestedGenreKeysRef.current.has(key)) continue;
        seenCheck.add(key);
        const current = normalizeMusicGenre(ev.genre, {
          title: ev.title,
          artist: ev.artist,
          album: ev.album,
        });
        if (current === 'Música') {
          requestedGenreKeysRef.current.add(key);
          pending.push({ key, title: ev.title, artist: ev.artist, album: ev.album });
          if (pending.length >= 25) break;
        }
      }
      if (pending.length === 0) return;
      void fetch('/api/music/genres/resolve', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tracks: pending }),
      })
        .then((res) => (res.ok ? res.json() : null))
        .then((data: { resolved?: Record<string, string> } | null) => {
          if (!cancelled && data?.resolved && Object.keys(data.resolved).length > 0) {
            setResolvedGenreMap((prev) => ({ ...prev, ...data.resolved }));
          }
        })
        .catch(() => {});
    }, 120);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [enrichedEvents]);

  const stats = useMemo(() => computeListeningStats(enrichedEvents, range), [enrichedEvents, range]);

  const maxBucketValue = useMemo(() => {
    const vals = stats.activityBuckets.map((b) =>
      chartMetric === 'time' ? b.totalSec : b.plays,
    );
    return Math.max(1, ...vals);
  }, [stats.activityBuckets, chartMetric]);

  const inspectedBucket =
    stats.activityBuckets.find((b) => b.key === inspectedKey) ?? null;

  const avgLinePercent =
    chartMetric === 'time'
      ? Math.min(92, Math.round((stats.avgBucketSec / maxBucketValue) * 100))
      : Math.min(92, Math.round((stats.avgBucketPlays / maxBucketValue) * 100));

  return (
    <section aria-label="Tiempo de escucha y estadísticas" className="flex flex-col gap-6">
      {/* Header + Time Range Selector matching Screenshot 3 in purple */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-3 flex-wrap">
            <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-[#F5F3FF]">
              Tiempo de escucha
            </h2>
            {!isSignedIn && (
              <button
                type="button"
                onClick={onOpenAuth}
                className="text-xs font-medium text-[#C084FC] hover:text-[#E9D5FF] underline underline-offset-4"
              >
                Inicia sesión para guardarlo en otros dispositivos
              </button>
            )}
          </div>
          <p className="text-xs text-[#9687BC] mt-1 font-mono tabular-nums">{stats.sinceLabel}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2 self-start lg:self-auto">
          {onOpenWrapped && isWrappedSeasonActive(new Date(), isAdmin) && (
            <button
              type="button"
              onClick={onOpenWrapped}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[#241842] hover:bg-[#312159] border border-[#463178] text-xs font-semibold text-[#E9D5FF] transition-colors whitespace-nowrap"
            >
              <Sparkles className="h-3.5 w-3.5 text-[#C084FC]" aria-hidden="true" />
              <span>Ver Wrapped {getActiveWrappedYear()}</span>
            </button>
          )}

          <div
            className="inline-flex flex-wrap items-center gap-1 rounded-2xl sm:rounded-full border border-[#2C204A] bg-[#130C21] p-1"
            role="group"
            aria-label="Intervalo de tiempo"
          >
            {RANGE_OPTIONS.map((opt) => {
              const active = range === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => {
                    setRange(opt.id);
                    setInspectedKey(null);
                  }}
                  aria-pressed={active}
                  className={`px-3.5 py-1.5 rounded-full text-xs font-semibold transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-[#9333EA] text-white shadow-sm shadow-[#9333EA]/40'
                      : 'text-[#A79EC4] hover:text-[#F5F3FF]'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Sub-navigation tabs */}
      <div className="border-b border-[#241A3D] flex items-center gap-1 overflow-x-auto no-scrollbar">
        {SUB_TABS.map((tab) => {
          const Icon = tab.icon;
          const active = subTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSubTab(tab.id)}
              className={`inline-flex items-center gap-2 px-3.5 py-2.5 text-xs font-semibold border-b-2 transition-colors whitespace-nowrap ${
                active
                  ? 'border-[#A855F7] text-[#F5F3FF]'
                  : 'border-transparent text-[#8B7FA8] hover:text-[#DDD6FE]'
              }`}
            >
              <Icon className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {subTab === 'overview' && (
        <div className="flex flex-col gap-5">
          {/* Row 1 & Row 2: 8 KPI Metric Cards */}
          <div className="grid grid-cols-2 xl:grid-cols-4 gap-2.5 sm:gap-3.5">
            <article className="rounded-xl border border-[#2C204A] bg-gradient-to-br from-[#1B1133] to-[#120B21] p-3.5 sm:p-5 flex flex-col gap-2 sm:gap-3">
              <div className="flex items-center gap-2 text-[11px] font-semibold tracking-wider uppercase text-[#A79EC4]">
                <Clock className="h-3.5 w-3.5 text-[#C084FC]" aria-hidden="true" />
                <span>Tiempo escuchado</span>
              </div>
              <p className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-white tabular-nums">
                {formatHumanTimeSpan(stats.totalSec)}
              </p>
              <p className="text-xs text-[#9687BC]">
                {range === 'all' ? 'Todo el historial' : `Últimos ${stats.windowDays} días`}
              </p>
            </article>

            <article className="rounded-xl border border-[#2C204A] bg-gradient-to-br from-[#1A1030] to-[#120B21] p-3.5 sm:p-5 flex flex-col gap-2 sm:gap-3">
              <div className="flex items-center gap-2 text-[11px] font-semibold tracking-wider uppercase text-[#A79EC4]">
                <Play className="h-3.5 w-3.5 text-[#C084FC]" aria-hidden="true" />
                <span>Reproducciones</span>
              </div>
              <p className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-white tabular-nums">
                {stats.totalPlays}
              </p>
              <p className="text-xs text-[#9687BC] tabular-nums truncate">
                {stats.uniqueTracks} pistas · {stats.uniqueArtists} artistas · {stats.uniqueAlbums} álbumes
              </p>
            </article>

            <article className="rounded-xl border border-[#2C204A] bg-gradient-to-br from-[#1A1030] to-[#120B21] p-3.5 sm:p-5 flex flex-col gap-2 sm:gap-3">
              <div className="flex items-center gap-2 text-[11px] font-semibold tracking-wider uppercase text-[#A79EC4]">
                <Gauge className="h-3.5 w-3.5 text-[#C084FC]" aria-hidden="true" />
                <span>Media diaria</span>
              </div>
              <p className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-white tabular-nums">
                {formatHumanTimeSpan(stats.dailyAvgSec)}
              </p>
              <p className="text-xs text-[#9687BC] tabular-nums">
                {stats.activeDays} {stats.activeDays === 1 ? 'día activo' : 'días activos'} de{' '}
                {stats.windowDays}
              </p>
            </article>

            <article className="rounded-xl border border-[#2C204A] bg-gradient-to-br from-[#1A1030] to-[#120B21] p-3.5 sm:p-5 flex flex-col gap-2 sm:gap-3">
              <div className="flex items-center gap-2 text-[11px] font-semibold tracking-wider uppercase text-[#A79EC4]">
                <Flame className="h-3.5 w-3.5 text-[#C084FC]" aria-hidden="true" />
                <span>Racha</span>
              </div>
              <p className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-white tabular-nums">
                {stats.bestStreakDays} {stats.bestStreakDays === 1 ? 'día' : 'días'}
              </p>
              <p className="text-xs text-[#9687BC] tabular-nums">
                Actual: {stats.currentStreakDays} · Mejor racha: {stats.bestStreakDays}
              </p>
            </article>

            <article className="rounded-xl border border-[#2C204A] bg-[#130C21] p-3.5 sm:p-5 flex flex-col gap-2 sm:gap-3">
              <div className="flex items-center gap-2 text-[11px] font-semibold tracking-wider uppercase text-[#A79EC4]">
                <Compass className="h-3.5 w-3.5 text-[#C084FC]" aria-hidden="true" />
                <span>Descubrimientos</span>
              </div>
              <p className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-white tabular-nums">
                {stats.uniqueArtists}
              </p>
              <p className="text-xs text-[#9687BC] tabular-nums">
                artistas · {stats.uniqueTracks} canciones distintas
              </p>
            </article>

            <article className="rounded-xl border border-[#2C204A] bg-[#130C21] p-3.5 sm:p-5 flex flex-col gap-2 sm:gap-3">
              <div className="flex items-center gap-2 text-[11px] font-semibold tracking-wider uppercase text-[#A79EC4]">
                <Headphones className="h-3.5 w-3.5 text-[#C084FC]" aria-hidden="true" />
                <span>Sesiones</span>
              </div>
              <p className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-white tabular-nums">
                {stats.sessionCount}
              </p>
              <p className="text-xs text-[#9687BC] tabular-nums truncate">
                media {formatHumanTimeSpan(stats.avgSessionSec)} · más larga{' '}
                {formatHumanTimeSpan(stats.longestSessionSec)}
              </p>
            </article>

            <article className="rounded-xl border border-[#2C204A] bg-[#130C21] p-3.5 sm:p-5 flex flex-col gap-2 sm:gap-3">
              <div className="flex items-center gap-2 text-[11px] font-semibold tracking-wider uppercase text-[#A79EC4]">
                <Sparkles className="h-3.5 w-3.5 text-[#C084FC]" aria-hidden="true" />
                <span>Hora pico</span>
              </div>
              <p className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-white tabular-nums">
                {stats.peakHourLabel}
              </p>
              <p className="text-xs text-[#9687BC] truncate">{stats.peakPeriodLabel}</p>
            </article>

            <article className="rounded-xl border border-[#2C204A] bg-[#130C21] p-3.5 sm:p-5 flex flex-col gap-2 sm:gap-3">
              <div className="flex items-center gap-2 text-[11px] font-semibold tracking-wider uppercase text-[#A79EC4]">
                <Heart className="h-3.5 w-3.5 text-[#C084FC]" aria-hidden="true" />
                <span>Fidelidad</span>
              </div>
              <p className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-white tabular-nums">
                {stats.loyaltyPct}%
              </p>
              <p className="text-xs text-[#9687BC] truncate">
                {stats.topArtistName !== '—'
                  ? `de escuchas para ${stats.topArtistName}`
                  : 'Sin artista dominante aún'}
              </p>
            </article>
          </div>

          {/* Listening Personality Row */}
          <div className="rounded-2xl border border-[#2C204A] bg-[#130C21] p-4 sm:p-5 flex flex-col gap-4">
            <div className="flex flex-wrap items-center gap-2">
              <Award className="h-4 w-4 text-[#C084FC]" aria-hidden="true" />
              <h3 className="font-display text-sm font-bold text-[#F5F3FF]">
                Tu personalidad musical
              </h3>
              <span className="text-xs text-[#8B7FA8]">
                · {stats.uniqueArtists >= 8 ? 'explorador musical' : 'oyente fiel'}
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
              <div className="rounded-xl border border-[#2A1F47] bg-[#1A1030]/75 p-4 flex flex-col justify-between gap-3">
                <div className="flex items-start gap-3">
                  <span className="h-8 w-8 rounded-full bg-[#9333EA]/20 text-[#C084FC] flex items-center justify-center shrink-0">
                    <Compass className="h-4 w-4" aria-hidden="true" />
                  </span>
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-[#F5F3FF]">Explorador</p>
                    <p className="text-xs text-[#A79EC4] mt-0.5 truncate">
                      {stats.uniqueArtists} artistas y {stats.uniqueTracks} temas distintos
                    </p>
                  </div>
                </div>
                <div className="h-1 w-full rounded-full bg-[#24193D] overflow-hidden">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-[#9333EA] to-[#C084FC]"
                    style={{ width: `${Math.min(100, Math.max(8, stats.uniqueArtists * 10))}%` }}
                  />
                </div>
              </div>

              <div className="rounded-xl border border-[#2A1F47] bg-[#1A1030]/75 p-4 flex flex-col justify-between gap-3">
                <div className="flex items-start gap-3">
                  <span className="h-8 w-8 rounded-full bg-[#9333EA]/20 text-[#C084FC] flex items-center justify-center shrink-0">
                    <Repeat className="h-4 w-4" aria-hidden="true" />
                  </span>
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-[#F5F3FF]">En bucle</p>
                    <p className="text-xs text-[#A79EC4] mt-0.5 truncate">
                      {stats.repeatStreakCount > 0
                        ? `${stats.repeatTrackTitle} ${stats.repeatStreakCount}× seguidas`
                        : 'Escucha un tema varias veces'}
                    </p>
                  </div>
                </div>
                <div className="h-1 w-full rounded-full bg-[#24193D] overflow-hidden">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-[#9333EA] to-[#C084FC]"
                    style={{
                      width: `${Math.min(100, Math.max(8, stats.repeatStreakCount * 20))}%`,
                    }}
                  />
                </div>
              </div>

              <div className="rounded-xl border border-[#2A1F47] bg-[#1A1030]/75 p-4 flex flex-col justify-between gap-3">
                <div className="flex items-start gap-3">
                  <span className="h-8 w-8 rounded-full bg-[#9333EA]/20 text-[#C084FC] flex items-center justify-center shrink-0">
                    <Heart className="h-4 w-4" aria-hidden="true" />
                  </span>
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-[#F5F3FF]">Fidelidad</p>
                    <p className="text-xs text-[#A79EC4] mt-0.5 truncate">
                      {stats.topArtistName !== '—'
                        ? `${stats.loyaltyPct}% de escuchas para ${stats.topArtistName}`
                        : 'Aún sin artista principal'}
                    </p>
                  </div>
                </div>
                <div className="h-1 w-full rounded-full bg-[#24193D] overflow-hidden">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-[#9333EA] to-[#C084FC]"
                    style={{ width: `${Math.min(100, Math.max(8, stats.loyaltyPct))}%` }}
                  />
                </div>
              </div>
            </div>
          </div>

          {/* Listening Activity Bar Chart */}
          <div className="rounded-2xl border border-[#2C204A] bg-[#130C21] p-4 sm:p-5 flex flex-col gap-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2 flex-wrap">
                <BarChart2 className="h-4 w-4 text-[#C084FC]" aria-hidden="true" />
                <h3 className="font-display text-sm font-bold text-[#F5F3FF]">
                  Actividad de escucha
                </h3>
                <span className="text-xs text-[#8B7FA8]">
                  · {range === 'today' ? 'por hora' : 'por día'} · pulsa una barra para inspeccionar
                </span>
              </div>

              <div className="inline-flex items-center rounded-lg border border-[#2C204A] bg-[#0D0918] p-0.5">
                <button
                  type="button"
                  onClick={() => setChartMetric('time')}
                  className={`px-3 py-1 rounded-md text-xs font-medium transition-colors ${
                    chartMetric === 'time'
                      ? 'bg-[#9333EA] text-white'
                      : 'text-[#A79EC4] hover:text-[#F5F3FF]'
                  }`}
                >
                  Tiempo
                </button>
                <button
                  type="button"
                  onClick={() => setChartMetric('plays')}
                  className={`px-3 py-1 rounded-md text-xs font-medium transition-colors ${
                    chartMetric === 'plays'
                      ? 'bg-[#9333EA] text-white'
                      : 'text-[#A79EC4] hover:text-[#F5F3FF]'
                  }`}
                >
                  Reproducciones
                </button>
              </div>
            </div>

            {inspectedBucket && (
              <div className="rounded-lg border border-[#3E2B6B] bg-[#1D1235] px-3.5 py-2 flex items-center justify-between gap-3 text-xs">
                <span className="font-medium text-[#F5F3FF] capitalize">
                  {inspectedBucket.fullLabel}
                </span>
                <span className="font-mono text-[#E9D5FF] tabular-nums">
                  {formatHumanTimeSpan(inspectedBucket.totalSec)} · {inspectedBucket.plays}{' '}
                  {inspectedBucket.plays === 1 ? 'reproducción' : 'reproducciones'}
                </span>
              </div>
            )}

            <div className="relative h-52 pt-6 pb-6 px-1">
              {/* Average horizontal dashed reference line */}
              {(chartMetric === 'time' ? stats.avgBucketSec : stats.avgBucketPlays) > 0 && (
                <div
                  className="absolute left-0 right-0 border-t border-dashed border-[#6D4CA8]/60 pointer-events-none flex justify-end"
                  style={{ bottom: `calc(${Math.max(12, avgLinePercent * 0.72)}% + 24px)` }}
                >
                  <span className="text-[10px] font-mono text-[#A79EC4] bg-[#130C21] px-1.5 -mt-2.5">
                    media{' '}
                    {chartMetric === 'time'
                      ? formatHumanTimeSpan(stats.avgBucketSec)
                      : `${stats.avgBucketPlays} rep`}
                  </span>
                </div>
              )}

              <div className="h-full flex items-end gap-1 sm:gap-1.5 border-b border-[#2A1F47]">
                {stats.activityBuckets.map((bucket) => {
                  const val = chartMetric === 'time' ? bucket.totalSec : bucket.plays;
                  const pct = val > 0 ? Math.max(6, Math.round((val / maxBucketValue) * 100)) : 2;
                  const isSelected = inspectedKey === bucket.key;
                  return (
                    <button
                      key={bucket.key}
                      type="button"
                      onClick={() =>
                        setInspectedKey((prev) => (prev === bucket.key ? null : bucket.key))
                      }
                      title={`${bucket.fullLabel}: ${formatHumanTimeSpan(bucket.totalSec)} (${bucket.plays})`}
                      className="group relative flex-1 h-full flex flex-col justify-end items-center focus:outline-none"
                    >
                      <span
                        className={`w-full rounded-t-md transition-all ${
                          val > 0
                            ? isSelected
                              ? 'bg-[#C084FC] shadow-[0_0_14px_rgba(192,132,252,0.5)]'
                              : 'bg-gradient-to-t from-[#6B21A8] via-[#9333EA] to-[#A855F7] group-hover:brightness-125'
                            : 'bg-[#21163A]/60'
                        }`}
                        style={{ height: `${pct}%` }}
                      />
                      {bucket.label && (
                        <span className="absolute -bottom-5 text-[10px] font-mono text-[#8B7FA8] whitespace-nowrap">
                          {bucket.label}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Ranked tabs (Top Tracks, Top Artists, Top Albums, Genres, History) */}
      {subTab !== 'overview' && subTab !== 'history' && (
        <div className="rounded-2xl border border-[#2C204A] bg-[#130C21] p-4 sm:p-5 flex flex-col gap-3">
          {(() => {
            const list =
              subTab === 'tracks'
                ? stats.topTracks
                : subTab === 'artists'
                  ? stats.topArtists
                  : subTab === 'albums'
                    ? stats.topAlbums
                    : stats.topGenres;

            if (list.length === 0) {
              return (
                <p className="py-10 text-center text-sm text-[#9687BC]">
                  Todavía no hay suficientes escuchas registradas en este intervalo.
                </p>
              );
            }

            return list.map((item, idx) => (
              <div
                key={item.key}
                className="rounded-xl border border-[#241A3D] bg-[#171029]/80 px-3.5 py-2.5 flex items-center gap-3.5"
              >
                <span className="w-6 text-center font-mono text-xs tabular-nums text-[#8B7FA8]">
                  {idx + 1}
                </span>
                {item.coverUrl && (
                  <img
                    src={item.coverUrl}
                    alt={item.label}
                    referrerPolicy="no-referrer"
                    onError={(e) => {
                      if (e.currentTarget.src !== window.location.origin + FALLBACK_ART) {
                        e.currentTarget.src = FALLBACK_ART;
                      }
                    }}
                    className={`h-10 w-10 object-cover border border-[#342659] shrink-0 ${
                      subTab === 'artists' ? 'rounded-full' : 'rounded-md'
                    }`}
                  />
                )}
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        if (subTab === 'artists' && onOpenArtist) {
                          onOpenArtist(item.label);
                        } else if (onPlayTrackFromTitle) {
                          onPlayTrackFromTitle(
                            item.sublabel ? `${item.label} ${item.sublabel}` : item.label,
                          );
                        }
                      }}
                      className="text-sm font-semibold text-[#F5F3FF] hover:text-[#E9D5FF] truncate text-left transition-colors"
                    >
                      {item.label}
                    </button>
                    <span className="font-mono text-xs text-[#C084FC] tabular-nums shrink-0">
                      {formatHumanTimeSpan(item.totalSec)} · {item.plays}{' '}
                      {item.plays === 1 ? 'rep' : 'reps'}
                    </span>
                  </div>
                  {item.sublabel && (
                    <p className="text-xs text-[#9687BC] truncate">{item.sublabel}</p>
                  )}
                  <div className="mt-1.5 h-1 w-full rounded-full bg-[#24193D] overflow-hidden">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-[#9333EA] to-[#C084FC]"
                      style={{ width: `${Math.max(4, item.pct)}%` }}
                    />
                  </div>
                </div>
              </div>
            ));
          })()}
        </div>
      )}

      {subTab === 'history' && (
        <div className="rounded-2xl border border-[#2C204A] bg-[#130C21] p-4 sm:p-5 flex flex-col gap-2.5">
          {stats.recentHistory.length === 0 ? (
            <p className="py-10 text-center text-sm text-[#9687BC]">
              Aún no hay canciones en tu historial reciente.
            </p>
          ) : (
            stats.recentHistory.map((ev) => (
              <div
                key={ev.id}
                className="rounded-xl border border-[#241A3D] bg-[#171029]/75 px-3.5 py-2.5 flex items-center justify-between gap-3"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <img
                    src={ev.coverUrl || FALLBACK_ART}
                    alt={ev.title}
                    referrerPolicy="no-referrer"
                    onError={(e) => {
                      if (e.currentTarget.src !== window.location.origin + FALLBACK_ART) {
                        e.currentTarget.src = FALLBACK_ART;
                      }
                    }}
                    className="h-10 w-10 rounded-md object-cover border border-[#342659] shrink-0"
                  />
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-[#F5F3FF] truncate">{ev.title}</p>
                    <button
                      type="button"
                      onClick={() => onOpenArtist?.(ev.artist)}
                      className="text-xs text-[#A79EC4] hover:text-[#E9D5FF] hover:underline truncate block text-left"
                    >
                      {ev.artist}
                    </button>
                  </div>
                </div>
                <div className="text-right shrink-0">
                  <p className="font-mono text-xs text-[#C084FC] tabular-nums">
                    {formatHumanTimeSpan(ev.listenedSec)}
                  </p>
                  <p className="font-mono text-[11px] text-[#7D709E] tabular-nums">
                    {new Intl.DateTimeFormat('es-ES', {
                      day: 'numeric',
                      month: 'short',
                      hour: '2-digit',
                      minute: '2-digit',
                    }).format(new Date(ev.playedAtMs))}
                  </p>
                </div>
              </div>
            ))
          )}
        </div>
      )}
    </section>
  );
}
