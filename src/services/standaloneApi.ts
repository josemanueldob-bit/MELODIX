/*
 * SPDX-License-Identifier: GPL-3.0-or-later
 * Copyright (C) 2026 Colaboradores de MeloDix
 */

import { LATIN_COUNTRY_GROUPS, LATIN_GENRES_20 } from '../../scripts/latinArtistsList.mjs';
import { normalizeMusicGenre } from '../utils/genre';
import {
  buildCleanStreamQuery,
  extractPrimaryArtistToken,
  isExactTrackMatch,
  normalizeMatchText,
  parseDurationText,
} from '../utils/streamMatching';

interface CapacitorGlobal {
  isNativePlatform?: () => boolean;
  Plugins?: {
    CapacitorHttp?: {
      request: (opts: {
        url: string;
        method?: string;
        headers?: Record<string, string>;
        data?: unknown;
        connectTimeout?: number;
        readTimeout?: number;
      }) => Promise<{ data: unknown; status: number }>;
    };
  };
}

interface ApiTrack {
  id: string;
  canonicalId?: string;
  trackNumber?: number;
  title: string;
  artist: string;
  collaborators?: string[];
  artistBrowseId?: string;
  album: string;
  genre: string;
  durationSec: number;
  year: number;
  releaseDate?: string;
  originallySingle?: boolean;
  singleReleaseDate?: string;
  singleTitle?: string;
  coverUrl?: string;
  sourceType: 'stream';
  streamUrl?: string;
  ytVideoId?: string;
  streamProvider: 'YouTube Music' | 'JioSaavn' | 'Audius';
  isPreview: false;
  formatLabel: string;
  sampleRateLabel: string;
}

interface ApiArtistSummary {
  browseId: string;
  name: string;
  subtitle: string;
  avatarUrl?: string;
}

interface ApiArtistAlbum {
  browseId: string;
  title: string;
  year: string;
  releaseDate?: string;
  typeLabel: string;
  trackCount?: number;
  isStandaloneSingle?: boolean;
  coverUrl?: string;
}

interface CatalogTrackRecord {
  id: string;
  canonicalId: string;
  trackNumber: number;
  title: string;
  artist: string;
  collaborators: string[];
  album: string;
  releaseId: string;
  releaseType: 'Álbum' | 'EP' | 'Single';
  releaseDate: string;
  year: number;
  durationSec: number;
  genre: string;
  coverUrl?: string;
  originallySingle?: boolean;
  singleReleaseDate?: string;
  singleTitle?: string;
}

interface CatalogReleaseRecord {
  id: string;
  title: string;
  releaseType: 'Álbum' | 'EP' | 'Single';
  releaseDate: string;
  year: number;
  genre: string;
  coverUrl?: string;
  trackCount: number;
  isStandaloneSingle?: boolean;
  tracks: CatalogTrackRecord[];
}

interface SpanishArtistRecord {
  slug: string;
  name: string;
  category: 'Urbano y Rap' | 'Pop' | 'Rock' | 'Flamenco';
  featured: boolean;
  avatarUrl: string;
  releaseCount: number;
  uniqueTrackCount: number;
  releases: CatalogReleaseRecord[];
}

interface LatinArtistRecord {
  slug: string;
  name: string;
  country: string;
  regionGroup: string;
  primaryGenre: string;
  genres: string[];
  featured: boolean;
  avatarUrl: string;
  hydrated: boolean;
  releaseCount: number;
  uniqueTrackCount: number;
  releases: CatalogReleaseRecord[];
}

const USER_AGENT =
  'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36';

export function isCapacitorNative(): boolean {
  if (typeof window === 'undefined') return false;
  const cap = (window as unknown as { Capacitor?: CapacitorGlobal }).Capacitor;
  return Boolean(cap?.isNativePlatform?.());
}

function getOriginalFetch(): typeof window.fetch {
  const win = window as unknown as { __melodixOrigFetch?: typeof window.fetch };
  return win.__melodixOrigFetch ?? window.fetch.bind(window);
}

async function httpJson<T>(
  url: string,
  options?: { method?: string; headers?: Record<string, string>; body?: unknown; timeoutMs?: number },
): Promise<T> {
  const cap = (window as unknown as { Capacitor?: CapacitorGlobal }).Capacitor;
  const capHttp = cap?.Plugins?.CapacitorHttp;
  const method = options?.method ?? 'GET';
  const headers: Record<string, string> = {
    Accept: 'application/json',
    'User-Agent': USER_AGENT,
    ...(options?.headers ?? {}),
  };
  const timeoutMs = options?.timeoutMs ?? 6500;

  if (capHttp?.request) {
    const res = await capHttp.request({
      url,
      method,
      headers,
      data: options?.body,
      connectTimeout: timeoutMs,
      readTimeout: timeoutMs,
    });
    if (res.status < 200 || res.status >= 300) {
      throw new Error(`HTTP ${res.status}`);
    }
    if (typeof res.data === 'string') {
      return JSON.parse(res.data) as T;
    }
    return res.data as T;
  }

  const orig = getOriginalFetch();
  const { signal, cleanup } = createTimeoutFetchSignal(timeoutMs);
  try {
    const res = await orig(url, {
      method,
      headers,
      body: options?.body !== undefined ? JSON.stringify(options.body) : undefined,
      signal,
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return (await res.json()) as T;
  } finally {
    cleanup();
  }
}

async function httpText(
  url: string,
  options?: { headers?: Record<string, string>; timeoutMs?: number },
): Promise<string> {
  const cap = (window as unknown as { Capacitor?: CapacitorGlobal }).Capacitor;
  const capHttp = cap?.Plugins?.CapacitorHttp;
  const headers: Record<string, string> = {
    'User-Agent': USER_AGENT,
    ...(options?.headers ?? {}),
  };
  const timeoutMs = options?.timeoutMs ?? 4500;

  if (capHttp?.request) {
    const res = await capHttp.request({
      url,
      method: 'GET',
      headers,
      connectTimeout: timeoutMs,
      readTimeout: timeoutMs,
    });
    if (res.status < 200 || res.status >= 300) {
      throw new Error(`HTTP ${res.status}`);
    }
    return typeof res.data === 'string' ? res.data : JSON.stringify(res.data ?? '');
  }

  const orig = getOriginalFetch();
  const { signal, cleanup } = createTimeoutFetchSignal(timeoutMs);
  try {
    const res = await orig(url, { method: 'GET', headers, signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.text();
  } finally {
    cleanup();
  }
}

function decodeHtmlEntitiesLocal(input: string): string {
  return String(input || '')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&#(\d+);/g, (_, num: string) => {
      const code = Number(num);
      return Number.isFinite(code) ? String.fromCharCode(code) : '';
    });
}

function createTimeoutFetchSignal(timeoutMs: number): {
  signal: AbortSignal | undefined;
  cleanup: () => void;
} {
  if (typeof AbortController === 'undefined') {
    return { signal: undefined, cleanup: () => {} };
  }
  const controller = new AbortController();
  const timer = globalThis.setTimeout(() => {
    try {
      controller.abort();
    } catch {
      // Ignore abort errors on older WebViews
    }
  }, timeoutMs);
  return {
    signal: controller.signal,
    cleanup: () => {
      globalThis.clearTimeout(timer);
    },
  };
}

function normText(input: string): string {
  return String(input || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function normAlbumKey(title: string): string {
  return String(title || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s*-\s*(single|ep)$/i, '')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function upgradeYtThumb(url: string | undefined, size = 'w544-h544'): string | undefined {
  if (!url) return undefined;
  return url.replace(/w\d+-h\d+/, size);
}

let spanishCatalogPromise: Promise<{
  generatedAt: string;
  artistCount: number;
  totalReleases: number;
  totalUniqueTracks: number;
  artists: SpanishArtistRecord[];
} | null> | null = null;

let latinCatalogPromise: Promise<{
  generatedAt: string;
  artists: LatinArtistRecord[];
} | null> | null = null;

async function loadSpanishCatalog() {
  if (!spanishCatalogPromise) {
    spanishCatalogPromise = getOriginalFetch()('/catalog-data/spanish-catalog.json')
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null);
  }
  return spanishCatalogPromise;
}

async function loadLatinCatalog() {
  if (!latinCatalogPromise) {
    latinCatalogPromise = getOriginalFetch()('/catalog-data/latin-catalog.json')
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null);
  }
  return latinCatalogPromise;
}

function mapCatalogTrack(
  tr: CatalogTrackRecord,
  artist: SpanishArtistRecord | LatinArtistRecord,
  isLatin: boolean,
): ApiTrack {
  const fallbackGenre = 'primaryGenre' in artist ? artist.primaryGenre : artist.category;
  return {
    id: tr.id,
    canonicalId: tr.canonicalId,
    trackNumber: tr.trackNumber,
    title: tr.title,
    artist: tr.artist,
    collaborators: tr.collaborators ?? [],
    artistBrowseId: isLatin ? `lat-cat-${artist.slug}` : `es-cat-${artist.slug}`,
    album: tr.album,
    genre: tr.genre || fallbackGenre,
    durationSec: tr.durationSec > 0 ? tr.durationSec : 180,
    year: tr.year,
    releaseDate: tr.releaseDate,
    originallySingle: tr.originallySingle,
    singleReleaseDate: tr.singleReleaseDate,
    singleTitle: tr.singleTitle,
    coverUrl: tr.coverUrl || artist.avatarUrl,
    sourceType: 'stream',
    streamProvider: 'YouTube Music',
    isPreview: false,
    formatLabel: 'Audio HD · Completa',
    sampleRateLabel: isLatin
      ? `${'country' in artist ? artist.country : 'Latam'} · Completa`
      : 'Catálogo ES · Completa',
  };
}

function dedupeTracks(lists: ApiTrack[][]): ApiTrack[] {
  const seenKeys = new Set<string>();
  const seenIds = new Set<string>();
  const out: ApiTrack[] = [];
  for (const list of lists) {
    for (const track of list) {
      if (seenIds.has(track.id)) continue;
      const key = `${normalizeMatchText(track.title)}::${normalizeMatchText(track.artist)}`;
      if (!seenKeys.has(key) && track.durationSec >= 35 && track.durationSec <= 1200) {
        seenIds.add(track.id);
        seenKeys.add(key);
        out.push(track);
      }
    }
  }
  return out;
}

const YTM_SEARCH_PARAMS: Record<'songs' | 'videos' | 'all', string | undefined> = {
  songs: 'EgWKAQIIAWoKEAMQBBAJEAoQBQ%3D%3D',
  videos: 'EgWKAQIQAWoKEAMQBBAJEAoQBQ%3D%3D',
  all: undefined,
};

async function searchYouTubeMusic(
  query: string,
  limit = 22,
  mode: 'songs' | 'videos' | 'all' = 'songs',
  timeoutMs = 2200,
): Promise<ApiTrack[]> {
  const paramsToken = YTM_SEARCH_PARAMS[mode];
  const payload = await httpJson<{
    contents?: {
      tabbedSearchResultsRenderer?: {
        tabs?: Array<{
          tabRenderer?: {
            content?: {
              sectionListRenderer?: {
                contents?: Array<{
                  musicCardShelfRenderer?: {
                    title?: { runs?: Array<{ text?: string; navigationEndpoint?: { watchEndpoint?: { videoId?: string } } }> };
                    subtitle?: { runs?: Array<{ text?: string }> };
                    thumbnail?: { musicThumbnailRenderer?: { thumbnail?: { thumbnails?: Array<{ url?: string }> } } };
                  };
                  musicShelfRenderer?: {
                    contents?: Array<{
                      musicResponsiveListItemRenderer?: {
                        playlistItemData?: { videoId?: string };
                        thumbnail?: { musicThumbnailRenderer?: { thumbnail?: { thumbnails?: Array<{ url?: string }> } } };
                        flexColumns?: Array<{
                          musicResponsiveListItemFlexColumnRenderer?: {
                            text?: {
                              runs?: Array<{
                                text?: string;
                                navigationEndpoint?: { browseEndpoint?: { browseId?: string } };
                              }>;
                            };
                          };
                        }>;
                      };
                    }>;
                  };
                }>;
              };
            };
          };
        }>;
      };
    };
  }>('https://music.youtube.com/youtubei/v1/search?prettyPrint=false', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: {
      context: {
        client: {
          clientName: 'WEB_REMIX',
          clientVersion: '1.20250101.01.00',
          hl: 'es',
          gl: 'ES',
        },
      },
      query,
      ...(paramsToken ? { params: paramsToken } : {}),
    },
    timeoutMs,
  });

  const shelves =
    payload.contents?.tabbedSearchResultsRenderer?.tabs?.[0]?.tabRenderer?.content
      ?.sectionListRenderer?.contents ?? [];
  const tracks: ApiTrack[] = [];
  const seenIds = new Set<string>();
  const currentYear = new Date().getFullYear();

  for (const shelf of shelves) {
    const card = shelf.musicCardShelfRenderer;
    const cardVid = card?.title?.runs?.[0]?.navigationEndpoint?.watchEndpoint?.videoId;
    if (card && cardVid && !seenIds.has(cardVid)) {
      const cardTitle = (card.title?.runs ?? []).map((r) => r.text ?? '').join('').trim();
      const cardSub = (card.subtitle?.runs ?? []).map((r) => r.text ?? '').join('').trim();
      const cardParts = cardSub.split('•').map((s) => s.trim()).filter(Boolean);
      const dur = parseDurationText(cardParts[cardParts.length - 1]);
      if (cardTitle && (dur === 0 || (dur >= 35 && dur <= 1200))) {
        const thumbs = card.thumbnail?.musicThumbnailRenderer?.thumbnail?.thumbnails ?? [];
        const cleanArtist =
          cardParts.find((p) => !/^(canci[oó]n|v[ií]deo|song|video|\d+:\d+)/i.test(p)) || 'Artista';
        seenIds.add(cardVid);
        tracks.push({
          id: `yt-${cardVid}`,
          title: cardTitle,
          artist: cleanArtist,
          album: cardTitle,
          genre: normalizeMusicGenre(undefined, { title: cardTitle, artist: cleanArtist }),
          durationSec: dur > 0 ? dur : 200,
          year: currentYear,
          coverUrl: upgradeYtThumb(thumbs[thumbs.length - 1]?.url),
          sourceType: 'stream',
          ytVideoId: cardVid,
          streamProvider: 'YouTube Music',
          isPreview: false,
          formatLabel: 'Audio HD · Completa',
          sampleRateLabel: 'Streaming · Completa',
        });
      }
    }

    for (const row of shelf.musicShelfRenderer?.contents ?? []) {
      const m = row.musicResponsiveListItemRenderer;
      const vid = m?.playlistItemData?.videoId;
      if (!vid || seenIds.has(vid)) continue;
      const title =
        m?.flexColumns?.[0]?.musicResponsiveListItemFlexColumnRenderer?.text?.runs
          ?.map((r) => r.text ?? '')
          .join('')
          .trim() || '';
      if (!title) continue;
      const subRuns = m?.flexColumns?.[1]?.musicResponsiveListItemFlexColumnRenderer?.text?.runs ?? [];
      const subParts = subRuns
        .map((r) => r.text ?? '')
        .join('')
        .trim()
        .split('•')
        .map((s) => s.trim())
        .filter((p) => p && !/^(canci[oó]n|v[ií]deo|song|video)$/i.test(p));
      const parsedDur = parseDurationText(subParts[subParts.length - 1] ?? '');
      if (parsedDur > 0 && (parsedDur < 35 || parsedDur > 1200)) continue;
      const artist = subParts[0] || 'Artista';
      const artistBrowseId = subRuns.find(
        (r) => r.navigationEndpoint?.browseEndpoint?.browseId?.startsWith('UC'),
      )?.navigationEndpoint?.browseEndpoint?.browseId;
      const albumCandidate = subParts.length >= 3 ? subParts[1] : undefined;
      const album =
        albumCandidate && !/^\d[\d\s,.]*([km]\s*)?(reproducciones|views)/i.test(albumCandidate)
          ? albumCandidate
          : title;
      const thumbs = m?.thumbnail?.musicThumbnailRenderer?.thumbnail?.thumbnails ?? [];
      seenIds.add(vid);
      tracks.push({
        id: `yt-${vid}`,
        title,
        artist,
        artistBrowseId,
        album,
        genre: normalizeMusicGenre(undefined, { title, artist, album }),
        durationSec: parsedDur > 0 ? parsedDur : 210,
        year: currentYear,
        coverUrl: upgradeYtThumb(thumbs[thumbs.length - 1]?.url),
        sourceType: 'stream',
        ytVideoId: vid,
        streamProvider: 'YouTube Music',
        isPreview: false,
        formatLabel: mode === 'videos' ? 'Video HD · Completa' : 'Audio HD · Completa',
        sampleRateLabel: 'Streaming · Completa',
      });
      if (tracks.length >= limit) return tracks;
    }
  }
  return tracks;
}

async function fetchYouTubeMusicHome(): Promise<ApiTrack[]> {
  try {
    const payload = await httpJson<{
      contents?: {
        singleColumnBrowseResultsRenderer?: {
          tabs?: Array<{
            tabRenderer?: {
              content?: {
                sectionListRenderer?: {
                  contents?: Array<{
                    musicCarouselShelfRenderer?: {
                      contents?: Array<{
                        musicResponsiveListItemRenderer?: {
                          playlistItemData?: { videoId?: string };
                          thumbnail?: { musicThumbnailRenderer?: { thumbnail?: { thumbnails?: Array<{ url?: string }> } } };
                          flexColumns?: Array<{ musicResponsiveListItemFlexColumnRenderer?: { text?: { runs?: Array<{ text?: string }> } } }>;
                        };
                        musicTwoRowItemRenderer?: {
                          navigationEndpoint?: { watchEndpoint?: { videoId?: string } };
                          title?: { runs?: Array<{ text?: string }> };
                          subtitle?: { runs?: Array<{ text?: string }> };
                          thumbnailRenderer?: { musicThumbnailRenderer?: { thumbnail?: { thumbnails?: Array<{ url?: string }> } } };
                        };
                      }>;
                    };
                  }>;
                };
              };
            };
          }>;
        };
      };
    }>('https://music.youtube.com/youtubei/v1/browse?prettyPrint=false', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: {
        context: {
          client: {
            clientName: 'WEB_REMIX',
            clientVersion: '1.20250101.01.00',
            hl: 'es',
            gl: 'ES',
          },
        },
        browseId: 'FEmusic_home',
      },
    });

    const sections =
      payload.contents?.singleColumnBrowseResultsRenderer?.tabs?.[0]?.tabRenderer?.content
        ?.sectionListRenderer?.contents ?? [];
    const collected: ApiTrack[] = [];
    const seen = new Set<string>();
    const currentYear = new Date().getFullYear();

    for (const sec of sections) {
      for (const item of sec.musicCarouselShelfRenderer?.contents ?? []) {
        const list = item.musicResponsiveListItemRenderer;
        const twoRow = item.musicTwoRowItemRenderer;
        const vid = list?.playlistItemData?.videoId || twoRow?.navigationEndpoint?.watchEndpoint?.videoId;
        if (!vid || seen.has(vid)) continue;
        const title = (
          list?.flexColumns?.[0]?.musicResponsiveListItemFlexColumnRenderer?.text?.runs ??
          twoRow?.title?.runs ??
          []
        )
          .map((r) => r.text ?? '')
          .join('')
          .trim();
        if (!title) continue;
        const sub = (
          list?.flexColumns?.[1]?.musicResponsiveListItemFlexColumnRenderer?.text?.runs ??
          twoRow?.subtitle?.runs ??
          []
        )
          .map((r) => r.text ?? '')
          .join('')
          .trim();
        const artist = sub.split('•')[0]?.trim() || 'Varios artistas';
        const thumbs =
          (list?.thumbnail?.musicThumbnailRenderer ?? twoRow?.thumbnailRenderer?.musicThumbnailRenderer)
            ?.thumbnail?.thumbnails ?? [];
        seen.add(vid);
        collected.push({
          id: `yt-${vid}`,
          title,
          artist,
          album: 'Mixes de canciones',
          genre: normalizeMusicGenre(undefined, { title, artist }),
          durationSec: 214,
          year: currentYear,
          coverUrl: upgradeYtThumb(thumbs[thumbs.length - 1]?.url),
          sourceType: 'stream',
          ytVideoId: vid,
          streamProvider: 'YouTube Music',
          isPreview: false,
          formatLabel: 'Audio HD · Completa',
          sampleRateLabel: 'Streaming · Completa',
        });
      }
    }
    return collected;
  } catch {
    return [];
  }
}

async function searchSaavn(query: string, timeoutMs = 4500): Promise<ApiTrack[]> {
  try {
    const params = new URLSearchParams({ query, limit: '10' });
    const payload = await httpJson<{
      data?: {
        results?: Array<{
          id?: string;
          name?: string;
          title?: string;
          duration?: string | number;
          year?: string;
          primaryArtists?: string;
          featuredArtists?: string;
          artists?: {
            primary?: Array<{ name?: string }>;
            featured?: Array<{ name?: string }>;
          };
          album?: { name?: string };
          image?: { quality?: string; link?: string; url?: string }[];
          downloadUrl?: { quality?: string; link?: string; url?: string }[];
        }>;
      };
    }>(`https://saavn.sumit.co/api/search/songs?${params.toString()}`, { timeoutMs });

    const pickUrl = (d?: { link?: string; url?: string }) => d?.url || d?.link || '';
    return (payload.data?.results ?? [])
      .map((item): ApiTrack | null => {
        const rawTitle = item?.name || item?.title;
        if (!item?.id || !rawTitle) return null;
        const durationSec = Number(item.duration) || 0;
        if (durationSec < 60) return null;
        const downloads = item.downloadUrl ?? [];
        const bestAudio =
          pickUrl(downloads.find((d) => d.quality === '320kbps')) ||
          pickUrl(downloads.find((d) => d.quality === '160kbps')) ||
          pickUrl(downloads.find((d) => d.quality === '96kbps')) ||
          pickUrl(downloads[downloads.length - 1]);
        if (!bestAudio) return null;
        const images = item.image ?? [];
        const coverUrl =
          pickUrl(images.find((i) => i.quality === '500x500')) ||
          pickUrl(images[images.length - 1]) ||
          undefined;
        const year = item.year && /^\d{4}$/.test(item.year) ? Number(item.year) : new Date().getFullYear();
        const title = decodeHtmlEntitiesLocal(rawTitle).trim();
        const newArtists = [
          ...(item.artists?.primary ?? []).map((a) => a.name ?? ''),
          ...(item.artists?.featured ?? []).map((a) => a.name ?? ''),
        ];
        const artistParts = [
          ...(item.primaryArtists ? decodeHtmlEntitiesLocal(item.primaryArtists).split(',') : []),
          ...(item.featuredArtists ? decodeHtmlEntitiesLocal(item.featuredArtists).split(',') : []),
          ...newArtists.map((n) => (n ? decodeHtmlEntitiesLocal(n) : '')),
        ]
          .map((part) => part.trim())
          .filter(Boolean);
        const dedupedArtists = Array.from(new Set(artistParts));
        const artist = dedupedArtists.length > 0 ? dedupedArtists.join(', ') : 'Artista';
        const album = decodeHtmlEntitiesLocal(item.album?.name || 'Catálogo').trim();
        return {
          id: `sv-${item.id}`,
          title,
          artist,
          album,
          genre: normalizeMusicGenre(undefined, { title, artist, album }),
          durationSec,
          year,
          coverUrl,
          sourceType: 'stream',
          streamUrl: bestAudio,
          streamProvider: 'JioSaavn',
          isPreview: false,
          formatLabel: 'AAC 320 · Completa',
          sampleRateLabel: 'Audio HD · Completa',
        };
      })
      .filter((t): t is ApiTrack => Boolean(t));
  } catch {
    return [];
  }
}

interface ScTranscodingRaw {
  url?: string;
  snipped?: boolean;
  quality?: string;
  format?: { protocol?: string; mime_type?: string };
}

interface ScTrackRaw {
  id?: number;
  title?: string;
  duration?: number;
  genre?: string;
  tag_list?: string;
  description?: string;
  full_duration?: number;
  playback_count?: number;
  policy?: string;
  user?: { username?: string; full_name?: string; verified?: boolean };
  media?: { transcodings?: ScTranscodingRaw[] };
}

const SC_CLIENT_ID_KEY = 'melodix_sc_client_id_v1';
const YT_VISITOR_DATA_KEY = 'melodix_yt_visitor_data_v1';

function readPersistedToken(key: string): { value: string; expiresAt: number } | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { value?: unknown; expiresAt?: unknown };
    if (
      typeof parsed.value === 'string' &&
      parsed.value.length > 8 &&
      typeof parsed.expiresAt === 'number' &&
      parsed.expiresAt > Date.now()
    ) {
      return { value: parsed.value, expiresAt: parsed.expiresAt };
    }
  } catch {
    // Ignore storage errors
  }
  return null;
}

function writePersistedToken(key: string, value: string, expiresAt: number): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(key, JSON.stringify({ value, expiresAt }));
  } catch {
    // Ignore storage quota errors
  }
}

let cachedScClientId: { value: string; expiresAt: number } | null = null;
let scClientIdInFlight: Promise<string | null> | null = null;

function stripTitleDecorationsLocal(raw: string): string {
  return raw
    .replace(/\s*[\(\[]\s*(?:official|oficial|video|audio|lyric(?:s)?|letra|hd|4k|remaster(?:ed)?|visualizer|music\s*video|videoclip|mv|feat\.?|ft\.?|con\s+[^)\]]*)[^)\]]*[\)\]]/gi, ' ')
    .replace(/\s+(?:feat\.?|ft\.?)\s+.*$/i, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const scLocalSearchNegCache = new Map<string, number>();

function isDisallowedScTitleLocal(
  candidateTitle: string,
  targetTitle: string,
  extra?: {
    userName?: string;
    genre?: string;
    tags?: string;
    description?: string;
    targetArtist?: string;
  },
): boolean {
  const norm = (s: string) =>
    String(s || '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '');
  const cand = norm(candidateTitle);
  const target = norm(targetTitle);
  const targetArtist = norm(extra?.targetArtist ?? '');
  const user = norm(extra?.userName ?? '');
  const metaText = `${cand} ${norm(extra?.genre ?? '')} ${norm(extra?.tags ?? '')} ${norm((extra?.description ?? '').slice(0, 400))}`;

  const checks: Array<[RegExp, RegExp]> = [
    [/\b(mashup|mash\s*up|megamix|mixtape|mix\b|blend|flip|transition|open\s*show|set\b|session)\b/i, /\b(mashup|mash\s*up|mix|session)\b/i],
    [/\b(techno|hard\s*bounce|hardstyle|afro\s*house|afrohouse|tech\s*house|house|drum\s*and\s*bass|dnb|jersey|guaracha|funk|ph[o]?nk|psytrance|dubstep|edm|8bit|8-bit|lofi|lo-fi|ambient|cumbia\s+version|mambo\s+remix)\b/i, /\b(techno|house|funk|drill|jersey|guaracha|lofi|lo-fi|ambient|remix|cumbia|mambo)\b/i],
    [/\b(slowed|sped\s*up|spedup|nightcore|8d(?:\s*audio)?|16d|bass\s*boost(?:ed)?|reverb|chipmunk|pitch(?:ed)?|underwater|muffled|low\s*pass|audio\s*dan[ao]{1,2}o?)\b/i, /\b(slowed|sped\s*up|spedup|nightcore|8d)\b/i],
    [/\b(filter\s*copy|filtered|filtrado|sin\s*copyright|copyright|reupload|tiktok|remake|loop|bajada|subida|preview|snippet|demo|free\s*dl|free\s*download|free\s*dowload|dowload)\b/i, /\b(filter|tiktok|demo)\b/i],
    [/\b(type\s*beat|typebeat|instrumental|karaoke|acapella|acapela|a\s*cappella|stems|cover|parodia|tribute|tributo|reaction|reaccion|live\s*session|en\s*vivo|en\s*directo|ao\s*vivo|acoustic|acustic[oa]|unplugged|orchestral|piano|guitar\s*cover)\b/i, /\b(beat|instrumental|karaoke|cover|live|vivo|directo|acoustic|acustic[oa]|unplugged|orchestral|piano)\b/i],
    [/\b(remix|bootleg|rework|extended|edit|dirty\s*short|dirty\b|short\b|intro\b|outro\b|vip\b|club\b|radio\s*edit|reprod|dj\b|bpm\b)\b/i, /\b(remix|bootleg|rework|extended|edit|vip|club|dj|intro|outro|dirty|short)\b/i],
  ];
  for (const [badRe, allowRe] of checks) {
    if (badRe.test(cand) && !allowRe.test(target)) return true;
  }
  if (extra) {
    const metaBanned: Array<[RegExp, RegExp]> = [
      [/\b(remix|mashup|mash\s*up|bootleg|rework|extended\s*mix|dirty\s*short|open\s*show|afro\s*house|afrohouse|tech\s*house|hardstyle|megamix|dj\s*pool|djpool)\b/i, /\b(remix|mashup|bootleg|extended|house|hardstyle)\b/i],
      [/(?:mediafire\.com|fangate\.eu|hypeddit\.com|toneden\.io|dropbox\.com\/s\/|free\s*d(?:own)?l(?:oad)?|free\s*dowload|pitched\s*for\s*copyright|dj_[a-z0-9]+)/i, /$^/],
    ];
    for (const [badRe, allowRe] of metaBanned) {
      if (badRe.test(metaText) && !allowRe.test(target)) return true;
    }
    if (user && !/\bdj\b/i.test(targetArtist)) {
      if (/(?:^|\b)dj[\s._-]|[\s._-]dj(?:\b|$)|djpool|toolsdj/i.test(user)) return true;
    }
    if (/\s+x\s+/i.test(cand) && !/\s+x\s+/i.test(target) && !/\s+x\s+/i.test(targetArtist)) {
      return true;
    }
  }
  return false;
}

function hasUnrelatedExtraTitleTokensLocal(
  candTitle: string,
  targetTitle: string,
  targetArtist: string,
): boolean {
  const allowedNeutral = new Set([
    'official', 'oficial', 'audio', 'original', 'full', 'song', 'cancion', 'tema',
    'video', 'lyric', 'lyrics', 'letra', 'music', 'studio', 'single', 'version',
    'explicit', 'clean', 'hq', 'hd', '4k', 'mp3', 'wav', 'master', 'feat', 'ft',
    'con', 'and', 'with', 'the', 'los', 'las', 'del', 'por', 'para', 'una', 'uno',
  ]);
  const allowedTokens = new Set<string>([
    ...normalizeMatchText(targetTitle).split(' ').filter(Boolean),
    ...normalizeMatchText(targetArtist).split(' ').filter(Boolean),
    ...Array.from(allowedNeutral),
  ]);
  const candTokens = normalizeMatchText(candTitle).split(' ').filter((w) => w.length >= 2);
  let extraCount = 0;
  for (const tok of candTokens) {
    if (!allowedTokens.has(tok)) extraCount += 1;
  }
  return extraCount >= 2;
}

function pickBestScTranscodingLocal(track: ScTrackRaw): ScTranscodingRaw | null {
  const list = (track.media?.transcodings ?? []).filter((tr) => Boolean(tr.url) && !tr.snipped);
  const prog = list.find((tr) => tr.format?.protocol === 'progressive');
  if (prog) return prog;
  const hlsMp4Sq = list.find(
    (tr) =>
      tr.format?.protocol === 'hls' &&
      (tr.format?.mime_type ?? '').includes('mp4') &&
      tr.quality === 'sq',
  );
  if (hlsMp4Sq) return hlsMp4Sq;
  const hlsMp4Any = list.find(
    (tr) => tr.format?.protocol === 'hls' && (tr.format?.mime_type ?? '').includes('mp4'),
  );
  if (hlsMp4Any) return hlsMp4Any;
  const hlsMpeg = list.find(
    (tr) =>
      tr.format?.protocol === 'hls' &&
      /(?:mpeg|mpegurl|audio\/)/i.test(tr.format?.mime_type ?? ''),
  );
  return hlsMpeg ?? null;
}

async function getSoundCloudClientIdLocal(forceRefresh = false): Promise<string | null> {
  if (!forceRefresh && !cachedScClientId) {
    cachedScClientId = readPersistedToken(SC_CLIENT_ID_KEY);
  }
  if (!forceRefresh && cachedScClientId && cachedScClientId.expiresAt > Date.now()) {
    return cachedScClientId.value;
  }
  if (!forceRefresh && scClientIdInFlight) return scClientIdInFlight;

  const task = (async (): Promise<string | null> => {
    try {
      const desktopUa =
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
      const html = await httpText('https://soundcloud.com', {
        headers: { 'User-Agent': desktopUa },
        timeoutMs: 3200,
      });
      const jsUrls = Array.from(html.matchAll(/https:\/\/a-v2\.sndcdn\.com\/assets\/[^"]+\.js/g)).map((m) => m[0]);
      for (const jsUrl of jsUrls.slice(-5).reverse()) {
        try {
          const js = await httpText(jsUrl, {
            headers: { 'User-Agent': desktopUa },
            timeoutMs: 2600,
          });
          const match = js.match(/client_id:"([a-zA-Z0-9]{20,40})"/);
          if (match?.[1]) {
            const expiresAt = Date.now() + 12 * 60 * 60 * 1000;
            cachedScClientId = { value: match[1], expiresAt };
            writePersistedToken(SC_CLIENT_ID_KEY, match[1], expiresAt);
            return match[1];
          }
        } catch {
          // Try next bundle
        }
      }
      return null;
    } catch {
      return null;
    } finally {
      scClientIdInFlight = null;
    }
  })();

  scClientIdInFlight = task;
  return task;
}

async function findExactSoundCloudDirectStream(
  title: string,
  artist: string,
  targetDurationSec?: number,
  timeoutMs = 3400,
): Promise<ResolvedStreamResult | null> {
  const cleanTitleRaw = stripTitleDecorationsLocal(title) || title;
  const cleanTitle = normalizeMatchText(cleanTitleRaw);
  const primaryArtist = extractPrimaryArtistToken(artist);
  if (!cleanTitle || !primaryArtist) return null;

  const titleTokens = cleanTitle.split(' ').filter((w) => w.length >= 2);
  const artistTokens = primaryArtist.split(' ').filter((w) => w.length >= 2);
  const hasFullTitleMatch = (normCand: string): boolean => {
    if (normCand.includes(cleanTitle)) return true;
    if (titleTokens.length === 0) return false;
    return titleTokens.filter((tok) => normCand.includes(tok)).length === titleTokens.length;
  };
  const hasArtistMatch = (text: string): boolean => {
    if (!text) return false;
    if (text.includes(primaryArtist)) return true;
    if (artistTokens.length >= 2) return artistTokens.every((tok) => text.includes(tok));
    const compactText = text.replace(/\s+/g, '');
    const compactArtist = primaryArtist.replace(/\s+/g, '');
    return compactArtist.length >= 4 && compactText.includes(compactArtist);
  };

  const negKey = `${primaryArtist}::${cleanTitle}`;
  const negExp = scLocalSearchNegCache.get(negKey);
  if (negExp && negExp > Date.now()) return null;

  let clientId = await getSoundCloudClientIdLocal();
  if (!clientId) return null;

  const query = `${cleanTitleRaw} ${primaryArtist}`.trim();
  try {
    let payload: { collection?: ScTrackRaw[] };
    try {
      payload = await httpJson<{ collection?: ScTrackRaw[] }>(
        `https://api-v2.soundcloud.com/search/tracks?q=${encodeURIComponent(query)}&client_id=${encodeURIComponent(clientId)}&limit=25`,
        { timeoutMs },
      );
    } catch {
      const freshId = await getSoundCloudClientIdLocal(true);
      if (!freshId) return null;
      clientId = freshId;
      payload = await httpJson<{ collection?: ScTrackRaw[] }>(
        `https://api-v2.soundcloud.com/search/tracks?q=${encodeURIComponent(query)}&client_id=${encodeURIComponent(clientId)}&limit=25`,
        { timeoutMs },
      );
    }

    const candidates = payload.collection ?? [];
    const scored: Array<{ track: ScTrackRaw; tr: ScTranscodingRaw; score: number }> = [];
    for (const item of candidates) {
      if (!item.id || !item.title || item.policy === 'SNIP') continue;
      const tr = pickBestScTranscodingLocal(item);
      if (!tr?.url) continue;
      const durSec = Math.round((item.full_duration ?? item.duration ?? 0) / 1000);
      if (!Number.isFinite(durSec) || durSec < 75 || durSec > 900) continue;
      if (
        isDisallowedScTitleLocal(item.title, title, {
          userName: item.user?.username,
          genre: item.genre,
          tags: item.tag_list,
          description: item.description,
          targetArtist: artist,
        })
      ) {
        continue;
      }

      const normCandTitle = normalizeMatchText(item.title);
      const normCandUser = normalizeMatchText(item.user?.username ?? '');
      if (!hasFullTitleMatch(normCandTitle)) continue;

      const isOfficialUploader = hasArtistMatch(normCandUser);
      const isVerified = Boolean(item.user?.verified);
      const hasArtistInTitle = hasArtistMatch(normCandTitle);
      if (!isOfficialUploader && !hasArtistInTitle) continue;
      if (!isOfficialUploader && !isVerified) {
        if ((item.playback_count ?? 0) < 500) continue;
        if (hasUnrelatedExtraTitleTokensLocal(item.title, cleanTitleRaw, artist)) continue;
      }
      const hasTargetDur = Boolean(targetDurationSec && targetDurationSec > 60);
      const maxDurDiff = isOfficialUploader && normCandTitle === cleanTitle ? 20 : 15;
      if (hasTargetDur && Math.abs(durSec - targetDurationSec!) > maxDurDiff) continue;
      if (!isOfficialUploader && !hasTargetDur && durSec < 110) continue;

      let score = 0;
      if (isOfficialUploader) score += 80;
      if (isVerified) score += 25;
      if (tr.format?.protocol === 'progressive') score += 20;
      if (normCandTitle === cleanTitle) score += 45;
      else if (normCandTitle.includes(cleanTitle)) score += 20;
      if (/\b(original|audio|official|oficial|studio)\b/i.test(item.title)) score += 18;
      if (normCandUser === primaryArtist) score += 35;
      if (hasTargetDur) {
        const diff = Math.abs(durSec - targetDurationSec!);
        if (diff <= 3) score += 60;
        else if (diff <= 8) score += 35;
        else if (diff <= 15) score += 10;
        else score -= 30;
      }
      const extraLen = Math.max(0, normCandTitle.length - cleanTitle.length - primaryArtist.length);
      score -= Math.min(25, Math.floor(extraLen / 8));
      score += Math.min(18, Math.log10(Math.max(10, item.playback_count ?? 10)) * 2.8);
      scored.push({ track: item, tr, score });
    }

    if (scored.length === 0) {
      if (scLocalSearchNegCache.size > 500) {
        const oldest = scLocalSearchNegCache.keys().next().value;
        if (oldest) scLocalSearchNegCache.delete(oldest);
      }
      scLocalSearchNegCache.set(negKey, Date.now() + 10 * 60 * 1000);
      return null;
    }
    scored.sort((a, b) => b.score - a.score);
    const best = scored[0];
    const isProgressive = best.tr.format?.protocol === 'progressive';
    const sep = best.tr.url!.includes('?') ? '&' : '?';
    const resolved = await httpJson<{ url?: string }>(
      `${best.tr.url!}${sep}client_id=${encodeURIComponent(clientId)}`,
      { timeoutMs: 2800 },
    );
    if (!resolved?.url || !/^https:\/\//i.test(resolved.url)) return null;

    const durationSec = Math.round((best.track.full_duration ?? best.track.duration ?? 0) / 1000);
    return {
      url: resolved.url,
      userAgent: MOBILE_CHROME_UA,
      durationSec: durationSec > 60 ? durationSec : undefined,
      formatLabel: isProgressive ? 'MP3 · Completa' : 'AAC 160 · Completa',
      sampleRateLabel: 'Streaming · Completa',
      scTrackId: String(best.track.id),
    };
  } catch {
    return null;
  }
}

async function resolveSoundCloudTrackById(
  scTrackId: string,
  timeoutMs = 1100,
): Promise<ResolvedStreamResult | null> {
  if (!/^[0-9]{4,16}$/.test(scTrackId)) return null;
  let clientId = await getSoundCloudClientIdLocal();
  if (!clientId) return null;
  try {
    let track: ScTrackRaw;
    try {
      track = await httpJson<ScTrackRaw>(
        `https://api-v2.soundcloud.com/tracks/${encodeURIComponent(scTrackId)}?client_id=${encodeURIComponent(clientId)}`,
        { timeoutMs },
      );
    } catch {
      const freshId = await getSoundCloudClientIdLocal(true);
      if (!freshId) return null;
      clientId = freshId;
      track = await httpJson<ScTrackRaw>(
        `https://api-v2.soundcloud.com/tracks/${encodeURIComponent(scTrackId)}?client_id=${encodeURIComponent(clientId)}`,
        { timeoutMs },
      );
    }
    if (!track?.id || track.policy === 'SNIP') return null;
    const tr = pickBestScTranscodingLocal(track);
    if (!tr?.url) return null;
    const isProgressive = tr.format?.protocol === 'progressive';
    const sep = tr.url.includes('?') ? '&' : '?';
    const resolved = await httpJson<{ url?: string }>(
      `${tr.url}${sep}client_id=${encodeURIComponent(clientId)}`,
      { timeoutMs },
    );
    if (!resolved?.url || !/^https:\/\//i.test(resolved.url)) return null;
    const durationSec = Math.round((track.full_duration ?? track.duration ?? 0) / 1000);
    return {
      url: resolved.url,
      userAgent: MOBILE_CHROME_UA,
      durationSec: durationSec > 60 ? durationSec : undefined,
      formatLabel: isProgressive ? 'MP3 · Completa' : 'AAC 160 · Completa',
      sampleRateLabel: 'Streaming · Completa',
      scTrackId: String(track.id),
    };
  } catch {
    return null;
  }
}

async function searchAudiusDirect(query: string, timeoutMs = 2400, limit = 15): Promise<ApiTrack[]> {
  try {
    const endpoint = `https://api.audius.co/v1/tracks/search?query=${encodeURIComponent(query)}&app_name=MeloDix&limit=${limit}`;
    const payload = await httpJson<{
      data?: Array<{
        id?: string;
        title?: string;
        duration?: number;
        genre?: string;
        release_date?: string;
        user?: { name?: string };
        artwork?: { '150x150'?: string; '480x480'?: string };
      }>;
    }>(endpoint, { timeoutMs });
    return (payload.data ?? [])
      .map((item): ApiTrack | null => {
        if (!item?.id || !item.title) return null;
        const dur = typeof item.duration === 'number' ? Math.round(item.duration) : 180;
        if (dur < 60) return null;
        const yearMatch = item.release_date?.slice(0, 4);
        const year = yearMatch && /^\d{4}$/.test(yearMatch) ? Number(yearMatch) : new Date().getFullYear();
        const title = item.title.trim();
        const artist = item.user?.name?.trim() || 'Artista Audius';
        return {
          id: `aud-${item.id}`,
          title,
          artist,
          album: 'Audius Streaming',
          genre: item.genre?.trim() || normalizeMusicGenre(undefined, { title, artist }),
          durationSec: dur,
          year,
          coverUrl: item.artwork?.['480x480'] || item.artwork?.['150x150'],
          sourceType: 'stream',
          streamUrl: `https://api.audius.co/v1/tracks/${encodeURIComponent(item.id)}/stream?app_name=MeloDix`,
          streamProvider: 'Audius',
          isPreview: false,
          formatLabel: 'MP3 · Completa',
          sampleRateLabel: 'Audius · Completa',
        };
      })
      .filter((t): t is ApiTrack => Boolean(t));
  } catch {
    return [];
  }
}

async function fetchAudiusList(endpoint: string): Promise<ApiTrack[]> {
  try {
    const payload = await httpJson<{
      data?: Array<{
        id?: string;
        title?: string;
        duration?: number;
        genre?: string;
        release_date?: string;
        user?: { name?: string };
        artwork?: { '150x150'?: string; '480x480'?: string };
      }>;
    }>(endpoint);
    return (payload.data ?? [])
      .map((item): ApiTrack | null => {
        if (!item?.id || !item.title) return null;
        const dur = typeof item.duration === 'number' ? Math.round(item.duration) : 180;
        if (dur < 60) return null;
        const yearMatch = item.release_date?.slice(0, 4);
        const year = yearMatch && /^\d{4}$/.test(yearMatch) ? Number(yearMatch) : new Date().getFullYear();
        const title = item.title.trim();
        const artist = item.user?.name?.trim() || 'Artista Audius';
        return {
          id: `aud-${item.id}`,
          title,
          artist,
          album: 'Audius Streaming',
          genre: item.genre?.trim() || normalizeMusicGenre(undefined, { title, artist }),
          durationSec: dur,
          year,
          coverUrl: item.artwork?.['480x480'] || item.artwork?.['150x150'],
          sourceType: 'stream',
          streamUrl: `https://api.audius.co/v1/tracks/${encodeURIComponent(item.id)}/stream?app_name=MeloDix`,
          streamProvider: 'Audius',
          isPreview: false,
          formatLabel: 'MP3 · Completa',
          sampleRateLabel: 'Audius · Completa',
        };
      })
      .filter((t): t is ApiTrack => Boolean(t));
  } catch {
    return [];
  }
}

async function enrichDirect(tracks: ApiTrack[], maxCount = 6): Promise<ApiTrack[]> {
  const head = tracks.slice(0, maxCount);
  const tail = tracks.slice(maxCount);
  const enriched = await Promise.all(
    head.map(async (track) => {
      if (track.streamUrl) return track;
      const cleanQuery = buildCleanStreamQuery(track.title, track.artist) || `${track.title} ${track.artist}`;
      const cands = await searchSaavn(cleanQuery, 2500);
      const match = cands.find((c) =>
        isExactTrackMatch({
          targetTitle: track.title,
          targetArtist: track.artist,
          candidateTitle: c.title,
          candidateArtist: c.artist,
          candidateDurationSec: c.durationSec,
        }),
      );
      if (match?.streamUrl) {
        return {
          ...track,
          streamUrl: match.streamUrl,
          durationSec: match.durationSec > 60 ? match.durationSec : track.durationSec,
          formatLabel: 'AAC 320 · Completa',
          sampleRateLabel: 'Streaming HD · Completa',
        };
      }
      return track;
    }),
  );
  return [...enriched, ...tail];
}

interface ResolvedStreamResult {
  url: string;
  userAgent?: string;
  durationSec?: number;
  loudnessDb?: number;
  formatLabel?: string;
  sampleRateLabel?: string;
  scTrackId?: string;
  audiusId?: string;
}

const MOBILE_CHROME_UA =
  'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36';

const ytStreamCache = new Map<string, { result: ResolvedStreamResult; expiresAt: number }>();
const ytStreamInFlight = new Map<string, Promise<ResolvedStreamResult | null>>();
const saavnResolveCache = new Map<
  string,
  { url: string; durationSec?: number; formatLabel?: string; sampleRateLabel?: string; expiresAt: number } | null
>();
const saavnResolveInFlight = new Map<
  string,
  Promise<{ url: string; durationSec?: number; formatLabel?: string; sampleRateLabel?: string } | null>
>();
const resolveApiCache = new Map<string, { payload: unknown; expiresAt: number }>();
const resolveApiInFlight = new Map<string, Promise<unknown>>();

function isHlsStreamUrl(url: string | undefined): boolean {
  return Boolean(url && /\.m3u8(?:$|\?)/i.test(url));
}

/**
 * Returns the first progressive (non-HLS) result immediately.
 * If an HLS manifest wins first, grants progressive racers a short grace window (350 ms)
 * so ExoPlayer avoids the extra manifest + segment round-trip whenever possible.
 */
function firstProgressiveOrFast<T>(
  promises: Array<Promise<T | null>>,
  getUrl: (item: T) => string | undefined,
  graceMs = 350,
): Promise<T | null> {
  if (promises.length === 0) return Promise.resolve(null);
  return new Promise((resolve) => {
    let remaining = promises.length;
    let settled = false;
    let hlsFallback: T | null = null;
    let graceTimer: ReturnType<typeof setTimeout> | null = null;

    const finish = (val: T | null) => {
      if (settled) return;
      settled = true;
      if (graceTimer !== null) {
        clearTimeout(graceTimer);
        graceTimer = null;
      }
      resolve(val);
    };

    for (const p of promises) {
      p.then(
        (value) => {
          if (settled) return;
          if (value !== null) {
            if (!isHlsStreamUrl(getUrl(value))) {
              finish(value);
              return;
            }
            if (!hlsFallback) {
              hlsFallback = value;
              graceTimer = setTimeout(() => finish(hlsFallback), graceMs);
            }
          }
          remaining -= 1;
          if (remaining === 0) finish(hlsFallback);
        },
        () => {
          if (settled) return;
          remaining -= 1;
          if (remaining === 0) finish(hlsFallback);
        },
      );
    }
  });
}

function firstNonNull<T>(promises: Array<Promise<T | null>>): Promise<T | null> {
  if (promises.length === 0) return Promise.resolve(null);
  return new Promise((resolve) => {
    let remaining = promises.length;
    let settled = false;
    for (const p of promises) {
      p.then(
        (value) => {
          if (settled) return;
          if (value !== null) {
            settled = true;
            resolve(value);
            return;
          }
          remaining -= 1;
          if (remaining === 0) resolve(null);
        },
        () => {
          if (settled) return;
          remaining -= 1;
          if (remaining === 0) resolve(null);
        },
      );
    }
  });
}

async function findExactSaavnStream(
  title: string,
  artist: string,
  timeoutMs = 2800,
  force = false,
  targetDurationSec?: number,
): Promise<ResolvedStreamResult | null> {
  const cleanTitle = title.trim();
  const cleanArtist = artist.trim();
  if (!cleanTitle || !cleanArtist) return null;
  const cacheKey = `${normText(cleanArtist)}::${normText(cleanTitle)}`;
  if (!force) {
    const cached = saavnResolveCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return {
        url: cached.url,
        userAgent: MOBILE_CHROME_UA,
        durationSec: cached.durationSec,
        formatLabel: cached.formatLabel,
        sampleRateLabel: cached.sampleRateLabel,
      };
    }
    const existing = saavnResolveInFlight.get(cacheKey);
    if (existing) return existing;
  }

  const findMatch = (cands: ApiTrack[]) =>
    cands.find((c) =>
      isExactTrackMatch({
        targetTitle: cleanTitle,
        targetArtist: cleanArtist,
        targetDurationSec,
        candidateTitle: c.title,
        candidateArtist: c.artist,
        candidateDurationSec: c.durationSec,
      }),
    );

  const task = (async (): Promise<ResolvedStreamResult | null> => {
    try {
      const primaryQuery = buildCleanStreamQuery(cleanTitle, cleanArtist) || `${cleanTitle} ${cleanArtist}`;
      const cands = await searchSaavn(primaryQuery, timeoutMs);
      let match = findMatch(cands);

      if (!match) {
        // Fallback for multi-artist Spanish titles like "La Pantera y Quevedo" or featured tracks
        const shortTitle = normalizeMatchText(cleanTitle);
        const firstArtist = extractPrimaryArtistToken(cleanArtist);
        const fallbackQuery = `${shortTitle} ${firstArtist}`.trim();
        if (fallbackQuery && fallbackQuery !== primaryQuery) {
          const retryCands = await searchSaavn(fallbackQuery, timeoutMs);
          match = findMatch(retryCands);
        }
      }

      if (!match?.streamUrl) {
        return null;
      }
      const result: ResolvedStreamResult = {
        url: match.streamUrl,
        userAgent: MOBILE_CHROME_UA,
        durationSec: match.durationSec > 60 ? match.durationSec : undefined,
        formatLabel: 'AAC 320 · Completa',
        sampleRateLabel: 'Streaming HD · Completa',
      };
      if (saavnResolveCache.size > 400) {
        const firstKey = saavnResolveCache.keys().next().value;
        if (firstKey) saavnResolveCache.delete(firstKey);
      }
      saavnResolveCache.set(cacheKey, {
        url: result.url,
        durationSec: result.durationSec,
        formatLabel: result.formatLabel,
        sampleRateLabel: result.sampleRateLabel,
        expiresAt: Date.now() + 45 * 60 * 1000,
      });
      return result;
    } catch {
      return null;
    } finally {
      saavnResolveInFlight.delete(cacheKey);
    }
  })();

  saavnResolveInFlight.set(cacheKey, task);
  return task;
}

interface InnerTubeClientSpec {
  clientName: string;
  clientVersion: string;
  clientId: string;
  userAgent: string;
  extraClientFields?: Record<string, unknown>;
}

const INNERTUBE_AUDIO_CLIENTS: InnerTubeClientSpec[] = [
  {
    clientName: 'ANDROID_VR',
    clientVersion: '1.61.48',
    clientId: '28',
    userAgent:
      'com.google.android.apps.youtube.vr.oculus/1.61.48 (Linux; U; Android 12L; eureka-user Build/SQ3A.220605.009.A1) gzip',
    extraClientFields: {
      deviceMake: 'Oculus',
      deviceModel: 'Quest 3',
      androidSdkVersion: 32,
      osName: 'Android',
      osVersion: '12L',
    },
  },
  {
    clientName: 'IOS',
    clientVersion: '20.10.4',
    clientId: '5',
    userAgent:
      'com.google.ios.youtube/20.10.4 (iPhone16,2; U; CPU iOS 18_3_2 like Mac OS X;)',
    extraClientFields: {
      deviceMake: 'Apple',
      deviceModel: 'iPhone16,2',
      osName: 'iPhone',
      osVersion: '18.3.2.22D82',
    },
  },
  {
    clientName: 'ANDROID',
    clientVersion: '20.10.38',
    clientId: '3',
    userAgent: 'com.google.android.youtube/20.10.38 (Linux; U; Android 15) gzip',
    extraClientFields: {
      androidSdkVersion: 35,
      osName: 'Android',
      osVersion: '15',
    },
  },
  {
    clientName: 'ANDROID_VR',
    clientVersion: '1.60.19',
    clientId: '28',
    userAgent:
      'com.google.android.apps.youtube.vr.oculus/1.60.19 (Linux; U; Android 12L; eureka-user Build/SQ3A.220605.009.A1) gzip',
    extraClientFields: {
      deviceMake: 'Oculus',
      deviceModel: 'Quest 3',
      androidSdkVersion: 32,
      osName: 'Android',
      osVersion: '12L',
    },
  },
  {
    clientName: 'MWEB',
    clientVersion: '2.20250214.01.00',
    clientId: '2',
    userAgent:
      'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1',
  },
];

let cachedYtVisitorData: { value: string; expiresAt: number } | null = null;
let inFlightYtVisitorData: Promise<string | null> | null = null;

interface InnerTubeClientPerf {
  avgLatencyMs: number;
  failStreak: number;
  cooldownUntil: number;
  lastSuccessAt: number;
}
const innerTubeClientPerf = new Map<string, InnerTubeClientPerf>();
const getClientPerfKey = (spec: InnerTubeClientSpec) => `${spec.clientName}@${spec.clientVersion}`;
const recordInnerTubeClientResult = (spec: InnerTubeClientSpec, ok: boolean, elapsedMs: number) => {
  const key = getClientPerfKey(spec);
  const prev = innerTubeClientPerf.get(key) ?? {
    avgLatencyMs: 650,
    failStreak: 0,
    cooldownUntil: 0,
    lastSuccessAt: 0,
  };
  if (ok) {
    innerTubeClientPerf.set(key, {
      avgLatencyMs: prev.lastSuccessAt > 0 ? prev.avgLatencyMs * 0.6 + elapsedMs * 0.4 : elapsedMs,
      failStreak: 0,
      cooldownUntil: 0,
      lastSuccessAt: Date.now(),
    });
  } else {
    const nextStreak = prev.failStreak + 1;
    innerTubeClientPerf.set(key, {
      ...prev,
      failStreak: nextStreak,
      cooldownUntil: nextStreak >= 3 ? Date.now() + 60_000 : 0,
    });
  }
};

function refreshYouTubeVisitorData(): void {
  if (inFlightYtVisitorData) return;
  inFlightYtVisitorData = (async () => {
    try {
      const res = await httpJson<{ responseContext?: { visitorData?: string } }>(
        'https://www.youtube.com/youtubei/v1/visitor_id?prettyPrint=false',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: {
            context: {
              client: {
                clientName: 'ANDROID_VR',
                clientVersion: '1.61.48',
                hl: 'es',
                gl: 'ES',
              },
            },
          },
          timeoutMs: 2500,
        },
      );
      const vid = res?.responseContext?.visitorData?.trim();
      if (vid && vid.length > 10) {
        const expiresAt = Date.now() + 30 * 60 * 1000;
        cachedYtVisitorData = { value: vid, expiresAt };
        writePersistedToken(YT_VISITOR_DATA_KEY, vid, expiresAt);
        return vid;
      }
      return null;
    } catch {
      return null;
    } finally {
      inFlightYtVisitorData = null;
    }
  })();
}

function getYouTubeVisitorDataCached(): string | null {
  if (!cachedYtVisitorData) {
    cachedYtVisitorData = readPersistedToken(YT_VISITOR_DATA_KEY);
  }
  if (cachedYtVisitorData && cachedYtVisitorData.expiresAt > Date.now()) {
    return cachedYtVisitorData.value;
  }
  refreshYouTubeVisitorData();
  return null;
}

async function getYouTubeVisitorDataReady(maxWaitMs = 600): Promise<string | null> {
  if (!cachedYtVisitorData) {
    cachedYtVisitorData = readPersistedToken(YT_VISITOR_DATA_KEY);
  }
  if (cachedYtVisitorData && cachedYtVisitorData.expiresAt > Date.now()) {
    return cachedYtVisitorData.value;
  }
  refreshYouTubeVisitorData();
  if (!inFlightYtVisitorData) return null;
  try {
    return await Promise.race([
      inFlightYtVisitorData,
      new Promise<null>((resolve) => setTimeout(() => resolve(null), maxWaitMs)),
    ]);
  } catch {
    return null;
  }
}

async function fetchInnerTubeAudioWithClient(
  videoId: string,
  spec: InnerTubeClientSpec,
  targetBitrateKbps: 96 | 160 | 320 = 320,
  preferCodec: 'opus' | 'aac' = 'opus',
  visitorDataOverride?: string | null,
): Promise<ResolvedStreamResult | null> {
  try {
    const visitorData = visitorDataOverride !== undefined ? visitorDataOverride : getYouTubeVisitorDataCached();
    const payload = await httpJson<{
      playabilityStatus?: { status?: string };
      videoDetails?: { lengthSeconds?: string };
      playerConfig?: {
        audioConfig?: {
          loudnessDb?: number;
          perceptualLoudnessDb?: number;
        };
      };
      streamingData?: {
        hlsManifestUrl?: string;
        adaptiveFormats?: Array<{
          url?: string;
          mimeType?: string;
          bitrate?: number;
          itag?: number;
        }>;
      };
    }>('https://www.youtube.com/youtubei/v1/player?prettyPrint=false', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'User-Agent': spec.userAgent,
        'X-YouTube-Client-Name': spec.clientId,
        'X-YouTube-Client-Version': spec.clientVersion,
        ...(visitorData ? { 'X-Goog-Visitor-Id': visitorData } : {}),
      },
      body: {
        context: {
          client: {
            clientName: spec.clientName,
            clientVersion: spec.clientVersion,
            hl: 'es',
            gl: 'ES',
            ...(visitorData ? { visitorData } : {}),
            ...(spec.extraClientFields ?? {}),
          },
        },
        videoId,
        contentCheckOk: true,
        racyCheckOk: true,
      },
      timeoutMs: 2200,
    });

    if (payload.playabilityStatus?.status !== 'OK') return null;
    const formats = (payload.streamingData?.adaptiveFormats ?? []).filter(
      (f) => Boolean(f.url) && (f.mimeType ?? '').startsWith('audio/'),
    );
    if (formats.length === 0) {
      const hlsUrl = payload.streamingData?.hlsManifestUrl?.trim();
      if (hlsUrl && /^https?:\/\//i.test(hlsUrl)) {
        const lenSec = Number(payload.videoDetails?.lengthSeconds);
        const rawLoudness =
          payload.playerConfig?.audioConfig?.loudnessDb ??
          payload.playerConfig?.audioConfig?.perceptualLoudnessDb;
        const loudnessDb =
          typeof rawLoudness === 'number' && Number.isFinite(rawLoudness) && rawLoudness >= -30 && rawLoudness <= 20
            ? Math.round(rawLoudness * 100) / 100
            : undefined;
        return {
          url: hlsUrl,
          userAgent: spec.userAgent,
          durationSec: Number.isFinite(lenSec) && lenSec > 10 ? Math.round(lenSec) : undefined,
          loudnessDb,
          formatLabel: 'HLS · Completa',
          sampleRateLabel: 'YouTube Music · Completa',
        };
      }
      return null;
    }

    const sortedByBitrate = [...formats].sort((a, b) => (b.bitrate ?? 0) - (a.bitrate ?? 0));
    const hqOpus = sortedByBitrate.filter(
      (f) => (f.mimeType ?? '').startsWith('audio/webm') && (f.bitrate ?? 0) >= 110000,
    );
    const midOpus = sortedByBitrate.filter(
      (f) =>
        (f.mimeType ?? '').startsWith('audio/webm') &&
        (f.bitrate ?? 0) >= 60000 &&
        (f.bitrate ?? 0) < 115000,
    );
    const anyOpus = sortedByBitrate.filter(
      (f) => (f.mimeType ?? '').startsWith('audio/webm') && (f.bitrate ?? 0) >= 48000,
    );
    const hqMp4Audio = sortedByBitrate.filter(
      (f) =>
        (f.mimeType ?? '').startsWith('audio/mp4') &&
        !(f.mimeType ?? '').includes('mp4a.40.5') &&
        (f.bitrate ?? 0) >= 96000,
    );
    const mp4Audio = sortedByBitrate.filter((f) => (f.mimeType ?? '').startsWith('audio/mp4'));

    // Prioritize crisp Opus (itag 251 ~160 kbps) over AAC-LC (itag 140 ~128 kbps) for cleaner highs/lows & lower data use.
    // On very weak signal (96 kbps tier), pick lighter Opus (e.g. itag 250 ~70 kbps) so playback stays smooth.
    // When preferCodec === 'aac' (automatic fallback if an Opus URL failed), choose universal AAC-LC (MP4) first.
    const best =
      preferCodec === 'aac'
        ? hqMp4Audio[0] ?? mp4Audio[0] ?? hqOpus[0] ?? anyOpus[0] ?? sortedByBitrate[0]
        : targetBitrateKbps === 96
          ? midOpus[0] ?? hqOpus[0] ?? hqMp4Audio[0] ?? anyOpus[0] ?? sortedByBitrate[0]
          : hqOpus[0] ?? hqMp4Audio[0] ?? anyOpus[0] ?? mp4Audio[0] ?? sortedByBitrate[0];
    if (!best?.url) return null;

    const rawLoudness =
      payload.playerConfig?.audioConfig?.loudnessDb ??
      payload.playerConfig?.audioConfig?.perceptualLoudnessDb;
    const loudnessDb =
      typeof rawLoudness === 'number' && Number.isFinite(rawLoudness) && rawLoudness >= -30 && rawLoudness <= 20
        ? Math.round(rawLoudness * 100) / 100
        : undefined;

    const lenSec = Number(payload.videoDetails?.lengthSeconds);
    const durationSec = Number.isFinite(lenSec) && lenSec > 10 ? Math.round(lenSec) : undefined;
    const isOpus = (best.mimeType ?? '').startsWith('audio/webm');
    const approxKbps = Math.round((best.bitrate ?? 0) / 1000);
    const formatLabel = isOpus
      ? approxKbps >= 110
        ? 'Opus · 160 kbps'
        : approxKbps >= 60
          ? 'Opus · Ligero'
          : 'Opus · Completa'
      : approxKbps >= 110
        ? 'AAC · 128 kbps'
        : 'AAC · Completa';
    return {
      url: best.url,
      userAgent: spec.userAgent,
      durationSec,
      loudnessDb,
      formatLabel,
      sampleRateLabel: 'YouTube Music · Completa',
    };
  } catch {
    return null;
  }
}

async function resolveYouTubeAudioStream(
  videoId: string,
  force = false,
  targetBitrateKbps: 96 | 160 | 320 = 320,
  preferCodec: 'opus' | 'aac' = 'opus',
): Promise<ResolvedStreamResult | null> {
  const cleanId = videoId.trim();
  if (!cleanId) return null;
  const tierKey = targetBitrateKbps === 96 ? 'low' : 'std';
  const cacheKey = `${cleanId}::${tierKey}::${preferCodec}`;
  if (!force) {
    const cached = ytStreamCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.result;
    }
    const existing = ytStreamInFlight.get(cacheKey);
    if (existing) return existing;
  } else {
    ytStreamCache.delete(cacheKey);
  }

  const task = (async (): Promise<ResolvedStreamResult | null> => {
    try {
      const now = Date.now();
      const healthy = INNERTUBE_AUDIO_CLIENTS.filter((client) => {
        const perf = innerTubeClientPerf.get(getClientPerfKey(client));
        return !perf || perf.cooldownUntil <= now;
      });
      const pool = healthy.length > 0 ? healthy : INNERTUBE_AUDIO_CLIENTS;
      const orderedClients = [...pool].sort((a, b) => {
        const pa = innerTubeClientPerf.get(getClientPerfKey(a));
        const pb = innerTubeClientPerf.get(getClientPerfKey(b));
        const la = pa?.lastSuccessAt ? pa.avgLatencyMs : 700;
        const lb = pb?.lastSuccessAt ? pb.avgLatencyMs : 700;
        return la - lb;
      });

      const visitorData = await getYouTubeVisitorDataReady(600);
      const raceBatch = (clients: InnerTubeClientSpec[]) =>
        firstProgressiveOrFast(
          clients.map(async (client) => {
            const startedAt = Date.now();
            const res = await fetchInnerTubeAudioWithClient(
              cleanId,
              client,
              targetBitrateKbps,
              preferCodec,
              visitorData,
            );
            recordInnerTubeClientResult(client, Boolean(res?.url), Date.now() - startedAt);
            return res;
          }),
          (r) => r.url,
          80,
        );

      // Race only the top 3 fastest healthy clients first to avoid saturating mobile data
      // and the Capacitor HTTP bridge; fall back to remaining clients only if they all fail.
      const primaryBatch = orderedClients.slice(0, 3);
      const fallbackBatch = orderedClients.slice(3);
      let result = await raceBatch(primaryBatch);
      if (!result?.url && fallbackBatch.length > 0) {
        result = await raceBatch(fallbackBatch);
      }
      if (!result?.url) return null;

      if (ytStreamCache.size > 400) {
        const firstKey = ytStreamCache.keys().next().value;
        if (firstKey) ytStreamCache.delete(firstKey);
      }
      ytStreamCache.set(cacheKey, {
        result,
        expiresAt: Date.now() + 3 * 60 * 60 * 1000,
      });
      return result;
    } finally {
      ytStreamInFlight.delete(cacheKey);
    }
  })();

  ytStreamInFlight.set(cacheKey, task);
  return task;
}

function jsonResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

const exploreCache = new Map<string, { payload: unknown; expiresAt: number }>();

async function handleApiRequest(url: URL, init?: RequestInit): Promise<Response> {
  const pathname = url.pathname;

  if (pathname === '/api/music/explore') {
    const genre = url.searchParams.get('genre') ?? undefined;
    const cacheKey = genre || 'all';
    const cached = exploreCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return jsonResponse(cached.payload);
    }

    const audParams = new URLSearchParams({ limit: '16', app_name: 'MeloDix' });
    if (genre && genre !== 'Todos') audParams.set('genre', genre);

    const [homeRes, urbanRes, popRes, audRes] = await Promise.allSettled([
      fetchYouTubeMusicHome(),
      searchYouTubeMusic('éxitos urbanos 2026', 14, 'songs'),
      searchYouTubeMusic('top hits pop electrónica 2026', 14, 'songs'),
      fetchAudiusList(`https://api.audius.co/v1/tracks/trending?${audParams.toString()}`),
    ]);

    const home = homeRes.status === 'fulfilled' ? homeRes.value : [];
    const urban = urbanRes.status === 'fulfilled' ? urbanRes.value : [];
    const pop = popRes.status === 'fulfilled' ? popRes.value : [];
    const audius = audRes.status === 'fulfilled' ? audRes.value : [];
    const charts = dedupeTracks([urban, pop, home]);
    const mixes = dedupeTracks([home, urban, pop]).slice(0, 9);

    const payload = {
      featured: charts[0] ?? audius[0] ?? null,
      moreForYou: charts.slice(1, 4),
      mixes,
      forgottenFavorites: dedupeTracks([pop.slice(3), urban.slice(4), audius]).slice(0, 8),
      charts,
      audius,
      partialError: charts.length === 0 && audius.length === 0,
    };

    if (!payload.partialError) {
      exploreCache.set(cacheKey, {
        payload,
        expiresAt: Date.now() + 5 * 60 * 1000,
      });
    }

    return jsonResponse(payload);
  }

  if (pathname === '/api/catalog/spanish/artists') {
    const cat = await loadSpanishCatalog();
    if (!cat) {
      return jsonResponse({ generatedAt: '', artistCount: 0, totalReleases: 0, totalUniqueTracks: 0, artists: [] });
    }
    const category = url.searchParams.get('category')?.trim();
    const q = normText(url.searchParams.get('q') ?? '');
    const artists = cat.artists
      .filter((a) => {
        if (a.slug === 'morad' || normText(a.name) === 'morad') return false;
        if (category && category !== 'Todas' && category !== 'Todos') {
          if (category === 'Destacados' && !a.featured) return false;
          if (category !== 'Destacados' && a.category !== category) return false;
        }
        if (q) return normText(a.name).includes(q) || a.slug.includes(q);
        return true;
      })
      .map((a) => {
        let albumCount = 0;
        let epCount = 0;
        let singleCount = 0;
        let latestYear = 0;
        for (const r of a.releases) {
          if (r.releaseType === 'Álbum') albumCount += 1;
          else if (r.releaseType === 'EP') epCount += 1;
          else singleCount += 1;
          if (r.year > latestYear) latestYear = r.year;
        }
        return {
          slug: a.slug,
          name: a.name,
          category: a.category,
          featured: a.featured,
          avatarUrl: a.avatarUrl,
          releaseCount: a.releaseCount,
          albumCount,
          epCount,
          singleCount,
          uniqueTrackCount: a.uniqueTrackCount,
          latestYear,
        };
      });

    return jsonResponse({
      generatedAt: cat.generatedAt,
      artistCount: cat.artistCount,
      totalReleases: cat.totalReleases,
      totalUniqueTracks: cat.totalUniqueTracks,
      artists,
    });
  }

  if (pathname === '/api/catalog/latin/artists') {
    const cat = await loadLatinCatalog();
    if (!cat) {
      return jsonResponse({
        generatedAt: '',
        artistCount: 0,
        hydratedCount: 0,
        totalReleases: 0,
        totalUniqueTracks: 0,
        countries: LATIN_COUNTRY_GROUPS,
        genres: LATIN_GENRES_20,
        artists: [],
      });
    }
    const country = url.searchParams.get('country')?.trim();
    const genre = url.searchParams.get('genre')?.trim();
    const q = normText(url.searchParams.get('q') ?? '');

    const artists = cat.artists
      .filter((a) => {
        if (country && country !== 'Todos' && country !== 'Todas') {
          if (country === 'Destacados' && !a.featured) return false;
          if (country !== 'Destacados' && a.country !== country) return false;
        }
        if (genre && genre !== 'Todos' && genre !== 'Todas') {
          if (a.primaryGenre !== genre && !a.genres.includes(genre)) return false;
        }
        if (q) {
          return normText(a.name).includes(q) || a.slug.includes(q) || normText(a.country).includes(q);
        }
        return true;
      })
      .map((a) => {
        let albumCount = 0;
        let epCount = 0;
        let singleCount = 0;
        let latestYear = 0;
        for (const r of a.releases) {
          if (r.releaseType === 'Álbum') albumCount += 1;
          else if (r.releaseType === 'EP') epCount += 1;
          else singleCount += 1;
          if (r.year > latestYear) latestYear = r.year;
        }
        return {
          slug: a.slug,
          name: a.name,
          country: a.country,
          regionGroup: a.regionGroup,
          primaryGenre: a.primaryGenre,
          genres: a.genres,
          featured: a.featured,
          avatarUrl: a.avatarUrl,
          hydrated: a.hydrated,
          releaseCount: a.releaseCount,
          albumCount,
          epCount,
          singleCount,
          uniqueTrackCount: a.uniqueTrackCount,
          latestYear,
        };
      });

    return jsonResponse({
      generatedAt: cat.generatedAt,
      artistCount: cat.artists.length,
      hydratedCount: cat.artists.filter((a) => a.hydrated).length,
      totalReleases: cat.artists.reduce((s, a) => s + a.releaseCount, 0),
      totalUniqueTracks: cat.artists.reduce((s, a) => s + a.uniqueTrackCount, 0),
      countries: LATIN_COUNTRY_GROUPS,
      genres: LATIN_GENRES_20,
      artists,
    });
  }

  if (pathname === '/api/catalog/latin/collaborations') {
    const cat = await loadLatinCatalog();
    if (!cat) return jsonResponse({ items: [] });
    const country = url.searchParams.get('country')?.trim();
    const genre = url.searchParams.get('genre')?.trim();
    const q = normText(url.searchParams.get('q') ?? '');
    const kind = url.searchParams.get('kind') ?? 'all';
    const limit = Number(url.searchParams.get('limit')) || 60;

    const items: Array<{
      track: ApiTrack;
      primaryArtist: string;
      primaryArtistSlug: string;
      country: string;
      releaseType: 'Álbum' | 'EP' | 'Single';
    }> = [];
    const seen = new Set<string>();

    for (const a of cat.artists) {
      if (country && country !== 'Todos' && country !== 'Destacados' && a.country !== country) continue;
      if (genre && genre !== 'Todos' && a.primaryGenre !== genre && !a.genres.includes(genre)) continue;
      for (const rel of a.releases) {
        for (const tr of rel.tracks) {
          if (seen.has(tr.canonicalId)) continue;
          const isCollab = tr.collaborators.length > 0;
          const isSession = /bzrp|music sessions|gallery session|tiny desk/i.test(tr.title);
          const isSingle = rel.releaseType === 'Single' || Boolean(tr.originallySingle);
          if (kind === 'collabs' && !isCollab) continue;
          if (kind === 'singles' && !isSingle) continue;
          if (kind === 'sessions' && !isSession) continue;
          if (q) {
            const hay = normText(`${tr.title} ${tr.artist} ${tr.collaborators.join(' ')} ${rel.title}`);
            if (!hay.includes(q)) continue;
          }
          seen.add(tr.canonicalId);
          items.push({
            track: mapCatalogTrack(tr, a, true),
            primaryArtist: a.name,
            primaryArtistSlug: a.slug,
            country: a.country,
            releaseType: rel.releaseType,
          });
          if (items.length >= limit) {
            return jsonResponse({ items });
          }
        }
      }
    }
    return jsonResponse({ items });
  }

  if (pathname === '/api/catalog/spanish/sync' || pathname === '/api/catalog/latin/sync') {
    const artist = url.searchParams.get('artist')?.trim() ?? '';
    return jsonResponse({ slug: normText(artist), name: artist, addedReleases: 0 });
  }

  if (pathname === '/api/music/yt-stream') {
    const videoId = url.searchParams.get('videoId')?.trim() ?? '';
    const title = url.searchParams.get('title')?.trim() ?? '';
    const artist = url.searchParams.get('artist')?.trim() ?? '';
    const force = url.searchParams.get('force') === '1';
    const prefer = url.searchParams.get('prefer') ?? '';
    const rawBitrate = Number(url.searchParams.get('bitrate'));
    const targetBitrate: 96 | 160 | 320 = rawBitrate === 96 ? 96 : rawBitrate === 160 ? 160 : 320;
    const preferCodec: 'opus' | 'aac' = url.searchParams.get('codec') === 'aac' ? 'aac' : 'opus';
    const altVideoIds = (url.searchParams.get('altVideoIds') ?? '')
      .split(',')
      .map((id) => id.trim())
      .filter((id) => /^[a-zA-Z0-9_-]{6,20}$/.test(id) && id !== videoId)
      .slice(0, 4);
    if (!videoId) return jsonResponse({ error: 'Falta videoId' }, 400);

    const resolveYtWithAlts = async (): Promise<ResolvedStreamResult | null> => {
      const primary = await resolveYouTubeAudioStream(videoId, force, targetBitrate, preferCodec);
      if (primary?.url) return primary;
      if (altVideoIds.length === 0) return null;
      return firstNonNull(
        altVideoIds.map((altId) => resolveYouTubeAudioStream(altId, force, targetBitrate, preferCodec)),
      );
    };

    const racers: Array<Promise<ResolvedStreamResult | null>> = [];
    if (prefer !== 'saavn') {
      // Resolve primary videoId immediately; avoid fanning out altVideoIds in parallel
      // on mobile so the primary request gets full bandwidth and bridge throughput.
      racers.push(resolveYtWithAlts());
    }
    if (title && artist && prefer !== 'yt') {
      racers.push(findExactSaavnStream(title, artist, 2400, force));
      racers.push(findExactSoundCloudDirectStream(title, artist, undefined, 2600));
    }
    if (racers.length === 0) {
      racers.push(resolveYtWithAlts());
    }

    const winner = await firstProgressiveOrFast(racers, (r) => r.url, 120);
    if (!winner?.url) return jsonResponse({ error: 'No disponible' }, 404);
    return jsonResponse({
      streamUrl: winner.url,
      streamUserAgent: winner.userAgent,
      durationSec: winner.durationSec,
      loudnessDb: winner.loudnessDb,
      formatLabel: winner.formatLabel,
      sampleRateLabel: winner.sampleRateLabel,
    });
  }

  if (pathname === '/api/music/resolve') {
    const title = url.searchParams.get('title')?.trim() ?? '';
    const artist = url.searchParams.get('artist')?.trim() ?? '';
    const collab = url.searchParams.get('collab')?.trim() ?? '';
    const force = url.searchParams.get('force') === '1';
    const preferParam = url.searchParams.get('prefer') ?? '';
    const preferYt = preferParam === 'yt';
    const preferStream = preferParam === 'stream';
    const knownYtIdParam = url.searchParams.get('ytVideoId')?.trim() ?? '';
    const knownYtVideoId = /^[A-Za-z0-9_-]{11}$/.test(knownYtIdParam) ? knownYtIdParam : '';
    const knownScIdParam = url.searchParams.get('scTrackId')?.trim() ?? '';
    const knownScTrackId = /^[0-9]{4,16}$/.test(knownScIdParam) ? knownScIdParam : '';
    const knownAudiusIdParam = url.searchParams.get('audiusId')?.trim() ?? '';
    const knownAudiusId = /^[A-Za-z0-9_-]{3,32}$/.test(knownAudiusIdParam) ? knownAudiusIdParam : '';
    const qualityMode = url.searchParams.get('quality') === 'data' ? 'data' : 'high';
    const rawBitrate = Number(url.searchParams.get('bitrate'));
    const preferCodec: 'opus' | 'aac' = url.searchParams.get('codec') === 'aac' ? 'aac' : 'opus';
    const targetBitrate: 96 | 160 | 320 =
      rawBitrate === 96 ? 96 : rawBitrate === 160 ? 160 : qualityMode === 'data' ? 160 : 320;
    const isWeakSignal =
      url.searchParams.get('signal') === 'weak' || (qualityMode === 'data' && targetBitrate === 96);
    const providerTimeoutMs = isWeakSignal ? 2800 : 2200;
    const resolveDeadlineMs = isWeakSignal ? 3000 : 2200;
    const adaptQuality = (payload: Record<string, unknown>) => {
      const sUrl = typeof payload.streamUrl === 'string' ? payload.streamUrl : '';
      if (qualityMode !== 'data' || !sUrl || !/saavncdn\.com|jiosaavn/i.test(sUrl)) return payload;
      if (targetBitrate === 96) {
        const ultraLightUrl = sUrl.replace(/_(?:320|160)(\.(?:mp4|m4a))(\?|$)/i, '_96$1$2');
        return {
          ...payload,
          streamUrl: ultraLightUrl,
          formatLabel: ultraLightUrl !== sUrl ? 'Audio Ligero · 96 kbps' : payload.formatLabel,
        };
      }
      const lightUrl = sUrl.replace(/_320(\.(?:mp4|m4a))(\?|$)/i, '_160$1$2');
      return {
        ...payload,
        streamUrl: lightUrl,
        formatLabel: lightUrl !== sUrl ? 'Audio Ligero · 160 kbps' : payload.formatLabel,
      };
    };
    const durRaw = Number(url.searchParams.get('duration'));
    const targetDurationSec =
      Number.isFinite(durRaw) && durRaw > 45 && durRaw < 1200 ? Math.round(durRaw) : undefined;
    if (!title || !artist) return jsonResponse({ error: 'Faltan title o artist' }, 400);

    const normArtistKey = normText(artist) || artist.toLowerCase().trim();
    const normTitleKey = normText(title) || title.toLowerCase().trim();
    const cacheKey = `${normArtistKey}::${normTitleKey}`;
    if (!force && !preferYt && knownAudiusId && !knownScTrackId && !knownYtVideoId) {
      const directAudiusPayload = {
        audiusId: knownAudiusId,
        streamUrl: `https://api.audius.co/v1/tracks/${encodeURIComponent(knownAudiusId)}/stream?app_name=MeloDix`,
        streamUserAgent: MOBILE_CHROME_UA,
        durationSec: targetDurationSec,
        formatLabel: 'MP3 · Completa',
        sampleRateLabel: 'Streaming · Completa',
      };
      return jsonResponse(directAudiusPayload);
    }
    if (!force && !preferYt) {
      const cached = resolveApiCache.get(cacheKey);
      if (cached && cached.expiresAt > Date.now()) {
        const cachedPayload = cached.payload as Record<string, unknown>;
        if (!preferStream || typeof cachedPayload.streamUrl === 'string') {
          return jsonResponse(adaptQuality(cachedPayload));
        }
      }

      const existing = resolveApiInFlight.get(cacheKey);
      if (existing && !preferStream) {
        const payload = await existing;
        return payload ? jsonResponse(adaptQuality(payload as Record<string, unknown>)) : jsonResponse({ error: 'No encontrado' }, 404);
      }
    } else if (force) {
      resolveApiCache.delete(cacheKey);
    }

    const cleanQuery = buildCleanStreamQuery(title, artist);
    const queryText = collab
      ? `${cleanQuery || `${artist} ${title}`} ${collab.split(',')[0]}`
      : cleanQuery || `${artist} ${title}`;
    const task = (async () => {
      try {
        const toPayload = (res: ResolvedStreamResult | null) =>
          res?.url
            ? {
                streamUrl: res.url,
                streamUserAgent: res.userAgent,
                durationSec: res.durationSec,
                loudnessDb: res.loudnessDb,
                formatLabel: res.formatLabel,
                sampleRateLabel: res.sampleRateLabel,
                ...(res.scTrackId ? { scTrackId: res.scTrackId } : {}),
                ...(res.audiusId ? { audiusId: res.audiusId } : {}),
              }
            : null;

        // Race direct JioSaavn, SoundCloud CDN, Audius, and YouTube Innertube in parallel with signal-adaptive timeouts
        const saavnPromise = preferYt
          ? Promise.resolve(null)
          : findExactSaavnStream(title, artist, providerTimeoutMs, force, targetDurationSec).then(toPayload);

        // Skip SoundCloud search completely when the shared track directory already knows scTrackId
        const scPromise = preferYt
          ? Promise.resolve(null)
          : (knownScTrackId
              ? resolveSoundCloudTrackById(knownScTrackId, providerTimeoutMs).then(
                  (direct) =>
                    direct ??
                    findExactSoundCloudDirectStream(title, artist, targetDurationSec, providerTimeoutMs),
                )
              : findExactSoundCloudDirectStream(title, artist, targetDurationSec, providerTimeoutMs)
            ).then(toPayload);

        const audPromise = preferYt
          ? Promise.resolve(null)
          : knownAudiusId
            ? Promise.resolve({
                audiusId: knownAudiusId,
                streamUrl: `https://api.audius.co/v1/tracks/${encodeURIComponent(knownAudiusId)}/stream?app_name=MeloDix`,
                streamUserAgent: MOBILE_CHROME_UA,
                durationSec: targetDurationSec,
                formatLabel: 'MP3 · Completa',
                sampleRateLabel: 'Streaming · Completa',
              })
            : searchAudiusDirect(queryText, providerTimeoutMs, 12).then((list) => {
                const valid = list.filter((cand) => {
                  if (!cand.streamUrl || isDisallowedScTitleLocal(cand.title, title)) return false;
                  if (targetDurationSec && targetDurationSec > 60) {
                    return Math.abs(cand.durationSec - targetDurationSec) <= 35;
                  }
                  return cand.durationSec >= 105;
                });
                const match = valid.find((c) =>
                  isExactTrackMatch({
                    targetTitle: title,
                    targetArtist: artist,
                    targetDurationSec,
                    candidateTitle: c.title,
                    candidateArtist: c.artist,
                    candidateDurationSec: c.durationSec,
                  }),
                );
                const audiusMatch = match?.streamUrl
                  ? /audius\.co\/v1\/tracks\/([A-Za-z0-9_-]{3,32})\/stream/i.exec(match.streamUrl)
                  : null;
                return match?.streamUrl
                  ? {
                      streamUrl: match.streamUrl,
                      streamUserAgent: MOBILE_CHROME_UA,
                      durationSec: match.durationSec > 60 ? match.durationSec : targetDurationSec,
                      formatLabel: match.formatLabel,
                      sampleRateLabel: match.sampleRateLabel,
                      ...(audiusMatch ? { audiusId: audiusMatch[1] } : {}),
                    }
                  : null;
              });

        const ytChainPromise = knownYtVideoId
          ? resolveYouTubeAudioStream(knownYtVideoId, force, targetBitrate, preferCodec).then((ytAudio) =>
              ytAudio?.url
                ? {
                    ytVideoId: knownYtVideoId,
                    streamUrl: ytAudio.url,
                    streamUserAgent: ytAudio.userAgent,
                    durationSec: ytAudio.durationSec ?? targetDurationSec,
                    loudnessDb: ytAudio.loudnessDb,
                    formatLabel: ytAudio.formatLabel,
                    sampleRateLabel: ytAudio.sampleRateLabel,
                  }
                : { ytVideoId: knownYtVideoId },
            )
          : searchYouTubeMusic(queryText, 8, 'songs', providerTimeoutMs)
              .catch(() => [])
              .then(async (ytSongs) => {
                // Strictly require an exact title/artist/duration/variant match — never substitute ytSongs[0]
                const exact = ytSongs.find((c) =>
                  isExactTrackMatch({
                    targetTitle: title,
                    targetArtist: artist,
                    targetDurationSec,
                    candidateTitle: c.title,
                    candidateArtist: c.artist,
                    candidateDurationSec: c.durationSec,
                  }),
                );
                if (!exact?.ytVideoId) return null;
                const ytAudio = await resolveYouTubeAudioStream(exact.ytVideoId, force, targetBitrate, preferCodec);
                return {
                  ytVideoId: exact.ytVideoId,
                  streamUrl: ytAudio?.url,
                  streamUserAgent: ytAudio?.userAgent,
                  durationSec: ytAudio?.durationSec ?? exact.durationSec,
                  loudnessDb: ytAudio?.loudnessDb,
                  formatLabel: ytAudio?.formatLabel ?? exact.formatLabel,
                  sampleRateLabel: ytAudio?.sampleRateLabel ?? exact.sampleRateLabel,
                };
              });

        const saveCache = (p: Record<string, unknown> | null) => {
          if (!p) return;
          if (resolveApiCache.size > 400) {
            const firstKey = resolveApiCache.keys().next().value;
            if (firstKey) resolveApiCache.delete(firstKey);
          }
          resolveApiCache.set(cacheKey, {
            payload: p,
            expiresAt: Date.now() + 90 * 60 * 1000,
          });
        };

        // Return the first playable direct stream within a signal-adaptive ceiling (950ms normal, 2600ms weak signal);
        // slower branches continue populating resolveApiCache in the background for instant future plays.
        const fastWinner = await Promise.race([
          firstProgressiveOrFast<Record<string, unknown>>(
            [
              saavnPromise.then((res) => (res?.streamUrl ? res : null)),
              scPromise.then((res) => (res?.streamUrl ? res : null)),
              ytChainPromise.then((res) => (res?.streamUrl ? res : null)),
              audPromise.then((res) => (res?.streamUrl ? res : null)),
            ],
            (r) => (typeof r.streamUrl === 'string' ? r.streamUrl : undefined),
            120,
          ),
          new Promise<null>((resolve) => setTimeout(() => resolve(null), resolveDeadlineMs)),
        ]);

        // Enrich cache in the background when all providers settle
        void Promise.all([saavnPromise, scPromise, ytChainPromise, audPromise]).then(
          ([sv, sc, yt, aud]) => {
            const best =
              (sv?.streamUrl ? sv : null) ??
              (sc?.streamUrl ? sc : null) ??
              (yt?.streamUrl ? yt : null) ??
              (aud?.streamUrl ? aud : null) ??
              (preferStream ? null : yt);
            if (best) saveCache(best);
          },
        );

        if (fastWinner) {
          saveCache(fastWinner);
          return fastWinner;
        }
        // Avoid returning a cold 404 when a direct provider missed the deadline by a hair or YT already found a match
        if (!preferStream) {
          const fallbackYt = await Promise.race([
            ytChainPromise,
            new Promise<null>((resolve) => setTimeout(() => resolve(null), 500)),
          ]);
          if (fallbackYt && (fallbackYt.streamUrl || fallbackYt.ytVideoId)) {
            saveCache(fallbackYt);
            return fallbackYt;
          }
        }
        return null;
      } finally {
        resolveApiInFlight.delete(cacheKey);
      }
    })();

    resolveApiInFlight.set(cacheKey, task);
    const payload = await task;
    if (!payload) return jsonResponse({ error: 'No encontrado' }, 404);
    return jsonResponse(adaptQuality(payload as Record<string, unknown>));
  }

  if (pathname === '/api/music/suggest') {
    const rawQ = url.searchParams.get('q')?.trim().slice(0, 80) ?? '';
    const normQ = normText(rawQ);
    if (!rawQ || normQ.length < 2) {
      return jsonResponse({ queries: [], artist: null, items: [], didYouMean: null });
    }
    const compactQ = normQ.replace(/\s+/g, '');
    const [esCat, latCat] = await Promise.all([loadSpanishCatalog(), loadLatinCatalog()]);
    const queries: string[] = [];
    const seenQ = new Set<string>();
    const pushQ = (q: string) => {
      const cleaned = q.trim();
      const k = normText(cleaned);
      if (!cleaned || k.length < 2 || k === 'morad' || seenQ.has(k)) return;
      seenQ.add(k);
      queries.push(cleaned);
    };

    let artist: ApiArtistSummary | null = null;
    const items: Array<{
      id: string;
      kind: 'track' | 'album';
      title: string;
      subtitle: string;
      coverUrl?: string;
      artist: string;
      artistBrowseId?: string;
      albumId?: string;
      year?: string;
      track?: ApiTrack;
    }> = [];
    const candidates: Array<{ name: string; popularity?: number }> = [];

    const checkLocalArtist = (a: { slug: string; name: string; avatarUrl?: string; category?: string; primaryGenre?: string }, isLatin: boolean) => {
      if (a.slug === 'morad') return;
      const na = normText(a.name);
      const ca = na.replace(/\s+/g, '');
      if (na.includes(normQ) || (compactQ.length >= 2 && ca.includes(compactQ))) {
        candidates.push({ name: a.name, popularity: isLatin ? 800_000 : 500_000 });
        if (!artist) {
          artist = {
            browseId: isLatin ? `lat-cat-${a.slug}` : `es-cat-${a.slug}`,
            name: a.name,
            subtitle: 'Artista',
            avatarUrl: a.avatarUrl,
          };
        }
        pushQ(a.name.toLowerCase());
      }
    };
    esCat?.artists.forEach((a) => checkLocalArtist(a, false));
    latCat?.artists.forEach((a) => checkLocalArtist(a, true));

    const fetchDz = async <T,>(dzUrl: string): Promise<T | null> => {
      try {
        const r = await fetch(dzUrl, { signal: AbortSignal.timeout(900) });
        if (!r.ok) return null;
        return (await r.json()) as T;
      } catch {
        return null;
      }
    };

    const [dzArt, dzTr] = await Promise.all([
      fetchDz<{ data?: Array<{ id?: number; name?: string; nb_fan?: number; picture_big?: string; picture_medium?: string }> }>(
        `https://api.deezer.com/search/artist?q=${encodeURIComponent(rawQ)}&limit=6`,
      ),
      fetchDz<{ data?: Array<{ id?: number; title?: string; duration?: number; artist?: { id?: number; name?: string }; album?: { id?: number; title?: string; cover_big?: string; cover_medium?: string } }> }>(
        `https://api.deezer.com/search/track?q=${encodeURIComponent(rawQ)}&limit=5`,
      ),
    ]);

    const dzArtists = (dzArt?.data ?? []).filter((a) => a.id && a.name && normText(a.name) !== 'morad');
    dzArtists.sort((a, b) => (b.nb_fan ?? 0) - (a.nb_fan ?? 0));
    const bestDz =
      dzArtists.find((a) => normText(a.name ?? '').startsWith(normQ) || normText(a.name ?? '').replace(/\s+/g, '').startsWith(compactQ)) ??
      dzArtists.find((a) => normText(a.name ?? '').includes(normQ)) ??
      dzArtists[0];
    if (bestDz?.id && bestDz.name) {
      candidates.push({ name: bestDz.name, popularity: bestDz.nb_fan ?? 100 });
      if (!artist) {
        artist = {
          browseId: `dz-${bestDz.id}`,
          name: bestDz.name.trim(),
          subtitle: 'Artista',
          avatarUrl: bestDz.picture_big || bestDz.picture_medium,
        };
      }
      pushQ(bestDz.name.toLowerCase());
    }

    const dzTracks = dzTr?.data ?? [];
    for (const dt of dzTracks) {
      if (!dt.title || !dt.artist?.name) continue;
      pushQ(`${dt.artist.name.toLowerCase()} ${dt.title.replace(/\s*\([^)]+\)/g, '').toLowerCase()}`);
      if (queries.length >= 4) break;
    }

    if (dzTracks[0]?.album?.id && dzTracks[0].album.title && dzTracks[0].artist?.name) {
      items.push({
        id: `dz-alb-${dzTracks[0].album.id}`,
        kind: 'album',
        title: dzTracks[0].album.title.trim(),
        subtitle: `Álbum · ${dzTracks[0].artist.name.trim()}`,
        coverUrl: dzTracks[0].album.cover_big || dzTracks[0].album.cover_medium,
        artist: dzTracks[0].artist.name.trim(),
        artistBrowseId: dzTracks[0].artist.id ? `dz-${dzTracks[0].artist.id}` : artist?.browseId,
        albumId: `dz-alb-${dzTracks[0].album.id}`,
        year: String(new Date().getFullYear()),
      });
    }
    for (const dt of dzTracks) {
      if (items.length >= 2) break;
      if (!dt.id || !dt.title || !dt.artist?.name) continue;
      const track: ApiTrack = {
        id: `dz-${dt.id}`,
        title: dt.title.trim(),
        artist: dt.artist.name.trim(),
        album: dt.album?.title?.trim() || dt.title.trim(),
        genre: 'Pop',
        durationSec: Number(dt.duration) || 180,
        year: new Date().getFullYear(),
        coverUrl: dt.album?.cover_big || dt.album?.cover_medium,
        sourceType: 'stream',
        streamProvider: 'YouTube Music',
        isPreview: false,
        formatLabel: 'Audio HD · Completa',
        sampleRateLabel: 'Catálogo HD · Completa',
        artistBrowseId: dt.artist.id ? `dz-${dt.artist.id}` : undefined,
      };
      items.push({
        id: track.id,
        kind: 'track',
        title: track.title,
        subtitle: `Canción · ${track.artist}`,
        coverUrl: track.coverUrl,
        artist: track.artist,
        artistBrowseId: track.artistBrowseId,
        track,
      });
    }

    const exactMatch = candidates.some((c) => normText(c.name) === normQ);
    const didYouMean = exactMatch
      ? null
      : candidates.find((c) => {
          const nc = normText(c.name);
          const cc = nc.replace(/\s+/g, '');
          return cc === compactQ || (nc.startsWith(normQ) && nc.length - normQ.length <= 10);
        })?.name ?? null;

    return jsonResponse({ queries: queries.slice(0, 4), artist, items: items.slice(0, 2), didYouMean });
  }

  if (pathname === '/api/music/search') {
    const rawQ = url.searchParams.get('q')?.trim() ?? '';
    const source = url.searchParams.get('source') ?? 'all';
    if (!rawQ) return jsonResponse({ tracks: [], artist: null, didYouMean: null }, 400);

    const normQ = normText(rawQ);
    const compactQ = normQ.replace(/\s+/g, '');
    const wantYt = source === 'all' || source === 'ytmusic';
    const wantAudius = source === 'all' || source === 'audius';

    const fetchDzSearch = async () => {
      if (!wantYt) return { tracks: [] as ApiTrack[], artist: null as ApiArtistSummary | null };
      try {
        const [trRes, artRes] = await Promise.all([
          fetch(`https://api.deezer.com/search?q=${encodeURIComponent(rawQ)}&limit=16`, {
            signal: AbortSignal.timeout(1800),
          }).then((r) => (r.ok ? r.json() : null)).catch(() => null),
          fetch(`https://api.deezer.com/search/artist?q=${encodeURIComponent(rawQ)}&limit=6`, {
            signal: AbortSignal.timeout(1500),
          }).then((r) => (r.ok ? r.json() : null)).catch(() => null),
        ]);
        const trData = (trRes as { data?: Array<{ id?: number; title?: string; duration?: number; artist?: { id?: number; name?: string }; album?: { title?: string; cover_big?: string; cover_medium?: string } }> } | null)?.data ?? [];
        const tracks: ApiTrack[] = trData
          .filter((item) => item?.id && item.title && item.artist?.name && (item.duration ?? 0) >= 45)
          .map((item) => ({
            id: `dz-${item.id}`,
            title: item.title!.trim(),
            artist: item.artist!.name!.trim(),
            album: item.album?.title?.trim() || item.title!.trim(),
            genre: 'Urbano Latino',
            durationSec: Number(item.duration) || 180,
            year: new Date().getFullYear(),
            coverUrl: item.album?.cover_big || item.album?.cover_medium,
            sourceType: 'stream',
            streamProvider: 'YouTube Music',
            isPreview: false,
            formatLabel: 'Audio HD · Completa',
            sampleRateLabel: 'Catálogo HD · Completa',
            artistBrowseId: item.artist?.id ? `dz-${item.artist.id}` : undefined,
          }));
        const artData = ((artRes as { data?: Array<{ id?: number; name?: string; nb_fan?: number; picture_big?: string; picture_medium?: string }> } | null)?.data ?? [])
          .filter((a) => a?.id && a.name && normText(a.name) !== 'morad')
          .sort((a, b) => (b.nb_fan ?? 0) - (a.nb_fan ?? 0));
        const bestArt =
          artData.find((a) => normText(a.name ?? '').startsWith(normQ) || normText(a.name ?? '').replace(/\s+/g, '').startsWith(compactQ)) ??
          artData.find((a) => normText(a.name ?? '').includes(normQ)) ??
          artData[0];
        const artist: ApiArtistSummary | null = bestArt?.id && bestArt.name
          ? {
              browseId: `dz-${bestArt.id}`,
              name: bestArt.name.trim(),
              subtitle: bestArt.nb_fan ? `Artista · ${bestArt.nb_fan.toLocaleString('es-ES')} fans` : 'Artista',
              avatarUrl: bestArt.picture_big || bestArt.picture_medium,
            }
          : null;
        return { tracks, artist };
      } catch {
        return { tracks: [] as ApiTrack[], artist: null as ApiArtistSummary | null };
      }
    };

    const [esCat, latCat, ytRes, svRes, audRes, dzRes] = await Promise.all([
      source !== 'audius' ? loadSpanishCatalog() : Promise.resolve(null),
      source !== 'audius' ? loadLatinCatalog() : Promise.resolve(null),
      wantYt ? searchYouTubeMusic(rawQ, 20, 'songs').catch(() => []) : Promise.resolve([]),
      wantYt ? searchSaavn(rawQ).catch(() => []) : Promise.resolve([]),
      wantAudius
        ? fetchAudiusList(`https://api.audius.co/v1/tracks/search?query=${encodeURIComponent(rawQ)}&limit=10&app_name=MeloDix`)
        : Promise.resolve([]),
      fetchDzSearch(),
    ]);

    const catalogTracks: ApiTrack[] = [];
    let artistCard: ApiArtistSummary | null = dzRes.artist;

    if (esCat) {
      const matched = esCat.artists.find((a) => {
        if (a.slug === 'morad') return false;
        const na = normText(a.name);
        const ca = na.replace(/\s+/g, '');
        return na.includes(normQ) || (compactQ.length >= 3 && ca.includes(compactQ)) || (normQ.length >= 4 && normQ.includes(na));
      });
      if (matched) {
        artistCard = {
          browseId: `es-cat-${matched.slug}`,
          name: matched.name,
          subtitle: `${matched.category} · ${matched.releaseCount} lanzamientos`,
          avatarUrl: matched.avatarUrl,
        };
      }
      for (const a of esCat.artists) {
        if (a.slug === 'morad') continue;
        const na = normText(a.name);
        const aMatch = na.includes(normQ) || (compactQ.length >= 3 && na.replace(/\s+/g, '').includes(compactQ));
        for (const r of a.releases) {
          for (const tr of r.tracks) {
            if (aMatch || normText(tr.title).includes(normQ) || normText(tr.album).includes(normQ)) {
              catalogTracks.push(mapCatalogTrack(tr, a, false));
              if (catalogTracks.length >= 16) break;
            }
          }
          if (catalogTracks.length >= 16) break;
        }
        if (catalogTracks.length >= 16) break;
      }
    }

    if (latCat) {
      const matched = latCat.artists.find((a) => {
        const na = normText(a.name);
        const ca = na.replace(/\s+/g, '');
        return na.includes(normQ) || (compactQ.length >= 3 && ca.includes(compactQ)) || (normQ.length >= 4 && normQ.includes(na));
      });
      if (matched && !artistCard) {
        artistCard = {
          browseId: `lat-cat-${matched.slug}`,
          name: matched.name,
          subtitle: `${matched.country} · ${matched.primaryGenre}`,
          avatarUrl: matched.avatarUrl,
        };
      }
      for (const a of latCat.artists) {
        const na = normText(a.name);
        const aMatch = na.includes(normQ) || (compactQ.length >= 3 && na.replace(/\s+/g, '').includes(compactQ));
        for (const r of a.releases) {
          for (const tr of r.tracks) {
            if (aMatch || normText(tr.title).includes(normQ) || normText(tr.album).includes(normQ)) {
              catalogTracks.push(mapCatalogTrack(tr, a, true));
              if (catalogTracks.length >= 30) break;
            }
          }
          if (catalogTracks.length >= 30) break;
        }
        if (catalogTracks.length >= 30) break;
      }
    }

    const mergedYt = ytRes.map((yt) => {
      const match = svRes.find((sv) =>
        isExactTrackMatch({
          targetTitle: yt.title,
          targetArtist: yt.artist,
          candidateTitle: sv.title,
          candidateArtist: sv.artist,
          candidateDurationSec: sv.durationSec,
        }),
      );
      return match?.streamUrl
        ? { ...yt, streamUrl: match.streamUrl, durationSec: match.durationSec, formatLabel: 'AAC 320 · Completa' }
        : yt;
    });

    const combined =
      source === 'audius'
        ? dedupeTracks([audRes])
        : source === 'ytmusic'
          ? dedupeTracks([mergedYt, catalogTracks, dzRes.tracks, svRes])
          : dedupeTracks([mergedYt, catalogTracks, dzRes.tracks, audRes, svRes]);

    let didYouMean: string | null = null;
    if (artistCard) {
      const na = normText(artistCard.name);
      const ca = na.replace(/\s+/g, '');
      if (na !== normQ && (ca === compactQ || (na.startsWith(normQ) && na.length - normQ.length <= 10))) {
        didYouMean = artistCard.name;
      }
    }

    return jsonResponse({ artist: artistCard, tracks: combined, didYouMean });
  }

  if (pathname === '/api/music/artist') {
    const id = url.searchParams.get('id')?.trim() ?? '';
    const name = url.searchParams.get('name')?.trim() ?? '';
    const [esCat, latCat] = await Promise.all([loadSpanishCatalog(), loadLatinCatalog()]);

    const esArtist = esCat?.artists.find(
      (a) => id === `es-cat-${a.slug}` || a.slug === id || normText(a.name) === normText(name),
    );
    if (esArtist) {
      const albums: ApiArtistAlbum[] = [];
      const singles: ApiArtistAlbum[] = [];
      const sample: ApiTrack[] = [];
      for (const rel of esArtist.releases) {
        const mapped: ApiArtistAlbum = {
          browseId: rel.id,
          title: rel.title,
          year: String(rel.year),
          releaseDate: rel.releaseDate,
          typeLabel: rel.releaseType,
          trackCount: rel.trackCount,
          isStandaloneSingle: rel.isStandaloneSingle,
          coverUrl: rel.coverUrl || esArtist.avatarUrl,
        };
        if (rel.releaseType === 'Álbum') albums.push(mapped);
        else singles.push(mapped);
        if (sample.length < 24) {
          for (const tr of rel.tracks.slice(0, rel.releaseType === 'Álbum' ? 3 : 1)) {
            sample.push(mapCatalogTrack(tr, esArtist, false));
          }
        }
      }
      const ytSongs = await searchYouTubeMusic(esArtist.name, 12, 'songs').catch(() => []);
      return jsonResponse({
        browseId: `es-cat-${esArtist.slug}`,
        name: esArtist.name,
        category: esArtist.category,
        country: 'España',
        isSpanishCatalog: true,
        slug: esArtist.slug,
        releaseCount: esArtist.releaseCount,
        uniqueTrackCount: esArtist.uniqueTrackCount,
        description: `Catálogo musical español · ${esArtist.category} · ${esArtist.releaseCount} lanzamientos`,
        avatarUrl: esArtist.avatarUrl,
        bannerUrl: albums[0]?.coverUrl || esArtist.avatarUrl,
        topTracks: dedupeTracks([ytSongs, sample]).slice(0, 24),
        albums,
        singles,
        collaborationTracks: [],
        relatedArtists: [],
      });
    }

    const latArtist = latCat?.artists.find(
      (a) => id === `lat-cat-${a.slug}` || a.slug === id || normText(a.name) === normText(name),
    );
    if (latArtist) {
      const albums: ApiArtistAlbum[] = [];
      const singles: ApiArtistAlbum[] = [];
      const sample: ApiTrack[] = [];
      for (const rel of latArtist.releases) {
        const mapped: ApiArtistAlbum = {
          browseId: rel.id,
          title: rel.title,
          year: String(rel.year),
          releaseDate: rel.releaseDate,
          typeLabel: rel.releaseType,
          trackCount: rel.trackCount,
          isStandaloneSingle: rel.isStandaloneSingle,
          coverUrl: rel.coverUrl || latArtist.avatarUrl,
        };
        if (rel.releaseType === 'Álbum') albums.push(mapped);
        else singles.push(mapped);
        if (sample.length < 28) {
          for (const tr of rel.tracks.slice(0, rel.releaseType === 'Álbum' ? 3 : 1)) {
            sample.push(mapCatalogTrack(tr, latArtist, true));
          }
        }
      }
      const ytSongs = await searchYouTubeMusic(latArtist.name, 14, 'songs').catch(() => []);
      return jsonResponse({
        browseId: `lat-cat-${latArtist.slug}`,
        name: latArtist.name,
        category: latArtist.primaryGenre,
        country: latArtist.country,
        regionGroup: latArtist.regionGroup,
        genres: latArtist.genres,
        isLatinCatalog: true,
        slug: latArtist.slug,
        releaseCount: latArtist.releaseCount,
        uniqueTrackCount: latArtist.uniqueTrackCount,
        description: `${latArtist.country} · ${latArtist.genres.join(' · ')}`,
        avatarUrl: latArtist.avatarUrl || albums[0]?.coverUrl || ytSongs[0]?.coverUrl,
        bannerUrl: albums[0]?.coverUrl || latArtist.avatarUrl || ytSongs[0]?.coverUrl,
        topTracks: dedupeTracks([ytSongs, sample]).slice(0, 28),
        albums,
        singles,
        collaborationTracks: [],
        relatedArtists: [],
      });
    }

    const fallbackTracks = await enrichDirect(
      await searchYouTubeMusic(name || id, 16, 'songs').catch(() => []),
      6,
    );
    return jsonResponse({
      browseId: id || `search-${encodeURIComponent(name)}`,
      name: name || 'Artista',
      description: '',
      avatarUrl: fallbackTracks[0]?.coverUrl,
      bannerUrl: fallbackTracks[0]?.coverUrl,
      topTracks: fallbackTracks,
      albums: [],
      singles: [],
      relatedArtists: [],
    });
  }

  if (pathname === '/api/music/album') {
    const id = url.searchParams.get('id')?.trim() ?? '';
    const title = url.searchParams.get('title')?.trim() ?? '';
    const artist = url.searchParams.get('artist')?.trim() ?? '';
    const [esCat, latCat] = await Promise.all([loadSpanishCatalog(), loadLatinCatalog()]);

    for (const a of esCat?.artists ?? []) {
      const rel = a.releases.find(
        (r) => r.id === id || (title && normAlbumKey(r.title) === normAlbumKey(title)),
      );
      if (rel) {
        return jsonResponse({
          title: rel.title,
          artistName: a.name,
          artistId: `es-cat-${a.slug}`,
          coverUrl: rel.coverUrl || a.avatarUrl,
          year: String(rel.year),
          releaseDate: rel.releaseDate,
          typeLabel: rel.releaseType,
          genre: rel.genre,
          isSpanishCatalog: true,
          tracks: rel.tracks.map((tr) => mapCatalogTrack(tr, a, false)),
        });
      }
    }
    for (const a of latCat?.artists ?? []) {
      const rel = a.releases.find(
        (r) => r.id === id || (title && normAlbumKey(r.title) === normAlbumKey(title)),
      );
      if (rel) {
        return jsonResponse({
          title: rel.title,
          artistName: a.name,
          artistId: `lat-cat-${a.slug}`,
          coverUrl: rel.coverUrl || a.avatarUrl,
          year: String(rel.year),
          releaseDate: rel.releaseDate,
          typeLabel: rel.releaseType,
          genre: rel.genre || a.primaryGenre,
          isLatinCatalog: true,
          tracks: rel.tracks.map((tr) => mapCatalogTrack(tr, a, true)),
        });
      }
    }

    const fallback = await enrichDirect(
      await searchYouTubeMusic(`${title} ${artist}`.trim(), 12, 'songs').catch(() => []),
      6,
    );
    return jsonResponse({ title: title || 'Álbum', tracks: fallback });
  }

  if (pathname === '/api/music/import-playlist') {
    const rawId = url.searchParams.get('id')?.trim() ?? '';
    const playlistId = rawId.replace(/^VL/i, '').slice(0, 80);
    if (!/^[A-Za-z0-9_-]{10,80}$/.test(playlistId)) {
      return jsonResponse({ error: 'ID de playlist inválido.', title: '', tracks: [] }, 400);
    }

    const parseDur = (raw: string): number => {
      const parts = raw.trim().split(':').map((n) => parseInt(n, 10));
      if (parts.some((n) => !Number.isFinite(n) || n < 0)) return 180;
      if (parts.length === 2) return parts[0] * 60 + parts[1];
      if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
      return 180;
    };

    try {
      type YtRuns = { runs?: Array<{ text?: string }> };
      type YtThumb = { thumbnails?: Array<{ url?: string }> };
      type YtRow = {
        musicResponsiveListItemRenderer?: {
          playlistItemData?: { videoId?: string };
          thumbnail?: { musicThumbnailRenderer?: { thumbnail?: YtThumb } };
          fixedColumns?: Array<{ musicResponsiveListItemFixedColumnRenderer?: { text?: YtRuns } }>;
          flexColumns?: Array<{ musicResponsiveListItemFlexColumnRenderer?: { text?: YtRuns } }>;
        };
      };
      type YtSection = {
        musicResponsiveHeaderRenderer?: {
          title?: YtRuns;
          thumbnail?: { musicThumbnailRenderer?: { thumbnail?: YtThumb } };
        };
        musicShelfRenderer?: { contents?: YtRow[] };
        musicPlaylistShelfRenderer?: { contents?: YtRow[] };
      };
      const payload = await httpJson<{
        header?: {
          musicDetailHeaderRenderer?: { title?: YtRuns; thumbnail?: { croppedSquareThumbnailRenderer?: { thumbnail?: YtThumb } } };
          musicResponsiveHeaderRenderer?: { title?: YtRuns; thumbnail?: { musicThumbnailRenderer?: { thumbnail?: YtThumb } } };
        };
        contents?: {
          twoColumnBrowseResultsRenderer?: {
            tabs?: Array<{ tabRenderer?: { content?: { sectionListRenderer?: { contents?: YtSection[] } } } }>;
            secondaryContents?: { sectionListRenderer?: { contents?: YtSection[] } };
          };
          singleColumnBrowseResultsRenderer?: {
            tabs?: Array<{ tabRenderer?: { content?: { sectionListRenderer?: { contents?: YtSection[] } } } }>;
          };
        };
      }>('https://music.youtube.com/youtubei/v1/browse?prettyPrint=false', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          context: {
            client: {
              clientName: 'WEB_REMIX',
              clientVersion: '1.20250101.01.00',
              hl: 'es',
              gl: 'ES',
            },
          },
          browseId: `VL${playlistId}`,
        }),
      });

      const twoCol = payload.contents?.twoColumnBrowseResultsRenderer;
      const singleCol = payload.contents?.singleColumnBrowseResultsRenderer;
      const leftSections = twoCol?.tabs?.[0]?.tabRenderer?.content?.sectionListRenderer?.contents ?? [];
      const rightSections = twoCol?.secondaryContents?.sectionListRenderer?.contents ?? [];
      const singleSections = singleCol?.tabs?.[0]?.tabRenderer?.content?.sectionListRenderer?.contents ?? [];
      const respHeader =
        leftSections.find((s) => s.musicResponsiveHeaderRenderer)?.musicResponsiveHeaderRenderer ??
        payload.header?.musicResponsiveHeaderRenderer;
      const detailHeader = payload.header?.musicDetailHeaderRenderer;
      const playlistTitle =
        (respHeader?.title?.runs ?? detailHeader?.title?.runs ?? [])
          .map((r) => r.text ?? '')
          .join('')
          .trim() || 'Lista importada';
      const hThumbs =
        respHeader?.thumbnail?.musicThumbnailRenderer?.thumbnail?.thumbnails ??
        detailHeader?.thumbnail?.croppedSquareThumbnailRenderer?.thumbnail?.thumbnails ??
        [];
      const playlistCover = upgradeYtThumb(hThumbs[hThumbs.length - 1]?.url);

      const allSections = [...rightSections, ...leftSections, ...singleSections];
      const rows =
        allSections.find((s) => s.musicPlaylistShelfRenderer?.contents?.length)?.musicPlaylistShelfRenderer?.contents ??
        allSections.find((s) => s.musicShelfRenderer?.contents?.length)?.musicShelfRenderer?.contents ??
        [];

      const tracks: ApiTrack[] = [];
      const seen = new Set<string>();
      for (const r of rows) {
        const m = r.musicResponsiveListItemRenderer;
        const vid = m?.playlistItemData?.videoId;
        if (!vid || seen.has(vid)) continue;
        seen.add(vid);
        const tTitle = (m?.flexColumns?.[0]?.musicResponsiveListItemFlexColumnRenderer?.text?.runs ?? [])
          .map((x) => x.text ?? '')
          .join('')
          .trim();
        const rawMeta = (m?.flexColumns?.[1]?.musicResponsiveListItemFlexColumnRenderer?.text?.runs ?? [])
          .map((x) => x.text ?? '')
          .join('')
          .trim();
        const tArtist = rawMeta.split(/\s*[•·]\s*/)[0]?.trim() || 'Artista';
        const durText = (m?.fixedColumns?.[0]?.musicResponsiveListItemFixedColumnRenderer?.text?.runs ?? [])
          .map((x) => x.text ?? '')
          .join('')
          .trim();
        const rowThumbs = m?.thumbnail?.musicThumbnailRenderer?.thumbnail?.thumbnails ?? [];
        const rowCover = upgradeYtThumb(rowThumbs[rowThumbs.length - 1]?.url) ?? playlistCover;
        if (!tTitle) continue;
        tracks.push({
          id: `yt-${vid}`,
          trackNumber: tracks.length + 1,
          title: tTitle,
          artist: tArtist,
          album: playlistTitle,
          genre: normalizeMusicGenre(undefined, { title: tTitle, artist: tArtist, album: playlistTitle }),
          durationSec: parseDur(durText),
          year: new Date().getFullYear(),
          coverUrl: rowCover,
          sourceType: 'stream',
          ytVideoId: vid,
          streamProvider: 'YouTube Music',
          isPreview: false,
          formatLabel: 'Audio HD · Completa',
          sampleRateLabel: 'Streaming · Completa',
        });
        if (tracks.length >= 100) break;
      }

      if (tracks.length === 0) {
        return jsonResponse(
          { error: 'No se encontraron canciones públicas en ese enlace.', title: playlistTitle, tracks: [] },
          404,
        );
      }
      return jsonResponse({ title: playlistTitle, coverUrl: playlistCover, tracks });
    } catch {
      return jsonResponse(
        { error: 'No se pudo leer el enlace. Prueba pegando la lista en texto o subiendo un archivo.', title: '', tracks: [] },
        502,
      );
    }
  }

  if (pathname === '/api/music/lyrics') {
    const track = url.searchParams.get('track')?.trim() ?? '';
    const artist = url.searchParams.get('artist')?.trim() ?? '';
    const album = url.searchParams.get('album')?.trim() ?? '';
    const rawDuration = Number(url.searchParams.get('duration') ?? '0');
    const targetDurationSec =
      Number.isFinite(rawDuration) && rawDuration >= 15 && rawDuration <= 3600
        ? Math.round(rawDuration)
        : 0;
    if (!track) return jsonResponse({ error: 'Se requiere canción' }, 400);

    type LrcCand = {
      trackName?: string;
      artistName?: string;
      albumName?: string;
      duration?: number;
      instrumental?: boolean;
      syncedLyrics?: string | null;
      plainLyrics?: string | null;
    };

    const norm = (v: string) =>
      v
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .replace(/[^\p{L}\p{N}\s]/gu, ' ')
        .replace(/\s+/g, ' ')
        .trim();
    const cleanTitle = track
      .replace(/\((?:official\s*(?:video|audio|music\s*video|lyric\s*video)|video\s*oficial|audio\s*oficial|lyric\s*video|letra|explicit|clean|remastered[^)]*|deluxe[^)]*|feat\.?[^)]*|ft\.?[^)]*)\)/gi, '')
      .replace(/\[(?:official[^\]]*|video\s*oficial|explicit|clean|remastered[^\]]*|lyric[^\]]*|deluxe[^\]]*)\]/gi, '')
      .replace(/\s+/g, ' ')
      .trim() || track;
    const primaryArt = artist.split(/\s*(?:,|&|\by\b|\bx\b|\bfeat\.?\b|\bft\.?\b)\s*/i)[0]?.trim() || artist;
    const variantRe =
      /\b(slowed|sped\s*up|speed\s*up|nightcore|reverb|8d|remix|live|en\s+vivo|acoustic|ac[uú]stico|cover|karaoke|instrumental|tribute)\b/i;
    const rawTarget = `${track} ${album}`;
    const normArt = norm(primaryArt);
    const normTitle = norm(cleanTitle);

    const scoreCandidate = (c: LrcCand): number => {
      let s = 0;
      if (c.syncedLyrics && c.syncedLyrics.trim()) s += 100;
      else if (c.plainLyrics && c.plainLyrics.trim()) s += 20;
      else if (c.instrumental) s += 10;
      else return -999;

      const ca = norm(c.artistName ?? '');
      if (normArt && ca) {
        if (ca === normArt) s += 60;
        else if (ca.includes(normArt) || normArt.includes(ca)) s += 35;
        else s -= 35;
      }
      const ct = norm(c.trackName ?? '');
      if (normTitle && ct) {
        if (ct === normTitle) s += 40;
        else if (ct.includes(normTitle) || normTitle.includes(ct)) s += 18;
        else s -= 25;
      }
      if (variantRe.test(`${c.trackName ?? ''} ${c.albumName ?? ''}`) && !variantRe.test(rawTarget)) {
        s -= 60;
      }
      if (targetDurationSec > 0 && typeof c.duration === 'number' && c.duration > 0) {
        const diff = Math.abs(c.duration - targetDurationSec);
        if (diff <= 1.2) s += 95;
        else if (diff <= 2.5) s += 75;
        else if (diff <= 4.5) s += 45;
        else if (diff <= 8) s += 10;
        else if (diff <= 15) s -= 35;
        else s -= 80;
      }
      return s;
    };

    const pickBest = (list: LrcCand[]): LrcCand | undefined => {
      let best: LrcCand | undefined;
      let bestScore = -Infinity;
      for (const item of list) {
        const sc = scoreCandidate(item);
        if (sc > bestScore) {
          bestScore = sc;
          best = item;
        }
      }
      return best;
    };

    try {
      const gathered: LrcCand[] = [];
      const params = new URLSearchParams({ track_name: cleanTitle });
      if (primaryArt) params.set('artist_name', primaryArt);
      const candidates = await httpJson<LrcCand[]>(
        `https://lrclib.net/api/search?${params.toString()}`,
      ).catch(() => []);
      if (Array.isArray(candidates)) gathered.push(...candidates);

      const bestSoFar = pickBest(gathered);
      const closeEnough =
        Boolean(bestSoFar?.syncedLyrics) &&
        (targetDurationSec <= 0 ||
          (typeof bestSoFar?.duration === 'number' && Math.abs(bestSoFar.duration - targetDurationSec) <= 2.5));

      if (!closeEnough && primaryArt) {
        const getParams = new URLSearchParams({
          artist_name: primaryArt,
          track_name: cleanTitle,
        });
        if (album) getParams.set('album_name', album);
        if (targetDurationSec > 0) getParams.set('duration', String(targetDurationSec));
        const direct = await httpJson<LrcCand>(
          `https://lrclib.net/api/get?${getParams.toString()}`,
        ).catch(() => null);
        if (direct && (direct.syncedLyrics || direct.plainLyrics || direct.instrumental)) {
          gathered.push(direct);
        }
      }

      const match = pickBest(gathered);
      if (match && (match.syncedLyrics || match.plainLyrics || match.instrumental)) {
        return jsonResponse({
          found: true,
          instrumental: Boolean(match.instrumental),
          syncedLyrics: match.syncedLyrics ?? null,
          plainLyrics: match.plainLyrics ?? null,
          matchedTrack: match.trackName ?? track,
          matchedArtist: match.artistName ?? artist,
          matchedDurationSec:
            typeof match.duration === 'number' && match.duration > 0 ? Math.round(match.duration) : null,
          source: 'LRCLIB',
        });
      }
      if (primaryArt) {
        const ovh = await httpJson<{ lyrics?: string }>(
          `https://api.lyrics.ovh/v1/${encodeURIComponent(primaryArt)}/${encodeURIComponent(cleanTitle)}`,
          { timeoutMs: 3500 },
        ).catch(() => null);
        if (ovh?.lyrics && ovh.lyrics.trim().length > 20) {
          return jsonResponse({
            found: true,
            instrumental: false,
            syncedLyrics: null,
            plainLyrics: ovh.lyrics.replace(/\r\n/g, '\n').trim(),
            matchedTrack: cleanTitle,
            matchedArtist: primaryArt,
            matchedDurationSec: null,
            source: 'Lyrics.ovh',
          });
        }
      }
    } catch {
      // Fallback below
    }
    return jsonResponse({
      found: false,
      instrumental: false,
      syncedLyrics: null,
      plainLyrics: null,
      matchedDurationSec: null,
      source: 'LRCLIB',
    });
  }

  if (pathname === '/api/music/top100') {
    const allowed = new Set(['es', 'mx', 'ar', 'co', 'cl', 'pe', 'us', 'br', 'gb', 'fr', 'it', 'de', 'pt', 'jp', 'kr']);
    const rawCountry = (url.searchParams.get('country') || 'es').trim().toLowerCase();
    const country = allowed.has(rawCountry) ? rawCountry : 'es';

    const normChartKey = (value: string): string =>
      String(value || '')
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .normalize('NFC')
        .replace(/[^\p{L}\p{N}\s]/gu, ' ')
        .replace(/\s+/g, ' ')
        .trim();

    const dedupeTracks = (list: ApiTrack[]): ApiTrack[] => {
      const seen = new Set<string>();
      const out: ApiTrack[] = [];
      for (const item of list) {
        const key = `${normChartKey(item.title)}|${normChartKey(item.artist)}`;
        if (key === '|' || seen.has(key)) continue;
        seen.add(key);
        out.push({
          ...item,
          trackNumber: out.length + 1,
          sampleRateLabel: `Top ${out.length + 1} · ${country.toUpperCase()}`,
        });
      }
      return out.slice(0, 100);
    };

    let tracks: ApiTrack[] = [];
    let source = 'apple-music';

    type AppleChartResult = {
      id?: string;
      name?: string;
      artistName?: string;
      releaseDate?: string;
      artworkUrl100?: string;
      genres?: Array<{ name?: string; genreId?: string }>;
    };
    let appleResults: AppleChartResult[] = [];
    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        const data = await httpJson<{ feed?: { results?: AppleChartResult[] } }>(
          `https://rss.marketingtools.apple.com/api/v2/${country}/music/most-played/100/songs.json`,
          { timeoutMs: 6500 },
        );
        const list = data?.feed?.results ?? [];
        if (list.length > 0) {
          appleResults = list;
          break;
        }
      } catch {
        if (attempt === 0) {
          await new Promise((resolve) => setTimeout(resolve, 350));
        }
      }
    }

    if (appleResults.length > 0) {
      const lookupById = new Map<
        string,
        {
          collectionName?: string;
          trackTimeMillis?: number;
          primaryGenreName?: string;
          artworkUrl100?: string;
          releaseDate?: string;
        }
      >();
      try {
        const ids = appleResults
          .map((item) => item.id?.trim())
          .filter((id): id is string => Boolean(id && /^\d+$/.test(id)));
        if (ids.length > 0) {
          const lookup = await httpJson<{
            results?: Array<{
              trackId?: number;
              collectionName?: string;
              trackTimeMillis?: number;
              primaryGenreName?: string;
              artworkUrl100?: string;
              releaseDate?: string;
            }>;
          }>(
            `https://itunes.apple.com/lookup?id=${encodeURIComponent(ids.join(','))}&country=${country}`,
            { timeoutMs: 5500 },
          );
          for (const row of lookup?.results ?? []) {
            if (row?.trackId) {
              lookupById.set(String(row.trackId), row);
            }
          }
        }
      } catch {
        // Non-fatal: still return chart order and covers
      }

      const currentYear = new Date().getFullYear();
      tracks = dedupeTracks(
        appleResults
          .map((item, idx): ApiTrack | null => {
            const title = item.name?.trim();
            const artist = item.artistName?.trim();
            if (!title || !artist) return null;
            const id = item.id?.trim() || `${country}-${idx + 1}`;
            const meta = lookupById.get(id);
            const rawImg = meta?.artworkUrl100 || item.artworkUrl100;
            const coverUrl = rawImg ? rawImg.replace(/\/\d+x\d+bb\./i, '/600x600bb.') : undefined;
            const album = meta?.collectionName?.trim() || title;
            const specificGenre =
              meta?.primaryGenreName?.trim() ||
              item.genres?.find((g) => g.genreId !== '34' && g.name)?.name?.trim() ||
              item.genres?.[0]?.name?.trim() ||
              '';
            const durationMs = Number(meta?.trackTimeMillis);
            const durationSec =
              Number.isFinite(durationMs) && durationMs > 15_000
                ? Math.round(durationMs / 1000)
                : 200;
            const releaseDate = (meta?.releaseDate || item.releaseDate)?.slice(0, 10);
            const year = releaseDate ? Number(releaseDate.slice(0, 4)) || currentYear : currentYear;
            return {
              id: `top-${country}-${id}`,
              trackNumber: idx + 1,
              title,
              artist,
              album,
              genre: specificGenre || normalizeMusicGenre(undefined, { title, artist, album }),
              durationSec,
              year,
              releaseDate,
              coverUrl,
              sourceType: 'stream',
              streamProvider: 'YouTube Music',
              isPreview: false,
              formatLabel: 'Audio HD · Completa',
              sampleRateLabel: `Top ${idx + 1} · ${country.toUpperCase()}`,
            };
          })
          .filter((t): t is ApiTrack => Boolean(t)),
      );
    }

    if (tracks.length < 20) {
      source = 'itunes';
      try {
        const rss = await httpJson<{
          feed?: {
            entry?: Array<{
              id?: { attributes?: { 'im:id'?: string } };
              'im:name'?: { label?: string };
              'im:artist'?: { label?: string };
              'im:collection'?: { 'im:name'?: { label?: string } };
              'im:image'?: Array<{ label?: string }>;
              'im:releaseDate'?: { label?: string };
              category?: { attributes?: { label?: string } };
            }>;
          };
        }>(`https://itunes.apple.com/${country}/rss/topsongs/limit=100/json`, { timeoutMs: 6000 });

        const currentYear = new Date().getFullYear();
        tracks = dedupeTracks(
          (rss?.feed?.entry ?? [])
            .map((entry, idx): ApiTrack | null => {
              const title = entry['im:name']?.label?.trim();
              const artist = entry['im:artist']?.label?.trim();
              if (!title || !artist) return null;
              const id = entry.id?.attributes?.['im:id'] || `${country}-${idx + 1}`;
              const imgs = entry['im:image'] ?? [];
              const bestImg = imgs[imgs.length - 1]?.label || imgs[0]?.label;
              const coverUrl = bestImg ? bestImg.replace(/\/\d+x\d+bb\./i, '/600x600bb.') : undefined;
              const album = entry['im:collection']?.['im:name']?.label?.trim() || title;
              const releaseDate = entry['im:releaseDate']?.label?.slice(0, 10);
              const year = releaseDate ? Number(releaseDate.slice(0, 4)) || currentYear : currentYear;
              const rawGenre = entry.category?.attributes?.label?.trim() || '';
              return {
                id: `top-${country}-${id}`,
                trackNumber: idx + 1,
                title,
                artist,
                album,
                genre: rawGenre || normalizeMusicGenre(undefined, { title, artist, album }),
                durationSec: 200,
                year,
                releaseDate,
                coverUrl,
                sourceType: 'stream',
                streamProvider: 'YouTube Music',
                isPreview: false,
                formatLabel: 'Audio HD · Completa',
                sampleRateLabel: `Top ${idx + 1} · ${country.toUpperCase()}`,
              };
            })
            .filter((t): t is ApiTrack => Boolean(t)),
        );
      } catch {
        tracks = [];
      }
    }

    if (tracks.length < 20) {
      source = 'deezer';
      try {
        const dz = await httpJson<{
          data?: Array<{
            id?: number;
            title?: string;
            duration?: number;
            artist?: { id?: number; name?: string };
            album?: { title?: string; cover_big?: string; cover_medium?: string };
          }>;
        }>('https://api.deezer.com/chart/0/tracks?limit=100', { timeoutMs: 5000 });
        const currentYear = new Date().getFullYear();
        tracks = dedupeTracks(
          (dz?.data ?? [])
            .filter((t) => Boolean(t?.id && t?.title && t?.artist?.name))
            .map((t, idx) => ({
              id: `dz-${t.id}`,
              trackNumber: idx + 1,
              title: t.title!.trim(),
              artist: t.artist!.name!.trim(),
              artistBrowseId: t.artist?.id ? `dz-${t.artist.id}` : undefined,
              album: t.album?.title?.trim() || t.title!.trim(),
              genre: normalizeMusicGenre(undefined, { title: t.title, artist: t.artist?.name, album: t.album?.title }),
              durationSec: Number(t.duration) || 180,
              year: currentYear,
              coverUrl: t.album?.cover_big || t.album?.cover_medium,
              sourceType: 'stream',
              streamProvider: 'YouTube Music',
              isPreview: false,
              formatLabel: 'Audio HD · Completa',
              sampleRateLabel: `Top ${idx + 1} · ${country.toUpperCase()}`,
            })),
        );
      } catch {
        // Ignore fallback error
      }
    }

    return jsonResponse({ country, source, tracks });
  }

  if (pathname === '/api/music/radio') {
    const seedArtist = (url.searchParams.get('artist') || '').trim().slice(0, 120);
    const extraArtistsRaw = (url.searchParams.get('artists') || '').trim().slice(0, 300);
    const seedTitle = (url.searchParams.get('title') || '').trim().slice(0, 120);
    const mood = (url.searchParams.get('mood') || '').trim().toLowerCase();
    const limit = Math.min(30, Math.max(1, Number(url.searchParams.get('limit')) || 20));
    const excludeSet = new Set(
      (url.searchParams.get('exclude') || '')
        .split(',')
        .map((s) => normText(s))
        .filter(Boolean),
    );
    const seedArtists = Array.from(
      new Set([seedArtist, ...extraArtistsRaw.split(',').map((a) => a.trim())].filter((a) => a.length >= 2).slice(0, 4)),
    );
    const currentYear = new Date().getFullYear();
    const relatedArtists: Array<{ browseId: string; name: string; subtitle: string; avatarUrl?: string }> = [];
    const artistPools: ApiTrack[][] = [];

    const seedIds = (
      await Promise.all(
        seedArtists.map(async (name) => {
          try {
            const d = await httpJson<{ data?: Array<{ id?: number }> }>(
              `https://api.deezer.com/search/artist?q=${encodeURIComponent(name)}&limit=1`,
              { timeoutMs: 2800 },
            );
            return d?.data?.[0]?.id ?? null;
          } catch {
            return null;
          }
        }),
      )
    ).filter((id): id is number => typeof id === 'number');

    const targetRelated: number[] = [];
    const seenIds = new Set<number>(seedIds);
    await Promise.all(
      seedIds.map(async (dzId) => {
        try {
          const rel = await httpJson<{
            data?: Array<{ id?: number; name?: string; nb_fan?: number; picture_big?: string; picture_medium?: string }>;
          }>(`https://api.deezer.com/artist/${dzId}/related?limit=10`, { timeoutMs: 3000 });
          for (const a of rel?.data ?? []) {
            if (!a?.id || !a?.name) continue;
            if (!seenIds.has(a.id) && targetRelated.length < 10) {
              seenIds.add(a.id);
              targetRelated.push(a.id);
              relatedArtists.push({
                browseId: `dz-${a.id}`,
                name: a.name.trim(),
                subtitle: a.nb_fan ? `${a.nb_fan.toLocaleString('es-ES')} fans` : 'Artista similar',
                avatarUrl: a.picture_big || a.picture_medium,
              });
            }
          }
        } catch {
          // Ignore error
        }
      }),
    );

    const fetchTargets = [
      ...targetRelated.slice(0, 6).map((id) => ({ id, max: 4 })),
      ...seedIds.slice(0, 2).map((id) => ({ id, max: 2 })),
    ];

    await Promise.all(
      fetchTargets.map(async ({ id, max }) => {
        try {
          const top = await httpJson<{
            data?: Array<{
              id?: number;
              title?: string;
              duration?: number;
              artist?: { id?: number; name?: string };
              album?: { title?: string; cover_big?: string; cover_medium?: string };
            }>;
          }>(`https://api.deezer.com/artist/${id}/top?limit=${max + 2}`, { timeoutMs: 3000 });
          const pool: ApiTrack[] = [];
          for (const t of top?.data ?? []) {
            if (!t?.id || !t?.title || !t?.artist?.name) continue;
            if (seedTitle && normText(t.title) === normText(seedTitle)) continue;
            pool.push({
              id: `dz-${t.id}`,
              title: t.title.trim(),
              artist: t.artist.name.trim(),
              artistBrowseId: t.artist?.id ? `dz-${t.artist.id}` : `dz-${id}`,
              album: t.album?.title?.trim() || t.title.trim(),
              genre: normalizeMusicGenre(undefined, { title: t.title, artist: t.artist.name, album: t.album?.title }),
              durationSec: Number(t.duration) || 180,
              year: currentYear,
              coverUrl: t.album?.cover_big || t.album?.cover_medium,
              sourceType: 'stream',
              streamProvider: 'YouTube Music',
              isPreview: false,
              formatLabel: 'Audio HD · Completa',
              sampleRateLabel: 'Radio similar',
            });
            if (pool.length >= max) break;
          }
          if (pool.length > 0) artistPools.push(pool);
        } catch {
          // Ignore error
        }
      }),
    );

    if (artistPools.length === 0) {
      const moodMap: Record<string, string> = {
        chill: 'chill lo-fi acoustic',
        energy: 'workout hits pop electronic',
        focus: 'instrumental focus ambient',
        party: 'regueton party dance hits',
        night: 'late night r&b chill',
      };
      const fallbackQ = moodMap[mood] || seedArtist || 'latin hits';
      try {
        const res = await httpJson<{
          data?: Array<{
            id?: number;
            title?: string;
            duration?: number;
            artist?: { id?: number; name?: string };
            album?: { title?: string; cover_big?: string; cover_medium?: string };
          }>;
        }>(`https://api.deezer.com/search/track?q=${encodeURIComponent(fallbackQ)}&limit=18`, { timeoutMs: 3500 });
        const pool = (res?.data ?? [])
          .filter((t) => Boolean(t?.id && t?.title && t?.artist?.name))
          .map((t) => ({
            id: `dz-${t.id}`,
            title: t.title!.trim(),
            artist: t.artist!.name!.trim(),
            artistBrowseId: t.artist?.id ? `dz-${t.artist.id}` : undefined,
            album: t.album?.title?.trim() || t.title!.trim(),
            genre: normalizeMusicGenre(undefined, { title: t.title, artist: t.artist?.name, album: t.album?.title }),
            durationSec: Number(t.duration) || 180,
            year: currentYear,
            coverUrl: t.album?.cover_big || t.album?.cover_medium,
            sourceType: 'stream' as const,
            streamProvider: 'YouTube Music' as const,
            isPreview: false as const,
            formatLabel: 'Audio HD · Completa',
            sampleRateLabel: 'Radio similar',
          }));
        if (pool.length > 0) artistPools.push(pool);
      } catch {
        // Ignore error
      }
    }

    const out: ApiTrack[] = [];
    const seenSig = new Set<string>();
    const maxLen = artistPools.reduce((m, p) => Math.max(m, p.length), 0);
    for (let i = 0; i < maxLen; i += 1) {
      for (const pool of artistPools) {
        const item = pool[i];
        if (!item) continue;
        const sig = normText(`${item.artist} ${item.title}`);
        if (seenSig.has(sig) || excludeSet.has(normText(item.id)) || excludeSet.has(sig)) continue;
        seenSig.add(sig);
        out.push(item);
      }
    }

    return jsonResponse({ tracks: out.slice(0, limit), relatedArtists: relatedArtists.slice(0, 12) });
  }

  if (pathname === '/api/music/followed-releases') {
    const rawArtists = url.searchParams.get('artists') || '';
    const artistNames = Array.from(
      new Set(rawArtists.split(',').map((s) => s.trim().slice(0, 80)).filter((s) => s.length >= 2)),
    ).slice(0, 8);
    if (artistNames.length === 0) return jsonResponse({ releases: [] });

    const releases: Array<{
      id: string;
      browseId: string;
      artistName: string;
      artistBrowseId?: string;
      avatarUrl?: string;
      title: string;
      releaseDate: string;
      typeLabel: string;
      coverUrl?: string;
    }> = [];

    await Promise.all(
      artistNames.map(async (name) => {
        try {
          const searchRes = await httpJson<{
            data?: Array<{ id?: number; name?: string; picture_big?: string; picture_medium?: string }>;
          }>(`https://api.deezer.com/search/artist?q=${encodeURIComponent(name)}&limit=1`, { timeoutMs: 2800 });
          const artist = searchRes?.data?.[0];
          if (!artist?.id) return;
          const albRes = await httpJson<{
            data?: Array<{
              id?: number;
              title?: string;
              release_date?: string;
              record_type?: string;
              cover_big?: string;
              cover_medium?: string;
            }>;
          }>(`https://api.deezer.com/artist/${artist.id}/albums?limit=15`, { timeoutMs: 3000 });
          const sorted = (albRes?.data ?? [])
            .filter((a) => Boolean(a?.id && a?.title && a?.release_date))
            .sort((a, b) => String(b.release_date).localeCompare(String(a.release_date)));
          for (const alb of sorted.slice(0, 2)) {
            const rType = alb.record_type === 'album' ? 'Álbum' : alb.record_type === 'ep' ? 'EP' : 'Single';
            releases.push({
              id: `rel-dz-${alb.id}`,
              browseId: `dz-alb-${alb.id}`,
              artistName: artist.name?.trim() || name,
              artistBrowseId: `dz-${artist.id}`,
              avatarUrl: artist.picture_big || artist.picture_medium,
              title: alb.title!.trim(),
              releaseDate: alb.release_date!,
              typeLabel: rType,
              coverUrl: alb.cover_big || alb.cover_medium || artist.picture_big,
            });
          }
        } catch {
          // Ignore single artist failure
        }
      }),
    );

    releases.sort((a, b) => b.releaseDate.localeCompare(a.releaseDate));
    return jsonResponse({ releases: releases.slice(0, 12) });
  }

  if (pathname === '/api/music/genres/resolve' && init?.method === 'POST') {
    const resolved: Record<string, string> = {};
    try {
      const body = typeof init.body === 'string' ? JSON.parse(init.body) : {};
      const items = Array.isArray(body?.tracks) ? body.tracks.slice(0, 20) : [];
      for (const item of items) {
        if (!item || typeof item !== 'object') continue;
        const rec = item as { key?: string; title?: string; artist?: string; album?: string };
        const key = rec.key ?? `${(rec.artist ?? '').toLowerCase()}::${(rec.title ?? '').toLowerCase()}`;
        const g = normalizeMusicGenre(undefined, {
          title: rec.title,
          artist: rec.artist,
          album: rec.album,
        });
        if (g && g !== 'Música') resolved[key] = g;
      }
    } catch {
      // Ignore malformed body
    }
    return jsonResponse({ resolved });
  }

  if (pathname === '/api/releases/apk-status') {
    const repoSlug = 'josemanueldob-bit/MELODIX';
    const fallbackUrl = `https://github.com/${repoSlug}/releases/latest/download/MeloDix.apk`;
    const fallbackWinUrl = `https://github.com/${repoSlug}/releases/latest/download/MeloDix-Windows-Setup.exe`;
    const fallbackWinPortableUrl = `https://github.com/${repoSlug}/releases/latest/download/MeloDix-Windows-Portable.exe`;
    const fallbackLinuxUrl = `https://github.com/${repoSlug}/releases/latest/download/MeloDix-Linux.AppImage`;
    const releasesPageUrl = `https://github.com/${repoSlug}/releases`;
    const actionsPageUrl = `https://github.com/${repoSlug}/actions`;

    try {
      const { signal, cleanup } = createTimeoutFetchSignal(4500);
      let ghRes: Response;
      try {
        ghRes = await getOriginalFetch()(
          `https://api.github.com/repos/${repoSlug}/releases/latest`,
          {
            headers: { Accept: 'application/vnd.github+json' },
            signal,
          },
        );
      } finally {
        cleanup();
      }
      if (ghRes.ok) {
        const release = (await ghRes.json()) as {
          tag_name?: string;
          html_url?: string;
          body?: string;
          published_at?: string;
          assets?: Array<{
            name?: string;
            browser_download_url?: string;
            size?: number;
          }>;
        };
        const assets = release.assets ?? [];
        const isTvApkName = (name: string): boolean => {
          const n = name.toLowerCase();
          return n.endsWith('.apk') && (n.includes('tv') || n.includes('leanback'));
        };
        const mobileApks = assets.filter((a) => {
          const n = (a.name ?? '').toLowerCase();
          return n.endsWith('.apk') && !isTvApkName(n) && Boolean(a.browser_download_url);
        });
        const apkAsset =
          mobileApks.find((a) => (a.name ?? '').toLowerCase() === 'melodix.apk') ||
          mobileApks.find((a) => (a.name ?? '').toLowerCase().includes('universal')) ||
          mobileApks[0];
        const tvApks = assets.filter((a) => isTvApkName(a.name ?? '') && Boolean(a.browser_download_url));
        const tvApkAsset =
          tvApks.find((a) => (a.name ?? '').toLowerCase() === 'melodix-tv.apk') ||
          tvApks[0];
        const winSetupAsset = assets.find(
          (a) =>
            (a.name ?? '').toLowerCase().includes('setup') &&
            (a.name ?? '').toLowerCase().endsWith('.exe'),
        );
        const winPortableAsset = assets.find(
          (a) =>
            (a.name ?? '').toLowerCase().includes('portable') &&
            (a.name ?? '').toLowerCase().endsWith('.exe'),
        );
        const linuxAsset = assets.find((a) => (a.name ?? '').toLowerCase().endsWith('.appimage'));

        return jsonResponse({
          available: Boolean(apkAsset?.browser_download_url),
          downloadUrl: apkAsset?.browser_download_url || fallbackUrl,
          version: release.tag_name || 'v2.5.2',
          sizeBytes: typeof apkAsset?.size === 'number' ? apkAsset.size : null,
          tvDownloadUrl: tvApkAsset?.browser_download_url || undefined,
          tvSizeBytes: typeof tvApkAsset?.size === 'number' ? tvApkAsset.size : null,
          releasesPageUrl: release.html_url || releasesPageUrl,
          actionsPageUrl,
          desktopAvailable: Boolean(
            winSetupAsset?.browser_download_url ||
              winPortableAsset?.browser_download_url ||
              linuxAsset?.browser_download_url,
          ),
          desktopWindowsUrl: winSetupAsset?.browser_download_url || fallbackWinUrl,
          desktopPortableUrl: winPortableAsset?.browser_download_url || fallbackWinPortableUrl,
          desktopLinuxUrl: linuxAsset?.browser_download_url || fallbackLinuxUrl,
          desktopWindowsSizeBytes: typeof winSetupAsset?.size === 'number' ? winSetupAsset.size : null,
          desktopPortableSizeBytes: typeof winPortableAsset?.size === 'number' ? winPortableAsset.size : null,
          desktopLinuxSizeBytes: typeof linuxAsset?.size === 'number' ? linuxAsset.size : null,
          releaseNotes: typeof release.body === 'string' ? release.body.trim().slice(0, 2000) : '',
          publishedAt: release.published_at || null,
        });
      }
    } catch {
      // Offline or rate-limited fallback below
    }

    return jsonResponse({
      available: false,
      downloadUrl: fallbackUrl,
      version: '',
      sizeBytes: null,
      releasesPageUrl,
      actionsPageUrl,
      desktopAvailable: false,
      desktopWindowsUrl: fallbackWinUrl,
      desktopPortableUrl: fallbackWinPortableUrl,
      desktopLinuxUrl: fallbackLinuxUrl,
      releaseNotes: '',
      publishedAt: null,
    });
  }

  if (pathname === '/api/music/video-clip') {
    const title = (url.searchParams.get('title') || '').trim().slice(0, 160);
    const artist = (url.searchParams.get('artist') || '').trim().slice(0, 160);
    const durationSec = Math.max(0, Math.min(1800, Number(url.searchParams.get('durationSec')) || 0));
    if (!title || !artist) {
      return jsonResponse({ found: false, ytVideoId: null }, 400);
    }
    try {
      const candidates = await searchYouTubeMusic(`${artist} ${title} official video`, 12, 'videos');
      const targetTitle = normText(title);
      const targetArtist = normText(artist);
      const primaryArtist = normText(artist.split(/,|&|\bfeat\.?\b|\bft\.?\b|\bx\b/i)[0] || artist);
      let best: { score: number; track: ApiTrack } | null = null;
      for (const c of candidates) {
        if (!c.ytVideoId || !/^[A-Za-z0-9_-]{11}$/.test(c.ytVideoId)) continue;
        const cTitle = normText(c.title);
        const cArtist = normText(c.artist);
        if (/\b(lyric|lyrics|letra|karaoke|cover|reaction|reaccion|tutorial|parody|parodia|slowed|sped up|nightcore)\b/.test(cTitle)) {
          continue;
        }
        let score = 0;
        if (cTitle.includes(targetTitle) || targetTitle.includes(cTitle)) score += 45;
        if (cArtist.includes(primaryArtist) || primaryArtist.includes(cArtist) || cTitle.includes(primaryArtist)) {
          score += 35;
        }
        if (targetArtist && cArtist.includes(targetArtist)) score += 10;
        if (/\b(official video|video oficial|official music video|music video)\b/.test(cTitle)) {
          score += 20;
        }
        if (durationSec > 45 && c.durationSec > 45) {
          const diff = Math.abs(c.durationSec - durationSec);
          if (diff <= 15) score += 12;
          else if (diff <= 45) score += 6;
          else if (diff > 180) score -= 25;
        }
        if (score >= 70 && (!best || score > best.score)) {
          best = { score, track: c };
        }
      }
      if (best?.track.ytVideoId) {
        return jsonResponse({
          found: true,
          ytVideoId: best.track.ytVideoId,
          title: best.track.title,
          channel: best.track.artist,
          thumbnailUrl: `https://i.ytimg.com/vi/${best.track.ytVideoId}/maxresdefault.jpg`,
          durationSec: best.track.durationSec > 0 ? best.track.durationSec : undefined,
        });
      }
    } catch {
      // Silent fallback to HD cover art
    }
    return jsonResponse({ found: false, ytVideoId: null });
  }

  if (pathname === '/api/music/video-clip-sync') {
    return jsonResponse({ matched: false, offsetSec: 0, matchCount: 0, source: 'none' });
  }

  return jsonResponse({ error: 'Ruta no disponible en modo local' }, 404);
}

export function installStandaloneApiInterceptor(): void {
  if (typeof window === 'undefined' || !isCapacitorNative()) return;
  const win = window as unknown as {
    __melodixOrigFetch?: typeof window.fetch;
    __melodixInterceptorInstalled?: boolean;
  };
  if (win.__melodixInterceptorInstalled) return;
  win.__melodixOrigFetch = window.fetch.bind(window);
  win.__melodixInterceptorInstalled = true;

  window.fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const rawUrl = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    if (rawUrl.startsWith('/api/')) {
      const parsed = new URL(rawUrl, window.location.origin);
      return handleApiRequest(parsed, init);
    }
    return getOriginalFetch()(input, init);
  };

  // Start warming YouTube visitorData and SoundCloud client_id immediately at boot
  // instead of waiting for React mount so the first song played is fast.
  warmupStandaloneAudio();
}

let standaloneWarmupDone = false;

/**
 * Pre-warms YouTube visitorData and SoundCloud client_id in parallel after app mount
 * so the very first track tapped on Android starts without cold-token latency.
 */
export function warmupStandaloneAudio(): void {
  if (standaloneWarmupDone || typeof window === 'undefined' || !isCapacitorNative()) return;
  standaloneWarmupDone = true;
  if (!cachedYtVisitorData) {
    cachedYtVisitorData = readPersistedToken(YT_VISITOR_DATA_KEY);
  }
  if (!cachedYtVisitorData || cachedYtVisitorData.expiresAt <= Date.now()) {
    refreshYouTubeVisitorData();
  }
  void getSoundCloudClientIdLocal(false).catch(() => {});
}
