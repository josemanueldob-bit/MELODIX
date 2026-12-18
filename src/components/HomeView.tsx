/*
 * SPDX-License-Identifier: GPL-3.0-or-later
 * Copyright (C) 2026 Colaboradores de MeloDix
 */

import { Compass, Heart, ListMusic, Pause, Play, Radio, RefreshCw, Sparkles } from 'lucide-react';
import type { NavView, Playlist, Track } from '../types/music';
import { formatDuration } from '../utils/playerLogic';
import { getGreetingByHour } from '../utils/streamMatching';
import { getActiveWrappedYear, isWrappedSeasonActive } from '../utils/wrappedStats';

const FALLBACK_ART = '/assets/aistudio/Emblema_M_met_lico_ultravioleta_b5347fda.png';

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
  currentTrackId: string | null;
  isPlaying: boolean;
  favoriteIds: string[];
  userName?: string | null;
  isAdmin?: boolean;
  onRetry: () => void;
  onPlayTrack: (track: Track, queue?: Track[], openLyrics?: boolean) => void;
  onToggleFavorite: (track: Track) => void;
  onOpenArtist: (artistName: string, artistId?: string) => void;
  onSelectView: (view: NavView) => void;
  onOpenWrapped?: () => void;
  onOpenSpanishCatalog?: () => void;
}

export function HomeView({
  feed,
  loading,
  errorMsg,
  playlists,
  allTracks,
  currentTrackId,
  isPlaying,
  favoriteIds,
  userName,
  isAdmin = false,
  onRetry,
  onPlayTrack,
  onToggleFavorite,
  onOpenArtist,
  onSelectView,
  onOpenWrapped,
  onOpenSpanishCatalog,
}: HomeViewProps) {
  const now = new Date();
  const greeting = getGreetingByHour(now.getHours());
  const firstName = userName?.trim().split(/\s+/)[0] || '';
  const rawDate = new Intl.DateTimeFormat('es-ES', {
    weekday: 'long',
    day: 'numeric',
    month: 'short',
  }).format(now);
  const dateLabel = rawDate.charAt(0).toUpperCase() + rawDate.slice(1);

  const favSet = new Set(favoriteIds);
  const trackMap = new Map(allTracks.map((t) => [t.id, t]));

  const heroTrack = feed?.featured ?? null;
  const moreForYou = (feed?.moreForYou ?? []).slice(0, 3);
  const mixes = (feed?.mixes ?? []).slice(0, 9);
  const discoveryRow = (feed?.forgottenFavorites ?? []).slice(0, 8);

  const radioQueue = [heroTrack, ...moreForYou, ...mixes].filter((t): t is Track => Boolean(t));
  const isHeroFavorite = heroTrack ? favSet.has(heroTrack.id) : false;

  return (
    <section aria-label="Inicio de MeloDix" className="flex flex-col gap-7">
      {/* Top Greeting Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex flex-col gap-0.5">
          <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-[#F5F3FF]">
            {firstName ? `${greeting}, ${firstName}` : greeting}
          </h2>
          <p className="text-xs sm:text-sm text-[#A79EC4]">
            {dateLabel} · Streaming completo en vivo
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {onOpenWrapped && isWrappedSeasonActive(now, isAdmin) && (
            <button
              type="button"
              onClick={onOpenWrapped}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full border border-[#5B3C9E] bg-gradient-to-r from-[#2D175A] to-[#1D1238] hover:from-[#3B1E75] hover:to-[#28184D] text-xs font-semibold text-[#F3E8FF] shadow-sm shadow-[#9333EA]/20 transition-colors whitespace-nowrap"
            >
              <Sparkles className="h-3.5 w-3.5 text-[#D8B4FE]" aria-hidden="true" />
              <span>Tu Wrapped {getActiveWrappedYear(now)}</span>
            </button>
          )}

          {errorMsg && !feed && (
            <button
              type="button"
              onClick={onRetry}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#3B2B63] bg-[#171029] text-xs font-medium text-[#DDD6FE] hover:bg-[#23193D]"
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Actualizar mezclas</span>
            </button>
          )}
        </div>
      </div>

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
              <p className="text-xs font-medium text-[#C084FC]">
                Para ti · Selección destacada
              </p>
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
                  onClick={() => onPlayTrack(heroTrack, radioQueue)}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-[#9333EA] hover:bg-[#A855F7] text-white text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap"
                >
                  {currentTrackId === heroTrack.id && isPlaying ? (
                    <>
                      <Pause className="h-4 w-4 fill-current" />
                      <span>Pausar</span>
                    </>
                  ) : (
                    <>
                      <Play className="h-4 w-4 fill-current" />
                      <span>Reproducir</span>
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const startTrack = moreForYou[0] ?? heroTrack;
                    onPlayTrack(startTrack, radioQueue);
                  }}
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-full border border-white/15 bg-white/5 hover:bg-white/10 text-[#F5F3FF] text-xs sm:text-sm font-medium transition-colors whitespace-nowrap"
                >
                  <Radio className="h-4 w-4 text-[#C084FC]" aria-hidden="true" />
                  <span>Radio</span>
                </button>
                <button
                  type="button"
                  onClick={() => onToggleFavorite(heroTrack)}
                  aria-label={isHeroFavorite ? `Quitar "${heroTrack.title}" de favoritos` : `Guardar "${heroTrack.title}" en favoritos`}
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
            <p className="text-xs font-semibold tracking-wide text-[#B6A9D6] px-2">
              Más para ti
            </p>
            <div className="flex flex-col gap-1">
              {moreForYou.map((track) => {
                const isCurrent = track.id === currentTrackId;
                return (
                  <button
                    key={track.id}
                    type="button"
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

      {/* Section 2: "De tu biblioteca" (Playlist & Collection Square Cards) */}
      <div className="flex flex-col gap-3.5">
        <div className="flex items-center justify-between">
          <h3 className="font-display text-lg font-bold text-[#F5F3FF]">De tu biblioteca</h3>
          <button
            type="button"
            onClick={() => onSelectView({ type: 'library' })}
            className="text-xs font-medium text-[#C084FC] hover:text-[#E9D5FF] transition-colors"
          >
            Ver todo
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
                    MeloDix · {pl.trackIds.length} pistas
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
                Tus Favoritos
              </p>
              <p className="text-xs text-[#9687BC] truncate">
                MeloDix · {favoriteIds.length} pistas
              </p>
            </div>
          </button>

          <button
            type="button"
            onClick={() => onSelectView({ type: 'explore' })}
            className="group flex flex-col gap-2 text-left"
          >
            <div className="aspect-square w-full rounded-xl overflow-hidden border border-[#2C204A] bg-gradient-to-br from-[#311560] via-[#1B1036] to-[#0E091A] flex items-center justify-center group-hover:border-[#9333EA] transition-colors">
              <Compass className="h-10 w-10 text-[#A855F7]" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <p className="text-sm font-semibold text-[#F5F3FF] truncate group-hover:text-[#C084FC] transition-colors">
                Explorar Éxitos
              </p>
              <p className="text-xs text-[#9687BC] truncate">
                MeloDix · Streaming HD
              </p>
            </div>
          </button>
        </div>
      </div>

      {/* Section 3: "Mixes de canciones" (3-column compact song grid + "Reproducir todo") */}
      <div className="flex flex-col gap-3.5">
        <div className="flex items-center justify-between">
          <h3 className="font-display text-lg font-bold text-[#F5F3FF]">Mixes de canciones</h3>
          {mixes.length > 0 && (
            <button
              type="button"
              onClick={() => onPlayTrack(mixes[0], mixes)}
              className="text-xs font-semibold text-[#C084FC] hover:text-[#E9D5FF] transition-colors"
            >
              Reproducir todo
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
                className={`group flex items-center gap-3 p-2 rounded-lg transition-colors ${
                  isCurrent ? 'bg-[#21153D]' : 'hover:bg-[#171029]'
                }`}
              >
                <button
                  type="button"
                  onClick={() => onPlayTrack(track, mixes)}
                  aria-label={
                    isCurrent && isPlaying
                      ? `Pausar "${track.title}"`
                      : `Reproducir "${track.title}"`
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
                    aria-label={
                      isFav
                        ? `Quitar "${track.title}" de favoritos`
                        : `Marcar "${track.title}" como favorita`
                    }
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

      {/* Section 4: "Tendencias y descubrimientos" (Bottom artwork strip matching Screenshot 2) */}
      <div className="flex flex-col gap-3.5">
        <div className="flex items-center justify-between">
          <h3 className="font-display text-lg font-bold text-[#F5F3FF]">
            Tendencias y descubrimientos
          </h3>
          <div className="flex items-center gap-4">
            {onOpenSpanishCatalog && (
              <button
                type="button"
                onClick={onOpenSpanishCatalog}
                className="text-xs font-medium text-[#C084FC] hover:text-[#E9D5FF] transition-colors whitespace-nowrap"
              >
                Música Española
              </button>
            )}
            <button
              type="button"
              onClick={() => onSelectView({ type: 'explore' })}
              className="text-xs font-medium text-[#C084FC] hover:text-[#E9D5FF] transition-colors whitespace-nowrap"
            >
              Explorar todo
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
