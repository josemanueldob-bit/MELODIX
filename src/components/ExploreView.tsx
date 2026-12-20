/*
 * SPDX-License-Identifier: GPL-3.0-or-later
 * Copyright (C) 2026 Colaboradores de MeloDix
 */

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  ChevronRight,
  Disc3,
  Globe2,
  Heart,
  ListPlus,
  MicVocal,
  Pause,
  Play,
  Radio,
  RefreshCw,
  Search,
  Sparkles,
  ThumbsDown,
  UserCheck,
  UserPlus,
  X,
} from 'lucide-react';
import type { ArtistAlbum, ArtistSummary, FollowedArtist, Top100CountryCode, Track } from '../types/music';
import { extractAdaptivePalette, type AdaptivePalette } from '../utils/coverColor';
import { isArtistFollowed } from '../utils/followedArtists';
import { formatDuration } from '../utils/playerLogic';
import type { HomeFeedData } from './HomeView';
import {
  SearchSuggestionsDropdown,
  useSearchSuggestions,
  type SearchSuggestionItem,
} from './SearchSuggestionsDropdown';
import { Top100CountrySection } from './Top100CountrySection';

const FALLBACK_ART = '/pwa-512x512.png';

const QUICK_TOPICS = [
  { label: 'Reguetón', query: 'Reguetón' },
  { label: 'Trap latino', query: 'Trap latino' },
  { label: 'Pop latino', query: 'Pop latino' },
  { label: 'Corridos tumbados', query: 'Corridos tumbados' },
  { label: 'Salsa y Bachata', query: 'Salsa Bachata' },
  { label: 'Rock latino', query: 'Rock latino' },
  { label: 'Funk brasileño', query: 'Funk brasileiro' },
];

type SearchSource = 'all' | 'ytmusic' | 'audius';
type TrackWithLyricMatch = Track & { lyricMatch?: string };

const CLIENT_SEARCH_CACHE_TTL_MS = 5 * 60 * 1000;
const clientSearchCache = new Map<
  string,
  { artist: ArtistSummary | null; tracks: Track[]; didYouMean: string | null; expiresAt: number }
>();

const NEUTRAL_ARTIST_PALETTE: AdaptivePalette = {
  primary: { r: 82, g: 98, b: 120 },
  secondary: { r: 52, g: 64, b: 82 },
  accent: { r: 196, g: 210, b: 228 },
  soft: { r: 236, g: 242, b: 248 },
};

const prefetchedArtists = new Set<string>();
function prefetchArtistProfile(name: string, browseId?: string): void {
  const key = `${(browseId || '').trim().toLowerCase()}|${name.trim().toLowerCase()}`;
  if (!name.trim() || prefetchedArtists.has(key)) return;
  prefetchedArtists.add(key);
  const params = new URLSearchParams();
  if (browseId) params.set('id', browseId);
  params.set('name', name);
  void fetch(`/api/music/artist?${params.toString()}`, { priority: 'low' } as RequestInit).catch(() => {});
}

interface ExploreViewProps {
  initialFeed: HomeFeedData | null;
  externalSearchRequest: { query: string; nonce: number } | null;
  defaultSource?: SearchSource;
  initialBrowseTab?: 'trending' | 'top100';
  selectedTopCountry?: Top100CountryCode;
  onChangeTopCountry?: (country: Top100CountryCode) => void;
  currentTrackId: string | null;
  isPlaying: boolean;
  favoriteIds: string[];
  dislikedTrackIds?: string[];
  followedArtists?: FollowedArtist[];
  onPlayTrack: (track: Track, queue: Track[], openLyrics?: boolean) => void;
  onStartRadio?: (track: Track) => void;
  onPrefetchTrack?: (track: Track) => void;
  onToggleFavorite: (track: Track) => void;
  onDislikeTrack?: (track: Track) => void;
  onToggleFollowArtist?: (artist: { name: string; browseId?: string; avatarUrl?: string; subtitle?: string }) => void;
  onOpenAddToPlaylist: (track: Track) => void;
  onOpenArtist: (artistName: string, artistId?: string) => void;
  onOpenAlbum?: (album: ArtistAlbum, artistName: string, artistId?: string) => void;
  onRefreshFeed: () => void;
}

export function ExploreView({
  initialFeed,
  externalSearchRequest,
  defaultSource = 'all',
  initialBrowseTab = 'trending',
  selectedTopCountry = 'es',
  onChangeTopCountry,
  currentTrackId,
  isPlaying,
  favoriteIds,
  dislikedTrackIds = [],
  followedArtists = [],
  onPlayTrack,
  onStartRadio,
  onPrefetchTrack,
  onToggleFavorite,
  onDislikeTrack,
  onToggleFollowArtist,
  onOpenAddToPlaylist,
  onOpenArtist,
  onOpenAlbum,
  onRefreshFeed,
}: ExploreViewProps) {
  const initialExtQuery = externalSearchRequest?.query?.trim() ?? '';
  const [queryInput, setQueryInput] = useState(initialExtQuery);
  const [searchFocused, setSearchFocused] = useState(false);
  const [activeQuery, setActiveQuery] = useState(initialExtQuery);
  const [sourceFilter, setSourceFilter] = useState<SearchSource>(defaultSource);
  const [browseTab, setBrowseTab] = useState<'trending' | 'top100'>(initialBrowseTab);
  const [localCountry, setLocalCountry] = useState<Top100CountryCode>(selectedTopCountry);

  useEffect(() => {
    setLocalCountry(selectedTopCountry);
  }, [selectedTopCountry]);

  useEffect(() => {
    if (initialBrowseTab) setBrowseTab(initialBrowseTab);
  }, [initialBrowseTab]);

  useEffect(() => {
    setSourceFilter(defaultSource);
  }, [defaultSource]);

  const handleSelectCountry = (c: Top100CountryCode) => {
    setLocalCountry(c);
    onChangeTopCountry?.(c);
  };

  const [matchedArtist, setMatchedArtist] = useState<ArtistSummary | null>(null);
  const [artistPalette, setArtistPalette] = useState<AdaptivePalette>(NEUTRAL_ARTIST_PALETTE);
  const [searchResults, setSearchResults] = useState<TrackWithLyricMatch[]>([]);
  const [didYouMean, setDidYouMean] = useState<string | null>(null);
  const [lyricsSearchMode, setLyricsSearchMode] = useState(false);
  const [loading, setLoading] = useState(Boolean(initialExtQuery));
  const [errorMsg, setErrorMsg] = useState('');
  const searchAbortRef = useRef<AbortController | null>(null);
  const lastExternalNonceRef = useRef<number | null>(null);
  const sourceFilterRef = useRef<SearchSource>(sourceFilter);
  sourceFilterRef.current = sourceFilter;
  const exploreSuggest = useSearchSuggestions(queryInput, searchFocused);

  useEffect(() => {
    let active = true;
    if (!matchedArtist?.avatarUrl) {
      setArtistPalette(NEUTRAL_ARTIST_PALETTE);
      return;
    }
    void extractAdaptivePalette(matchedArtist.avatarUrl).then((palette) => {
      if (active) setArtistPalette(palette);
    });
    return () => {
      active = false;
    };
  }, [matchedArtist?.avatarUrl]);

  useEffect(() => () => {
    if (searchAbortRef.current) {
      searchAbortRef.current.abort();
      searchAbortRef.current = null;
      // Allow React StrictMode remount to re-run the aborted initial external search
      lastExternalNonceRef.current = null;
    }
  }, []);

  const defaultTracks = useMemo(
    () => initialFeed?.charts ?? initialFeed?.audius ?? [],
    [initialFeed?.charts, initialFeed?.audius],
  );

  const favSet = useMemo(() => new Set(favoriteIds), [favoriteIds]);

  const runSearch = useCallback(async (q: string, source: SearchSource, byLyrics = lyricsSearchMode) => {
    const trimmed = q.trim();
    searchAbortRef.current?.abort();
    searchAbortRef.current = null;
    if (!trimmed) {
      setActiveQuery('');
      setMatchedArtist(null);
      setDidYouMean(null);
      setLoading(false);
      return;
    }
    if (byLyrics && trimmed.length < 3) {
      setErrorMsg('Escribe al menos 3 caracteres del verso que recuerdas.');
      setActiveQuery(trimmed);
      setSearchResults([]);
      setMatchedArtist(null);
      setDidYouMean(null);
      setLoading(false);
      return;
    }
    const cacheKey = `${byLyrics ? 'lyrics' : source}::${trimmed.toLowerCase()}`;
    setActiveQuery(trimmed);
    setErrorMsg('');

    const cached = clientSearchCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      setMatchedArtist(cached.artist);
      setSearchResults(cached.tracks as TrackWithLyricMatch[]);
      setDidYouMean(cached.didYouMean);
      setLoading(false);
      return;
    }

    const controller = new AbortController();
    searchAbortRef.current = controller;
    setLoading(true);
    try {
      if (byLyrics) {
        const params = new URLSearchParams({ q: trimmed });
        const res = await fetch(`/api/music/search-by-lyrics?${params.toString()}`, {
          signal: controller.signal,
        });
        if (!res.ok) throw new Error('Error de búsqueda por letra');
        const data = (await res.json()) as { tracks?: TrackWithLyricMatch[] };
        if (controller.signal.aborted) return;
        const tracks = Array.isArray(data.tracks) ? data.tracks : [];
        if (tracks.length > 0) {
          clientSearchCache.set(cacheKey, {
            artist: null,
            tracks,
            didYouMean: null,
            expiresAt: Date.now() + CLIENT_SEARCH_CACHE_TTL_MS,
          });
        }
        setMatchedArtist(null);
        setSearchResults(tracks);
        setDidYouMean(null);
        return;
      }

      const params = new URLSearchParams({ q: trimmed, source });
      const res = await fetch(`/api/music/search?${params.toString()}`, {
        signal: controller.signal,
      });
      if (!res.ok) throw new Error('Error de búsqueda');
      const data = (await res.json()) as {
        artist?: ArtistSummary | null;
        tracks?: Track[];
        didYouMean?: string | null;
      };
      if (controller.signal.aborted) return;
      const artist = data.artist ?? null;
      const tracks = Array.isArray(data.tracks) ? data.tracks : [];
      const dym =
        typeof data.didYouMean === 'string' && data.didYouMean.trim()
          ? data.didYouMean.trim()
          : null;
      if (tracks.length > 0 || artist || dym) {
        if (clientSearchCache.size > 60) {
          const oldest = clientSearchCache.keys().next().value;
          if (oldest) clientSearchCache.delete(oldest);
        }
        clientSearchCache.set(cacheKey, {
          artist,
          tracks,
          didYouMean: dym,
          expiresAt: Date.now() + CLIENT_SEARCH_CACHE_TTL_MS,
        });
      }
      setMatchedArtist(artist);
      setSearchResults(tracks);
      setDidYouMean(dym);
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') return;
      setErrorMsg('No se pudo completar la búsqueda en los servicios externos.');
      setMatchedArtist(null);
      setSearchResults([]);
      setDidYouMean(null);
    } finally {
      if (searchAbortRef.current === controller) {
        searchAbortRef.current = null;
      }
      if (!controller.signal.aborted) {
        setLoading(false);
      }
    }
  }, [lyricsSearchMode]);

  useEffect(() => {
    if (!externalSearchRequest?.query.trim()) return;
    if (lastExternalNonceRef.current === externalSearchRequest.nonce) return;
    lastExternalNonceRef.current = externalSearchRequest.nonce;
    setQueryInput(externalSearchRequest.query);
    void runSearch(externalSearchRequest.query, sourceFilterRef.current);
  }, [externalSearchRequest, runSearch]);

  const handlePickSuggestQuery = (value: string) => {
    setQueryInput(value);
    setSearchFocused(false);
    exploreSuggest.resetSelection();
    void runSearch(value, sourceFilter);
  };

  const handlePickSuggestArtist = (artist: ArtistSummary) => {
    setSearchFocused(false);
    exploreSuggest.resetSelection();
    onOpenArtist(artist.name, artist.browseId);
  };

  const handlePickSuggestItem = (item: SearchSuggestionItem) => {
    setSearchFocused(false);
    exploreSuggest.resetSelection();
    if (item.kind === 'album' && item.albumId && onOpenAlbum) {
      onOpenAlbum(
        {
          browseId: item.albumId,
          title: item.title,
          year: item.year || String(new Date().getFullYear()),
          typeLabel: 'Álbum',
          coverUrl: item.coverUrl,
        },
        item.artist,
        item.artistBrowseId,
      );
      return;
    }
    if (item.track) {
      onPlayTrack(item.track, [item.track], false);
      return;
    }
    setQueryInput(item.title);
    void runSearch(item.title, sourceFilter);
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (searchFocused && exploreSuggest.activeIndex >= 0) {
      const entry = exploreSuggest.navEntries[exploreSuggest.activeIndex];
      if (entry) {
        if (entry.kind === 'didYouMean' || entry.kind === 'query') handlePickSuggestQuery(entry.value);
        else if (entry.kind === 'artist') handlePickSuggestArtist(entry.artist);
        else handlePickSuggestItem(entry.item);
        return;
      }
    }
    setSearchFocused(false);
    exploreSuggest.resetSelection();
    void runSearch(queryInput, sourceFilter);
  };

  const handleSelectTopic = (topicQuery: string) => {
    setQueryInput(topicQuery);
    setSearchFocused(false);
    exploreSuggest.resetSelection();
    if (!topicQuery) {
      setActiveQuery('');
      setMatchedArtist(null);
      setDidYouMean(null);
      if (defaultTracks.length === 0) {
        onRefreshFeed();
      }
    } else {
      void runSearch(topicQuery, sourceFilter);
    }
  };

  const handleSourceChange = (nextSource: SearchSource) => {
    setSourceFilter(nextSource);
    if (activeQuery) {
      void runSearch(activeQuery, nextSource);
    }
  };

  const displayedTracks = activeQuery ? searchResults : defaultTracks;

  return (
    <section aria-label="Explorar música en streaming" className="flex flex-col gap-6">
      {/* Compact Search & Topic Header */}
      <div className="relative z-20 rounded-xl border border-[#2C204A] bg-gradient-to-br from-[#20133D] via-[#140E24] to-[#100B1C] p-3 sm:p-4 flex flex-col gap-2.5">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-display text-lg sm:text-xl font-bold tracking-tight text-[#F5F3FF]">
            Explorar
          </h2>
          <button
            type="button"
            onClick={() => {
              const next = !lyricsSearchMode;
              setLyricsSearchMode(next);
              setSearchFocused(false);
              if (queryInput.trim().length >= 3) {
                void runSearch(queryInput, sourceFilter, next);
              }
            }}
            aria-pressed={lyricsSearchMode}
            className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-lg border text-xs font-semibold transition-colors whitespace-nowrap ${
              lyricsSearchMode
                ? 'bg-[#9333EA] border-[#C084FC]/60 text-white'
                : 'bg-[#17102B] border-[#352759] text-[#DDD6FE] hover:bg-[#231842]'
            }`}
          >
            <MicVocal className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Buscar por letra</span>
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex items-center gap-2">
          <div className="relative flex-1 min-w-0">
            <Search
              className="h-4 w-4 text-[#8B7FA8] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="search"
              value={queryInput}
              onFocus={() => setSearchFocused(true)}
              onBlur={() => setSearchFocused(false)}
              onChange={(e) => {
                setQueryInput(e.target.value);
                setSearchFocused(true);
              }}
              onKeyDown={(e) => {
                if (e.key === 'ArrowDown') {
                  e.preventDefault();
                  setSearchFocused(true);
                  exploreSuggest.moveSelection(1);
                } else if (e.key === 'ArrowUp') {
                  e.preventDefault();
                  setSearchFocused(true);
                  exploreSuggest.moveSelection(-1);
                } else if (e.key === 'Escape') {
                  setSearchFocused(false);
                  exploreSuggest.resetSelection();
                }
              }}
              placeholder={
                lyricsSearchMode
                  ? 'Escribe un verso o frase de la canción...'
                  : 'Buscar canción o artista...'
              }
              aria-label={
                lyricsSearchMode
                  ? 'Buscar canciones por un verso de la letra'
                  : 'Buscar música en servicios de streaming'
              }
              className="w-full rounded-lg border border-[#352759] bg-[#0A0713] pl-9 pr-8 py-2 text-sm text-[#F5F3FF] placeholder:text-[#7D709E] focus:border-[#A855F7] focus:outline-none"
            />
            {queryInput && (
              <button
                type="button"
                onClick={() => handleSelectTopic('')}
                aria-label="Limpiar búsqueda en línea"
                className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-[#8B7FA8] hover:text-[#F5F3FF]"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}

            {!lyricsSearchMode && searchFocused && queryInput.trim().length >= 2 && (
              <SearchSuggestionsDropdown
                query={queryInput}
                data={exploreSuggest.data}
                loading={exploreSuggest.loading}
                showDidYouMean={exploreSuggest.showDidYouMean}
                activeIndex={exploreSuggest.activeIndex}
                onHoverIndex={exploreSuggest.setActiveIndex}
                followedArtists={followedArtists}
                onSelectQuery={handlePickSuggestQuery}
                onSelectArtist={handlePickSuggestArtist}
                onSelectItem={handlePickSuggestItem}
                onToggleFollowArtist={onToggleFollowArtist}
              />
            )}
          </div>
          <button
            type="submit"
            className="px-3.5 sm:px-4 py-2 rounded-lg bg-[#9333EA] hover:bg-[#A855F7] text-white text-sm font-semibold transition-colors whitespace-nowrap shrink-0"
          >
            Buscar
          </button>
        </form>

        {/* Single-row scrollable Quick Topic Chips */}
        <div
          className="flex items-center gap-1.5 overflow-x-auto no-scrollbar -mx-0.5 px-0.5"
          role="group"
          aria-label="Búsquedas rápidas"
        >
          {QUICK_TOPICS.map((topic) => {
            const selected =
              topic.query === '' ? activeQuery === '' : activeQuery.toLowerCase() === topic.query.toLowerCase();
            return (
              <button
                key={topic.label}
                type="button"
                onClick={() => handleSelectTopic(topic.query)}
                aria-pressed={selected}
                className={`px-2.5 py-1 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  selected
                    ? 'bg-[#251845] text-[#F5F3FF] border border-[#463178]'
                    : 'text-[#A79EC4] hover:text-[#F5F3FF] hover:bg-[#1C1333] border border-transparent'
                }`}
              >
                {topic.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Browse Tab Switch (when not searching): Tendencias vs Top 100 por país */}
      {!activeQuery && (
        <div className="flex items-center gap-2 border-b border-[#261B44] pb-2">
          <button
            type="button"
            onClick={() => setBrowseTab('trending')}
            aria-pressed={browseTab === 'trending'}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors ${
              browseTab === 'trending'
                ? 'bg-[#9333EA] text-white'
                : 'text-[#A79EC4] hover:text-white hover:bg-[#1C1333]'
            }`}
          >
            <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Tendencias</span>
          </button>
          <button
            type="button"
            onClick={() => setBrowseTab('top100')}
            aria-pressed={browseTab === 'top100'}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors ${
              browseTab === 'top100'
                ? 'bg-[#9333EA] text-white'
                : 'text-[#A79EC4] hover:text-white hover:bg-[#1C1333]'
            }`}
          >
            <Globe2 className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Top 100 por país</span>
          </button>
        </div>
      )}

      {/* Top 100 by Country */}
      {!activeQuery && browseTab === 'top100' && (
        <Top100CountrySection
          selectedCountry={localCountry}
          onChangeCountry={handleSelectCountry}
          currentTrackId={currentTrackId}
          isPlaying={isPlaying}
          favoriteIds={favoriteIds}
          dislikedTrackIds={dislikedTrackIds}
          onPlayTrack={onPlayTrack}
          onStartRadio={onStartRadio}
          onPrefetchTrack={onPrefetchTrack}
          onToggleFavorite={onToggleFavorite}
          onDislikeTrack={onDislikeTrack}
          onOpenAddToPlaylist={onOpenAddToPlaylist}
          onOpenArtist={onOpenArtist}
        />
      )}

      {/* Source Filter Bar (only when searching) */}
      {activeQuery && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar" role="group" aria-label="Filtrar proveedor">
            {(
              [
                { id: 'all', label: 'Todas las fuentes' },
                { id: 'ytmusic', label: 'Catálogo principal / HD' },
                { id: 'audius', label: 'Audius (Independiente)' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => handleSourceChange(opt.id)}
                aria-pressed={sourceFilter === opt.id}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  sourceFilter === opt.id
                    ? 'bg-[#21153D] text-[#F5F3FF] border border-[#432D75]'
                    : 'text-[#A79EC4] hover:text-[#F5F3FF] hover:bg-[#171029] border border-transparent'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <p className="font-mono text-xs tabular-nums text-[#A79EC4] shrink-0">
            {loading
              ? 'Consultando...'
              : `${displayedTracks.length} ${displayedTracks.length === 1 ? 'resultado' : 'resultados'}`}
          </p>
        </div>
      )}

      {/* Did you mean banner */}
      {!loading &&
        activeQuery &&
        didYouMean &&
        didYouMean.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '') !==
          activeQuery.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '') && (
          <div className="flex items-center gap-2 text-xs text-[#A79EC4] -mt-2">
            <Sparkles className="h-3.5 w-3.5 text-[#C084FC] shrink-0" aria-hidden="true" />
            <span>¿Quisiste decir</span>
            <button
              type="button"
              onClick={() => handlePickSuggestQuery(didYouMean)}
              className="font-semibold text-[#F5F3FF] underline decoration-[#A855F7] underline-offset-2 hover:text-[#C084FC] transition-colors"
            >
              {didYouMean}
            </button>
            <span>?</span>
          </div>
        )}

      {/* Matched Artist Card when searching an artist */}
      {!loading && activeQuery && matchedArtist && (() => {
        const { r: pr, g: pg, b: pb } = artistPalette.primary;
        const { r: sr, g: sg, b: sb } = artistPalette.secondary;
        const { r: ar, g: ag, b: ab } = artistPalette.accent;
        const primaryLum = (0.299 * pr + 0.587 * pg + 0.114 * pb) / 255;
        const playBtnText = primaryLum > 0.62 ? '#0B0D14' : '#FFFFFF';
        const openProfile = () => onOpenArtist(matchedArtist.name, matchedArtist.browseId);

        return (
          <div
            role="button"
            tabIndex={0}
            aria-label={`Abrir perfil de ${matchedArtist.name}`}
            onClick={openProfile}
            onMouseEnter={() => prefetchArtistProfile(matchedArtist.name, matchedArtist.browseId)}
            onFocus={() => prefetchArtistProfile(matchedArtist.name, matchedArtist.browseId)}
            onKeyDown={(e) => {
              if (e.target !== e.currentTarget) return;
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                openProfile();
              }
            }}
            style={{
              background: `linear-gradient(110deg, rgba(${pr}, ${pg}, ${pb}, 0.38) 0%, rgba(${sr}, ${sg}, ${sb}, 0.24) 46%, rgba(16, 18, 26, 0.88) 100%)`,
              borderColor: `rgba(${ar}, ${ag}, ${ab}, 0.36)`,
              boxShadow: `0 12px 32px -18px rgba(${pr}, ${pg}, ${pb}, 0.55)`,
            }}
            className="group relative overflow-hidden rounded-2xl border p-4 sm:p-5 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 cursor-pointer transition-all duration-200 hover:brightness-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60"
          >
            {/* Subtle blurred portrait atmosphere on the right edge */}
            {matchedArtist.avatarUrl && (
              <img
                src={matchedArtist.avatarUrl}
                alt=""
                aria-hidden="true"
                referrerPolicy="no-referrer"
                className="pointer-events-none select-none absolute right-0 top-1/2 -translate-y-1/2 h-[180%] w-1/2 object-cover opacity-[0.18] blur-2xl saturate-125"
                style={{
                  maskImage: 'linear-gradient(to left, black 10%, transparent 100%)',
                  WebkitMaskImage: 'linear-gradient(to left, black 10%, transparent 100%)',
                }}
              />
            )}

            <div className="relative z-10 flex items-center gap-4 min-w-0">
              <div
                className="h-16 w-16 sm:h-20 sm:w-20 shrink-0 rounded-full overflow-hidden border-2 shadow-lg shadow-black/45 transition-transform duration-200 group-hover:scale-[1.03]"
                style={{
                  borderColor: `rgba(${ar}, ${ag}, ${ab}, 0.72)`,
                  boxShadow: `0 0 0 4px rgba(${pr}, ${pg}, ${pb}, 0.22), 0 10px 24px -8px rgba(0,0,0,0.65)`,
                  backgroundColor: 'rgba(14, 16, 22, 0.9)',
                }}
              >
                <img
                  src={matchedArtist.avatarUrl || FALLBACK_ART}
                  alt={`Artista ${matchedArtist.name}`}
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
                <div
                  className="flex items-center gap-1.5 text-xs font-medium"
                  style={{ color: `rgb(${ar}, ${ag}, ${ab})` }}
                >
                  <UserCheck className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span className="truncate">{matchedArtist.subtitle}</span>
                </div>
                <h3 className="font-display text-xl sm:text-2xl font-bold text-white truncate tracking-tight">
                  {matchedArtist.name}
                </h3>
              </div>
            </div>

            <div className="relative z-10 flex items-center gap-2.5 shrink-0">
              {displayedTracks.length > 0 && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onPlayTrack(displayedTracks[0], displayedTracks, false);
                  }}
                  style={{
                    backgroundColor: `rgb(${pr}, ${pg}, ${pb})`,
                    color: playBtnText,
                  }}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full hover:brightness-110 text-xs font-semibold transition-all whitespace-nowrap shadow-md shadow-black/25"
                >
                  <Play className="h-3.5 w-3.5 fill-current" />
                  <span>Reproducir</span>
                </button>
              )}
              {onToggleFollowArtist && (() => {
                const isFollowing = isArtistFollowed(followedArtists, matchedArtist.name, matchedArtist.browseId);
                return (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onToggleFollowArtist({
                        name: matchedArtist.name,
                        browseId: matchedArtist.browseId,
                        avatarUrl: matchedArtist.avatarUrl,
                        subtitle: matchedArtist.subtitle,
                      });
                    }}
                    aria-pressed={isFollowing}
                    style={
                      isFollowing
                        ? {
                            borderColor: `rgba(${ar}, ${ag}, ${ab}, 0.58)`,
                            backgroundColor: `rgba(${pr}, ${pg}, ${pb}, 0.3)`,
                            color: '#FFFFFF',
                          }
                        : undefined
                    }
                    className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-full border text-xs font-semibold transition-colors whitespace-nowrap ${
                      isFollowing
                        ? 'hover:brightness-110'
                        : 'border-white/22 bg-white/10 hover:bg-white/20 text-white'
                    }`}
                  >
                    {isFollowing ? (
                      <>
                        <UserCheck className="h-3.5 w-3.5" style={{ color: `rgb(${ar}, ${ag}, ${ab})` }} aria-hidden="true" />
                        <span>Siguiendo</span>
                      </>
                    ) : (
                      <>
                        <UserPlus className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Seguir</span>
                      </>
                    )}
                  </button>
                );
              })()}
              <ChevronRight
                className="h-4 w-4 text-white/65 transition-transform duration-200 group-hover:translate-x-0.5 group-hover:text-white shrink-0 ml-0.5"
                aria-hidden="true"
              />
            </div>
          </div>
        );
      })()}

      {(!activeQuery && browseTab === 'top100') ? null : loading ? (
        <div className="rounded-xl border border-[#2C204A] bg-[#140E24] divide-y divide-[#1E1536]">
          {Array.from({ length: 6 }).map((_, idx) => (
            <div key={idx} className="px-4 py-3 flex items-center gap-4 animate-pulse">
              <div className="h-8 w-8 rounded-md bg-[#21153D]" />
              <div className="h-10 w-10 rounded-md bg-[#21153D]" />
              <div className="flex-1 space-y-2">
                <div className="h-3.5 w-48 rounded bg-[#21153D]" />
                <div className="h-3 w-32 rounded bg-[#21153D]" />
              </div>
              <div className="hidden md:block h-3 w-20 rounded bg-[#21153D]" />
            </div>
          ))}
        </div>
      ) : errorMsg && displayedTracks.length === 0 ? (
        <div className="rounded-xl border border-[#2C204A] bg-[#140E24] px-6 py-12 text-center flex flex-col items-center gap-3">
          <Disc3 className="h-7 w-7 text-[#C084FC]" aria-hidden="true" />
          <h3 className="font-display text-base font-semibold text-[#F5F3FF]">{errorMsg}</h3>
          <button
            type="button"
            onClick={() => (activeQuery ? runSearch(activeQuery, sourceFilter) : onRefreshFeed())}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#9333EA] hover:bg-[#A855F7] text-white text-xs font-semibold transition-colors"
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Reintentar</span>
          </button>
        </div>
      ) : displayedTracks.length === 0 ? (
        <div className="rounded-xl border border-[#2C204A] bg-[#140E24] px-6 py-12 text-center flex flex-col items-center gap-3">
          <Search className="h-7 w-7 text-[#C084FC]" aria-hidden="true" />
          <h3 className="font-display text-base font-semibold text-[#F5F3FF]">
            {activeQuery ? `Sin resultados para "${activeQuery}"` : 'Cargando catálogo en línea...'}
          </h3>
          {activeQuery && (
            <button
              type="button"
              onClick={() => handleSelectTopic('')}
              className="px-4 py-2 rounded-lg bg-[#9333EA] hover:bg-[#A855F7] text-white text-xs font-semibold transition-colors"
            >
              Volver al inicio
            </button>
          )}
        </div>
      ) : (
        <div className="rounded-xl border border-[#2C204A] bg-[#140E24] overflow-hidden">
          <div className="hidden md:grid grid-cols-[44px_minmax(220px,2fr)_minmax(140px,1.2fr)_150px_76px_84px] items-center gap-4 px-4 py-3 border-b border-[#2C204A] text-xs font-medium text-[#A79EC4]">
            <span className="text-center">#</span>
            <span>Título</span>
            <span>Álbum</span>
            <span>Fuente</span>
            <span className="text-right">Duración</span>
            <span className="text-right">Acciones</span>
          </div>

          <div className="divide-y divide-[#1E1536]">
            {displayedTracks.map((track, idx) => {
              const isCurrent = track.id === currentTrackId;
              const isFav = favSet.has(track.id);

              return (
                <div
                  key={track.id}
                  data-track-id={track.id}
                  onPointerDown={() => onPrefetchTrack?.(track)}
                  onMouseEnter={() => onPrefetchTrack?.(track)}
                  className={`grid grid-cols-[40px_1fr_auto] md:grid-cols-[44px_minmax(220px,2fr)_minmax(140px,1.2fr)_150px_76px_84px] items-center gap-3 md:gap-4 px-3 md:px-4 py-2.5 transition-colors ${
                    isCurrent ? 'bg-[#21153D]' : 'hover:bg-[#19112E]'
                  }`}
                >
                  <div className="flex items-center justify-center">
                    <button
                      type="button"
                      onClick={() => onPlayTrack(track, displayedTracks)}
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
                    <div className="h-10 w-10 shrink-0 rounded-md overflow-hidden bg-[#19112E] border border-[#342659] flex items-center justify-center">
                      <img
                        src={track.coverUrl || FALLBACK_ART}
                        alt={`Portada de ${track.title}`}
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
                        onClick={() => onPlayTrack(track, displayedTracks, true)}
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
                          · {track.sampleRateLabel} · {formatDuration(track.durationSec)}
                        </span>
                      </p>
                      {'lyricMatch' in track && (track as TrackWithLyricMatch).lyricMatch && (
                        <p className="text-[11px] italic text-[#C4B5FD] truncate mt-0.5">
                          “{(track as TrackWithLyricMatch).lyricMatch}”
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="hidden md:block text-sm text-[#DDD6FE] truncate">{track.album}</div>

                  <div className="hidden md:block text-xs text-[#A79EC4] truncate">
                    {track.sampleRateLabel}
                  </div>

                  <div className="hidden md:block text-right font-mono text-xs tabular-nums text-[#A79EC4]">
                    {formatDuration(track.durationSec)}
                  </div>

                  <div className="flex items-center justify-end gap-0.5">
                    {onStartRadio && (
                      <button
                        type="button"
                        onClick={() => onStartRadio(track)}
                        title="Radio similar"
                        aria-label={`Iniciar radio similar a "${track.title}"`}
                        className="hidden sm:inline-flex p-2 rounded-md text-[#8B7FA8] hover:text-[#C084FC] hover:bg-[#271947] transition-colors"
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
                        className="hidden sm:inline-flex p-2 rounded-md text-[#8B7FA8] hover:text-[#F87171] hover:bg-[#271947] transition-colors"
                      >
                        <ThumbsDown className="h-3.5 w-3.5" />
                      </button>
                    )}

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
    </section>
  );
}
