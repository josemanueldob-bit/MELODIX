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
  | 'stop'
  | 'favorite'
  | 'repeat'
  | 'shuffle'
  | 'ended'
  | 'nativeError';

export interface NativePlaybackSnapshot {
  positionSec: number;
  durationSec: number;
  isPlaying: boolean;
}

export interface AndroidUpdateProgress {
  phase: 'downloading' | 'launching' | 'permission' | 'error';
  receivedBytes: number;
  totalBytes: number;
  percent: number;
  message?: string;
}

export interface ConnectedAudioOutput {
  id: string;
  name: string;
  kind: 'bluetooth' | 'usb' | 'wired';
}

type ListenerHandle = { remove?: () => Promise<void> | void };

interface CapacitorMediaPlugin {
  updateState?: (opts: Record<string, unknown>) => Promise<void> | void;
  playStream?: (opts: {
    url: string;
    userAgent?: string;
    trackId?: string;
    positionSec?: number;
    volume?: number;
    playbackRate?: number;
    autoPlay?: boolean;
  }) => Promise<void> | void;
  queueNextStream?: (opts: {
    url: string;
    userAgent?: string;
    trackId?: string;
  }) => Promise<void> | void;
  beginTransition?: () => Promise<void> | void;
  pauseAudio?: () => Promise<void> | void;
  resumeAudio?: () => Promise<void> | void;
  seekAudio?: (opts: { positionSec: number }) => Promise<void> | void;
  setVolume?: (opts: { volume: number }) => Promise<void> | void;
  setRate?: (opts: { playbackRate: number }) => Promise<void> | void;
  setAudioEffects?: (opts: {
    eqGains: number[];
    normalize: boolean;
    dynamicProfile: 'soft' | 'normal' | 'loud';
    loudnessDb?: number | null;
    preampDb: number;
    bassBoostDb?: number;
    vocalClarityDb?: number;
    balance?: number;
    monoMode?: boolean;
    crossfeed?: boolean;
  }) => Promise<void> | void;
  stop?: () => Promise<void> | void;
  signInWithGoogle?: (opts: { webClientId: string }) => Promise<{ idToken?: string }> | { idToken?: string };
  signOutGoogle?: () => Promise<void> | void;
  readClipboardText?: () => Promise<{ text?: string }> | { text?: string };
  getConnectedAudioOutputs?: () =>
    | Promise<{ devices?: ConnectedAudioOutput[] }>
    | { devices?: ConnectedAudioOutput[] };
  warmup?: () => Promise<void> | void;
  installApkUpdate?: (opts: {
    url: string;
    filename?: string;
  }) => Promise<{ ok?: boolean; needsPermission?: boolean; error?: string }> | { ok?: boolean; needsPermission?: boolean; error?: string };
  addListener?: (
    eventName: string,
    listener: (data: Record<string, unknown>) => void,
  ) => Promise<ListenerHandle> | ListenerHandle | void;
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
let lastWebMetadataKey = '';
let lastWebPosSyncAt = 0;
let lastWebPosTrackId = '';
let lastWebPlaybackState: MediaSessionPlaybackState | '' = '';
let lastWebPositionSec = -1;

function isThenable<T = unknown>(value: unknown): value is PromiseLike<T> {
  return (
    value !== null &&
    (typeof value === 'object' || typeof value === 'function') &&
    typeof (value as { then?: unknown }).then === 'function'
  );
}

function safeInvokePlugin(
  fn: (() => unknown) | undefined,
  onError?: () => void,
): void {
  if (typeof fn !== 'function') return;
  try {
    const result = fn();
    if (isThenable(result)) {
      Promise.resolve(result).catch(() => {
        onError?.();
      });
    }
  } catch {
    onError?.();
  }
}

function safeRemoveHandle(handle: ListenerHandle | null | undefined): void {
  if (!handle || typeof handle.remove !== 'function') return;
  safeInvokePlugin(() => handle.remove?.());
}

function safeAddPluginListener(
  plugin: CapacitorMediaPlugin,
  eventName: string,
  listener: (data: Record<string, unknown>) => void,
  onHandle: (handle: ListenerHandle) => void,
): void {
  if (typeof plugin.addListener !== 'function') return;
  try {
    const result = plugin.addListener(eventName, listener);
    if (isThenable<ListenerHandle | undefined>(result)) {
      Promise.resolve(result)
        .then((handle) => {
          if (handle && typeof handle === 'object') {
            onHandle(handle);
          }
        })
        .catch(() => {});
    } else if (result && typeof result === 'object') {
      onHandle(result as ListenerHandle);
    }
  } catch {
    // Ignore listener registration failures on mismatched Capacitor bridges
  }
}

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

export function hasNativeGoogleSignIn(): boolean {
  const plugin = getNativeMediaPlugin();
  return Boolean(plugin?.signInWithGoogle);
}

export async function nativeSignInWithGoogle(webClientId: string): Promise<string> {
  const plugin = getNativeMediaPlugin();
  if (!plugin?.signInWithGoogle) {
    const err = new Error('Native Google Sign-In no disponible') as Error & { code?: string };
    err.code = 'auth/native-google-update-required';
    throw err;
  }
  const result = await plugin.signInWithGoogle({ webClientId });
  const idToken = typeof result?.idToken === 'string' ? result.idToken.trim() : '';
  if (!idToken) {
    const err = new Error('Google no devolvió un token válido') as Error & { code?: string };
    err.code = 'auth/native-google-missing-token';
    throw err;
  }
  return idToken;
}

export function nativeGoogleSignOut(): void {
  const plugin = getNativeMediaPlugin();
  safeInvokePlugin(plugin?.signOutGoogle ? () => plugin.signOutGoogle?.() : undefined);
}

export async function nativeReadClipboardText(): Promise<string | null> {
  const plugin = getNativeMediaPlugin();
  if (typeof plugin?.readClipboardText !== 'function') return null;
  try {
    const res = await plugin.readClipboardText();
    return typeof res?.text === 'string' ? res.text : '';
  } catch {
    return null;
  }
}

function sanitizeConnectedOutputs(raw: unknown): ConnectedAudioOutput[] {
  if (!Array.isArray(raw)) return [];
  const out: ConnectedAudioOutput[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const name = typeof obj.name === 'string' ? obj.name.trim() : '';
    if (!name) continue;
    const rawKind = obj.kind;
    const kind: ConnectedAudioOutput['kind'] =
      rawKind === 'usb' || rawKind === 'wired' ? rawKind : 'bluetooth';
    const id = typeof obj.id === 'string' && obj.id.trim() ? obj.id.trim() : `${kind}:${name}`;
    out.push({ id, name, kind });
  }
  return out;
}

export function hasNativeAudioOutputDetection(): boolean {
  const plugin = getNativeMediaPlugin();
  return typeof plugin?.getConnectedAudioOutputs === 'function';
}

export async function getNativeConnectedAudioOutputs(): Promise<ConnectedAudioOutput[]> {
  const plugin = getNativeMediaPlugin();
  if (typeof plugin?.getConnectedAudioOutputs !== 'function') return [];
  try {
    const res = await plugin.getConnectedAudioOutputs();
    return sanitizeConnectedOutputs(res?.devices);
  } catch {
    return [];
  }
}

export function subscribeNativeAudioOutputs(
  listener: (devices: ConnectedAudioOutput[]) => void,
): () => void {
  const plugin = getNativeMediaPlugin();
  if (!plugin?.addListener) return () => {};
  let removed = false;
  let handleRef: ListenerHandle | null = null;
  safeAddPluginListener(
    plugin,
    'audioOutputsChanged',
    (data) => {
      if (removed) return;
      listener(sanitizeConnectedOutputs(data?.devices));
    },
    (handle) => {
      if (removed) safeRemoveHandle(handle);
      else handleRef = handle;
    },
  );
  return () => {
    removed = true;
    safeRemoveHandle(handleRef);
    handleRef = null;
  };
}

export async function detectBrowserAudioOutputs(): Promise<ConnectedAudioOutput[]> {
  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.enumerateDevices) {
    return [];
  }
  try {
    const devices = await navigator.mediaDevices.enumerateDevices();
    const seen = new Set<string>();
    const results: ConnectedAudioOutput[] = [];
    for (const d of devices) {
      if (d.kind !== 'audiooutput') continue;
      const label = (d.label || '').trim();
      if (!label) continue;
      const lower = label.toLowerCase();
      // Skip generic/virtual OS outputs that do not identify specific headphones
      if (
        lower === 'default' ||
        lower === 'communications' ||
        lower.startsWith('default - ') ||
        lower.startsWith('predeterminado') ||
        lower.startsWith('communications - ')
      ) {
        continue;
      }
      const cleanName = label
        .replace(/^(?:default|communications|predeterminado)\s*-\s*/i, '')
        .trim();
      if (!cleanName || seen.has(cleanName.toLowerCase())) continue;
      seen.add(cleanName.toLowerCase());
      const kind: ConnectedAudioOutput['kind'] = /usb|dac|dongle/i.test(cleanName)
        ? 'usb'
        : /bluetooth|airpods|buds|wh-|wf-|freebuds|enco|headset|headphones|ear/i.test(cleanName)
          ? 'bluetooth'
          : 'wired';
      results.push({ id: d.deviceId || cleanName, name: cleanName, kind });
    }
    return results;
  } catch {
    return [];
  }
}

export function warmupNativeAudioEngine(): void {
  const plugin = getNativeMediaPlugin();
  if (typeof plugin?.warmup !== 'function') return;
  safeInvokePlugin(() => plugin.warmup?.());
}

export function canUseNativeApkUpdater(): boolean {
  const plugin = getNativeMediaPlugin();
  return typeof plugin?.installApkUpdate === 'function';
}

export function subscribeNativeApkUpdateProgress(
  listener: (progress: AndroidUpdateProgress) => void,
): () => void {
  const plugin = getNativeMediaPlugin();
  if (!plugin?.addListener) {
    return () => {};
  }
  let removed = false;
  let handleRef: ListenerHandle | null = null;
  safeAddPluginListener(
    plugin,
    'updateProgress',
    (data) => {
      if (removed) return;
      const rawPhase = typeof data?.phase === 'string' ? data.phase : '';
      const phase: AndroidUpdateProgress['phase'] =
        rawPhase === 'launching' || rawPhase === 'permission' || rawPhase === 'error'
          ? rawPhase
          : 'downloading';
      const receivedBytes =
        typeof data?.receivedBytes === 'number' && Number.isFinite(data.receivedBytes)
          ? Math.max(0, data.receivedBytes)
          : 0;
      const totalBytes =
        typeof data?.totalBytes === 'number' && Number.isFinite(data.totalBytes)
          ? Math.max(0, data.totalBytes)
          : 0;
      const percent =
        typeof data?.percent === 'number' && Number.isFinite(data.percent)
          ? Math.max(0, Math.min(100, Math.round(data.percent)))
          : totalBytes > 0
            ? Math.max(0, Math.min(100, Math.round((receivedBytes * 100) / totalBytes)))
            : 0;
      const message = typeof data?.message === 'string' && data.message.trim() ? data.message : undefined;
      listener({ phase, receivedBytes, totalBytes, percent, message });
    },
    (handle) => {
      if (removed) safeRemoveHandle(handle);
      else handleRef = handle;
    },
  );
  return () => {
    removed = true;
    safeRemoveHandle(handleRef);
    handleRef = null;
  };
}

export async function startNativeApkUpdate(opts: {
  url: string;
  filename?: string;
}): Promise<{ ok: boolean; needsPermission?: boolean; unimplemented?: boolean; error?: string }> {
  const plugin = getNativeMediaPlugin();
  if (typeof plugin?.installApkUpdate !== 'function') {
    return { ok: false, unimplemented: true };
  }
  try {
    const res = await plugin.installApkUpdate(opts);
    return {
      ok: Boolean(res?.ok),
      needsPermission: Boolean(res?.needsPermission),
      error: typeof res?.error === 'string' ? res.error : undefined,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err ?? '');
    const code =
      err && typeof err === 'object' && 'code' in err
        ? String((err as { code?: unknown }).code ?? '')
        : '';
    if (
      /not implemented/i.test(msg) ||
      /does not have an implementation/i.test(msg) ||
      /UNIMPLEMENTED/i.test(code)
    ) {
      return { ok: false, unimplemented: true };
    }
    return {
      ok: false,
      error: msg || 'No se pudo descargar la actualización dentro de la app.',
    };
  }
}

export function nativeAudioPlayStream(opts: {
  url: string;
  userAgent?: string;
  trackId?: string;
  positionSec?: number;
  volume?: number;
  playbackRate?: number;
  autoPlay?: boolean;
}): void {
  const plugin = getNativeMediaPlugin();
  if (!plugin?.playStream) return;
  safeInvokePlugin(
    () => plugin.playStream?.(opts),
    () => {
      activeHandler?.('nativeError');
    },
  );
}

export function nativeAudioQueueNext(opts: {
  url: string;
  userAgent?: string;
  trackId?: string;
}): void {
  const plugin = getNativeMediaPlugin();
  if (typeof plugin?.queueNextStream !== 'function') return;
  safeInvokePlugin(() => plugin.queueNextStream?.(opts));
}

export function nativeAudioBeginTransition(): void {
  const plugin = getNativeMediaPlugin();
  if (typeof plugin?.beginTransition === 'function') {
    safeInvokePlugin(() => plugin.beginTransition?.());
  }
}

export function nativeAudioPause(): void {
  const plugin = getNativeMediaPlugin();
  safeInvokePlugin(plugin?.pauseAudio ? () => plugin.pauseAudio?.() : undefined);
}

export function nativeAudioResume(): void {
  const plugin = getNativeMediaPlugin();
  safeInvokePlugin(plugin?.resumeAudio ? () => plugin.resumeAudio?.() : undefined);
}

export function nativeAudioSeek(positionSec: number): void {
  const plugin = getNativeMediaPlugin();
  safeInvokePlugin(
    plugin?.seekAudio ? () => plugin.seekAudio?.({ positionSec }) : undefined,
  );
}

export function nativeAudioSetVolume(volume: number): void {
  const plugin = getNativeMediaPlugin();
  safeInvokePlugin(
    plugin?.setVolume ? () => plugin.setVolume?.({ volume }) : undefined,
  );
}

export function nativeAudioSetRate(playbackRate: number): void {
  const plugin = getNativeMediaPlugin();
  safeInvokePlugin(
    plugin?.setRate ? () => plugin.setRate?.({ playbackRate }) : undefined,
  );
}

export function nativeAudioSetEffects(opts: {
  eqGains: number[];
  normalize: boolean;
  dynamicProfile: 'soft' | 'normal' | 'loud';
  loudnessDb?: number | null;
  preampDb: number;
  bassBoostDb?: number;
  vocalClarityDb?: number;
  balance?: number;
  monoMode?: boolean;
  crossfeed?: boolean;
}): void {
  const plugin = getNativeMediaPlugin();
  if (typeof plugin?.setAudioEffects !== 'function') return;
  safeInvokePlugin(() => plugin.setAudioEffects?.(opts));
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
    'stop',
    'favorite',
    'repeat',
    'shuffle',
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
  const handles: ListenerHandle[] = [];
  const registerHandle = (h: ListenerHandle) => {
    if (removed) safeRemoveHandle(h);
    else handles.push(h);
  };

  const plugin = getNativeMediaPlugin();
  if (plugin?.addListener) {
    safeAddPluginListener(
      plugin,
      'mediaAction',
      (data) => {
        dispatchAction(data?.action, data?.value);
      },
      registerHandle,
    );

    safeAddPluginListener(
      plugin,
      'playbackState',
      (data) => {
        const positionSec =
          typeof data?.positionSec === 'number' && Number.isFinite(data.positionSec)
            ? Math.max(0, data.positionSec)
            : 0;
        const durationSec =
          typeof data?.durationSec === 'number' && Number.isFinite(data.durationSec)
            ? Math.max(0, data.durationSec)
            : 0;
        const isPlaying = Boolean(data?.isPlaying);
        activePlaybackHandler?.({ positionSec, durationSec, isPlaying });
      },
      registerHandle,
    );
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
    safeSet('stop', () => activeHandler?.('stop'));
    safeSet('previoustrack', () => activeHandler?.('prev'));
    safeSet('nexttrack', () => activeHandler?.('next'));
    safeSet('seekto', (details) => {
      if (typeof details.seekTime === 'number' && Number.isFinite(details.seekTime)) {
        activeHandler?.('seek', details.seekTime);
      }
    });
    safeSet('seekbackward', (details) => {
      const offset = typeof details.seekOffset === 'number' ? details.seekOffset : 10;
      activeHandler?.('seek', Math.max(0, lastWebPositionSec - offset));
    });
    safeSet('seekforward', (details) => {
      const offset = typeof details.seekOffset === 'number' ? details.seekOffset : 10;
      activeHandler?.('seek', Math.max(0, lastWebPositionSec + offset));
    });
  }

  return () => {
    removed = true;
    activeHandler = null;
    activePlaybackHandler = null;
    if (typeof window !== 'undefined') {
      const win = window as unknown as {
        __melodixMediaAction?: (action: string, value?: number) => void;
      };
      delete win.__melodixMediaAction;
    }
    for (const h of handles) {
      safeRemoveHandle(h);
    }
  };
}

export function syncNativeMediaSession(params: {
  track: Track | null;
  isPlaying: boolean;
  currentTimeSec: number;
  isFavorite: boolean;
  repeatMode: RepeatMode;
  shuffle?: boolean;
  playbackRate?: number;
  force?: boolean;
}): void {
  const {
    track,
    isPlaying,
    currentTimeSec,
    isFavorite,
    repeatMode,
    shuffle = false,
    playbackRate = 1,
    force,
  } = params;
  const plugin = getNativeMediaPlugin();
  const legacyBridge = getLegacyAndroidBridge();

  if (!track) {
    safeInvokePlugin(plugin?.stop ? () => plugin.stop?.() : undefined);
    try {
      legacyBridge?.stop?.();
    } catch {
      // Ignore
    }
    if (typeof navigator !== 'undefined' && 'mediaSession' in navigator) {
      navigator.mediaSession.playbackState = 'none';
      lastWebPlaybackState = 'none';
      lastWebMetadataKey = '';
      lastWebPosTrackId = '';
      lastWebPositionSec = -1;
    }
    lastAndroidKey = '';
    return;
  }

  lastWebPositionSec = Math.max(0, currentTimeSec || 0);
  const key = `${track.id}|${isPlaying ? 1 : 0}|${isFavorite ? 1 : 0}|${repeatMode}|${shuffle ? 1 : 0}|${Math.round(track.durationSec)}`;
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
      shuffle,
    };

    if (plugin?.updateState) {
      safeInvokePlugin(() => plugin.updateState?.(payload));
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
      const metadataKey = `${track.id}|${track.title}|${track.artist}|${track.album || ''}|${track.coverUrl || ''}`;
      if (typeof MediaMetadata !== 'undefined' && (force || metadataKey !== lastWebMetadataKey)) {
        lastWebMetadataKey = metadataKey;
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

      const nextState: MediaSessionPlaybackState = isPlaying ? 'playing' : 'paused';
      if (force || nextState !== lastWebPlaybackState) {
        lastWebPlaybackState = nextState;
        ms.playbackState = nextState;
      }

      const shouldSyncPos =
        Boolean(force) ||
        track.id !== lastWebPosTrackId ||
        nextState === 'paused' ||
        now - lastWebPosSyncAt >= 1000;
      if (shouldSyncPos && typeof ms.setPositionState === 'function' && track.durationSec > 0) {
        lastWebPosTrackId = track.id;
        lastWebPosSyncAt = now;
        const safeRate = Math.max(0.5, Math.min(2, Number.isFinite(playbackRate) ? playbackRate : 1));
        ms.setPositionState({
          duration: track.durationSec,
          playbackRate: safeRate,
          position: Math.max(0, Math.min(track.durationSec, currentTimeSec)),
        });
      }
    } catch {
      // Ignore Web MediaSession errors on unsupported platforms
    }
  }
}
