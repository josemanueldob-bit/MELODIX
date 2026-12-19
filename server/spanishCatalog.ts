/*
 * SPDX-License-Identifier: GPL-3.0-or-later
 * Copyright (C) 2026 Colaboradores de MeloDix
 */

import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DATA_ROOT = process.env.MELODIX_APP_ROOT
  ? path.resolve(process.env.MELODIX_APP_ROOT)
  : path.resolve(__dirname, '..');
const CATALOG_PATH = path.resolve(DATA_ROOT, 'data/spanish-catalog.json');

export interface CatalogTrackRecord {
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

export interface CatalogReleaseRecord {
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

export interface CatalogArtistRecord {
  slug: string;
  name: string;
  category: 'Urbano y Rap' | 'Pop' | 'Rock' | 'Flamenco';
  featured: boolean;
  avatarUrl: string;
  itunesArtistId: number | null;
  deezerArtistId: number | null;
  releaseCount: number;
  uniqueTrackCount: number;
  releases: CatalogReleaseRecord[];
}

export interface CatalogFilePayload {
  version: number;
  generatedAt: string;
  artistCount: number;
  totalReleases: number;
  totalUniqueTracks: number;
  artists: CatalogArtistRecord[];
}

const ALIAS_TO_SLUG: Record<string, string> = {
  cruzzi: 'cruz-cafune',
  'cruz cafune': 'cruz-cafune',
  'andy & lucas': 'andy-y-lucas',
  'andy y lucas': 'andy-y-lucas',
  'natos & waor': 'natos-y-waor',
  'ayax & prok': 'ayax-y-prok',
  'fito & fitipaldis': 'fito-y-fitipaldis',
  'kidd keo': 'kidd-keo',
  'la pantera': 'la-pantera',
  'jc reyes': 'jc-reyes',
  'rels b': 'rels-b',
  'beny jr': 'beny-jr',
  'c tangana': 'c-tangana',
  'delaoossa': 'delaossa',
  'kase o': 'kase-o',
  'extremoduro': 'extremoduro',
  'el canto del loco': 'el-canto-del-loco',
  'la oreja de van gogh': 'la-oreja-de-van-gogh',
  'estopa': 'estopa',
};

export function normalizeCatalogText(input: string): string {
  return String(input || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function normTrackKey(title: string): string {
  return String(title || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\((feat\.?|ft\.?|con|with)\s+[^)]+\)/gi, '')
    .replace(/\[(explicit|clean|remastered.*?)\]/gi, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function normAlbumKey(title: string): string {
  return String(title || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s*-\s*(single|ep)$/i, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

class SpanishCatalogStore {
  private loaded = false;
  private payload: CatalogFilePayload | null = null;
  private bySlug = new Map<string, CatalogArtistRecord>();
  private byNormName = new Map<string, CatalogArtistRecord>();
  private releaseLookup = new Map<string, { artist: CatalogArtistRecord; release: CatalogReleaseRecord }>();

  private loadIfNeeded(): void {
    if (this.loaded) return;
    this.loaded = true;
    try {
      if (!fs.existsSync(CATALOG_PATH)) return;
      const raw = fs.readFileSync(CATALOG_PATH, 'utf8');
      const parsed = JSON.parse(raw) as CatalogFilePayload;
      if (!parsed || !Array.isArray(parsed.artists)) return;
      this.indexPayload(parsed);
    } catch (err) {
      console.error('Error loading spanish-catalog.json:', err);
    }
  }

  private indexPayload(parsed: CatalogFilePayload): void {
    // Strictly exclude Morad as an independent artist while keeping his collaborator credits intact
    const filteredArtists = parsed.artists.filter(
      (a) => a.slug !== 'morad' && normalizeCatalogText(a.name) !== 'morad',
    );
    this.payload = {
      ...parsed,
      artistCount: filteredArtists.length,
      artists: filteredArtists,
    };
    this.bySlug.clear();
    this.byNormName.clear();
    this.releaseLookup.clear();

    for (const artist of filteredArtists) {
      this.bySlug.set(artist.slug, artist);
      this.byNormName.set(normalizeCatalogText(artist.name), artist);
      for (const rel of artist.releases) {
        this.releaseLookup.set(rel.id, { artist, release: rel });
      }
    }
  }

  public getOverview(category?: string, query?: string) {
    this.loadIfNeeded();
    if (!this.payload) {
      return {
        generatedAt: '',
        artistCount: 0,
        totalReleases: 0,
        totalUniqueTracks: 0,
        artists: [],
      };
    }

    const normQ = query ? normalizeCatalogText(query) : '';
    const list = this.payload.artists
      .filter((a) => {
        if (category && category !== 'Todas' && category !== 'Todos') {
          if (category === 'Destacados') {
            if (!a.featured) return false;
          } else if (a.category !== category) {
            return false;
          }
        }
        if (normQ) {
          return normalizeCatalogText(a.name).includes(normQ) || a.slug.includes(normQ);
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

    return {
      generatedAt: this.payload.generatedAt,
      artistCount: this.payload.artistCount,
      totalReleases: this.payload.totalReleases,
      totalUniqueTracks: this.payload.totalUniqueTracks,
      artists: list,
    };
  }

  public findArtist(idOrName: string): CatalogArtistRecord | null {
    this.loadIfNeeded();
    if (!idOrName) return null;
    const trimmed = idOrName.trim();
    if (trimmed.startsWith('es-cat-')) {
      return this.bySlug.get(trimmed.slice(7)) ?? null;
    }
    if (this.bySlug.has(trimmed)) {
      return this.bySlug.get(trimmed) ?? null;
    }
    const norm = normalizeCatalogText(trimmed);
    if (!norm || norm === 'morad') return null;

    if (this.byNormName.has(norm)) {
      return this.byNormName.get(norm) ?? null;
    }
    const aliasSlug = ALIAS_TO_SLUG[norm];
    if (aliasSlug && this.bySlug.has(aliasSlug)) {
      return this.bySlug.get(aliasSlug) ?? null;
    }
    return null;
  }

  public findRelease(releaseId: string, title?: string, artistName?: string) {
    this.loadIfNeeded();
    if (releaseId && this.releaseLookup.has(releaseId)) {
      return this.releaseLookup.get(releaseId) ?? null;
    }
    if (title) {
      const targetTitle = normAlbumKey(title);
      const artist = artistName ? this.findArtist(artistName) : null;
      const pool = artist ? [artist] : this.payload?.artists ?? [];
      for (const a of pool) {
        const found = a.releases.find((r) => normAlbumKey(r.title) === targetTitle);
        if (found) return { artist: a, release: found };
      }
    }
    return null;
  }

  public searchSongs(query: string, limit = 16) {
    this.loadIfNeeded();
    if (!this.payload) return { matchedArtist: null as CatalogArtistRecord | null, tracks: [] as Array<{ artist: CatalogArtistRecord; track: CatalogTrackRecord }> };

    const normQ = normalizeCatalogText(query);
    if (!normQ) return { matchedArtist: null, tracks: [] };
    const compactQ = normQ.replace(/\s+/g, '');

    let matchedArtist: CatalogArtistRecord | null = null;
    if (normQ !== 'morad') {
      matchedArtist = this.findArtist(query);
      if (!matchedArtist) {
        matchedArtist =
          this.payload.artists.find((a) => {
            const an = normalizeCatalogText(a.name);
            const ac = an.replace(/\s+/g, '');
            return (
              an.includes(normQ) ||
              (compactQ.length >= 3 && ac.includes(compactQ)) ||
              (normQ.length >= 4 && normQ.includes(an))
            );
          }) ?? null;
      }
    }

    const matches: Array<{ artist: CatalogArtistRecord; track: CatalogTrackRecord; score: number }> = [];
    const seenCanonical = new Set<string>();

    for (const artist of this.payload.artists) {
      const artistNorm = normalizeCatalogText(artist.name);
      const artistCompact = artistNorm.replace(/\s+/g, '');
      const artistMatches =
        artistNorm.includes(normQ) || (compactQ.length >= 3 && artistCompact.includes(compactQ));

      for (const rel of artist.releases) {
        for (const tr of rel.tracks) {
          if (seenCanonical.has(tr.canonicalId)) continue;
          const titleNorm = normalizeCatalogText(tr.title);
          const titleCompact = titleNorm.replace(/\s+/g, '');
          const albumNorm = normalizeCatalogText(tr.album);
          const collabNorm = tr.collaborators.map(normalizeCatalogText).join(' ');

          let score = 0;
          if (titleNorm === normQ || (compactQ.length >= 3 && titleCompact === compactQ)) score = 100;
          else if (titleNorm.startsWith(normQ) || (compactQ.length >= 3 && titleCompact.startsWith(compactQ))) score = 80;
          else if (titleNorm.includes(normQ) || (compactQ.length >= 4 && titleCompact.includes(compactQ))) score = 60;
          else if (artistMatches && rel.releaseType !== 'Single') score = 45;
          else if (artistMatches) score = 35;
          else if (albumNorm.includes(normQ)) score = 30;
          else if (collabNorm.includes(normQ)) score = 25;

          if (score > 0) {
            seenCanonical.add(tr.canonicalId);
            matches.push({ artist, track: tr, score: score + (tr.year - 2000) * 0.05 });
          }
        }
      }
    }

    matches.sort((a, b) => b.score - a.score);
    return {
      matchedArtist,
      tracks: matches.slice(0, limit).map(({ artist, track }) => ({ artist, track })),
    };
  }

  public async syncNewReleasesForArtist(slugOrName: string): Promise<{ addedReleases: number; artist: CatalogArtistRecord | null }> {
    this.loadIfNeeded();
    const artist = this.findArtist(slugOrName);
    if (!artist || !this.payload) {
      return { addedReleases: 0, artist: null };
    }

    const existingKeys = new Set(
      artist.releases.map(
        (r) => `${normAlbumKey(r.title)}::${r.releaseType === 'Single' ? 'single' : 'album'}`,
      ),
    );
    let added = 0;

    if (artist.itunesArtistId) {
      try {
        const alRes = await fetch(
          `https://itunes.apple.com/lookup?id=${artist.itunesArtistId}&entity=album&country=ES&limit=35`,
          { headers: { 'User-Agent': 'MeloDixCatalogSync/1.0' }, signal: AbortSignal.timeout(8000) },
        );
        if (alRes.ok) {
          const alJson = (await alRes.json()) as {
            results?: Array<{
              wrapperType?: string;
              collectionId?: number;
              collectionName?: string;
              collectionType?: string;
              artistName?: string;
              releaseDate?: string;
              primaryGenreName?: string;
              artworkUrl100?: string;
              trackCount?: number;
            }>;
          };
          const newCols = (alJson.results ?? []).filter((col) => {
            if (col.wrapperType !== 'collection' || !col.collectionId || !col.collectionName) return false;
            const cleanTitle = col.collectionName.replace(/\s*-\s*(Single|EP)$/i, '').trim();
            const isSingle =
              col.collectionName.toLowerCase().endsWith(' - single') ||
              (col.trackCount ?? 10) <= 2;
            const key = `${normAlbumKey(cleanTitle)}::${isSingle ? 'single' : 'album'}`;
            return !existingKeys.has(key);
          });

          if (newCols.length > 0) {
            const ids = newCols.slice(0, 8).map((c) => c.collectionId).join(',');
            const trRes = await fetch(
              `https://itunes.apple.com/lookup?id=${ids}&entity=song&country=ES&limit=200`,
              { headers: { 'User-Agent': 'MeloDixCatalogSync/1.0' }, signal: AbortSignal.timeout(8000) },
            );
            if (trRes.ok) {
              const trJson = (await trRes.json()) as {
                results?: Array<{
                  wrapperType?: string;
                  collectionId?: number;
                  trackId?: number;
                  trackName?: string;
                  artistName?: string;
                  trackNumber?: number;
                  trackTimeMillis?: number;
                  releaseDate?: string;
                  primaryGenreName?: string;
                  artworkUrl100?: string;
                }>;
              };
              const byCol = new Map<number, typeof trJson.results>();
              for (const row of trJson.results ?? []) {
                if (row.wrapperType !== 'track' || !row.collectionId || !row.trackName) continue;
                const list = byCol.get(row.collectionId) ?? [];
                list.push(row);
                byCol.set(row.collectionId, list);
              }

              for (const col of newCols.slice(0, 8)) {
                const tracksRaw = byCol.get(col.collectionId!) ?? [];
                if (tracksRaw.length === 0) continue;
                const cleanTitle = (col.collectionName || '').replace(/\s*-\s*(Single|EP)$/i, '').trim();
                const releaseType: 'Álbum' | 'EP' | 'Single' =
                  col.collectionName?.toLowerCase().endsWith(' - single') || tracksRaw.length <= 2
                    ? 'Single'
                    : col.collectionName?.toLowerCase().endsWith(' - ep') || tracksRaw.length <= 6
                      ? 'EP'
                      : 'Álbum';
                const releaseDate = (col.releaseDate || '').slice(0, 10);
                const year = /^\d{4}/.test(releaseDate) ? Number(releaseDate.slice(0, 4)) : new Date().getFullYear();
                const coverUrl = col.artworkUrl100?.replace('100x100bb', '600x600bb');

                const tracks: CatalogTrackRecord[] = tracksRaw.map((t, idx) => ({
                  id: `it-${t.trackId}`,
                  canonicalId: `es-${artist.slug}-${normTrackKey(t.trackName!).replace(/\s+/g, '-')}`,
                  trackNumber: t.trackNumber || idx + 1,
                  title: t.trackName!.trim(),
                  artist: artist.name,
                  collaborators: [],
                  album: cleanTitle,
                  releaseId: `cat-it-${col.collectionId}`,
                  releaseType,
                  releaseDate: (t.releaseDate || releaseDate).slice(0, 10),
                  year,
                  durationSec: Math.max(60, Math.round((t.trackTimeMillis || 180000) / 1000)),
                  genre: t.primaryGenreName || col.primaryGenreName || artist.category,
                  coverUrl: t.artworkUrl100?.replace('100x100bb', '600x600bb') || coverUrl,
                }));

                const key = `${normAlbumKey(cleanTitle)}::${releaseType === 'Single' ? 'single' : 'album'}`;
                if (!existingKeys.has(key)) {
                  existingKeys.add(key);
                  artist.releases.unshift({
                    id: `cat-it-${col.collectionId}`,
                    title: cleanTitle,
                    releaseType,
                    releaseDate,
                    year,
                    genre: col.primaryGenreName || artist.category,
                    coverUrl,
                    trackCount: tracks.length,
                    tracks,
                  });
                  added += 1;
                }
              }
            }
          }
        }
      } catch {
        // Keep existing catalog safely on transient network errors
      }
    }

    if (artist.deezerArtistId) {
      try {
        const dzRes = await fetch(
          `https://api.deezer.com/artist/${artist.deezerArtistId}/albums?limit=40`,
          { headers: { 'User-Agent': 'MeloDixCatalogSync/1.0' }, signal: AbortSignal.timeout(8000) },
        );
        if (dzRes.ok) {
          const dzJson = (await dzRes.json()) as {
            data?: Array<{
              id?: number;
              title?: string;
              record_type?: string;
              release_date?: string;
              nb_tracks?: number;
              cover_xl?: string;
              cover_big?: string;
            }>;
          };
          const missingDz = (dzJson.data ?? []).filter((a) => {
            if (!a.id || !a.title) return false;
            const cleanTitle = a.title.replace(/\s*-\s*(Single|EP)$/i, '').trim();
            const isSingle =
              a.record_type === 'single' ||
              a.title.toLowerCase().endsWith(' - single') ||
              (a.nb_tracks ?? 10) <= 2;
            const key = `${normAlbumKey(cleanTitle)}::${isSingle ? 'single' : 'album'}`;
            return !existingKeys.has(key);
          });

          for (const alb of missingDz.slice(0, 6)) {
            const fullRes = await fetch(`https://api.deezer.com/album/${alb.id}`, {
              headers: { 'User-Agent': 'MeloDixCatalogSync/1.0' },
              signal: AbortSignal.timeout(8000),
            });
            if (!fullRes.ok) continue;
            const full = (await fullRes.json()) as {
              id?: number;
              title?: string;
              record_type?: string;
              release_date?: string;
              cover_xl?: string;
              cover_big?: string;
              genres?: { data?: Array<{ name?: string }> };
              tracks?: {
                data?: Array<{
                  id?: number;
                  title?: string;
                  duration?: number;
                  track_position?: number;
                }>;
              };
            };
            const rawTracks = full.tracks?.data ?? [];
            if (rawTracks.length === 0) continue;

            const cleanTitle = (full.title || alb.title || '').replace(/\s*-\s*(Single|EP)$/i, '').trim();
            const rtRaw = (full.record_type || alb.record_type || '').toLowerCase();
            const releaseType: 'Álbum' | 'EP' | 'Single' =
              rtRaw === 'single' || rawTracks.length <= 2
                ? 'Single'
                : rtRaw === 'ep' || (rawTracks.length >= 3 && rawTracks.length <= 6)
                  ? 'EP'
                  : 'Álbum';
            const releaseDate = (full.release_date || alb.release_date || '').slice(0, 10);
            const year = /^\d{4}/.test(releaseDate) ? Number(releaseDate.slice(0, 4)) : new Date().getFullYear();
            const coverUrl = full.cover_xl || full.cover_big || alb.cover_xl || alb.cover_big;
            const genre = full.genres?.data?.[0]?.name || artist.category;

            const tracks: CatalogTrackRecord[] = rawTracks.map((t, idx) => ({
              id: `dz-${t.id}`,
              canonicalId: `es-${artist.slug}-${normTrackKey(t.title || '').replace(/\s+/g, '-')}`,
              trackNumber: t.track_position || idx + 1,
              title: String(t.title || '').trim(),
              artist: artist.name,
              collaborators: [],
              album: cleanTitle,
              releaseId: `cat-dz-${full.id ?? alb.id}`,
              releaseType,
              releaseDate,
              year,
              durationSec: Math.max(60, Math.round(t.duration || 180)),
              genre,
              coverUrl,
            }));

            const key = `${normAlbumKey(cleanTitle)}::${releaseType === 'Single' ? 'single' : 'album'}`;
            if (!existingKeys.has(key)) {
              existingKeys.add(key);
              artist.releases.unshift({
                id: `cat-dz-${full.id ?? alb.id}`,
                title: cleanTitle,
                releaseType,
                releaseDate,
                year,
                genre,
                coverUrl,
                trackCount: tracks.length,
                tracks,
              });
              added += 1;
            }
          }
        }
      } catch {
        // Keep existing catalog safely on transient network errors
      }
    }

    if (added > 0) {
      artist.releases.sort((a, b) =>
        (b.releaseDate || String(b.year)).localeCompare(a.releaseDate || String(a.year)),
      );
      const uniqueIds = new Set<string>();
      for (const r of artist.releases) {
        for (const t of r.tracks) uniqueIds.add(t.canonicalId);
      }
      artist.releaseCount = artist.releases.length;
      artist.uniqueTrackCount = uniqueIds.size;
      this.payload.totalReleases = this.payload.artists.reduce((s, a) => s + a.releaseCount, 0);
      this.payload.totalUniqueTracks = this.payload.artists.reduce((s, a) => s + a.uniqueTrackCount, 0);
      this.payload.generatedAt = new Date().toISOString();
      this.indexPayload(this.payload);
      try {
        await fsp.writeFile(CATALOG_PATH, JSON.stringify(this.payload), 'utf8');
      } catch {
        // Non-fatal if read-only
      }
    }

    return { addedReleases: added, artist };
  }
}

export const spanishCatalogStore = new SpanishCatalogStore();
