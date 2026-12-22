/*
 * SPDX-License-Identifier: GPL-3.0-or-later
 * Copyright (C) 2026 Colaboradores de MeloDix
 */

const STORAGE_KEY = 'melodix_audio_pro_v1';

export const EQ10_FREQUENCIES: ReadonlyArray<{ frequency: number; label: string }> = [
  { frequency: 31, label: '31 Hz' },
  { frequency: 62, label: '62 Hz' },
  { frequency: 125, label: '125 Hz' },
  { frequency: 250, label: '250 Hz' },
  { frequency: 500, label: '500 Hz' },
  { frequency: 1000, label: '1 kHz' },
  { frequency: 2000, label: '2 kHz' },
  { frequency: 4000, label: '4 kHz' },
  { frequency: 8000, label: '8 kHz' },
  { frequency: 16000, label: '16 kHz' },
];

export type Eq10Gains = [
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
];

export interface Eq10Preset {
  id: string;
  name: string;
  gains: Eq10Gains;
}

export const EQ10_PRESETS: ReadonlyArray<Eq10Preset> = [
  { id: 'flat', name: 'Plano', gains: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { id: 'electronic', name: 'Electrónica', gains: [4.5, 4, 2, -0.5, -1.5, 0.5, 2, 3.5, 4.5, 4] },
  { id: 'acoustic', name: 'Acústica', gains: [2.5, 2, 1.5, 1, 0.5, 1.5, 2.5, 3, 2.5, 2] },
  { id: 'deep_bass', name: 'Graves Profundos', gains: [7, 6, 4.5, 2, 0, -1, -1, 0, 1, 1.5] },
  { id: 'vocal', name: 'Vocal', gains: [-2.5, -2, -0.5, 1.5, 3.5, 4, 3.5, 2, 1, 0.5] },
  { id: 'rock', name: 'Rock', gains: [4, 3.5, 2, -0.5, -1, 0.5, 2.5, 3.5, 4, 3.5] },
  { id: 'hiphop', name: 'Urbano / Hip-Hop', gains: [6, 5, 3.5, 0.5, -1, -0.5, 1.5, 2, 3, 2.5] },
  { id: 'loudness', name: 'Volumen nocturno', gains: [5, 4, 2, 0, -1, -0.5, 0.5, 2, 4, 4.5] },
];

export interface AutoEqProfile {
  id: string;
  brand: string;
  model: string;
  target: string;
  gains: Eq10Gains;
}

/**
 * Curated Harman-inspired 10-band compensation curves for popular headphones & earbuds.
 */
export const AUTOEQ_PROFILES: ReadonlyArray<AutoEqProfile> = [
  { id: 'airpods-pro-2', brand: 'Apple', model: 'AirPods Pro (2.ª gen)', target: 'Harman IE', gains: [1, 1.5, 0.5, -1, -0.5, 0.5, 1.5, 1, 2, 1.5] },
  { id: 'airpods-3', brand: 'Apple', model: 'AirPods (3.ª gen)', target: 'Harman IE', gains: [4, 3.5, 1.5, 0, -0.5, 1, 2, 1.5, 1, 1.5] },
  { id: 'airpods-max', brand: 'Apple', model: 'AirPods Max', target: 'Harman OE', gains: [1.5, 1, -0.5, -1, 0.5, 1.5, 2, 1, 0.5, 1] },
  { id: 'sony-wh-1000xm5', brand: 'Sony', model: 'WH-1000XM5', target: 'Harman OE', gains: [-2, -3, -3.5, -1.5, 1, 2, 2.5, 1.5, 1, 0.5] },
  { id: 'sony-wh-1000xm4', brand: 'Sony', model: 'WH-1000XM4', target: 'Harman OE', gains: [-2.5, -4, -4, -2, 0.5, 2.5, 3, 2, 1.5, 1] },
  { id: 'sony-wf-1000xm5', brand: 'Sony', model: 'WF-1000XM5', target: 'Harman IE', gains: [-1, -1.5, -2, -1, 0.5, 1.5, 2.5, 2, 1.5, 1] },
  { id: 'bose-qc-ultra', brand: 'Bose', model: 'QuietComfort Ultra', target: 'Harman OE', gains: [-1.5, -2.5, -2, -0.5, 1, 1.5, 2, 1.5, 0.5, 0] },
  { id: 'bose-qc45', brand: 'Bose', model: 'QuietComfort 45', target: 'Harman OE', gains: [1, 0.5, -1, -1.5, 0.5, 1.5, 1, -2.5, -1, 0.5] },
  { id: 'senn-momentum-4', brand: 'Sennheiser', model: 'Momentum 4', target: 'Harman OE', gains: [-2, -3, -2.5, -1, 1, 2, 2, 1, 0.5, 1] },
  { id: 'senn-hd600', brand: 'Sennheiser', model: 'HD 600', target: 'Harman OE', gains: [5, 3.5, 1, -0.5, -0.5, 0, -1, 0.5, 1, 1.5] },
  { id: 'senn-hd650', brand: 'Sennheiser', model: 'HD 650', target: 'Harman OE', gains: [5.5, 4, 1, -1, -0.5, 0.5, 1, 1.5, 2, 2] },
  { id: 'jbl-tune-760nc', brand: 'JBL', model: 'Tune 760NC', target: 'Harman OE', gains: [0, -1, -1.5, 0, 1, 1.5, 2, 1, -0.5, 0] },
  { id: 'jbl-live-660nc', brand: 'JBL', model: 'Live 660NC', target: 'Harman OE', gains: [-1, -2, -2, -0.5, 1, 2, 2.5, 1.5, 0.5, 0.5] },
  { id: 'galaxy-buds2-pro', brand: 'Samsung', model: 'Galaxy Buds2 Pro', target: 'Harman IE', gains: [0, -0.5, -1, -0.5, 0, 0.5, 1, -1.5, -2, -0.5] },
  { id: 'galaxy-buds3-pro', brand: 'Samsung', model: 'Galaxy Buds3 Pro', target: 'Harman IE', gains: [-0.5, -1, -1, 0, 0.5, 1, 1.5, -1, -1.5, 0] },
  { id: 'beats-studio-pro', brand: 'Beats', model: 'Studio Pro', target: 'Harman OE', gains: [0, -0.5, -1.5, -1, 0.5, 1.5, 1, 0.5, 1, 1.5] },
  { id: 'ath-m50x', brand: 'Audio-Technica', model: 'ATH-M50x', target: 'Harman OE', gains: [1, 0, -2, -2.5, 1.5, 2, 1, -1, -1.5, -0.5] },
  { id: 'nothing-ear-2', brand: 'Nothing', model: 'Ear (2)', target: 'Harman IE', gains: [-1.5, -2, -1.5, -0.5, 1, 1.5, 1, -1, -2, -1] },
  { id: 'marshall-major-iv', brand: 'Marshall', model: 'Major IV', target: 'Harman OE', gains: [-1, -2.5, -3.5, -1.5, 1.5, 2.5, 2, -0.5, -1.5, 0] },
  { id: 'hyperx-cloud-ii', brand: 'HyperX', model: 'Cloud II', target: 'Harman OE', gains: [1.5, 1, -1.5, -1, 1, 1.5, 0.5, -2.5, -1, 1] },
];

export type DynamicProfile = 'soft' | 'normal' | 'loud';

export interface AudioProConfig {
  crossfadeSec: number; // 0 = disabled, 1..12s
  normalizeVolume: boolean;
  dynamicProfile: DynamicProfile;
  skipSilence: boolean;
  canvasBackground: boolean;
  eq10Gains: Eq10Gains;
  eq10PresetId: string;
  autoEqId: string | null;
}

export const DEFAULT_AUDIO_PRO_CONFIG: AudioProConfig = {
  crossfadeSec: 0,
  normalizeVolume: false,
  dynamicProfile: 'normal',
  skipSilence: false,
  canvasBackground: true,
  eq10Gains: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  eq10PresetId: 'flat',
  autoEqId: null,
};

function sanitizeDynamicProfile(raw: unknown): DynamicProfile {
  if (raw === 'soft' || raw === 'normal' || raw === 'loud') return raw;
  return 'normal';
}

/**
 * Automatic anti-clipping preamp attenuation (in dB, <= 0) based on the highest boosted EQ band.
 */
export function computeEqPreampDb(gains: readonly number[]): number {
  let maxBoost = 0;
  for (let i = 0; i < gains.length; i += 1) {
    const g = Number(gains[i]);
    if (Number.isFinite(g) && g > maxBoost) {
      maxBoost = g;
    }
  }
  if (maxBoost <= 0.25) return 0;
  return -Math.min(12, Math.round(maxBoost * 0.85 * 10) / 10);
}

function sanitizeGains(raw: unknown): Eq10Gains {
  if (!Array.isArray(raw)) return [0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
  const out = new Array<number>(10);
  for (let i = 0; i < 10; i += 1) {
    const val = Number(raw[i]);
    out[i] = Number.isFinite(val) ? Math.max(-12, Math.min(12, Math.round(val * 2) / 2)) : 0;
  }
  return out as Eq10Gains;
}

export function loadAudioProConfig(): AudioProConfig {
  if (typeof window === 'undefined') return DEFAULT_AUDIO_PRO_CONFIG;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_AUDIO_PRO_CONFIG;
    const parsed = JSON.parse(raw) as Partial<AudioProConfig>;
    const crossfadeRaw = Number(parsed.crossfadeSec);
    return {
      crossfadeSec: Number.isFinite(crossfadeRaw) ? Math.max(0, Math.min(12, Math.round(crossfadeRaw))) : 0,
      normalizeVolume: Boolean(parsed.normalizeVolume),
      dynamicProfile: sanitizeDynamicProfile(parsed.dynamicProfile),
      skipSilence: Boolean(parsed.skipSilence),
      canvasBackground: parsed.canvasBackground !== undefined ? Boolean(parsed.canvasBackground) : true,
      eq10Gains: sanitizeGains(parsed.eq10Gains),
      eq10PresetId: typeof parsed.eq10PresetId === 'string' && parsed.eq10PresetId ? parsed.eq10PresetId : 'flat',
      autoEqId: typeof parsed.autoEqId === 'string' && parsed.autoEqId ? parsed.autoEqId : null,
    };
  } catch {
    return DEFAULT_AUDIO_PRO_CONFIG;
  }
}

export function saveAudioProConfig(config: AudioProConfig): AudioProConfig {
  const normalized: AudioProConfig = {
    crossfadeSec: Math.max(0, Math.min(12, Math.round(config.crossfadeSec || 0))),
    normalizeVolume: Boolean(config.normalizeVolume),
    dynamicProfile: sanitizeDynamicProfile(config.dynamicProfile),
    skipSilence: Boolean(config.skipSilence),
    canvasBackground: Boolean(config.canvasBackground),
    eq10Gains: sanitizeGains(config.eq10Gains),
    eq10PresetId: config.eq10PresetId || 'flat',
    autoEqId: config.autoEqId || null,
  };
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(normalized));
    } catch {
      // Ignore storage quota issues
    }
  }
  return normalized;
}
