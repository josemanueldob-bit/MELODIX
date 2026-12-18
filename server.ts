/*
 * SPDX-License-Identifier: GPL-3.0-or-later
 * Copyright (C) 2026 Colaboradores de MeloDix
 */

import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  normalizeCatalogText,
  spanishCatalogStore,
  type CatalogArtistRecord,
  type CatalogTrackRecord,
} from './server/spanishCatalog.ts';
import {
  latinCatalogStore,
  type LatinArtistRecord,
} from './server/latinCatalog.ts';
import { normalizeMusicGenre } from './src/utils/genre.ts';
import {
  buildCleanStreamQuery,
  extractPrimaryArtistToken,
  isExactTrackMatch,
  normalizeMatchText,
} from './src/utils/streamMatching.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = process.env.PORT !== undefined && process.env.PORT !== '' ? Number(process.env.PORT) : 3000;
const HOST = process.env.MELODIX_HOST || '0.0.0.0';
const APP_ROOT = process.env.MELODIX_APP_ROOT
  ? path.resolve(process.env.MELODIX_APP_ROOT)
  : __dirname;
const FETCH_TIMEOUT_MS = 6500;
const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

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

interface AudiusTrackRaw {
  id?: string;
  title?: string;
  duration?: number;
  genre?: string;
  release_date?: string;
  user?: { name?: string };
  artwork?: { '150x150'?: string; '480x480'?: string };
}

interface SaavnSongRaw {
  id?: string;
  name?: string;
  duration?: string | number;
  year?: string;
  primaryArtists?: string;
  featuredArtists?: string;
  album?: { name?: string };
  image?: { quality?: string; link?: string }[];
  downloadUrl?: { quality?: string; link?: string }[];
}

interface LrcLibRecord {
  id?: number;
  trackName?: string;
  artistName?: string;
  albumName?: string;
  instrumental?: boolean;
  plainLyrics?: string | null;
  syncedLyrics?: string | null;
}

function decodeHtmlEntities(text: string): string {
  return text
    .replace(/&quot;/g, '"')
    .replace(/&#039;/g, "'")
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .trim();
}

function parseDurationText(raw: string | undefined | null): number {
  if (!raw) return 0;
  const match = raw.match(/(\d{1,2}:)?\d{1,2}:\d{2}/);
  if (!match) return 0;
  const parts = match[0].split(':').map((n) => Number(n));
  if (parts.some((n) => !Number.isFinite(n))) return 0;
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  return 0;
}

async function fetchJson<T>(url: string, init?: RequestInit, timeoutMs = FETCH_TIMEOUT_MS): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: {
      'User-Agent': USER_AGENT,
      Accept: 'application/json',
      ...(init?.headers ?? {}),
    },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status}`);
  }
  return (await res.json()) as T;
}

function upgradeYtThumb(url: string | undefined, size = 'w544-h544'): string | undefined {
  if (!url) return undefined;
  return url.replace(/w\d+-h\d+/, size);
}

const genreLookupCache = new Map<string, string>();

function inferServerMusicGenre(meta?: { title?: string; artist?: string; album?: string }): string {
  if (meta?.artist) {
    const primary = meta.artist.split(/\s*(?:,|&|\by\b|\bfeat\.?\b|\bft\.?\b)\s*/i)[0]?.trim() || meta.artist;
    const latArtist = latinCatalogStore.findArtist(primary) ?? latinCatalogStore.findArtist(meta.artist);
    if (latArtist?.primaryGenre) {
      return normalizeMusicGenre(latArtist.primaryGenre, meta);
    }
    const catArtist = spanishCatalogStore.findArtist(primary) ?? spanishCatalogStore.findArtist(meta.artist);
    if (catArtist?.category) {
      return normalizeMusicGenre(catArtist.category === 'Urbano y Rap' ? 'Urbano' : catArtist.category, meta);
    }
  }
  return normalizeMusicGenre(undefined, meta);
}

async function resolveRealMusicGenre(
  title: string,
  artist: string,
  album?: string,
): Promise<string> {
  const local = inferServerMusicGenre({ title, artist, album });
  if (local !== 'Música') return local;

  const cleanArt = artist
    .replace(/\s*-\s*Topic$/i, '')
    .split(/\s*(?:,|&|\by\b|\bfeat\.?\b|\bft\.?\b)\s*/i)[0]
    ?.trim() || artist.trim();
  const cleanTitle = title
    .replace(/\([^)]*\)|\[[^\]]*\]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  const cacheKey = `${normalizeCatalogText(cleanArt)}::${normalizeCatalogText(cleanTitle)}`;
  const cached = genreLookupCache.get(cacheKey);
  if (cached) return cached;

  const artistCacheKey = `artist::${normalizeCatalogText(cleanArt)}`;
  const artistCached = genreLookupCache.get(artistCacheKey);

  try {
    const term = `${cleanTitle} ${cleanArt}`.trim();
    const url = `https://itunes.apple.com/search?term=${encodeURIComponent(term)}&entity=song&limit=4&country=es`;
    const payload = await fetchJson<{
      results?: Array<{ artistName?: string; trackName?: string; primaryGenreName?: string }>;
    }>(url, undefined, 2500);

    const normArt = normalizeCatalogText(cleanArt);
    const results = payload.results ?? [];
    const matched =
      results.find((r) => {
        const ra = normalizeCatalogText(r.artistName ?? '');
        return ra && normArt && (ra.includes(normArt) || normArt.includes(ra));
      }) ?? results[0];

    let resolved = matched?.primaryGenreName
      ? normalizeMusicGenre(matched.primaryGenreName, { title, artist, album })
      : 'Música';

    if (resolved === 'Música' && cleanArt) {
      const artUrl = `https://itunes.apple.com/search?term=${encodeURIComponent(cleanArt)}&entity=musicArtist&limit=3&country=es`;
      const artPayload = await fetchJson<{
        results?: Array<{ artistName?: string; primaryGenreName?: string }>;
      }>(artUrl, undefined, 2200).catch(() => ({ results: [] }));
      const artMatch =
        artPayload.results?.find((r) => {
          const ra = normalizeCatalogText(r.artistName ?? '');
          return ra && normArt && (ra.includes(normArt) || normArt.includes(ra));
        }) ?? artPayload.results?.[0];
      if (artMatch?.primaryGenreName) {
        resolved = normalizeMusicGenre(artMatch.primaryGenreName, { title, artist, album });
      }
    }

    if (resolved === 'Música' && artistCached) {
      resolved = artistCached;
    }

    if (resolved !== 'Música') {
      if (genreLookupCache.size > 1500) {
        const first = genreLookupCache.keys().next().value;
        if (first) genreLookupCache.delete(first);
      }
      genreLookupCache.set(cacheKey, resolved);
      genreLookupCache.set(artistCacheKey, resolved);
    }
    return resolved;
  } catch {
    return artistCached || 'Música';
  }
}

async function enrichTrackGenres(tracks: ApiTrack[], maxArtists = 5): Promise<ApiTrack[]> {
  const pendingArtists: Array<{ artist: string; title: string; album: string }> = [];
  const seenArtists = new Set<string>();
  for (const t of tracks) {
    if (t.genre === 'Música' && t.artist && t.artist !== 'Artista') {
      const ak = normalizeCatalogText(t.artist);
      if (ak && !seenArtists.has(ak)) {
        seenArtists.add(ak);
        pendingArtists.push({ artist: t.artist, title: t.title, album: t.album });
        if (pendingArtists.length >= maxArtists) break;
      }
    }
  }
  if (pendingArtists.length === 0) return tracks;

  const resolvedByArtist = new Map<string, string>();
  await Promise.all(
    pendingArtists.map(async (item) => {
      const g = await resolveRealMusicGenre(item.title, item.artist, item.album);
      if (g !== 'Música') {
        resolvedByArtist.set(normalizeCatalogText(item.artist), g);
      }
    }),
  );
  if (resolvedByArtist.size === 0) return tracks;

  return tracks.map((t) => {
    if (t.genre !== 'Música') return t;
    const match = resolvedByArtist.get(normalizeCatalogText(t.artist));
    return match ? { ...t, genre: match } : t;
  });
}

function mapAudiusTrack(item: AudiusTrackRaw): ApiTrack | null {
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
    genre: item.genre?.trim() || inferServerMusicGenre({ title, artist }),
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
}

function mapSaavnSong(item: SaavnSongRaw): ApiTrack | null {
  if (!item?.id || !item.name) return null;
  const durationSec = Number(item.duration) || 0;
  if (durationSec < 60) return null;

  const downloads = item.downloadUrl ?? [];
  const bestAudio =
    downloads.find((d) => d.quality === '320kbps')?.link ||
    downloads.find((d) => d.quality === '160kbps')?.link ||
    downloads[downloads.length - 1]?.link;

  if (!bestAudio) return null;

  const images = item.image ?? [];
  const coverUrl =
    images.find((i) => i.quality === '500x500')?.link ||
    images[images.length - 1]?.link;

  const year = item.year && /^\d{4}$/.test(item.year) ? Number(item.year) : new Date().getFullYear();
  const title = decodeHtmlEntities(item.name);
  const artistParts = [item.primaryArtists, item.featuredArtists]
    .flatMap((part) => (part ? decodeHtmlEntities(part).split(',') : []))
    .map((part) => part.trim())
    .filter(Boolean);
  const dedupedArtists = Array.from(new Set(artistParts));
  const artist = dedupedArtists.length > 0 ? dedupedArtists.join(', ') : 'Artista';
  const album = decodeHtmlEntities(item.album?.name || 'Catálogo');

  return {
    id: `sv-${item.id}`,
    title,
    artist,
    album,
    genre: inferServerMusicGenre({ title, artist, album }),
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
}

async function searchSaavn(query: string, timeoutMs = 4500): Promise<ApiTrack[]> {
  const params = new URLSearchParams({ query });
  const payload = await fetchJson<{ data?: { results?: SaavnSongRaw[] } }>(
    `https://jiosaavn-api-privatecvc2.vercel.app/search/songs?${params.toString()}`,
    undefined,
    timeoutMs,
  );
  return (payload.data?.results ?? [])
    .map(mapSaavnSong)
    .filter((t): t is ApiTrack => Boolean(t));
}

type YtmSearchMode = 'songs' | 'videos' | 'all';

const YTM_SEARCH_PARAMS: Record<YtmSearchMode, string | undefined> = {
  songs: 'EgWKAQIIAWoKEAMQBBAJEAoQBQ%3D%3D',
  videos: 'EgWKAQIQAWoKEAMQBBAJEAoQBQ%3D%3D',
  all: undefined,
};

async function searchYouTubeMusic(
  query: string,
  limit = 22,
  mode: YtmSearchMode = 'songs',
): Promise<ApiTrack[]> {
  const paramsToken = YTM_SEARCH_PARAMS[mode];
  const payload = await fetchJson<{
    contents?: {
      tabbedSearchResultsRenderer?: {
        tabs?: Array<{
          tabRenderer?: {
            content?: {
              sectionListRenderer?: {
                contents?: Array<{
                  musicCardShelfRenderer?: {
                    title?: {
                      runs?: Array<{
                        text?: string;
                        navigationEndpoint?: { watchEndpoint?: { videoId?: string } };
                      }>;
                    };
                    subtitle?: { runs?: Array<{ text?: string }> };
                    thumbnail?: {
                      musicThumbnailRenderer?: {
                        thumbnail?: { thumbnails?: Array<{ url?: string }> };
                      };
                    };
                  };
                  musicShelfRenderer?: {
                    contents?: Array<{
                      musicResponsiveListItemRenderer?: {
                        playlistItemData?: { videoId?: string };
                        thumbnail?: {
                          musicThumbnailRenderer?: {
                            thumbnail?: { thumbnails?: Array<{ url?: string }> };
                          };
                        };
                        flexColumns?: Array<{
                          musicResponsiveListItemFlexColumnRenderer?: {
                            text?: {
                              runs?: Array<{
                                text?: string;
                                navigationEndpoint?: {
                                  browseEndpoint?: { browseId?: string };
                                };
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
    body: JSON.stringify({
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
    }),
  });

  const shelves =
    payload.contents?.tabbedSearchResultsRenderer?.tabs?.[0]?.tabRenderer?.content
      ?.sectionListRenderer?.contents ?? [];

  const tracks: ApiTrack[] = [];
  const seenIds = new Set<string>();
  const currentYear = new Date().getFullYear();

  for (const shelf of shelves) {
    // Capture Top Result card when it is a song/video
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
          cardParts.find((p) => !/^(canci[oó]n|v[ií]deo|song|video|\d+:\d+)/i.test(p)) ||
          'Artista';
        seenIds.add(cardVid);
        tracks.push({
          id: `yt-${cardVid}`,
          title: cardTitle,
          artist: cleanArtist,
          album: cardTitle,
          genre: inferServerMusicGenre({ title: cardTitle, artist: cleanArtist }),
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

      const subRuns =
        m?.flexColumns?.[1]?.musicResponsiveListItemFlexColumnRenderer?.text?.runs ?? [];
      const subText = subRuns.map((r) => r.text ?? '').join('').trim();
      const subParts = subText
        .split('•')
        .map((s) => s.trim())
        .filter((p) => p && !/^(canci[oó]n|v[ií]deo|song|video)$/i.test(p));

      const lastPart = subParts[subParts.length - 1] ?? '';
      const parsedDur = parseDurationText(lastPart);
      if (parsedDur > 0 && (parsedDur < 35 || parsedDur > 1200)) continue;
      const durationSec = parsedDur > 0 ? parsedDur : 210;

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
      const coverUrl = upgradeYtThumb(thumbs[thumbs.length - 1]?.url);

      seenIds.add(vid);
      tracks.push({
        id: `yt-${vid}`,
        title,
        artist,
        artistBrowseId,
        album,
        genre: inferServerMusicGenre({ title, artist, album }),
        durationSec,
        year: currentYear,
        coverUrl,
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

async function searchYouTubeWeb(query: string, limit = 14): Promise<ApiTrack[]> {
  try {
    const payload = await fetchJson<{
      contents?: {
        twoColumnSearchResultsRenderer?: {
          primaryContents?: {
            sectionListRenderer?: {
              contents?: Array<{
                itemSectionRenderer?: {
                  contents?: Array<{
                    videoRenderer?: {
                      videoId?: string;
                      title?: { runs?: Array<{ text?: string }> };
                      longBylineText?: {
                        runs?: Array<{
                          text?: string;
                          navigationEndpoint?: { browseEndpoint?: { browseId?: string } };
                        }>;
                      };
                      lengthText?: { simpleText?: string };
                      thumbnail?: { thumbnails?: Array<{ url?: string }> };
                    };
                  }>;
                };
              }>;
            };
          };
        };
      };
    }>(
      'https://www.youtube.com/youtubei/v1/search?prettyPrint=false',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          context: {
            client: {
              clientName: 'WEB',
              clientVersion: '2.20250101.01.00',
              hl: 'es',
              gl: 'ES',
            },
          },
          query,
        }),
      },
      4500,
    );

    const sections =
      payload.contents?.twoColumnSearchResultsRenderer?.primaryContents?.sectionListRenderer
        ?.contents ?? [];
    const results: ApiTrack[] = [];
    const currentYear = new Date().getFullYear();

    for (const sec of sections) {
      for (const item of sec.itemSectionRenderer?.contents ?? []) {
        const v = item.videoRenderer;
        if (!v?.videoId) continue;
        const title = (v.title?.runs ?? []).map((r) => r.text ?? '').join('').trim();
        if (!title) continue;
        const lower = title.toLowerCase();
        if (/(full album|album completo|\bplaylist\b|\b1 hora\b|\bmix\b.*hora)/i.test(lower)) {
          continue;
        }
        const durSec = parseDurationText(v.lengthText?.simpleText);
        if (durSec < 40 || durSec > 900) continue; // Skip Shorts, previews, and multi-hour compilations
        const rawArtist =
          (v.longBylineText?.runs ?? []).map((r) => r.text ?? '').join('').trim() || 'Artista';
        const artist = rawArtist.replace(/\s*-\s*Topic$/i, '').trim() || 'Artista';
        const artistBrowseId = (v.longBylineText?.runs ?? []).find((r) =>
          r.navigationEndpoint?.browseEndpoint?.browseId?.startsWith('UC'),
        )?.navigationEndpoint?.browseEndpoint?.browseId;
        const thumbs = v.thumbnail?.thumbnails ?? [];
        const coverUrl =
          thumbs[thumbs.length - 1]?.url ||
          `https://i.ytimg.com/vi/${v.videoId}/hqdefault.jpg`;

        results.push({
          id: `yt-${v.videoId}`,
          title,
          artist,
          artistBrowseId,
          album: title,
          genre: inferServerMusicGenre({ title, artist }),
          durationSec: durSec,
          year: currentYear,
          coverUrl,
          sourceType: 'stream',
          ytVideoId: v.videoId,
          streamProvider: 'YouTube Music',
          isPreview: false,
          formatLabel: 'Audio HD · Completa',
          sampleRateLabel: 'Streaming · Completa',
        });

        if (results.length >= limit) return results;
      }
    }

    return results;
  } catch {
    return [];
  }
}

async function fetchSearchArtistCard(query: string): Promise<ApiArtistSummary | null> {
  try {
    const payload = await fetchJson<{
      contents?: {
        tabbedSearchResultsRenderer?: {
          tabs?: Array<{
            tabRenderer?: {
              content?: {
                sectionListRenderer?: {
                  contents?: Array<{
                    musicCardShelfRenderer?: {
                      title?: {
                        runs?: Array<{
                          text?: string;
                          navigationEndpoint?: {
                            browseEndpoint?: {
                              browseId?: string;
                              browseEndpointContextSupportedConfigs?: {
                                browseEndpointContextMusicConfig?: { pageType?: string };
                              };
                            };
                          };
                        }>;
                      };
                      subtitle?: { runs?: Array<{ text?: string }> };
                      thumbnail?: {
                        musicThumbnailRenderer?: {
                          thumbnail?: { thumbnails?: Array<{ url?: string }> };
                        };
                      };
                    };
                    musicShelfRenderer?: {
                      contents?: Array<{
                        musicResponsiveListItemRenderer?: {
                          navigationEndpoint?: {
                            browseEndpoint?: { browseId?: string };
                          };
                          thumbnail?: {
                            musicThumbnailRenderer?: {
                              thumbnail?: { thumbnails?: Array<{ url?: string }> };
                            };
                          };
                          flexColumns?: Array<{
                            musicResponsiveListItemFlexColumnRenderer?: {
                              text?: { runs?: Array<{ text?: string }> };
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
    }>(
      'https://music.youtube.com/youtubei/v1/search?prettyPrint=false',
      {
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
          query,
        }),
      },
      3800,
    );

    const shelves =
      payload.contents?.tabbedSearchResultsRenderer?.tabs?.[0]?.tabRenderer?.content
        ?.sectionListRenderer?.contents ?? [];

    for (const s of shelves) {
      const card = s.musicCardShelfRenderer;
      if (card) {
        const titleRun = card.title?.runs?.[0];
        const browseId = titleRun?.navigationEndpoint?.browseEndpoint?.browseId;
        const pageType =
          titleRun?.navigationEndpoint?.browseEndpoint?.browseEndpointContextSupportedConfigs
            ?.browseEndpointContextMusicConfig?.pageType;
        const subtitle = (card.subtitle?.runs ?? []).map((r) => r.text ?? '').join('').trim();
        const isArtist =
          pageType === 'MUSIC_PAGE_TYPE_ARTIST' ||
          browseId?.startsWith('UC') ||
          subtitle.toLowerCase().includes('artista');
        if (browseId && isArtist) {
          const thumbs = card.thumbnail?.musicThumbnailRenderer?.thumbnail?.thumbnails ?? [];
          return {
            browseId,
            name: (card.title?.runs ?? []).map((r) => r.text ?? '').join('').trim(),
            subtitle: subtitle || 'Artista',
            avatarUrl: upgradeYtThumb(thumbs[thumbs.length - 1]?.url),
          };
        }
      }
    }

    // Fallback: Artists filter search
    const artistPayload = await fetchJson<{
      contents?: {
        tabbedSearchResultsRenderer?: {
          tabs?: Array<{
            tabRenderer?: {
              content?: {
                sectionListRenderer?: {
                  contents?: Array<{
                    musicShelfRenderer?: {
                      contents?: Array<{
                        musicResponsiveListItemRenderer?: {
                          navigationEndpoint?: { browseEndpoint?: { browseId?: string } };
                          thumbnail?: {
                            musicThumbnailRenderer?: {
                              thumbnail?: { thumbnails?: Array<{ url?: string }> };
                            };
                          };
                          flexColumns?: Array<{
                            musicResponsiveListItemFlexColumnRenderer?: {
                              text?: { runs?: Array<{ text?: string }> };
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
    }>(
      'https://music.youtube.com/youtubei/v1/search?prettyPrint=false',
      {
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
          query,
          params: 'EgWKAQIgAWoKEAMQBBAJEAoQBQ%3D%3D',
        }),
      },
      3500,
    );

    const artistShelf =
      artistPayload.contents?.tabbedSearchResultsRenderer?.tabs?.[0]?.tabRenderer?.content
        ?.sectionListRenderer?.contents?.[0]?.musicShelfRenderer?.contents?.[0]
        ?.musicResponsiveListItemRenderer;
    const artBrowseId = artistShelf?.navigationEndpoint?.browseEndpoint?.browseId;
    const artName = (
      artistShelf?.flexColumns?.[0]?.musicResponsiveListItemFlexColumnRenderer?.text?.runs ?? []
    )
      .map((r) => r.text ?? '')
      .join('')
      .trim();
    const artSub = (
      artistShelf?.flexColumns?.[1]?.musicResponsiveListItemFlexColumnRenderer?.text?.runs ?? []
    )
      .map((r) => r.text ?? '')
      .join('')
      .trim();
    if (
      artBrowseId &&
      artName &&
      normalizeMatchText(artName).includes(normalizeMatchText(query).split(' ')[0] ?? '')
    ) {
      const thumbs = artistShelf?.thumbnail?.musicThumbnailRenderer?.thumbnail?.thumbnails ?? [];
      return {
        browseId: artBrowseId,
        name: artName,
        subtitle: artSub || 'Artista',
        avatarUrl: upgradeYtThumb(thumbs[thumbs.length - 1]?.url),
      };
    }

    return null;
  } catch {
    return null;
  }
}

async function fetchYouTubeMusicHome(): Promise<ApiTrack[]> {
  try {
    const payload = await fetchJson<{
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
                          thumbnail?: {
                            musicThumbnailRenderer?: {
                              thumbnail?: { thumbnails?: Array<{ url?: string }> };
                            };
                          };
                          flexColumns?: Array<{
                            musicResponsiveListItemFlexColumnRenderer?: {
                              text?: { runs?: Array<{ text?: string }> };
                            };
                          }>;
                        };
                        musicTwoRowItemRenderer?: {
                          navigationEndpoint?: { watchEndpoint?: { videoId?: string } };
                          title?: { runs?: Array<{ text?: string }> };
                          subtitle?: { runs?: Array<{ text?: string }> };
                          thumbnailRenderer?: {
                            musicThumbnailRenderer?: {
                              thumbnail?: { thumbnails?: Array<{ url?: string }> };
                            };
                          };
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
      body: JSON.stringify({
        context: {
          client: {
            clientName: 'WEB_REMIX',
            clientVersion: '1.20250101.01.00',
            hl: 'es',
            gl: 'ES',
          },
        },
        browseId: 'FEmusic_home',
      }),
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
        const vid =
          list?.playlistItemData?.videoId || twoRow?.navigationEndpoint?.watchEndpoint?.videoId;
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
          (
            list?.thumbnail?.musicThumbnailRenderer ??
            twoRow?.thumbnailRenderer?.musicThumbnailRenderer
          )?.thumbnail?.thumbnails ?? [];
        const coverUrl = upgradeYtThumb(thumbs[thumbs.length - 1]?.url);

        seen.add(vid);
        collected.push({
          id: `yt-${vid}`,
          title,
          artist,
          album: 'Mixes de canciones',
          genre: inferServerMusicGenre({ title, artist }),
          durationSec: 214, // Updated dynamically on playback metadata load
          year: currentYear,
          coverUrl,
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

async function enrichTracksWithDirectStream(tracks: ApiTrack[], maxToEnrich = 8): Promise<ApiTrack[]> {
  const head = tracks.slice(0, maxToEnrich);
  const tail = tracks.slice(maxToEnrich);

  const enrichedHead = await Promise.all(
    head.map(async (track) => {
      if (track.streamUrl) return track;
      try {
        const primaryQuery = buildCleanStreamQuery(track.title, track.artist) || `${track.title} ${track.artist}`;
        let candidates = await searchSaavn(primaryQuery, 2500);
        let match = candidates.find((cand) =>
          isExactTrackMatch({
            targetTitle: track.title,
            targetArtist: track.artist,
            candidateTitle: cand.title,
            candidateArtist: cand.artist,
            candidateDurationSec: cand.durationSec,
          }),
        );
        if (!match) {
          const fallbackQuery = `${normalizeMatchText(track.title)} ${extractPrimaryArtistToken(track.artist)}`.trim();
          if (fallbackQuery && fallbackQuery !== primaryQuery) {
            candidates = await searchSaavn(fallbackQuery, 2200);
            match = candidates.find((cand) =>
              isExactTrackMatch({
                targetTitle: track.title,
                targetArtist: track.artist,
                candidateTitle: cand.title,
                candidateArtist: cand.artist,
                candidateDurationSec: cand.durationSec,
              }),
            );
          }
        }
        if (match?.streamUrl) {
          return {
            ...track,
            streamUrl: match.streamUrl,
            durationSec: match.durationSec > 60 ? match.durationSec : track.durationSec,
            formatLabel: 'AAC 320 · Completa',
            sampleRateLabel: 'Streaming HD · Completa',
          };
        }
      } catch {
        // Keep YouTube Music full-length stream when Saavn lookup times out
      }
      return track;
    }),
  );

  return [...enrichedHead, ...tail];
}

async function fetchAudiusTrending(genre?: string): Promise<ApiTrack[]> {
  const params = new URLSearchParams({ limit: '16', app_name: 'MeloDix' });
  if (genre && genre !== 'Todos') {
    params.set('genre', genre);
  }
  const payload = await fetchJson<{ data?: AudiusTrackRaw[] }>(
    `https://api.audius.co/v1/tracks/trending?${params.toString()}`,
  );
  return (payload.data ?? []).map(mapAudiusTrack).filter((t): t is ApiTrack => Boolean(t));
}

async function searchAudius(query: string): Promise<ApiTrack[]> {
  const params = new URLSearchParams({ query, limit: '10', app_name: 'MeloDix' });
  const payload = await fetchJson<{ data?: AudiusTrackRaw[] }>(
    `https://api.audius.co/v1/tracks/search?${params.toString()}`,
  );
  return (payload.data ?? []).map(mapAudiusTrack).filter((t): t is ApiTrack => Boolean(t));
}

function mapCatalogTrackToApiTrack(
  tr: CatalogTrackRecord,
  artist: CatalogArtistRecord | LatinArtistRecord,
  isLatin = false,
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

interface ResolvedStreamMedia {
  ytVideoId?: string;
  streamUrl?: string;
  durationSec?: number;
  formatLabel?: string;
  sampleRateLabel?: string;
}

const resolvedMediaCache = new Map<string, ResolvedStreamMedia>();
const resolvedMediaInFlight = new Map<string, Promise<ResolvedStreamMedia | null>>();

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

export async function startServer() {
  const app = express();
  app.use(express.json({ limit: '64kb' }));

  app.post('/api/music/genres/resolve', async (req: Request, res: Response) => {
    const items = Array.isArray(req.body?.tracks) ? req.body.tracks.slice(0, 30) : [];
    const resolved: Record<string, string> = {};
    await Promise.all(
      items.map(async (item: unknown) => {
        if (!item || typeof item !== 'object') return;
        const rec = item as { key?: unknown; title?: unknown; artist?: unknown; album?: unknown };
        const title = typeof rec.title === 'string' ? rec.title.trim().slice(0, 120) : '';
        const artist = typeof rec.artist === 'string' ? rec.artist.trim().slice(0, 120) : '';
        const album = typeof rec.album === 'string' ? rec.album.trim().slice(0, 120) : undefined;
        const key = typeof rec.key === 'string' ? rec.key : `${artist.toLowerCase()}::${title.toLowerCase()}`;
        if (!title && !artist) return;
        const genre = await resolveRealMusicGenre(title, artist, album);
        if (genre && genre !== 'Música') {
          resolved[key] = genre;
        }
      }),
    );
    res.json({ resolved });
  });

  app.get('/api/music/explore', async (req: Request, res: Response) => {
    const genre = typeof req.query.genre === 'string' ? req.query.genre.slice(0, 40) : undefined;

    const [homeRes, urbanHitsRes, globalHitsRes, audiusRes] = await Promise.allSettled([
      fetchYouTubeMusicHome(),
      searchYouTubeMusic('éxitos urbanos 2026', 16, 'songs'),
      searchYouTubeMusic('top hits pop electrónica 2026', 16, 'songs'),
      fetchAudiusTrending(genre),
    ]);

    const homeTracks = homeRes.status === 'fulfilled' ? homeRes.value : [];
    const urbanHits = urbanHitsRes.status === 'fulfilled' ? urbanHitsRes.value : [];
    const globalHits = globalHitsRes.status === 'fulfilled' ? globalHitsRes.value : [];
    const audius = audiusRes.status === 'fulfilled' ? audiusRes.value : [];

    const combinedCharts = dedupeTracks([urbanHits, globalHits, homeTracks]);
    const rawMixes = dedupeTracks([homeTracks, urbanHits, globalHits]).slice(0, 9);

    // Enrich unique union of top charts and mixes in one parallel pass instead of two sequential calls
    const toEnrich = dedupeTracks([combinedCharts.slice(0, 10), rawMixes]);
    const enrichedUnion = await enrichTracksWithDirectStream(toEnrich, toEnrich.length);
    const streamById = new Map<string, ApiTrack>();
    for (const item of enrichedUnion) {
      if (item.streamUrl) streamById.set(item.id, item);
    }
    const applyStream = (t: ApiTrack): ApiTrack => streamById.get(t.id) ?? t;
    const enrichedCharts = combinedCharts.map(applyStream);
    const enrichedMixes = rawMixes.map(applyStream);

    const featured = enrichedCharts[0] ?? audius[0] ?? null;
    const moreForYou = enrichedCharts.slice(1, 4);
    const forgottenFavorites = dedupeTracks([globalHits.slice(3), urbanHits.slice(4), audius]).slice(0, 8);

    res.json({
      featured,
      moreForYou,
      mixes: enrichedMixes,
      forgottenFavorites,
      charts: enrichedCharts,
      audius,
      partialError: enrichedCharts.length === 0 && audius.length === 0,
    });
  });

  app.get('/api/catalog/spanish/artists', (req: Request, res: Response) => {
    const category = typeof req.query.category === 'string' ? req.query.category.trim().slice(0, 40) : undefined;
    const query = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 80) : undefined;
    res.json(spanishCatalogStore.getOverview(category, query));
  });

  app.get('/api/catalog/latin/artists', (req: Request, res: Response) => {
    const country = typeof req.query.country === 'string' ? req.query.country.trim().slice(0, 50) : undefined;
    const genre = typeof req.query.genre === 'string' ? req.query.genre.trim().slice(0, 60) : undefined;
    const q = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 80) : undefined;
    res.json(latinCatalogStore.getOverview({ country, genre, q }));
  });

  app.get('/api/catalog/latin/collaborations', (req: Request, res: Response) => {
    const country = typeof req.query.country === 'string' ? req.query.country.trim().slice(0, 50) : undefined;
    const genre = typeof req.query.genre === 'string' ? req.query.genre.trim().slice(0, 60) : undefined;
    const q = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 80) : undefined;
    const rawKind = typeof req.query.kind === 'string' ? req.query.kind : 'all';
    const kind =
      rawKind === 'collabs' || rawKind === 'singles' || rawKind === 'sessions' ? rawKind : 'all';
    const limit = Number(req.query.limit) || 60;

    const items = latinCatalogStore.getCollaborationsAndSingles({ country, genre, q, kind, limit });
    res.json({
      items: items.map(({ artist, track, releaseType }) => ({
        track: mapCatalogTrackToApiTrack(track, artist, true),
        primaryArtist: artist.name,
        primaryArtistSlug: artist.slug,
        country: artist.country,
        releaseType,
      })),
    });
  });

  app.post('/api/catalog/latin/sync', async (req: Request, res: Response) => {
    const artistParam = typeof req.query.artist === 'string' ? req.query.artist.trim().slice(0, 80) : '';
    if (!artistParam) {
      res.status(400).json({ error: 'Se requiere el parámetro artist.' });
      return;
    }
    const prevCount = latinCatalogStore.findArtist(artistParam)?.releaseCount ?? 0;
    const artist = await latinCatalogStore.hydrateArtist(artistParam, true);
    if (!artist) {
      res.status(404).json({ error: 'Artista no encontrado en el catálogo latinoamericano.' });
      return;
    }
    res.json({
      slug: artist.slug,
      name: artist.name,
      country: artist.country,
      addedReleases: Math.max(0, artist.releaseCount - prevCount),
      releaseCount: artist.releaseCount,
      uniqueTrackCount: artist.uniqueTrackCount,
    });
  });

  app.post('/api/catalog/spanish/sync', async (req: Request, res: Response) => {
    const artistParam = typeof req.query.artist === 'string' ? req.query.artist.trim().slice(0, 80) : '';
    if (!artistParam) {
      res.status(400).json({ error: 'Se requiere el parámetro artist.' });
      return;
    }
    const result = await spanishCatalogStore.syncNewReleasesForArtist(artistParam);
    if (!result.artist) {
      res.status(404).json({ error: 'Artista no encontrado en el catálogo español.' });
      return;
    }
    res.json({
      slug: result.artist.slug,
      name: result.artist.name,
      addedReleases: result.addedReleases,
      releaseCount: result.artist.releaseCount,
      uniqueTrackCount: result.artist.uniqueTrackCount,
    });
  });

  app.get('/api/music/resolve', async (req: Request, res: Response) => {
    const title = typeof req.query.title === 'string' ? req.query.title.trim().slice(0, 140) : '';
    const artist = typeof req.query.artist === 'string' ? req.query.artist.trim().slice(0, 120) : '';
    const collab = typeof req.query.collab === 'string' ? req.query.collab.trim().slice(0, 120) : '';

    if (!title || !artist) {
      res.status(400).json({ error: 'Faltan title o artist para resolver el audio.' });
      return;
    }

    const cacheKey = `${normalizeCatalogText(artist)}::${normalizeCatalogText(title)}`;
    const cached = resolvedMediaCache.get(cacheKey);
    if (cached && (cached.ytVideoId || cached.streamUrl)) {
      res.json(cached);
      return;
    }

    const existing = resolvedMediaInFlight.get(cacheKey);
    if (existing) {
      const resolved = await existing;
      if (!resolved) {
        res.status(404).json({ error: 'No se encontró una fuente reproducible para esta canción.' });
        return;
      }
      res.json(resolved);
      return;
    }

    const cleanSaavnQuery = buildCleanStreamQuery(title, artist) || `${title} ${artist}`;
    const queryText = collab ? `${cleanSaavnQuery} ${collab.split(',')[0]}` : cleanSaavnQuery;
    const task = (async (): Promise<ResolvedStreamMedia | null> => {
      try {
        // Run fast YouTube Music search and JioSaavn direct audio lookup concurrently
        const [ytSongs, saavnCandidates] = await Promise.all([
          searchYouTubeMusic(`${artist} ${title}`, 8, 'songs').catch(() => []),
          searchSaavn(cleanSaavnQuery, 2400).catch(() => []),
        ]);

        let candidates = dedupeTracks([ytSongs]);
        if (candidates.length === 0) {
          const ytWeb = await searchYouTubeWeb(queryText, 6).catch(() => []);
          candidates = dedupeTracks([ytWeb]);
        }

        const exactYt =
          candidates.find((c) =>
            isExactTrackMatch({
              targetTitle: title,
              targetArtist: artist,
              candidateTitle: c.title,
              candidateArtist: c.artist,
              candidateDurationSec: c.durationSec,
            }),
          ) ?? candidates[0];

        const exactSaavn = saavnCandidates.find((cand) =>
          isExactTrackMatch({
            targetTitle: title,
            targetArtist: artist,
            candidateTitle: cand.title,
            candidateArtist: cand.artist,
            candidateDurationSec: cand.durationSec,
          }),
        );

        if (!exactYt && !exactSaavn) {
          return null;
        }

        const resolved: ResolvedStreamMedia = {
          ytVideoId: exactYt?.ytVideoId,
          streamUrl: exactSaavn?.streamUrl ?? exactYt?.streamUrl,
          durationSec:
            exactSaavn && exactSaavn.durationSec > 60
              ? exactSaavn.durationSec
              : exactYt?.durationSec,
          formatLabel: exactSaavn?.streamUrl
            ? 'AAC 320 · Completa'
            : exactYt?.formatLabel,
          sampleRateLabel: exactSaavn?.streamUrl
            ? 'Streaming HD · Completa'
            : exactYt?.sampleRateLabel,
        };

        if (resolved.ytVideoId || resolved.streamUrl) {
          if (resolvedMediaCache.size > 1000) {
            const firstKey = resolvedMediaCache.keys().next().value;
            if (firstKey) resolvedMediaCache.delete(firstKey);
          }
          resolvedMediaCache.set(cacheKey, resolved);
        }
        return resolved;
      } finally {
        resolvedMediaInFlight.delete(cacheKey);
      }
    })();

    resolvedMediaInFlight.set(cacheKey, task);
    try {
      const resolved = await task;
      if (!resolved) {
        res.status(404).json({ error: 'No se encontró una fuente reproducible para esta canción.' });
        return;
      }
      res.json(resolved);
    } catch {
      res.status(502).json({ error: 'No se pudo resolver la reproducción de esta pista.' });
    }
  });

  app.get('/api/music/search', async (req: Request, res: Response) => {
    const rawQ = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 100) : '';
    const source = typeof req.query.source === 'string' ? req.query.source : 'all';

    if (!rawQ) {
      res.status(400).json({ error: 'Falta el término de búsqueda.', tracks: [], artist: null });
      return;
    }

    const wantYt = source === 'all' || source === 'ytmusic';
    const wantAudius = source === 'all' || source === 'audius';
    const spanishMatch = source !== 'audius' ? spanishCatalogStore.searchSongs(rawQ, 12) : { matchedArtist: null, tracks: [] };
    const latinMatch = source !== 'audius' ? latinCatalogStore.searchSongs(rawQ, 14) : { matchedArtist: null, tracks: [] };

    const [ytSongsRes, ytAllRes, ytVideosRes, ytWebRes, saavnRes, audRes, artistRes] =
      await Promise.allSettled([
        wantYt ? searchYouTubeMusic(rawQ, 22, 'songs') : Promise.resolve([]),
        wantYt ? searchYouTubeMusic(rawQ, 18, 'all') : Promise.resolve([]),
        wantYt ? searchYouTubeMusic(rawQ, 16, 'videos') : Promise.resolve([]),
        wantYt ? searchYouTubeWeb(rawQ, 14) : Promise.resolve([]),
        wantYt ? searchSaavn(rawQ) : Promise.resolve([]),
        wantAudius ? searchAudius(rawQ) : Promise.resolve([]),
        wantYt ? fetchSearchArtistCard(rawQ) : Promise.resolve(null),
      ]);

    const ytSongs = ytSongsRes.status === 'fulfilled' ? ytSongsRes.value : [];
    const ytAll = ytAllRes.status === 'fulfilled' ? ytAllRes.value : [];
    const ytVideos = ytVideosRes.status === 'fulfilled' ? ytVideosRes.value : [];
    const ytWeb = ytWebRes.status === 'fulfilled' ? ytWebRes.value : [];
    const saavnTracks = saavnRes.status === 'fulfilled' ? saavnRes.value : [];
    const audiusTracks = audRes.status === 'fulfilled' ? audRes.value : [];
    let artistCard = artistRes.status === 'fulfilled' ? artistRes.value : null;

    // Never expose Morad as an independent artist card; prefer verified Spanish/Latin catalog cards
    if (spanishMatch.matchedArtist) {
      artistCard = {
        browseId: `es-cat-${spanishMatch.matchedArtist.slug}`,
        name: spanishMatch.matchedArtist.name,
        subtitle: `${spanishMatch.matchedArtist.category} · ${spanishMatch.matchedArtist.releaseCount} lanzamientos`,
        avatarUrl: artistCard?.avatarUrl || spanishMatch.matchedArtist.avatarUrl,
      };
    } else if (latinMatch.matchedArtist) {
      const la = latinMatch.matchedArtist;
      artistCard = {
        browseId: `lat-cat-${la.slug}`,
        name: la.name,
        subtitle: `${la.country} · ${la.primaryGenre}${la.releaseCount > 0 ? ` · ${la.releaseCount} lanzamientos` : ''}`,
        avatarUrl: artistCard?.avatarUrl || la.avatarUrl,
      };
    } else if (artistCard && normalizeCatalogText(artistCard.name) === 'morad') {
      artistCard = null;
    }

    const mergedYtBase = dedupeTracks([ytSongs, ytAll, ytVideos, ytWeb]);

    // Attach verified JioSaavn 320kbps MP4 streams to matching YouTube Music tracks
    const mergedYt = mergedYtBase.map((yt) => {
      const match = saavnTracks.find((sv) =>
        isExactTrackMatch({
          targetTitle: yt.title,
          targetArtist: yt.artist,
          candidateTitle: sv.title,
          candidateArtist: sv.artist,
          candidateDurationSec: sv.durationSec,
        }),
      );
      if (match?.streamUrl) {
        return {
          ...yt,
          streamUrl: match.streamUrl,
          durationSec: match.durationSec > 60 ? match.durationSec : yt.durationSec,
          formatLabel: 'AAC 320 · Completa',
          sampleRateLabel: 'Streaming HD · Completa',
        };
      }
      return yt;
    });

    const catalogTracks: ApiTrack[] = [
      ...spanishMatch.tracks.map(({ artist, track }) => mapCatalogTrackToApiTrack(track, artist, false)),
      ...latinMatch.tracks.map(({ artist, track }) => mapCatalogTrackToApiTrack(track, artist, true)),
    ];

    let combined: ApiTrack[] = [];
    if (source === 'audius') {
      combined = dedupeTracks([audiusTracks]);
    } else if (source === 'ytmusic') {
      combined = dedupeTracks([mergedYt, saavnTracks, catalogTracks]);
    } else {
      combined = dedupeTracks([
        mergedYt.slice(0, 16),
        catalogTracks.slice(0, 10),
        audiusTracks.slice(0, 6),
        mergedYt.slice(16),
        saavnTracks.slice(0, 6),
        catalogTracks.slice(10),
      ]);
    }

    const genreEnriched = await enrichTrackGenres(combined, 6);
    res.json({ artist: artistCard, tracks: genreEnriched });
  });

  app.get('/api/music/artist', async (req: Request, res: Response) => {
    let browseId = typeof req.query.id === 'string' ? req.query.id.trim().slice(0, 80) : '';
    const nameQuery = typeof req.query.name === 'string' ? req.query.name.trim().slice(0, 100) : '';
    const refreshCatalog = req.query.refresh === '1';

    if (!browseId && !nameQuery) {
      res.status(400).json({ error: 'Se requiere el identificador o nombre del artista.' });
      return;
    }

    try {
      let catalogArtist = spanishCatalogStore.findArtist(browseId) ?? spanishCatalogStore.findArtist(nameQuery);
      if (catalogArtist && refreshCatalog) {
        const synced = await spanishCatalogStore.syncNewReleasesForArtist(catalogArtist.slug);
        if (synced.artist) catalogArtist = synced.artist;
      }

      if (catalogArtist) {
        const [ytCardRes, ytTracksRes] = await Promise.allSettled([
          Promise.race([
            fetchSearchArtistCard(catalogArtist.name),
            new Promise<null>((resolve) => setTimeout(() => resolve(null), 2400)),
          ]),
          Promise.race([
            searchYouTubeMusic(catalogArtist.name, 14, 'songs'),
            new Promise<ApiTrack[]>((resolve) => setTimeout(() => resolve([]), 2400)),
          ]),
        ]);

        const ytCard = ytCardRes.status === 'fulfilled' ? ytCardRes.value : null;
        const ytSongs = ytTracksRes.status === 'fulfilled' ? ytTracksRes.value : [];

        const catalogAlbums: ApiArtistAlbum[] = [];
        const catalogSingles: ApiArtistAlbum[] = [];
        const catalogSampleTracks: ApiTrack[] = [];

        for (const rel of catalogArtist.releases) {
          const mappedRel: ApiArtistAlbum = {
            browseId: rel.id,
            title: rel.title,
            year: String(rel.year),
            releaseDate: rel.releaseDate,
            typeLabel: rel.releaseType,
            trackCount: rel.trackCount,
            isStandaloneSingle: rel.isStandaloneSingle,
            coverUrl: rel.coverUrl || catalogArtist.avatarUrl,
          };
          if (rel.releaseType === 'Álbum') {
            catalogAlbums.push(mappedRel);
          } else {
            catalogSingles.push(mappedRel);
          }
          if (catalogSampleTracks.length < 24 && rel.tracks.length > 0) {
            const takeCount = rel.releaseType === 'Álbum' ? 3 : 1;
            for (const tr of rel.tracks.slice(0, takeCount)) {
              catalogSampleTracks.push(mapCatalogTrackToApiTrack(tr, catalogArtist, false));
            }
          }
        }

        const mergedTopTracks = dedupeTracks([
          ytSongs.filter((t) =>
            normalizeMatchText(t.artist).includes(normalizeMatchText(catalogArtist!.name).split(' ')[0] ?? ''),
          ),
          catalogSampleTracks,
        ]).slice(0, 24);

        const crossCollabs = latinCatalogStore
          .findCollaborationsForArtist(catalogArtist.name)
          .map(({ artist, track }) => mapCatalogTrackToApiTrack(track, artist, true));

        res.json({
          browseId: `es-cat-${catalogArtist.slug}`,
          name: catalogArtist.name,
          category: catalogArtist.category,
          country: 'España',
          isSpanishCatalog: true,
          slug: catalogArtist.slug,
          releaseCount: catalogArtist.releaseCount,
          uniqueTrackCount: catalogArtist.uniqueTrackCount,
          description: `Catálogo musical español verificado · ${catalogArtist.category} · ${catalogArtist.releaseCount} lanzamientos y ${catalogArtist.uniqueTrackCount} canciones registradas.`,
          monthlyListeners: ytCard?.subtitle && ytCard.subtitle !== 'Artista' ? ytCard.subtitle : undefined,
          avatarUrl: ytCard?.avatarUrl || catalogArtist.avatarUrl,
          bannerUrl: catalogAlbums[0]?.coverUrl || ytCard?.avatarUrl || catalogArtist.avatarUrl,
          topTracks: mergedTopTracks,
          albums: catalogAlbums,
          singles: catalogSingles,
          collaborationTracks: crossCollabs,
          relatedArtists: [],
        });
        return;
      }

      let latinArtist = latinCatalogStore.findArtist(browseId) ?? latinCatalogStore.findArtist(nameQuery);
      if (latinArtist && (!latinArtist.hydrated || latinArtist.releases.length === 0 || refreshCatalog)) {
        const hydrated = await latinCatalogStore.hydrateArtist(latinArtist.slug, refreshCatalog);
        if (hydrated) latinArtist = hydrated;
      }

      if (latinArtist) {
        const [ytCardRes, ytTracksRes] = await Promise.allSettled([
          Promise.race([
            fetchSearchArtistCard(latinArtist.name),
            new Promise<null>((resolve) => setTimeout(() => resolve(null), 2200)),
          ]),
          Promise.race([
            searchYouTubeMusic(latinArtist.name, 14, 'songs'),
            new Promise<ApiTrack[]>((resolve) => setTimeout(() => resolve([]), 2200)),
          ]),
        ]);

        const ytCard = ytCardRes.status === 'fulfilled' ? ytCardRes.value : null;
        const ytSongs = ytTracksRes.status === 'fulfilled' ? ytTracksRes.value : [];

        const catalogAlbums: ApiArtistAlbum[] = [];
        const catalogSingles: ApiArtistAlbum[] = [];
        const catalogSampleTracks: ApiTrack[] = [];

        for (const rel of latinArtist.releases) {
          const mappedRel: ApiArtistAlbum = {
            browseId: rel.id,
            title: rel.title,
            year: String(rel.year),
            releaseDate: rel.releaseDate,
            typeLabel: rel.releaseType,
            trackCount: rel.trackCount,
            isStandaloneSingle: rel.isStandaloneSingle,
            coverUrl: rel.coverUrl || latinArtist.avatarUrl,
          };
          if (rel.releaseType === 'Álbum') {
            catalogAlbums.push(mappedRel);
          } else {
            catalogSingles.push(mappedRel);
          }
          if (catalogSampleTracks.length < 28 && rel.tracks.length > 0) {
            const takeCount = rel.releaseType === 'Álbum' ? 3 : 1;
            for (const tr of rel.tracks.slice(0, takeCount)) {
              catalogSampleTracks.push(mapCatalogTrackToApiTrack(tr, latinArtist, true));
            }
          }
        }

        const mergedTopTracks = dedupeTracks([
          ytSongs.filter((t) =>
            normalizeMatchText(t.artist).includes(normalizeMatchText(latinArtist!.name).split(' ')[0] ?? ''),
          ),
          catalogSampleTracks,
        ]).slice(0, 28);

        const collabMatches = latinCatalogStore
          .findCollaborationsForArtist(latinArtist.name, latinArtist.slug)
          .map(({ artist, track }) => mapCatalogTrackToApiTrack(track, artist, true));

        res.json({
          browseId: `lat-cat-${latinArtist.slug}`,
          name: latinArtist.name,
          category: latinArtist.primaryGenre,
          country: latinArtist.country,
          regionGroup: latinArtist.regionGroup,
          genres: latinArtist.genres,
          isLatinCatalog: true,
          slug: latinArtist.slug,
          releaseCount: latinArtist.releaseCount,
          uniqueTrackCount: latinArtist.uniqueTrackCount,
          description: `${latinArtist.country} · ${latinArtist.genres.join(' · ')} · ${latinArtist.releaseCount} lanzamientos y ${latinArtist.uniqueTrackCount} canciones registradas.`,
          monthlyListeners: ytCard?.subtitle && ytCard.subtitle !== 'Artista' ? ytCard.subtitle : undefined,
          avatarUrl: ytCard?.avatarUrl || latinArtist.avatarUrl || catalogAlbums[0]?.coverUrl,
          bannerUrl: catalogAlbums[0]?.coverUrl || ytCard?.avatarUrl || latinArtist.avatarUrl,
          topTracks: mergedTopTracks,
          albums: catalogAlbums,
          singles: catalogSingles,
          collaborationTracks: collabMatches,
          relatedArtists: [],
        });
        return;
      }

      if (!browseId && nameQuery) {
        const found = await fetchSearchArtistCard(nameQuery);
        if (found?.browseId) browseId = found.browseId;
      }

      if (!browseId) {
        const fallbackTracks = await enrichTracksWithDirectStream(
          await searchYouTubeMusic(nameQuery, 12),
          6,
        );
        res.json({
          browseId: `search-${encodeURIComponent(nameQuery)}`,
          name: nameQuery,
          description: '',
          topTracks: fallbackTracks,
          albums: [],
          singles: [],
          relatedArtists: [],
        });
        return;
      }

      const [browsePayload, searchSongs] = await Promise.all([
        fetchJson<{
          header?: {
            musicImmersiveHeaderRenderer?: {
              title?: { runs?: Array<{ text?: string }> };
              description?: { runs?: Array<{ text?: string }> };
              monthlyListenerCount?: { runs?: Array<{ text?: string }> };
              subscriptionButton?: {
                subscribeButtonRenderer?: { subscriberCountText?: { runs?: Array<{ text?: string }> } };
              };
              thumbnail?: { musicThumbnailRenderer?: { thumbnail?: { thumbnails?: Array<{ url?: string }> } } };
            };
            musicVisualHeaderRenderer?: {
              title?: { runs?: Array<{ text?: string }> };
              thumbnail?: { musicThumbnailRenderer?: { thumbnail?: { thumbnails?: Array<{ url?: string }> } } };
              foregroundThumbnail?: { musicThumbnailRenderer?: { thumbnail?: { thumbnails?: Array<{ url?: string }> } } };
            };
          };
          contents?: {
            singleColumnBrowseResultsRenderer?: {
              tabs?: Array<{
                tabRenderer?: {
                  content?: {
                    sectionListRenderer?: {
                      contents?: Array<{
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
                        musicCarouselShelfRenderer?: {
                          header?: {
                            musicCarouselShelfBasicHeaderRenderer?: {
                              title?: { runs?: Array<{ text?: string }> };
                            };
                          };
                          contents?: Array<{
                            musicTwoRowItemRenderer?: {
                              title?: { runs?: Array<{ text?: string }> };
                              subtitle?: { runs?: Array<{ text?: string }> };
                              navigationEndpoint?: { browseEndpoint?: { browseId?: string } };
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
          body: JSON.stringify({
            context: {
              client: {
                clientName: 'WEB_REMIX',
                clientVersion: '1.20250101.01.00',
                hl: 'es',
                gl: 'ES',
              },
            },
            browseId,
          }),
        }),
        nameQuery ? searchYouTubeMusic(nameQuery, 14) : Promise.resolve([]),
      ]);

      const hdr =
        browsePayload.header?.musicImmersiveHeaderRenderer ??
        browsePayload.header?.musicVisualHeaderRenderer;
      const artistName =
        (hdr?.title?.runs ?? []).map((r) => r.text ?? '').join('').trim() || nameQuery || 'Artista';
      const imm = browsePayload.header?.musicImmersiveHeaderRenderer;
      const vis = browsePayload.header?.musicVisualHeaderRenderer;
      const thumbs =
        imm?.thumbnail?.musicThumbnailRenderer?.thumbnail?.thumbnails ??
        vis?.foregroundThumbnail?.musicThumbnailRenderer?.thumbnail?.thumbnails ??
        vis?.thumbnail?.musicThumbnailRenderer?.thumbnail?.thumbnails ??
        [];
      const bannerUrl = thumbs[thumbs.length - 1]?.url;
      const avatarUrl = upgradeYtThumb(thumbs[0]?.url ?? bannerUrl, 'w544-h544-l90-rj');
      const monthlyListeners = (imm?.monthlyListenerCount?.runs ?? [])
        .map((r) => r.text ?? '')
        .join('')
        .trim();
      const subscribers = (
        imm?.subscriptionButton?.subscribeButtonRenderer?.subscriberCountText?.runs ?? []
      )
        .map((r) => r.text ?? '')
        .join('')
        .trim();
      const description = (imm?.description?.runs ?? []).map((r) => r.text ?? '').join('').trim();

      const secs =
        browsePayload.contents?.singleColumnBrowseResultsRenderer?.tabs?.[0]?.tabRenderer?.content
          ?.sectionListRenderer?.contents ?? [];

      const shelfSongs: ApiTrack[] = [];
      const albums: ApiArtistAlbum[] = [];
      const singles: ApiArtistAlbum[] = [];
      const relatedArtists: ApiArtistSummary[] = [];
      const currentYear = new Date().getFullYear();

      for (const sec of secs) {
        if (sec.musicShelfRenderer) {
          for (const row of sec.musicShelfRenderer.contents ?? []) {
            const m = row.musicResponsiveListItemRenderer;
            const vid = m?.playlistItemData?.videoId;
            if (!vid) continue;
            const title = (
              m?.flexColumns?.[0]?.musicResponsiveListItemFlexColumnRenderer?.text?.runs ?? []
            )
              .map((r) => r.text ?? '')
              .join('')
              .trim();
            if (!title) continue;
            const artistRuns =
              m?.flexColumns?.[1]?.musicResponsiveListItemFlexColumnRenderer?.text?.runs ?? [];
            const trackArtist =
              artistRuns.map((r) => r.text ?? '').join('').trim() || artistName;
            const albumName =
              (m?.flexColumns?.[3]?.musicResponsiveListItemFlexColumnRenderer?.text?.runs ?? [])
                .map((r) => r.text ?? '')
                .join('')
                .trim() || title;
            const songThumbs =
              m?.thumbnail?.musicThumbnailRenderer?.thumbnail?.thumbnails ?? [];
            const matchingDur = searchSongs.find(
              (s) => s.ytVideoId === vid || normalizeMatchText(s.title) === normalizeMatchText(title),
            )?.durationSec;

            shelfSongs.push({
              id: `yt-${vid}`,
              title,
              artist: trackArtist,
              artistBrowseId: browseId,
              album: albumName,
              genre: inferServerMusicGenre({ title, artist: trackArtist, album: albumName }),
              durationSec: matchingDur ?? 210,
              year: currentYear,
              coverUrl: upgradeYtThumb(songThumbs[songThumbs.length - 1]?.url),
              sourceType: 'stream',
              ytVideoId: vid,
              streamProvider: 'YouTube Music',
              isPreview: false,
              formatLabel: 'Audio HD · Completa',
              sampleRateLabel: 'Streaming · Completa',
            });
          }
        }

        if (sec.musicCarouselShelfRenderer) {
          const heading = (
            sec.musicCarouselShelfRenderer.header?.musicCarouselShelfBasicHeaderRenderer?.title
              ?.runs ?? []
          )
            .map((r) => r.text ?? '')
            .join('')
            .toLowerCase();

          for (const item of sec.musicCarouselShelfRenderer.contents ?? []) {
            const two = item.musicTwoRowItemRenderer;
            if (!two) continue;
            const itemTitle = (two.title?.runs ?? []).map((r) => r.text ?? '').join('').trim();
            const itemSub = (two.subtitle?.runs ?? []).map((r) => r.text ?? '').join('').trim();
            const itemBrowseId = two.navigationEndpoint?.browseEndpoint?.browseId;
            const itemThumbs = two.thumbnailRenderer?.musicThumbnailRenderer?.thumbnail?.thumbnails ?? [];
            const cover = upgradeYtThumb(itemThumbs[itemThumbs.length - 1]?.url);
            if (!itemTitle || !itemBrowseId) continue;

            if (heading.includes('álbum') || heading.includes('album')) {
              albums.push({
                browseId: itemBrowseId,
                title: itemTitle,
                year: itemSub || String(currentYear),
                typeLabel: 'Álbum',
                coverUrl: cover,
              });
            } else if (heading.includes('single') || heading.includes('ep')) {
              singles.push({
                browseId: itemBrowseId,
                title: itemTitle,
                year: itemSub || String(currentYear),
                typeLabel: 'Single / EP',
                coverUrl: cover,
              });
            } else if (heading.includes('guste') || heading.includes('similar')) {
              relatedArtists.push({
                browseId: itemBrowseId,
                name: itemTitle,
                subtitle: itemSub || 'Artista',
                avatarUrl: cover,
              });
            }
          }
        }
      }

      const [extraSongs, extraVideos] = await Promise.all([
        searchYouTubeMusic(artistName, 24, 'songs'),
        searchYouTubeMusic(artistName, 16, 'videos'),
      ]);
      const mergedTopTracks = await enrichTracksWithDirectStream(
        dedupeTracks([shelfSongs, searchSongs, extraSongs, extraVideos]).slice(0, 40),
        10,
      );

      const mergedWithGenre = await enrichTrackGenres(mergedTopTracks, 3);
      res.json({
        browseId,
        name: artistName,
        description,
        monthlyListeners,
        subscribers,
        bannerUrl,
        avatarUrl,
        topTracks: mergedWithGenre,
        albums: albums.slice(0, 16),
        singles: singles.slice(0, 16),
        relatedArtists: relatedArtists.slice(0, 8),
      });
    } catch {
      res.status(502).json({ error: 'No se pudo cargar el perfil del artista.' });
    }
  });

  app.get('/api/music/album', async (req: Request, res: Response) => {
    const browseId = typeof req.query.id === 'string' ? req.query.id.trim().slice(0, 80) : '';
    const title = typeof req.query.title === 'string' ? req.query.title.trim().slice(0, 120) : '';
    const artist = typeof req.query.artist === 'string' ? req.query.artist.trim().slice(0, 120) : '';

    try {
      const catalogRelease = spanishCatalogStore.findRelease(browseId, title, artist);
      if (catalogRelease) {
        const { artist: catArtist, release } = catalogRelease;
        const tracks = release.tracks.map((tr) => mapCatalogTrackToApiTrack(tr, catArtist, false));
        res.json({
          title: release.title,
          artistName: catArtist.name,
          artistId: `es-cat-${catArtist.slug}`,
          coverUrl: release.coverUrl || catArtist.avatarUrl,
          year: String(release.year),
          releaseDate: release.releaseDate,
          typeLabel: release.releaseType,
          genre: release.genre,
          isSpanishCatalog: true,
          tracks,
        });
        return;
      }

      const latinRelease = latinCatalogStore.findRelease(browseId, title, artist);
      if (latinRelease) {
        const { artist: latArtist, release } = latinRelease;
        const tracks = release.tracks.map((tr) => mapCatalogTrackToApiTrack(tr, latArtist, true));
        res.json({
          title: release.title,
          artistName: latArtist.name,
          artistId: `lat-cat-${latArtist.slug}`,
          coverUrl: release.coverUrl || latArtist.avatarUrl,
          year: String(release.year),
          releaseDate: release.releaseDate,
          typeLabel: release.releaseType,
          genre: release.genre || latArtist.primaryGenre,
          isLatinCatalog: true,
          tracks,
        });
        return;
      }

      if (browseId.startsWith('MPREb_')) {
        const payload = await fetchJson<{
          header?: {
            musicResponsiveHeaderRenderer?: {
              title?: { runs?: Array<{ text?: string }> };
              subtitle?: { runs?: Array<{ text?: string }> };
              thumbnail?: { musicThumbnailRenderer?: { thumbnail?: { thumbnails?: Array<{ url?: string }> } } };
            };
          };
          contents?: {
            twoColumnBrowseResultsRenderer?: {
              tabs?: Array<{
                tabRenderer?: {
                  content?: {
                    sectionListRenderer?: {
                      contents?: Array<{
                        musicResponsiveHeaderRenderer?: {
                          title?: { runs?: Array<{ text?: string }> };
                          thumbnail?: { musicThumbnailRenderer?: { thumbnail?: { thumbnails?: Array<{ url?: string }> } } };
                        };
                        musicShelfRenderer?: {
                          contents?: Array<{
                            musicResponsiveListItemRenderer?: {
                              playlistItemData?: { videoId?: string };
                              fixedColumns?: Array<{
                                musicResponsiveListItemFixedColumnRenderer?: {
                                  text?: { runs?: Array<{ text?: string }> };
                                };
                              }>;
                              flexColumns?: Array<{
                                musicResponsiveListItemFlexColumnRenderer?: {
                                  text?: { runs?: Array<{ text?: string }> };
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
              secondaryContents?: {
                sectionListRenderer?: {
                  contents?: Array<{
                    musicShelfRenderer?: {
                      contents?: Array<{
                        musicResponsiveListItemRenderer?: {
                          playlistItemData?: { videoId?: string };
                          fixedColumns?: Array<{
                            musicResponsiveListItemFixedColumnRenderer?: {
                              text?: { runs?: Array<{ text?: string }> };
                            };
                          }>;
                          flexColumns?: Array<{
                            musicResponsiveListItemFlexColumnRenderer?: {
                              text?: { runs?: Array<{ text?: string }> };
                            };
                          }>;
                        };
                      }>;
                    };
                  }>;
                };
              };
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
            browseId,
          }),
        });

        const twoCol = payload.contents?.twoColumnBrowseResultsRenderer;
        const headerBlock =
          twoCol?.tabs?.[0]?.tabRenderer?.content?.sectionListRenderer?.contents?.[0]
            ?.musicResponsiveHeaderRenderer ?? payload.header?.musicResponsiveHeaderRenderer;
        const albumTitle =
          (headerBlock?.title?.runs ?? []).map((r) => r.text ?? '').join('').trim() || title || 'Álbum';
        const albumThumbs =
          headerBlock?.thumbnail?.musicThumbnailRenderer?.thumbnail?.thumbnails ?? [];
        const albumCover = upgradeYtThumb(albumThumbs[albumThumbs.length - 1]?.url);

        const rows =
          twoCol?.secondaryContents?.sectionListRenderer?.contents?.[0]?.musicShelfRenderer
            ?.contents ??
          twoCol?.tabs?.[0]?.tabRenderer?.content?.sectionListRenderer?.contents?.find(
            (c) => c.musicShelfRenderer,
          )?.musicShelfRenderer?.contents ??
          [];

        const parsedTracks: ApiTrack[] = [];
        for (const r of rows) {
          const m = r.musicResponsiveListItemRenderer;
          const vid = m?.playlistItemData?.videoId;
          if (!vid) continue;
          const tTitle = (
            m?.flexColumns?.[0]?.musicResponsiveListItemFlexColumnRenderer?.text?.runs ?? []
          )
            .map((x) => x.text ?? '')
            .join('')
            .trim();
          const tArtist =
            (m?.flexColumns?.[1]?.musicResponsiveListItemFlexColumnRenderer?.text?.runs ?? [])
              .map((x) => x.text ?? '')
              .join('')
              .trim() || artist || 'Artista';
          const durText = (
            m?.fixedColumns?.[0]?.musicResponsiveListItemFixedColumnRenderer?.text?.runs ?? []
          )
            .map((x) => x.text ?? '')
            .join('')
            .trim();
          const durSec = parseDurationText(durText) || 180;
          if (!tTitle) continue;
          parsedTracks.push({
            id: `yt-${vid}`,
            title: tTitle,
            artist: tArtist,
            album: albumTitle,
            genre: inferServerMusicGenre({ title: tTitle, artist: tArtist, album: albumTitle }),
            durationSec: durSec,
            year: new Date().getFullYear(),
            coverUrl: albumCover,
            sourceType: 'stream',
            ytVideoId: vid,
            streamProvider: 'YouTube Music',
            isPreview: false,
            formatLabel: 'Audio HD · Completa',
            sampleRateLabel: 'Streaming · Completa',
          });
        }

        if (parsedTracks.length > 0) {
          const enriched = await enrichTracksWithDirectStream(parsedTracks, 6);
          res.json({ title: albumTitle, coverUrl: albumCover, tracks: enriched });
          return;
        }
      }

      const fallback = await enrichTracksWithDirectStream(
        await searchYouTubeMusic(`${title} ${artist}`.trim(), 12),
        6,
      );
      res.json({ title: title || 'Álbum', tracks: fallback });
    } catch {
      res.status(502).json({ error: 'No se pudo cargar el álbum.', tracks: [] });
    }
  });

  app.get('/api/music/cover', async (req: Request, res: Response) => {
    const rawUrl = typeof req.query.url === 'string' ? req.query.url.trim() : '';
    if (!rawUrl || rawUrl.length > 1000) {
      res.status(400).end();
      return;
    }

    let parsed: URL;
    try {
      parsed = new URL(rawUrl);
    } catch {
      res.status(400).end();
      return;
    }

    const host = parsed.hostname.toLowerCase();
    const isPrivateHost =
      host === 'localhost' ||
      host.endsWith('.local') ||
      host.endsWith('.internal') ||
      /^(127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[0-1])\.|169\.254\.|0\.|::1|fc00:|fe80:)/.test(host);

    if (parsed.protocol !== 'https:' || isPrivateHost) {
      res.status(403).end();
      return;
    }

    try {
      const upstream = await fetch(parsed.toString(), {
        headers: { 'User-Agent': USER_AGENT, Accept: 'image/*' },
        signal: AbortSignal.timeout(4500),
      });
      if (!upstream.ok) {
        res.status(upstream.status).end();
        return;
      }
      const ct = upstream.headers.get('content-type') || '';
      if (!ct.toLowerCase().startsWith('image/')) {
        res.status(415).end();
        return;
      }
      const buf = Buffer.from(await upstream.arrayBuffer());
      res.setHeader('Content-Type', ct);
      res.setHeader('Cache-Control', 'public, max-age=86400');
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.send(buf);
    } catch {
      res.status(502).end();
    }
  });

  const lyricsCache = new Map<
    string,
    {
      found: boolean;
      instrumental: boolean;
      syncedLyrics: string | null;
      plainLyrics: string | null;
      matchedTrack?: string;
      matchedArtist?: string;
      source?: string;
    }
  >();

  function cleanLyricsTrackTitle(raw: string): string {
    return raw
      .replace(/\((?:official\s*(?:video|audio|music\s*video|lyric\s*video)|video\s*oficial|audio\s*oficial|lyric\s*video|letra|explicit|clean|remastered[^)]*|deluxe[^)]*|en\s+vivo[^)]*|live[^)]*|electronic)\)/gi, '')
      .replace(/\[(?:official[^\]]*|video\s*oficial|explicit|clean|remastered[^\]]*|lyric[^\]]*|deluxe[^\]]*)\]/gi, '')
      .replace(/\((?:feat\.?|ft\.?|con|with)\s+[^)]+\)/gi, '')
      .replace(/\s+(?:feat\.?|ft\.?)\s+[^-–—]+$/i, '')
      .replace(/\s+-\s*(?:remix|en vivo|live|ac[uú]stico|acoustic|deluxe|single version|radio edit).*$/i, '')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function extractArtistSearchVariants(raw: string): string[] {
    const base = raw.replace(/\s*-\s*Topic$/i, '').trim();
    if (!base) return [];
    const parts = base
      .split(/\s*(?:,|&|\by\b|\bx\b|\bfeat\.?\b|\bft\.?\b|\bwith\b|\bcon\b)\s*/i)
      .map((s) => s.trim())
      .filter((s) => s.length >= 2);
    return Array.from(new Set([parts[0], base, ...parts.slice(1, 3)].filter(Boolean)));
  }

  function pickBestLyricsCandidate(candidates: LrcLibRecord[], targetArtist?: string): LrcLibRecord | undefined {
    if (!Array.isArray(candidates) || candidates.length === 0) return undefined;
    const primaryTarget = targetArtist ? extractArtistSearchVariants(targetArtist)[0] ?? targetArtist : '';
    const normArt = primaryTarget ? normalizeMatchText(primaryTarget) : '';
    const artistMatched = normArt
      ? candidates.filter((c) => {
          const ca = normalizeMatchText(c.artistName ?? '');
          return ca.includes(normArt) || normArt.includes(ca);
        })
      : candidates;
    const pool = artistMatched.length > 0 ? artistMatched : candidates;
    return (
      pool.find((c) => Boolean(c.syncedLyrics)) ??
      candidates.find((c) => Boolean(c.syncedLyrics)) ??
      pool.find((c) => Boolean(c.plainLyrics)) ??
      pool[0]
    );
  }

  async function fetchLyricsOvhFallback(
    trackVariants: string[],
    artistVariants: string[],
  ): Promise<{ plainLyrics: string; matchedArtist: string; matchedTrack: string } | null> {
    for (const art of artistVariants.slice(0, 2)) {
      for (const ttl of trackVariants.slice(0, 2)) {
        try {
          const data = await fetchJson<{ lyrics?: string }>(
            `https://api.lyrics.ovh/v1/${encodeURIComponent(art)}/${encodeURIComponent(ttl)}`,
            undefined,
            3500,
          );
          if (data?.lyrics && data.lyrics.trim().length > 20) {
            return {
              plainLyrics: data.lyrics.replace(/\r\n/g, '\n').trim(),
              matchedArtist: art,
              matchedTrack: ttl,
            };
          }
        } catch {
          // Continue to next variant
        }
      }
    }
    return null;
  }

  app.get('/api/music/lyrics', async (req: Request, res: Response) => {
    const track = typeof req.query.track === 'string' ? req.query.track.trim().slice(0, 120) : '';
    const artist = typeof req.query.artist === 'string' ? req.query.artist.trim().slice(0, 120) : '';
    const album = typeof req.query.album === 'string' ? req.query.album.trim().slice(0, 120) : '';

    if (!track) {
      res.status(400).json({ error: 'Se requiere el nombre de la canción.' });
      return;
    }

    const cleanTrack = cleanLyricsTrackTitle(track) || track;
    const deAccentedTrack = cleanTrack.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    const trackVariants = Array.from(new Set([cleanTrack, track, deAccentedTrack].filter(Boolean)));
    const artistVariants = extractArtistSearchVariants(artist);
    const primaryArtist = artistVariants[0] || '';

    const cacheKey = `${normalizeCatalogText(primaryArtist)}::${normalizeCatalogText(cleanTrack)}`;
    const cached = lyricsCache.get(cacheKey);
    if (cached && cached.found) {
      res.json(cached);
      return;
    }

    try {
      const searchParams = new URLSearchParams({ track_name: track });
      if (artist) searchParams.set('artist_name', artist);
      if (album && album !== 'Audius Streaming' && album !== 'Mixes de canciones') {
        searchParams.set('album_name', album);
      }

      const candidates = await fetchJson<LrcLibRecord[]>(
        `https://lrclib.net/api/search?${searchParams.toString()}`,
      ).catch(() => []);
      let match = pickBestLyricsCandidate(candidates, artist);

      if ((!match || !match.syncedLyrics) && (cleanTrack !== track || (primaryArtist && primaryArtist !== artist))) {
        const cleanParams = new URLSearchParams({ track_name: cleanTrack });
        if (primaryArtist) cleanParams.set('artist_name', primaryArtist);
        const cleanCandidates = await fetchJson<LrcLibRecord[]>(
          `https://lrclib.net/api/search?${cleanParams.toString()}`,
        ).catch(() => []);
        const cleanMatch = pickBestLyricsCandidate(cleanCandidates, primaryArtist || artist);
        if (cleanMatch && (!match || (!match.syncedLyrics && cleanMatch.syncedLyrics))) {
          match = cleanMatch;
        }
      }

      if ((!match || !match.syncedLyrics) && artistVariants.length > 0) {
        const broad = await fetchJson<LrcLibRecord[]>(
          `https://lrclib.net/api/search?q=${encodeURIComponent(`${cleanTrack} ${primaryArtist || artist}`)}`,
        ).catch(() => []);
        const broadMatch = pickBestLyricsCandidate(broad, primaryArtist || artist);
        if (broadMatch && (!match || (!match.syncedLyrics && broadMatch.syncedLyrics))) {
          match = broadMatch;
        }
      }

      // Direct exact lookup on lrclib /api/get if search didn't yield synced lyrics
      if ((!match || (!match.syncedLyrics && !match.plainLyrics)) && primaryArtist) {
        const directGet = await fetchJson<LrcLibRecord>(
          `https://lrclib.net/api/get?artist_name=${encodeURIComponent(primaryArtist)}&track_name=${encodeURIComponent(cleanTrack)}`,
        ).catch(() => null);
        if (directGet && (directGet.syncedLyrics || directGet.plainLyrics || directGet.instrumental)) {
          match = directGet;
        }
      }

      if (!match) {
        const titleOnly = await fetchJson<LrcLibRecord[]>(
          `https://lrclib.net/api/search?q=${encodeURIComponent(cleanTrack)}`,
        ).catch(() => []);
        match = pickBestLyricsCandidate(titleOnly, primaryArtist || artist);
      }

      if (!match || (!match.syncedLyrics && !match.plainLyrics && !match.instrumental)) {
        const ovh = await fetchLyricsOvhFallback(trackVariants, artistVariants);
        if (ovh) {
          const ovhPayload = {
            found: true,
            instrumental: false,
            syncedLyrics: null,
            plainLyrics: ovh.plainLyrics,
            matchedTrack: ovh.matchedTrack,
            matchedArtist: ovh.matchedArtist,
            source: 'Lyrics.ovh',
          };
          if (lyricsCache.size > 800) {
            const first = lyricsCache.keys().next().value;
            if (first) lyricsCache.delete(first);
          }
          lyricsCache.set(cacheKey, ovhPayload);
          res.json(ovhPayload);
          return;
        }

        res.json({
          found: false,
          instrumental: false,
          syncedLyrics: null,
          plainLyrics: null,
          source: 'LRCLIB',
        });
        return;
      }

      const payload = {
        found: true,
        instrumental: Boolean(match.instrumental),
        syncedLyrics: match.syncedLyrics ?? null,
        plainLyrics: match.plainLyrics ?? null,
        matchedTrack: match.trackName ?? track,
        matchedArtist: match.artistName ?? artist,
        source: 'LRCLIB',
      };
      if (lyricsCache.size > 800) {
        const first = lyricsCache.keys().next().value;
        if (first) lyricsCache.delete(first);
      }
      lyricsCache.set(cacheKey, payload);
      res.json(payload);
    } catch {
      res.status(502).json({
        found: false,
        instrumental: false,
        syncedLyrics: null,
        plainLyrics: null,
        error: 'No se pudo consultar el servicio de letras.',
      });
    }
  });

  let apkStatusCache: {
    checkedAt: number;
    available: boolean;
    downloadUrl: string;
    version: string;
    sizeBytes: number | null;
    releasesPageUrl: string;
    actionsPageUrl: string;
    desktopAvailable?: boolean;
    desktopWindowsUrl?: string;
    desktopPortableUrl?: string;
    desktopLinuxUrl?: string;
    releaseNotes?: string;
    publishedAt?: string | null;
  } | null = null;

  app.get('/api/releases/apk-status', async (req: Request, res: Response) => {
    const repoSlug = 'josemanueldob-bit/MeloDix0.5';
    const fallbackUrl = `https://github.com/${repoSlug}/releases/latest/download/MeloDix.apk`;
    const fallbackWinUrl = `https://github.com/${repoSlug}/releases/latest/download/MeloDix-Windows-Setup.exe`;
    const fallbackWinPortableUrl = `https://github.com/${repoSlug}/releases/latest/download/MeloDix-Windows-Portable.exe`;
    const fallbackLinuxUrl = `https://github.com/${repoSlug}/releases/latest/download/MeloDix-Linux.AppImage`;
    const releasesPageUrl = `https://github.com/${repoSlug}/releases`;
    const actionsPageUrl = `https://github.com/${repoSlug}/actions`;
    const forceFresh = req.query.fresh === '1';

    if (!forceFresh && apkStatusCache && Date.now() - apkStatusCache.checkedAt < 120_000) {
      res.json(apkStatusCache);
      return;
    }

    try {
      const ghRes = await fetch(`https://api.github.com/repos/${repoSlug}/releases/latest`, {
        headers: {
          'User-Agent': USER_AGENT,
          Accept: 'application/vnd.github+json',
        },
        signal: AbortSignal.timeout(4500),
      });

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
        const apkAsset = assets.find((a) => (a.name ?? '').toLowerCase().endsWith('.apk'));
        const winSetupAsset = assets.find((a) =>
          (a.name ?? '').toLowerCase().includes('setup') && (a.name ?? '').toLowerCase().endsWith('.exe'),
        );
        const winPortableAsset = assets.find((a) =>
          (a.name ?? '').toLowerCase().includes('portable') && (a.name ?? '').toLowerCase().endsWith('.exe'),
        );
        const linuxAsset = assets.find((a) => (a.name ?? '').toLowerCase().endsWith('.appimage'));

        if (
          release.tag_name ||
          apkAsset?.browser_download_url ||
          winSetupAsset?.browser_download_url ||
          linuxAsset?.browser_download_url
        ) {
          apkStatusCache = {
            checkedAt: Date.now(),
            available: Boolean(apkAsset?.browser_download_url),
            downloadUrl: apkAsset?.browser_download_url || fallbackUrl,
            version: release.tag_name || 'v1.3',
            sizeBytes: typeof apkAsset?.size === 'number' ? apkAsset.size : null,
            releasesPageUrl: release.html_url || releasesPageUrl,
            actionsPageUrl,
            desktopAvailable: Boolean(
              winSetupAsset?.browser_download_url || winPortableAsset?.browser_download_url || linuxAsset?.browser_download_url,
            ),
            desktopWindowsUrl: winSetupAsset?.browser_download_url || fallbackWinUrl,
            desktopPortableUrl: winPortableAsset?.browser_download_url || fallbackWinPortableUrl,
            desktopLinuxUrl: linuxAsset?.browser_download_url || fallbackLinuxUrl,
            releaseNotes: typeof release.body === 'string' ? release.body.trim().slice(0, 2000) : '',
            publishedAt: release.published_at || null,
          };
          res.json(apkStatusCache);
          return;
        }
      }
    } catch {
      // Fallback to status = unavailable below
    }

    apkStatusCache = {
      checkedAt: Date.now(),
      available: false,
      downloadUrl: fallbackUrl,
      version: 'v1.3',
      sizeBytes: null,
      releasesPageUrl,
      actionsPageUrl,
      desktopAvailable: false,
      desktopWindowsUrl: fallbackWinUrl,
      desktopPortableUrl: fallbackWinPortableUrl,
      desktopLinuxUrl: fallbackLinuxUrl,
      releaseNotes: '',
      publishedAt: null,
    };
    res.json(apkStatusCache);
  });

  const portalCandidates = [
    path.resolve(APP_ROOT, 'public/descargas.html'),
    path.resolve(APP_ROOT, 'dist/descargas.html'),
  ];
  const servePortalPage = (_req: Request, res: Response) => {
    const target = portalCandidates.find((p) => fs.existsSync(p));
    if (target) {
      res.sendFile(target);
      return;
    }
    res.redirect('/');
  };
  app.get('/web', servePortalPage);
  app.get('/descargas', servePortalPage);

  const httpServer = http.createServer(app);

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const hmrDisabled = process.env.DISABLE_HMR === 'true';
    const vite = await createViteServer({
      server: hmrDisabled
        ? { middlewareMode: true, hmr: false, ws: false }
        : { middlewareMode: true, hmr: { server: httpServer } },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(APP_ROOT, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      const indexFile = path.join(distPath, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build not found');
      }
    });
  }

  return await new Promise<{ port: number; server: http.Server }>((resolve, reject) => {
    httpServer.once('error', reject);
    httpServer.listen(PORT, HOST, () => {
      httpServer.off('error', reject);
      const addr = httpServer.address() as AddressInfo | null;
      const boundPort = addr?.port ?? PORT;
      console.log(`MeloDix server listening on http://localhost:${boundPort}`);
      resolve({ port: boundPort, server: httpServer });
    });
  });
}

if (process.env.MELODIX_ELECTRON !== '1') {
  void startServer();
}
