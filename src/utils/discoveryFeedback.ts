/*
 * SPDX-License-Identifier: GPL-3.0-or-later
 * Copyright (C) 2026 Colaboradores de MeloDix
 */

import type { DiscoveryMoodId, QueueVarietyMode, Top100CountryCode, Track } from '../types/music';

export interface SkipRecord {
  count: number;
  artistKey: string;
  lastMs: number;
}

export interface DiscoveryFeedbackState {
  dislikedTrackIds: string[];
  dislikedSignatures: string[];
  skippedTracks: Record<string, SkipRecord>;
  queueVarietyMode: QueueVarietyMode;
  selectedTopCountry: Top100CountryCode;
  selectedMood: DiscoveryMoodId;
}

export const DISCOVERY_FEEDBACK_KEY = 'melodix_discovery_feedback_v1';

export const TOP100_COUNTRIES: Array<{
  code: Top100CountryCode;
  label: string;
  shortLabel: string;
  flag: string;
}> = [
  { code: 'es', label: 'España', shortLabel: 'España', flag: '🇪🇸' },
  { code: 'mx', label: 'México', shortLabel: 'México', flag: '🇲🇽' },
  { code: 'ar', label: 'Argentina', shortLabel: 'Argentina', flag: '🇦🇷' },
  { code: 'co', label: 'Colombia', shortLabel: 'Colombia', flag: '🇨🇴' },
  { code: 'cl', label: 'Chile', shortLabel: 'Chile', flag: '🇨🇱' },
  { code: 'pe', label: 'Perú', shortLabel: 'Perú', flag: '🇵🇪' },
  { code: 'us', label: 'EE. UU.', shortLabel: 'EE. UU.', flag: '🇺🇸' },
  { code: 'br', label: 'Brasil', shortLabel: 'Brasil', flag: '🇧🇷' },
  { code: 'pt', label: 'Portugal', shortLabel: 'Portugal', flag: '🇵🇹' },
  { code: 'gb', label: 'Reino Unido', shortLabel: 'R. Unido', flag: '🇬🇧' },
  { code: 'fr', label: 'Francia', shortLabel: 'Francia', flag: '🇫🇷' },
  { code: 'it', label: 'Italia', shortLabel: 'Italia', flag: '🇮🇹' },
  { code: 'de', label: 'Alemania', shortLabel: 'Alemania', flag: '🇩🇪' },
  { code: 'jp', label: 'Japón', shortLabel: 'Japón', flag: '🇯🇵' },
  { code: 'kr', label: 'Corea del Sur', shortLabel: 'Corea', flag: '🇰🇷' },
];

export const DISCOVERY_MOODS: Array<{
  id: DiscoveryMoodId;
  label: string;
  labelEn: string;
  description: string;
  keywords: string[];
}> = [
  {
    id: 'auto',
    label: 'Automático',
    labelEn: 'Auto',
    description: 'Según la hora',
    keywords: [],
  },
  {
    id: 'chill',
    label: 'Chill',
    labelEn: 'Chill',
    description: 'Suave y relajado',
    keywords: ['chill', 'lo-fi', 'lofi', 'ambient', 'acoustic', 'acustico', 'ballad', 'balada', 'indie', 'r&b', 'soul', 'jazz', 'soft'],
  },
  {
    id: 'energy',
    label: 'Energía',
    labelEn: 'Energy',
    description: 'Ritmo alto y motivador',
    keywords: ['rock', 'electronic', 'electronica', 'edm', 'dance', 'house', 'trap', 'rap', 'hip-hop', 'hip hop', 'workout', 'funk', 'metal', 'punk'],
  },
  {
    id: 'focus',
    label: 'Concentrarme',
    labelEn: 'Focus',
    description: 'Tranquilo para estudiar',
    keywords: ['instrumental', 'ambient', 'classical', 'clasica', 'piano', 'lo-fi', 'lofi', 'soundtrack', 'jazz', 'chill', 'acoustic'],
  },
  {
    id: 'party',
    label: 'Fiesta',
    labelEn: 'Party',
    description: 'Para subir el ánimo',
    keywords: ['regueton', 'reggaeton', 'urbano', 'latin', 'latino', 'pop', 'dance', 'salsa', 'bachata', 'dembow', 'funk', 'disco', 'house', 'party'],
  },
  {
    id: 'night',
    label: 'Noche',
    labelEn: 'Night',
    description: 'Vibes de madrugada',
    keywords: ['r&b', 'soul', 'chill', 'indie', 'trap', 'synth', 'night', 'ambient', 'balada', 'alternative', 'alternativo', 'slow'],
  },
];

export function normalizeDiscoveryText(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

export function getTrackDiscoverySignature(track: Pick<Track, 'artist' | 'title'>): string {
  return `${normalizeDiscoveryText(track.artist || '')}::${normalizeDiscoveryText(track.title || '')}`;
}

export function createDefaultDiscoveryFeedback(): DiscoveryFeedbackState {
  return {
    dislikedTrackIds: [],
    dislikedSignatures: [],
    skippedTracks: {},
    queueVarietyMode: 'balanced',
    selectedTopCountry: 'es',
    selectedMood: 'auto',
  };
}

export function loadDiscoveryFeedback(): DiscoveryFeedbackState {
  const defaults = createDefaultDiscoveryFeedback();
  if (typeof window === 'undefined') return defaults;
  try {
    const raw = window.localStorage.getItem(DISCOVERY_FEEDBACK_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as Partial<DiscoveryFeedbackState>;
    const validVariety: QueueVarietyMode[] = ['favorites', 'balanced', 'discover'];
    const validMoods: DiscoveryMoodId[] = ['auto', 'chill', 'energy', 'focus', 'party', 'night'];
    const validCountryCodes = new Set(TOP100_COUNTRIES.map((c) => c.code));

    return {
      dislikedTrackIds: Array.isArray(parsed.dislikedTrackIds)
        ? parsed.dislikedTrackIds.filter((s): s is string => typeof s === 'string').slice(-400)
        : [],
      dislikedSignatures: Array.isArray(parsed.dislikedSignatures)
        ? parsed.dislikedSignatures.filter((s): s is string => typeof s === 'string').slice(-400)
        : [],
      skippedTracks:
        parsed.skippedTracks && typeof parsed.skippedTracks === 'object'
          ? parsed.skippedTracks
          : {},
      queueVarietyMode:
        parsed.queueVarietyMode && validVariety.includes(parsed.queueVarietyMode)
          ? parsed.queueVarietyMode
          : 'balanced',
      selectedTopCountry:
        parsed.selectedTopCountry && validCountryCodes.has(parsed.selectedTopCountry)
          ? parsed.selectedTopCountry
          : 'es',
      selectedMood:
        parsed.selectedMood && validMoods.includes(parsed.selectedMood)
          ? parsed.selectedMood
          : 'auto',
    };
  } catch {
    return defaults;
  }
}

export function saveDiscoveryFeedback(state: DiscoveryFeedbackState): void {
  if (typeof window === 'undefined') return;
  try {
    // Prune skippedTracks to latest 250 entries so localStorage stays tiny
    const entries = Object.entries(state.skippedTracks);
    let skippedTracks = state.skippedTracks;
    if (entries.length > 250) {
      entries.sort((a, b) => b[1].lastMs - a[1].lastMs);
      skippedTracks = Object.fromEntries(entries.slice(0, 250));
    }
    const payload: DiscoveryFeedbackState = {
      ...state,
      dislikedTrackIds: state.dislikedTrackIds.slice(-400),
      dislikedSignatures: state.dislikedSignatures.slice(-400),
      skippedTracks,
    };
    window.localStorage.setItem(DISCOVERY_FEEDBACK_KEY, JSON.stringify(payload));
  } catch {
    // Ignore storage quota errors
  }
}

export function isTrackDisliked(
  track: Pick<Track, 'id' | 'artist' | 'title'>,
  state?: DiscoveryFeedbackState | null,
): boolean {
  if (!state) return false;
  if (state.dislikedTrackIds.includes(track.id)) return true;
  const sig = getTrackDiscoverySignature(track);
  return sig !== '::' && state.dislikedSignatures.includes(sig);
}

export function recordTrackSkipInState(
  state: DiscoveryFeedbackState,
  track: Pick<Track, 'id' | 'artist' | 'title'>,
): DiscoveryFeedbackState {
  const sig = getTrackDiscoverySignature(track);
  if (!sig || sig === '::') return state;
  const artistKey = normalizeDiscoveryText(track.artist || '');
  const prev = state.skippedTracks[sig];
  const nextCount = (prev?.count ?? 0) + 1;
  return {
    ...state,
    skippedTracks: {
      ...state.skippedTracks,
      [sig]: {
        count: nextCount,
        artistKey,
        lastMs: Date.now(),
      },
    },
  };
}

export function toggleDislikeTrackInState(
  state: DiscoveryFeedbackState,
  track: Pick<Track, 'id' | 'artist' | 'title'>,
): { next: DiscoveryFeedbackState; disliked: boolean } {
  const sig = getTrackDiscoverySignature(track);
  const already = isTrackDisliked(track, state);
  if (already) {
    return {
      disliked: false,
      next: {
        ...state,
        dislikedTrackIds: state.dislikedTrackIds.filter((id) => id !== track.id),
        dislikedSignatures: state.dislikedSignatures.filter((s) => s !== sig),
      },
    };
  }
  const nextIds = state.dislikedTrackIds.includes(track.id)
    ? state.dislikedTrackIds
    : [...state.dislikedTrackIds, track.id];
  const nextSigs =
    sig !== '::' && !state.dislikedSignatures.includes(sig)
      ? [...state.dislikedSignatures, sig]
      : state.dislikedSignatures;
  return {
    disliked: true,
    next: {
      ...state,
      dislikedTrackIds: nextIds,
      dislikedSignatures: nextSigs,
    },
  };
}

export function getTrackSkipPenalty(
  track: Pick<Track, 'artist' | 'title'>,
  state?: DiscoveryFeedbackState | null,
): number {
  if (!state) return 0;
  const sig = getTrackDiscoverySignature(track);
  const rec = state.skippedTracks[sig];
  if (!rec) return 0;
  const ageDays = Math.max(0, (Date.now() - rec.lastMs) / (24 * 60 * 60 * 1000));
  const decay = ageDays > 21 ? 0.45 : ageDays > 7 ? 0.75 : 1;
  return Math.min(48, rec.count * 16) * decay;
}

export function getArtistSkipPenalty(
  artist: string,
  state?: DiscoveryFeedbackState | null,
): number {
  if (!state) return 0;
  const key = normalizeDiscoveryText(artist || '');
  if (!key) return 0;
  let total = 0;
  for (const rec of Object.values(state.skippedTracks)) {
    if (rec.artistKey === key) {
      total += rec.count;
    }
  }
  return Math.min(26, total * 4.5);
}

export function resolveActiveMoodByHour(hour: number, selectedMood: DiscoveryMoodId): Exclude<DiscoveryMoodId, 'auto'> {
  if (selectedMood !== 'auto') return selectedMood;
  if (hour >= 6 && hour < 12) return 'energy';
  if (hour >= 12 && hour < 18) return 'focus';
  if (hour >= 18 && hour < 22) return 'party';
  return 'night';
}

export function getTimePeriodLabel(hour: number): { label: string; subtitle: string; gradientClass: string } {
  if (hour >= 6 && hour < 12) {
    return {
      label: 'Arranque de mañana',
      subtitle: 'Ritmo fresco para empezar el día',
      gradientClass: 'from-[#451A03]/90 via-[#2E1065]/80 to-[#110C20]',
    };
  }
  if (hour >= 12 && hour < 18) {
    return {
      label: 'Sesión de tarde',
      subtitle: 'Selección equilibrada para acompañarte',
      gradientClass: 'from-[#1E1B4B]/90 via-[#311560]/80 to-[#110C20]',
    };
  }
  if (hour >= 18 && hour < 22) {
    return {
      label: 'Tarde-noche con ritmo',
      subtitle: 'Temas arriba para desconectar',
      gradientClass: 'from-[#581C87]/90 via-[#4A044E]/75 to-[#110C20]',
    };
  }
  return {
    label: 'Modo noche',
    subtitle: 'Ambiente tranquilo de madrugada',
    gradientClass: 'from-[#0F172A]/95 via-[#1E1B4B]/85 to-[#090612]',
  };
}

export function getRelativeReleaseLabel(releaseDate: string): string {
  if (!releaseDate) return 'Reciente';
  const parsed = new Date(`${releaseDate}T12:00:00`);
  if (Number.isNaN(parsed.getTime())) return releaseDate.slice(0, 4);
  const diffDays = Math.floor((Date.now() - parsed.getTime()) / (24 * 60 * 60 * 1000));
  if (diffDays <= 0) return 'Hoy';
  if (diffDays === 1) return 'Ayer';
  if (diffDays < 7) return `Hace ${diffDays} días`;
  if (diffDays < 30) {
    const weeks = Math.max(1, Math.floor(diffDays / 7));
    return weeks === 1 ? 'Hace 1 sem' : `Hace ${weeks} sem`;
  }
  if (diffDays < 365) {
    const months = Math.max(1, Math.floor(diffDays / 30));
    return months === 1 ? 'Hace 1 mes' : `Hace ${months} meses`;
  }
  return releaseDate.slice(0, 4);
}
