/*
 * SPDX-License-Identifier: GPL-3.0-or-later
 * Copyright (C) 2026 Colaboradores de MeloDix
 */

import { useMemo } from 'react';
import {
  Bell,
  Compass,
  Globe2,
  Heart,
  ListMusic,
  Pause,
  Play,
  Radio,
  RefreshCw,
  Repeat2,
  Shuffle,
  Sparkles,
  ThumbsDown,
  TrendingUp,
} from 'lucide-react';
import type {
  AppLanguage,
  DiscoveryMoodId,
  FollowedArtist,
  FollowedReleaseItem,
  ListeningEvent,
  NavView,
  Playlist,
  QueueVarietyMode,
  Track,
} from '../types/music';
import {
  DISCOVERY_MOODS,
  getRelativeReleaseLabel,
  type DiscoveryFeedbackState,
} from '../utils/discoveryFeedback';
import { getDateLocale, getTranslations } from '../utils/i18n';
import { formatDuration } from '../utils/playerLogic';
import {
  buildDailyMixes,
  buildDiscoveryTracks,
  buildRecommendedTracks,
  type RecommendationReason,
} from '../utils/recommendations';
import { getGreetingByHour } from '../utils/streamMatching';
import { getActiveWrappedYear, isWrappedSeasonActive } from '../utils/wrappedStats';

const FALLBACK_ART = '/pwa-512x512.png';

export interface HomeFeedData {
  featured: Track | null;
  moreForYou: Track[];
  mixes: Track[];
  forgottenFavorites: Track[];
  charts: Track[];
  audius: Track[];
}

interface HomeViewProps {
  feed: HomeFeedData | null;
  loading: boolean;
  errorMsg: string;
  playlists: Playlist[];
  allTracks: Track[];
  discoveryPool?: Track[];
  followedReleases?: FollowedReleaseItem[];
  currentTrackId: string | null;
  isPlaying: boolean;
  favoriteIds: string[];
  userName?: string | null;
  isAdmin?: boolean;
  language?: AppLanguage;
  listeningEvents?: ListeningEvent[];
  followedArtists?: FollowedArtist[];
  feedback?: DiscoveryFeedbackState | null;
  queueVarietyMode?: QueueVarietyMode;
  selectedMood?: DiscoveryMoodId;
  onChangeVarietyMode?: (mode: QueueVarietyMode) => void;
  onChangeMood?: (mood: DiscoveryMoodId) => void;
  onRetry: () => void;
  onPlayTrack: (track: Track, queue?: Track[], openLyrics?: boolean) => void;
  onStartRadio?: (track: Track) => void;
  onDislikeTrack?: (track: Track) => void;
  onPrefetchTrack?: (track: Track) => void;
  onToggleFavorite: (track: Track) => void;
  onOpenArtist: (artistName: string, artistId?: string) => void;
  onOpenAlbum?: (album: {
    browseId: string;
    title: string;
    year: string;
    typeLabel: string;
    coverUrl?: string;
  }, artistName: string, artistId?: string) => void;
  onSelectView: (view: NavView) => void;
  onOpenTop100?: () => void;
  onOpenWrapped?: () => void;
  onOpenSpanishCatalog?: () => void;
}

const VARIETY_OPTIONS: Array<{ id: QueueVarietyMode; label: string; hint: string }> = [
  { id: 'favorites', label: 'Mis favoritos', hint: 'Prioriza canciones que ya conoces' },
  { id: 'balanced', label: 'Equilibrado', hint: 'Mezcla favoritos con temas nuevos' },
  { id: 'discover', label: 'Descubrir', hint: 'Prioriza música nueva parecida a ti' },
];

export function HomeView({
  feed,
  loading,
  errorMsg,
  playlists,
  allTracks,
  discoveryPool = [],
  followedReleases = [],
  currentTrackId,
  isPlaying,
  favoriteIds,
  userName,
  isAdmin = false,
  language = 'es',
  listeningEvents = [],
  followedArtists = [],
  feedback = null,
  queueVarietyMode = 'balanced',
  selectedMood = 'auto',
  onChangeVarietyMode,
  onChangeMood,
  onRetry,
  onPlayTrack,
  onStartRadio,
  onDislikeTrack,
  onPrefetchTrack,
  onToggleFavorite,
  onOpenArtist,
  onOpenAlbum,
  onSelectView,
  onOpenTop100,
  onOpenWrapped,
  onOpenSpanishCatalog,
}: HomeViewProps) {
  const t = getTranslations(language).home;
  const now = new Date();
  const greeting = getGreetingByHour(now.getHours(), language);
  const firstName = userName?.trim().split(/\s+/)[0] || '';
  const rawDate = new Intl.DateTimeFormat(getDateLocale(language), {
    weekday: 'long',
    day: 'numeric',
    month: 'short',
  }).format(now);
  const dateLabel = rawDate.charAt(0).toUpperCase() + rawDate.slice(1);

  const favSet = useMemo(() => new Set(favoriteIds), [favoriteIds]);
  const trackMap = useMemo(() => new Map(allTracks.map((tr) => [tr.id, tr])), [allTracks]);

  // 1. "Volver a escuchar" (familiar favorites, top-played, trusted tracks)
  const { items: replayItems, isPersonalized: hasPersonalizedRecs } = useMemo(
    () =>
      buildRecommendedTracks({
        feed,
        allTracks,
        favoriteIds,
        listeningEvents,
        followedArtists,
        feedback,
        limit: 6,
      }),
    [feed, allTracks, favoriteIds, listeningEvents, followedArtists, feedback],
  );
  const replayQueue = useMemo(() => replayItems.map((item) => item.track), [replayItems]);

  // 2. "Descubrir nuevo" (strictly unseen tracks from similar artists + fresh catalog)
  const discoveryItems = useMemo(
    () =>
      buildDiscoveryTracks({
        feed,
        allTracks,
        discoveryPool,
        favoriteIds,
        listeningEvents,
        followedArtists,
        feedback,
        selectedMood,
        limit: 6,
      }),
    [feed, allTracks, discoveryPool, favoriteIds, listeningEvents, followedArtists, feedback, selectedMood],
  );
  const discoveryQueue = useMemo(() => discoveryItems.map((item) => item.track), [discoveryItems]);

  // 3. Daily rotating mixes (by top artist, hour of day, and selected mood)
  const dailyMixes = useMemo(
    () =>
      buildDailyMixes({
        feed,
        allTracks,
        discoveryPool,
        replayItems,
        discoveryItems,
        favoriteIds,
        listeningEvents,
        followedArtists,
        feedback,
        selectedMood,
      }),
    [feed, allTracks, discoveryPool, replayItems, discoveryItems, favoriteIds, listeningEvents, followedArtists, feedback, selectedMood],
  );

  const reasonLabelMap: Record<RecommendationReason, string> = {
    topPlayed: t.reasonTopPlayed,
    followedArtist: t.reasonFollowedArtist,
    favorite: t.reasonFavorite,
    topArtist: t.reasonTopArtist,
    topGenre: t.reasonTopGenre,
    trending: t.reasonTrending,
    mix: t.reasonMix,
    similar: 'Artista similar',
  };

  const heroTrack =
    hasPersonalizedRecs && replayItems[0]
      ? replayItems[0].track
      : (feed?.featured ?? discoveryItems[0]?.track ?? replayItems[0]?.track ?? null);
  const moreForYou = (feed?.moreForYou ?? []).slice(0, 3);
  const mixes = (feed?.mixes ?? []).slice(0, 9);
  const discoveryRow = (feed?.forgottenFavorites ?? []).slice(0, 8);

  const radioQueue = [heroTrack, ...discoveryQueue, ...moreForYou, ...replayQueue, ...mixes].filter(
    (tr, idx, arr): tr is Track => Boolean(tr) && arr.findIndex((x) => x?.id === tr?.id) === idx,
  );
  const isHeroFavorite = heroTrack ? favSet.has(heroTrack.id) : false;

  return (
    <section aria-label={t.sectionAria} className="flex flex-col gap-7">
      {/* Top Greeting Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex flex-col gap-0.5">
          <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-[#F5F3FF]">
            {firstName ? `${greeting}, ${firstName}` : greeting}
          </h2>
          <p className="text-xs sm:text-sm text-[#A79EC4]">
            {dateLabel} · {t.subtitleSuffix}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {onOpenTop100 && (
            <button
              type="button"
              onClick={onOpenTop100}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full border border-[#3E2C6E] bg-[#17102B] hover:bg-[#231842] text-xs font-semibold text-[#E9D5FF] transition-colors whitespace-nowrap"
            >
              <Globe2 className="h-3.5 w-3.5 text-[#C084FC]" aria-hidden="true" />
              <span>Top 100 países</span>
            </button>
          )}

          {onOpenWrapped && isWrappedSeasonActive(now, isAdmin) && (
            <button
              type="button"
              onClick={onOpenWrapped}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full border border-[#5B3C9E] bg-gradient-to-r from-[#2D175A] to-[#1D1238] hover:from-[#3B1E75] hover:to-[#28184D] text-xs font-semibold text-[#F3E8FF] shadow-sm shadow-[#9333EA]/20 transition-colors whitespace-nowrap"
            >
              <Sparkles className="h-3.5 w-3.5 text-[#D8B4FE]" aria-hidden="true" />
              <span>{t.yourWrapped(getActiveWrappedYear(now))}</span>
            </button>
          )}

          {errorMsg && !feed && (
            <button
              type="button"
              onClick={onRetry}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#3B2B63] bg-[#171029] text-xs font-medium text-[#DDD6FE] hover:bg-[#23193D]"
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{t.refreshMixes}</span>
            </button>
          )}
        </div>
      </div>

      {/* Mood & Queue Variety Bar */}
      {(onChangeMood || onChangeVarietyMode) && (
        <div className="flex flex-wrap items-center justify-between gap-2.5 -mt-3">
          {onChangeMood && (
            <div
              className="flex items-center gap-1.5 overflow-x-auto no-scrollbar max-w-full"
              role="group"
              aria-label="Estado de ánimo"
            >
              {DISCOVERY_MOODS.map((m) => {
                const active = selectedMood === m.id;
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => onChangeMood(m.id)}
                    aria-pressed={active}
                    className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 border ${
                      active
                        ? 'bg-[#9333EA]/25 border-[#A855F7]/70 text-white'
                        : 'bg-[#120C21]/70 border-[#281D45] text-[#A79EC4] hover:text-white hover:bg-[#1C1333]'
                    }`}
                  >
                    {language === 'en' ? m.labelEn : m.label}
                  </button>
                );
              })}
            </div>
          )}

          {onChangeVarietyMode && (
            <div
              className="inline-flex items-center gap-0.5 rounded-lg border border-[#2C204A] bg-[#110B1F] p-0.5 shrink-0"
              role="group"
              aria-label="Variedad de la cola"
            >
              <span className="px-2 text-[11px] text-[#8B7FA8] hidden sm:inline-flex items-center gap-1">
                <Shuffle className="h-3 w-3 text-[#C084FC]" aria-hidden="true" />
                Cola:
              </span>
              {VARIETY_OPTIONS.map((opt) => {
                const active = queueVarietyMode === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    title={opt.hint}
                    onClick={() => onChangeVarietyMode(opt.id)}
                    aria-pressed={active}
                    className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors whitespace-nowrap ${
                      active
                        ? 'bg-[#9333EA] text-white'
                        : 'text-[#A79EC4] hover:text-white hover:bg-[#1D1336]'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Hero Spotlight + "Más para ti" */}
      {loading && !feed ? (
        <div className="rounded-2xl border border-[#2B1F48] bg-[#130D24] p-5 lg:p-6 grid grid-cols-1 lg:grid-cols-[1.5fr_1fr] gap-6 animate-pulse">
          <div className="flex items-center gap-5">
            <div className="h-36 w-36 rounded-xl bg-[#22183E] shrink-0" />
            <div className="flex-1 space-y-3">
              <div className="h-3 w-36 rounded bg-[#22183E]" />
              <div className="h-7 w-56 rounded bg-[#22183E]" />
              <div className="h-4 w-32 rounded bg-[#22183E]" />
              <div className="flex gap-3 pt-1">
                <div className="h-9 w-28 rounded-full bg-[#22183E]" />
                <div className="h-9 w-24 rounded-full bg-[#22183E]" />
              </div>
            </div>
          </div>
          <div className="space-y-3">
            <div className="h-3 w-24 rounded bg-[#22183E]" />
            <div className="h-12 rounded-lg bg-[#22183E]" />
            <div className="h-12 rounded-lg bg-[#22183E]" />
            <div className="h-12 rounded-lg bg-[#22183E]" />
          </div>
        </div>
      ) : heroTrack ? (
        <div className="relative overflow-hidden rounded-2xl border border-[#2E214F] bg-[#100A1F] p-5 lg:p-6 grid grid-cols-1 lg:grid-cols-[1.45fr_1fr] gap-6 items-center">
          {heroTrack.coverUrl && (
            <img
              src={heroTrack.coverUrl}
              alt=""
              aria-hidden="true"
              referrerPolicy="no-referrer"
              className="pointer-events-none absolute inset-0 h-full w-full object-cover opacity-20 blur-3xl scale-110"
            />
          )}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 bg-gradient-to-br from-[#231244]/85 via-[#130C24]/92 to-[#0B0814]/96"
          />

          {/* Left Featured Track */}
          <div className="relative z-10 flex flex-col sm:flex-row items-start sm:items-center gap-5 min-w-0">
            <div className="h-32 w-32 sm:h-40 sm:w-40 shrink-0 rounded-xl overflow-hidden border border-white/15 bg-[#120C21] shadow-xl shadow-black/50">
              <img
                src={heroTrack.coverUrl || FALLBACK_ART}
                alt={`Portada de ${heroTrack.title}`}
                referrerPolicy="no-referrer"
                onError={(e) => {
                  if (e.currentTarget.src !== window.location.origin + FALLBACK_ART) {
                    e.currentTarget.src = FALLBACK_ART;
                  }
                }}
                className="h-full w-full object-cover"
              />
            </div>

            <div className="min-w-0 flex flex-col gap-1.5">
              <p className="text-xs font-medium text-[#C084FC]">{t.featuredBadge}</p>
              <button
                type="button"
                onClick={() => onPlayTrack(heroTrack, radioQueue, true)}
                className="text-left"
              >
                <h3 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-white hover:text-[#E9D5FF] transition-colors text-balance line-clamp-2">
                  {heroTrack.title}
                </h3>
              </button>
              <p className="text-sm text-[#D8CCF5] truncate">
                <button
                  type="button"
                  onClick={() => onOpenArtist(heroTrack.artist, heroTrack.artistBrowseId)}
                  className="hover:text-white hover:underline transition-colors"
                >
                  {heroTrack.artist}
                </button>{' '}
                · <span className="font-mono tabular-nums">{formatDuration(heroTrack.durationSec)}</span>
              </p>

              <div className="pt-2.5 flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  onPointerDown={() => onPrefetchTrack?.(heroTrack)}
                  onMouseEnter={() => onPrefetchTrack?.(heroTrack)}
                  onClick={() => onPlayTrack(heroTrack, radioQueue)}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-[#9333EA] hover:bg-[#A855F7] text-white text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap"
                >
                  {currentTrackId === heroTrack.id && isPlaying ? (
                    <>
                      <Pause className="h-4 w-4 fill-current" />
                      <span>{t.pause}</span>
                    </>
                  ) : (
                    <>
                      <Play className="h-4 w-4 fill-current" />
                      <span>{t.play}</span>
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (onStartRadio) {
                      onStartRadio(heroTrack);
                    } else {
                      const startTrack = moreForYou[0] ?? heroTrack;
                      onPlayTrack(startTrack, radioQueue);
                    }
                  }}
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-full border border-white/15 bg-white/5 hover:bg-white/10 text-[#F5F3FF] text-xs sm:text-sm font-medium transition-colors whitespace-nowrap"
                >
                  <Radio className="h-4 w-4 text-[#C084FC]" aria-hidden="true" />
                  <span>{t.radio}</span>
                </button>
                <button
                  type="button"
                  onClick={() => onToggleFavorite(heroTrack)}
                  aria-label={isHeroFavorite ? t.removeFav(heroTrack.title) : t.addFav(heroTrack.title)}
                  className={`h-10 w-10 rounded-full border flex items-center justify-center transition-colors shrink-0 ${
                    isHeroFavorite
                      ? 'border-[#C084FC]/60 bg-[#9333EA]/25 text-[#E9D5FF]'
                      : 'border-white/15 bg-white/5 hover:bg-white/10 text-[#C7BBE3] hover:text-white'
                  }`}
                >
                  <Heart className={`h-4 w-4 ${isHeroFavorite ? 'fill-current' : ''}`} />
                </button>
              </div>
            </div>
          </div>

          {/* Right "Más para ti" 3-item stack */}
          <div className="relative z-10 flex flex-col gap-2 min-w-0 lg:border-l lg:border-white/10 lg:pl-6">
            <p className="text-xs font-semibold tracking-wide text-[#B6A9D6] px-2">{t.moreForYou}</p>
            <div className="flex flex-col gap-1">
              {moreForYou.map((track) => {
                const isCurrent = track.id === currentTrackId;
                return (
                  <button
                    key={track.id}
                    type="button"
                    onPointerDown={() => onPrefetchTrack?.(track)}
                    onMouseEnter={() => onPrefetchTrack?.(track)}
                    onClick={() => onPlayTrack(track, radioQueue, true)}
                    className={`w-full flex items-center gap-3 p-2 rounded-lg text-left transition-colors ${
                      isCurrent ? 'bg-[#261947]' : 'hover:bg-[#1E1438]'
                    }`}
                  >
                    <div className="h-11 w-11 shrink-0 rounded-md overflow-hidden bg-[#19112E] border border-[#38275E]">
                      <img
                        src={track.coverUrl || FALLBACK_ART}
                        alt={`Portada de ${track.title}`}
                        referrerPolicy="no-referrer"
                        onError={(e) => {
                          if (e.currentTarget.src !== window.location.origin + FALLBACK_ART) {
                            e.currentTarget.src = FALLBACK_ART;
                          }
                        }}
                        className="h-full w-full object-cover"
                      />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p
                        className={`text-sm font-medium truncate ${
                          isCurrent ? 'text-[#C084FC]' : 'text-[#F5F3FF]'
                        }`}
                      >
                        {track.title}
                      </p>
                      <p className="text-xs text-[#A79EC4] truncate">{track.artist}</p>
                    </div>
                    <span className="font-mono text-[11px] tabular-nums text-[#8B7FA8] shrink-0">
                      {formatDuration(track.durationSec)}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      ) : null}

      {/* Daily Rotating Mixes (Mood + Time of day + Top Artist) */}
      {dailyMixes.length > 0 && (
        <div className="flex flex-col gap-3.5" data-testid="home-daily-mixes-section">
          <div className="flex items-center justify-between gap-2">
            <div>
              <div className="flex items-center gap-2">
                <Sparkles className="h-4 w-4 text-[#C084FC] shrink-0" aria-hidden="true" />
                <h3 className="font-display text-lg font-bold text-[#F5F3FF]">
                  Tus mixes de hoy
                </h3>
              </div>
              <p className="text-xs text-[#9687BC] mt-0.5">
                Cambian cada día según la hora, tu ánimo y lo que escuchas
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3.5">
            {dailyMixes.map((mix) => {
              const coverTracks = mix.tracks.filter((tr) => Boolean(tr.coverUrl)).slice(0, 2);
              return (
                <button
                  key={mix.id}
                  type="button"
                  onClick={() => onPlayTrack(mix.tracks[0], mix.tracks)}
                  className={`group relative overflow-hidden rounded-2xl border border-white/10 bg-gradient-to-br ${mix.gradientClass} p-4 text-left flex flex-col justify-between min-h-[142px] hover:border-[#C084FC]/60 transition-all shadow-md shadow-black/25`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <span className="inline-block px-2 py-0.5 rounded-md bg-white/15 text-[10px] font-semibold uppercase tracking-wide text-white/95">
                      {mix.badge}
                    </span>
                    <div className="flex -space-x-2 shrink-0">
                      {coverTracks.map((ct) => (
                        <img
                          key={ct.id}
                          src={ct.coverUrl || FALLBACK_ART}
                          alt=""
                          referrerPolicy="no-referrer"
                          className="h-10 w-10 rounded-lg object-cover border border-white/25 shadow-sm"
                        />
                      ))}
                    </div>
                  </div>

                  <div className="flex items-end justify-between gap-3 pt-3">
                    <div className="min-w-0">
                      <p className="font-display text-base font-bold text-white truncate">
                        {mix.title}
                      </p>
                      <p className="text-xs text-white/75 line-clamp-1 mt-0.5">
                        {mix.subtitle}
                      </p>
                    </div>
                    <span className="h-9 w-9 shrink-0 rounded-full bg-white text-[#140B29] flex items-center justify-center shadow-lg group-hover:scale-105 transition-transform">
                      <Play className="h-4 w-4 fill-current ml-0.5" />
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* New Releases from Followed Artists */}
      {followedReleases.length > 0 && (
        <div className="flex flex-col gap-3.5" data-testid="home-followed-releases-section">
          <div className="flex items-center justify-between gap-2">
            <div>
              <div className="flex items-center gap-2">
                <Bell className="h-4 w-4 text-[#C084FC] shrink-0" aria-hidden="true" />
                <h3 className="font-display text-lg font-bold text-[#F5F3FF]">
                  Novedades de artistas que sigues
                </h3>
              </div>
              <p className="text-xs text-[#9687BC] mt-0.5">
                Últimos lanzamientos de tus artistas favoritos
              </p>
            </div>
          </div>

          <div className="flex items-stretch gap-3.5 overflow-x-auto no-scrollbar pb-1">
            {followedReleases.slice(0, 10).map((rel) => (
              <button
                key={rel.id}
                type="button"
                onClick={() => {
                  if (onOpenAlbum) {
                    onOpenAlbum(
                      {
                        browseId: rel.browseId,
                        title: rel.title,
                        year: rel.releaseDate.slice(0, 4),
                        typeLabel: rel.typeLabel,
                        coverUrl: rel.coverUrl,
                      },
                      rel.artistName,
                      rel.artistBrowseId,
                    );
                  } else {
                    onOpenArtist(rel.artistName, rel.artistBrowseId);
                  }
                }}
                className="group w-36 sm:w-40 shrink-0 flex flex-col gap-2 text-left"
              >
                <div className="relative aspect-square w-full rounded-xl overflow-hidden border border-[#2F2252] bg-[#140E24] group-hover:border-[#C084FC] transition-colors">
                  <img
                    src={rel.coverUrl || FALLBACK_ART}
                    alt={`${rel.title} de ${rel.artistName}`}
                    loading="lazy"
                    referrerPolicy="no-referrer"
                    onError={(e) => {
                      if (e.currentTarget.src !== window.location.origin + FALLBACK_ART) {
                        e.currentTarget.src = FALLBACK_ART;
                      }
                    }}
                    className="h-full w-full object-cover group-hover:scale-105 transition-transform duration-300"
                  />
                  <span className="absolute top-2 left-2 px-2 py-0.5 rounded-md bg-black/70 backdrop-blur-sm text-[10px] font-semibold text-[#E9D5FF]">
                    {getRelativeReleaseLabel(rel.releaseDate)}
                  </span>
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-[#F5F3FF] truncate group-hover:text-[#C084FC] transition-colors">
                    {rel.title}
                  </p>
                  <p className="text-[11px] text-[#9687BC] truncate">
                    {rel.artistName} · {rel.typeLabel}
                  </p>
                </div>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* EXCLUSIVE: "Descubrir nuevo" (0% already-heard songs) */}
      {(discoveryItems.length > 0 || loading) && (
        <div className="flex flex-col gap-3.5" data-testid="home-discovery-section">
          <div className="flex flex-wrap items-end justify-between gap-2">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <Compass className="h-4 w-4 text-[#C084FC] shrink-0" aria-hidden="true" />
                <h3 className="font-display text-lg font-bold text-[#F5F3FF]">
                  Descubrir nuevo
                </h3>
              </div>
              <p className="text-xs text-[#9687BC] mt-0.5">
                Canciones que aún no has escuchado, elegidas por artistas similares a los que te gustan
              </p>
            </div>
            {discoveryQueue.length > 0 && (
              <button
                type="button"
                onClick={() => onPlayTrack(discoveryQueue[0], discoveryQueue)}
                className="text-xs font-semibold text-[#C084FC] hover:text-[#E9D5FF] transition-colors whitespace-nowrap"
              >
                {t.playAll}
              </button>
            )}
          </div>

          {discoveryItems.length > 0 ? (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-2.5">
              {discoveryItems.map((item) => {
                const { track, reason } = item;
                const isCurrent = track.id === currentTrackId;
                const isFav = favSet.has(track.id);
                return (
                  <div
                    key={track.id}
                    onPointerDown={() => onPrefetchTrack?.(track)}
                    onMouseEnter={() => onPrefetchTrack?.(track)}
                    className={`group flex items-center gap-3 rounded-xl border p-2.5 transition-colors ${
                      isCurrent
                        ? 'border-[#5B3C9E] bg-[#21153D]'
                        : 'border-[#251A42] bg-[#120C22] hover:border-[#3D2B6E] hover:bg-[#19112E]'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => onPlayTrack(track, discoveryQueue)}
                      aria-label={
                        isCurrent && isPlaying
                          ? `${t.pause} "${track.title}"`
                          : `${t.play} "${track.title}"`
                      }
                      className="relative h-12 w-12 shrink-0 rounded-lg overflow-hidden bg-[#19112E] border border-[#342659]"
                    >
                      <img
                        src={track.coverUrl || FALLBACK_ART}
                        alt={track.title}
                        referrerPolicy="no-referrer"
                        onError={(e) => {
                          if (e.currentTarget.src !== window.location.origin + FALLBACK_ART) {
                            e.currentTarget.src = FALLBACK_ART;
                          }
                        }}
                        className="h-full w-full object-cover"
                      />
                      <span
                        className={`absolute inset-0 bg-black/50 flex items-center justify-center transition-opacity ${
                          isCurrent ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
                        }`}
                      >
                        {isCurrent && isPlaying ? (
                          <Pause className="h-4 w-4 text-white fill-current" />
                        ) : (
                          <Play className="h-4 w-4 text-white fill-current ml-0.5" />
                        )}
                      </span>
                    </button>

                    <div className="min-w-0 flex-1">
                      <button
                        type="button"
                        onClick={() => onPlayTrack(track, discoveryQueue, true)}
                        className="w-full text-left"
                      >
                        <p
                          className={`text-sm font-semibold truncate ${
                            isCurrent ? 'text-[#C084FC]' : 'text-[#F5F3FF] hover:text-[#C084FC]'
                          }`}
                        >
                          {track.title}
                        </p>
                      </button>
                      <p className="text-xs text-[#A79EC4] truncate">
                        <button
                          type="button"
                          onClick={() => onOpenArtist(track.artist, track.artistBrowseId)}
                          className="hover:text-[#F5F3FF] hover:underline transition-colors"
                        >
                          {track.artist}
                        </button>
                        <span className="text-[#6F6290]"> · </span>
                        <span className="text-[#C084FC]/90">{reasonLabelMap[reason]}</span>
                      </p>
                    </div>

                    <div className="flex items-center gap-0.5 shrink-0">
                      {onStartRadio && (
                        <button
                          type="button"
                          onClick={() => onStartRadio(track)}
                          title="Radio similar"
                          aria-label={`Radio similar a "${track.title}"`}
                          className="p-1.5 rounded-md text-[#8B7FA8] opacity-75 sm:opacity-0 sm:group-hover:opacity-100 hover:text-[#C084FC] transition-all"
                        >
                          <Radio className="h-3.5 w-3.5" />
                        </button>
                      )}
                      {onDislikeTrack && (
                        <button
                          type="button"
                          onClick={() => onDislikeTrack(track)}
                          title="No me interesa"
                          aria-label={`No me interesa "${track.title}"`}
                          className="p-1.5 rounded-md text-[#8B7FA8] opacity-75 sm:opacity-0 sm:group-hover:opacity-100 hover:text-[#F87171] transition-all"
                        >
                          <ThumbsDown className="h-3.5 w-3.5" />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => onToggleFavorite(track)}
                        aria-label={isFav ? t.removeFav(track.title) : t.addFav(track.title)}
                        className={`p-1.5 rounded-md transition-opacity ${
                          isFav
                            ? 'text-[#C084FC] opacity-100'
                            : 'text-[#8B7FA8] opacity-80 sm:opacity-0 sm:group-hover:opacity-100 focus-visible:opacity-100 hover:text-[#F5F3FF]'
                        }`}
                      >
                        <Heart className={`h-3.5 w-3.5 ${isFav ? 'fill-current' : ''}`} />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-2.5">
              {Array.from({ length: 6 }).map((_, idx) => (
                <div
                  key={idx}
                  className="h-[68px] rounded-xl bg-[#140E24] border border-[#241A3D] animate-pulse"
                />
              ))}
            </div>
          )}
        </div>
      )}

      {/* SEPARATED: "Volver a escuchar" (familiar favorites & top-played) */}
      {(replayItems.length > 0 || loading) && (
        <div className="flex flex-col gap-3.5" data-testid="home-recommended-section">
          <div className="flex flex-wrap items-end justify-between gap-2">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                {hasPersonalizedRecs ? (
                  <Repeat2 className="h-4 w-4 text-[#C084FC] shrink-0" aria-hidden="true" />
                ) : (
                  <TrendingUp className="h-4 w-4 text-[#C084FC] shrink-0" aria-hidden="true" />
                )}
                <h3 className="font-display text-lg font-bold text-[#F5F3FF]">
                  {hasPersonalizedRecs ? 'Volver a escuchar' : t.recommendedTitle}
                </h3>
              </div>
              <p className="text-xs text-[#9687BC] mt-0.5">
                {hasPersonalizedRecs
                  ? 'Tus favoritas y las que más repites en un solo sitio'
                  : t.recommendedSubtitleDefault}
              </p>
            </div>
            {replayQueue.length > 0 && (
              <button
                type="button"
                onClick={() => onPlayTrack(replayQueue[0], replayQueue)}
                className="text-xs font-semibold text-[#C084FC] hover:text-[#E9D5FF] transition-colors whitespace-nowrap"
              >
                {t.playAll}
              </button>
            )}
          </div>

          {replayItems.length > 0 ? (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-2.5">
              {replayItems.map((item, idx) => {
                const { track, reason } = item;
                const isCurrent = track.id === currentTrackId;
                const isFav = favSet.has(track.id);
                const rankLabel = String(idx + 1).padStart(2, '0');
                return (
                  <div
                    key={track.id}
                    onPointerDown={() => onPrefetchTrack?.(track)}
                    onMouseEnter={() => onPrefetchTrack?.(track)}
                    className={`mx-song-row group flex items-center gap-3 rounded-xl border p-2.5 transition-colors ${
                      isCurrent
                        ? 'border-[#5B3C9E] bg-[#21153D]'
                        : 'border-[#251A42] bg-[#120C22] hover:border-[#3D2B6E] hover:bg-[#19112E]'
                    }`}
                  >
                    <span
                      className={`font-mono text-xs tabular-nums font-semibold w-5 text-center shrink-0 ${
                        idx === 0 ? 'text-[#C084FC]' : 'text-[#7D709E]'
                      }`}
                    >
                      {rankLabel}
                    </span>

                    <button
                      type="button"
                      onClick={() => onPlayTrack(track, replayQueue)}
                      aria-label={
                        isCurrent && isPlaying
                          ? `${t.pause} "${track.title}"`
                          : `${t.play} "${track.title}"`
                      }
                      className="relative h-12 w-12 shrink-0 rounded-lg overflow-hidden bg-[#19112E] border border-[#342659]"
                    >
                      <img
                        src={track.coverUrl || FALLBACK_ART}
                        alt={track.title}
                        referrerPolicy="no-referrer"
                        onError={(e) => {
                          if (e.currentTarget.src !== window.location.origin + FALLBACK_ART) {
                            e.currentTarget.src = FALLBACK_ART;
                          }
                        }}
                        className="h-full w-full object-cover"
                      />
                      <span
                        className={`absolute inset-0 bg-black/50 flex items-center justify-center transition-opacity ${
                          isCurrent ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
                        }`}
                      >
                        {isCurrent && isPlaying ? (
                          <Pause className="h-4 w-4 text-white fill-current" />
                        ) : (
                          <Play className="h-4 w-4 text-white fill-current ml-0.5" />
                        )}
                      </span>
                    </button>

                    <div className="min-w-0 flex-1">
                      <button
                        type="button"
                        onClick={() => onPlayTrack(track, replayQueue, true)}
                        className="w-full text-left"
                      >
                        <p
                          className={`text-sm font-semibold truncate ${
                            isCurrent ? 'text-[#C084FC]' : 'text-[#F5F3FF] hover:text-[#C084FC]'
                          }`}
                        >
                          {track.title}
                        </p>
                      </button>
                      <p className="text-xs text-[#A79EC4] truncate">
                        <button
                          type="button"
                          onClick={() => onOpenArtist(track.artist, track.artistBrowseId)}
                          className="hover:text-[#F5F3FF] hover:underline transition-colors"
                        >
                          {track.artist}
                        </button>
                        <span className="text-[#6F6290]"> · </span>
                        <span className="text-[#C084FC]/90">{reasonLabelMap[reason]}</span>
                      </p>
                    </div>

                    <div className="flex items-center gap-0.5 shrink-0">
                      {onStartRadio && (
                        <button
                          type="button"
                          onClick={() => onStartRadio(track)}
                          title="Radio similar"
                          aria-label={`Radio similar a "${track.title}"`}
                          className="hidden sm:inline-flex p-1.5 rounded-md text-[#8B7FA8] opacity-0 group-hover:opacity-100 hover:text-[#C084FC] transition-all"
                        >
                          <Radio className="h-3.5 w-3.5" />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => onToggleFavorite(track)}
                        aria-label={isFav ? t.removeFav(track.title) : t.addFav(track.title)}
                        className={`p-1.5 rounded-md transition-opacity ${
                          isFav
                            ? 'text-[#C084FC] opacity-100'
                            : 'text-[#8B7FA8] opacity-80 sm:opacity-0 sm:group-hover:opacity-100 focus-visible:opacity-100 hover:text-[#F5F3FF]'
                        }`}
                      >
                        <Heart className={`h-3.5 w-3.5 ${isFav ? 'fill-current' : ''}`} />
                      </button>
                      <span className="font-mono text-[11px] tabular-nums text-[#8B7FA8] hidden sm:inline">
                        {formatDuration(track.durationSec)}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-2.5">
              {Array.from({ length: 6 }).map((_, idx) => (
                <div
                  key={idx}
                  className="h-[68px] rounded-xl bg-[#140E24] border border-[#241A3D] animate-pulse"
                />
              ))}
            </div>
          )}
        </div>
      )}

      {/* "Artistas que sigues" */}
      {followedArtists.length > 0 && (
        <div className="flex flex-col gap-3" data-testid="home-followed-artists-section">
          <div className="flex flex-wrap items-end justify-between gap-2">
            <div>
              <h3 className="font-display text-lg font-bold text-[#F5F3FF]">
                {t.followedArtistsTitle}
              </h3>
              <p className="text-xs text-[#9687BC] mt-0.5">{t.followedArtistsSubtitle}</p>
            </div>
            <span className="font-mono text-xs tabular-nums text-[#9687BC]">
              {followedArtists.length}
            </span>
          </div>
          <div className="flex items-start gap-3 overflow-x-auto no-scrollbar pb-1">
            {followedArtists.slice(0, 14).map((artist) => (
              <button
                key={artist.id}
                type="button"
                onClick={() => onOpenArtist(artist.name, artist.browseId)}
                className="group flex flex-col items-center gap-2 w-24 shrink-0 text-center"
              >
                <div className="h-20 w-20 rounded-full overflow-hidden border border-[#3B2A66] bg-[#161028] group-hover:border-[#C084FC] transition-colors shadow-md shadow-black/30">
                  <img
                    src={artist.avatarUrl || FALLBACK_ART}
                    alt={artist.name}
                    referrerPolicy="no-referrer"
                    onError={(e) => {
                      if (e.currentTarget.src !== window.location.origin + FALLBACK_ART) {
                        e.currentTarget.src = FALLBACK_ART;
                      }
                    }}
                    className="h-full w-full object-cover group-hover:scale-105 transition-transform duration-300"
                  />
                </div>
                <p className="text-xs font-medium text-[#F5F3FF] group-hover:text-[#C084FC] truncate w-full transition-colors">
                  {artist.name}
                </p>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* "De tu biblioteca" */}
      <div className="flex flex-col gap-3.5">
        <div className="flex items-center justify-between">
          <h3 className="font-display text-lg font-bold text-[#F5F3FF]">{t.fromLibrary}</h3>
          <button
            type="button"
            onClick={() => onSelectView({ type: 'library' })}
            className="text-xs font-medium text-[#C084FC] hover:text-[#E9D5FF] transition-colors"
          >
            {t.viewAll}
          </button>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4">
          {playlists.slice(0, 3).map((pl) => {
            const covers = pl.trackIds
              .map((id) => trackMap.get(id)?.coverUrl)
              .filter((c): c is string => Boolean(c));
            const uniqueCovers = Array.from(new Set(covers)).slice(0, 4);
            const mosaicCovers =
              uniqueCovers.length >= 2
                ? [
                    uniqueCovers[0],
                    uniqueCovers[1],
                    uniqueCovers[2] ?? uniqueCovers[1],
                    uniqueCovers[3] ?? uniqueCovers[0],
                  ]
                : [];

            return (
              <button
                key={pl.id}
                type="button"
                onClick={() => onSelectView({ type: 'playlist', playlistId: pl.id })}
                className="group flex flex-col gap-2 text-left"
              >
                <div className="aspect-square w-full rounded-xl overflow-hidden border border-[#2C204A] bg-gradient-to-br from-[#2B1554] via-[#170E2E] to-[#0D0818] group-hover:border-[#7E22CE] transition-colors flex items-center justify-center">
                  {mosaicCovers.length === 4 ? (
                    <div className="grid grid-cols-2 grid-rows-2 h-full w-full">
                      {mosaicCovers.map((url, idx) => (
                        <img
                          key={idx}
                          src={url}
                          alt=""
                          referrerPolicy="no-referrer"
                          onError={(e) => {
                            if (e.currentTarget.src !== window.location.origin + FALLBACK_ART) {
                              e.currentTarget.src = FALLBACK_ART;
                            }
                          }}
                          className="h-full w-full object-cover"
                        />
                      ))}
                    </div>
                  ) : uniqueCovers[0] ? (
                    <img
                      src={uniqueCovers[0]}
                      alt={`Portada de ${pl.name}`}
                      referrerPolicy="no-referrer"
                      onError={(e) => {
                        if (e.currentTarget.src !== window.location.origin + FALLBACK_ART) {
                          e.currentTarget.src = FALLBACK_ART;
                        }
                      }}
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <ListMusic className="h-10 w-10 text-[#A855F7]" aria-hidden="true" />
                  )}
                </div>
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-[#F5F3FF] truncate group-hover:text-[#C084FC] transition-colors">
                    {pl.name}
                  </p>
                  <p className="text-xs text-[#9687BC] truncate">
                    MeloDix · {t.tracksCount(pl.trackIds.length)}
                  </p>
                </div>
              </button>
            );
          })}

          <button
            type="button"
            onClick={() => onSelectView({ type: 'favorites' })}
            className="group flex flex-col gap-2 text-left"
          >
            <div className="aspect-square w-full rounded-xl overflow-hidden border border-[#2C204A] bg-gradient-to-br from-[#4C1D95] via-[#25124A] to-[#120A24] flex items-center justify-center group-hover:border-[#9333EA] transition-colors">
              <Heart className="h-10 w-10 text-[#C084FC] fill-current" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <p className="text-sm font-semibold text-[#F5F3FF] truncate group-hover:text-[#C084FC] transition-colors">
                {t.yourFavorites}
              </p>
              <p className="text-xs text-[#9687BC] truncate">
                MeloDix · {t.tracksCount(favoriteIds.length)}
              </p>
            </div>
          </button>

          <button
            type="button"
            onClick={() => (onOpenTop100 ? onOpenTop100() : onSelectView({ type: 'explore' }))}
            className="group flex flex-col gap-2 text-left"
          >
            <div className="aspect-square w-full rounded-xl overflow-hidden border border-[#2C204A] bg-gradient-to-br from-[#311560] via-[#1B1036] to-[#0E091A] flex items-center justify-center group-hover:border-[#9333EA] transition-colors">
              <Globe2 className="h-10 w-10 text-[#A855F7]" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <p className="text-sm font-semibold text-[#F5F3FF] truncate group-hover:text-[#C084FC] transition-colors">
                Top 100 países
              </p>
              <p className="text-xs text-[#9687BC] truncate">Éxitos en 15 países</p>
            </div>
          </button>
        </div>
      </div>

      {/* "Mixes de canciones" */}
      <div className="flex flex-col gap-3.5">
        <div className="flex items-center justify-between">
          <h3 className="font-display text-lg font-bold text-[#F5F3FF]">{t.songMixes}</h3>
          {mixes.length > 0 && (
            <button
              type="button"
              onClick={() => onPlayTrack(mixes[0], mixes)}
              className="text-xs font-semibold text-[#C084FC] hover:text-[#E9D5FF] transition-colors"
            >
              {t.playAll}
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-x-6 gap-y-1.5">
          {mixes.map((track) => {
            const isCurrent = track.id === currentTrackId;
            const isFav = favSet.has(track.id);
            return (
              <div
                key={track.id}
                onPointerDown={() => onPrefetchTrack?.(track)}
                onMouseEnter={() => onPrefetchTrack?.(track)}
                className={`group flex items-center gap-3 p-2 rounded-lg transition-colors ${
                  isCurrent ? 'bg-[#21153D]' : 'hover:bg-[#171029]'
                }`}
              >
                <button
                  type="button"
                  onClick={() => onPlayTrack(track, mixes)}
                  aria-label={
                    isCurrent && isPlaying
                      ? `${t.pause} "${track.title}"`
                      : `${t.play} "${track.title}"`
                  }
                  className="relative h-12 w-12 shrink-0 rounded-md overflow-hidden bg-[#19112E] border border-[#342659]"
                >
                  <img
                    src={track.coverUrl || FALLBACK_ART}
                    alt={`Portada de ${track.title}`}
                    referrerPolicy="no-referrer"
                    onError={(e) => {
                      if (e.currentTarget.src !== window.location.origin + FALLBACK_ART) {
                        e.currentTarget.src = FALLBACK_ART;
                      }
                    }}
                    className="h-full w-full object-cover"
                  />
                  <span
                    className={`absolute inset-0 bg-black/50 flex items-center justify-center transition-opacity ${
                      isCurrent ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
                    }`}
                  >
                    {isCurrent && isPlaying ? (
                      <Pause className="h-4 w-4 text-white fill-current" />
                    ) : (
                      <Play className="h-4 w-4 text-white fill-current ml-0.5" />
                    )}
                  </span>
                </button>

                <div className="min-w-0 flex-1">
                  <button
                    type="button"
                    onClick={() => onPlayTrack(track, mixes, true)}
                    className="w-full text-left"
                  >
                    <p
                      className={`text-sm font-medium truncate ${
                        isCurrent ? 'text-[#C084FC]' : 'text-[#F5F3FF] hover:text-[#C084FC]'
                      }`}
                    >
                      {track.title}
                    </p>
                  </button>
                  <button
                    type="button"
                    onClick={() => onOpenArtist(track.artist, track.artistBrowseId)}
                    className="block max-w-full text-left text-xs text-[#A79EC4] hover:text-[#F5F3FF] hover:underline truncate"
                  >
                    {track.artist}
                  </button>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => onToggleFavorite(track)}
                    aria-label={isFav ? t.removeFav(track.title) : t.addFav(track.title)}
                    className={`p-1.5 rounded-md transition-opacity ${
                      isFav
                        ? 'text-[#C084FC] opacity-100'
                        : 'text-[#8B7FA8] opacity-80 sm:opacity-0 sm:group-hover:opacity-100 focus-visible:opacity-100 hover:text-[#F5F3FF]'
                    }`}
                  >
                    <Heart className={`h-3.5 w-3.5 ${isFav ? 'fill-current' : ''}`} />
                  </button>
                  <span className="font-mono text-[11px] tabular-nums text-[#8B7FA8]">
                    {formatDuration(track.durationSec)}
                  </span>
                </div>
              </div>
            );
          })}
          {loading && mixes.length === 0
            ? Array.from({ length: 6 }).map((_, idx) => (
                <div key={idx} className="h-14 rounded-lg bg-[#140E24] border border-[#241A3D] animate-pulse" />
              ))
            : null}
        </div>
      </div>

      {/* "Tendencias y descubrimientos" */}
      <div className="flex flex-col gap-3.5">
        <div className="flex items-center justify-between">
          <h3 className="font-display text-lg font-bold text-[#F5F3FF]">{t.trendingTitle}</h3>
          <div className="flex items-center gap-4">
            {onOpenSpanishCatalog && (
              <button
                type="button"
                onClick={onOpenSpanishCatalog}
                className="text-xs font-medium text-[#C084FC] hover:text-[#E9D5FF] transition-colors whitespace-nowrap"
              >
                {t.spanishMusic}
              </button>
            )}
            <button
              type="button"
              onClick={() => onSelectView({ type: 'explore' })}
              className="text-xs font-medium text-[#C084FC] hover:text-[#E9D5FF] transition-colors whitespace-nowrap"
            >
              {t.exploreAll}
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-3.5">
          {loading && discoveryRow.length === 0
            ? Array.from({ length: 8 }).map((_, idx) => (
                <div key={idx} className="aspect-square rounded-xl bg-[#140E24] border border-[#241A3D] animate-pulse" />
              ))
            : discoveryRow.map((track) => {
                const isCurrent = track.id === currentTrackId;
                return (
                  <button
                    key={track.id}
                    type="button"
                    onPointerDown={() => onPrefetchTrack?.(track)}
                    onMouseEnter={() => onPrefetchTrack?.(track)}
                    onClick={() => onPlayTrack(track, discoveryRow, true)}
                    className="group flex flex-col gap-1.5 text-left"
                  >
                    <div className="relative aspect-square w-full rounded-xl overflow-hidden border border-[#2C204A] bg-[#140E24] group-hover:border-[#9333EA] transition-colors">
                      <img
                        src={track.coverUrl || FALLBACK_ART}
                        alt={`Portada de ${track.title}`}
                        referrerPolicy="no-referrer"
                        onError={(e) => {
                          if (e.currentTarget.src !== window.location.origin + FALLBACK_ART) {
                            e.currentTarget.src = FALLBACK_ART;
                          }
                        }}
                        className="h-full w-full object-cover"
                      />
                      <span
                        className={`absolute bottom-2 right-2 h-8 w-8 rounded-full bg-[#9333EA] text-white flex items-center justify-center shadow-md transition-opacity ${
                          isCurrent ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
                        }`}
                      >
                        {isCurrent && isPlaying ? (
                          <Pause className="h-3.5 w-3.5 fill-current" />
                        ) : (
                          <Play className="h-3.5 w-3.5 fill-current ml-0.5" />
                        )}
                      </span>
                    </div>
                    <p
                      className={`text-xs font-medium truncate ${
                        isCurrent ? 'text-[#C084FC]' : 'text-[#F5F3FF]'
                      }`}
                    >
                      {track.title}
                    </p>
                    <p className="text-[11px] text-[#9687BC] truncate">
                      {track.artist} · {formatDuration(track.durationSec)}
                    </p>
                  </button>
                );
              })}
        </div>
      </div>
    </section>
  );
}
