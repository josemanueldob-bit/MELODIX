/*
 * SPDX-License-Identifier: GPL-3.0-or-later
 * Copyright (C) 2026 Colaboradores de MeloDix
 */

import type { Track } from '../types/music';
import { isElectronDesktop } from './platform';

const STORAGE_KEY = 'melodix_discord_rpc_v1';
const CLIENT_ID_RE = /^\d{15,22}$/;
const DEFAULT_APP_URL = 'https://github.com/josemanueldob-bit/MELODIX';

export type DiscordRpcConnectionState =
  | 'unsupported'
  | 'disabled'
  | 'missing_client_id'
  | 'connecting'
  | 'waiting_discord'
  | 'connected'
  | 'error';

export interface DiscordRpcStatus {
  state: DiscordRpcConnectionState;
  clientIdConfigured: boolean;
  error: string | null;
}

export interface DiscordRpcConfig {
  enabled: boolean;
  clientId: string;
}

export interface DiscordPresencePayload {
  title: string;
  artist: string;
  album: string;
  coverUrl?: string;
  durationSec: number;
  positionSec: number;
  isPlaying: boolean;
  trackUrl?: string;
  trackButtonLabel?: string;
  appUrl?: string;
  appButtonLabel?: string;
}

interface DiscordDesktopBridge {
  isElectron?: boolean;
  setDiscordConfig?: (config: DiscordRpcConfig) => Promise<DiscordRpcStatus>;
  updateDiscordPresence?: (payload: DiscordPresencePayload) => Promise<void> | void;
  clearDiscordPresence?: () => Promise<void> | void;
  getDiscordStatus?: () => Promise<DiscordRpcStatus>;
  onDiscordStatusChange?: (callback: (status: DiscordRpcStatus) => void) => () => void;
}

export const DEFAULT_DISCORD_RPC_CONFIG: DiscordRpcConfig = {
  enabled: false,
  clientId: '',
};

export function isValidDiscordClientId(value: string): boolean {
  return CLIENT_ID_RE.test(value.trim());
}

function getDesktopBridge(): DiscordDesktopBridge | null {
  if (typeof window === 'undefined') return null;
  const bridge = (window as unknown as { melodixDesktop?: DiscordDesktopBridge }).melodixDesktop;
  return bridge?.isElectron ? bridge : null;
}

export function loadDiscordRpcConfig(): DiscordRpcConfig {
  if (typeof window === 'undefined') return DEFAULT_DISCORD_RPC_CONFIG;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_DISCORD_RPC_CONFIG;
    const parsed = JSON.parse(raw) as Partial<DiscordRpcConfig>;
    return {
      enabled: Boolean(parsed?.enabled),
      clientId: typeof parsed?.clientId === 'string' ? parsed.clientId.trim() : '',
    };
  } catch {
    return DEFAULT_DISCORD_RPC_CONFIG;
  }
}

export function saveDiscordRpcConfig(config: DiscordRpcConfig): DiscordRpcConfig {
  const normalized: DiscordRpcConfig = {
    enabled: Boolean(config.enabled),
    clientId: typeof config.clientId === 'string' ? config.clientId.trim() : '',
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

export function resolvePublicCoverUrl(rawCover?: string): string | undefined {
  if (!rawCover || typeof rawCover !== 'string') return undefined;
  let candidate = rawCover.trim();
  if (!candidate) return undefined;

  if (candidate.startsWith('/api/music/cover?url=')) {
    try {
      const parsed = new URL(candidate, 'http://localhost');
      const unwrapped = parsed.searchParams.get('url');
      if (unwrapped) candidate = unwrapped.trim();
    } catch {
      return undefined;
    }
  }

  if (candidate.length > 256) return undefined;
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol === 'https:') {
      return candidate;
    }
  } catch {
    // Ignore non-absolute URLs
  }
  return undefined;
}

export async function applyDiscordRpcConfig(config: DiscordRpcConfig): Promise<DiscordRpcStatus> {
  const bridge = getDesktopBridge();
  if (!bridge || typeof bridge.setDiscordConfig !== 'function') {
    return {
      state: isElectronDesktop() ? 'disabled' : 'unsupported',
      clientIdConfigured: isValidDiscordClientId(config.clientId),
      error: null,
    };
  }
  return bridge.setDiscordConfig(config);
}

export async function getDiscordRpcStatus(): Promise<DiscordRpcStatus> {
  const bridge = getDesktopBridge();
  if (!bridge || typeof bridge.getDiscordStatus !== 'function') {
    return {
      state: isElectronDesktop() ? 'disabled' : 'unsupported',
      clientIdConfigured: false,
      error: null,
    };
  }
  return bridge.getDiscordStatus();
}

export function subscribeDiscordRpcStatus(
  callback: (status: DiscordRpcStatus) => void,
): () => void {
  const bridge = getDesktopBridge();
  if (!bridge || typeof bridge.onDiscordStatusChange !== 'function') {
    callback({
      state: isElectronDesktop() ? 'disabled' : 'unsupported',
      clientIdConfigured: false,
      error: null,
    });
    return () => {};
  }
  return bridge.onDiscordStatusChange(callback);
}

export function syncDiscordPresence(params: {
  track: Track | null;
  isPlaying: boolean;
  positionSec: number;
  durationSec?: number;
  enabled: boolean;
}): void {
  const bridge = getDesktopBridge();
  if (!bridge) return;
  if (!params.enabled || !params.track) {
    if (typeof bridge.clearDiscordPresence === 'function') {
      void bridge.clearDiscordPresence();
    }
    return;
  }
  if (typeof bridge.updateDiscordPresence !== 'function') return;

  const { track } = params;
  const coverUrl = resolvePublicCoverUrl(track.coverUrl);
  const trackUrl =
    track.ytVideoId && /^[A-Za-z0-9_-]{6,20}$/.test(track.ytVideoId)
      ? `https://music.youtube.com/watch?v=${encodeURIComponent(track.ytVideoId)}`
      : undefined;

  const payload: DiscordPresencePayload = {
    title: track.title || 'MeloDix',
    artist: track.artist || 'Artista desconocido',
    album: track.album || 'MeloDix',
    coverUrl,
    durationSec: Math.max(0, Math.floor(params.durationSec ?? track.durationSec ?? 0)),
    positionSec: Math.max(0, Math.floor(params.positionSec || 0)),
    isPlaying: Boolean(params.isPlaying),
    trackUrl,
    trackButtonLabel: 'Escuchar en YouTube',
    appUrl: DEFAULT_APP_URL,
    appButtonLabel: 'Abrir en MeloDix',
  };

  void bridge.updateDiscordPresence(payload);
}

export function clearDiscordPresence(): void {
  const bridge = getDesktopBridge();
  if (bridge && typeof bridge.clearDiscordPresence === 'function') {
    void bridge.clearDiscordPresence();
  }
}
