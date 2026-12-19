/*
 * SPDX-License-Identifier: GPL-3.0-or-later
 * Copyright (C) 2026 Colaboradores de MeloDix
 */

import { useCallback, useEffect, useState } from 'react';
import {
  Disc3,
  Heart,
  ListPlus,
  Pause,
  Play,
  Radio,
  RefreshCw,
  UserCheck,
  UserPlus,
} from 'lucide-react';
import type { ArtistAlbum, ArtistProfile, FollowedArtist, Track } from '../types/music';
import { isArtistFollowed } from '../utils/followedArtists';
import { formatDuration } from '../utils/playerLogic';

const FALLBACK_ART = '/pwa-512x512.png';

interface ArtistViewProps {
  artistId?: string;
  artistName: string;
  currentTrackId: string | null;
  isPlaying: boolean;
  favoriteIds: string[];
  followedArtists?: FollowedArtist[];
  onPlayTrack: (track: Track, queue?: Track[], openLyrics?: boolean) => void;
  onToggleFavorite: (track: Track) => void;
  onToggleFollowArtist?: (artist: { name: string; browseId?: string; avatarUrl?: string; subtitle?: string }) => void;
  onOpenAddToPlaylist: (track: Track) => void;
  onOpenArtist: (artistName: string, artistId?: string) => void;
  onOpenAlbum: (album: ArtistAlbum, artistName: string, artistId?: string) => void;
}

type DiscographyFilter = 'all' | 'albums' | 'eps' | 'singles';

export function ArtistView({
  artistId,
  artistName,
  currentTrackId,
  isPlaying,
  favoriteIds,
  followedArtists = [],
  onPlayTrack,
  onToggleFavorite,
  onToggleFollowArtist,
  onOpenAddToPlaylist,
  onOpenArtist,
  onOpenAlbum,
}: ArtistViewProps) {
  const [profile, setProfile] = useState<ArtistProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [syncMessage, setSyncMessage] = useState('');
  const [discographyFilter, setDiscographyFilter] = useState<DiscographyFilter>('all');
  const [errorMsg, setErrorMsg] = useState('');

  const favSet = new Set(favoriteIds);

  const loadArtist = useCallback(async (forceRefresh = false) => {
    setLoading(true);
    setErrorMsg('');
    try {
      const params = new URLSearchParams();
      if (artistId) params.set('id', artistId);
      if (artistName) params.set('name', artistName);
      if (forceRefresh) params.set('refresh', '1');
      const res = await fetch(`/api/music/artist?${params.toString()}`);
      if (!res.ok) throw new Error('Error al cargar artista');
      const data = (await res.json()) as ArtistProfile;
      setProfile(data);
    } catch {
      setErrorMsg(`No pudimos cargar el perfil de "${artistName}".`);
      setProfile(null);
    } finally {
      setLoading(false);
    }
  }, [artistId, artistName]);

  const handleSyncReleases = useCallback(async () => {
    if (!profile?.slug) return;
    setSyncing(true);
    setSyncMessage('');
    try {
      const endpoint = profile.isLatinCatalog
        ? `/api/catalog/latin/sync?artist=${encodeURIComponent(profile.slug)}`
        : `/api/catalog/spanish/sync?artist=${encodeURIComponent(profile.slug)}`;
      const res = await fetch(endpoint, { method: 'POST' });
      if (res.ok) {
        const data = (await res.json()) as { addedReleases?: number };
        if (data.addedReleases && data.addedReleases > 0) {
          setSyncMessage(
            `${data.addedReleases} ${data.addedReleases === 1 ? 'nuevo lanzamiento incorporado' : 'nuevos lanzamientos incorporados'}.`,
          );
          await loadArtist(false);
        } else {
          setSyncMessage('Discografía al día.');
        }
      }
    } catch {
      setSyncMessage('No se pudo comprobar novedades.');
    } finally {
      setSyncing(false);
    }
  }, [profile?.slug, profile?.isLatinCatalog, loadArtist]);

  useEffect(() => {
    setDiscographyFilter('all');
    setSyncMessage('');
    void loadArtist(false);
  }, [loadArtist]);

  if (loading) {
    return (
      <section aria-label={`Cargando perfil de ${artistName}`} className="flex flex-col gap-6 animate-pulse">
        <div className="h-56 sm:h-64 rounded-2xl bg-[#18112B] border border-[#2C204A]" />
        <div className="space-y-3">
          {Array.from({ length: 5 }).map((_, idx) => (
            <div key={idx} className="h-14 rounded-xl bg-[#140E24] border border-[#241A3D]" />
          ))}
        </div>
      </section>
    );
  }

  if (errorMsg || !profile) {
    return (
      <div className="rounded-2xl border border-[#2C204A] bg-[#140E24] px-6 py-14 text-center flex flex-col items-center gap-3">
        <Disc3 className="h-8 w-8 text-[#C084FC]" aria-hidden="true" />
        <h2 className="font-display text-lg font-bold text-[#F5F3FF]">
          {errorMsg || 'Artista no disponible'}
        </h2>
        <button
          type="button"
          onClick={() => void loadArtist(false)}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#9333EA] hover:bg-[#A855F7] text-white text-xs font-semibold transition-colors"
        >
          <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Reintentar</span>
        </button>
      </div>
    );
  }

  const topTracks = profile.topTracks ?? [];
  const allReleases = [...(profile.albums ?? []), ...(profile.singles ?? [])];
  const epCount = allReleases.filter((r) => r.typeLabel === 'EP').length;
  const singleCount = allReleases.filter((r) => r.typeLabel === 'Single' || r.typeLabel === 'Single / EP').length;
  const filteredReleases = allReleases.filter((r) => {
    if (discographyFilter === 'albums') return r.typeLabel === 'Álbum';
    if (discographyFilter === 'eps') return r.typeLabel === 'EP';
    if (discographyFilter === 'singles') return r.typeLabel === 'Single' || r.typeLabel === 'Single / EP';
    return true;
  });

  const isFollowing = isArtistFollowed(followedArtists, profile.name, profile.browseId);

  return (
    <section aria-label={`Perfil de ${profile.name}`} className="flex flex-col gap-8">
      {/* Artist Banner Hero */}
      <div className="relative overflow-hidden rounded-2xl border border-[#342659] bg-[#120B22]">
        {profile.bannerUrl && (
          <img
            src={profile.bannerUrl}
            alt=""
            referrerPolicy="no-referrer"
            className="absolute inset-0 h-full w-full object-cover opacity-35"
          />
        )}
        <div className="absolute inset-0 bg-gradient-to-t from-[#090611] via-[#120B22]/80 to-[#1B0F38]/55" />

        <div className="relative z-10 p-5 sm:p-8 flex flex-col sm:flex-row items-start sm:items-end gap-5 sm:gap-6">
          <div className="h-28 w-28 sm:h-36 sm:w-36 shrink-0 rounded-full overflow-hidden border-2 border-[#C084FC]/60 bg-[#1B1230] shadow-xl shadow-black/60">
            <img
              src={profile.avatarUrl || FALLBACK_ART}
              alt={`Foto de ${profile.name}`}
              referrerPolicy="no-referrer"
              onError={(e) => {
                if (e.currentTarget.src !== window.location.origin + FALLBACK_ART) {
                  e.currentTarget.src = FALLBACK_ART;
                }
              }}
              className="h-full w-full object-cover"
            />
          </div>

          <div className="flex-1 min-w-0 flex flex-col gap-2">
            <div className="flex flex-wrap items-center gap-2 text-xs text-[#C084FC]">
              <UserCheck className="h-3.5 w-3.5" aria-hidden="true" />
              <span>
                {profile.country
                  ? `${profile.country} · ${profile.genres?.slice(0, 2).join(', ') || profile.category || 'Artista oficial'}`
                  : profile.category
                    ? `Artista · ${profile.category}`
                    : 'Artista oficial'}
              </span>
              {profile.monthlyListeners && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>{profile.monthlyListeners}</span>
                </>
              )}
              {profile.subscribers && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>{profile.subscribers} suscriptores</span>
                </>
              )}
              {profile.uniqueTrackCount ? (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="tabular-nums">{profile.uniqueTrackCount} canciones</span>
                </>
              ) : null}
            </div>

            <h2 className="font-display text-3xl sm:text-5xl font-bold tracking-tight text-white text-balance">
              {profile.name}
            </h2>

            {profile.description && (
              <p className="text-xs sm:text-sm text-[#D8CCF5] line-clamp-2 max-w-2xl">
                {profile.description}
              </p>
            )}

            <div className="pt-2 flex flex-wrap items-center gap-3">
              {topTracks.length > 0 && (
                <>
                  <button
                    type="button"
                    onClick={() => onPlayTrack(topTracks[0], topTracks, false)}
                    className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-[#9333EA] hover:bg-[#A855F7] text-white text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap"
                  >
                    <Play className="h-4 w-4 fill-current" />
                    <span>Reproducir éxitos</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onPlayTrack(topTracks[0], topTracks, true)}
                    className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full border border-[#453175] bg-[#160E29]/85 hover:bg-[#231742] text-[#F5F3FF] text-xs sm:text-sm font-medium transition-colors whitespace-nowrap"
                  >
                    <Radio className="h-4 w-4 text-[#C084FC]" aria-hidden="true" />
                    <span>Abrir portada y letra</span>
                  </button>
                </>
              )}
              {onToggleFollowArtist && (
                <button
                  type="button"
                  onClick={() =>
                    onToggleFollowArtist({
                      name: profile.name,
                      browseId: profile.browseId,
                      avatarUrl: profile.avatarUrl,
                      subtitle: profile.country || profile.category || 'Artista',
                    })
                  }
                  aria-pressed={isFollowing}
                  className={`inline-flex items-center gap-1.5 px-4 py-2.5 rounded-full border text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap ${
                    isFollowing
                      ? 'border-[#C084FC]/60 bg-[#9333EA]/25 text-[#F3E8FF] hover:bg-[#9333EA]/35'
                      : 'border-white/20 bg-white/10 hover:bg-white/20 text-white'
                  }`}
                >
                  {isFollowing ? (
                    <>
                      <UserCheck className="h-4 w-4 text-[#D8B4FE]" aria-hidden="true" />
                      <span>Siguiendo</span>
                    </>
                  ) : (
                    <>
                      <UserPlus className="h-4 w-4" aria-hidden="true" />
                      <span>Seguir</span>
                    </>
                  )}
                </button>
              )}
              {(profile.isSpanishCatalog || profile.isLatinCatalog) && profile.slug && (
                <button
                  type="button"
                  onClick={handleSyncReleases}
                  disabled={syncing}
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-full border border-[#3B2A66] bg-[#120C22]/85 hover:bg-[#1E1438] text-[#DDD6FE] text-xs font-medium transition-colors whitespace-nowrap disabled:opacity-60"
                >
                  <RefreshCw className={`h-3.5 w-3.5 text-[#C084FC] ${syncing ? 'animate-spin' : ''}`} aria-hidden="true" />
                  <span>{syncing ? 'Comprobando...' : 'Actualizar lanzamientos'}</span>
                </button>
              )}
            </div>
            {syncMessage && (
              <p className="text-xs text-[#C084FC]">{syncMessage}</p>
            )}
          </div>
        </div>
      </div>

      {/* Top Songs */}
      {topTracks.length > 0 && (
        <div className="flex flex-col gap-3">
          <div className="flex items-center justify-between">
            <h3 className="font-display text-lg font-bold text-[#F5F3FF]">Canciones populares</h3>
            <span className="font-mono text-xs tabular-nums text-[#9687BC]">
              {topTracks.length} pistas completas
            </span>
          </div>

          <div className="rounded-xl border border-[#2C204A] bg-[#140E24] divide-y divide-[#1E1536] overflow-hidden">
            {topTracks.map((track, idx) => {
              const isCurrent = track.id === currentTrackId;
              const isFav = favSet.has(track.id);
              return (
                <div
                  key={track.id}
                  className={`grid grid-cols-[40px_1fr_auto] md:grid-cols-[44px_minmax(220px,2fr)_minmax(140px,1.2fr)_80px_84px] items-center gap-3 md:gap-4 px-3 md:px-4 py-2.5 transition-colors ${
                    isCurrent ? 'bg-[#21153D]' : 'hover:bg-[#19112E]'
                  }`}
                >
                  <div className="flex items-center justify-center">
                    <button
                      type="button"
                      onClick={() => onPlayTrack(track, topTracks, false)}
                      aria-label={
                        isCurrent && isPlaying
                          ? `Pausar "${track.title}"`
                          : `Reproducir "${track.title}"`
                      }
                      className={`h-8 w-8 rounded-md flex items-center justify-center transition-colors ${
                        isCurrent
                          ? 'bg-[#9333EA] text-white'
                          : 'text-[#A79EC4] hover:bg-[#271947] hover:text-[#F5F3FF]'
                      }`}
                    >
                      {isCurrent && isPlaying ? (
                        <Pause className="h-3.5 w-3.5 fill-current" />
                      ) : isCurrent ? (
                        <Play className="h-3.5 w-3.5 fill-current ml-0.5" />
                      ) : (
                        <span className="font-mono text-xs tabular-nums">{idx + 1}</span>
                      )}
                    </button>
                  </div>

                  <div className="flex items-center gap-3 min-w-0">
                    <div className="h-10 w-10 shrink-0 rounded-md overflow-hidden bg-[#19112E] border border-[#342659]">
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
                    <div className="min-w-0">
                      <button
                        type="button"
                        onClick={() => onPlayTrack(track, topTracks, true)}
                        className={`block text-left text-sm font-medium truncate w-full transition-colors ${
                          isCurrent ? 'text-[#C084FC]' : 'text-[#F5F3FF] hover:text-[#C084FC]'
                        }`}
                      >
                        {track.title}
                      </button>
                      <p className="text-xs text-[#A79EC4] truncate">
                        {track.artist}
                        {track.collaborators && track.collaborators.length > 0 && (
                          <span className="text-[#9687BC]">
                            {' '}
                            · con {track.collaborators.join(', ')}
                          </span>
                        )}
                        <span className="md:hidden"> · {formatDuration(track.durationSec)}</span>
                      </p>
                    </div>
                  </div>

                  <div className="hidden md:block text-sm text-[#DDD6FE] truncate">{track.album}</div>

                  <div className="hidden md:block text-right font-mono text-xs tabular-nums text-[#A79EC4]">
                    {formatDuration(track.durationSec)}
                  </div>

                  <div className="flex items-center justify-end gap-1">
                    <button
                      type="button"
                      onClick={() => onToggleFavorite(track)}
                      aria-label={
                        isFav
                          ? `Quitar "${track.title}" de favoritos`
                          : `Marcar "${track.title}" como favorita`
                      }
                      aria-pressed={isFav}
                      className={`p-2 rounded-md transition-colors ${
                        isFav
                          ? 'text-[#C084FC] hover:bg-[#271947]'
                          : 'text-[#8B7FA8] hover:text-[#F5F3FF] hover:bg-[#271947]'
                      }`}
                    >
                      <Heart className={`h-4 w-4 ${isFav ? 'fill-current' : ''}`} />
                    </button>
                    <button
                      type="button"
                      onClick={() => onOpenAddToPlaylist(track)}
                      aria-label={`Añadir "${track.title}" a una lista`}
                      className="p-2 rounded-md text-[#8B7FA8] hover:text-[#F5F3FF] hover:bg-[#271947] transition-colors"
                    >
                      <ListPlus className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Discography: Albums, EPs & Singles */}
      {allReleases.length > 0 && (
        <div className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h3 className="font-display text-lg font-bold text-[#F5F3FF]">
              Discografía ({filteredReleases.length})
            </h3>

            <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filtrar discografía">
              {(
                [
                  { id: 'all', label: `Todos (${allReleases.length})` },
                  { id: 'albums', label: `Álbumes (${profile.albums.length})` },
                  ...(epCount > 0 ? [{ id: 'eps' as const, label: `EPs (${epCount})` }] : []),
                  ...(singleCount > 0 ? [{ id: 'singles' as const, label: `Singles (${singleCount})` }] : []),
                ] as Array<{ id: DiscographyFilter; label: string }>
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setDiscographyFilter(tab.id)}
                  aria-pressed={discographyFilter === tab.id}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                    discographyFilter === tab.id
                      ? 'bg-[#21153D] text-[#F5F3FF] border border-[#432D75]'
                      : 'text-[#A79EC4] hover:text-[#F5F3FF] hover:bg-[#171029] border border-transparent'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4">
            {filteredReleases.map((album) => (
              <button
                key={album.browseId}
                type="button"
                onClick={() => onOpenAlbum(album, profile.name, profile.browseId)}
                className="group flex flex-col gap-2 text-left"
              >
                <div className="relative aspect-square w-full rounded-xl overflow-hidden border border-[#2C204A] bg-[#140E24] group-hover:border-[#9333EA] transition-colors">
                  <img
                    src={album.coverUrl || FALLBACK_ART}
                    alt={`Portada de ${album.title}`}
                    referrerPolicy="no-referrer"
                    onError={(e) => {
                      if (e.currentTarget.src !== window.location.origin + FALLBACK_ART) {
                        e.currentTarget.src = FALLBACK_ART;
                      }
                    }}
                    className="h-full w-full object-cover group-hover:scale-[1.03] transition-transform duration-300"
                  />
                </div>
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-[#F5F3FF] truncate group-hover:text-[#C084FC] transition-colors">
                    {album.title}
                  </p>
                  <p className="text-xs text-[#9687BC] truncate tabular-nums">
                    {album.typeLabel} · {album.year}
                    {typeof album.trackCount === 'number' && album.trackCount > 0
                      ? ` · ${album.trackCount} ${album.trackCount === 1 ? 'tema' : 'temas'}`
                      : ''}
                    {album.isStandaloneSingle ? ' · Independiente' : ''}
                  </p>
                </div>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Collaboration Appearances across the catalog */}
      {profile.collaborationTracks && profile.collaborationTracks.length > 0 && (
        <div className="flex flex-col gap-3">
          <div className="flex items-center justify-between">
            <h3 className="font-display text-lg font-bold text-[#F5F3FF]">
              Colaboraciones y apariciones
            </h3>
            <span className="font-mono text-xs tabular-nums text-[#9687BC]">
              {profile.collaborationTracks.length} pistas compartidas
            </span>
          </div>

          <div className="rounded-xl border border-[#2C204A] bg-[#140E24] divide-y divide-[#1E1536] overflow-hidden">
            {profile.collaborationTracks.map((track, idx) => {
              const isCurrent = track.id === currentTrackId;
              const isFav = favSet.has(track.id);
              const collabsQueue = profile.collaborationTracks ?? [];
              return (
                <div
                  key={`collab-${track.id}-${idx}`}
                  className={`grid grid-cols-[40px_1fr_auto] md:grid-cols-[44px_minmax(220px,2fr)_minmax(140px,1.2fr)_80px_84px] items-center gap-3 md:gap-4 px-3 md:px-4 py-2.5 transition-colors ${
                    isCurrent ? 'bg-[#21153D]' : 'hover:bg-[#19112E]'
                  }`}
                >
                  <div className="flex items-center justify-center">
                    <button
                      type="button"
                      onClick={() => onPlayTrack(track, collabsQueue, false)}
                      aria-label={
                        isCurrent && isPlaying
                          ? `Pausar "${track.title}"`
                          : `Reproducir "${track.title}"`
                      }
                      className={`h-8 w-8 rounded-md flex items-center justify-center transition-colors ${
                        isCurrent
                          ? 'bg-[#9333EA] text-white'
                          : 'text-[#A79EC4] hover:bg-[#271947] hover:text-[#F5F3FF]'
                      }`}
                    >
                      {isCurrent && isPlaying ? (
                        <Pause className="h-3.5 w-3.5 fill-current" />
                      ) : isCurrent ? (
                        <Play className="h-3.5 w-3.5 fill-current ml-0.5" />
                      ) : (
                        <span className="font-mono text-xs tabular-nums">{idx + 1}</span>
                      )}
                    </button>
                  </div>

                  <div className="flex items-center gap-3 min-w-0">
                    <div className="h-10 w-10 shrink-0 rounded-md overflow-hidden bg-[#19112E] border border-[#342659]">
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
                    <div className="min-w-0">
                      <button
                        type="button"
                        onClick={() => onPlayTrack(track, collabsQueue, true)}
                        className={`block text-left text-sm font-medium truncate w-full transition-colors ${
                          isCurrent ? 'text-[#C084FC]' : 'text-[#F5F3FF] hover:text-[#C084FC]'
                        }`}
                      >
                        {track.title}
                      </button>
                      <p className="text-xs text-[#A79EC4] truncate">
                        <button
                          type="button"
                          onClick={() => onOpenArtist(track.artist, track.artistBrowseId)}
                          className="hover:text-[#F5F3FF] hover:underline transition-colors"
                        >
                          {track.artist}
                        </button>
                        {track.collaborators && track.collaborators.length > 0 && (
                          <span className="text-[#9687BC]">
                            {' '}
                            · con {track.collaborators.join(', ')}
                          </span>
                        )}
                        <span className="md:hidden"> · {formatDuration(track.durationSec)}</span>
                      </p>
                    </div>
                  </div>

                  <div className="hidden md:block text-sm text-[#DDD6FE] truncate">{track.album}</div>

                  <div className="hidden md:block text-right font-mono text-xs tabular-nums text-[#A79EC4]">
                    {formatDuration(track.durationSec)}
                  </div>

                  <div className="flex items-center justify-end gap-1">
                    <button
                      type="button"
                      onClick={() => onToggleFavorite(track)}
                      aria-label={
                        isFav
                          ? `Quitar "${track.title}" de favoritos`
                          : `Marcar "${track.title}" como favorita`
                      }
                      aria-pressed={isFav}
                      className={`p-2 rounded-md transition-colors ${
                        isFav
                          ? 'text-[#C084FC] hover:bg-[#271947]'
                          : 'text-[#8B7FA8] hover:text-[#F5F3FF] hover:bg-[#271947]'
                      }`}
                    >
                      <Heart className={`h-4 w-4 ${isFav ? 'fill-current' : ''}`} />
                    </button>
                    <button
                      type="button"
                      onClick={() => onOpenAddToPlaylist(track)}
                      aria-label={`Añadir "${track.title}" a una lista`}
                      className="p-2 rounded-md text-[#8B7FA8] hover:text-[#F5F3FF] hover:bg-[#271947] transition-colors"
                    >
                      <ListPlus className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Related Artists */}
      {profile.relatedArtists.length > 0 && (
        <div className="flex flex-col gap-3.5">
          <h3 className="font-display text-lg font-bold text-[#F5F3FF]">Artistas relacionados</h3>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4">
            {profile.relatedArtists.map((rel) => (
              <button
                key={rel.browseId}
                type="button"
                onClick={() => onOpenArtist(rel.name, rel.browseId)}
                className="group flex flex-col items-center gap-2 text-center p-3 rounded-xl border border-[#241A3D] bg-[#140E24] hover:border-[#7E22CE] transition-colors"
              >
                <div className="h-24 w-24 rounded-full overflow-hidden border border-[#342659] bg-[#19112E]">
                  <img
                    src={rel.avatarUrl || FALLBACK_ART}
                    alt={`Foto de ${rel.name}`}
                    referrerPolicy="no-referrer"
                    onError={(e) => {
                      if (e.currentTarget.src !== window.location.origin + FALLBACK_ART) {
                        e.currentTarget.src = FALLBACK_ART;
                      }
                    }}
                    className="h-full w-full object-cover"
                  />
                </div>
                <p className="text-xs font-semibold text-[#F5F3FF] truncate w-full group-hover:text-[#C084FC]">
                  {rel.name}
                </p>
                <p className="text-[11px] text-[#9687BC] truncate w-full">{rel.subtitle}</p>
              </button>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
