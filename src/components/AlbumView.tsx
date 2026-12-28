/*
 * SPDX-License-Identifier: GPL-3.0-or-later
 * Copyright (C) 2026 Colaboradores de MeloDix
 */

import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Check,
  Disc3,
  Download,
  Heart,
  ListPlus,
  Loader2,
  Pause,
  Play,
  Radio,
  RefreshCw,
  Shuffle,
  X,
} from 'lucide-react';
import type { Track } from '../types/music';
import {
  downloadAlbumOffline,
  downloadTrackOffline,
  getOfflineTrackIds,
  removeOfflineTrack,
  subscribeOfflineCache,
  type OfflineAlbumProgress,
} from '../services/offlineCache';
import { extractAdaptivePalette, type AdaptivePalette } from '../utils/coverColor';
import { formatDuration } from '../utils/playerLogic';
import { requestBatchYtPrewarm } from '../utils/streamResolve';

const FALLBACK_ART = '/pwa-512x512.png';
const ALBUM_CACHE_TTL_MS = 10 * 60 * 1000;
const ALBUM_CACHE_MAX = 40;

const NEUTRAL_ALBUM_PALETTE: AdaptivePalette = {
  primary: { r: 86, g: 102, b: 124 },
  secondary: { r: 46, g: 56, b: 74 },
  accent: { r: 198, g: 212, b: 230 },
  soft: { r: 238, g: 244, b: 250 },
};

interface CachedAlbumData {
  title: string;
  coverUrl?: string;
  releaseDate: string;
  genre: string;
  tracks: Track[];
  savedAt: number;
}

const albumClientCache = new Map<string, CachedAlbumData>();
const albumInFlight = new Map<string, Promise<CachedAlbumData | null>>();

function getAlbumCacheKey(albumId: string, albumTitle: string, artistName: string): string {
  return `${albumId.trim().toLowerCase()}|${albumTitle.trim().toLowerCase()}|${artistName.trim().toLowerCase()}`;
}

function readAlbumCache(key: string): CachedAlbumData | null {
  const entry = albumClientCache.get(key);
  if (!entry) return null;
  if (Date.now() - entry.savedAt > ALBUM_CACHE_TTL_MS) {
    albumClientCache.delete(key);
    return null;
  }
  return entry;
}

function writeAlbumCache(key: string, data: CachedAlbumData): void {
  if (albumClientCache.size >= ALBUM_CACHE_MAX) {
    const oldest = albumClientCache.keys().next().value;
    if (oldest) albumClientCache.delete(oldest);
  }
  albumClientCache.set(key, data);
}

function ensureUniqueTrackIds(rawTracks: Track[]): Track[] {
  const seen = new Set<string>();
  return rawTracks.map((track, idx) => {
    const baseId = track.id || `track-${idx + 1}`;
    if (!seen.has(baseId)) {
      seen.add(baseId);
      return track;
    }
    let candidate = `${baseId}-t${track.trackNumber ?? idx + 1}`;
    let suffix = 2;
    while (seen.has(candidate)) {
      candidate = `${baseId}-t${track.trackNumber ?? idx + 1}-${suffix}`;
      suffix += 1;
    }
    seen.add(candidate);
    return { ...track, id: candidate };
  });
}

export function prefetchAlbum(
  albumId: string,
  albumTitle: string,
  artistName: string,
  coverUrl?: string,
): Promise<CachedAlbumData | null> {
  const key = getAlbumCacheKey(albumId, albumTitle, artistName);
  const cached = readAlbumCache(key);
  if (cached) return Promise.resolve(cached);

  const existing = albumInFlight.get(key);
  if (existing) return existing;

  if (coverUrl) {
    const img = new Image();
    img.referrerPolicy = 'no-referrer';
    img.decoding = 'async';
    img.src = coverUrl;
    void extractAdaptivePalette(coverUrl);
  }

  const params = new URLSearchParams({
    id: albumId,
    title: albumTitle,
    artist: artistName,
  });

  const task = fetch(`/api/music/album?${params.toString()}`)
    .then(async (res) => {
      if (!res.ok) return null;
      const data = (await res.json()) as {
        title?: string;
        coverUrl?: string;
        releaseDate?: string;
        genre?: string;
        tracks?: Track[];
      };
      const next: CachedAlbumData = {
        title: data.title || albumTitle,
        coverUrl: data.coverUrl || coverUrl,
        releaseDate: data.releaseDate || '',
        genre: data.genre || '',
        tracks: Array.isArray(data.tracks) ? ensureUniqueTrackIds(data.tracks) : [],
        savedAt: Date.now(),
      };
      writeAlbumCache(key, next);
      if (next.coverUrl && next.coverUrl !== coverUrl) {
        void extractAdaptivePalette(next.coverUrl);
      }
      return next;
    })
    .catch(() => null)
    .finally(() => {
      albumInFlight.delete(key);
    });

  albumInFlight.set(key, task);
  return task;
}

interface AlbumTrackRowProps {
  track: Track;
  index: number;
  heroCover: string;
  artistId?: string;
  isCurrent: boolean;
  isPlaying: boolean;
  isFav: boolean;
  isOffline: boolean;
  isDownloading: boolean;
  palette: AdaptivePalette;
  onPlayRow: (track: Track, openLyrics: boolean) => void;
  onToggleFavorite: (track: Track) => void;
  onOpenAddToPlaylist: (track: Track) => void;
  onToggleOffline: (track: Track) => void;
  onOpenArtist: (artistName: string, artistId?: string) => void;
}

const ROW_CONTENT_VISIBILITY = {
  contentVisibility: 'auto' as const,
  containIntrinsicSize: '0 64px',
};

const AlbumTrackRow = memo(function AlbumTrackRow({
  track,
  index,
  heroCover,
  artistId,
  isCurrent,
  isPlaying,
  isFav,
  isOffline,
  isDownloading,
  palette,
  onPlayRow,
  onToggleFavorite,
  onOpenAddToPlaylist,
  onToggleOffline,
  onOpenArtist,
}: AlbumTrackRowProps) {
  const { r: pr, g: pg, b: pb } = palette.primary;
  const { r: ar, g: ag, b: ab } = palette.accent;
  const hasCollabs = Boolean(track.collaborators && track.collaborators.length > 0);
  const hasSubInfo = hasCollabs || Boolean(track.originallySingle);
  const thumbSrc = track.coverUrl || heroCover;

  return (
    <div
      style={
        isCurrent
          ? {
              ...ROW_CONTENT_VISIBILITY,
              background: `linear-gradient(90deg, rgba(${pr}, ${pg}, ${pb}, 0.28) 0%, rgba(${pr}, ${pg}, ${pb}, 0.1) 55%, rgba(255,255,255,0.02) 100%)`,
              boxShadow: `inset 0 0 0 1px rgba(${ar}, ${ag}, ${ab}, 0.34)`,
            }
          : ROW_CONTENT_VISIBILITY
      }
      className={`group grid grid-cols-[26px_minmax(0,1fr)_auto] md:grid-cols-[34px_minmax(240px,2.2fr)_minmax(140px,1fr)_68px_124px] items-center gap-3 md:gap-4 px-2.5 sm:px-3.5 py-2 rounded-xl transition-colors duration-150 ${
        isCurrent ? '' : 'hover:bg-white/[0.06]'
      }`}
    >
      {/* Track number */}
      <div className="flex items-center justify-center">
        <span
          className="font-mono text-xs tabular-nums transition-opacity"
          style={isCurrent ? { color: `rgb(${ar}, ${ag}, ${ab})`, fontWeight: 700 } : { color: 'rgba(255,255,255,0.44)' }}
        >
          {track.trackNumber ?? index + 1}
        </span>
      </div>

      {/* Cover thumbnail + Title */}
      <div className="flex items-center gap-3 min-w-0">
        <button
          type="button"
          onClick={() => onPlayRow(track, false)}
          aria-label={
            isCurrent && isPlaying
              ? `Pausar "${track.title}"`
              : `Reproducir "${track.title}"`
          }
          className="relative h-11 w-11 shrink-0 rounded-lg overflow-hidden bg-white/[0.06] ring-1 ring-white/10 shadow-md shadow-black/35 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60"
        >
          <img
            src={thumbSrc}
            alt=""
            referrerPolicy="no-referrer"
            loading="lazy"
            onError={(e) => {
              const img = e.currentTarget;
              if (heroCover && img.src !== heroCover && !img.dataset.triedHero) {
                img.dataset.triedHero = '1';
                img.src = heroCover;
              } else if (img.src !== window.location.origin + FALLBACK_ART) {
                img.src = FALLBACK_ART;
              }
            }}
            className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-105"
          />
          <span
            className={`absolute inset-0 flex items-center justify-center bg-black/45 transition-opacity duration-150 ${
              isCurrent ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
            }`}
          >
            {isCurrent && isPlaying ? (
              <Pause className="h-4 w-4 text-white fill-current drop-shadow" />
            ) : (
              <Play className="h-4 w-4 text-white fill-current ml-0.5 drop-shadow" />
            )}
          </span>
        </button>

        <div className="min-w-0 flex flex-col justify-center">
          <button
            type="button"
            onClick={() => onPlayRow(track, true)}
            style={isCurrent ? { color: `rgb(${ar}, ${ag}, ${ab})` } : undefined}
            className={`block text-left text-sm sm:text-[15px] font-semibold truncate w-full transition-colors ${
              isCurrent ? '' : 'text-white/95 group-hover:text-white'
            }`}
          >
            {track.title}
          </button>
          <span className="md:hidden text-xs text-white/55 truncate">{track.artist}</span>
          {hasSubInfo && (
            <div className="flex flex-wrap items-center gap-x-1.5 text-xs text-white/55 mt-0.5">
              {hasCollabs && track.collaborators && (
                <span className="truncate">
                  con{' '}
                  {track.collaborators.map((collab, cIdx) => {
                    const isMorad = collab.trim().toLowerCase() === 'morad';
                    return (
                      <span key={collab}>
                        {cIdx > 0 ? ', ' : ''}
                        {isMorad ? (
                          <span className="text-white/75">{collab}</span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => onOpenArtist(collab)}
                            className="text-white/75 hover:text-white hover:underline"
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
                <span className="text-[11px] text-white/45 truncate">
                  {hasCollabs ? '· ' : ''}
                  Single ({track.singleReleaseDate || track.year})
                </span>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Artist column */}
      <div className="hidden md:block text-sm text-white/60 truncate">
        <button
          type="button"
          onClick={() => onOpenArtist(track.artist, track.artistBrowseId ?? artistId)}
          className="hover:text-white hover:underline truncate max-w-full text-left transition-colors"
        >
          {track.artist}
        </button>
        {hasCollabs && track.collaborators && (
          <span className="text-xs text-white/45 truncate"> · {track.collaborators.join(', ')}</span>
        )}
      </div>

      {/* Duration column */}
      <div className="hidden md:block text-right font-mono text-xs tabular-nums text-white/50">
        {formatDuration(track.durationSec)}
      </div>

      {/* Actions */}
      <div className="flex items-center justify-end gap-0.5 sm:gap-1 shrink-0">
        <span className="md:hidden font-mono text-[11px] tabular-nums text-white/50 mr-1">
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
              ? 'text-[#FB7185] hover:bg-white/10'
              : 'text-white/50 hover:text-white hover:bg-white/10'
          }`}
        >
          <Heart className={`h-4 w-4 ${isFav ? 'fill-current' : ''}`} />
        </button>
        <button
          type="button"
          onClick={() => onToggleOffline(track)}
          disabled={isDownloading}
          title={
            isOffline
              ? 'Guardada offline (pulsa para eliminar)'
              : 'Descargar pista offline (audio + .lrc)'
          }
          aria-label={
            isOffline
              ? `Eliminar "${track.title}" de descargas offline`
              : `Descargar "${track.title}" offline`
          }
          className={`h-9 w-9 rounded-lg flex items-center justify-center transition-colors ${
            isOffline
              ? 'text-emerald-300 hover:bg-white/10'
              : 'text-white/50 hover:text-white hover:bg-white/10'
          }`}
        >
          {isDownloading ? (
            <Loader2 className="h-4 w-4 animate-spin text-[#C084FC]" aria-hidden="true" />
          ) : isOffline ? (
            <Check className="h-4 w-4" aria-hidden="true" />
          ) : (
            <Download className="h-4 w-4" aria-hidden="true" />
          )}
        </button>
        <button
          type="button"
          onClick={() => onOpenAddToPlaylist(track)}
          aria-label={`Añadir "${track.title}" a una lista`}
          className="h-9 w-9 rounded-lg flex items-center justify-center text-white/50 hover:text-white hover:bg-white/10 transition-colors"
        >
          <ListPlus className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
});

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
  const initialCached = readAlbumCache(getAlbumCacheKey(albumId, albumTitle, artistName));
  const [resolvedTitle, setResolvedTitle] = useState(initialCached?.title || albumTitle);
  const [resolvedCover, setResolvedCover] = useState(initialCached?.coverUrl || coverUrl);
  const [resolvedDate, setResolvedDate] = useState(initialCached?.releaseDate || '');
  const [resolvedGenre, setResolvedGenre] = useState(initialCached?.genre || '');
  const [tracks, setTracks] = useState<Track[]>(initialCached?.tracks || []);
  const [loading, setLoading] = useState(!initialCached);
  const [errorMsg, setErrorMsg] = useState('');
  const [palette, setPalette] = useState<AdaptivePalette>(NEUTRAL_ALBUM_PALETTE);

  const favSet = useMemo(() => new Set(favoriteIds), [favoriteIds]);

  const loadAlbum = useCallback(
    async (signal?: AbortSignal) => {
      const key = getAlbumCacheKey(albumId, albumTitle, artistName);
      const cached = readAlbumCache(key);
      if (cached) {
        setResolvedTitle(cached.title);
        if (cached.coverUrl) setResolvedCover(cached.coverUrl);
        setResolvedDate(cached.releaseDate);
        setResolvedGenre(cached.genre);
        setTracks(cached.tracks);
        setErrorMsg('');
        setLoading(false);
        return;
      }
      setLoading(true);
      setErrorMsg('');
      try {
        const inflight = albumInFlight.get(key);
        if (inflight) {
          const prefetched = await inflight;
          if (signal?.aborted) return;
          if (prefetched) {
            setResolvedTitle(prefetched.title);
            if (prefetched.coverUrl) setResolvedCover(prefetched.coverUrl);
            setResolvedDate(prefetched.releaseDate);
            setResolvedGenre(prefetched.genre);
            setTracks(prefetched.tracks);
            setLoading(false);
            return;
          }
        }
        const params = new URLSearchParams({
          id: albumId,
          title: albumTitle,
          artist: artistName,
        });
        const res = await fetch(`/api/music/album?${params.toString()}`, { signal });
        if (!res.ok) throw new Error('Error al cargar el álbum');
        const data = (await res.json()) as {
          title?: string;
          coverUrl?: string;
          releaseDate?: string;
          genre?: string;
          tracks?: Track[];
        };
        if (signal?.aborted) return;
        const next: CachedAlbumData = {
          title: data.title || albumTitle,
          coverUrl: data.coverUrl || coverUrl,
          releaseDate: data.releaseDate || '',
          genre: data.genre || '',
          tracks: Array.isArray(data.tracks) ? ensureUniqueTrackIds(data.tracks) : [],
          savedAt: Date.now(),
        };
        writeAlbumCache(key, next);
        setResolvedTitle(next.title);
        if (next.coverUrl) setResolvedCover(next.coverUrl);
        setResolvedDate(next.releaseDate);
        setResolvedGenre(next.genre);
        setTracks(next.tracks);
      } catch (err) {
        if ((err as { name?: string })?.name === 'AbortError' || signal?.aborted) return;
        setErrorMsg(`No pudimos cargar las canciones de "${albumTitle}".`);
        setTracks([]);
      } finally {
        if (!signal?.aborted) setLoading(false);
      }
    },
    [albumId, albumTitle, artistName, coverUrl],
  );

  useEffect(() => {
    const controller = new AbortController();
    const cached = readAlbumCache(getAlbumCacheKey(albumId, albumTitle, artistName));
    if (cached) {
      setResolvedTitle(cached.title);
      setResolvedCover(cached.coverUrl || coverUrl);
      setResolvedDate(cached.releaseDate);
      setResolvedGenre(cached.genre);
      setTracks(cached.tracks);
      setErrorMsg('');
      setLoading(false);
    } else {
      setResolvedTitle(albumTitle);
      setResolvedCover(coverUrl);
      setResolvedDate('');
      setResolvedGenre('');
      void loadAlbum(controller.signal);
    }
    return () => controller.abort();
  }, [albumId, albumTitle, artistName, coverUrl, loadAlbum]);

  useEffect(() => {
    if (tracks.length === 0) return;
    requestBatchYtPrewarm(tracks.slice(0, 25));
  }, [tracks]);

  const heroCover = resolvedCover || tracks[0]?.coverUrl || FALLBACK_ART;

  useEffect(() => {
    let active = true;
    if (!heroCover || heroCover === FALLBACK_ART) {
      setPalette(NEUTRAL_ALBUM_PALETTE);
      return;
    }
    void extractAdaptivePalette(heroCover).then((next) => {
      if (active) setPalette(next);
    });
    return () => {
      active = false;
    };
  }, [heroCover]);

  const totalDurationSec = useMemo(
    () => tracks.reduce((sum, t) => sum + (t.durationSec || 0), 0),
    [tracks],
  );

  const handlePlayRow = useCallback(
    (track: Track, openLyrics: boolean) => {
      onPlayTrack(track, tracks, openLyrics);
    },
    [onPlayTrack, tracks],
  );

  const [offlineIds, setOfflineIds] = useState<Set<string>>(() => new Set(getOfflineTrackIds()));
  const [downloadingIds, setDownloadingIds] = useState<Set<string>>(() => new Set());
  const [albumProgress, setAlbumProgress] = useState<OfflineAlbumProgress | null>(null);
  const [offlineToast, setOfflineToast] = useState('');
  const albumAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    const sync = () => setOfflineIds(new Set(getOfflineTrackIds()));
    sync();
    return subscribeOfflineCache(sync);
  }, []);

  useEffect(() => {
    return () => {
      albumAbortRef.current?.abort();
    };
  }, []);

  const showOfflineToast = useCallback((msg: string) => {
    setOfflineToast(msg);
    window.setTimeout(() => {
      setOfflineToast((curr) => (curr === msg ? '' : curr));
    }, 3400);
  }, []);

  const handleToggleOfflineTrack = useCallback(
    async (track: Track) => {
      if (offlineIds.has(track.id)) {
        await removeOfflineTrack(track.id);
        showOfflineToast(`Eliminada "${track.title}" de descargas offline.`);
        return;
      }
      setDownloadingIds((prev) => new Set(prev).add(track.id));
      try {
        await downloadTrackOffline(track);
        showOfflineToast(`"${track.title}" guardada offline con portada y letra.`);
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'No se pudo descargar la canción.';
        showOfflineToast(msg);
      } finally {
        setDownloadingIds((prev) => {
          const next = new Set(prev);
          next.delete(track.id);
          return next;
        });
      }
    },
    [offlineIds, showOfflineToast],
  );

  const allTracksOffline =
    tracks.length > 0 && tracks.every((t) => offlineIds.has(t.id));

  const handleDownloadWholeAlbum = useCallback(async () => {
    if (tracks.length === 0) return;
    if (albumProgress?.active) {
      albumAbortRef.current?.abort();
      return;
    }
    const ctrl = new AbortController();
    albumAbortRef.current = ctrl;
    setAlbumProgress({
      active: true,
      done: 0,
      total: tracks.length,
      currentTitle: tracks[0].title,
      currentPercent: 0,
      succeeded: 0,
      failed: 0,
    });

    const result = await downloadAlbumOffline(tracks, {
      signal: ctrl.signal,
      onProgress: (p) => setAlbumProgress(p),
    });
    albumAbortRef.current = null;
    setAlbumProgress(null);

    if (result.aborted) {
      showOfflineToast('Descarga del álbum cancelada.');
    } else if (result.failed > 0) {
      showOfflineToast(
        `Álbum offline parcial: ${result.succeeded} guardadas, ${result.failed} no disponibles.`,
      );
    } else {
      showOfflineToast(`Álbum completo guardado offline (${result.succeeded} pistas).`);
    }
  }, [tracks, albumProgress, showOfflineToast]);

  const { r: pr, g: pg, b: pb } = palette.primary;
  const { r: sr, g: sg, b: sb } = palette.secondary;
  const { r: ar, g: ag, b: ab } = palette.accent;
  const primaryLum = (0.299 * pr + 0.587 * pg + 0.114 * pb) / 255;
  const primaryBtnText = primaryLum > 0.62 ? '#0B0D14' : '#FFFFFF';

  if (loading) {
    return (
      <section aria-label={`Cargando álbum ${albumTitle}`} className="flex flex-col gap-6 animate-pulse">
        <div className="h-9 w-40 rounded-full bg-white/[0.06] border border-white/10" />
        <div className="h-56 rounded-3xl bg-white/[0.05] border border-white/10" />
        <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-3 space-y-2">
          {Array.from({ length: 6 }).map((_, idx) => (
            <div key={idx} className="h-14 rounded-xl bg-white/[0.05]" />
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
          className="inline-flex items-center gap-2 px-3.5 py-2 rounded-full border border-white/12 bg-black/35 backdrop-blur-md hover:bg-white/10 text-xs font-medium text-white/85 hover:text-white transition-colors"
        >
          <ArrowLeft className="h-3.5 w-3.5" style={{ color: `rgb(${ar}, ${ag}, ${ab})` }} aria-hidden="true" />
          <span>Volver a {artistName}</span>
        </button>
      </div>

      {/* Adaptive Album Hero */}
      <div
        className="relative overflow-hidden rounded-3xl border shadow-2xl shadow-black/45"
        style={{
          borderColor: `rgba(${ar}, ${ag}, ${ab}, 0.22)`,
          backgroundColor: 'rgba(12, 14, 20, 0.82)',
        }}
      >
        <img
          src={heroCover}
          alt=""
          referrerPolicy="no-referrer"
          className="pointer-events-none absolute inset-0 h-full w-full object-cover blur-3xl opacity-35 scale-125"
        />
        <div
          className="pointer-events-none absolute inset-0"
          style={{
            background: `linear-gradient(135deg, rgba(${pr}, ${pg}, ${pb}, 0.38) 0%, rgba(10, 12, 18, 0.72) 55%, rgba(${sr}, ${sg}, ${sb}, 0.28) 100%)`,
          }}
        />

        <div className="relative z-10 p-5 sm:p-8 flex flex-col sm:flex-row items-center sm:items-end gap-5 sm:gap-7 text-center sm:text-left">
          <div className="h-44 w-44 sm:h-52 sm:w-52 shrink-0 rounded-2xl overflow-hidden ring-1 ring-white/20 bg-black/40 shadow-[0_24px_50px_rgba(0,0,0,0.65)]">
            <img
              src={heroCover}
              alt={`Portada de ${resolvedTitle}`}
              referrerPolicy="no-referrer"
              fetchPriority="high"
              onError={(e) => {
                if (e.currentTarget.src !== window.location.origin + FALLBACK_ART) {
                  e.currentTarget.src = FALLBACK_ART;
                }
              }}
              className="h-full w-full object-cover"
            />
          </div>

          <div className="flex-1 min-w-0 flex flex-col items-center sm:items-start gap-2.5">
            <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2 text-xs">
              <Disc3 className="h-3.5 w-3.5 shrink-0" style={{ color: `rgb(${ar}, ${ag}, ${ab})` }} aria-hidden="true" />
              <span className="font-semibold" style={{ color: `rgb(${ar}, ${ag}, ${ab})` }}>
                {typeLabel || 'Álbum'}
              </span>
              {(resolvedDate || year) && (
                <>
                  <span aria-hidden="true" className="text-white/40">·</span>
                  <span className="font-mono tabular-nums text-white/80">{resolvedDate || year}</span>
                </>
              )}
              {resolvedGenre && (
                <>
                  <span aria-hidden="true" className="text-white/40">·</span>
                  <span className="text-white/80">{resolvedGenre}</span>
                </>
              )}
              {tracks.length > 0 && (
                <>
                  <span aria-hidden="true" className="text-white/40">·</span>
                  <span className="font-mono tabular-nums text-white/65">
                    {tracks.length} {tracks.length === 1 ? 'tema' : 'temas'}
                  </span>
                  <span aria-hidden="true" className="text-white/40">·</span>
                  <span className="font-mono tabular-nums text-white/65">
                    {formatDuration(totalDurationSec)}
                  </span>
                </>
              )}
            </div>

            <h2 className="font-display text-2xl sm:text-4xl lg:text-5xl font-bold tracking-tight text-white text-balance">
              {resolvedTitle}
            </h2>

            <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2 text-sm text-white/80">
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
                  style={{
                    backgroundColor: `rgb(${pr}, ${pg}, ${pb})`,
                    color: primaryBtnText,
                    boxShadow: `0 10px 26px -8px rgba(${pr}, ${pg}, ${pb}, 0.58)`,
                  }}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full hover:brightness-110 text-xs sm:text-sm font-semibold transition-all whitespace-nowrap"
                >
                  <Play className="h-4 w-4 fill-current" />
                  <span>Reproducir álbum</span>
                </button>
                <button
                  type="button"
                  onClick={() => onPlayShuffled(tracks)}
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-full border border-white/15 bg-white/[0.06] hover:bg-white/[0.12] text-white/90 text-xs sm:text-sm font-medium transition-colors whitespace-nowrap"
                >
                  <Shuffle className="h-4 w-4" style={{ color: `rgb(${ar}, ${ag}, ${ab})` }} aria-hidden="true" />
                  <span>Aleatorio</span>
                </button>
                <button
                  type="button"
                  onClick={() => onPlayTrack(tracks[0], tracks, true)}
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-full border border-white/15 bg-white/[0.06] hover:bg-white/[0.12] text-white/90 text-xs sm:text-sm font-medium transition-colors whitespace-nowrap"
                >
                  <Radio className="h-4 w-4" style={{ color: `rgb(${ar}, ${ag}, ${ab})` }} aria-hidden="true" />
                  <span>Portada y letra</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleDownloadWholeAlbum()}
                  className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-full border text-xs sm:text-sm font-medium transition-colors whitespace-nowrap ${
                    albumProgress?.active
                      ? 'border-rose-400/45 bg-rose-500/20 text-rose-100 hover:bg-rose-500/30'
                      : allTracksOffline
                        ? 'border-emerald-400/40 bg-emerald-500/15 text-emerald-100 hover:bg-emerald-500/25'
                        : 'border-white/15 bg-white/[0.06] hover:bg-white/[0.12] text-white/90'
                  }`}
                >
                  {albumProgress?.active ? (
                    <>
                      <X className="h-4 w-4" aria-hidden="true" />
                      <span>
                        Cancelar ({albumProgress.done}/{albumProgress.total} · {albumProgress.currentPercent}%)
                      </span>
                    </>
                  ) : allTracksOffline ? (
                    <>
                      <Check className="h-4 w-4" aria-hidden="true" />
                      <span>Disponible offline</span>
                    </>
                  ) : (
                    <>
                      <Download className="h-4 w-4" style={{ color: `rgb(${ar}, ${ag}, ${ab})` }} aria-hidden="true" />
                      <span>Descargar álbum</span>
                    </>
                  )}
                </button>
              </div>
            )}
            {(albumProgress?.active || offlineToast) && (
              <div className="w-full max-w-md pt-1 flex flex-col gap-1.5">
                {albumProgress?.active && (
                  <div className="h-1.5 w-full rounded-full bg-white/10 overflow-hidden">
                    <div
                      className="h-full rounded-full transition-all duration-200"
                      style={{
                        width: `${Math.min(
                          100,
                          Math.round(
                            ((albumProgress.done + albumProgress.currentPercent / 100) /
                              Math.max(1, albumProgress.total)) *
                              100,
                          ),
                        )}%`,
                        backgroundColor: `rgb(${ar}, ${ag}, ${ab})`,
                      }}
                    />
                  </div>
                )}
                {offlineToast && (
                  <p className="text-xs font-medium text-emerald-200">{offlineToast}</p>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Adaptive Glass Album Tracklist */}
      {errorMsg ? (
        <div className="rounded-2xl border border-white/10 bg-black/35 px-6 py-12 text-center flex flex-col items-center gap-3">
          <Disc3 className="h-8 w-8 text-white/60" aria-hidden="true" />
          <p className="text-sm text-white/80">{errorMsg}</p>
          <button
            type="button"
            onClick={() => void loadAlbum()}
            style={{ backgroundColor: `rgb(${pr}, ${pg}, ${pb})`, color: primaryBtnText }}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-full hover:brightness-110 text-xs font-semibold transition-all"
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Reintentar</span>
          </button>
        </div>
      ) : tracks.length === 0 ? (
        <div className="rounded-2xl border border-white/10 bg-black/35 px-6 py-12 text-center flex flex-col items-center gap-2">
          <Disc3 className="h-8 w-8 text-white/50" aria-hidden="true" />
          <p className="text-sm text-white/75">No se encontraron canciones para este lanzamiento.</p>
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          <div
            className="rounded-2xl border backdrop-blur-md p-2 sm:p-3 flex flex-col gap-0.5 shadow-xl shadow-black/25"
            style={{
              backgroundColor: 'rgba(11, 13, 20, 0.62)',
              borderColor: `rgba(${ar}, ${ag}, ${ab}, 0.14)`,
            }}
          >
            <div className="hidden md:grid grid-cols-[34px_minmax(240px,2.2fr)_minmax(140px,1fr)_68px_124px] items-center gap-4 px-3.5 py-2 text-[11px] font-semibold uppercase tracking-wider text-white/45 border-b border-white/[0.08] mb-1">
              <span className="text-center">#</span>
              <span>Canción</span>
              <span>Artista</span>
              <span className="text-right">Duración</span>
              <span className="text-right">Acciones</span>
            </div>

            {tracks.map((track, idx) => (
              <AlbumTrackRow
                key={track.id}
                track={track}
                index={idx}
                heroCover={heroCover}
                artistId={artistId}
                isCurrent={track.id === currentTrackId}
                isPlaying={track.id === currentTrackId && isPlaying}
                isFav={favSet.has(track.id)}
                isOffline={offlineIds.has(track.id)}
                isDownloading={downloadingIds.has(track.id)}
                palette={palette}
                onPlayRow={handlePlayRow}
                onToggleFavorite={onToggleFavorite}
                onOpenAddToPlaylist={onOpenAddToPlaylist}
                onToggleOffline={handleToggleOfflineTrack}
                onOpenArtist={onOpenArtist}
              />
            ))}
          </div>

          <p className="px-2 text-xs text-white/45 tabular-nums">
            {resolvedDate || year ? `${resolvedDate || year} · ` : ''}
            {tracks.length} {tracks.length === 1 ? 'canción' : 'canciones'} ·{' '}
            {formatDuration(totalDurationSec)}
          </p>
        </div>
      )}
    </section>
  );
}
