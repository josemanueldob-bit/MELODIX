/*
 * SPDX-License-Identifier: GPL-3.0-or-later
 * Copyright (C) 2026 Colaboradores de MeloDix
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Disc3,
  Heart,
  ListPlus,
  Pause,
  Play,
  Radio,
  RefreshCw,
  Shuffle,
} from 'lucide-react';
import type { Track } from '../types/music';
import { formatDuration } from '../utils/playerLogic';

const FALLBACK_ART = '/assets/aistudio/Emblema_M_met_lico_ultravioleta_b5347fda.png';

interface AlbumViewProps {
  albumId: string;
  albumTitle: string;
  artistName: string;
  artistId?: string;
  coverUrl?: string;
  year?: string;
  typeLabel?: string;
  currentTrackId: string | null;
  isPlaying: boolean;
  favoriteIds: string[];
  onBackToArtist: () => void;
  onOpenArtist: (artistName: string, artistId?: string) => void;
  onPlayTrack: (track: Track, queue?: Track[], openLyrics?: boolean) => void;
  onPlayShuffled: (tracks: Track[]) => void;
  onToggleFavorite: (track: Track) => void;
  onOpenAddToPlaylist: (track: Track) => void;
}

export function AlbumView({
  albumId,
  albumTitle,
  artistName,
  artistId,
  coverUrl,
  year,
  typeLabel,
  currentTrackId,
  isPlaying,
  favoriteIds,
  onBackToArtist,
  onOpenArtist,
  onPlayTrack,
  onPlayShuffled,
  onToggleFavorite,
  onOpenAddToPlaylist,
}: AlbumViewProps) {
  const [resolvedTitle, setResolvedTitle] = useState(albumTitle);
  const [resolvedCover, setResolvedCover] = useState(coverUrl);
  const [resolvedDate, setResolvedDate] = useState('');
  const [resolvedGenre, setResolvedGenre] = useState('');
  const [tracks, setTracks] = useState<Track[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');

  const favSet = useMemo(() => new Set(favoriteIds), [favoriteIds]);

  const loadAlbum = useCallback(async () => {
    setLoading(true);
    setErrorMsg('');
    try {
      const params = new URLSearchParams({
        id: albumId,
        title: albumTitle,
        artist: artistName,
      });
      const res = await fetch(`/api/music/album?${params.toString()}`);
      if (!res.ok) throw new Error('Error al cargar el álbum');
      const data = (await res.json()) as {
        title?: string;
        coverUrl?: string;
        releaseDate?: string;
        genre?: string;
        tracks?: Track[];
      };
      if (data.title) setResolvedTitle(data.title);
      if (data.coverUrl) setResolvedCover(data.coverUrl);
      setResolvedDate(data.releaseDate || '');
      setResolvedGenre(data.genre || '');
      setTracks(Array.isArray(data.tracks) ? data.tracks : []);
    } catch {
      setErrorMsg(`No pudimos cargar las canciones de "${albumTitle}".`);
      setTracks([]);
    } finally {
      setLoading(false);
    }
  }, [albumId, albumTitle, artistName]);

  useEffect(() => {
    setResolvedTitle(albumTitle);
    setResolvedCover(coverUrl);
    setResolvedDate('');
    setResolvedGenre('');
    void loadAlbum();
  }, [albumTitle, coverUrl, loadAlbum]);

  const totalDurationSec = useMemo(
    () => tracks.reduce((sum, t) => sum + (t.durationSec || 0), 0),
    [tracks],
  );

  const heroCover = resolvedCover || tracks[0]?.coverUrl || FALLBACK_ART;

  if (loading) {
    return (
      <section aria-label={`Cargando álbum ${albumTitle}`} className="flex flex-col gap-6 animate-pulse">
        <div className="h-9 w-40 rounded-lg bg-[#18112B] border border-[#2C204A]" />
        <div className="h-56 rounded-2xl bg-[#18112B] border border-[#2C204A]" />
        <div className="space-y-2.5">
          {Array.from({ length: 6 }).map((_, idx) => (
            <div key={idx} className="h-14 rounded-xl bg-[#140E24] border border-[#241A3D]" />
          ))}
        </div>
      </section>
    );
  }

  return (
    <section aria-label={`Álbum ${resolvedTitle}`} className="flex flex-col gap-6 pb-4">
      <div>
        <button
          type="button"
          onClick={onBackToArtist}
          className="inline-flex items-center gap-2 px-3.5 py-2 rounded-full border border-white/10 bg-[#140E24]/90 hover:bg-[#1F1638] text-xs font-medium text-[#DDD6FE] transition-colors"
        >
          <ArrowLeft className="h-3.5 w-3.5 text-[#C084FC]" aria-hidden="true" />
          <span>Volver a {artistName}</span>
        </button>
      </div>

      {/* Album Hero */}
      <div className="relative overflow-hidden rounded-3xl border border-white/10 bg-[#110A21] shadow-2xl shadow-black/50">
        <img
          src={heroCover}
          alt=""
          referrerPolicy="no-referrer"
          className="pointer-events-none absolute inset-0 h-full w-full object-cover blur-3xl opacity-30 scale-125"
        />
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#090611] via-[#120B22]/75 to-[#1E103D]/50" />

        <div className="relative z-10 p-5 sm:p-8 flex flex-col sm:flex-row items-center sm:items-end gap-5 sm:gap-7 text-center sm:text-left">
          <div className="h-44 w-44 sm:h-52 sm:w-52 shrink-0 rounded-2xl overflow-hidden ring-1 ring-white/20 bg-[#1B1230] shadow-[0_24px_50px_rgba(0,0,0,0.65)]">
            <img
              src={heroCover}
              alt={`Portada de ${resolvedTitle}`}
              referrerPolicy="no-referrer"
              onError={(e) => {
                if (e.currentTarget.src !== window.location.origin + FALLBACK_ART) {
                  e.currentTarget.src = FALLBACK_ART;
                }
              }}
              className="h-full w-full object-cover"
            />
          </div>

          <div className="flex-1 min-w-0 flex flex-col items-center sm:items-start gap-2.5">
            <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2 text-xs text-[#C084FC]">
              <Disc3 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span className="font-semibold">{typeLabel || 'Álbum'}</span>
              {(resolvedDate || year) && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums text-[#DDD6FE]">{resolvedDate || year}</span>
                </>
              )}
              {resolvedGenre && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="text-[#DDD6FE]">{resolvedGenre}</span>
                </>
              )}
              {tracks.length > 0 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums text-[#B6A9D6]">
                    {tracks.length} {tracks.length === 1 ? 'tema' : 'temas'}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums text-[#B6A9D6]">
                    {formatDuration(totalDurationSec)}
                  </span>
                </>
              )}
            </div>

            <h2 className="font-display text-2xl sm:text-4xl lg:text-5xl font-bold tracking-tight text-white text-balance">
              {resolvedTitle}
            </h2>

            <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2 text-sm text-[#D8CCF5]">
              <button
                type="button"
                onClick={() => onOpenArtist(artistName, artistId)}
                className="font-semibold hover:text-white hover:underline transition-colors"
              >
                {artistName}
              </button>
            </div>

            {tracks.length > 0 && (
              <div className="pt-2 flex flex-wrap items-center justify-center sm:justify-start gap-2.5">
                <button
                  type="button"
                  onClick={() => onPlayTrack(tracks[0], tracks, false)}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-[#9333EA] hover:bg-[#A855F7] text-white text-xs sm:text-sm font-semibold shadow-lg shadow-[#9333EA]/30 transition-colors whitespace-nowrap"
                >
                  <Play className="h-4 w-4 fill-current" />
                  <span>Reproducir álbum</span>
                </button>
                <button
                  type="button"
                  onClick={() => onPlayShuffled(tracks)}
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-full border border-white/15 bg-white/5 hover:bg-white/10 text-[#F5F3FF] text-xs sm:text-sm font-medium transition-colors whitespace-nowrap"
                >
                  <Shuffle className="h-4 w-4 text-[#C084FC]" aria-hidden="true" />
                  <span>Aleatorio</span>
                </button>
                <button
                  type="button"
                  onClick={() => onPlayTrack(tracks[0], tracks, true)}
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-full border border-white/15 bg-white/5 hover:bg-white/10 text-[#F5F3FF] text-xs sm:text-sm font-medium transition-colors whitespace-nowrap"
                >
                  <Radio className="h-4 w-4 text-[#C084FC]" aria-hidden="true" />
                  <span>Portada y letra</span>
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Album Tracks */}
      {errorMsg ? (
        <div className="rounded-2xl border border-white/10 bg-[#140E24] px-6 py-12 text-center flex flex-col items-center gap-3">
          <Disc3 className="h-8 w-8 text-[#C084FC]" aria-hidden="true" />
          <p className="text-sm text-[#DDD6FE]">{errorMsg}</p>
          <button
            type="button"
            onClick={loadAlbum}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-[#9333EA] hover:bg-[#A855F7] text-white text-xs font-semibold transition-colors"
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Reintentar</span>
          </button>
        </div>
      ) : tracks.length === 0 ? (
        <div className="rounded-2xl border border-white/10 bg-[#140E24] px-6 py-12 text-center flex flex-col items-center gap-2">
          <Disc3 className="h-8 w-8 text-[#9687BC]" aria-hidden="true" />
          <p className="text-sm text-[#DDD6FE]">No se encontraron canciones para este lanzamiento.</p>
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          <div className="rounded-2xl border border-white/10 bg-[#110C1F]/90 p-2 sm:p-3 flex flex-col gap-1">
            <div className="hidden md:grid grid-cols-[46px_minmax(220px,2fr)_minmax(140px,1fr)_76px_92px] items-center gap-4 px-3.5 py-2 text-[11px] font-semibold uppercase tracking-wider text-[#8B7FA8] border-b border-white/8 mb-1">
              <span className="text-center">#</span>
              <span>Canción</span>
              <span>Artista</span>
              <span className="text-right">Duración</span>
              <span className="text-right">Acciones</span>
            </div>

            {tracks.map((track, idx) => {
              const isCurrent = track.id === currentTrackId;
              const isFav = favSet.has(track.id);
              const hasCollabs = Boolean(track.collaborators && track.collaborators.length > 0);
              const hasSubInfo = hasCollabs || Boolean(track.originallySingle);

              return (
                <div
                  key={track.id}
                  className={`group grid grid-cols-[38px_minmax(0,1fr)_auto] md:grid-cols-[46px_minmax(220px,2fr)_minmax(140px,1fr)_76px_92px] items-center gap-2.5 sm:gap-3 md:gap-4 px-2.5 sm:px-3.5 py-2.5 rounded-xl transition-all ${
                    isCurrent
                      ? 'bg-gradient-to-r from-[#9333EA]/22 via-[#6B21A8]/12 to-transparent ring-1 ring-[#A855F7]/40'
                      : 'hover:bg-white/[0.04]'
                  }`}
                >
                  <div className="flex items-center justify-center">
                    <button
                      type="button"
                      onClick={() => onPlayTrack(track, tracks, false)}
                      aria-label={
                        isCurrent && isPlaying
                          ? `Pausar "${track.title}"`
                          : `Reproducir "${track.title}"`
                      }
                      className={`h-9 w-9 rounded-lg flex items-center justify-center transition-colors ${
                        isCurrent
                          ? 'bg-[#9333EA] text-white shadow-md shadow-[#9333EA]/35'
                          : 'text-[#8B7FA8] group-hover:text-white group-hover:bg-white/10'
                      }`}
                    >
                      {isCurrent && isPlaying ? (
                        <Pause className="h-3.5 w-3.5 fill-current" />
                      ) : isCurrent ? (
                        <Play className="h-3.5 w-3.5 fill-current ml-0.5" />
                      ) : (
                        <>
                          <span className="font-mono text-xs tabular-nums group-hover:hidden">
                            {track.trackNumber ?? idx + 1}
                          </span>
                          <Play className="h-3.5 w-3.5 fill-current ml-0.5 hidden group-hover:block" />
                        </>
                      )}
                    </button>
                  </div>

                  <div className="min-w-0 flex flex-col justify-center">
                    <button
                      type="button"
                      onClick={() => onPlayTrack(track, tracks, true)}
                      className={`block text-left text-sm sm:text-[15px] font-semibold truncate w-full transition-colors ${
                        isCurrent ? 'text-[#E9D5FF]' : 'text-[#F5F3FF] group-hover:text-white'
                      }`}
                    >
                      {track.title}
                    </button>
                    {hasSubInfo && (
                      <div className="flex flex-wrap items-center gap-x-1.5 text-xs text-[#A79EC4] mt-0.5">
                        {hasCollabs && track.collaborators && (
                          <span className="truncate">
                            con{' '}
                            {track.collaborators.map((collab, cIdx) => {
                              const isMorad = collab.trim().toLowerCase() === 'morad';
                              return (
                                <span key={collab}>
                                  {cIdx > 0 ? ', ' : ''}
                                  {isMorad ? (
                                    <span className="text-[#D8CCF5]">{collab}</span>
                                  ) : (
                                    <button
                                      type="button"
                                      onClick={() => onOpenArtist(collab)}
                                      className="text-[#D8CCF5] hover:text-white hover:underline"
                                    >
                                      {collab}
                                    </button>
                                  )}
                                </span>
                              );
                            })}
                          </span>
                        )}
                        {track.originallySingle && (
                          <span className="text-[11px] text-[#8B7FA8] truncate">
                            {hasCollabs ? '· ' : ''}
                            Single ({track.singleReleaseDate || track.year})
                          </span>
                        )}
                      </div>
                    )}
                  </div>

                  <div className="hidden md:block text-sm text-[#B6A9D6] truncate">
                    <button
                      type="button"
                      onClick={() => onOpenArtist(track.artist, track.artistBrowseId ?? artistId)}
                      className="hover:text-white hover:underline truncate max-w-full text-left"
                    >
                      {track.artist}
                    </button>
                    {hasCollabs && track.collaborators && (
                      <span className="text-xs text-[#8B7FA8] truncate">
                        {' '}
                        · {track.collaborators.join(', ')}
                      </span>
                    )}
                  </div>

                  <div className="hidden md:block text-right font-mono text-xs tabular-nums text-[#9687BC]">
                    {formatDuration(track.durationSec)}
                  </div>

                  <div className="flex items-center justify-end gap-0.5 sm:gap-1 shrink-0">
                    <span className="md:hidden font-mono text-[11px] tabular-nums text-[#8B7FA8] mr-1">
                      {formatDuration(track.durationSec)}
                    </span>
                    <button
                      type="button"
                      onClick={() => onToggleFavorite(track)}
                      aria-label={
                        isFav
                          ? `Quitar "${track.title}" de favoritos`
                          : `Marcar "${track.title}" como favorita`
                      }
                      aria-pressed={isFav}
                      className={`h-9 w-9 rounded-lg flex items-center justify-center transition-colors ${
                        isFav
                          ? 'text-[#F472B6] hover:bg-white/10'
                          : 'text-[#8B7FA8] hover:text-[#F5F3FF] hover:bg-white/10'
                      }`}
                    >
                      <Heart className={`h-4 w-4 ${isFav ? 'fill-current' : ''}`} />
                    </button>
                    <button
                      type="button"
                      onClick={() => onOpenAddToPlaylist(track)}
                      aria-label={`Añadir "${track.title}" a una lista`}
                      className="h-9 w-9 rounded-lg flex items-center justify-center text-[#8B7FA8] hover:text-[#F5F3FF] hover:bg-white/10 transition-colors"
                    >
                      <ListPlus className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          <p className="px-2 text-xs text-[#7D709E] tabular-nums">
            {resolvedDate || year ? `${resolvedDate || year} · ` : ''}
            {tracks.length} {tracks.length === 1 ? 'canción' : 'canciones'} ·{' '}
            {formatDuration(totalDurationSec)}
          </p>
        </div>
      )}
    </section>
  );
}
