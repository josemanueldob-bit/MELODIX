/*
 * SPDX-License-Identifier: GPL-3.0-or-later
 * Copyright (C) 2026 Colaboradores de Sonata Libre
 */

import type { EqPreset, Playlist, Track } from '../types/music';

export const EQ_FREQUENCIES: { frequency: number; label: string }[] = [
  { frequency: 60, label: '60 Hz' },
  { frequency: 230, label: '230 Hz' },
  { frequency: 910, label: '910 Hz' },
  { frequency: 3600, label: '3.6 kHz' },
  { frequency: 14000, label: '14 kHz' },
];

export const EQ_PRESETS: EqPreset[] = [
  { id: 'flat', name: 'Plano', gains: [0, 0, 0, 0, 0] },
  { id: 'electronic', name: 'Electrónica', gains: [4.5, 2, -1, 3, 4.5] },
  { id: 'acoustic', name: 'Acústica', gains: [2.5, 1.5, 0.5, 2.5, 3] },
  { id: 'deep_bass', name: 'Graves Profundos', gains: [7, 4.5, 0, -1, 1] },
  { id: 'vocal', name: 'Vocal', gains: [-2, 0.5, 4, 3.5, 1.5] },
];

export const CATALOG_TRACKS: Track[] = [
  {
    id: 'trk-01',
    title: 'Onda Portadora',
    artist: 'Estudio Meridiano',
    album: 'Horizonte Análogo',
    genre: 'Electrónica',
    durationSec: 144,
    year: 2026,
    coverUrl: '/src/assets/images/album_horizonte_analogo_1797581882199.jpg',
    sourceType: 'synth',
    formatLabel: 'SÍNTESIS PCM',
    sampleRateLabel: '48 kHz',
    composition: {
      bpm: 118,
      chords: [
        [57, 60, 64, 67], // Am7
        [53, 57, 60, 64], // Fmaj7
        [48, 55, 60, 64], // C
        [55, 59, 62, 67], // G6
      ],
      melody: [69, null, 72, 76, null, 74, 72, null, 67, null, 72, 76, 79, null, 76, 72],
      bass: [45, null, 45, null, 41, null, 41, null, 36, null, 36, null, 43, null, 43, 45],
      leadWave: 'triangle',
      padWave: 'sawtooth',
      cutoffHz: 1850,
      hasKick: true,
      hasHat: true,
      hasSnare: false,
    },
  },
  {
    id: 'trk-02',
    title: 'Deriva de Fase',
    artist: 'Estudio Meridiano',
    album: 'Horizonte Análogo',
    genre: 'Ambient',
    durationSec: 160,
    year: 2026,
    coverUrl: '/src/assets/images/album_horizonte_analogo_1797581882199.jpg',
    sourceType: 'synth',
    formatLabel: 'SÍNTESIS PCM',
    sampleRateLabel: '48 kHz',
    composition: {
      bpm: 96,
      chords: [
        [50, 57, 62, 65], // Dm9
        [46, 53, 58, 62], // Bbmaj7
        [48, 55, 60, 64], // C
        [45, 52, 57, 60], // Am7
      ],
      melody: [69, null, null, 74, null, 72, null, 69, 65, null, null, 69, null, 72, null, null],
      bass: [38, null, null, null, 34, null, null, null, 36, null, null, null, 33, null, null, null],
      leadWave: 'sine',
      padWave: 'triangle',
      cutoffHz: 1200,
      hasKick: false,
      hasHat: false,
      hasSnare: false,
    },
  },
  {
    id: 'trk-03',
    title: 'Lluvia en Hormigón',
    artist: 'Clara Vesper',
    album: 'Bruma Nocturna',
    genre: 'Downtempo',
    durationSec: 136,
    year: 2025,
    coverUrl: '/src/assets/images/album_bruma_nocturna_1797581887662.jpg',
    sourceType: 'synth',
    formatLabel: 'SÍNTESIS PCM',
    sampleRateLabel: '48 kHz',
    composition: {
      bpm: 88,
      chords: [
        [52, 55, 59, 62], // Em7
        [48, 52, 55, 59], // Cmaj7
        [45, 48, 52, 55], // Am7
        [47, 51, 54, 59], // B7
      ],
      melody: [71, null, 67, null, 64, 67, null, 71, 74, null, 72, null, 71, null, 66, null],
      bass: [40, null, null, 40, 36, null, null, 36, 33, null, null, 33, 35, null, 39, null],
      leadWave: 'sine',
      padWave: 'sawtooth',
      cutoffHz: 1100,
      hasKick: true,
      hasHat: true,
      hasSnare: true,
    },
  },
  {
    id: 'trk-04',
    title: 'Luz de Sodio',
    artist: 'Clara Vesper',
    album: 'Bruma Nocturna',
    genre: 'Downtempo',
    durationSec: 152,
    year: 2025,
    coverUrl: '/src/assets/images/album_bruma_nocturna_1797581887662.jpg',
    sourceType: 'synth',
    formatLabel: 'SÍNTESIS PCM',
    sampleRateLabel: '48 kHz',
    composition: {
      bpm: 94,
      chords: [
        [53, 56, 60, 63], // Fm7
        [49, 53, 56, 60], // Dbmaj7
        [51, 55, 58, 63], // Eb6
        [48, 52, 55, 60], // C
      ],
      melody: [68, null, 72, 75, null, 72, 68, null, 70, null, 73, 75, 79, null, 75, null],
      bass: [41, null, 41, null, 37, null, 37, null, 39, null, 39, null, 36, null, 39, null],
      leadWave: 'triangle',
      padWave: 'triangle',
      cutoffHz: 1450,
      hasKick: true,
      hasHat: true,
      hasSnare: true,
    },
  },
  {
    id: 'trk-05',
    title: 'Preludio en Re Menor',
    artist: 'Cuarteto del Sur',
    album: 'Cuerdas Australes',
    genre: 'Neoclásica',
    durationSec: 168,
    year: 2025,
    coverUrl: '/src/assets/images/album_cuerdas_australes_1797581882856.jpg',
    sourceType: 'synth',
    formatLabel: 'SÍNTESIS PCM',
    sampleRateLabel: '48 kHz',
    composition: {
      bpm: 76,
      chords: [
        [50, 53, 57, 62], // Dm
        [46, 50, 53, 58], // Bb
        [43, 46, 50, 55], // Gm
        [45, 49, 52, 57], // A
      ],
      melody: [62, 65, 69, 74, 72, 69, 65, 62, 67, 70, 74, 70, 69, 67, 64, 61],
      bass: [38, null, null, null, 34, null, null, null, 31, null, null, null, 33, null, null, null],
      leadWave: 'sawtooth',
      padWave: 'triangle',
      cutoffHz: 950,
      hasKick: false,
      hasHat: false,
      hasSnare: false,
    },
  },
  {
    id: 'trk-06',
    title: 'Arco y Madera',
    artist: 'Cuarteto del Sur',
    album: 'Cuerdas Australes',
    genre: 'Acústica',
    durationSec: 132,
    year: 2025,
    coverUrl: '/src/assets/images/album_cuerdas_australes_1797581882856.jpg',
    sourceType: 'synth',
    formatLabel: 'SÍNTESIS PCM',
    sampleRateLabel: '48 kHz',
    composition: {
      bpm: 84,
      chords: [
        [48, 52, 55, 60], // C
        [55, 59, 62, 67], // G
        [57, 60, 64, 69], // Am
        [53, 57, 60, 65], // F
      ],
      melody: [64, 67, 72, null, 71, 67, 62, null, 69, 72, 76, null, 72, 69, 65, null],
      bass: [36, null, 43, null, 43, null, 38, null, 45, null, 40, null, 41, null, 36, null],
      leadWave: 'triangle',
      padWave: 'sine',
      cutoffHz: 1300,
      hasKick: false,
      hasHat: false,
      hasSnare: false,
    },
  },
  {
    id: 'trk-07',
    title: 'Secuencia Cuatro',
    artist: 'Taller Modular',
    album: 'Pulso Modular',
    genre: 'Minimal',
    durationSec: 140,
    year: 2026,
    coverUrl: '/src/assets/images/album_pulso_modular_1797581883531.jpg',
    sourceType: 'synth',
    formatLabel: 'SÍNTESIS PCM',
    sampleRateLabel: '48 kHz',
    composition: {
      bpm: 126,
      chords: [
        [45, 52, 57, 60], // Am
        [45, 52, 57, 62], // Asus4
        [41, 48, 53, 57], // Fmaj7
        [43, 50, 55, 59], // G
      ],
      melody: [57, 64, 69, 64, 57, 67, 64, 60, 53, 60, 65, 60, 55, 62, 67, 62],
      bass: [33, 33, 45, 33, 33, 33, 45, 33, 29, 29, 41, 29, 31, 31, 43, 31],
      leadWave: 'square',
      padWave: 'sawtooth',
      cutoffHz: 2100,
      hasKick: true,
      hasHat: true,
      hasSnare: true,
    },
  },
  {
    id: 'trk-08',
    title: 'Filtro Resonante',
    artist: 'Taller Modular',
    album: 'Pulso Modular',
    genre: 'Electrónica',
    durationSec: 156,
    year: 2026,
    coverUrl: '/src/assets/images/album_pulso_modular_1797581883531.jpg',
    sourceType: 'synth',
    formatLabel: 'SÍNTESIS PCM',
    sampleRateLabel: '48 kHz',
    composition: {
      bpm: 122,
      chords: [
        [48, 55, 58, 63], // Cm7
        [44, 51, 56, 60], // Abmaj7
        [46, 53, 58, 62], // Bb
        [43, 50, 55, 59], // G
      ],
      melody: [63, null, 67, 70, 75, null, 70, 67, 68, null, 72, 75, 74, null, 71, 67],
      bass: [36, 48, 36, 36, 32, 44, 32, 32, 34, 46, 34, 34, 31, 43, 31, 35],
      leadWave: 'sawtooth',
      padWave: 'triangle',
      cutoffHz: 2350,
      hasKick: true,
      hasHat: true,
      hasSnare: true,
    },
  },
  {
    id: 'trk-09',
    title: 'Horizonte 2026',
    artist: 'Vega & Cía',
    album: 'Latitud 2026',
    genre: 'Synthwave',
    durationSec: 164,
    year: 2026,
    coverUrl: '/src/assets/images/album_horizonte_analogo_1797581882199.jpg',
    sourceType: 'synth',
    formatLabel: 'SÍNTESIS PCM',
    sampleRateLabel: '48 kHz',
    composition: {
      bpm: 112,
      chords: [
        [57, 60, 64, 69], // Am
        [53, 57, 60, 65], // F
        [48, 52, 55, 60], // C
        [55, 59, 62, 67], // G
      ],
      melody: [76, null, 72, 74, 76, null, 79, 76, 72, null, 74, 76, 74, null, 71, 67],
      bass: [45, 45, 45, 45, 41, 41, 41, 41, 36, 36, 36, 36, 43, 43, 43, 43],
      leadWave: 'sawtooth',
      padWave: 'sawtooth',
      cutoffHz: 2200,
      hasKick: true,
      hasHat: true,
      hasSnare: true,
    },
  },
  {
    id: 'trk-10',
    title: 'Neón del Sur',
    artist: 'Vega & Cía',
    album: 'Latitud 2026',
    genre: 'Synthwave',
    durationSec: 150,
    year: 2026,
    coverUrl: '/src/assets/images/album_pulso_modular_1797581883531.jpg',
    sourceType: 'synth',
    formatLabel: 'SÍNTESIS PCM',
    sampleRateLabel: '48 kHz',
    composition: {
      bpm: 108,
      chords: [
        [52, 55, 59, 64], // Em
        [48, 52, 55, 60], // C
        [50, 54, 57, 62], // D
        [47, 51, 54, 59], // B
      ],
      melody: [71, 74, 76, null, 74, 71, 67, null, 69, 72, 74, null, 71, null, 66, null],
      bass: [40, 40, 52, 40, 36, 36, 48, 36, 38, 38, 50, 38, 35, 35, 47, 35],
      leadWave: 'triangle',
      padWave: 'sawtooth',
      cutoffHz: 1950,
      hasKick: true,
      hasHat: true,
      hasSnare: true,
    },
  },
  {
    id: 'trk-11',
    title: 'Café y Vinilo',
    artist: 'Nora Lento',
    album: 'Frecuencia Lo-Fi',
    genre: 'Lo-Fi',
    durationSec: 138,
    year: 2026,
    coverUrl: '/src/assets/images/album_bruma_nocturna_1797581887662.jpg',
    sourceType: 'synth',
    formatLabel: 'SÍNTESIS PCM',
    sampleRateLabel: '48 kHz',
    composition: {
      bpm: 78,
      chords: [
        [53, 57, 60, 64], // Fmaj7
        [52, 55, 59, 62], // Em7
        [50, 53, 57, 60], // Dm7
        [48, 52, 55, 59], // Cmaj7
      ],
      melody: [69, null, 72, null, 71, null, 67, null, 65, null, 69, 67, 64, null, null, null],
      bass: [41, null, null, 41, 40, null, null, 40, 38, null, null, 38, 36, null, 43, null],
      leadWave: 'sine',
      padWave: 'triangle',
      cutoffHz: 850,
      hasKick: true,
      hasHat: true,
      hasSnare: true,
    },
  },
  {
    id: 'trk-12',
    title: 'Tarde de Domingo',
    artist: 'Nora Lento',
    album: 'Frecuencia Lo-Fi',
    genre: 'Lo-Fi',
    durationSec: 146,
    year: 2026,
    coverUrl: '/src/assets/images/album_bruma_nocturna_1797581887662.jpg',
    sourceType: 'synth',
    formatLabel: 'SÍNTESIS PCM',
    sampleRateLabel: '48 kHz',
    composition: {
      bpm: 82,
      chords: [
        [50, 53, 57, 60], // Dm7
        [55, 59, 62, 65], // G7
        [48, 52, 55, 59], // Cmaj7
        [45, 48, 52, 55], // Am7
      ],
      melody: [65, null, 69, 72, null, 71, 67, null, 64, 67, 71, null, 69, null, 64, null],
      bass: [38, null, null, 38, 43, null, null, 43, 36, null, null, 36, 33, null, 38, null],
      leadWave: 'triangle',
      padWave: 'sine',
      cutoffHz: 920,
      hasKick: true,
      hasHat: false,
      hasSnare: true,
    },
  },
  {
    id: 'trk-13',
    title: 'Ritmo Nocturno',
    artist: 'Colectivo Metro',
    album: 'Código Urbano',
    genre: 'Urbano',
    durationSec: 158,
    year: 2026,
    coverUrl: '/src/assets/images/album_pulso_modular_1797581883531.jpg',
    sourceType: 'synth',
    formatLabel: 'SÍNTESIS PCM',
    sampleRateLabel: '48 kHz',
    composition: {
      bpm: 96,
      chords: [
        [48, 51, 55, 58], // Cm7
        [44, 48, 51, 55], // Abmaj7
        [46, 50, 53, 58], // Bb
        [43, 47, 50, 55], // G
      ],
      melody: [67, null, 70, 67, null, 63, 67, null, 68, null, 70, 72, 74, null, 71, null],
      bass: [36, null, null, 36, null, 36, 39, null, 32, null, null, 34, null, 31, null, 35],
      leadWave: 'square',
      padWave: 'triangle',
      cutoffHz: 1550,
      hasKick: true,
      hasHat: true,
      hasSnare: true,
    },
  },
  {
    id: 'trk-14',
    title: 'Sombra en la Pista',
    artist: 'Colectivo Metro',
    album: 'Código Urbano',
    genre: 'House',
    durationSec: 172,
    year: 2026,
    coverUrl: '/src/assets/images/album_horizonte_analogo_1797581882199.jpg',
    sourceType: 'synth',
    formatLabel: 'SÍNTESIS PCM',
    sampleRateLabel: '48 kHz',
    composition: {
      bpm: 124,
      chords: [
        [53, 56, 60, 63], // Fm7
        [58, 61, 65, 68], // Bbm7
        [51, 55, 58, 63], // Eb
        [48, 52, 55, 60], // C
      ],
      melody: [68, 72, null, 75, 72, null, 68, 65, 70, 73, null, 75, 79, null, 75, 72],
      bass: [41, null, 41, 44, null, 41, 46, null, 39, null, 39, 43, null, 36, 39, null],
      leadWave: 'sawtooth',
      padWave: 'triangle',
      cutoffHz: 2000,
      hasKick: true,
      hasHat: true,
      hasSnare: true,
    },
  },
  {
    id: 'trk-15',
    title: 'Madera Viva',
    artist: 'Cuarteto del Sur',
    album: 'Cuerdas Australes',
    genre: 'Acústica',
    durationSec: 148,
    year: 2026,
    coverUrl: '/src/assets/images/album_cuerdas_australes_1797581882856.jpg',
    sourceType: 'synth',
    formatLabel: 'SÍNTESIS PCM',
    sampleRateLabel: '48 kHz',
    composition: {
      bpm: 90,
      chords: [
        [55, 59, 62, 67], // G
        [50, 54, 57, 62], // D
        [52, 55, 59, 64], // Em
        [48, 52, 55, 60], // C
      ],
      melody: [71, 74, 79, null, 74, 71, 69, null, 67, 71, 74, null, 72, 69, 67, null],
      bass: [43, null, 43, null, 38, null, 38, null, 40, null, 40, null, 36, null, 38, null],
      leadWave: 'triangle',
      padWave: 'sine',
      cutoffHz: 1400,
      hasKick: false,
      hasHat: false,
      hasSnare: false,
    },
  },
  {
    id: 'trk-16',
    title: 'Órbita Abierta',
    artist: 'Taller Modular',
    album: 'Latitud 2026',
    genre: 'House',
    durationSec: 162,
    year: 2026,
    coverUrl: '/src/assets/images/album_pulso_modular_1797581883531.jpg',
    sourceType: 'synth',
    formatLabel: 'SÍNTESIS PCM',
    sampleRateLabel: '48 kHz',
    composition: {
      bpm: 120,
      chords: [
        [50, 53, 57, 60], // Dm7
        [45, 48, 52, 57], // Am7
        [46, 50, 53, 58], // Bbmaj7
        [48, 52, 55, 60], // C
      ],
      melody: [69, null, 74, 72, 69, null, 65, 69, 70, null, 74, 77, 76, null, 72, 69],
      bass: [38, 38, 50, 38, 33, 33, 45, 33, 34, 34, 46, 34, 36, 36, 48, 36],
      leadWave: 'sawtooth',
      padWave: 'triangle',
      cutoffHz: 2150,
      hasKick: true,
      hasHat: true,
      hasSnare: true,
    },
  },
];

export const DEFAULT_PLAYLISTS: Playlist[] = [
  {
    id: 'pl-novedades-2026',
    name: 'Novedades 2026',
    description: 'Tus estrenos y éxitos favoritos guardados de la red.',
    trackIds: [],
    createdAt: 1797580200000,
  },
  {
    id: 'pl-estudio-noche',
    name: 'Sesión Nocturna',
    description: 'Mezcla personal para escuchar de noche sin interrupciones.',
    trackIds: [],
    createdAt: 1797580000000,
  },
  {
    id: 'pl-acustica-pura',
    name: 'Para Repetir',
    description: 'Temas esenciales que siempre quieres tener a mano.',
    trackIds: [],
    createdAt: 1797580100000,
  },
];
