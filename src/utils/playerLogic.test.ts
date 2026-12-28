/*
 * SPDX-License-Identifier: GPL-3.0-or-later
 * Copyright (C) 2026 Colaboradores de Sonata Libre
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  addTrackToPlaylist,
  clampEqGain,
  createPlaylistRecord,
  detectEqPreset,
  formatDuration,
  getFilteredTracks,
  getPresetGains,
  removeTrackFromPlaylist,
  resolveNextTrackIndex,
  sanitizeCachedStreamTrack,
  sanitizePersistedState,
  stripFileExtension,
  toggleFavoriteId,
  validateAudioUrl,
  deriveTitleFromUrl,
} from './playerLogic';
import { CATALOG_TRACKS, DEFAULT_PLAYLISTS } from '../data/catalog';
import type { ListeningEvent, PersistedLibraryState } from '../types/music';
import { computeListeningStats, formatHumanTimeSpan, toLocalDateKey } from './listeningStats';
import {
  computeWrappedSummary,
  getActiveWrappedYear,
  getAvailableWrappedYears,
  getDaysUntilWrapped,
  isWrappedSeasonActive,
} from './wrappedStats';
import { spanishCatalogStore } from '../../server/spanishCatalog';
import { latinCatalogStore } from '../../server/latinCatalog';

test('formatDuration formats seconds into mm:ss cleanly', () => {
  assert.equal(formatDuration(0), '0:00');
  assert.equal(formatDuration(9), '0:09');
  assert.equal(formatDuration(144), '2:24');
  assert.equal(formatDuration(-5), '0:00');
  assert.equal(formatDuration(Number.NaN), '0:00');
});

test('clampEqGain restricts gain between -12 and +12 dB', () => {
  assert.equal(clampEqGain(20), 12);
  assert.equal(clampEqGain(-25), -12);
  assert.equal(clampEqGain(3.46), 3.5);
});

test('detectEqPreset recognizes built-in presets and custom curve', () => {
  const deepBass = getPresetGains('deep_bass');
  assert.equal(detectEqPreset(deepBass), 'deep_bass');
  assert.equal(detectEqPreset([1, 2, 3, 4, 5]), 'custom');
});

test('resolveNextTrackIndex handles repeat modes and shuffle', () => {
  assert.equal(
    resolveNextTrackIndex({
      queueLength: 4,
      currentIndex: 3,
      direction: 'next',
      repeatMode: 'off',
      shuffle: false,
      autoAdvance: true,
    }),
    null,
  );
  assert.equal(
    resolveNextTrackIndex({
      queueLength: 4,
      currentIndex: 3,
      direction: 'next',
      repeatMode: 'all',
      shuffle: false,
      autoAdvance: true,
    }),
    0,
  );
  assert.equal(
    resolveNextTrackIndex({
      queueLength: 4,
      currentIndex: 2,
      direction: 'next',
      repeatMode: 'one',
      shuffle: false,
      autoAdvance: true,
    }),
    2,
  );
  assert.equal(
    resolveNextTrackIndex({
      queueLength: 4,
      currentIndex: 0,
      direction: 'prev',
      repeatMode: 'off',
      shuffle: false,
    }),
    3,
  );
  const shuffled = resolveNextTrackIndex({
    queueLength: 4,
    currentIndex: 1,
    direction: 'next',
    repeatMode: 'off',
    shuffle: true,
    randomFn: () => 0.5,
  });
  assert.notEqual(shuffled, 1);
  assert.ok(shuffled !== null && shuffled >= 0 && shuffled < 4);
});

test('getFilteredTracks filters by favorites, playlist, genre, and search query', () => {
  const favs = getFilteredTracks({
    tracks: CATALOG_TRACKS,
    view: { type: 'favorites' },
    favoriteIds: ['trk-01', 'trk-05'],
    playlists: DEFAULT_PLAYLISTS,
    searchQuery: '',
    selectedGenre: 'Todos',
  });
  assert.equal(favs.length, 2);

  const search = getFilteredTracks({
    tracks: CATALOG_TRACKS,
    view: { type: 'library' },
    favoriteIds: [],
    playlists: DEFAULT_PLAYLISTS,
    searchQuery: 'hormigón',
    selectedGenre: 'Todos',
  });
  assert.equal(search.length, 1);
  assert.equal(search[0].id, 'trk-03');

  const genre = getFilteredTracks({
    tracks: CATALOG_TRACKS,
    view: { type: 'library' },
    favoriteIds: [],
    playlists: DEFAULT_PLAYLISTS,
    searchQuery: '',
    selectedGenre: 'Neoclásica',
  });
  assert.equal(genre.length, 1);
  assert.equal(genre[0].id, 'trk-05');
});

test('playlist creation, track addition/removal, and favorite toggling work deterministically', () => {
  assert.equal(createPlaylistRecord('   ', 'desc'), null);
  const pl = createPlaylistRecord('Noche Electrónica', 'Sintetizadores', 1000);
  assert.ok(pl);
  assert.equal(pl.name, 'Noche Electrónica');

  const added = addTrackToPlaylist([pl], pl.id, 'trk-01');
  assert.deepEqual(added[0].trackIds, ['trk-01']);

  const noDupes = addTrackToPlaylist(added, pl.id, 'trk-01');
  assert.deepEqual(noDupes[0].trackIds, ['trk-01']);

  const removed = removeTrackFromPlaylist(noDupes, pl.id, 'trk-01');
  assert.deepEqual(removed[0].trackIds, []);

  assert.deepEqual(toggleFavoriteId(['trk-01'], 'trk-02'), ['trk-01', 'trk-02']);
  assert.deepEqual(toggleFavoriteId(['trk-01', 'trk-02'], 'trk-01'), ['trk-02']);
});

test('sanitizePersistedState recovers cleanly from malformed localStorage payloads', () => {
  const fallback: PersistedLibraryState = {
    favoriteIds: ['trk-01'],
    playlists: DEFAULT_PLAYLISTS,
    volume: 0.8,
    eqPreset: 'flat',
    eqGains: [0, 0, 0, 0, 0],
  };

  assert.deepEqual(sanitizePersistedState(null, fallback), fallback);
  const sanitized = sanitizePersistedState(
    {
      favoriteIds: ['trk-03', 123],
      volume: 5,
      eqGains: [30, -20, 0, 2, 1],
    },
    fallback,
  );
  assert.deepEqual(sanitized.favoriteIds, ['trk-03']);
  assert.equal(sanitized.volume, 1);
  assert.deepEqual(sanitized.eqGains, [12, -12, 0, 2, 1]);
  assert.equal(sanitized.eqPreset, 'custom');
  assert.equal(stripFileExtension('mi_pista_maestra.flac'), 'mi_pista_maestra');
});

test('validateAudioUrl and deriveTitleFromUrl validate remote audio links cleanly', () => {
  assert.equal(validateAudioUrl('').valid, false);
  assert.equal(validateAudioUrl('ftp://example.com/a.mp3').valid, false);
  assert.equal(validateAudioUrl('no-es-url').valid, false);

  const ok = validateAudioUrl('https://cdn.example.org/musica/tema%20libre.ogg');
  assert.equal(ok.valid, true);
  assert.equal(deriveTitleFromUrl(ok.normalizedUrl!), 'tema libre');
});

import { getActiveLyricIndex, parseLrc } from './lyrics';

test('parseLrc parses timestamps, handles multi-tag lines, and sorts chronologically', () => {
  const sample = [
    '[ar:Daft Punk]',
    '[ti:Get Lucky]',
    '[00:19.52] All ends with beginnings',
    '[00:07.14] Like the legend of the phoenix',
    '[00:30.00][01:00.50] Up all night to get lucky',
    '[00:40.00]   ',
  ].join('\n');

  const lines = parseLrc(sample);
  assert.equal(lines.length, 4);
  assert.equal(lines[0].text, 'Like the legend of the phoenix');
  assert.ok(Math.abs(lines[0].timeSec - 7.14) < 0.001);
  assert.equal(lines[2].text, 'Up all night to get lucky');
  assert.equal(lines[3].timeSec, 60.5);
});

test('getActiveLyricIndex tracks current playback timestamp accurately', () => {
  const lines = parseLrc('[00:05.00] Linea uno\n[00:12.50] Linea dos\n[00:20.00] Linea tres');
  assert.equal(getActiveLyricIndex(lines, 1.0), -1);
  assert.equal(getActiveLyricIndex(lines, 5.0), 0);
  assert.equal(getActiveLyricIndex(lines, 12.4), 1);
  assert.equal(getActiveLyricIndex(lines, 25.0), 2);
});

test('sanitizePersistedState preserves valid savedStreamTracks and drops invalid entries', () => {
  const fallback: PersistedLibraryState = {
    favoriteIds: [],
    playlists: DEFAULT_PLAYLISTS,
    volume: 0.8,
    eqPreset: 'flat',
    eqGains: [0, 0, 0, 0, 0],
    savedStreamTracks: [],
  };

  const sanitized = sanitizePersistedState(
    {
      savedStreamTracks: [
        {
          id: 'aud-1',
          title: 'Nueva Onda',
          artist: 'Artista Libre',
          album: 'Audius',
          genre: 'Electrónica',
          durationSec: 210,
          year: 2026,
          sourceType: 'stream',
          streamUrl: 'https://api.audius.co/v1/tracks/1/stream',
          formatLabel: 'STREAM MP3',
          sampleRateLabel: 'Audius',
        },
        { id: 'bad', sourceType: 'stream' },
      ],
    },
    fallback,
  );

  assert.equal(sanitized.savedStreamTracks?.length, 1);
  assert.equal(sanitized.savedStreamTracks?.[0].id, 'aud-1');
});

import {
  buildCleanStreamQuery,
  getGreetingByHour,
  isExactTrackMatch,
  parseDurationText,
  stripCatalogNoise,
} from './streamMatching';

test('parseDurationText converts mm:ss and hh:mm:ss durations accurately', () => {
  assert.equal(parseDurationText('4:51'), 291);
  assert.equal(parseDurationText('Anuel AA • Album • 4:51'), 291);
  assert.equal(parseDurationText('1:02:05'), 3725);
  assert.equal(parseDurationText('sin duración'), 0);
});

test('isExactTrackMatch accepts full-length matches and rejects artist mismatches or 30s previews', () => {
  assert.equal(
    isExactTrackMatch({
      targetTitle: 'Vuelve',
      targetArtist: 'Anuel AA',
      candidateTitle: 'Vuelve',
      candidateArtist: 'Anuel AA',
      candidateDurationSec: 290,
    }),
    true,
  );
  assert.equal(
    isExactTrackMatch({
      targetTitle: 'Dracula',
      targetArtist: 'Tame Impala',
      candidateTitle: 'Dracula',
      candidateArtist: 'Tame Impala',
      candidateDurationSec: 209,
    }),
    true,
  );
  assert.equal(
    isExactTrackMatch({
      targetTitle: 'Si Antes Te Hubiera Conocido',
      targetArtist: 'KAROL G',
      candidateTitle: 'Sita Ram Sita Ram',
      candidateArtist: 'Rakesh Kumar Sharma',
      candidateDurationSec: 184,
    }),
    false,
  );
  assert.equal(
    isExactTrackMatch({
      targetTitle: 'One More Time',
      targetArtist: 'Daft Punk',
      candidateTitle: 'One More Time',
      candidateArtist: 'Daft Punk',
      candidateDurationSec: 30,
    }),
    false,
  );
  assert.equal(
    isExactTrackMatch({
      targetTitle: 'La Pantera - Quiero más (Vídeo Oficial)',
      targetArtist: 'La Pantera',
      candidateTitle: 'La Pantera',
      candidateArtist: 'Sierra Norteña Sn, La Pantera',
      candidateDurationSec: 249,
    }),
    false,
  );
  assert.equal(
    isExactTrackMatch({
      targetTitle: 'Quiero más',
      targetArtist: 'La Pantera',
      targetDurationSec: 152,
      candidateTitle: 'Quiero más',
      candidateArtist: 'La Pantera',
      candidateDurationSec: 249,
    }),
    false,
  );
  assert.equal(getGreetingByHour(9), 'Buenos días');
  assert.equal(getGreetingByHour(16), 'Buenas tardes');
  assert.equal(getGreetingByHour(22), 'Buenas noches');
});

test('sanitizeCachedStreamTrack strips stale broken Quiero más stream URLs and restores real YouTube source', () => {
  const cleanedSc = sanitizeCachedStreamTrack({
    id: 'yt-OI-ofZNs5js',
    title: 'Quiero más',
    artist: 'La Pantera',
    album: 'Quiero más',
    genre: 'Urbano',
    durationSec: 10,
    year: 2026,
    sourceType: 'stream',
    streamUrl: '/api/music/sc-stream?id=2372639066',
    streamProvider: 'YouTube Music',
    isPreview: false,
    formatLabel: 'AAC 160 · Completa',
    sampleRateLabel: 'Streaming · Completa',
  });
  assert.equal(cleanedSc.streamUrl, undefined);
  assert.equal(cleanedSc.ytVideoId, 'baieKyREmJQ');
  assert.deepEqual(cleanedSc.altYtVideoIds, ['OI-ofZNs5js', 'jQPfH8uj71Q']);
  assert.equal(cleanedSc.durationSec, 152);

  const cleanedWrongSaavn = sanitizeCachedStreamTrack({
    id: 'yt-baieKyREmJQ',
    title: 'La Pantera - Quiero más (Vídeo Oficial)',
    artist: 'La Pantera',
    album: 'La Pantera - Quiero más (Vídeo Oficial)',
    genre: 'Urbano',
    durationSec: 249,
    year: 2026,
    sourceType: 'stream',
    streamUrl: 'https://aac.saavncdn.com/480/79f87cfb50fdbe6156af00d4abd7bdf4_320.mp4',
    streamProvider: 'YouTube Music',
    isPreview: false,
    formatLabel: 'AAC 320 · Completa',
    sampleRateLabel: 'Streaming HD · Completa',
  });
  assert.equal(cleanedWrongSaavn.streamUrl, undefined);
  assert.equal(cleanedWrongSaavn.ytVideoId, 'baieKyREmJQ');
  assert.deepEqual(cleanedWrongSaavn.altYtVideoIds, ['OI-ofZNs5js', 'jQPfH8uj71Q']);
  assert.equal(cleanedWrongSaavn.durationSec, 152);
});

test('sanitizePersistedState keeps savedStreamTracks with ytVideoId even without direct streamUrl', () => {
  const fallback: PersistedLibraryState = {
    favoriteIds: [],
    playlists: DEFAULT_PLAYLISTS,
    volume: 0.8,
    eqPreset: 'flat',
    eqGains: [0, 0, 0, 0, 0],
    savedStreamTracks: [],
  };

  const sanitized = sanitizePersistedState(
    {
      savedStreamTracks: [
        {
          id: 'yt-JseJETvMtHY',
          title: 'BAILE INoLVIDABLE',
          artist: 'Bad Bunny',
          album: 'DeBÍ TiRAR MáS FOToS',
          genre: 'YouTube Music',
          durationSec: 368,
          year: 2025,
          sourceType: 'stream',
          ytVideoId: 'JseJETvMtHY',
          formatLabel: 'YT MUSIC · Completa',
          sampleRateLabel: 'YouTube Music · Completa',
        },
      ],
    },
    fallback,
  );

  assert.equal(sanitized.savedStreamTracks?.length, 1);
  assert.equal(sanitized.savedStreamTracks?.[0].ytVideoId, 'JseJETvMtHY');
});

test('formatHumanTimeSpan renders seconds, minutes, and hours cleanly', () => {
  assert.equal(formatHumanTimeSpan(0), '0m');
  assert.equal(formatHumanTimeSpan(45), '45s');
  assert.equal(formatHumanTimeSpan(1800), '30m');
  assert.equal(formatHumanTimeSpan(3600), '1h');
  assert.equal(formatHumanTimeSpan(64500), '17h 55m');
});

test('computeListeningStats aggregates total time, streaks, sessions, loyalty, and range scopes', () => {
  const dayMs = 86_400_000;
  const now = new Date('2026-12-18T17:15:00').getTime();
  const yesterday = now - dayMs;
  const twoMonthsAgo = now - 60 * dayMs;

  const events: ListeningEvent[] = [
    {
      id: 'e1',
      trackId: 't-pantera',
      title: 'PREGUNTAS',
      artist: 'La Pantera',
      album: 'FILIPENSES',
      genre: 'Urbano',
      durationSec: 117,
      listenedSec: 117,
      dateKey: toLocalDateKey(now),
      hour: 17,
      playedAtMs: now - 300_000,
    },
    {
      id: 'e2',
      trackId: 't-pantera',
      title: 'PREGUNTAS',
      artist: 'La Pantera',
      album: 'FILIPENSES',
      genre: 'Urbano',
      durationSec: 117,
      listenedSec: 117,
      dateKey: toLocalDateKey(now),
      hour: 17,
      playedAtMs: now - 150_000,
    },
    {
      id: 'e3',
      trackId: 't-volcan',
      title: 'HIJO DE VOLCÁN',
      artist: 'La Pantera',
      album: 'VOLCÁN',
      genre: 'Urbano',
      durationSec: 160,
      listenedSec: 160,
      dateKey: toLocalDateKey(yesterday),
      hour: 14,
      playedAtMs: yesterday,
    },
    {
      id: 'e4',
      trackId: 't-old',
      title: 'Tema Antiguo',
      artist: 'Otro Artista',
      album: 'Archivo',
      genre: 'Pop',
      durationSec: 200,
      listenedSec: 200,
      dateKey: toLocalDateKey(twoMonthsAgo),
      hour: 10,
      playedAtMs: twoMonthsAgo,
    },
  ];

  const todayStats = computeListeningStats(events, 'today', now);
  assert.equal(todayStats.totalPlays, 2);
  assert.equal(todayStats.totalSec, 234);
  assert.equal(todayStats.repeatTrackTitle, 'PREGUNTAS');
  assert.equal(todayStats.repeatStreakCount, 2);
  assert.equal(todayStats.sessionCount, 1);
  assert.equal(todayStats.loyaltyPct, 100);

  const monthStats = computeListeningStats(events, '30d', now);
  assert.equal(monthStats.totalPlays, 3);
  assert.equal(monthStats.activeDays, 2);
  assert.equal(monthStats.currentStreakDays, 2);
  assert.equal(monthStats.bestStreakDays, 2);
  assert.equal(monthStats.sessionCount, 2);

  const allStats = computeListeningStats(events, 'all', now);
  assert.equal(allStats.totalPlays, 4);
  assert.equal(allStats.uniqueArtists, 2);
  assert.equal(allStats.topArtistName, 'La Pantera');
  assert.equal(allStats.loyaltyPct, 75);
});

test('computeWrappedSummary scopes events by year, normalizes genres, and ranks tops', () => {
  const events: ListeningEvent[] = [
    {
      id: 'w1',
      trackId: 't-preguntas',
      title: 'PREGUNTAS',
      artist: 'La Pantera',
      album: 'FILIPENSES',
      genre: 'YouTube Music',
      durationSec: 180,
      listenedSec: 180,
      dateKey: '2026-03-10',
      hour: 22,
      playedAtMs: new Date(2026, 2, 10, 22, 15).getTime(),
    },
    {
      id: 'w2',
      trackId: 't-preguntas',
      title: 'PREGUNTAS',
      artist: 'La Pantera',
      album: 'FILIPENSES',
      genre: 'Urbano',
      durationSec: 180,
      listenedSec: 180,
      dateKey: '2026-03-11',
      hour: 22,
      playedAtMs: new Date(2026, 2, 11, 22, 30).getTime(),
    },
    {
      id: 'w3',
      trackId: 't-other',
      title: 'Noche Clara',
      artist: 'Quevedo',
      album: 'Buenas Noches',
      genre: 'Reguetón',
      durationSec: 200,
      listenedSec: 120,
      dateKey: '2026-04-02',
      hour: 15,
      playedAtMs: new Date(2026, 3, 2, 15, 0).getTime(),
    },
    {
      id: 'w-prev',
      trackId: 't-2025',
      title: 'Tema 2025',
      artist: 'Artista 2025',
      album: 'Archivo 2025',
      genre: 'Pop',
      durationSec: 240,
      listenedSec: 240,
      dateKey: '2025-11-20',
      hour: 10,
      playedAtMs: new Date(2025, 10, 20, 10, 0).getTime(),
    },
  ];

  const years = getAvailableWrappedYears(events, 2026);
  assert.deepEqual(years, [2026, 2025]);

  const w2026 = computeWrappedSummary(events, 2026);
  assert.equal(w2026.year, 2026);
  assert.equal(w2026.totalPlays, 3);
  assert.equal(w2026.totalSec, 480);
  assert.equal(w2026.totalMinutes, 8);
  assert.equal(w2026.activeDays, 3);
  assert.equal(w2026.bestStreakDays, 2);
  assert.equal(w2026.peakHour, 22);
  assert.equal(w2026.topTracks[0].title, 'PREGUNTAS');
  assert.equal(w2026.topArtists[0].name, 'La Pantera');
  assert.equal(
    w2026.topGenres.some((g) => g.name.toLowerCase().includes('youtube')),
    false,
  );
  assert.equal(w2026.topMonthLabel, 'Marzo');

  const wEmpty = computeWrappedSummary([], 2026);
  assert.equal(wEmpty.totalPlays, 0);
  assert.equal(wEmpty.topTracks.length, 0);
  assert.equal(wEmpty.topArtists.length, 0);
});

test('Wrapped seasonal schedule activates in early December for listeners and always for admin', () => {
  assert.equal(isWrappedSeasonActive(new Date(2026, 11, 1)), true);
  assert.equal(isWrappedSeasonActive(new Date(2026, 11, 15)), true);
  assert.equal(isWrappedSeasonActive(new Date(2026, 11, 18)), false);
  assert.equal(isWrappedSeasonActive(new Date(2026, 11, 18), true), true);
  assert.equal(isWrappedSeasonActive(new Date(2027, 11, 10)), true);
  assert.equal(isWrappedSeasonActive(new Date(2027, 0, 1)), false);
  assert.equal(isWrappedSeasonActive(new Date(2027, 6, 15)), false);
  assert.equal(isWrappedSeasonActive(new Date(2027, 6, 15), true), true);
  assert.equal(isWrappedSeasonActive(new Date(2027, 10, 30)), false);

  assert.equal(getActiveWrappedYear(new Date(2027, 11, 5)), 2027);
  assert.equal(getActiveWrappedYear(new Date(2028, 11, 1)), 2028);
  assert.equal(getActiveWrappedYear(new Date(2029, 11, 20)), 2029);
  assert.equal(getActiveWrappedYear(new Date(2030, 11, 12)), 2030);
  assert.equal(getDaysUntilWrapped(new Date(2027, 10, 30)), 1);
  assert.ok(getDaysUntilWrapped(new Date(2026, 11, 18)) > 300);
});

test('Spanish music catalog serves 68 verified artists, excludes standalone Morad, and preserves collaborator credits', () => {
  const overview = spanishCatalogStore.getOverview();
  assert.equal(overview.artistCount, 68);
  assert.equal(overview.artists.some((a) => a.slug === 'morad'), false);
  assert.equal(spanishCatalogStore.findArtist('Morad'), null);

  const quevedo = spanishCatalogStore.findArtist('Quevedo');
  assert.ok(quevedo);
  assert.ok(quevedo.releases.some((r) => r.title.toUpperCase().includes('DONDE QUIERO ESTAR')));
  assert.ok(quevedo.releases.some((r) => r.title.toUpperCase().includes('BUENAS NOCHES')));
  assert.ok(quevedo.releases.some((r) => r.title.toUpperCase().includes('EL BAIFO')));

  const jc = spanishCatalogStore.findArtist('JC Reyes');
  assert.ok(jc);
  assert.ok(jc.releases.some((r) => r.title.toUpperCase().includes('KM 33')));
  assert.ok(jc.releases.some((r) => r.title.toUpperCase().includes('NACER DE NUEVO')));

  const aitana = spanishCatalogStore.findArtist('Aitana');
  assert.ok(aitana);
  assert.ok(aitana.releases.some((r) => r.title.toUpperCase().includes('11 RAZONES')));
  assert.ok(aitana.releases.some((r) => r.title.toUpperCase().includes('ALPHA')));
  assert.ok(aitana.releases.some((r) => r.title.toUpperCase().includes('CUARTO AZUL')));

  const searchMoradCredit = spanishCatalogStore.searchSongs('DESDE 0', 10);
  const desde0 = searchMoradCredit.tracks.find((x) => x.track.title.toUpperCase() === 'DESDE 0');
  assert.ok(desde0);
  assert.ok(desde0.track.collaborators.some((c) => c.toLowerCase() === 'morad'));
});

test('Latin America & Caribbean catalog serves 21 countries, 20 genres, preserves Portuguese titles, and links collaborations', () => {
  const overview = latinCatalogStore.getOverview();
  assert.ok(overview.artistCount >= 240);
  assert.equal(overview.countries.length, 21);
  assert.equal(overview.genres.length, 20);
  assert.ok(overview.countries.includes('Brasil'));
  assert.ok(overview.countries.includes('Haití y Caribe francófono'));
  assert.ok(overview.genres.includes('Corridos tumbados'));
  assert.ok(overview.genres.includes('Funk brasileño'));

  const badBunny = latinCatalogStore.findArtist('Bad Bunny');
  assert.ok(badBunny);
  assert.equal(badBunny.country, 'Puerto Rico');
  assert.ok(badBunny.releases.some((r) => r.title.toUpperCase().includes('UN VERANO SIN TI')));

  const anitta = latinCatalogStore.findArtist('Anitta');
  assert.ok(anitta);
  assert.equal(anitta.country, 'Brasil');
  assert.ok(anitta.genres.includes('Funk brasileño'));
  assert.ok(
    anitta.releases.some((r) =>
      r.tracks.some((t) => /envolver|vai malandra|beijinha|funk/i.test(t.title)),
    ),
  );

  const wyclef = latinCatalogStore.findArtist('Wyclef Jean');
  assert.ok(wyclef);
  assert.equal(wyclef.country, 'Haití y Caribe francófono');

  const collabs = latinCatalogStore.getCollaborationsAndSingles({ kind: 'collabs', limit: 20 });
  assert.ok(collabs.length > 0);
  assert.ok(collabs.every((item) => item.track.collaborators.length > 0));
});

test('stripCatalogNoise removes edition/live suffixes and buildCleanStreamQuery preserves strict variant safety', () => {
  assert.equal(stripCatalogNoise('Geografía (Remasterizado 2024)'), 'Geografía');
  assert.equal(
    stripCatalogNoise('La Senda del Tiempo - Gira 40 Aniversario (En Directo)'),
    'La Senda del Tiempo',
  );
  assert.equal(stripCatalogNoise('Ama De Mi Sol (A COLORS SHOW)'), 'Ama De Mi Sol');
  assert.equal(stripCatalogNoise('Numa Ilha (Ao Vivo)'), 'Numa Ilha');
  assert.equal(stripCatalogNoise('Al Aire (feat. Carles Benavent)'), 'Al Aire');
  assert.equal(stripCatalogNoise('El Burrito Sabanero (Remix 2026)'), 'El Burrito Sabanero (Remix 2026)');

  const cleanQ = buildCleanStreamQuery('Geografía (Remasterizado 2024)', 'La Oreja de Van Gogh');
  assert.ok(cleanQ.includes('geografia'));
  assert.ok(!cleanQ.includes('remasterizado'));
  assert.ok(!cleanQ.includes('2024'));

  // Variant safety remains enforced by isExactTrackMatch
  assert.equal(
    isExactTrackMatch({
      targetTitle: 'Geografía',
      targetArtist: 'La Oreja de Van Gogh',
      candidateTitle: 'Geografía (Slowed + Reverb)',
      candidateArtist: 'La Oreja de Van Gogh',
      candidateDurationSec: 230,
    }),
    false,
  );
  assert.equal(
    isExactTrackMatch({
      targetTitle: 'Geografía',
      targetArtist: 'La Oreja de Van Gogh',
      candidateTitle: 'Geografía (En Directo)',
      candidateArtist: 'La Oreja de Van Gogh',
      candidateDurationSec: 230,
    }),
    false,
  );
  // Real-world SoundCloud DJ/remix/mashup regressions (Jukiar, TUCHAT, LA GRACIOSA, LOVE)
  assert.equal(
    isExactTrackMatch({
      targetTitle: 'Jukiar',
      targetArtist: 'Clarent y Quevedo',
      candidateTitle: 'Jukiar x IA (Vikmax Intro) - Quevedo, Clarent | FREE DOWLOAD',
      candidateArtist: 'VIKMAX',
      candidateDurationSec: 183,
    }),
    false,
  );
  assert.equal(
    isExactTrackMatch({
      targetTitle: 'TUCHAT',
      targetArtist: 'Quevedo',
      candidateTitle: 'Quevedo - Tuchat (Jesús Fernández y Andrés Honrubia Dirty Short)',
      candidateArtist: 'AndresHonrubia',
      candidateDurationSec: 200,
    }),
    false,
  );
  assert.equal(
    isExactTrackMatch({
      targetTitle: 'LA GRACIOSA',
      targetArtist: 'Quevedo y Elvis Crespo',
      candidateTitle: 'ENTRE LA PLAYA ELLA Y YO X LA GRACIOSA QUEVEDO',
      candidateArtist: 'Cristian Mañas',
      candidateDurationSec: 236,
    }),
    false,
  );
  assert.equal(
    isExactTrackMatch({
      targetTitle: 'LOVE',
      targetArtist: 'Clarent',
      candidateTitle: 'Clarent - Love (Audio Dañao)',
      candidateArtist: 'Lxstxr66',
      candidateDurationSec: 120,
    }),
    false,
  );
});
