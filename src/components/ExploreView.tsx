/*
 * SPDX-License-Identifier: GPL-3.0-or-later
 * Copyright (C) 2026 Colaboradores de MeloDix
 */

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  ChevronRight,
  Disc3,
  Heart,
  ListPlus,
  Pause,
  Play,
  Radio,
  RefreshCw,
  Search,
  UserCheck,
  X,
} from 'lucide-react';
import type { ArtistSummary, Track } from '../types/music';
import { formatDuration } from '../utils/playerLogic';
import type { HomeFeedData } from './HomeView';
import { SpanishCatalogHub } from './SpanishCatalogHub';

const FALLBACK_ART = '/assets/aistudio/Emblema_M_met_lico_ultravioleta_b5347fda.png';

const QUICK_TOPICS = [
  { label: 'Tendencias', query: '' },
  { label: 'Reguetón', query: 'Reguetón' },
  { label: 'Trap latino', query: 'Trap latino' },
  { label: 'Pop latino', query: 'Pop latino' },
  { label: 'Corridos tumbados', query: 'Corridos tumbados' },
  { label: 'Salsa y Bachata', query: 'Salsa Bachata' },
  { label: 'Rock latino', query: 'Rock latino' },
  { label: 'Funk brasileño', query: 'Funk brasileiro' },
];

type SearchSource = 'all' | 'ytmusic' | 'audius';
type ExploreTab = 'charts' | 'spain' | 'audius';

interface ExploreViewProps {
  initialFeed: HomeFeedData | null;
  externalSearchRequest: { query: string; nonce: number } | null;
  initialTabRequest?: { tab: ExploreTab; nonce: number } | null;
  defaultSource?: SearchSource;
  currentTrackId: string | null;
  isPlaying: boolean;
  favoriteIds: string[];
  onPlayTrack: (track: Track, queue: Track[], openLyrics?: boolean) => void;
  onToggleFavorite: (track: Track) => void;
  onOpenAddToPlaylist: (track: Track) => void;
  onOpenArtist: (artistName: string, artistId?: string) => void;
  onRefreshFeed: () => void;
}

export function ExploreView({
  initialFeed,
  externalSearchRequest,
  initialTabRequest,
  defaultSource = 'all',
  currentTrackId,
  isPlaying,
  favoriteIds,
  onPlayTrack,
  onToggleFavorite,
  onOpenAddToPlaylist,
  onOpenArtist,
  onRefreshFeed,
}: ExploreViewProps) {
  const [queryInput, setQueryInput] = useState('');
  const [activeQuery, setActiveQuery] = useState('');
  const [sourceFilter, setSourceFilter] = useState<SearchSource>(defaultSource);
  const [exploreTab, setExploreTab] = useState<ExploreTab>('charts');

  useEffect(() => {
    setSourceFilter(defaultSource);
  }, [defaultSource]);

  useEffect(() => {
    if (initialTabRequest?.tab) {
      setExploreTab(initialTabRequest.tab);
      setQueryInput('');
      setActiveQuery('');
    }
  }, [initialTabRequest]);

  const [matchedArtist, setMatchedArtist] = useState<ArtistSummary | null>(null);
  const [searchResults, setSearchResults] = useState<Track[]>([]);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const chartsTracks = initialFeed?.charts ?? [];
  const audiusTracks = initialFeed?.audius ?? [];

  const favSet = new Set(favoriteIds);

  const runSearch = useCallback(async (q: string, source: SearchSource) => {
    const trimmed = q.trim();
    if (!trimmed) {
      setActiveQuery('');
      setMatchedArtist(null);
      return;
    }
    setActiveQuery(trimmed);
    setLoading(true);
    setErrorMsg('');
    try {
      const params = new URLSearchParams({ q: trimmed, source });
      const res = await fetch(`/api/music/search?${params.toString()}`);
      if (!res.ok) throw new Error('Error de búsqueda');
      const data = (await res.json()) as { artist?: ArtistSummary | null; tracks?: Track[] };
      setMatchedArtist(data.artist ?? null);
      setSearchResults(Array.isArray(data.tracks) ? data.tracks : []);
    } catch {
      setErrorMsg('No se pudo completar la búsqueda en los servicios externos.');
      setMatchedArtist(null);
      setSearchResults([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (externalSearchRequest?.query.trim()) {
      setQueryInput(externalSearchRequest.query);
      void runSearch(externalSearchRequest.query, sourceFilter);
    }
  }, [externalSearchRequest, runSearch, sourceFilter]);

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    void runSearch(queryInput, sourceFilter);
  };

  const handleSelectTopic = (topicQuery: string) => {
    setQueryInput(topicQuery);
    if (!topicQuery) {
      setActiveQuery('');
      setMatchedArtist(null);
      if (chartsTracks.length === 0 && audiusTracks.length === 0) {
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

  const displayedTracks = activeQuery
    ? searchResults
    : exploreTab === 'charts'
      ? chartsTracks
      : audiusTracks;

  return (
    <section aria-label="Explorar música en streaming" className="flex flex-col gap-6">
      {/* Search & Discovery Header Card */}
      <div className="rounded-2xl border border-[#2C204A] bg-gradient-to-br from-[#20133D] via-[#140E24] to-[#100B1C] p-4 sm:p-5 flex flex-col gap-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex flex-col gap-1">
            <div className="flex items-center gap-2 text-xs text-[#C084FC]">
              <Radio className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Canciones completas · Catálogo abierto, Audio HD y Audius</span>
            </div>
            <h2 className="font-display text-xl sm:text-2xl font-bold tracking-tight text-[#F5F3FF] text-balance">
              Explora música completa sin recortes
            </h2>
            <p className="text-sm text-[#A79EC4]">
              Busca cualquier canción o artista y reprodúcela de principio a fin con letras sincronizadas.
            </p>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="flex flex-col sm:flex-row gap-2.5">
          <div className="relative flex-1">
            <Search
              className="h-4 w-4 text-[#8B7FA8] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="search"
              value={queryInput}
              onChange={(e) => setQueryInput(e.target.value)}
              placeholder="Buscar cualquier canción, artista, álbum o género..."
              aria-label="Buscar música en servicios de streaming"
              className="w-full rounded-lg border border-[#352759] bg-[#0A0713] pl-10 pr-9 py-2.5 text-sm text-[#F5F3FF] placeholder:text-[#7D709E] focus:border-[#A855F7] focus:outline-none"
            />
            {queryInput && (
              <button
                type="button"
                onClick={() => handleSelectTopic('')}
                aria-label="Limpiar búsqueda en línea"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-[#8B7FA8] hover:text-[#F5F3FF]"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>
          <button
            type="submit"
            className="px-5 py-2.5 rounded-lg bg-[#9333EA] hover:bg-[#A855F7] text-white text-sm font-semibold transition-colors whitespace-nowrap shrink-0"
          >
            Buscar en la red
          </button>
        </form>

        {/* Quick Topic Chips */}
        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Búsquedas rápidas">
          {QUICK_TOPICS.map((topic) => {
            const selected =
              topic.query === '' ? activeQuery === '' : activeQuery.toLowerCase() === topic.query.toLowerCase();
            return (
              <button
                key={topic.label}
                type="button"
                onClick={() => handleSelectTopic(topic.query)}
                aria-pressed={selected}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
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

      {/* Mode / Source Filter Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        {activeQuery ? (
          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filtrar proveedor">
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
                className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                  sourceFilter === opt.id
                    ? 'bg-[#21153D] text-[#F5F3FF] border border-[#432D75]'
                    : 'text-[#A79EC4] hover:text-[#F5F3FF] hover:bg-[#171029] border border-transparent'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Categoría de tendencias">
            <button
              type="button"
              onClick={() => setExploreTab('charts')}
              aria-pressed={exploreTab === 'charts'}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                exploreTab === 'charts'
                  ? 'bg-[#21153D] text-[#F5F3FF] border border-[#432D75]'
                  : 'text-[#A79EC4] hover:text-[#F5F3FF] hover:bg-[#171029] border border-transparent'
              }`}
            >
              Éxitos completos (Audio HD)
            </button>
            <button
              type="button"
              onClick={() => setExploreTab('spain')}
              aria-pressed={exploreTab === 'spain'}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                exploreTab === 'spain'
                  ? 'bg-[#21153D] text-[#F5F3FF] border border-[#432D75]'
                  : 'text-[#A79EC4] hover:text-[#F5F3FF] hover:bg-[#171029] border border-transparent'
              }`}
            >
              Música Española y Latinoamericana
            </button>
            <button
              type="button"
              onClick={() => setExploreTab('audius')}
              aria-pressed={exploreTab === 'audius'}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                exploreTab === 'audius'
                  ? 'bg-[#21153D] text-[#F5F3FF] border border-[#432D75]'
                  : 'text-[#A79EC4] hover:text-[#F5F3FF] hover:bg-[#171029] border border-transparent'
              }`}
            >
              Tendencias independientes (Audius)
            </button>
          </div>
        )}

        {activeQuery || exploreTab !== 'spain' ? (
          <p className="font-mono text-xs tabular-nums text-[#A79EC4]">
            {loading
              ? 'Consultando...'
              : `${displayedTracks.length} ${displayedTracks.length === 1 ? 'resultado' : 'resultados'}`}
          </p>
        ) : null}
      </div>

      {/* Matched Artist Card when searching an artist */}
      {!loading && activeQuery && matchedArtist && (
        <div className="rounded-2xl border border-[#3B2A66] bg-gradient-to-r from-[#241347] via-[#170E2E] to-[#130C24] p-4 sm:p-5 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
          <button
            type="button"
            onClick={() => onOpenArtist(matchedArtist.name, matchedArtist.browseId)}
            className="flex items-center gap-4 min-w-0 text-left group"
          >
            <div className="h-16 w-16 sm:h-20 sm:w-20 shrink-0 rounded-full overflow-hidden border-2 border-[#C084FC]/60 bg-[#1B1230]">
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
              <div className="flex items-center gap-1.5 text-xs text-[#C084FC]">
                <UserCheck className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{matchedArtist.subtitle}</span>
              </div>
              <h3 className="font-display text-xl sm:text-2xl font-bold text-white truncate group-hover:text-[#E9D5FF] transition-colors">
                {matchedArtist.name}
              </h3>
            </div>
          </button>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            {displayedTracks.length > 0 && (
              <button
                type="button"
                onClick={() => onPlayTrack(displayedTracks[0], displayedTracks, false)}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#9333EA] hover:bg-[#A855F7] text-white text-xs font-semibold transition-colors whitespace-nowrap"
              >
                <Play className="h-3.5 w-3.5 fill-current" />
                <span>Reproducir</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => onOpenArtist(matchedArtist.name, matchedArtist.browseId)}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full border border-[#453175] bg-[#160E29] hover:bg-[#231742] text-[#F5F3FF] text-xs font-medium transition-colors whitespace-nowrap"
            >
              <span>Ver artista</span>
              <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>
      )}

      {/* Spanish & Latin American Music Hub */}
      {!activeQuery && exploreTab === 'spain' ? (
        <SpanishCatalogHub
          currentTrackId={currentTrackId}
          isPlaying={isPlaying}
          favoriteIds={favoriteIds}
          onPlayTrack={onPlayTrack}
          onToggleFavorite={onToggleFavorite}
          onOpenAddToPlaylist={onOpenAddToPlaylist}
          onOpenArtist={onOpenArtist}
        />
      ) : loading ? (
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
              Volver a tendencias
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
                    </div>
                  </div>

                  <div className="hidden md:block text-sm text-[#DDD6FE] truncate">{track.album}</div>

                  <div className="hidden md:block text-xs text-[#A79EC4] truncate">
                    {track.sampleRateLabel}
                  </div>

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
    </section>
  );
}
