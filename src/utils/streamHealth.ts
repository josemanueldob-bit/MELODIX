/*
 * SPDX-License-Identifier: GPL-3.0-or-later
 * Copyright (C) 2026 Colaboradores de MeloDix
 */

export type AudioQualityPref = 'auto' | 'high' | 'data';
export type StreamProviderKey = 'saavn' | 'ytmusic' | 'sc' | 'audius';

const QUALITY_PREF_KEY = 'melodix_audio_quality_pref_v1';
const DEGRADED_COOLDOWN_MS = 90 * 1000;

interface ProviderHealth {
  failures: number;
  lastFailureMs: number;
  avgLatencyMs: number;
}

const providerHealthMap = new Map<StreamProviderKey, ProviderHealth>();

export function detectStreamProviderKey(streamUrl?: string, fallback?: string): StreamProviderKey {
  const url = (streamUrl || '').toLowerCase();
  if (url.includes('/api/music/sc-stream') || url.includes('sndcdn')) return 'sc';
  if (url.includes('audius')) return 'audius';
  if (url.includes('saavncdn') || url.includes('jiosaavn') || url.includes('aac.saavncdn')) return 'saavn';
  if (fallback === 'Audius') return 'audius';
  if (fallback === 'JioSaavn') return 'saavn';
  return 'ytmusic';
}

export function recordProviderSuccess(provider: StreamProviderKey, latencyMs?: number): void {
  const prev = providerHealthMap.get(provider);
  const nextAvg =
    typeof latencyMs === 'number' && Number.isFinite(latencyMs) && latencyMs > 0
      ? prev && prev.avgLatencyMs > 0
        ? Math.round(prev.avgLatencyMs * 0.7 + latencyMs * 0.3)
        : Math.round(latencyMs)
      : prev?.avgLatencyMs ?? 0;
  providerHealthMap.set(provider, {
    failures: 0,
    lastFailureMs: 0,
    avgLatencyMs: nextAvg,
  });
}

export function recordProviderSlowOrFail(provider: StreamProviderKey, hardFailure = false): void {
  const prev = providerHealthMap.get(provider) ?? { failures: 0, lastFailureMs: 0, avgLatencyMs: 0 };
  const withinWindow = Date.now() - prev.lastFailureMs < DEGRADED_COOLDOWN_MS;
  const failures = (withinWindow ? prev.failures : 0) + (hardFailure ? 2 : 1);
  providerHealthMap.set(provider, {
    failures,
    lastFailureMs: Date.now(),
    avgLatencyMs: prev.avgLatencyMs,
  });
}

export function isProviderDegraded(provider: StreamProviderKey): boolean {
  const entry = providerHealthMap.get(provider);
  if (!entry || entry.failures < 2) return false;
  return Date.now() - entry.lastFailureMs < DEGRADED_COOLDOWN_MS;
}

/**
 * Returns snappy adaptive stall timeouts. Degraded providers fail over faster so users never stare at silence.
 */
export function getAdaptiveStreamFailoverMs(params: {
  provider: StreamProviderKey;
  isHidden: boolean;
}): { softTimeoutMs: number; hardTimeoutMs: number } {
  const { provider, isHidden } = params;
  if (isHidden) {
    return { softTimeoutMs: 11000, hardTimeoutMs: 18000 };
  }
  const degraded = isProviderDegraded(provider);
  if (degraded) {
    return { softTimeoutMs: 1800, hardTimeoutMs: 3600 };
  }
  if (provider === 'sc') {
    return { softTimeoutMs: 3600, hardTimeoutMs: 6800 };
  }
  return { softTimeoutMs: 2800, hardTimeoutMs: 5500 };
}

interface NetworkInformationLike {
  type?: string;
  effectiveType?: string;
  downlink?: number;
  rtt?: number;
  saveData?: boolean;
  addEventListener?: (type: string, listener: () => void) => void;
  removeEventListener?: (type: string, listener: () => void) => void;
}

export function getNetworkConnection(): NetworkInformationLike | null {
  if (typeof navigator === 'undefined') return null;
  const nav = navigator as unknown as {
    connection?: NetworkInformationLike;
    mozConnection?: NetworkInformationLike;
    webkitConnection?: NetworkInformationLike;
  };
  return nav.connection ?? nav.mozConnection ?? nav.webkitConnection ?? null;
}

export function loadAudioQualityPref(): AudioQualityPref {
  if (typeof window === 'undefined') return 'auto';
  try {
    const raw = window.localStorage.getItem(QUALITY_PREF_KEY);
    if (raw === 'high' || raw === 'data' || raw === 'auto') return raw;
  } catch {
    // Ignore storage error
  }
  return 'auto';
}

export function saveAudioQualityPref(pref: AudioQualityPref): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(QUALITY_PREF_KEY, pref);
  } catch {
    // Ignore storage error
  }
}

export function getNetworkQualityInfo(pref: AudioQualityPref = loadAudioQualityPref()): {
  effectiveQuality: 'high' | 'data';
  isSlowOrMetered: boolean;
  saveData: boolean;
  online: boolean;
  label: string;
} {
  const online = typeof navigator === 'undefined' ? true : navigator.onLine !== false;
  const conn = getNetworkConnection();
  const saveData = Boolean(conn?.saveData);
  const eff = (conn?.effectiveType || '').toLowerCase();
  const connType = (conn?.type || '').toLowerCase();

  const isCellular = connType === 'cellular' || connType === 'wimax';
  const downlink = typeof conn?.downlink === 'number' && Number.isFinite(conn.downlink) ? conn.downlink : 0;
  const rtt = typeof conn?.rtt === 'number' && Number.isFinite(conn.rtt) ? conn.rtt : 0;
  const isWeakSignal = (downlink > 0 && downlink < 2.5) || rtt >= 250;
  const isSlow = eff === 'slow-2g' || eff === '2g' || eff === '3g' || isWeakSignal;
  const isSlowOrMetered = saveData || isSlow || isCellular;

  if (pref === 'high') {
    return {
      effectiveQuality: 'high',
      isSlowOrMetered,
      saveData,
      online,
      label: 'Alta (320 kbps)',
    };
  }
  if (pref === 'data') {
    return {
      effectiveQuality: 'data',
      isSlowOrMetered: true,
      saveData,
      online,
      label: 'Ahorro de datos (160 kbps)',
    };
  }

  // 'auto': high quality (320 kbps) on Wi-Fi / good signal, faster start (160 kbps) on cellular / weak signal / Data Saver
  const effectiveQuality: 'high' | 'data' = isSlowOrMetered ? 'data' : 'high';
  return {
    effectiveQuality,
    isSlowOrMetered,
    saveData,
    online,
    label:
      effectiveQuality === 'high'
        ? 'Automática · Alta (Wi-Fi)'
        : saveData
          ? 'Automática · Ahorro de datos (160 kbps)'
          : isWeakSignal || isSlow
            ? 'Automática · Poca señal (160 kbps)'
            : 'Automática · Datos móviles (160 kbps)',
  };
}

/**
 * Adjusts JioSaavn CDN bitrate suffix based on active quality preference (`_320.mp4` <-> `_160.mp4`).
 * Leaves other URLs untouched.
 */
export function pickStreamUrlForQuality(streamUrl: string, quality: 'high' | 'data'): string {
  if (!streamUrl) return streamUrl;
  if (!/saavncdn\.com|jiosaavn/i.test(streamUrl)) return streamUrl;
  if (quality === 'data') {
    return streamUrl.replace(/_320(\.(?:mp4|m4a))(\?|$)/i, '_160$1$2');
  }
  return streamUrl.replace(/_(?:96|160)(\.(?:mp4|m4a))(\?|$)/i, '_320$1$2');
}

export function shouldAllowTempPreload(pref: AudioQualityPref = loadAudioQualityPref()): boolean {
  const info = getNetworkQualityInfo(pref);
  if (!info.online) return false;
  if (info.saveData) return false;
  const conn = getNetworkConnection();
  const eff = (conn?.effectiveType || '').toLowerCase();
  if (eff === 'slow-2g' || eff === '2g') return false;
  return true;
}

/**
 * Returns true only when on an unmetered/Wi-Fi (or fast non-cellular desktop) connection
 * suitable for quietly auto-caching favorite tracks in the background.
 */
export function isWifiForAutoCache(): boolean {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return false;
  const conn = getNetworkConnection();
  if (conn?.saveData) return false;
  const connType = (conn?.type || '').toLowerCase();
  if (connType === 'cellular' || connType === 'wimax' || connType === 'bluetooth' || connType === 'none') {
    return false;
  }
  const eff = (conn?.effectiveType || '').toLowerCase();
  if (eff === 'slow-2g' || eff === '2g' || eff === '3g') return false;
  if (connType === 'wifi' || connType === 'ethernet') return true;
  // Browsers without connection.type (e.g. Safari/desktop Chrome): require fast non-slow signal
  const downlink = typeof conn?.downlink === 'number' && Number.isFinite(conn.downlink) ? conn.downlink : 0;
  const rtt = typeof conn?.rtt === 'number' && Number.isFinite(conn.rtt) ? conn.rtt : 0;
  if ((downlink > 0 && downlink < 2.5) || rtt >= 250) return false;
  return true;
}
