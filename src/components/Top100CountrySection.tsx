/*
 * SPDX-License-Identifier: GPL-3.0-or-later
 * Copyright (C) 2026 Colaboradores de MeloDix
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Globe2,
  Heart,
  ListPlus,
  Pause,
  Play,
  Radio,
  RefreshCw,
  Search,
  ThumbsDown,
} from 'lucide-react';
import type { Top100CountryCode, Track } from '../types/music';
import { TOP100_COUNTRIES } from '../utils/discoveryFeedback';
import { formatDuration } from '../utils/playerLogic';

const FALLBACK_ART = '/pwa-512x512.png';
const TOP100_CACHE_TTL_MS = 30 * 60 * 1000;
const top100MemCache = new Map<Top100CountryCode, { tracks: Track[]; expiresAt: number }>();

function readTop100Storage(country: Top100CountryCode): Track[] | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(`melodix_top100_v2_${country}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { tracks?: Track[]; expiresAt?: number };
    if (parsed && Array.isArray(parsed.tracks) && typeof parsed.expiresAt === 'number' && parsed.expiresAt > Date.now()) {
      return parsed.tracks;
    }
  } catch {
    // Ignore storage error
  }
  return null;
}

function writeTop100Storage(country: Top100CountryCode, tracks: Track[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      `melodix_top100_v2_${country}`,
      JSON.stringify({ tracks, expiresAt: Date.now() + TOP100_CACHE_TTL_MS }),
    );
  } catch {
    // Ignore storage quota errors
  }
}

interface Top100CountrySectionProps {
  selectedCountry: Top100CountryCode;
  onChangeCountry: (country: Top100CountryCode) => void;
  currentTrackId: string | null;
  isPlaying: boolean;
  favoriteIds: string[];
  dislikedTrackIds?: string[];
  onPlayTrack: (track: Track, queue: Track[], openLyrics?: boolean) => void;
  onStartRadio?: (track: Track) => void;
  onPrefetchTrack?: (track: Track) => void;
  onToggleFavorite: (track: Track) => void;
  onDislikeTrack?: (track: Track) => void;
  onOpenAddToPlaylist: (track: Track) => void;
  onOpenArtist: (artistName: string, artistId?: string) => void;
}

export function Top100CountrySection({
  selectedCountry,
  onChangeCountry,
  currentTrackId,
  isPlaying,
  favoriteIds,
  dislikedTrackIds = [],
  onPlayTrack,
  onStartRadio,
  onPrefetchTrack,
  onToggleFavorite,
  onDislikeTrack,
  onOpenAddToPlaylist,
  onOpenArtist,
}: Top100CountrySectionProps) {
  const [tracks, setTracks] = useState<Track[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');
  const [filterText, setFilterText] = useState('');
  const [showAll, setShowAll] = useState(false);
  const abortRef = useRef<AbortController | null>(null);

  const favSet = useMemo(() => new Set(favoriteIds), [favoriteIds]);
  const dislikedSet = useMemo(() => new Set(dislikedTrackIds), [dislikedTrackIds]);
  const activeCountryMeta =
    TOP100_COUNTRIES.find((c) => c.code === selectedCountry) ?? TOP100_COUNTRIES[0];

  const loadCountry = useCallback(async (country: Top100CountryCode, force = false) => {
    abortRef.current?.abort();
    abortRef.current = null;
    setErrorMsg('');

    if (!force) {
      const mem = top100MemCache.get(country);
      if (mem && mem.expiresAt > Date.now() && mem.tracks.length > 0) {
        setTracks(mem.tracks);
        setLoading(false);
        return;
      }
      const stored = readTop100Storage(country);
      if (stored && stored.length > 0) {
        top100MemCache.set(country, { tracks: stored, expiresAt: Date.now() + TOP100_CACHE_TTL_MS });
        setTracks(stored);
        setLoading(false);
        return;
      }
    }

    const controller = new AbortController();
    abortRef.current = controller;
    setLoading(true);
    try {
      const query = force
        ? `/api/music/top100?country=${encodeURIComponent(country)}&fresh=1`
        : `/api/music/top100?country=${encodeURIComponent(country)}`;
      const res = await fetch(query, {
        signal: controller.signal,
      });
      if (!res.ok) throw new Error('Error al cargar la lista');
      const data = (await res.json()) as { tracks?: Track[] };
      if (controller.signal.aborted) return;
      const list = Array.isArray(data.tracks) ? data.tracks : [];
      setTracks(list);
      if (list.length > 0) {
        top100MemCache.set(country, { tracks: list, expiresAt: Date.now() + TOP100_CACHE_TTL_MS });
        writeTop100Storage(country, list);
      } else {
        setErrorMsg('No se encontraron canciones para este país ahora mismo.');
      }
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') return;
      setErrorMsg('No se pudo cargar el Top 100. Inténtalo de nuevo.');
      setTracks([]);
    } finally {
      if (abortRef.current === controller) abortRef.current = null;
      if (!controller.signal.aborted) setLoading(false);
    }
  }, []);

  useEffect(() => {
    setShowAll(false);
    setFilterText('');
    void loadCountry(selectedCountry);
    return () => {
      abortRef.current?.abort();
    };
  }, [selectedCountry, loadCountry]);

  const filteredTracks = useMemo(() => {
    const q = filterText.trim().toLowerCase();
    if (!q) return tracks;
    return tracks.filter(
      (t) =>
        t.title.toLowerCase().includes(q) ||
        t.artist.toLowerCase().includes(q) ||
        t.album.toLowerCase().includes(q),
    );
  }, [tracks, filterText]);

  const visibleTracks = filterText.trim() || showAll ? filteredTracks : filteredTracks.slice(0, 25);

  return (
    <div className="flex flex-col gap-4" data-testid="top100-country-section">
      {/* Header + Play All */}
      <div className="rounded-xl border border-[#2C204A] bg-gradient-to-br from-[#231446] via-[#140E24] to-[#0E0A18] p-4 flex flex-col gap-3.5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <Globe2 className="h-4.5 w-4.5 text-[#C084FC] shrink-0" aria-hidden="true" />
              <h3 className="font-display text-lg sm:text-xl font-bold text-[#F5F3FF]">
                Top 100 · {activeCountryMeta.flag} {activeCountryMeta.label}
              </h3>
            </div>
            <p className="text-xs text-[#A79EC4] mt-0.5">
              Las {tracks.length > 0 ? tracks.length : 100} canciones más escuchadas en {activeCountryMeta.label}
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void loadCountry(selectedCountry, true)}
              disabled={loading}
              aria-label="Actualizar Top 100"
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#3B2B63] bg-[#18112C] hover:bg-[#241942] text-xs font-medium text-[#DDD6FE] transition-colors disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
              <span className="hidden sm:inline">Actualizar</span>
            </button>
            {tracks.length > 0 && (
              <button
                type="button"
                onClick={() => onPlayTrack(tracks[0], tracks)}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#9333EA] hover:bg-[#A855F7] text-white text-xs font-semibold transition-colors whitespace-nowrap"
              >
                <Play className="h-3.5 w-3.5 fill-current" />
                <span>Reproducir Top 100</span>
              </button>
            )}
          </div>
        </div>

        {/* Country selector strip */}
        <div
          className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5"
          role="group"
          aria-label="Seleccionar país"
        >
          {TOP100_COUNTRIES.map((country) => {
            const active = country.code === selectedCountry;
            return (
              <button
                key={country.code}
                type="button"
                onClick={() => onChangeCountry(country.code)}
                aria-pressed={active}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 border ${
                  active
                    ? 'bg-[#9333EA]/25 border-[#A855F7]/70 text-white'
                    : 'bg-[#120C21]/80 border-[#2C204A] text-[#B6A9D6] hover:text-white hover:bg-[#1E1438]'
                }`}
              >
                <span aria-hidden="true">{country.flag}</span>
                <span>{country.shortLabel}</span>
              </button>
            );
          })}
        </div>

        {/* Quick filter inside Top 100 */}
        {tracks.length > 0 && (
          <div className="relative max-w-sm">
            <Search
              className="h-3.5 w-3.5 text-[#8B7FA8] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="search"
              value={filterText}
              onChange={(e) => setFilterText(e.target.value)}
              placeholder={`Filtrar en el Top 100 de ${activeCountryMeta.shortLabel}...`}
              aria-label="Filtrar canciones del Top 100"
              className="w-full rounded-lg border border-[#352759] bg-[#0B0714] pl-8 pr-3 py-1.5 text-xs text-[#F5F3FF] placeholder:text-[#7D709E] focus:border-[#A855F7] focus:outline-none"
            />
          </div>
        )}
      </div>

      {/* Content */}
      {loading && tracks.length === 0 ? (
        <div className="rounded-xl border border-[#2C204A] bg-[#140E24] divide-y divide-[#1E1536]">
          {Array.from({ length: 10 }).map((_, idx) => (
            <div key={idx} className="px-4 py-3 flex items-center gap-3 animate-pulse">
              <div className="h-6 w-7 rounded bg-[#21153D]" />
              <div className="h-10 w-10 rounded-md bg-[#21153D]" />
              <div className="flex-1 space-y-1.5">
                <div className="h-3.5 w-44 rounded bg-[#21153D]" />
                <div className="h-3 w-28 rounded bg-[#21153D]" />
              </div>
            </div>
          ))}
        </div>
      ) : errorMsg && tracks.length === 0 ? (
        <div className="rounded-xl border border-[#2C204A] bg-[#140E24] px-6 py-10 text-center flex flex-col items-center gap-3">
          <p className="text-sm text-[#DDD6FE]">{errorMsg}</p>
          <button
            type="button"
            onClick={() => void loadCountry(selectedCountry, true)}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#9333EA] hover:bg-[#A855F7] text-white text-xs font-semibold"
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Reintentar</span>
          </button>
        </div>
      ) : (
        <>
          <div
            className={`rounded-xl border border-[#2C204A] bg-[#140E24] overflow-hidden transition-opacity duration-150 ${
              loading ? 'opacity-60 pointer-events-none' : 'opacity-100'
            }`}
          >
            <div className="hidden md:grid grid-cols-[50px_minmax(220px,2fr)_minmax(140px,1.2fr)_72px_136px] items-center gap-4 px-4 py-2.5 border-b border-[#2C204A] text-xs font-medium text-[#A79EC4]">
              <span className="text-center">#</span>
              <span>Canción</span>
              <span>Álbum</span>
              <span className="text-right">Dur.</span>
              <span className="text-right">Acciones</span>
            </div>

            <div className="divide-y divide-[#1E1536]">
              {visibleTracks.map((track, idx) => {
                const rank = track.trackNumber ?? idx + 1;
                const isCurrent = track.id === currentTrackId;
                const isFav = favSet.has(track.id);
                const isDisliked = dislikedSet.has(track.id);
                return (
                  <div
                    key={track.id}
                    onPointerDown={() => onPrefetchTrack?.(track)}
                    onMouseEnter={() => onPrefetchTrack?.(track)}
                    className={`grid grid-cols-[44px_1fr_auto] md:grid-cols-[50px_minmax(220px,2fr)_minmax(140px,1.2fr)_72px_136px] items-center gap-2.5 md:gap-4 px-3 md:px-4 py-2.5 transition-colors ${
                      isCurrent ? 'bg-[#21153D]' : 'hover:bg-[#19112E]'
                    } ${isDisliked ? 'opacity-45' : ''}`}
                  >
                    <button
                      type="button"
                      onClick={() => onPlayTrack(track, tracks)}
                      aria-label={
                        isCurrent && isPlaying
                          ? `Pausar "${track.title}"`
                          : `Reproducir "${track.title}"`
                      }
                      className={`h-8 w-8 mx-auto rounded-md flex items-center justify-center transition-colors ${
                        isCurrent
                          ? 'bg-[#9333EA] text-white'
                          : rank <= 3
                            ? 'text-[#E9D5FF] bg-[#2D1A57]/80 hover:bg-[#3B2273]'
                            : 'text-[#A79EC4] hover:bg-[#271947] hover:text-white'
                      }`}
                    >
                      {isCurrent && isPlaying ? (
                        <Pause className="h-3.5 w-3.5 fill-current" />
                      ) : isCurrent ? (
                        <Play className="h-3.5 w-3.5 fill-current ml-0.5" />
                      ) : (
                        <span className="font-mono text-xs font-bold tabular-nums">{rank}</span>
                      )}
                    </button>

                    <div className="flex items-center gap-3 min-w-0">
                      <div className="h-10 w-10 shrink-0 rounded-md overflow-hidden bg-[#19112E] border border-[#342659]">
                        <img
                          src={track.coverUrl || FALLBACK_ART}
                          alt={track.title}
                          loading="lazy"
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
                          onClick={() => onPlayTrack(track, tracks, true)}
                          className={`block text-left text-sm font-medium truncate w-full transition-colors ${
                            isCurrent ? 'text-[#C084FC]' : 'text-[#F5F3FF] hover:text-[#C084FC]'
                          }`}
                        >
                          {track.title}
                        </button>
                        <button
                          type="button"
                          onClick={() => onOpenArtist(track.artist, track.artistBrowseId)}
                          className="block max-w-full text-left text-xs text-[#A79EC4] hover:text-[#F5F3FF] hover:underline truncate"
                        >
                          {track.artist}
                        </button>
                      </div>
                    </div>

                    <div className="hidden md:block text-sm text-[#C7BBE3] truncate">{track.album}</div>

                    <div className="hidden md:block text-right font-mono text-xs tabular-nums text-[#8B7FA8]">
                      {formatDuration(track.durationSec)}
                    </div>

                    <div className="flex items-center justify-end gap-0.5">
                      {onStartRadio && (
                        <button
                          type="button"
                          onClick={() => onStartRadio(track)}
                          title="Radio similar"
                          aria-label={`Iniciar radio similar a "${track.title}"`}
                          className="hidden sm:inline-flex p-1.5 rounded-md text-[#8B7FA8] hover:text-[#C084FC] hover:bg-[#271947] transition-colors"
                        >
                          <Radio className="h-3.5 w-3.5" />
                        </button>
                      )}
                      {onDislikeTrack && (
                        <button
                          type="button"
                          onClick={() => onDislikeTrack(track)}
                          title={isDisliked ? 'Permitir recomendación' : 'No me interesa'}
                          aria-label={isDisliked ? `Volver a recomendar "${track.title}"` : `No me interesa "${track.title}"`}
                          className={`hidden sm:inline-flex p-1.5 rounded-md transition-colors ${
                            isDisliked
                              ? 'text-[#F87171] bg-[#2D1420]'
                              : 'text-[#8B7FA8] hover:text-[#F87171] hover:bg-[#271947]'
                          }`}
                        >
                          <ThumbsDown className="h-3.5 w-3.5" />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => onToggleFavorite(track)}
                        aria-label={isFav ? `Quitar "${track.title}" de favoritos` : `Marcar "${track.title}" como favorita`}
                        className={`p-1.5 rounded-md transition-colors ${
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
                        className="p-1.5 rounded-md text-[#8B7FA8] hover:text-[#F5F3FF] hover:bg-[#271947] transition-colors"
                      >
                        <ListPlus className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {!filterText.trim() && filteredTracks.length > 25 && (
            <div className="flex justify-center">
              <button
                type="button"
                onClick={() => setShowAll((prev) => !prev)}
                className="px-5 py-2.5 rounded-full border border-[#3E2C6E] bg-[#18112C] hover:bg-[#241942] text-xs font-semibold text-[#E9D5FF] transition-colors"
              >
                {showAll ? 'Mostrar solo Top 25' : `Ver las ${filteredTracks.length} canciones`}
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
