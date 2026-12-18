/*
 * SPDX-License-Identifier: GPL-3.0-or-later
 * Copyright (C) 2026 Colaboradores de MeloDix
 */

import type { RepeatMode, Track } from '../types/music';

export type MediaActionType =
  | 'play'
  | 'pause'
  | 'toggle'
  | 'next'
  | 'prev'
  | 'seek'
  | 'favorite'
  | 'repeat'
  | 'ended'
  | 'nativeError';

export interface NativePlaybackSnapshot {
  positionSec: number;
  durationSec: number;
  isPlaying: boolean;
}

interface CapacitorMediaPlugin {
  updateState?: (opts: Record<string, unknown>) => Promise<void>;
  playStream?: (opts: {
    url: string;
    positionSec?: number;
    volume?: number;
    playbackRate?: number;
    autoPlay?: boolean;
  }) => Promise<void>;
  pauseAudio?: () => Promise<void>;
  resumeAudio?: () => Promise<void>;
  seekAudio?: (opts: { positionSec: number }) => Promise<void>;
  setVolume?: (opts: { volume: number }) => Promise<void>;
  setRate?: (opts: { playbackRate: number }) => Promise<void>;
  stop?: () => Promise<void>;
  addListener?: (
    eventName: string,
    listener: (data: Record<string, unknown>) => void,
  ) => Promise<{ remove: () => Promise<void> }>;
}

interface AndroidMediaBridge {
  updateState?: (jsonPayload: string) => void;
  stop?: () => void;
}

type MediaActionHandler = (action: MediaActionType, value?: number) => void;
type PlaybackStateHandler = (snapshot: NativePlaybackSnapshot) => void;

let activeHandler: MediaActionHandler | null = null;
let activePlaybackHandler: PlaybackStateHandler | null = null;
let lastAndroidSyncAt = 0;
let lastAndroidKey = '';

function getNativeMediaPlugin(): CapacitorMediaPlugin | null {
  if (typeof window === 'undefined') return null;
  const cap = (window as unknown as {
    Capacitor?: { Plugins?: { MeloDixMedia?: CapacitorMediaPlugin } };
  }).Capacitor;
  return cap?.Plugins?.MeloDixMedia ?? null;
}

function getLegacyAndroidBridge(): AndroidMediaBridge | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as { MeloDixAndroidMedia?: AndroidMediaBridge };
  return win.MeloDixAndroidMedia ?? null;
}

export function hasNativeAudioPlayer(): boolean {
  const plugin = getNativeMediaPlugin();
  return Boolean(plugin?.playStream);
}

export function nativeAudioPlayStream(opts: {
  url: string;
  positionSec?: number;
  volume?: number;
  playbackRate?: number;
  autoPlay?: boolean;
}): void {
  const plugin = getNativeMediaPlugin();
  if (!plugin?.playStream) return;
  void plugin.playStream(opts).catch(() => {
    activeHandler?.('nativeError');
  });
}

export function nativeAudioPause(): void {
  void getNativeMediaPlugin()?.pauseAudio?.().catch(() => {});
}

export function nativeAudioResume(): void {
  void getNativeMediaPlugin()?.resumeAudio?.().catch(() => {});
}

export function nativeAudioSeek(positionSec: number): void {
  void getNativeMediaPlugin()?.seekAudio?.({ positionSec }).catch(() => {});
}

export function nativeAudioSetVolume(volume: number): void {
  void getNativeMediaPlugin()?.setVolume?.({ volume }).catch(() => {});
}

export function nativeAudioSetRate(playbackRate: number): void {
  void getNativeMediaPlugin()?.setRate?.({ playbackRate }).catch(() => {});
}

export function registerNativeMediaHandler(
  handler: MediaActionHandler,
  onPlaybackState?: PlaybackStateHandler,
): () => void {
  activeHandler = handler;
  activePlaybackHandler = onPlaybackState ?? null;

  const validActions: MediaActionType[] = [
    'play',
    'pause',
    'toggle',
    'next',
    'prev',
    'seek',
    'favorite',
    'repeat',
    'ended',
    'nativeError',
  ];

  const dispatchAction = (action: unknown, value?: unknown) => {
    if (typeof action === 'string' && validActions.includes(action as MediaActionType)) {
      activeHandler?.(
        action as MediaActionType,
        typeof value === 'number' && Number.isFinite(value) ? value : undefined,
      );
    }
  };

  if (typeof window !== 'undefined') {
    const win = window as unknown as {
      __melodixMediaAction?: (action: string, value?: number) => void;
    };
    win.__melodixMediaAction = (action: string, value?: number) => {
      dispatchAction(action, value);
    };
  }

  let removed = false;
  const handles: Array<{ remove: () => Promise<void> }> = [];
  const plugin = getNativeMediaPlugin();
  if (plugin?.addListener) {
    void plugin
      .addListener('mediaAction', (data) => {
        dispatchAction(data?.action, data?.value);
      })
      .then((h) => {
        if (removed) void h.remove();
        else handles.push(h);
      })
      .catch(() => {});

    void plugin
      .addListener('playbackState', (data) => {
        const positionSec =
          typeof data?.positionSec === 'number' && Number.isFinite(data.positionSec)
            ? data.positionSec
            : 0;
        const durationSec =
          typeof data?.durationSec === 'number' && Number.isFinite(data.durationSec)
            ? data.durationSec
            : 0;
        const isPlaying = Boolean(data?.isPlaying);
        activePlaybackHandler?.({ positionSec, durationSec, isPlaying });
      })
      .then((h) => {
        if (removed) void h.remove();
        else handles.push(h);
      })
      .catch(() => {});
  }

  if (typeof navigator !== 'undefined' && 'mediaSession' in navigator) {
    const ms = navigator.mediaSession;
    const safeSet = (
      action: MediaSessionAction,
      fn: MediaSessionActionHandler | null,
    ) => {
      try {
        ms.setActionHandler(action, fn);
      } catch {
        // Ignore unsupported actions
      }
    };
    safeSet('play', () => activeHandler?.('play'));
    safeSet('pause', () => activeHandler?.('pause'));
    safeSet('previoustrack', () => activeHandler?.('prev'));
    safeSet('nexttrack', () => activeHandler?.('next'));
    safeSet('seekto', (details) => {
      if (typeof details.seekTime === 'number') {
        activeHandler?.('seek', details.seekTime);
      }
    });
  }

  return () => {
    removed = true;
    activeHandler = null;
    activePlaybackHandler = null;
    for (const h of handles) {
      void h.remove().catch(() => {});
    }
  };
}

export function syncNativeMediaSession(params: {
  track: Track | null;
  isPlaying: boolean;
  currentTimeSec: number;
  isFavorite: boolean;
  repeatMode: RepeatMode;
  force?: boolean;
}): void {
  const { track, isPlaying, currentTimeSec, isFavorite, repeatMode, force } = params;
  const plugin = getNativeMediaPlugin();
  const legacyBridge = getLegacyAndroidBridge();

  if (!track) {
    void plugin?.stop?.().catch(() => {});
    try {
      legacyBridge?.stop?.();
    } catch {
      // Ignore
    }
    if (typeof navigator !== 'undefined' && 'mediaSession' in navigator) {
      navigator.mediaSession.playbackState = 'none';
    }
    lastAndroidKey = '';
    return;
  }

  const key = `${track.id}|${isPlaying ? 1 : 0}|${isFavorite ? 1 : 0}|${repeatMode}|${Math.round(track.durationSec)}`;
  const now = Date.now();
  const shouldSyncAndroid =
    Boolean(force) || key !== lastAndroidKey || now - lastAndroidSyncAt >= 2000;

  if (shouldSyncAndroid && (plugin?.updateState || legacyBridge?.updateState)) {
    lastAndroidKey = key;
    lastAndroidSyncAt = now;
    const payload = {
      id: track.id,
      title: track.title,
      artist: track.artist,
      album: track.album || 'MeloDix',
      coverUrl: track.coverUrl || '',
      durationSec: Math.max(0, Math.round(track.durationSec || 0)),
      positionSec: Math.max(0, Math.round(currentTimeSec || 0)),
      isPlaying,
      isFavorite,
      repeatMode,
    };

    if (plugin?.updateState) {
      void plugin.updateState(payload).catch(() => {});
    } else if (legacyBridge?.updateState) {
      try {
        legacyBridge.updateState(JSON.stringify(payload));
      } catch {
        // Ignore bridge errors
      }
    }
  }

  if (typeof navigator !== 'undefined' && 'mediaSession' in navigator) {
    const ms = navigator.mediaSession;
    try {
      if (typeof MediaMetadata !== 'undefined') {
        const artwork: MediaImage[] = track.coverUrl
          ? [
              { src: track.coverUrl, sizes: '512x512', type: 'image/jpeg' },
              { src: track.coverUrl, sizes: '192x192', type: 'image/jpeg' },
            ]
          : [];
        ms.metadata = new MediaMetadata({
          title: track.title,
          artist: track.artist,
          album: track.album || 'MeloDix',
          artwork,
        });
      }
      ms.playbackState = isPlaying ? 'playing' : 'paused';
      if (typeof ms.setPositionState === 'function' && track.durationSec > 0) {
        ms.setPositionState({
          duration: track.durationSec,
          playbackRate: 1,
          position: Math.max(0, Math.min(track.durationSec, currentTimeSec)),
        });
      }
    } catch {
      // Ignore Web MediaSession errors on unsupported platforms
    }
  }
}
