/*
 * SPDX-License-Identifier: GPL-3.0-or-later
 * Copyright (C) 2026 Colaboradores de MeloDix
 */

import { useEffect, useState } from 'react';
import {
  ArrowLeft,
  ArrowUpToLine,
  Disc3,
  ListPlus,
  Loader2,
  Music,
  Play,
  Radio,
  Shuffle,
} from 'lucide-react';
import type { ArtistAlbum, ArtistProfile, Track } from '../types/music';
import { formatDuration } from '../utils/playerLogic';
import { TvEqualizerBars } from './TvModeStageParts';

interface TvArtistViewProps {
  artistId?: string;
  artistName: string;
  currentTrackId: string | null;
  isPlaying: boolean;
  reducedMotion: boolean;
  language: 'es' | 'en';
  onBack: () => void;
  onPlayTrack: (track: Track, queue?: Track[]) => void;
  onPlayShuffle: (tracks: Track[]) => void;
  onAddToQueue: (track: Track) => void;
  onPlayNext: (track: Track) => void;
  onStartRadio: (track: Track) => void;
  onOpenAlbum: (album: ArtistAlbum, artistName: string) => void;
  onOpenArtist: (artistName: string, artistId?: string) => void;
}

export function TvArtistView({
  artistId,
  artistName,
  currentTrackId,
  isPlaying,
  reducedMotion,
  language,
  onBack,
  onPlayTrack,
  onPlayShuffle,
  onAddToQueue,
  onPlayNext,
  onStartRadio,
  onOpenAlbum,
  onOpenArtist,
}: TvArtistViewProps) {
  const en = language === 'en';
  const [profile, setProfile] = useState<ArtistProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const ctrl = new AbortController();
    setLoading(true);
    setError(null);
    const params = new URLSearchParams();
    if (artistId) params.set('id', artistId);
    params.set('name', artistName);
    fetch(`/api/music/artist?${params.toString()}`, { signal: ctrl.signal })
      .then((res) => {
        if (!res.ok) throw new Error('artist fetch failed');
        return res.json() as Promise<ArtistProfile>;
      })
      .then((data) => {
        if (!ctrl.signal.aborted) {
          setProfile(data);
          setLoading(false);
        }
      })
      .catch(() => {
        if (!ctrl.signal.aborted) {
          setError(en ? 'Could not load this artist.' : 'No se pudo cargar este artista.');
          setLoading(false);
        }
      });
    return () => ctrl.abort();
  }, [artistId, artistName, en]);

  const topTracks = profile?.topTracks ?? [];
  const releases = [...(profile?.albums ?? []), ...(profile?.singles ?? [])];
  const related = profile?.relatedArtists ?? [];

  return (
    <div className="max-w-[1800px] mx-auto pt-3 flex flex-col gap-8">
      <button
        type="button"
        data-tv-focusable="true"
        data-tv-initial="home"
        onClick={onBack}
        className="self-start flex items-center gap-2.5 px-4 py-2.5 rounded-xl bg-white/10 hover:bg-white/20 text-base font-medium text-white transition-colors"
      >
        <ArrowLeft className="h-4 w-4" aria-hidden="true" />
        <span>{en ? 'Back' : 'Volver'}</span>
      </button>

      {loading && (
        <div className="flex items-center gap-4 py-16 text-xl text-white/75">
          <Loader2 className="h-7 w-7 animate-spin text-white" aria-hidden="true" />
          <span>{en ? `Loading ${artistName}...` : `Cargando ${artistName}...`}</span>
        </div>
      )}

      {!loading && error && <p className="py-12 text-xl text-white/60">{error}</p>}

      {!loading && profile && (
        <>
          <section className="flex flex-col sm:flex-row items-center sm:items-end gap-8">
            <div className="h-44 w-44 lg:h-56 lg:w-56 rounded-full overflow-hidden bg-[#171226] shadow-2xl border border-white/15 shrink-0">
              {profile.avatarUrl ? (
                <img
                  src={profile.avatarUrl}
                  alt={profile.name}
                  referrerPolicy="no-referrer"
                  className="h-full w-full object-cover"
                />
              ) : (
                <div className="flex h-full w-full items-center justify-center text-white/40">
                  <Disc3 className="h-16 w-16" aria-hidden="true" />
                </div>
              )}
            </div>
            <div className="min-w-0 flex-1 text-center sm:text-left">
              <p className="text-sm font-medium uppercase tracking-wider text-white/60">
                {en ? 'Artist' : 'Artista'}
              </p>
              <h1 className="mt-1 font-display text-4xl lg:text-6xl font-bold text-white leading-tight">
                {profile.name}
              </h1>
              {(profile.monthlyListeners || profile.subscribers) && (
                <p className="mt-2 text-base lg:text-lg text-white/65">
                  {profile.monthlyListeners || profile.subscribers}
                </p>
              )}
              {topTracks.length > 0 && (
                <div className="mt-6 flex flex-wrap items-center justify-center sm:justify-start gap-3">
                  <button
                    type="button"
                    data-tv-focusable="true"
                    onClick={() => onPlayTrack(topTracks[0], topTracks)}
                    className="flex items-center gap-2.5 px-7 py-3 rounded-xl bg-white hover:bg-white/90 text-[#090611] text-base font-semibold"
                  >
                    <Play className="h-5 w-5 fill-current" aria-hidden="true" />
                    <span>{en ? 'Play' : 'Reproducir'}</span>
                  </button>
                  <button
                    type="button"
                    data-tv-focusable="true"
                    onClick={() => onPlayShuffle(topTracks)}
                    className="flex items-center gap-2 px-5 py-3 rounded-xl bg-white/12 hover:bg-white/20 text-white text-base font-medium"
                  >
                    <Shuffle className="h-4 w-4" aria-hidden="true" />
                    <span>{en ? 'Shuffle' : 'Aleatorio'}</span>
                  </button>
                  <button
                    type="button"
                    data-tv-focusable="true"
                    onClick={() => onStartRadio(topTracks[0])}
                    className="flex items-center gap-2 px-5 py-3 rounded-xl bg-white/12 hover:bg-white/20 text-white text-base font-medium"
                  >
                    <Radio className="h-4 w-4" aria-hidden="true" />
                    <span>{en ? 'Start radio' : 'Iniciar radio'}</span>
                  </button>
                </div>
              )}
            </div>
          </section>

          {topTracks.length > 0 && (
            <section className="flex flex-col gap-3">
              <h2 className="font-display text-2xl lg:text-3xl font-semibold text-white">
                {en ? 'Popular songs' : 'Canciones populares'}
              </h2>
              <div className="grid grid-cols-1 xl:grid-cols-2 gap-2.5">
                {topTracks.slice(0, 10).map((track, idx) => {
                  const active = currentTrackId === track.id;
                  return (
                    <div
                      key={`${track.id}-${idx}`}
                      className={`tv-cv-row flex items-center gap-3 rounded-2xl p-2.5 pr-3 transition-colors ${
                        active
                          ? 'bg-white/[0.14] ring-1 ring-white/40'
                          : 'bg-white/[0.045] hover:bg-white/[0.1]'
                      }`}
                    >
                      <button
                        type="button"
                        data-tv-focusable="true"
                        onClick={() => onPlayTrack(track, topTracks)}
                        className="flex flex-1 min-w-0 items-center gap-4 text-left p-1 rounded-xl"
                      >
                        <span className="w-7 flex items-center justify-center font-mono text-sm tabular-nums text-white/50 shrink-0">
                          {active && isPlaying ? (
                            <TvEqualizerBars playing reducedMotion={reducedMotion} className="text-white" />
                          ) : (
                            idx + 1
                          )}
                        </span>
                        <div className="h-14 w-14 rounded-xl overflow-hidden bg-[#140F20] shrink-0">
                          {track.coverUrl ? (
                            <img
                              src={track.coverUrl}
                              alt=""
                              loading="lazy"
                              decoding="async"
                              referrerPolicy="no-referrer"
                              className="h-full w-full object-cover"
                            />
                          ) : (
                            <div className="flex h-full w-full items-center justify-center text-white/35">
                              <Music className="h-5 w-5" aria-hidden="true" />
                            </div>
                          )}
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-lg font-semibold text-white">{track.title}</p>
                          <p className="truncate text-sm text-white/60">
                            {track.album || track.artist} · {formatDuration(track.durationSec)}
                          </p>
                        </div>
                      </button>
                      <button
                        type="button"
                        data-tv-focusable="true"
                        onClick={() => onPlayNext(track)}
                        aria-label={en ? 'Play next' : 'Reproducir siguiente'}
                        className="flex h-10 w-10 items-center justify-center rounded-xl bg-white/10 hover:bg-white/22 text-white shrink-0"
                      >
                        <ArrowUpToLine className="h-4 w-4" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        data-tv-focusable="true"
                        onClick={() => onAddToQueue(track)}
                        aria-label={en ? 'Add to queue' : 'Añadir a la cola'}
                        className="flex h-10 w-10 items-center justify-center rounded-xl bg-white/10 hover:bg-white/22 text-white shrink-0"
                      >
                        <ListPlus className="h-4 w-4" aria-hidden="true" />
                      </button>
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {releases.length > 0 && (
            <section className="space-y-4 tv-cv-section">
              <h2 className="font-display text-2xl lg:text-3xl font-semibold text-white">
                {en ? 'Albums & singles' : 'Álbumes y sencillos'}
              </h2>
              <div
                data-tv-row="true"
                className="flex gap-5 overflow-x-auto pb-4 pt-1 -mx-2 px-2 tv-no-scrollbar"
              >
                {releases.slice(0, 18).map((album) => (
                  <button
                    key={`${album.browseId}-${album.title}`}
                    type="button"
                    data-tv-focusable="true"
                    onClick={() => onOpenAlbum(album, profile.name)}
                    className="tv-focus w-[196px] sm:w-[216px] shrink-0 text-left rounded-2xl bg-white/[0.045] hover:bg-white/[0.1] p-3 transition-[transform,background-color] duration-150 will-change-transform"
                  >
                    <div className="aspect-square w-full overflow-hidden rounded-xl bg-[#120D1F]">
                      {album.coverUrl ? (
                        <img
                          src={album.coverUrl}
                          alt={album.title}
                          loading="lazy"
                          decoding="async"
                          referrerPolicy="no-referrer"
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        <div className="flex h-full w-full items-center justify-center text-white/35">
                          <Disc3 className="h-12 w-12" aria-hidden="true" />
                        </div>
                      )}
                    </div>
                    <p className="mt-3 truncate text-base font-semibold text-white">{album.title}</p>
                    <p className="truncate text-sm text-white/55">
                      {album.typeLabel}
                      {album.year ? ` · ${album.year}` : ''}
                    </p>
                  </button>
                ))}
              </div>
            </section>
          )}

          {related.length > 0 && (
            <section className="space-y-4 tv-cv-section">
              <h2 className="font-display text-2xl lg:text-3xl font-semibold text-white">
                {en ? 'Fans also like' : 'Artistas similares'}
              </h2>
              <div
                data-tv-row="true"
                className="flex gap-5 overflow-x-auto pb-4 pt-1 -mx-2 px-2 tv-no-scrollbar"
              >
                {related.slice(0, 12).map((rel) => (
                  <button
                    key={rel.browseId || rel.name}
                    type="button"
                    data-tv-focusable="true"
                    onClick={() => onOpenArtist(rel.name, rel.browseId)}
                    className="tv-focus w-[176px] shrink-0 text-center rounded-2xl bg-white/[0.045] hover:bg-white/[0.1] p-4 transition-[transform,background-color] duration-150 will-change-transform"
                  >
                    <div className="mx-auto h-28 w-28 overflow-hidden rounded-full bg-[#151023]">
                      {rel.avatarUrl ? (
                        <img
                          src={rel.avatarUrl}
                          alt={rel.name}
                          loading="lazy"
                          decoding="async"
                          referrerPolicy="no-referrer"
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        <div className="flex h-full w-full items-center justify-center text-white/35">
                          <Music className="h-8 w-8" aria-hidden="true" />
                        </div>
                      )}
                    </div>
                    <p className="mt-3 truncate text-base font-semibold text-white">{rel.name}</p>
                    <p className="truncate text-xs text-white/55">{rel.subtitle || (en ? 'Artist' : 'Artista')}</p>
                  </button>
                ))}
              </div>
            </section>
          )}
        </>
      )}
    </div>
  );
}

interface TvAlbumViewProps {
  albumId: string;
  albumTitle: string;
  artistName: string;
  coverUrl?: string;
  currentTrackId: string | null;
  isPlaying: boolean;
  reducedMotion: boolean;
  language: 'es' | 'en';
  onBack: () => void;
  onPlayTrack: (track: Track, queue?: Track[]) => void;
  onPlayShuffle: (tracks: Track[]) => void;
  onAddToQueue: (track: Track) => void;
  onPlayNext: (track: Track) => void;
  onOpenArtist: (artistName: string) => void;
}

export function TvAlbumView({
  albumId,
  albumTitle,
  artistName,
  coverUrl,
  currentTrackId,
  isPlaying,
  reducedMotion,
  language,
  onBack,
  onPlayTrack,
  onPlayShuffle,
  onAddToQueue,
  onPlayNext,
  onOpenArtist,
}: TvAlbumViewProps) {
  const en = language === 'en';
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [tracks, setTracks] = useState<Track[]>([]);
  const [meta, setMeta] = useState<{ title: string; coverUrl?: string; releaseDate?: string }>({
    title: albumTitle,
    coverUrl,
  });

  useEffect(() => {
    const ctrl = new AbortController();
    setLoading(true);
    setError(null);
    const params = new URLSearchParams({
      id: albumId,
      title: albumTitle,
      artist: artistName,
    });
    fetch(`/api/music/album?${params.toString()}`, { signal: ctrl.signal })
      .then((res) => {
        if (!res.ok) throw new Error('album fetch failed');
        return res.json() as Promise<{
          title?: string;
          coverUrl?: string;
          releaseDate?: string;
          tracks?: Track[];
        }>;
      })
      .then((data) => {
        if (!ctrl.signal.aborted) {
          setMeta({
            title: data.title || albumTitle,
            coverUrl: data.coverUrl || coverUrl,
            releaseDate: data.releaseDate,
          });
          setTracks(Array.isArray(data.tracks) ? data.tracks : []);
          setLoading(false);
        }
      })
      .catch(() => {
        if (!ctrl.signal.aborted) {
          setError(en ? 'Could not load this album.' : 'No se pudo cargar este álbum.');
          setLoading(false);
        }
      });
    return () => ctrl.abort();
  }, [albumId, albumTitle, artistName, coverUrl, en]);

  return (
    <div className="max-w-[1800px] mx-auto pt-3 flex flex-col gap-7">
      <button
        type="button"
        data-tv-focusable="true"
        onClick={onBack}
        className="self-start flex items-center gap-2.5 px-4 py-2.5 rounded-xl bg-white/10 hover:bg-white/20 text-base font-medium text-white transition-colors"
      >
        <ArrowLeft className="h-4 w-4" aria-hidden="true" />
        <span>{en ? 'Back' : 'Volver'}</span>
      </button>

      <section className="flex flex-col sm:flex-row items-center sm:items-end gap-7">
        <div className="h-44 w-44 lg:h-52 lg:w-52 shrink-0 overflow-hidden rounded-2xl shadow-2xl border border-white/15 bg-[#151023]">
          {meta.coverUrl ? (
            <img
              src={meta.coverUrl}
              alt={meta.title}
              referrerPolicy="no-referrer"
              className="h-full w-full object-cover"
            />
          ) : (
            <div className="flex h-full w-full items-center justify-center text-white/35">
              <Disc3 className="h-16 w-16" aria-hidden="true" />
            </div>
          )}
        </div>
        <div className="min-w-0 flex-1 text-center sm:text-left">
          <p className="text-sm uppercase tracking-wider text-white/60">
            {en ? 'Album' : 'Álbum'}
          </p>
          <h1 className="mt-1 font-display text-3xl lg:text-5xl font-bold text-white leading-tight">
            {meta.title}
          </h1>
          <div className="mt-2 flex flex-wrap items-center justify-center sm:justify-start gap-2 text-base text-white/70">
            <button
              type="button"
              data-tv-focusable="true"
              onClick={() => onOpenArtist(artistName)}
              className="underline decoration-white/30 underline-offset-4 hover:text-white font-semibold"
            >
              {artistName}
            </button>
            {meta.releaseDate && <span>· {meta.releaseDate}</span>}
            {!loading && <span>· {tracks.length} {en ? 'tracks' : 'pistas'}</span>}
          </div>
          {tracks.length > 0 && (
            <div className="mt-5 flex flex-wrap items-center justify-center sm:justify-start gap-3">
              <button
                type="button"
                data-tv-focusable="true"
                onClick={() => onPlayTrack(tracks[0], tracks)}
                className="flex items-center gap-2 px-7 py-2.5 rounded-xl bg-white hover:bg-white/90 text-[#090611] text-base font-semibold"
              >
                <Play className="h-4 w-4 fill-current" aria-hidden="true" />
                <span>{en ? 'Play album' : 'Reproducir álbum'}</span>
              </button>
              <button
                type="button"
                data-tv-focusable="true"
                onClick={() => onPlayShuffle(tracks)}
                className="flex items-center gap-2 px-5 py-2.5 rounded-xl bg-white/12 hover:bg-white/20 text-white text-base font-medium"
              >
                <Shuffle className="h-4 w-4" aria-hidden="true" />
                <span>{en ? 'Shuffle' : 'Aleatorio'}</span>
              </button>
            </div>
          )}
        </div>
      </section>

      {loading && (
        <div className="flex items-center gap-4 py-12 text-xl text-white/75">
          <Loader2 className="h-6 w-6 animate-spin text-white" aria-hidden="true" />
          <span>{en ? 'Loading tracks...' : 'Cargando pistas...'}</span>
        </div>
      )}

      {!loading && error && <p className="py-12 text-xl text-white/60">{error}</p>}

      {!loading && tracks.length > 0 && (
        <div className="flex flex-col gap-2">
          {tracks.map((track, idx) => {
            const active = currentTrackId === track.id;
            return (
              <div
                key={`${track.id}-${idx}`}
                className={`tv-cv-row flex items-center gap-3 rounded-2xl px-3 py-2.5 transition-colors ${
                  active
                    ? 'bg-white/[0.14] ring-1 ring-white/40'
                    : 'bg-white/[0.04] hover:bg-white/[0.09]'
                }`}
              >
                <button
                  type="button"
                  data-tv-focusable="true"
                  onClick={() => onPlayTrack(track, tracks)}
                  className="flex flex-1 min-w-0 items-center gap-5 text-left p-1 rounded-xl"
                >
                  <span className="w-8 flex items-center justify-center font-mono text-base tabular-nums text-white/50 shrink-0">
                    {active && isPlaying ? (
                      <TvEqualizerBars playing reducedMotion={reducedMotion} className="text-white" />
                    ) : (
                      idx + 1
                    )}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-lg font-semibold text-white">{track.title}</p>
                    <p className="truncate text-sm text-white/60">{track.artist}</p>
                  </div>
                  <span className="font-mono text-sm tabular-nums text-white/55 pr-2 shrink-0">
                    {formatDuration(track.durationSec)}
                  </span>
                </button>
                <button
                  type="button"
                  data-tv-focusable="true"
                  onClick={() => onPlayNext(track)}
                  aria-label={en ? 'Play next' : 'Reproducir siguiente'}
                  className="flex h-10 w-10 items-center justify-center rounded-xl bg-white/10 hover:bg-white/22 text-white shrink-0"
                >
                  <ArrowUpToLine className="h-4 w-4" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  data-tv-focusable="true"
                  onClick={() => onAddToQueue(track)}
                  aria-label={en ? 'Add to queue' : 'Añadir a la cola'}
                  className="flex h-10 w-10 items-center justify-center rounded-xl bg-white/10 hover:bg-white/22 text-white shrink-0"
                >
                  <ListPlus className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
