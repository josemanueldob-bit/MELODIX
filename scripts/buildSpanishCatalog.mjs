/*
 * SPDX-License-Identifier: GPL-3.0-or-later
 * Copyright (C) 2026 Colaboradores de MeloDix
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SPANISH_ARTIST_REGISTRY } from './spanishArtistsList.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const OUTPUT_PATH = path.resolve(__dirname, '../data/spanish-catalog.json');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function normText(input) {
  return String(input || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function normTrackKey(title) {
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

function normAlbumKey(title) {
  return String(title || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s*-\s*(single|ep)$/i, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function slugify(str) {
  return normText(str).replace(/\s+/g, '-').slice(0, 60) || 'item';
}

function extractCollaborators(artistField, trackTitle, primaryArtistName, aliases = []) {
  const blockedNorms = new Set([primaryArtistName, ...aliases].map((s) => normText(s)));
  const primaryNorm = normText(primaryArtistName);
  const found = new Map();

  const addCandidate = (raw) => {
    const cleaned = raw.replace(/^[\s,&]+|[\s,&]+$/g, '').trim();
    if (!cleaned || cleaned.length < 2) return;
    const n = normText(cleaned);
    if (!n || blockedNorms.has(n) || n === 'various artists' || n === 'varios artistas') return;
    if (primaryNorm.includes(n) && n.length > 3 && primaryNorm.length - n.length < 4) return;
    if (!found.has(n)) found.set(n, cleaned);
  };

  if (artistField) {
    // Only split on '&' if the artistField itself isn't a duo like "Andy & Lucas"
    let sanitizedField = artistField;
    for (const candidate of [primaryArtistName, ...aliases]) {
      if (candidate.includes('&')) {
        sanitizedField = sanitizedField.replace(new RegExp(candidate.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi'), primaryArtistName);
      }
    }
    const parts = sanitizedField
      .replace(/\s+(feat\.?|ft\.?|with|con)\s+/gi, ',')
      .split(/\s*[,&]\s*/);
    for (const p of parts) addCandidate(p);
  }

  const featMatches = String(trackTitle || '').matchAll(/(?:\(|\[|\s)(?:feat\.?|ft\.?|con)\s+([^)\]]+)/gi);
  for (const m of featMatches) {
    const inner = m[1] || '';
    for (const p of inner.split(/\s*[,&]\s*/)) addCandidate(p);
  }

  return Array.from(found.values());
}

function isNoiseRelease(title, artistName, primaryArtist, aliases = []) {
  const t = normText(title);
  if (!t) return true;
  if (/\b(karaoke|tribute|instrumental version|made famous|lullaby|8 bit|ringtone|tributo)\b/.test(t)) {
    return true;
  }
  const a = normText(artistName);
  if (a === 'various artists' || a === 'varios artistas') return true;
  const acceptedNames = [primaryArtist, ...aliases].filter(Boolean).map((n) => normText(n));
  if (a && acceptedNames.length > 0) {
    const matchesAny = acceptedNames.some((cand) => a.includes(cand) || cand.includes(a));
    if (!matchesAny) return true;
  }
  return false;
}

async function fetchJsonSafe(url, retries = 3) {
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    try {
      const res = await fetch(url, {
        headers: {
          'User-Agent': 'MeloDixCatalogBuilder/1.0',
          Accept: 'application/json',
        },
        signal: AbortSignal.timeout(12000),
      });
      if (res.status === 429 || res.status === 403 || res.status >= 500) {
        await sleep(600 * (attempt + 1));
        continue;
      }
      if (!res.ok) return null;
      const data = await res.json();
      if (data?.error?.code === 4) {
        // Deezer quota limit exceeded
        await sleep(1200 * (attempt + 1));
        continue;
      }
      return data;
    } catch {
      await sleep(500 * (attempt + 1));
    }
  }
  return null;
}

async function resolveItunesArtist(entry) {
  if (entry.itunesArtistId) {
    return { artistId: entry.itunesArtistId, genre: entry.category };
  }
  const targetNorm = normText(entry.name);
  const songRes = await fetchJsonSafe(
    `https://itunes.apple.com/search?term=${encodeURIComponent(`${entry.name} ${entry.hint}`)}&entity=song&country=ES&limit=15`,
  );
  const songs = songRes?.results || [];
  const exactSong = songs.find(
    (s) =>
      normText(s.artistName) === targetNorm ||
      normText(s.artistName).startsWith(targetNorm) ||
      normText(s.artistName).includes(targetNorm),
  );
  if (exactSong?.artistId) {
    return { artistId: exactSong.artistId, genre: exactSong.primaryGenreName || entry.category };
  }

  const artRes = await fetchJsonSafe(
    `https://itunes.apple.com/search?term=${encodeURIComponent(entry.name)}&entity=musicArtist&country=ES&limit=10`,
  );
  const arts = artRes?.results || [];
  const exactArt = arts.find((a) => normText(a.artistName) === targetNorm) || arts[0];
  if (exactArt?.artistId) {
    return { artistId: exactArt.artistId, genre: exactArt.primaryGenreName || entry.category };
  }
  return null;
}

async function resolveDeezerArtist(entry) {
  if (entry.deezerArtistId) {
    const direct = await fetchJsonSafe(`https://api.deezer.com/artist/${entry.deezerArtistId}`);
    if (direct?.id) {
      return {
        artistId: direct.id,
        name: direct.name || entry.name,
        avatarUrl: direct.picture_xl || direct.picture_big || direct.picture_medium,
      };
    }
  }
  const targetNorm = normText(entry.name);
  const trackRes = await fetchJsonSafe(
    `https://api.deezer.com/search/track?q=${encodeURIComponent(`${entry.name} ${entry.hint}`)}&limit=10`,
  );
  const tracks = trackRes?.data || [];
  const matchedTrack = tracks.find(
    (t) =>
      normText(t.artist?.name) === targetNorm ||
      normText(t.artist?.name).includes(targetNorm) ||
      targetNorm.includes(normText(t.artist?.name)),
  );
  if (matchedTrack?.artist?.id) {
    return {
      artistId: matchedTrack.artist.id,
      name: matchedTrack.artist.name,
      avatarUrl: matchedTrack.artist.picture_xl || matchedTrack.artist.picture_big || matchedTrack.artist.picture_medium,
    };
  }

  const artRes = await fetchJsonSafe(
    `https://api.deezer.com/search/artist?q=${encodeURIComponent(entry.name)}&limit=8`,
  );
  const arts = artRes?.data || [];
  const exact = arts.find((a) => normText(a.name) === targetNorm) || arts[0];
  if (exact?.id) {
    return {
      artistId: exact.id,
      name: exact.name,
      avatarUrl: exact.picture_xl || exact.picture_big || exact.picture_medium,
    };
  }
  return null;
}

function classifyReleaseType(title, trackCount, rawType) {
  const lower = String(title || '').toLowerCase();
  const rt = String(rawType || '').toLowerCase();
  if (rt === 'single' || lower.endsWith(' - single') || trackCount <= 2) return 'Single';
  if (rt === 'ep' || lower.endsWith(' - ep') || (trackCount >= 3 && trackCount <= 6 && !lower.includes('lp'))) {
    return 'EP';
  }
  return 'Álbum';
}

function cleanReleaseTitle(title) {
  return String(title || '')
    .replace(/\s*-\s*(Single|EP)$/i, '')
    .trim();
}

async function fetchArtistCatalog(entry) {
  if (normText(entry.name) === 'morad' || entry.slug === 'morad') {
    return null;
  }

  const [itResolved, dzResolved] = await Promise.all([
    resolveItunesArtist(entry),
    resolveDeezerArtist(entry),
  ]);

  let artistAvatar = dzResolved?.avatarUrl || '';
  const releasesMap = new Map(); // normalized album key -> release object

  const aliases = entry.aliases || [];

  // 1. Fetch iTunes ES releases + batch lookup tracks
  if (itResolved?.artistId) {
    const alRes = await fetchJsonSafe(
      `https://itunes.apple.com/lookup?id=${itResolved.artistId}&entity=album&country=ES&limit=200`,
    );
    const rawAlbums = (alRes?.results || []).filter(
      (r) =>
        r.wrapperType === 'collection' &&
        !isNoiseRelease(r.collectionName, r.artistName, entry.name, aliases),
    );

    const collectionIds = rawAlbums.map((a) => a.collectionId).filter(Boolean);
    const tracksByCol = new Map();

    // Batch lookup 8 collections at a time
    for (let i = 0; i < collectionIds.length; i += 8) {
      const batchIds = collectionIds.slice(i, i + 8).join(',');
      const lookup = await fetchJsonSafe(
        `https://itunes.apple.com/lookup?id=${batchIds}&entity=song&country=ES&limit=200`,
      );
      for (const row of lookup?.results || []) {
        if (row.wrapperType !== 'track' || !row.trackName || !row.collectionId) continue;
        const arr = tracksByCol.get(row.collectionId) || [];
        arr.push(row);
        tracksByCol.set(row.collectionId, arr);
      }
      await sleep(90);
    }

    for (const col of rawAlbums) {
      const cleanTitle = cleanReleaseTitle(col.collectionName);
      const colTracks = tracksByCol.get(col.collectionId) || [];
      if (colTracks.length === 0) continue;

      const releaseDate = (col.releaseDate || '').slice(0, 10) || '';
      const year = /^\d{4}/.test(releaseDate) ? Number(releaseDate.slice(0, 4)) : 0;
      const coverUrl = col.artworkUrl100
        ? col.artworkUrl100.replace('100x100bb', '600x600bb')
        : undefined;
      const releaseType = classifyReleaseType(
        col.collectionName,
        colTracks.length,
        col.collectionType,
      );
      const key = `${normAlbumKey(cleanTitle)}::${releaseType === 'Single' ? 'single' : 'album'}`;
      const existing = releasesMap.get(key);
      if (existing && existing.tracks.length >= colTracks.length) continue;

      const tracks = colTracks
        .sort((a, b) => (a.discNumber || 1) - (b.discNumber || 1) || (a.trackNumber || 0) - (b.trackNumber || 0))
        .map((t, idx) => {
          const collaborators = extractCollaborators(t.artistName, t.trackName, entry.name, aliases);
          const durSec = Math.round((t.trackTimeMillis || 0) / 1000);
          return {
            id: `it-${t.trackId}`,
            canonicalId: `es-${entry.slug}-${slugify(normTrackKey(t.trackName))}`,
            trackNumber: t.trackNumber || idx + 1,
            title: t.trackName.trim(),
            artist: entry.name,
            collaborators,
            album: cleanTitle,
            releaseId: `cat-it-${col.collectionId}`,
            releaseType,
            releaseDate: (t.releaseDate || releaseDate).slice(0, 10),
            year: year || Number((t.releaseDate || '').slice(0, 4)) || 2026,
            durationSec: durSec > 0 ? durSec : 180,
            genre: t.primaryGenreName || col.primaryGenreName || entry.category,
            coverUrl: t.artworkUrl100
              ? t.artworkUrl100.replace('100x100bb', '600x600bb')
              : coverUrl,
          };
        });

      releasesMap.set(key, {
        id: `cat-it-${col.collectionId}`,
        title: cleanTitle,
        releaseType,
        releaseDate,
        year: year || 2026,
        genre: col.primaryGenreName || entry.category,
        coverUrl,
        trackCount: tracks.length,
        tracks,
      });

      if (!artistAvatar && coverUrl && releaseType === 'Álbum') {
        artistAvatar = coverUrl;
      }
    }
  }

  // 2. Fetch Deezer albums & fill any albums/EPs/singles missing from iTunes ES
  if (dzResolved?.artistId) {
    const dzAlbumsRes = await fetchJsonSafe(
      `https://api.deezer.com/artist/${dzResolved.artistId}/albums?limit=120`,
    );
    const dzAlbums = (dzAlbumsRes?.data || []).filter(
      (a) => !isNoiseRelease(a.title, entry.name, entry.name),
    );

    const toFetch = [];
    for (const a of dzAlbums) {
      const cleanTitle = cleanReleaseTitle(a.title);
      const rType = classifyReleaseType(a.title, a.nb_tracks || 10, a.record_type);
      const key = `${normAlbumKey(cleanTitle)}::${rType === 'Single' ? 'single' : 'album'}`;
      const existing = releasesMap.get(key);
      // Only fetch from Deezer if missing OR if Deezer has significantly more tracks (e.g. full album vs partial)
      if (!existing || (a.nb_tracks && a.nb_tracks > existing.tracks.length + 1)) {
        toFetch.push({ raw: a, cleanTitle, rType, key });
      }
    }

    for (const item of toFetch) {
      await sleep(120);
      const full = await fetchJsonSafe(`https://api.deezer.com/album/${item.raw.id}`);
      if (!full || !Array.isArray(full.tracks?.data) || full.tracks.data.length === 0) continue;

      const releaseDate = (full.release_date || item.raw.release_date || '').slice(0, 10);
      const year = /^\d{4}/.test(releaseDate) ? Number(releaseDate.slice(0, 4)) : 2026;
      const coverUrl =
        full.cover_xl || full.cover_big || full.cover_medium || item.raw.cover_xl || item.raw.cover_big;
      const releaseType = classifyReleaseType(
        full.title || item.cleanTitle,
        full.tracks.data.length,
        full.record_type || item.raw.record_type,
      );
      const albumGenres = (full.genres?.data || []).map((g) => g.name).filter(Boolean);
      const genre = albumGenres[0] || entry.category;

      const tracks = full.tracks.data.map((t, idx) => {
        const collaborators = extractCollaborators(t.artist?.name, t.title, entry.name);
        return {
          id: `dz-${t.id}`,
          canonicalId: `es-${entry.slug}-${slugify(normTrackKey(t.title))}`,
          trackNumber: t.track_position || idx + 1,
          title: String(t.title || '').trim(),
          artist: entry.name,
          collaborators,
          album: item.cleanTitle,
          releaseId: `cat-dz-${full.id}`,
          releaseType,
          releaseDate,
          year,
          durationSec: Math.round(t.duration || 180),
          genre,
          coverUrl,
        };
      });

      releasesMap.set(item.key, {
        id: `cat-dz-${full.id}`,
        title: item.cleanTitle,
        releaseType,
        releaseDate,
        year,
        genre,
        coverUrl,
        trackCount: tracks.length,
        tracks,
      });
    }
  }

  // 3. Detect songs originally released as Singles and later included on an Album / EP
  const releases = Array.from(releasesMap.values()).sort((a, b) =>
    (b.releaseDate || String(b.year)).localeCompare(a.releaseDate || String(a.year)),
  );

  const earliestSingleByTrack = new Map();
  const albumTrackKeys = new Set();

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

  const uniqueCanonicalIds = new Set();
  for (const rel of releases) {
    for (const tr of rel.tracks) {
      uniqueCanonicalIds.add(tr.canonicalId);
    }
  }

  return {
    slug: entry.slug,
    name: entry.name,
    category: entry.category,
    featured: Boolean(entry.featured),
    avatarUrl: artistAvatar || releases[0]?.coverUrl || '',
    itunesArtistId: itResolved?.artistId || null,
    deezerArtistId: dzResolved?.artistId || null,
    releaseCount: releases.length,
    uniqueTrackCount: uniqueCanonicalIds.size,
    releases,
  };
}

async function main() {
  const start = Date.now();
  const onlyArg = process.argv.find((a) => a.startsWith('--only='));
  const onlySlugs = onlyArg ? new Set(onlyArg.slice(7).split(',').map((s) => s.trim())) : null;

  let existingMap = new Map();
  if (onlySlugs) {
    try {
      const prev = JSON.parse(await fs.readFile(OUTPUT_PATH, 'utf8'));
      for (const a of prev.artists || []) existingMap.set(a.slug, a);
    } catch {
      // Fresh build if no previous file
    }
  }

  const filteredRegistry = SPANISH_ARTIST_REGISTRY.filter(
    (a) => normText(a.name) !== 'morad' && a.slug !== 'morad',
  );
  const toBuild = onlySlugs
    ? filteredRegistry.filter((a) => onlySlugs.has(a.slug))
    : filteredRegistry;

  const builtBySlug = new Map(existingMap);
  for (let i = 0; i < toBuild.length; i += 6) {
    const batch = toBuild.slice(i, i + 6);
    const results = await Promise.all(batch.map((entry) => fetchArtistCatalog(entry)));
    for (const res of results) {
      if (res) {
        builtBySlug.set(res.slug, res);
        console.log(
          `[${res.slug}] ${res.name} (${res.category}): ${res.releaseCount} lanzamientos, ${res.uniqueTrackCount} canciones únicas`,
        );
      }
    }
    await sleep(80);
  }

  const artists = filteredRegistry
    .map((entry) => builtBySlug.get(entry.slug))
    .filter(Boolean);

  // Verify featured required albums
  const missingRequired = [];
  for (const entry of filteredRegistry) {
    if (!entry.requiredAlbums) continue;
    const built = artists.find((a) => a.slug === entry.slug);
    const titles = (built?.releases || []).map((r) => normAlbumKey(r.title));
    for (const reqAlb of entry.requiredAlbums) {
      const target = normAlbumKey(reqAlb);
      if (!titles.some((t) => t === target || t.includes(target) || target.includes(t))) {
        missingRequired.push(`${entry.name}: ${reqAlb}`);
      }
    }
  }

  const payload = {
    version: 1,
    generatedAt: new Date().toISOString(),
    artistCount: artists.length,
    totalReleases: artists.reduce((s, a) => s + a.releaseCount, 0),
    totalUniqueTracks: artists.reduce((s, a) => s + a.uniqueTrackCount, 0),
    artists,
  };

  await fs.mkdir(path.dirname(OUTPUT_PATH), { recursive: true });
  await fs.writeFile(OUTPUT_PATH, JSON.stringify(payload), 'utf8');

  console.log('\n--- RESUMEN CATÁLOGO ESPAÑOL ---');
  console.log(`Artistas: ${payload.artistCount}`);
  console.log(`Lanzamientos: ${payload.totalReleases}`);
  console.log(`Canciones únicas: ${payload.totalUniqueTracks}`);
  console.log(`Faltantes en destacados: ${missingRequired.length}`, missingRequired);
  console.log(`Tiempo total: ${((Date.now() - start) / 1000).toFixed(1)}s`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
