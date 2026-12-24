/*
 * SPDX-License-Identifier: GPL-3.0-or-later
 * Copyright (C) 2026 Colaboradores de MeloDix
 */

export type AudioQualityPref = 'auto' | 'high' | 'data';
export type StreamProviderKey = 'saavn' | 'ytmusic' | 'sc' | 'audius';

const QUALITY_PREF_KEY = 'melodix_audio_quality_pref_v1';
const DEGRADED_COOLDOWN_MS = 90 * 1000;
const BUFFER_PRESSURE_WINDOW_MS = 45 * 1000;
let recentBufferingTimestamps: number[] = [];

export function recordStreamBuffering(): void {
  const now = Date.now();
  recentBufferingTimestamps = recentBufferingTimestamps.filter((ts) => now - ts < BUFFER_PRESSURE_WINDOW_MS);
  recentBufferingTimestamps.push(now);
}

export function getBufferPressureLevel(): 0 | 1 | 2 {
  const now = Date.now();
  recentBufferingTimestamps = recentBufferingTimestamps.filter((ts) => now - ts < BUFFER_PRESSURE_WINDOW_MS);
  if (recentBufferingTimestamps.length >= 3) return 2;
  if (recentBufferingTimestamps.length >= 2) return 1;
  return 0;
}

interface ProviderHealth {
  failures: number;
  lastFailureMs: number;
  avgLatencyMs: number;
  lastSuccessMs: number;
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
    lastSuccessMs: Date.now(),
  });
}

export function recordProviderSlowOrFail(provider: StreamProviderKey, hardFailure = false): void {
  const prev = providerHealthMap.get(provider) ?? {
    failures: 0,
    lastFailureMs: 0,
    avgLatencyMs: 0,
    lastSuccessMs: 0,
  };
  const withinWindow = Date.now() - prev.lastFailureMs < DEGRADED_COOLDOWN_MS;
  const failures = (withinWindow ? prev.failures : 0) + (hardFailure ? 2 : 1);
  providerHealthMap.set(provider, {
    failures,
    lastFailureMs: Date.now(),
    avgLatencyMs: prev.avgLatencyMs,
    lastSuccessMs: prev.lastSuccessMs,
  });
}

export function isProviderDegraded(provider: StreamProviderKey): boolean {
  const entry = providerHealthMap.get(provider);
  if (!entry || entry.failures < 2) return false;
  return Date.now() - entry.lastFailureMs < DEGRADED_COOLDOWN_MS;
}

function hasRecentHighLatency(): boolean {
  const now = Date.now();
  for (const [provider, entry] of providerHealthMap.entries()) {
    if (isProviderDegraded(provider)) return true;
    if (entry.avgLatencyMs >= 2600 && now - entry.lastSuccessMs < DEGRADED_COOLDOWN_MS) {
      return true;
    }
  }
  return false;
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
  recommendedBitrateKbps: 96 | 160 | 320;
  isSlowOrMetered: boolean;
  isWeakSignal: boolean;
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
  const highLatency = hasRecentHighLatency();
  const bufferPressure = getBufferPressureLevel();
  const isVeryWeakSignal =
    eff === 'slow-2g' || eff === '2g' || (downlink > 0 && downlink < 1.6) || rtt >= 350 || bufferPressure >= 2;
  const isWeakSignal =
    isVeryWeakSignal || eff === '3g' || (downlink > 0 && downlink < 2.6) || rtt >= 250 || bufferPressure >= 1;
  const isSlow = isWeakSignal || highLatency;
  const isSlowOrMetered = saveData || isSlow || isCellular;

  if (pref === 'high') {
    return {
      effectiveQuality: 'high',
      recommendedBitrateKbps: 320,
      isSlowOrMetered,
      isWeakSignal,
      saveData,
      online,
      label: 'Alta (320 kbps)',
    };
  }
  if (pref === 'data') {
    const bitrate: 96 | 160 = isVeryWeakSignal ? 96 : 160;
    return {
      effectiveQuality: 'data',
      recommendedBitrateKbps: bitrate,
      isSlowOrMetered: true,
      isWeakSignal,
      saveData,
      online,
      label: bitrate === 96 ? 'Ahorro de datos · Señal muy débil (96 kbps)' : 'Ahorro de datos (160 kbps)',
    };
  }

  // 'auto': 320 kbps on Wi-Fi / good signal, 160 kbps on cellular / weak signal / buffer pressure / Data Saver,
  // 96 kbps on very weak signal (2–3 bars / highway) or repeated stalls so audio keeps playing smoothly.
  const effectiveQuality: 'high' | 'data' = isSlowOrMetered ? 'data' : 'high';
  const recommendedBitrateKbps: 96 | 160 | 320 =
    effectiveQuality === 'high' ? 320 : isVeryWeakSignal ? 96 : 160;

  return {
    effectiveQuality,
    recommendedBitrateKbps,
    isSlowOrMetered,
    isWeakSignal,
    saveData,
    online,
    label:
      recommendedBitrateKbps === 320
        ? 'Automática · Alta (Wi-Fi)'
        : recommendedBitrateKbps === 96
          ? 'Automática · Señal débil (96 kbps)'
          : bufferPressure >= 1
            ? 'Automática · Evitando cortes (160 kbps)'
            : saveData
              ? 'Automática · Ahorro de datos (160 kbps)'
              : isWeakSignal
                ? 'Automática · Poca señal (160 kbps)'
                : highLatency
                  ? 'Automática · Latencia alta (160 kbps)'
                  : 'Automática · Datos móviles (160 kbps)',
  };
}

function rewriteSaavnBitrate(
  streamUrl: string,
  rewriter: (rawUrl: string) => string | null,
): string | null {
  if (!streamUrl) return null;
  if (streamUrl.startsWith('/api/music/stream?')) {
    try {
      const qIdx = streamUrl.indexOf('?');
      const params = new URLSearchParams(streamUrl.slice(qIdx + 1));
      const inner = params.get('url');
      if (!inner || !/saavncdn\.com|jiosaavn/i.test(inner)) return null;
      const nextInner = rewriter(inner);
      if (!nextInner || nextInner === inner) return null;
      params.set('url', nextInner);
      return `/api/music/stream?${params.toString()}`;
    } catch {
      return null;
    }
  }
  if (!/saavncdn\.com|jiosaavn/i.test(streamUrl)) return null;
  const next = rewriter(streamUrl);
  return next && next !== streamUrl ? next : null;
}

/**
 * Adjusts JioSaavn CDN bitrate suffix based on active quality preference (`_320.mp4` <-> `_160.mp4` <-> `_96.mp4`).
 * Handles both direct URLs and proxied `/api/music/stream?url=...` URLs. Leaves other URLs untouched.
 */
export function pickStreamUrlForQuality(
  streamUrl: string,
  quality: 'high' | 'data',
  bitrateKbps?: 96 | 160 | 320,
): string {
  const rewritten = rewriteSaavnBitrate(streamUrl, (raw) => {
    if (quality === 'data') {
      const target: 96 | 160 =
        bitrateKbps === 96 || bitrateKbps === 160
          ? bitrateKbps
          : getNetworkQualityInfo().recommendedBitrateKbps === 96
            ? 96
            : 160;
      if (target === 96) {
        return raw.replace(/_(?:320|160)(\.(?:mp4|m4a))(\?|$)/i, '_96$1$2');
      }
      return raw.replace(/_320(\.(?:mp4|m4a))(\?|$)/i, '_160$1$2');
    }
    return raw.replace(/_(?:96|160)(\.(?:mp4|m4a))(\?|$)/i, '_320$1$2');
  });
  return rewritten ?? streamUrl;
}

/**
 * Steps a JioSaavn stream URL down one bitrate tier for fast retry recovery on weak mobile data.
 * Handles both direct URLs and proxied `/api/music/stream?url=...` URLs.
 * Returns null if the URL cannot be stepped down further.
 */
export function stepDownStreamBitrate(streamUrl: string): string | null {
  return rewriteSaavnBitrate(streamUrl, (raw) => {
    if (/_320(\.(?:mp4|m4a))(\?|$)/i.test(raw)) {
      return raw.replace(/_320(\.(?:mp4|m4a))(\?|$)/i, '_160$1$2');
    }
    if (/_160(\.(?:mp4|m4a))(\?|$)/i.test(raw)) {
      return raw.replace(/_160(\.(?:mp4|m4a))(\?|$)/i, '_96$1$2');
    }
    return null;
  });
}

export function shouldAllowTempPreload(pref: AudioQualityPref = loadAudioQualityPref()): boolean {
  const info = getNetworkQualityInfo(pref);
  if (!info.online) return false;
  if (info.saveData) return false;
  // Keep lightweight (96/160 kbps) upcoming preload active even on 2G/3G so tunnels and highway drops don't cut playback.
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
