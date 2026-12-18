/*
 * SPDX-License-Identifier: GPL-3.0-or-later
 * Copyright (C) 2026 Colaboradores de MeloDix
 */

import { useEffect, useMemo, useState } from 'react';
import {
  ChevronRight,
  Disc3,
  Globe2,
  Heart,
  ListPlus,
  Music,
  Pause,
  Play,
  Search,
  Sparkles,
  Users,
  X,
} from 'lucide-react';
import type {
  LatinCatalogArtistSummary,
  LatinCatalogOverviewResponse,
  LatinCollaborationItem,
  SpanishCatalogArtistSummary,
  SpanishCatalogResponse,
  SpanishCategory,
  Track,
} from '../types/music';
import { LATIN_GENRES_LIST } from '../utils/genre';
import { formatDuration } from '../utils/playerLogic';

const FALLBACK_ART = '/assets/aistudio/Emblema_M_met_lico_ultravioleta_b5347fda.png';

type HubScope = 'latin' | 'spain' | 'collabs';
type CollabKindFilter = 'all' | 'collabs' | 'singles' | 'sessions';

const FEATURED_COUNTRIES_QUICK = [
  'Todos',
  'Destacados',
  'Puerto Rico',
  'México',
  'Colombia',
  'Argentina',
  'República Dominicana',
  'Chile',
  'Brasil',
  'Haití y Caribe francófono',
];

const SPAIN_CATEGORY_TABS: Array<{ id: 'Todas' | 'Destacados' | SpanishCategory; label: string }> = [
  { id: 'Todas', label: 'Todos' },
  { id: 'Destacados', label: 'Destacados' },
  { id: 'Urbano y Rap', label: 'Urbano y Rap' },
  { id: 'Pop', label: 'Pop' },
  { id: 'Rock', label: 'Rock' },
  { id: 'Flamenco', label: 'Flamenco' },
];

interface SpanishCatalogHubProps {
  currentTrackId?: string | null;
  isPlaying?: boolean;
  favoriteIds?: string[];
  onPlayTrack?: (track: Track, queue: Track[], openLyrics?: boolean) => void;
  onToggleFavorite?: (track: Track) => void;
  onOpenAddToPlaylist?: (track: Track) => void;
  onOpenArtist: (artistName: string, artistId?: string) => void;
}

function normalizeStr(val: string): string {
  return val
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

export function SpanishCatalogHub({
  currentTrackId = null,
  isPlaying = false,
  favoriteIds = [],
  onPlayTrack,
  onToggleFavorite,
  onOpenAddToPlaylist,
  onOpenArtist,
}: SpanishCatalogHubProps) {
  const [scope, setScope] = useState<HubScope>('latin');

  // Latin America & Caribbean state
  const [latinData, setLatinData] = useState<LatinCatalogOverviewResponse | null>(null);
  const [latinLoading, setLatinLoading] = useState(true);
  const [latinError, setLatinError] = useState('');
  const [selectedCountry, setSelectedCountry] = useState<string>('Todos');
  const [selectedGenre, setSelectedGenre] = useState<string>('Todos');
  const [latinSearch, setLatinSearch] = useState('');

  // Spain state
  const [spainData, setSpainData] = useState<SpanishCatalogResponse | null>(null);
  const [spainLoading, setSpainLoading] = useState(false);
  const [spainError, setSpainError] = useState('');
  const [spainCategory, setSpainCategory] = useState<'Todas' | 'Destacados' | SpanishCategory>('Todas');
  const [spainSearch, setSpainSearch] = useState('');

  // Singles & Collaborations state
  const [collabs, setCollabs] = useState<LatinCollaborationItem[]>([]);
  const [collabsLoading, setCollabsLoading] = useState(false);
  const [collabKind, setCollabKind] = useState<CollabKindFilter>('all');
  const [collabSearch, setCollabSearch] = useState('');

  const favSet = useMemo(() => new Set(favoriteIds), [favoriteIds]);

  // Fetch Latin catalog on mount
  useEffect(() => {
    let active = true;
    setLatinLoading(true);
    fetch('/api/catalog/latin/artists')
      .then((res) => {
        if (!res.ok) throw new Error('Error al cargar el catálogo latinoamericano');
        return res.json() as Promise<LatinCatalogOverviewResponse>;
      })
      .then((payload) => {
        if (!active) return;
        setLatinData(payload);
        setLatinError('');
      })
      .catch(() => {
        if (!active) return;
        setLatinError('No se pudo cargar el catálogo latinoamericano y caribeño.');
      })
      .finally(() => {
        if (active) setLatinLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  // Fetch Spanish catalog when needed
  useEffect(() => {
    if (scope !== 'spain' || spainData) return;
    let active = true;
    setSpainLoading(true);
    fetch('/api/catalog/spanish/artists')
      .then((res) => {
        if (!res.ok) throw new Error('Error al cargar el catálogo español');
        return res.json() as Promise<SpanishCatalogResponse>;
      })
      .then((payload) => {
        if (!active) return;
        setSpainData(payload);
        setSpainError('');
      })
      .catch(() => {
        if (!active) return;
        setSpainError('No se pudo cargar el catálogo musical español.');
      })
      .finally(() => {
        if (active) setSpainLoading(false);
      });
    return () => {
      active = false;
    };
  }, [scope, spainData]);

  // Fetch Singles & Collaborations when on collabs tab
  useEffect(() => {
    if (scope !== 'collabs') return;
    let active = true;
    setCollabsLoading(true);
    const params = new URLSearchParams({
      kind: collabKind,
      limit: '120',
    });
    if (selectedCountry !== 'Todos' && selectedCountry !== 'Destacados') {
      params.set('country', selectedCountry);
    }
    if (selectedGenre !== 'Todos') {
      params.set('genre', selectedGenre);
    }
    if (collabSearch.trim()) {
      params.set('q', collabSearch.trim());
    }
    fetch(`/api/catalog/latin/collaborations?${params.toString()}`)
      .then((res) => {
        if (!res.ok) throw new Error('Error cargando colaboraciones');
        return res.json() as Promise<{ items?: LatinCollaborationItem[] }>;
      })
      .then((payload) => {
        if (!active) return;
        setCollabs(Array.isArray(payload.items) ? payload.items : []);
      })
      .catch(() => {
        if (!active) return;
        setCollabs([]);
      })
      .finally(() => {
        if (active) setCollabsLoading(false);
      });
    return () => {
      active = false;
    };
  }, [scope, collabKind, collabSearch, selectedCountry, selectedGenre]);

  const filteredLatinArtists = useMemo(() => {
    const list = latinData?.artists ?? [];
    const q = normalizeStr(latinSearch);
    return list.filter((artist) => {
      if (selectedCountry === 'Destacados') {
        if (!artist.featured) return false;
      } else if (selectedCountry !== 'Todos') {
        if (artist.country !== selectedCountry) return false;
      }
      if (selectedGenre !== 'Todos') {
        const hasGenre =
          artist.primaryGenre === selectedGenre ||
          (artist.genres ?? []).includes(selectedGenre);
        if (!hasGenre) return false;
      }
      if (q) {
        const matchName = normalizeStr(artist.name).includes(q);
        const matchCountry = normalizeStr(artist.country).includes(q);
        const matchGenre = normalizeStr(artist.primaryGenre).includes(q);
        return matchName || matchCountry || matchGenre;
      }
      return true;
    });
  }, [latinData, selectedCountry, selectedGenre, latinSearch]);

  const featuredLatinArtists = useMemo(
    () => (latinData?.artists ?? []).filter((a) => a.featured && a.hydrated).slice(0, 12),
    [latinData],
  );

  const filteredSpainArtists = useMemo(() => {
    const list = spainData?.artists ?? [];
    const q = normalizeStr(spainSearch);
    return list.filter((artist) => {
      if (spainCategory === 'Destacados') {
        if (!artist.featured) return false;
      } else if (spainCategory !== 'Todas') {
        if (artist.category !== spainCategory) return false;
      }
      if (q) {
        return normalizeStr(artist.name).includes(q);
      }
      return true;
    });
  }, [spainData, spainCategory, spainSearch]);

  const featuredSpainArtists = useMemo(
    () => (spainData?.artists ?? []).filter((a) => a.featured),
    [spainData],
  );

  const availableCountries = useMemo(() => {
    if (latinData?.countries && latinData.countries.length > 0) {
      return latinData.countries;
    }
    return FEATURED_COUNTRIES_QUICK.filter((c) => c !== 'Todos' && c !== 'Destacados');
  }, [latinData]);

  const availableGenres = useMemo(() => {
    if (latinData?.genres && latinData.genres.length > 0) {
      return latinData.genres;
    }
    return [...LATIN_GENRES_LIST];
  }, [latinData]);

  const collabTracksQueue = useMemo(() => collabs.map((c) => c.track), [collabs]);

  return (
    <div className="flex flex-col gap-6">
      {/* Scope Selector Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          className="flex flex-wrap items-center gap-1.5"
          role="tablist"
          aria-label="Ámbito del catálogo musical"
        >
          <button
            type="button"
            role="tab"
            aria-selected={scope === 'latin'}
            onClick={() => setScope('latin')}
            className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
              scope === 'latin'
                ? 'bg-[#9333EA] text-white'
                : 'border border-[#2C204A] bg-[#140E24] text-[#C4B5FD] hover:bg-[#1E1538] hover:text-white'
            }`}
          >
            <Globe2 className="h-3.5 w-3.5" aria-hidden="true" />
            <span>
              Latinoamérica, Brasil y Haití
              {latinData ? ` (${latinData.artistCount})` : ''}
            </span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={scope === 'spain'}
            onClick={() => setScope('spain')}
            className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
              scope === 'spain'
                ? 'bg-[#9333EA] text-white'
                : 'border border-[#2C204A] bg-[#140E24] text-[#C4B5FD] hover:bg-[#1E1538] hover:text-white'
            }`}
          >
            <Disc3 className="h-3.5 w-3.5" aria-hidden="true" />
            <span>España{spainData ? ` (${spainData.artistCount})` : ' (68)'}</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={scope === 'collabs'}
            onClick={() => setScope('collabs')}
            className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
              scope === 'collabs'
                ? 'bg-[#9333EA] text-white'
                : 'border border-[#2C204A] bg-[#140E24] text-[#C4B5FD] hover:bg-[#1E1538] hover:text-white'
            }`}
          >
            <Users className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Singles y colaboraciones</span>
          </button>
        </div>
      </div>

      {/* ===================== 1. LATIN AMERICA, BRAZIL & HAITI ===================== */}
      {scope === 'latin' && (
        <>
          {latinLoading ? (
            <div className="space-y-4 animate-pulse">
              <div className="h-28 rounded-2xl border border-[#2C204A] bg-[#140E24]" />
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-4">
                {Array.from({ length: 12 }).map((_, idx) => (
                  <div key={idx} className="h-44 rounded-xl border border-[#2C204A] bg-[#140E24]" />
                ))}
              </div>
            </div>
          ) : latinError || !latinData ? (
            <div className="rounded-xl border border-[#2C204A] bg-[#140E24] px-6 py-12 text-center flex flex-col items-center gap-3">
              <Globe2 className="h-7 w-7 text-[#C084FC]" aria-hidden="true" />
              <p className="text-sm text-[#DDD6FE]">
                {latinError || 'Catálogo latinoamericano no disponible temporalmente.'}
              </p>
            </div>
          ) : (
            <div className="flex flex-col gap-6">
              {/* Filter Bar */}
              <div className="rounded-2xl border border-[#2C204A] bg-[#140E24] p-4 sm:p-5 flex flex-col gap-4">
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                  <div className="flex flex-col gap-1">
                    <h3 className="font-display text-lg sm:text-xl font-bold text-[#F5F3FF]">
                      Catálogo Musical de Latinoamérica, Brasil y Caribe Latino
                    </h3>
                    <p className="text-xs sm:text-sm text-[#A79EC4] tabular-nums">
                      {latinData.artistCount} artistas · {latinData.countries.length} países y regiones · 20 géneros musicales
                      {latinData.totalUniqueTracks > 0
                        ? ` · ${latinData.totalUniqueTracks.toLocaleString('es-ES')} canciones en caché`
                        : ''}
                    </p>
                  </div>

                  <div className="relative w-full lg:w-72">
                    <Search
                      className="h-3.5 w-3.5 text-[#8B7FA8] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                      aria-hidden="true"
                    />
                    <input
                      type="search"
                      value={latinSearch}
                      onChange={(e) => setLatinSearch(e.target.value)}
                      placeholder="Filtrar artista, país o género..."
                      aria-label="Filtrar artistas de Latinoamérica"
                      className="w-full rounded-lg border border-[#352759] bg-[#0A0713] pl-9 pr-8 py-2 text-xs text-[#F5F3FF] placeholder:text-[#7D709E] focus:border-[#A855F7] focus:outline-none"
                    />
                    {latinSearch && (
                      <button
                        type="button"
                        onClick={() => setLatinSearch('')}
                        aria-label="Limpiar filtro"
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#8B7FA8] hover:text-[#F5F3FF]"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>

                {/* Quick Country Filter Buttons + Full 21 Countries & 20 Genres Selectors */}
                <div className="flex flex-col gap-3">
                  <div
                    className="flex flex-wrap items-center gap-1.5"
                    role="group"
                    aria-label="Filtrar por país"
                  >
                    {FEATURED_COUNTRIES_QUICK.map((country) => {
                      const active = selectedCountry === country;
                      return (
                        <button
                          key={country}
                          type="button"
                          onClick={() => setSelectedCountry(country)}
                          aria-pressed={active}
                          className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                            active
                              ? 'bg-[#251845] text-[#F5F3FF] border border-[#463178]'
                              : 'text-[#A79EC4] hover:text-[#F5F3FF] hover:bg-[#1C1333] border border-transparent'
                          }`}
                        >
                          {country}
                        </button>
                      );
                    })}
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-3 pt-1 border-t border-[#241A3D]">
                    <div className="flex flex-wrap items-center gap-3">
                      <label className="flex items-center gap-2 text-xs text-[#A79EC4]">
                        <span>País (21):</span>
                        <select
                          value={selectedCountry}
                          onChange={(e) => setSelectedCountry(e.target.value)}
                          aria-label="Seleccionar país o región"
                          className="rounded-lg border border-[#352759] bg-[#0A0713] px-2.5 py-1.5 text-xs text-[#F5F3FF] focus:border-[#A855F7] focus:outline-none"
                        >
                          <option value="Todos">Todos los países</option>
                          <option value="Destacados">Artistas destacados</option>
                          {availableCountries.map((c) => (
                            <option key={c} value={c}>
                              {c}
                            </option>
                          ))}
                        </select>
                      </label>

                      <label className="flex items-center gap-2 text-xs text-[#A79EC4]">
                        <span>Género (20):</span>
                        <select
                          value={selectedGenre}
                          onChange={(e) => setSelectedGenre(e.target.value)}
                          aria-label="Seleccionar género musical"
                          className="rounded-lg border border-[#352759] bg-[#0A0713] px-2.5 py-1.5 text-xs text-[#F5F3FF] focus:border-[#A855F7] focus:outline-none"
                        >
                          <option value="Todos">Todos los géneros</option>
                          {availableGenres.map((g) => (
                            <option key={g} value={g}>
                              {g}
                            </option>
                          ))}
                        </select>
                      </label>

                      {(selectedCountry !== 'Todos' || selectedGenre !== 'Todos' || latinSearch) && (
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedCountry('Todos');
                            setSelectedGenre('Todos');
                            setLatinSearch('');
                          }}
                          className="text-xs text-[#C084FC] hover:text-white underline"
                        >
                          Restablecer filtros
                        </button>
                      )}
                    </div>

                    <span className="font-mono text-xs tabular-nums text-[#8B7FA8]">
                      {filteredLatinArtists.length}{' '}
                      {filteredLatinArtists.length === 1 ? 'artista' : 'artistas'}
                    </span>
                  </div>
                </div>
              </div>

              {/* Featured Discographies Strip */}
              {selectedCountry === 'Todos' &&
                selectedGenre === 'Todos' &&
                !latinSearch &&
                featuredLatinArtists.length > 0 && (
                  <div className="flex flex-col gap-3">
                    <div className="flex items-center gap-2 text-xs font-medium text-[#C084FC]">
                      <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Discografías destacadas listas al instante</span>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
                      {featuredLatinArtists.map((artist) => (
                        <button
                          key={artist.slug}
                          type="button"
                          onClick={() => onOpenArtist(artist.name, `lat-cat-${artist.slug}`)}
                          className="group flex items-center gap-3.5 p-3.5 rounded-xl border border-[#322258] bg-[#160F29] hover:border-[#9333EA] hover:bg-[#1C1336] text-left transition-colors"
                        >
                          <div className="h-14 w-14 shrink-0 rounded-full overflow-hidden border border-[#4C3482] bg-[#100B1C]">
                            <img
                              src={artist.avatarUrl || FALLBACK_ART}
                              alt={`Foto de ${artist.name}`}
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
                            <p className="text-sm font-bold text-[#F5F3FF] truncate group-hover:text-[#D8B4FE] transition-colors">
                              {artist.name}
                            </p>
                            <p className="text-xs text-[#A79EC4] truncate tabular-nums">
                              {artist.country} · {artist.primaryGenre} · {artist.uniqueTrackCount} pistas
                            </p>
                          </div>
                          <ChevronRight
                            className="h-4 w-4 text-[#8B7FA8] group-hover:text-[#C084FC] shrink-0 transition-colors"
                            aria-hidden="true"
                          />
                        </button>
                      ))}
                    </div>
                  </div>
                )}

              {/* Full Latin Artist Directory Grid */}
              {filteredLatinArtists.length === 0 ? (
                <div className="rounded-xl border border-[#2C204A] bg-[#140E24] px-6 py-12 text-center flex flex-col items-center gap-2">
                  <Search className="h-6 w-6 text-[#A79EC4]" aria-hidden="true" />
                  <p className="text-sm text-[#DDD6FE]">
                    No hay artistas que coincidan con los filtros seleccionados.
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-4">
                  {filteredLatinArtists.map((artist: LatinCatalogArtistSummary) => (
                    <button
                      key={artist.slug}
                      type="button"
                      onClick={() => onOpenArtist(artist.name, `lat-cat-${artist.slug}`)}
                      className="group flex flex-col gap-2.5 p-3 rounded-xl border border-[#261B42] bg-[#130D22] hover:border-[#9333EA] hover:bg-[#19112E] text-left transition-colors"
                    >
                      <div className="aspect-square w-full rounded-lg overflow-hidden border border-[#342659] bg-[#0D0818]">
                        <img
                          src={artist.avatarUrl || FALLBACK_ART}
                          alt={`Foto de ${artist.name}`}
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
                        <p className="text-sm font-semibold text-[#F5F3FF] truncate group-hover:text-[#D8B4FE] transition-colors">
                          {artist.name}
                        </p>
                        <p className="text-[11px] text-[#A79EC4] truncate">
                          {artist.country} · {artist.primaryGenre}
                        </p>
                        <p className="font-mono text-[11px] text-[#8B7FA8] truncate tabular-nums">
                          {artist.hydrated
                            ? `${artist.releaseCount} lanz. · ${artist.uniqueTrackCount} temas`
                            : 'Explorar discografía'}
                        </p>
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </>
      )}

      {/* ===================== 2. SPAIN CATALOG ===================== */}
      {scope === 'spain' && (
        <>
          {spainLoading ? (
            <div className="space-y-4 animate-pulse">
              <div className="h-24 rounded-2xl border border-[#2C204A] bg-[#140E24]" />
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-4">
                {Array.from({ length: 12 }).map((_, idx) => (
                  <div key={idx} className="h-44 rounded-xl border border-[#2C204A] bg-[#140E24]" />
                ))}
              </div>
            </div>
          ) : spainError || !spainData ? (
            <div className="rounded-xl border border-[#2C204A] bg-[#140E24] px-6 py-12 text-center flex flex-col items-center gap-3">
              <Disc3 className="h-7 w-7 text-[#C084FC]" aria-hidden="true" />
              <p className="text-sm text-[#DDD6FE]">
                {spainError || 'Catálogo español no disponible temporalmente.'}
              </p>
            </div>
          ) : (
            <div className="flex flex-col gap-6">
              <div className="rounded-2xl border border-[#2C204A] bg-[#140E24] p-4 sm:p-5 flex flex-col gap-4">
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                  <div className="flex flex-col gap-1">
                    <h3 className="font-display text-lg sm:text-xl font-bold text-[#F5F3FF]">
                      Catálogo Musical Español
                    </h3>
                    <p className="text-xs sm:text-sm text-[#A79EC4] tabular-nums">
                      {spainData.artistCount} artistas ·{' '}
                      {spainData.totalReleases.toLocaleString('es-ES')} lanzamientos ·{' '}
                      {spainData.totalUniqueTracks.toLocaleString('es-ES')} canciones verificadas
                    </p>
                  </div>

                  <div className="relative w-full lg:w-72">
                    <Search
                      className="h-3.5 w-3.5 text-[#8B7FA8] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                      aria-hidden="true"
                    />
                    <input
                      type="search"
                      value={spainSearch}
                      onChange={(e) => setSpainSearch(e.target.value)}
                      placeholder="Filtrar artista español..."
                      aria-label="Filtrar artistas del catálogo español"
                      className="w-full rounded-lg border border-[#352759] bg-[#0A0713] pl-9 pr-8 py-2 text-xs text-[#F5F3FF] placeholder:text-[#7D709E] focus:border-[#A855F7] focus:outline-none"
                    />
                    {spainSearch && (
                      <button
                        type="button"
                        onClick={() => setSpainSearch('')}
                        aria-label="Limpiar filtro de artistas"
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#8B7FA8] hover:text-[#F5F3FF]"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div
                    className="flex flex-wrap items-center gap-1.5"
                    role="group"
                    aria-label="Filtrar por categoría musical española"
                  >
                    {SPAIN_CATEGORY_TABS.map((tab) => {
                      const selected = spainCategory === tab.id;
                      return (
                        <button
                          key={tab.id}
                          type="button"
                          onClick={() => setSpainCategory(tab.id)}
                          aria-pressed={selected}
                          className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                            selected
                              ? 'bg-[#251845] text-[#F5F3FF] border border-[#463178]'
                              : 'text-[#A79EC4] hover:text-[#F5F3FF] hover:bg-[#1C1333] border border-transparent'
                          }`}
                        >
                          {tab.label}
                        </button>
                      );
                    })}
                  </div>

                  <span className="font-mono text-xs tabular-nums text-[#8B7FA8]">
                    {filteredSpainArtists.length}{' '}
                    {filteredSpainArtists.length === 1 ? 'artista' : 'artistas'}
                  </span>
                </div>
              </div>

              {spainCategory === 'Todas' && !spainSearch && featuredSpainArtists.length > 0 && (
                <div className="flex flex-col gap-3">
                  <div className="flex items-center gap-2 text-xs font-medium text-[#C084FC]">
                    <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Discografías destacadas con lanzamientos recientes</span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
                    {featuredSpainArtists.map((artist) => (
                      <button
                        key={artist.slug}
                        type="button"
                        onClick={() => onOpenArtist(artist.name, `es-cat-${artist.slug}`)}
                        className="group flex items-center gap-3.5 p-3.5 rounded-xl border border-[#322258] bg-[#160F29] hover:border-[#9333EA] hover:bg-[#1C1336] text-left transition-colors"
                      >
                        <div className="h-14 w-14 shrink-0 rounded-full overflow-hidden border border-[#4C3482] bg-[#100B1C]">
                          <img
                            src={artist.avatarUrl || FALLBACK_ART}
                            alt={`Foto de ${artist.name}`}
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
                          <p className="text-sm font-bold text-[#F5F3FF] truncate group-hover:text-[#D8B4FE] transition-colors">
                            {artist.name}
                          </p>
                          <p className="text-xs text-[#A79EC4] truncate tabular-nums">
                            {artist.category} · {artist.albumCount}{' '}
                            {artist.albumCount === 1 ? 'álbum' : 'álbumes'} ·{' '}
                            {artist.uniqueTrackCount} pistas
                          </p>
                        </div>
                        <ChevronRight
                          className="h-4 w-4 text-[#8B7FA8] group-hover:text-[#C084FC] shrink-0 transition-colors"
                          aria-hidden="true"
                        />
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {filteredSpainArtists.length === 0 ? (
                <div className="rounded-xl border border-[#2C204A] bg-[#140E24] px-6 py-12 text-center flex flex-col items-center gap-2">
                  <Search className="h-6 w-6 text-[#A79EC4]" aria-hidden="true" />
                  <p className="text-sm text-[#DDD6FE]">
                    No hay artistas españoles que coincidan con "{spainSearch}".
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-4">
                  {filteredSpainArtists.map((artist: SpanishCatalogArtistSummary) => (
                    <button
                      key={artist.slug}
                      type="button"
                      onClick={() => onOpenArtist(artist.name, `es-cat-${artist.slug}`)}
                      className="group flex flex-col gap-2.5 p-3 rounded-xl border border-[#261B42] bg-[#130D22] hover:border-[#9333EA] hover:bg-[#19112E] text-left transition-colors"
                    >
                      <div className="aspect-square w-full rounded-lg overflow-hidden border border-[#342659] bg-[#0D0818]">
                        <img
                          src={artist.avatarUrl || FALLBACK_ART}
                          alt={`Foto de ${artist.name}`}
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
                        <p className="text-sm font-semibold text-[#F5F3FF] truncate group-hover:text-[#D8B4FE] transition-colors">
                          {artist.name}
                        </p>
                        <p className="text-[11px] text-[#9687BC] truncate">{artist.category}</p>
                        <p className="font-mono text-[11px] text-[#8B7FA8] truncate tabular-nums">
                          {artist.releaseCount} lanz. · {artist.uniqueTrackCount} temas
                        </p>
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </>
      )}

      {/* ===================== 3. SINGLES & COLLABORATIONS ===================== */}
      {scope === 'collabs' && (
        <div className="flex flex-col gap-5">
          <div className="rounded-2xl border border-[#2C204A] bg-[#140E24] p-4 sm:p-5 flex flex-col gap-4">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
              <div className="flex flex-col gap-1">
                <h3 className="font-display text-lg sm:text-xl font-bold text-[#F5F3FF]">
                  Singles independientes, colaboraciones y sesiones
                </h3>
                <p className="text-xs sm:text-sm text-[#A79EC4]">
                  Explora lanzamientos sueltos, duetos, sessions, remixes y freestyles vinculados a sus artistas.
                </p>
              </div>

              <div className="relative w-full lg:w-72">
                <Search
                  className="h-3.5 w-3.5 text-[#8B7FA8] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                  aria-hidden="true"
                />
                <input
                  type="search"
                  value={collabSearch}
                  onChange={(e) => setCollabSearch(e.target.value)}
                  placeholder="Filtrar canción o colaborador..."
                  aria-label="Filtrar singles y colaboraciones"
                  className="w-full rounded-lg border border-[#352759] bg-[#0A0713] pl-9 pr-8 py-2 text-xs text-[#F5F3FF] placeholder:text-[#7D709E] focus:border-[#A855F7] focus:outline-none"
                />
                {collabSearch && (
                  <button
                    type="button"
                    onClick={() => setCollabSearch('')}
                    aria-label="Limpiar búsqueda"
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#8B7FA8] hover:text-[#F5F3FF]"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Tipo de lanzamiento">
                {(
                  [
                    { id: 'all', label: 'Todos' },
                    { id: 'collabs', label: 'Colaboraciones' },
                    { id: 'singles', label: 'Singles independientes' },
                    { id: 'sessions', label: 'Sessions / Remix / Freestyle' },
                  ] as Array<{ id: CollabKindFilter; label: string }>
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setCollabKind(tab.id)}
                    aria-pressed={collabKind === tab.id}
                    className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                      collabKind === tab.id
                        ? 'bg-[#251845] text-[#F5F3FF] border border-[#463178]'
                        : 'text-[#A79EC4] hover:text-[#F5F3FF] hover:bg-[#1C1333] border border-transparent'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              <span className="font-mono text-xs tabular-nums text-[#8B7FA8]">
                {collabs.length} lanzamientos
              </span>
            </div>
          </div>

          {collabsLoading ? (
            <div className="rounded-xl border border-[#2C204A] bg-[#140E24] divide-y divide-[#1E1536]">
              {Array.from({ length: 6 }).map((_, idx) => (
                <div key={idx} className="px-4 py-3 flex items-center gap-4 animate-pulse">
                  <div className="h-10 w-10 rounded-md bg-[#21153D]" />
                  <div className="flex-1 space-y-2">
                    <div className="h-3.5 w-48 rounded bg-[#21153D]" />
                    <div className="h-3 w-32 rounded bg-[#21153D]" />
                  </div>
                </div>
              ))}
            </div>
          ) : collabs.length === 0 ? (
            <div className="rounded-xl border border-[#2C204A] bg-[#140E24] px-6 py-12 text-center flex flex-col items-center gap-2">
              <Music className="h-6 w-6 text-[#C084FC]" aria-hidden="true" />
              <p className="text-sm text-[#DDD6FE]">
                Sin colaboraciones ni singles para ese filtro todavía. Abre el perfil de cualquier artista para actualizar su discografía.
              </p>
            </div>
          ) : (
            <div className="rounded-xl border border-[#2C204A] bg-[#140E24] divide-y divide-[#1E1536] overflow-hidden">
              {collabs.map((item, idx) => {
                const track = item.track;
                const isCurrent = track.id === currentTrackId;
                const isFav = favSet.has(track.id);
                return (
                  <div
                    key={`${track.id}-${idx}`}
                    className={`grid grid-cols-[40px_1fr_auto] md:grid-cols-[44px_minmax(220px,2fr)_minmax(150px,1.2fr)_110px_76px_84px] items-center gap-3 md:gap-4 px-3 md:px-4 py-2.5 transition-colors ${
                      isCurrent ? 'bg-[#21153D]' : 'hover:bg-[#19112E]'
                    }`}
                  >
                    <div className="flex items-center justify-center">
                      <button
                        type="button"
                        onClick={() => onPlayTrack?.(track, collabTracksQueue, false)}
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
                          onClick={() =>
                            onPlayTrack
                              ? onPlayTrack(track, collabTracksQueue, true)
                              : onOpenArtist(track.artist, track.artistBrowseId)
                          }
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
                          <span className="md:hidden">
                            {' '}
                            · {item.country} · {formatDuration(track.durationSec)}
                          </span>
                        </p>
                      </div>
                    </div>

                    <div className="hidden md:block text-sm text-[#DDD6FE] truncate">
                      {track.album}
                    </div>

                    <div className="hidden md:block text-xs text-[#9687BC] truncate">
                      {item.country} · {track.collaborators && track.collaborators.length > 0 ? 'Colaboración' : item.releaseType}
                    </div>

                    <div className="hidden md:block text-right font-mono text-xs tabular-nums text-[#A79EC4]">
                      {formatDuration(track.durationSec)}
                    </div>

                    <div className="flex items-center justify-end gap-1">
                      {onToggleFavorite && (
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
                      )}
                      {onOpenAddToPlaylist && (
                        <button
                          type="button"
                          onClick={() => onOpenAddToPlaylist(track)}
                          aria-label={`Añadir "${track.title}" a una lista`}
                          className="p-2 rounded-md text-[#8B7FA8] hover:text-[#F5F3FF] hover:bg-[#271947] transition-colors"
                        >
                          <ListPlus className="h-4 w-4" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
