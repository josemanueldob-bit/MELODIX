/*
 * SPDX-License-Identifier: GPL-3.0-or-later
 * Copyright (C) 2026 Colaboradores de MeloDix
 */

import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  LATIN_ARTIST_REGISTRY,
  LATIN_COUNTRY_GROUPS,
  LATIN_GENRES_20,
} from '../scripts/latinArtistsList.mjs';
import type { CatalogReleaseRecord, CatalogTrackRecord } from './spanishCatalog.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DATA_ROOT = process.env.MELODIX_APP_ROOT
  ? path.resolve(process.env.MELODIX_APP_ROOT)
  : path.resolve(__dirname, '..');
const LATIN_CATALOG_PATH = path.resolve(DATA_ROOT, 'data/latin-catalog.json');

export interface LatinArtistRegistryEntry {
  slug: string;
  name: string;
  country: string;
  regionGroup?: string;
  primaryGenre: string;
  genres: string[];
  featured: boolean;
  hint: string;
  itunesCountry?: string;
  aliases?: string[];
}

export interface LatinArtistRecord {
  slug: string;
  name: string;
  country: string;
  regionGroup: string;
  primaryGenre: string;
  genres: string[];
  featured: boolean;
  avatarUrl: string;
  itunesArtistId: number | null;
  deezerArtistId: number | null;
  itunesCountry: string;
  hydrated: boolean;
  releaseCount: number;
  uniqueTrackCount: number;
  releases: CatalogReleaseRecord[];
}

export interface LatinCatalogPayload {
  version: number;
  generatedAt: string;
  artists: LatinArtistRecord[];
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function normLatinText(input: string): string {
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

function slugify(str: string): string {
  return normLatinText(str).replace(/\s+/g, '-').slice(0, 60) || 'item';
}

function cleanReleaseTitle(title: string): string {
  return String(title || '')
    .replace(/\s*-\s*(Single|EP)$/i, '')
    .trim();
}

function classifyReleaseType(
  title: string,
  trackCount: number,
  rawType?: string,
): 'Álbum' | 'EP' | 'Single' {
  const lower = String(title || '').toLowerCase();
  const rt = String(rawType || '').toLowerCase();
  if (rt === 'single' || lower.endsWith(' - single') || trackCount <= 2) return 'Single';
  if (
    rt === 'ep' ||
    lower.endsWith(' - ep') ||
    (trackCount >= 3 && trackCount <= 6 && !lower.includes('lp') && !lower.includes('vol'))
  ) {
    return 'EP';
  }
  return 'Álbum';
}

function isNoiseRelease(
  title: string,
  artistName: string,
  primaryArtist: string,
  aliases: string[] = [],
): boolean {
  const t = normLatinText(title);
  if (!t) return true;
  if (
    /\b(karaoke|tribute|instrumental version|made famous|lullaby|8 bit|ringtone|tributo|piano tribute|cover house)\b/.test(
      t,
    )
  ) {
    return true;
  }
  const a = normLatinText(artistName);
  if (a === 'various artists' || a === 'varios artistas') return true;
  const accepted = [primaryArtist, ...aliases].filter(Boolean).map((n) => normLatinText(n));
  if (a && accepted.length > 0) {
    const matchesAny = accepted.some((cand) => a.includes(cand) || cand.includes(a));
    if (!matchesAny) return true;
  }
  return false;
}

function extractCollaborators(
  artistField: string | undefined,
  trackTitle: string | undefined,
  primaryArtistName: string,
  aliases: string[] = [],
): string[] {
  const blockedNorms = new Set([primaryArtistName, ...aliases].map((s) => normLatinText(s)));
  const primaryNorm = normLatinText(primaryArtistName);
  const found = new Map<string, string>();

  const addCandidate = (raw: string) => {
    const cleaned = raw.replace(/^[\s,&]+|[\s,&]+$/g, '').trim();
    if (!cleaned || cleaned.length < 2) return;
    const n = normLatinText(cleaned);
    if (!n || blockedNorms.has(n) || n === 'various artists' || n === 'varios artistas') return;
    if (primaryNorm.includes(n) && n.length > 3 && primaryNorm.length - n.length < 4) return;
    if (!found.has(n)) found.set(n, cleaned);
  };

  if (artistField) {
    let sanitizedField = artistField;
    for (const candidate of [primaryArtistName, ...aliases]) {
      if (candidate.includes('&')) {
        sanitizedField = sanitizedField.replace(
          new RegExp(candidate.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi'),
          primaryArtistName,
        );
      }
    }
    const parts = sanitizedField
      .replace(/\s+(feat\.?|ft\.?|with|con|x)\s+/gi, ',')
      .split(/\s*[,&/]\s*/);
    for (const p of parts) addCandidate(p);
  }

  const featMatches = String(trackTitle || '').matchAll(
    /(?:\(|\[|\s)(?:feat\.?|ft\.?|con|with)\s+([^)\]]+)/gi,
  );
  for (const m of featMatches) {
    const inner = m[1] || '';
    for (const p of inner.split(/\s*[,&/]\s*/)) addCandidate(p);
  }

  return Array.from(found.values());
}

async function fetchJsonSafe(url: string, retries = 2): Promise<unknown> {
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    try {
      const res = await fetch(url, {
        headers: {
          'User-Agent': 'MeloDixLatinCatalog/1.0',
          Accept: 'application/json',
        },
        signal: AbortSignal.timeout(9000),
      });
      if (res.status === 429 || res.status === 403 || res.status >= 500) {
        await sleep(350 * (attempt + 1));
        continue;
      }
      if (!res.ok) return null;
      const data = (await res.json()) as { error?: { code?: number } };
      if (data?.error?.code === 4) {
        await sleep(600 * (attempt + 1));
        continue;
      }
      return data;
    } catch {
      await sleep(250 * (attempt + 1));
    }
  }
  return null;
}

function getArtistMatchTerms(entry: LatinArtistRegistryEntry): string[] {
  return [entry.name, ...(entry.aliases ?? [])].map((n) => normLatinText(n)).filter(Boolean);
}

async function resolveItunesArtist(
  entry: LatinArtistRegistryEntry,
): Promise<{ artistId: number; country: string } | null> {
  const countries = Array.from(new Set([entry.itunesCountry || 'US', 'US', 'MX', 'ES']));
  const targetNames = getArtistMatchTerms(entry);

  for (const country of countries.slice(0, 2)) {
    const songRes = (await fetchJsonSafe(
      `https://itunes.apple.com/search?term=${encodeURIComponent(`${entry.name} ${entry.hint}`)}&entity=song&country=${country}&limit=12`,
    )) as { results?: Array<{ artistId?: number; artistName?: string }> } | null;

    const songs = songRes?.results ?? [];
    const exactSong = songs.find((s) => {
      const n = normLatinText(s.artistName ?? '');
      return targetNames.some((t) => n === t || n.startsWith(`${t} `) || n.includes(t));
    });
    if (exactSong?.artistId) {
      return { artistId: exactSong.artistId, country };
    }

    const artRes = (await fetchJsonSafe(
      `https://itunes.apple.com/search?term=${encodeURIComponent(entry.name)}&entity=musicArtist&country=${country}&limit=8`,
    )) as { results?: Array<{ artistId?: number; artistName?: string }> } | null;
    const arts = artRes?.results ?? [];
    const exactArt =
      arts.find((a) => targetNames.includes(normLatinText(a.artistName ?? ''))) ?? arts[0];
    if (exactArt?.artistId) {
      return { artistId: exactArt.artistId, country };
    }
  }
  return null;
}

async function resolveDeezerArtist(
  entry: LatinArtistRegistryEntry,
): Promise<{ artistId: number; name: string; avatarUrl: string } | null> {
  const targetNames = getArtistMatchTerms(entry);

  const trackRes = (await fetchJsonSafe(
    `https://api.deezer.com/search/track?q=${encodeURIComponent(`${entry.name} ${entry.hint}`)}&limit=10`,
  )) as {
    data?: Array<{
      artist?: {
        id?: number;
        name?: string;
        picture_xl?: string;
        picture_big?: string;
        picture_medium?: string;
      };
    }>;
  } | null;

  const matchedTrack = (trackRes?.data ?? []).find((t) => {
    const an = normLatinText(t.artist?.name ?? '');
    return targetNames.some((tn) => an === tn || an.includes(tn) || tn.includes(an));
  });
  if (matchedTrack?.artist?.id) {
    return {
      artistId: matchedTrack.artist.id,
      name: matchedTrack.artist.name || entry.name,
      avatarUrl:
        matchedTrack.artist.picture_xl ||
        matchedTrack.artist.picture_big ||
        matchedTrack.artist.picture_medium ||
        '',
    };
  }

  const artRes = (await fetchJsonSafe(
    `https://api.deezer.com/search/artist?q=${encodeURIComponent(entry.name)}&limit=8`,
  )) as {
    data?: Array<{
      id?: number;
      name?: string;
      picture_xl?: string;
      picture_big?: string;
      picture_medium?: string;
    }>;
  } | null;
  const exactArt =
    (artRes?.data ?? []).find((a) => targetNames.includes(normLatinText(a.name ?? ''))) ??
    artRes?.data?.[0];
  if (exactArt?.id) {
    return {
      artistId: exactArt.id,
      name: exactArt.name || entry.name,
      avatarUrl: exactArt.picture_xl || exactArt.picture_big || exactArt.picture_medium || '',
    };
  }

  return null;
}

export async function fetchFullLatinArtistDiscography(
  entry: LatinArtistRegistryEntry,
  options?: { maxDeezerDetails?: number },
): Promise<LatinArtistRecord> {
  const [itResolved, dzResolved] = await Promise.all([
    resolveItunesArtist(entry),
    resolveDeezerArtist(entry),
  ]);

  let artistAvatar = dzResolved?.avatarUrl || '';
  const releasesMap = new Map<string, CatalogReleaseRecord>();
  const aliases = entry.aliases ?? [];
  const countryCode = itResolved?.country || entry.itunesCountry || 'US';

  // 1. iTunes full lookup (albums + EPs + singles with collaborator metadata preserved)
  if (itResolved?.artistId) {
    const alRes = (await fetchJsonSafe(
      `https://itunes.apple.com/lookup?id=${itResolved.artistId}&entity=album&country=${countryCode}&limit=160`,
    )) as {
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
    } | null;

    const rawAlbums = (alRes?.results ?? []).filter(
      (r) =>
        r.wrapperType === 'collection' &&
        r.collectionId &&
        r.collectionName &&
        !isNoiseRelease(r.collectionName, r.artistName ?? '', entry.name, aliases),
    );

    const collectionIds = rawAlbums.map((a) => a.collectionId!).filter(Boolean).slice(0, 96);
    const tracksByCol = new Map<
      number,
      Array<{
        wrapperType?: string;
        collectionId?: number;
        trackId?: number;
        trackName?: string;
        artistName?: string;
        discNumber?: number;
        trackNumber?: number;
        trackTimeMillis?: number;
        releaseDate?: string;
        primaryGenreName?: string;
        artworkUrl100?: string;
      }>
    >();

    for (let i = 0; i < collectionIds.length; i += 8) {
      const batchIds = collectionIds.slice(i, i + 8).join(',');
      const lookup = (await fetchJsonSafe(
        `https://itunes.apple.com/lookup?id=${batchIds}&entity=song&country=${countryCode}&limit=200`,
      )) as {
        results?: Array<{
          wrapperType?: string;
          collectionId?: number;
          trackId?: number;
          trackName?: string;
          artistName?: string;
          discNumber?: number;
          trackNumber?: number;
          trackTimeMillis?: number;
          releaseDate?: string;
          primaryGenreName?: string;
          artworkUrl100?: string;
        }>;
      } | null;

      for (const row of lookup?.results ?? []) {
        if (row.wrapperType !== 'track' || !row.trackName || !row.collectionId) continue;
        const arr = tracksByCol.get(row.collectionId) ?? [];
        arr.push(row);
        tracksByCol.set(row.collectionId, arr);
      }
      await sleep(60);
    }

    for (const col of rawAlbums) {
      const cleanTitle = cleanReleaseTitle(col.collectionName ?? '');
      const colTracks = tracksByCol.get(col.collectionId!) ?? [];
      if (colTracks.length === 0) continue;

      const releaseDate = (col.releaseDate || '').slice(0, 10) || '';
      const year = /^\d{4}/.test(releaseDate) ? Number(releaseDate.slice(0, 4)) : 2026;
      const coverUrl = col.artworkUrl100
        ? col.artworkUrl100.replace('100x100bb', '600x600bb')
        : undefined;
      const releaseType = classifyReleaseType(
        col.collectionName ?? '',
        colTracks.length,
        col.collectionType,
      );
      const key = `${normAlbumKey(cleanTitle)}::${releaseType === 'Single' ? 'single' : 'album'}`;
      const existing = releasesMap.get(key);
      if (existing && existing.tracks.length >= colTracks.length) continue;

      const seenTrackCanonical = new Set<string>();
      const tracks: CatalogTrackRecord[] = [];
      for (const t of colTracks.sort(
        (a, b) =>
          (a.discNumber || 1) - (b.discNumber || 1) || (a.trackNumber || 0) - (b.trackNumber || 0),
      )) {
        const canonicalId = `lat-${entry.slug}-${slugify(normTrackKey(t.trackName!))}`;
        if (seenTrackCanonical.has(canonicalId)) continue;
        seenTrackCanonical.add(canonicalId);
        const collaborators = extractCollaborators(t.artistName, t.trackName, entry.name, aliases);
        const durSec = Math.round((t.trackTimeMillis || 0) / 1000);
        tracks.push({
          id: `it-${t.trackId}`,
          canonicalId,
          trackNumber: t.trackNumber || tracks.length + 1,
          title: t.trackName!.trim(),
          artist: entry.name,
          collaborators,
          album: cleanTitle,
          releaseId: `lat-it-${col.collectionId}`,
          releaseType,
          releaseDate: (t.releaseDate || releaseDate).slice(0, 10),
          year: year || Number((t.releaseDate || '').slice(0, 4)) || 2026,
          durationSec: durSec > 0 ? durSec : 180,
          genre: entry.primaryGenre,
          coverUrl: t.artworkUrl100
            ? t.artworkUrl100.replace('100x100bb', '600x600bb')
            : coverUrl,
        });
      }

      releasesMap.set(key, {
        id: `lat-it-${col.collectionId}`,
        title: cleanTitle,
        releaseType,
        releaseDate,
        year,
        genre: entry.primaryGenre,
        coverUrl,
        trackCount: tracks.length,
        tracks,
      });

      if (!artistAvatar && coverUrl && releaseType === 'Álbum') {
        artistAvatar = coverUrl;
      }
    }
  }

  // 2. Deezer lookup to fill missing full studio albums, newer EPs/singles (2024-2026), and HD avatars
  if (dzResolved?.artistId) {
    const dzAlbumsRes = (await fetchJsonSafe(
      `https://api.deezer.com/artist/${dzResolved.artistId}/albums?limit=120`,
    )) as {
      data?: Array<{
        id?: number;
        title?: string;
        record_type?: string;
        release_date?: string;
        nb_tracks?: number;
        cover_xl?: string;
        cover_big?: string;
      }>;
    } | null;

    const dzAlbums = (dzAlbumsRes?.data ?? []).filter(
      (a) => a.id && a.title && !isNoiseRelease(a.title, entry.name, entry.name, aliases),
    );

    const seenDzBatch = new Set<string>();
    const toFetch: Array<{
      raw: (typeof dzAlbums)[number];
      cleanTitle: string;
      rType: 'Álbum' | 'EP' | 'Single';
      key: string;
    }> = [];

    for (const a of dzAlbums) {
      const cleanTitle = cleanReleaseTitle(a.title!);
      const rType = classifyReleaseType(a.title!, a.nb_tracks || 10, a.record_type);
      const key = `${normAlbumKey(cleanTitle)}::${rType === 'Single' ? 'single' : 'album'}`;
      if (seenDzBatch.has(key)) continue;
      seenDzBatch.add(key);

      const existing = releasesMap.get(key);
      if (!existing || (a.nb_tracks && a.nb_tracks > existing.tracks.length + 1)) {
        toFetch.push({ raw: a, cleanTitle, rType, key });
      }
    }

    const limitDz = options?.maxDeezerDetails ?? 26;
    for (const item of toFetch.slice(0, limitDz)) {
      await sleep(75);
      const full = (await fetchJsonSafe(`https://api.deezer.com/album/${item.raw.id}`)) as {
        id?: number;
        title?: string;
        record_type?: string;
        release_date?: string;
        cover_xl?: string;
        cover_big?: string;
        cover_medium?: string;
        tracks?: {
          data?: Array<{
            id?: number;
            title?: string;
            duration?: number;
            track_position?: number;
            artist?: { name?: string };
          }>;
        };
      } | null;

      if (!full || !Array.isArray(full.tracks?.data) || full.tracks.data.length === 0) continue;

      const releaseDate = (full.release_date || item.raw.release_date || '').slice(0, 10);
      const year = /^\d{4}/.test(releaseDate) ? Number(releaseDate.slice(0, 4)) : 2026;
      const coverUrl =
        full.cover_xl ||
        full.cover_big ||
        full.cover_medium ||
        item.raw.cover_xl ||
        item.raw.cover_big;
      const releaseType = classifyReleaseType(
        full.title || item.cleanTitle,
        full.tracks.data.length,
        full.record_type || item.raw.record_type,
      );

      const existing = releasesMap.get(item.key);
      const existingTracksByNorm = new Map<string, CatalogTrackRecord>();
      if (existing) {
        for (const tr of existing.tracks) {
          existingTracksByNorm.set(normTrackKey(tr.title), tr);
        }
      }

      const seenTrackCanonical = new Set<string>();
      const tracks: CatalogTrackRecord[] = [];
      for (let idx = 0; idx < full.tracks.data.length; idx += 1) {
        const t = full.tracks.data[idx];
        const title = String(t.title || '').trim();
        if (!title) continue;
        const tKey = normTrackKey(title);
        const canonicalId = `lat-${entry.slug}-${slugify(tKey)}`;
        if (seenTrackCanonical.has(canonicalId)) continue;
        seenTrackCanonical.add(canonicalId);

        const prevTrack = existingTracksByNorm.get(tKey);
        const collaborators =
          prevTrack && prevTrack.collaborators.length > 0
            ? prevTrack.collaborators
            : extractCollaborators(t.artist?.name, title, entry.name, aliases);

        tracks.push({
          id: `dz-${t.id}`,
          canonicalId,
          trackNumber: t.track_position || idx + 1,
          title,
          artist: entry.name,
          collaborators,
          album: item.cleanTitle,
          releaseId: `lat-dz-${full.id}`,
          releaseType,
          releaseDate,
          year,
          durationSec: Math.max(60, Math.round(t.duration || 180)),
          genre: entry.primaryGenre,
          coverUrl,
        });
      }

      if (tracks.length > 0) {
        releasesMap.set(item.key, {
          id: `lat-dz-${full.id}`,
          title: item.cleanTitle,
          releaseType,
          releaseDate,
          year,
          genre: entry.primaryGenre,
          coverUrl,
          trackCount: tracks.length,
          tracks,
        });
      }
    }
  }

  // 3. Sort chronologically newest-first & tag standalone vs pre-album singles
  const releases = Array.from(releasesMap.values()).sort((a, b) =>
    (b.releaseDate || String(b.year)).localeCompare(a.releaseDate || String(a.year)),
  );

  const earliestSingleByTrack = new Map<
    string,
    { releaseDate: string; title: string; releaseId: string }
  >();
  const albumTrackKeys = new Set<string>();

  for (const rel of releases) {
    if (rel.releaseType === 'Single') {
      for (const tr of rel.tracks) {
        const k = normTrackKey(tr.title);
        if (!k) continue;
        const prev = earliestSingleByTrack.get(k);
        if (!prev || (rel.releaseDate && (!prev.releaseDate || rel.releaseDate < prev.releaseDate))) {
          earliestSingleByTrack.set(k, {
            releaseDate: rel.releaseDate,
            title: rel.title,
            releaseId: rel.id,
          });
        }
      }
    } else {
      for (const tr of rel.tracks) {
        const k = normTrackKey(tr.title);
        if (k) albumTrackKeys.add(k);
      }
    }
  }

  for (const rel of releases) {
    if (rel.releaseType === 'Single') {
      rel.isStandaloneSingle = rel.tracks.some((tr) => !albumTrackKeys.has(normTrackKey(tr.title)));
    } else {
      for (const tr of rel.tracks) {
        const k = normTrackKey(tr.title);
        const singleInfo = earliestSingleByTrack.get(k);
        if (
          singleInfo &&
          singleInfo.releaseDate &&
          rel.releaseDate &&
          singleInfo.releaseDate <= rel.releaseDate
        ) {
          tr.originallySingle = true;
          tr.singleReleaseDate = singleInfo.releaseDate;
          tr.singleTitle = singleInfo.title;
        }
      }
    }
  }

  const uniqueIds = new Set<string>();
  for (const rel of releases) {
    for (const tr of rel.tracks) uniqueIds.add(tr.canonicalId);
  }

  return {
    slug: entry.slug,
    name: entry.name,
    country: entry.country,
    regionGroup: entry.regionGroup || 'Latinoamérica',
    primaryGenre: entry.primaryGenre,
    genres: entry.genres,
    featured: Boolean(entry.featured),
    avatarUrl: artistAvatar || releases[0]?.coverUrl || '',
    itunesArtistId: itResolved?.artistId || null,
    deezerArtistId: dzResolved?.artistId || null,
    itunesCountry: countryCode,
    hydrated: releases.length > 0,
    releaseCount: releases.length,
    uniqueTrackCount: uniqueIds.size,
    releases,
  };
}

class LatinCatalogStore {
  private loaded = false;
  private generatedAt = '';
  private bySlug = new Map<string, LatinArtistRecord>();
  private byNormName = new Map<string, LatinArtistRecord>();
  private aliasToSlug = new Map<string, string>();
  private releaseLookup = new Map<string, { artist: LatinArtistRecord; release: CatalogReleaseRecord }>();
  private hydratingPromises = new Map<string, Promise<LatinArtistRecord | null>>();

  private buildBaseRegistry(): void {
    this.bySlug.clear();
    this.byNormName.clear();
    this.aliasToSlug.clear();
    this.releaseLookup.clear();

    for (const raw of LATIN_ARTIST_REGISTRY as LatinArtistRegistryEntry[]) {
      const rec: LatinArtistRecord = {
        slug: raw.slug,
        name: raw.name,
        country: raw.country,
        regionGroup: raw.regionGroup || 'Latinoamérica',
        primaryGenre: raw.primaryGenre,
        genres: raw.genres,
        featured: Boolean(raw.featured),
        avatarUrl: '',
        itunesArtistId: null,
        deezerArtistId: null,
        itunesCountry: raw.itunesCountry || 'US',
        hydrated: false,
        releaseCount: 0,
        uniqueTrackCount: 0,
        releases: [],
      };
      this.bySlug.set(rec.slug, rec);
      this.byNormName.set(normLatinText(rec.name), rec);
      for (const al of raw.aliases ?? []) {
        this.aliasToSlug.set(normLatinText(al), rec.slug);
      }
    }
  }

  private indexReleaseMap(): void {
    this.releaseLookup.clear();
    for (const artist of this.bySlug.values()) {
      for (const rel of artist.releases) {
        this.releaseLookup.set(rel.id, { artist, release: rel });
      }
    }
  }

  private loadIfNeeded(): void {
    if (this.loaded) return;
    this.loaded = true;
    this.buildBaseRegistry();

    try {
      if (!fs.existsSync(LATIN_CATALOG_PATH)) return;
      const raw = fs.readFileSync(LATIN_CATALOG_PATH, 'utf8');
      const parsed = JSON.parse(raw) as LatinCatalogPayload;
      if (!parsed || !Array.isArray(parsed.artists)) return;
      this.generatedAt = parsed.generatedAt || '';

      for (const saved of parsed.artists) {
        const base = this.bySlug.get(saved.slug);
        if (!base) continue;
        const merged: LatinArtistRecord = {
          ...base,
          avatarUrl: saved.avatarUrl || base.avatarUrl,
          itunesArtistId: saved.itunesArtistId ?? base.itunesArtistId,
          deezerArtistId: saved.deezerArtistId ?? base.deezerArtistId,
          itunesCountry: saved.itunesCountry || base.itunesCountry,
          hydrated: Boolean(saved.releases && saved.releases.length > 0),
          releaseCount: saved.releaseCount || (saved.releases?.length ?? 0),
          uniqueTrackCount: saved.uniqueTrackCount || 0,
          releases: Array.isArray(saved.releases) ? saved.releases : [],
        };
        this.bySlug.set(merged.slug, merged);
        this.byNormName.set(normLatinText(merged.name), merged);
      }
      this.indexReleaseMap();
    } catch (err) {
      console.error('Error loading latin-catalog.json:', err);
    }
  }

  private async persistToDisk(): Promise<void> {
    try {
      await fsp.mkdir(path.dirname(LATIN_CATALOG_PATH), { recursive: true });
      const hydratedArtists = Array.from(this.bySlug.values()).filter(
        (a) => a.hydrated || Boolean(a.avatarUrl),
      );
      const payload: LatinCatalogPayload = {
        version: 1,
        generatedAt: new Date().toISOString(),
        artists: hydratedArtists,
      };
      this.generatedAt = payload.generatedAt;
      await fsp.writeFile(LATIN_CATALOG_PATH, JSON.stringify(payload), 'utf8');
    } catch {
      // Non-fatal on read-only environments
    }
  }

  public getOverview(filters?: { country?: string; genre?: string; q?: string }) {
    this.loadIfNeeded();
    const all = Array.from(this.bySlug.values());
    const countryFilter = filters?.country?.trim();
    const genreFilter = filters?.genre?.trim();
    const normQ = filters?.q ? normLatinText(filters.q) : '';

    let totalReleases = 0;
    let totalUniqueTracks = 0;
    let hydratedArtistCount = 0;

    for (const a of all) {
      totalReleases += a.releaseCount;
      totalUniqueTracks += a.uniqueTrackCount;
      if (a.hydrated) hydratedArtistCount += 1;
    }

    const filtered = all
      .filter((a) => {
        if (countryFilter && countryFilter !== 'Todos') {
          if (countryFilter === 'Destacados') {
            if (!a.featured) return false;
          } else if (a.country !== countryFilter && a.regionGroup !== countryFilter) {
            return false;
          }
        }
        if (genreFilter && genreFilter !== 'Todos') {
          if (!a.genres.includes(genreFilter) && a.primaryGenre !== genreFilter) {
            return false;
          }
        }
        if (normQ) {
          const hitName = normLatinText(a.name).includes(normQ);
          const hitCountry = normLatinText(a.country).includes(normQ);
          const hitGenre = a.genres.some((g) => normLatinText(g).includes(normQ));
          if (!hitName && !hitCountry && !hitGenre) return false;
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

    return {
      generatedAt: this.generatedAt,
      artistCount: all.length,
      hydratedArtistCount,
      totalReleases,
      totalUniqueTracks,
      countries: LATIN_COUNTRY_GROUPS,
      genres: LATIN_GENRES_20,
      artists: filtered,
    };
  }

  public findArtist(idOrName: string): LatinArtistRecord | null {
    this.loadIfNeeded();
    if (!idOrName) return null;
    const trimmed = idOrName.trim();
    if (trimmed.startsWith('lat-cat-')) {
      return this.bySlug.get(trimmed.slice(8)) ?? null;
    }
    if (this.bySlug.has(trimmed)) {
      return this.bySlug.get(trimmed) ?? null;
    }
    const norm = normLatinText(trimmed);
    if (!norm) return null;
    if (this.byNormName.has(norm)) {
      return this.byNormName.get(norm) ?? null;
    }
    const aliasSlug = this.aliasToSlug.get(norm);
    if (aliasSlug && this.bySlug.has(aliasSlug)) {
      return this.bySlug.get(aliasSlug) ?? null;
    }
    return null;
  }

  public async hydrateArtist(slugOrName: string, force = false): Promise<LatinArtistRecord | null> {
    this.loadIfNeeded();
    const existing = this.findArtist(slugOrName);
    if (!existing) return null;
    if (existing.hydrated && existing.releases.length > 0 && !force) {
      return existing;
    }

    const inflight = this.hydratingPromises.get(existing.slug);
    if (inflight) return inflight;

    const regEntry = (LATIN_ARTIST_REGISTRY as LatinArtistRegistryEntry[]).find(
      (r) => r.slug === existing.slug,
    );
    if (!regEntry) return existing;

    const job = fetchFullLatinArtistDiscography(regEntry, { maxDeezerDetails: 32 })
      .then(async (built) => {
        if (built.releases.length > 0 || built.avatarUrl) {
          this.bySlug.set(built.slug, built);
          this.byNormName.set(normLatinText(built.name), built);
          this.indexReleaseMap();
          await this.persistToDisk();
          return built;
        }
        return existing;
      })
      .catch(() => existing)
      .finally(() => {
        this.hydratingPromises.delete(existing.slug);
      });

    this.hydratingPromises.set(existing.slug, job);
    return job;
  }

  public findRelease(releaseId: string, title?: string, artistName?: string) {
    this.loadIfNeeded();
    if (releaseId && this.releaseLookup.has(releaseId)) {
      return this.releaseLookup.get(releaseId) ?? null;
    }
    if (title) {
      const targetTitle = normAlbumKey(title);
      const artist = artistName ? this.findArtist(artistName) : null;
      const pool = artist ? [artist] : Array.from(this.bySlug.values());
      for (const a of pool) {
        const found = a.releases.find((r) => normAlbumKey(r.title) === targetTitle);
        if (found) return { artist: a, release: found };
      }
    }
    return null;
  }

  public findCollaborationsForArtist(artistName: string, excludePrimarySlug?: string) {
    this.loadIfNeeded();
    const targetNorm = normLatinText(artistName);
    if (!targetNorm || targetNorm.length < 3) return [];

    const results: Array<{ artist: LatinArtistRecord; track: CatalogTrackRecord }> = [];
    const seen = new Set<string>();

    for (const artist of this.bySlug.values()) {
      if (excludePrimarySlug && artist.slug === excludePrimarySlug) continue;
      for (const rel of artist.releases) {
        for (const tr of rel.tracks) {
          if (seen.has(tr.canonicalId)) continue;
          const matchesCollab = tr.collaborators.some((c) => {
            const cn = normLatinText(c);
            return cn === targetNorm || (targetNorm.length >= 4 && cn.includes(targetNorm));
          });
          const matchesTitle = normLatinText(tr.title).includes(targetNorm);
          if (matchesCollab || matchesTitle) {
            seen.add(tr.canonicalId);
            results.push({ artist, track: tr });
          }
        }
      }
    }

    return results.sort((a, b) => (b.track.year || 0) - (a.track.year || 0)).slice(0, 30);
  }

  public getCollaborationsAndSingles(filters?: {
    country?: string;
    genre?: string;
    q?: string;
    kind?: 'all' | 'collabs' | 'singles' | 'sessions';
    limit?: number;
  }) {
    this.loadIfNeeded();
    const countryFilter = filters?.country?.trim();
    const genreFilter = filters?.genre?.trim();
    const normQ = filters?.q ? normLatinText(filters.q) : '';
    const kind = filters?.kind || 'all';
    const limit = Math.min(120, Math.max(10, filters?.limit || 60));

    const items: Array<{
      artist: LatinArtistRecord;
      track: CatalogTrackRecord;
      releaseType: 'Álbum' | 'EP' | 'Single';
    }> = [];
    const seen = new Set<string>();

    for (const artist of this.bySlug.values()) {
      if (
        countryFilter &&
        countryFilter !== 'Todos' &&
        artist.country !== countryFilter &&
        artist.regionGroup !== countryFilter
      ) {
        continue;
      }
      if (
        genreFilter &&
        genreFilter !== 'Todos' &&
        !artist.genres.includes(genreFilter) &&
        artist.primaryGenre !== genreFilter
      ) {
        continue;
      }

      for (const rel of artist.releases) {
        for (const tr of rel.tracks) {
          if (seen.has(tr.canonicalId)) continue;
          const hasCollab = tr.collaborators.length > 0;
          const isSingle = rel.releaseType === 'Single' || Boolean(tr.originallySingle);
          const isSession = /bzrp|session|freestyle|remix/i.test(tr.title);

          if (kind === 'collabs' && !hasCollab) continue;
          if (kind === 'singles' && !isSingle) continue;
          if (kind === 'sessions' && !isSession) continue;
          if (kind === 'all' && !hasCollab && !isSingle && !isSession) continue;

          if (normQ) {
            const hay = normLatinText(
              `${tr.title} ${tr.artist} ${tr.collaborators.join(' ')} ${tr.album} ${artist.country}`,
            );
            if (!hay.includes(normQ)) continue;
          }

          seen.add(tr.canonicalId);
          items.push({ artist, track: tr, releaseType: rel.releaseType });
        }
      }
    }

    items.sort((a, b) => {
      const aDate = a.track.releaseDate || String(a.track.year);
      const bDate = b.track.releaseDate || String(b.track.year);
      return bDate.localeCompare(aDate);
    });

    return items.slice(0, limit);
  }

  public searchSongs(query: string, limit = 16) {
    this.loadIfNeeded();
    const normQ = normLatinText(query);
    if (!normQ) {
      return {
        matchedArtist: null as LatinArtistRecord | null,
        tracks: [] as Array<{ artist: LatinArtistRecord; track: CatalogTrackRecord }>,
      };
    }
    const compactQ = normQ.replace(/\s+/g, '');

    let matchedArtist = this.findArtist(query);
    if (!matchedArtist) {
      matchedArtist =
        Array.from(this.bySlug.values()).find((a) => {
          const an = normLatinText(a.name);
          const ac = an.replace(/\s+/g, '');
          return (
            an.includes(normQ) ||
            (compactQ.length >= 3 && ac.includes(compactQ)) ||
            (normQ.length >= 4 && normQ.includes(an))
          );
        }) ?? null;
    }

    const matches: Array<{
      artist: LatinArtistRecord;
      track: CatalogTrackRecord;
      score: number;
    }> = [];
    const seenCanonical = new Set<string>();

    for (const artist of this.bySlug.values()) {
      const artistNorm = normLatinText(artist.name);
      const artistCompact = artistNorm.replace(/\s+/g, '');
      const artistMatches =
        artistNorm.includes(normQ) || (compactQ.length >= 3 && artistCompact.includes(compactQ));

      for (const rel of artist.releases) {
        for (const tr of rel.tracks) {
          if (seenCanonical.has(tr.canonicalId)) continue;
          const titleNorm = normLatinText(tr.title);
          const titleCompact = titleNorm.replace(/\s+/g, '');
          const albumNorm = normLatinText(tr.album);
          const collabNorm = tr.collaborators.map(normLatinText).join(' ');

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
}

export const latinCatalogStore = new LatinCatalogStore();
