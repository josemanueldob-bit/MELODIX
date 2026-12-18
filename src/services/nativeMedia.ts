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
  | 'repeat';

interface AndroidMediaBridge {
  updateState?: (jsonPayload: string) => void;
  stop?: () => void;
}

type MediaActionHandler = (action: MediaActionType, value?: number) => void;

let activeHandler: MediaActionHandler | null = null;
let lastAndroidSyncAt = 0;
let lastAndroidKey = '';

function getAndroidBridge(): AndroidMediaBridge | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as { MeloDixAndroidMedia?: AndroidMediaBridge };
  return win.MeloDixAndroidMedia ?? null;
}

export function registerNativeMediaHandler(handler: MediaActionHandler): () => void {
  activeHandler = handler;
  if (typeof window !== 'undefined') {
    const win = window as unknown as {
      __melodixMediaAction?: (action: string, value?: number) => void;
    };
    win.__melodixMediaAction = (action: string, value?: number) => {
      const valid: MediaActionType[] = [
        'play',
        'pause',
        'toggle',
        'next',
        'prev',
        'seek',
        'favorite',
        'repeat',
      ];
      if (valid.includes(action as MediaActionType)) {
        activeHandler?.(action as MediaActionType, value);
      }
    };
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
    activeHandler = null;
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
  const bridge = getAndroidBridge();

  if (!track) {
    if (bridge?.stop) {
      try {
        bridge.stop();
      } catch {
        // Ignore
      }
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

  if (bridge?.updateState && shouldSyncAndroid) {
    lastAndroidKey = key;
    lastAndroidSyncAt = now;
    try {
      bridge.updateState(
        JSON.stringify({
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
        }),
      );
    } catch {
      // Ignore bridge serialization errors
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
