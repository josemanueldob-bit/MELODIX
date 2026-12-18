/*
 * SPDX-License-Identifier: GPL-3.0-or-later
 * Copyright (C) 2026 Colaboradores de MeloDix
 */

import { LATIN_ARTIST_REGISTRY } from './latinArtistsList.mjs';
import { fetchFullLatinArtistDiscography } from '../server/latinCatalog.ts';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const OUTPUT_PATH = path.resolve(__dirname, '../data/latin-catalog.json');

async function main() {
  const start = Date.now();
  const featuredOnly = process.argv.includes('--featured');
  const onlyArg = process.argv.find((a) => a.startsWith('--only='));
  const onlySlugs = onlyArg ? new Set(onlyArg.slice(7).split(',').map((s) => s.trim())) : null;

  let existingMap = new Map();
  try {
    const prev = JSON.parse(await fs.readFile(OUTPUT_PATH, 'utf8'));
    for (const a of prev.artists || []) existingMap.set(a.slug, a);
  } catch {
    // Fresh file
  }

  const targetEntries = onlySlugs
    ? LATIN_ARTIST_REGISTRY.filter((a) => onlySlugs.has(a.slug))
    : featuredOnly
      ? LATIN_ARTIST_REGISTRY.filter((a) => a.featured)
      : LATIN_ARTIST_REGISTRY;

  for (let i = 0; i < targetEntries.length; i += 4) {
    const batch = targetEntries.slice(i, i + 4);
    const builtList = await Promise.all(
      batch.map((entry) => fetchFullLatinArtistDiscography(entry, { maxDeezerDetails: 24 })),
    );
    for (const res of builtList) {
      existingMap.set(res.slug, res);
      console.log(
        `[${res.country}] ${res.name} (${res.primaryGenre}): ${res.releaseCount} lanz., ${res.uniqueTrackCount} canciones`,
      );
    }
  }

  const artists = LATIN_ARTIST_REGISTRY.map((e) => existingMap.get(e.slug)).filter(Boolean);
  await fs.mkdir(path.dirname(OUTPUT_PATH), { recursive: true });
  await fs.writeFile(
    OUTPUT_PATH,
    JSON.stringify({
      version: 1,
      generatedAt: new Date().toISOString(),
      artists,
    }),
    'utf8',
  );

  console.log(
    `\nResumen Latinoamérica: ${artists.length} artistas hidratados en ${((Date.now() - start) / 1000).toFixed(1)}s`,
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
