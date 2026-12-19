/*
 * SPDX-License-Identifier: GPL-3.0-or-later
 * Copyright (C) 2026 Colaboradores de MeloDix
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import {
  BadgeCheck,
  ChevronRight,
  Play,
  Search,
  Sparkles,
  UserCheck,
  UserPlus,
} from 'lucide-react';
import type { ArtistSummary, FollowedArtist, Track } from '../types/music';
import { isArtistFollowed } from '../utils/followedArtists';

const FALLBACK_ART = '/pwa-512x512.png';
const SUGGEST_CACHE_TTL_MS = 5 * 60 * 1000;
const SUGGEST_DEBOUNCE_MS = 120;

export interface SearchSuggestionItem {
  id: string;
  kind: 'track' | 'album';
  title: string;
  subtitle: string;
  coverUrl?: string;
  artist: string;
  artistBrowseId?: string;
  albumId?: string;
  year?: string;
  track?: Track;
}

export interface SearchSuggestPayload {
  queries: string[];
  artist: ArtistSummary | null;
  items: SearchSuggestionItem[];
  didYouMean: string | null;
}

const EMPTY_PAYLOAD: SearchSuggestPayload = {
  queries: [],
  artist: null,
  items: [],
  didYouMean: null,
};

const clientSuggestCache = new Map<string, { payload: SearchSuggestPayload; expiresAt: number }>();

function normPrefix(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
}

function renderHighlightedText(text: string, query: string) {
  const normQ = normPrefix(query);
  const normT = normPrefix(text);
  if (!normQ || normT.length < normQ.length) {
    return <span className="text-[#E5E0F5]">{text}</span>;
  }
  const idx = normT.indexOf(normQ);
  if (idx === -1) {
    return <span className="text-[#E5E0F5]">{text}</span>;
  }
  const before = text.slice(0, idx);
  const match = text.slice(idx, idx + query.trim().length);
  const after = text.slice(idx + query.trim().length);
  return (
    <>
      {before && <span className="text-[#A79EC4]">{before}</span>}
      <span className="font-semibold text-[#F5F3FF]">{match}</span>
      {after && <span className="text-[#A79EC4]">{after}</span>}
    </>
  );
}

export type SuggestionNavEntry =
  | { kind: 'didYouMean'; value: string }
  | { kind: 'query'; value: string }
  | { kind: 'artist'; artist: ArtistSummary }
  | { kind: 'item'; item: SearchSuggestionItem };

export function useSearchSuggestions(query: string, enabled: boolean) {
  const [data, setData] = useState<SearchSuggestPayload>(EMPTY_PAYLOAD);
  const [loading, setLoading] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const abortRef = useRef<AbortController | null>(null);

  const trimmed = query.trim();
  const normKey = normPrefix(trimmed);

  useEffect(() => {
    setActiveIndex(-1);
    abortRef.current?.abort();
    abortRef.current = null;

    if (!enabled || normKey.length < 2) {
      setData(EMPTY_PAYLOAD);
      setLoading(false);
      return;
    }

    const cached = clientSuggestCache.get(normKey);
    if (cached && cached.expiresAt > Date.now()) {
      setData(cached.payload);
      setLoading(false);
      return;
    }

    setLoading(true);
    const timer = window.setTimeout(async () => {
      const controller = new AbortController();
      abortRef.current = controller;
      try {
        const res = await fetch(`/api/music/suggest?q=${encodeURIComponent(trimmed)}`, {
          signal: controller.signal,
        });
        if (!res.ok) throw new Error('suggest_failed');
        const json = (await res.json()) as Partial<SearchSuggestPayload>;
        if (controller.signal.aborted) return;
        const payload: SearchSuggestPayload = {
          queries: Array.isArray(json.queries) ? json.queries.slice(0, 4) : [],
          artist: json.artist ?? null,
          items: Array.isArray(json.items) ? json.items.slice(0, 2) : [],
          didYouMean: typeof json.didYouMean === 'string' && json.didYouMean.trim() ? json.didYouMean.trim() : null,
        };
        if (payload.queries.length > 0 || payload.artist || payload.items.length > 0) {
          if (clientSuggestCache.size > 80) {
            const oldest = clientSuggestCache.keys().next().value;
            if (oldest) clientSuggestCache.delete(oldest);
          }
          clientSuggestCache.set(normKey, {
            payload,
            expiresAt: Date.now() + SUGGEST_CACHE_TTL_MS,
          });
        }
        setData(payload);
      } catch (err) {
        if (err instanceof Error && err.name === 'AbortError') return;
        setData(EMPTY_PAYLOAD);
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }, SUGGEST_DEBOUNCE_MS);

    return () => {
      window.clearTimeout(timer);
      abortRef.current?.abort();
    };
  }, [enabled, normKey, trimmed]);

  const showDidYouMean = Boolean(
    data.didYouMean &&
      normPrefix(data.didYouMean) !== normKey &&
      (!data.artist || normPrefix(data.didYouMean) !== normPrefix(data.artist.name)),
  );

  const navEntries = useMemo<SuggestionNavEntry[]>(() => {
    const list: SuggestionNavEntry[] = [];
    if (showDidYouMean && data.didYouMean) {
      list.push({ kind: 'didYouMean', value: data.didYouMean });
    }
    for (const q of data.queries) {
      list.push({ kind: 'query', value: q });
    }
    if (data.artist) {
      list.push({ kind: 'artist', artist: data.artist });
    }
    for (const item of data.items) {
      list.push({ kind: 'item', item });
    }
    return list;
  }, [data, showDidYouMean]);

  const moveSelection = (delta: number) => {
    if (navEntries.length === 0) return;
    setActiveIndex((prev) => {
      if (prev === -1) return delta > 0 ? 0 : navEntries.length - 1;
      return (prev + delta + navEntries.length) % navEntries.length;
    });
  };

  const resetSelection = () => setActiveIndex(-1);

  const hasContent = navEntries.length > 0;

  return {
    data,
    loading,
    hasContent,
    showDidYouMean,
    navEntries,
    activeIndex,
    setActiveIndex,
    moveSelection,
    resetSelection,
  };
}

interface SearchSuggestionsDropdownProps {
  query: string;
  data: SearchSuggestPayload;
  loading: boolean;
  showDidYouMean: boolean;
  activeIndex: number;
  onHoverIndex: (index: number) => void;
  followedArtists?: FollowedArtist[];
  onSelectQuery: (value: string) => void;
  onSelectArtist: (artist: ArtistSummary) => void;
  onSelectItem: (item: SearchSuggestionItem) => void;
  onToggleFollowArtist?: (artist: {
    name: string;
    browseId?: string;
    avatarUrl?: string;
    subtitle?: string;
  }) => void;
  className?: string;
}

export function SearchSuggestionsDropdown({
  query,
  data,
  loading,
  showDidYouMean,
  activeIndex,
  onHoverIndex,
  followedArtists = [],
  onSelectQuery,
  onSelectArtist,
  onSelectItem,
  onToggleFollowArtist,
  className = '',
}: SearchSuggestionsDropdownProps) {
  const hasAnything =
    showDidYouMean || data.queries.length > 0 || Boolean(data.artist) || data.items.length > 0;

  if (!hasAnything && !loading) return null;

  let cursor = 0;

  return (
    <div
      role="listbox"
      aria-label="Sugerencias de búsqueda"
      onMouseDown={(e) => {
        // Keep focus on the input when clicking inside so buttons/rows fire cleanly
        e.preventDefault();
      }}
      className={`search-suggest-panel absolute left-0 right-0 top-[calc(100%+6px)] z-50 rounded-xl border border-white/15 bg-[#0C0A15] shadow-[0_20px_50px_rgba(0,0,0,0.9)] overflow-hidden backdrop-blur-2xl ${className}`}
    >
      {/* Ultra-compact desktop keyboard hint */}
      {hasAnything && (
        <div className="hidden sm:flex items-center justify-between px-2.5 py-1 border-b border-white/10 text-[10px] text-[#A79EC4]">
          <span>↑↓ Desplazarte</span>
          <span>Intro Buscar</span>
        </div>
      )}

      {!hasAnything && loading ? (
        <div className="p-2 flex flex-col gap-1.5">
          {[0, 1, 2].map((i) => (
            <div key={i} className="flex items-center gap-2.5 px-1.5 py-1 animate-pulse">
              <div className="h-5 w-5 rounded-full bg-[#241A3D]" />
              <div className="h-2.5 w-2/3 rounded bg-[#241A3D]" />
            </div>
          ))}
        </div>
      ) : (
        <div className="py-1 flex flex-col max-h-[68vh] overflow-y-auto">
          {/* Did you mean row */}
          {showDidYouMean && data.didYouMean && (() => {
            const idx = cursor++;
            const active = activeIndex === idx;
            return (
              <button
                key={`dym-${data.didYouMean}`}
                type="button"
                role="option"
                aria-selected={active}
                onMouseEnter={() => onHoverIndex(idx)}
                onClick={() => onSelectQuery(data.didYouMean!)}
                className={`w-full flex items-center gap-2 px-2.5 py-1.5 text-left text-xs transition-colors ${
                  active ? 'bg-[#21153D]' : 'hover:bg-[#19112E]'
                }`}
              >
                <Sparkles className="h-3.5 w-3.5 text-[#C084FC] shrink-0" aria-hidden="true" />
                <span className="truncate text-[#A79EC4]">
                  ¿Quisiste decir{' '}
                  <span className="font-semibold text-[#F5F3FF] underline decoration-[#A855F7]/60 underline-offset-2">
                    {data.didYouMean}
                  </span>
                  ?
                </span>
              </button>
            );
          })()}

          {/* Compact text completion rows (max 4) */}
          {data.queries.map((q) => {
            const idx = cursor++;
            const active = activeIndex === idx;
            return (
              <button
                key={`q-${q}`}
                type="button"
                role="option"
                aria-selected={active}
                onMouseEnter={() => onHoverIndex(idx)}
                onClick={() => onSelectQuery(q)}
                className={`w-full flex items-center gap-2.5 px-2.5 py-1.5 text-left text-xs transition-colors ${
                  active ? 'bg-[#21153D]' : 'hover:bg-[#19112E]'
                }`}
              >
                <span className="h-5 w-5 rounded-full bg-[#1E1536] flex items-center justify-center shrink-0">
                  <Search className="h-3 w-3 text-[#A79EC4]" aria-hidden="true" />
                </span>
                <span className="truncate">{renderHighlightedText(q, query)}</span>
              </button>
            );
          })}

          {/* Compact artist row + Follow pill */}
          {data.artist && (() => {
            const idx = cursor++;
            const active = activeIndex === idx;
            const artist = data.artist;
            const isFollowing = isArtistFollowed(followedArtists, artist.name, artist.browseId);
            return (
              <div
                key={`art-${artist.browseId}`}
                role="option"
                aria-selected={active}
                onMouseEnter={() => onHoverIndex(idx)}
                onClick={() => onSelectArtist(artist)}
                className={`mt-0.5 pt-1.5 border-t border-[#241A3D] flex items-center justify-between gap-2 px-2.5 py-1.5 cursor-pointer transition-colors ${
                  active ? 'bg-[#21153D]' : 'hover:bg-[#19112E]'
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="h-8 w-8 rounded-full overflow-hidden bg-[#1E1536] border border-[#352759] shrink-0">
                    <img
                      src={artist.avatarUrl || FALLBACK_ART}
                      alt={artist.name}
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
                    <div className="flex items-center gap-1 min-w-0">
                      <span className="text-xs font-semibold text-[#F5F3FF] truncate">
                        {artist.name}
                      </span>
                      <BadgeCheck className="h-3.5 w-3.5 text-[#C084FC] shrink-0" aria-hidden="true" />
                    </div>
                    <p className="text-[11px] text-[#A79EC4] leading-tight truncate">
                      {artist.subtitle || 'Artista'}
                    </p>
                  </div>
                </div>

                {onToggleFollowArtist && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onToggleFollowArtist({
                        name: artist.name,
                        browseId: artist.browseId,
                        avatarUrl: artist.avatarUrl,
                        subtitle: artist.subtitle,
                      });
                    }}
                    aria-pressed={isFollowing}
                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-semibold transition-colors shrink-0 ${
                      isFollowing
                        ? 'border border-[#C084FC]/60 bg-[#9333EA]/25 text-[#F3E8FF] hover:bg-[#9333EA]/35'
                        : 'bg-[#F5F3FF] text-[#0A0713] hover:bg-white'
                    }`}
                  >
                    {isFollowing ? (
                      <>
                        <UserCheck className="h-3 w-3" aria-hidden="true" />
                        <span>Siguiendo</span>
                      </>
                    ) : (
                      <>
                        <UserPlus className="h-3 w-3" aria-hidden="true" />
                        <span>Seguir</span>
                      </>
                    )}
                  </button>
                )}
              </div>
            );
          })()}

          {/* Compact album / track rows (max 2) */}
          {data.items.map((item) => {
            const idx = cursor++;
            const active = activeIndex === idx;
            return (
              <button
                key={item.id}
                type="button"
                role="option"
                aria-selected={active}
                onMouseEnter={() => onHoverIndex(idx)}
                onClick={() => onSelectItem(item)}
                className={`w-full flex items-center justify-between gap-2 px-2.5 py-1.5 text-left transition-colors ${
                  active ? 'bg-[#21153D]' : 'hover:bg-[#19112E]'
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="h-8 w-8 rounded-md overflow-hidden bg-[#1E1536] border border-[#352759] shrink-0">
                    <img
                      src={item.coverUrl || FALLBACK_ART}
                      alt={item.title}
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
                    <p className="text-xs font-medium text-[#F5F3FF] truncate">{item.title}</p>
                    <p className="text-[11px] text-[#A79EC4] leading-tight truncate">
                      {item.subtitle}
                    </p>
                  </div>
                </div>
                {item.kind === 'track' ? (
                  <Play className="h-3.5 w-3.5 text-[#A79EC4] shrink-0" aria-hidden="true" />
                ) : (
                  <ChevronRight className="h-3.5 w-3.5 text-[#A79EC4] shrink-0" aria-hidden="true" />
                )}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
