/*
 * SPDX-License-Identifier: GPL-3.0-or-later
 * Copyright (C) 2026 Colaboradores de MeloDix
 */

import { computeEqPreampDb, type DynamicProfile, EQ10_FREQUENCIES } from '../services/audioProPrefs';
import {
  hasNativeAudioPlayer,
  nativeAudioBeginTransition,
  nativeAudioPause,
  nativeAudioPlayStream,
  nativeAudioQueueNext,
  nativeAudioResume,
  nativeAudioSeek,
  nativeAudioSetEffects,
  nativeAudioSetRate,
  nativeAudioSetVolume,
} from '../services/nativeMedia';
import type { SynthComposition, Track } from '../types/music';
import {
  detectStreamProviderKey,
  getAdaptiveStreamFailoverMs,
  getNetworkConnection,
  recordProviderSlowOrFail,
  recordProviderSuccess,
  recordStreamBuffering,
  stepDownStreamBitrate,
} from '../utils/streamHealth';

function midiToFreq(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

interface YtPlayerInstance {
  loadVideoById(videoId: string, startSeconds?: number): void;
  cueVideoById(videoId: string, startSeconds?: number): void;
  playVideo(): void;
  pauseVideo(): void;
  stopVideo(): void;
  seekTo(seconds: number, allowSeekAhead: boolean): void;
  setVolume(volume: number): void;
  mute(): void;
  unMute(): void;
  setPlaybackRate(rate: number): void;
  getCurrentTime(): number;
  getDuration(): number;
  getPlayerState?(): number;
  destroy(): void;
}

interface YtNamespace {
  Player: new (
    elementId: string | HTMLElement,
    options: {
      height?: string | number;
      width?: string | number;
      videoId?: string;
      playerVars?: Record<string, string | number>;
      events?: {
        onReady?: () => void;
        onStateChange?: (event: { data: number }) => void;
        onError?: (event: { data: number }) => void;
      };
    },
  ) => YtPlayerInstance;
  PlayerState: {
    ENDED: number;
    PLAYING: number;
    PAUSED: number;
    BUFFERING: number;
  };
}

let ytApiPromise: Promise<YtNamespace | null> | null = null;

function loadYouTubeIframeApi(): Promise<YtNamespace | null> {
  if (typeof window === 'undefined') return Promise.resolve(null);
  const win = window as unknown as {
    YT?: YtNamespace;
    onYouTubeIframeAPIReady?: () => void;
  };
  if (win.YT?.Player) return Promise.resolve(win.YT);
  if (ytApiPromise) return ytApiPromise;

  ytApiPromise = new Promise((resolve) => {
    const prevReady = win.onYouTubeIframeAPIReady;
    const timeoutId = window.setTimeout(() => resolve(win.YT ?? null), 8000);

    win.onYouTubeIframeAPIReady = () => {
      window.clearTimeout(timeoutId);
      prevReady?.();
      resolve(win.YT ?? null);
    };

    if (!document.querySelector('script[src*="youtube.com/iframe_api"]')) {
      const tag = document.createElement('script');
      tag.src = 'https://www.youtube.com/iframe_api';
      tag.async = true;
      tag.onerror = () => {
        window.clearTimeout(timeoutId);
        resolve(null);
      };
      document.head.appendChild(tag);
    }
  });

  return ytApiPromise;
}

export interface AudioEngineCallbacks {
  onTimeUpdate: (currentTimeSec: number) => void;
  onTrackEnded: () => void;
  onDurationChange?: (trackId: string, durationSec: number) => void;
  onNativeStreamError?: (track: Track) => void;
  onPlaybackStarted?: (track: Track) => void;
  onRemoteStallFallback?: (track: Track) => void;
  onYouTubeFallback?: (track: Track, failedVideoId?: string, errorCode?: number) => void;
  onBufferingChange?: (buffering: boolean) => void;
}

export class SonataAudioEngine {
  private ctx: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private preampGain: GainNode | null = null;
  private bassBoostFilter: BiquadFilterNode | null = null;
  private vocalClarityFilter: BiquadFilterNode | null = null;
  private compressor: DynamicsCompressorNode | null = null;
  private compMakeupGain: GainNode | null = null;
  private limiter: DynamicsCompressorNode | null = null;
  private stageInput: GainNode | null = null;
  private stageBypassGain: GainNode | null = null;
  private stageMonoGain: GainNode | null = null;
  private stageCrossfeedGain: GainNode | null = null;
  private stageOutput: GainNode | null = null;
  private stereoPanner: StereoPannerNode | null = null;
  private masterGain: GainNode | null = null;
  private eqFilters: BiquadFilterNode[] = [];
  private synthBus: GainNode | null = null;

  private audioEl: HTMLAudioElement | null = null;
  private remoteAudioEl: HTMLAudioElement | null = null;
  private standbyRemoteAudioEl: HTMLAudioElement | null = null;
  private standbyRemoteUrl: string | null = null;
  private warmedUrls = new Set<string>();
  private rmsEma = 0;
  private mediaSource: MediaElementAudioSourceNode | null = null;
  private remoteSourceNodes = new WeakMap<HTMLAudioElement, MediaElementAudioSourceNode>();

  private ytPlayer: YtPlayerInstance | null = null;
  private ytHostEl: HTMLDivElement | null = null;
  private ytReady = false;
  private lastYtVolume = -1;
  private lastYtMuted: boolean | null = null;
  private lastYtRate = -1;
  private pendingYtVideoId: string | null = null;
  private activeYtVideoId: string | null = null;
  private blockedYtVideoIds = new Set<string>();
  private pendingYtPlay = false;
  private pendingUpgradeTrackId: string | null = null;
  private pendingUpgradeCleanup: (() => void) | null = null;
  private pendingNativeUrl: string | null = null;
  private nativeLoadedUrl: string | null = null;
  private activeMode: 'synth' | 'local' | 'remote' | 'youtube' | 'native' = 'synth';

  private currentTrack: Track | null = null;
  private isPlaying = false;
  private isBuffering = false;
  private lastNativePosForBuffer = -1;
  private currentTimeSec = 0;
  private playbackRate = 1;
  private volume = 0.8;
  private muted = false;
  private eq10Gains: number[] = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
  private bassBoostDb = 0;
  private vocalClarityDb = 0;
  private balance = 0;
  private monoMode = false;
  private crossfeed = false;
  private normalizeVolume = false;
  private dynamicProfile: DynamicProfile = 'normal';
  private crossfadeSec = 0;
  private skipSilence = true;
  private crossfadeGainScale = 1;
  private sleepFadeScale = 1;
  private pendingCrossfadeIn = false;
  private crossfadeInStartMs = 0;
  private crossfadeInDurationMs = 0;
  private silenceAccumulatorMs = 0;
  private analyserHadSignal = false;
  private timeDomainBuf: Uint8Array<ArrayBuffer> | null = null;
  private energyBuf: Uint8Array<ArrayBuffer> | null = null;

  private tickTimer: number | null = null;
  private remoteStallTimer: number | null = null;
  private remoteSoftStallTimer: number | null = null;
  private ytStallTimer: number | null = null;
  private ytPlayingTrackId: string | null = null;
  private startedNotifyTrackId: string | null = null;
  private lastTickMs = 0;
  private lastRemoteTimeEmitMs = 0;
  private lastTrackLoadMs = 0;
  private lastExplicitSeekZeroMs = 0;
  private pendingSeekTarget: { sec: number; setAtMs: number } | null = null;
  private remoteRetryCount = 0;
  private remoteRetryTimer: number | null = null;
  private scSeekOffsetSec = 0;
  private remoteAudioUnlocked = false;
  private visibilityHandler: (() => void) | null = null;
  private networkRecoveryHandler: (() => void) | null = null;
  private networkRecoveryTimer: number | null = null;
  private synthStepAccumulatorMs = 0;
  private synthStepIndex = 0;

  private callbacks: AudioEngineCallbacks;

  constructor(callbacks: AudioEngineCallbacks) {
    this.callbacks = callbacks;
    if (typeof document !== 'undefined') {
      this.visibilityHandler = () => {
        if (document.hidden) return;
        // Returning to foreground: snap UI timer immediately and recover any suspended context or stalled direct audio
        if (this.ctx && this.ctx.state === 'suspended' && this.isPlaying) {
          void this.ctx.resume().catch(() => {});
        }
        if (this.isPlaying && this.currentTrack) {
          if (
            this.activeMode === 'remote' &&
            this.remoteAudioEl &&
            this.remoteAudioEl.paused &&
            !this.remoteAudioEl.ended &&
            this.remoteAudioEl.readyState >= 1
          ) {
            this.remoteAudioEl.muted = this.muted;
            this.remoteAudioEl.playbackRate = this.playbackRate;
            void this.remoteAudioEl.play().catch(() => {});
          } else if (
            this.activeMode === 'local' &&
            this.audioEl &&
            this.audioEl.paused &&
            !this.audioEl.ended &&
            this.audioEl.readyState >= 1
          ) {
            this.audioEl.muted = this.muted;
            this.audioEl.playbackRate = this.playbackRate;
            void this.audioEl.play().catch(() => {});
          }
          if (this.activeMode !== 'native') {
            this.startLoop();
          }
        }
      };
      document.addEventListener('visibilitychange', this.visibilityHandler);
    }

    if (typeof window !== 'undefined') {
      this.networkRecoveryHandler = () => {
        if (!this.isPlaying || !this.currentTrack) return;
        if (this.networkRecoveryTimer !== null) {
          window.clearTimeout(this.networkRecoveryTimer);
        }
        const savedPos = Math.max(0, this.currentTimeSec || 0);
        const expectedTrackId = this.currentTrack.id;
        // Brief settle delay lets Wi-Fi <-> cellular handover finish cleanly
        this.networkRecoveryTimer = window.setTimeout(() => {
          this.networkRecoveryTimer = null;
          if (!this.isPlaying || !this.currentTrack || this.currentTrack.id !== expectedTrackId) {
            return;
          }
          if (this.activeMode === 'remote' && this.remoteAudioEl) {
            const el = this.remoteAudioEl;
            const needsRecovery = el.paused || Boolean(el.error) || el.readyState < 2;
            if (!needsRecovery) return;
            this.remoteRetryCount = 0;
            const restoreAt = Math.max(savedPos, this.currentTimeSec || 0);
            try {
              const rawSrc = el.getAttribute('data-mx-src') || el.src;
              const scId = this.parseScStreamId(rawSrc);
              if (scId && this.scSeekOffsetSec > 0 && restoreAt > 2) {
                const resumeSec = Math.floor(restoreAt);
                this.scSeekOffsetSec = resumeSec;
                const nextUrl = `/api/music/sc-stream?id=${scId}&startSec=${resumeSec}`;
                el.setAttribute('data-mx-src', nextUrl);
                el.src = nextUrl;
              }
              el.muted = this.muted;
              el.playbackRate = this.playbackRate;
              el.load();
              if (!scId && restoreAt > 0.5) {
                const onMeta = () => {
                  try {
                    el.currentTime = restoreAt;
                  } catch {
                    // Ignore seek errors
                  }
                };
                el.addEventListener('loadedmetadata', onMeta, { once: true });
              }
              void el.play().catch(() => {
                this.retryRemotePlayback(this.currentTrack!, el);
              });
            } catch {
              this.retryRemotePlayback(this.currentTrack!, el);
            }
          } else if (this.activeMode === 'native') {
            try {
              nativeAudioResume();
            } catch {
              // Ignore native resume errors
            }
          }
        }, 380);
      };
      window.addEventListener('online', this.networkRecoveryHandler);
      const conn = getNetworkConnection();
      conn?.addEventListener?.('change', this.networkRecoveryHandler);
    }
  }

  private isMobileWeb(): boolean {
    if (typeof navigator === 'undefined' || hasNativeAudioPlayer()) return false;
    return (
      /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent) ||
      (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
    );
  }

  /**
   * Unlocks the single remote <audio> element inside a synchronous user tap so that
   * playback started after an async stream lookup (~400-700ms) never hits NotAllowedError on iOS Safari.
   */
  public unlockRemoteAudio(): void {
    if (typeof window === 'undefined' || !this.isMobileWeb() || this.remoteAudioUnlocked) return;
    if (this.activeMode === 'remote' && this.isPlaying && this.remoteAudioEl && !this.remoteAudioEl.paused) {
      this.remoteAudioUnlocked = true;
      return;
    }
    const el = this.ensureAudioElement(true);
    if (!el || el.getAttribute('data-mx-src')) return;
    try {
      el.setAttribute('data-mx-unlock', '1');
      el.src =
        'data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA';
      el.muted = this.muted;
      el.volume = 0;
      const p = el.play();
      if (p && typeof p.then === 'function') {
        void p
          .then(() => {
            this.remoteAudioUnlocked = true;
            if (el.getAttribute('data-mx-unlock') === '1' && !el.getAttribute('data-mx-src')) {
              el.removeAttribute('data-mx-unlock');
              el.pause();
            } else {
              el.removeAttribute('data-mx-unlock');
            }
          })
          .catch(() => {
            el.removeAttribute('data-mx-unlock');
          });
      }
    } catch {
      el.removeAttribute('data-mx-unlock');
    }
  }

  public getActiveMode(): 'synth' | 'local' | 'remote' | 'youtube' | 'native' {
    return this.activeMode;
  }

  public getCurrentTimeSec(): number {
    return this.currentTimeSec;
  }

  /**
   * Returns true when `trackId` is already loaded in the engine with a playable source,
   * so resuming playback should call `play()` instead of reloading from 0:00.
   */
  public hasPlayableTrackLoaded(trackId: string): boolean {
    if (!this.currentTrack || this.currentTrack.id !== trackId) return false;
    if (this.activeMode === 'native') {
      return Boolean(this.nativeLoadedUrl || this.pendingNativeUrl);
    }
    if (this.activeMode === 'remote') {
      return Boolean(this.remoteAudioEl?.getAttribute('data-mx-src'));
    }
    if (this.activeMode === 'local') {
      return Boolean(this.audioEl?.getAttribute('data-mx-src'));
    }
    if (this.activeMode === 'youtube') {
      return Boolean(this.activeYtVideoId || this.pendingYtVideoId);
    }
    if (this.activeMode === 'synth') {
      return Boolean(this.currentTrack.composition);
    }
    return false;
  }

  private cancelPendingUpgrade(): void {
    if (this.pendingUpgradeCleanup) {
      const cleanup = this.pendingUpgradeCleanup;
      this.pendingUpgradeCleanup = null;
      cleanup();
    }
    if (this.remoteAudioEl) {
      this.remoteAudioEl.muted = this.muted;
    }
    this.pendingUpgradeTrackId = null;
  }

  /**
   * Seamlessly switches an active YouTube iframe track to a direct HTML5 <audio>
   * stream (or native ExoPlayer on Android APK) so playback continues in the background.
   * When `seamlessForeground` is true and the tab is visible, the direct stream buffers
   * silently until `canplay` before pausing YouTube so there is no audible gap.
   */
  public tryUpgradeToDirectStream(
    track: Track,
    opts?: { seamlessForeground?: boolean },
  ): boolean {
    if (typeof window === 'undefined') return false;
    if (!this.currentTrack || this.currentTrack.id !== track.id) return false;
    if (this.activeMode !== 'youtube') return false;
    const rawUrl = this.getDirectMediaUrl(track);
    if (!rawUrl) return false;

    const isHiddenNow = typeof document !== 'undefined' && document.hidden;
    const seamlessForeground = Boolean(opts?.seamlessForeground && !isHiddenNow);

    // On mobile web browsers and native APK, never hijack an already-playing foreground
    // YouTube track with an un-gestured <audio>.load() / .play() swap — browsers may mute
    // or block it without a fresh tap. Keep preloading bytes for instant handoff instead.
    if (seamlessForeground && (this.isMobileWeb() || hasNativeAudioPlayer())) {
      return false;
    }

    // Do not hijack a YouTube track before it has even started playing, so startup isn't slowed or reset to 0:00.
    if (seamlessForeground && this.ytPlayingTrackId !== track.id) {
      return false;
    }

    if (hasNativeAudioPlayer()) {
      // ExoPlayer cannot play relative /api/music/* proxy paths
      if (!/^https?:\/\//i.test(rawUrl)) return false;
      this.cancelPendingUpgrade();
      let liveYtTime = 0;
      if (this.ytPlayer && this.ytReady && typeof this.ytPlayer.getCurrentTime === 'function') {
        try {
          const t = Number(this.ytPlayer.getCurrentTime());
          if (Number.isFinite(t) && t > 0) liveYtTime = t;
        } catch {
          // Ignore player query errors
        }
      }
      const resumeAt = Math.max(0, liveYtTime > 0 ? liveYtTime : this.currentTimeSec || 0);
      this.currentTimeSec = resumeAt;
      const shouldPlay = this.isPlaying;
      this.currentTrack = track;
      this.clearYtStallTimer();
      if (this.ytPlayer && this.ytReady) {
        try {
          this.ytPlayer.pauseVideo();
        } catch {
          // Ignore
        }
      }
      this.stopLoop();
      this.activeMode = 'native';
      this.pendingNativeUrl = rawUrl;
      this.nativeLoadedUrl = rawUrl;
      nativeAudioPlayStream({
        url: rawUrl,
        userAgent: track.streamUserAgent,
        trackId: track.id,
        positionSec: resumeAt,
        volume: this.muted ? 0 : this.volume,
        playbackRate: this.playbackRate,
        autoPlay: shouldPlay,
      });
      return true;
    }

    const playbackUrl = this.toPlaybackStreamUrl(rawUrl);
    const shouldUseRemoteDsp = !this.isMobileWeb() && this.isSameOriginAudioUrl(playbackUrl);
    if (
      !shouldUseRemoteDsp &&
      this.remoteAudioEl &&
      this.remoteSourceNodes.has(this.remoteAudioEl)
    ) {
      try {
        this.remoteAudioEl.pause();
        this.remoteAudioEl.removeAttribute('data-mx-src');
        this.remoteAudioEl.removeAttribute('src');
        this.remoteAudioEl.load();
      } catch {
        // Ignore cleanup errors
      }
      this.remoteAudioEl = null;
    }

    const readLiveYtTime = (): number => {
      if (this.ytPlayer && this.ytReady && typeof this.ytPlayer.getCurrentTime === 'function') {
        try {
          const t = Number(this.ytPlayer.getCurrentTime());
          if (Number.isFinite(t) && t > 0) return t;
        } catch {
          // Ignore player query errors
        }
      }
      return this.currentTimeSec || 0;
    };

    // Proactive foreground handoff: keep YouTube playing uninterrupted while direct <audio>
    // buffers its first frames, then cross-swap right at the live timestamp.
    if (seamlessForeground) {
      if (this.pendingUpgradeTrackId === track.id) return true;
      this.cancelPendingUpgrade();
      const el = this.ensureAudioElement(true);
      if (!el) return false;
      this.pendingUpgradeTrackId = track.id;

      let finished = false;
      let timeoutId: number | null = null;
      const cleanup = () => {
        if (timeoutId !== null) {
          window.clearTimeout(timeoutId);
          timeoutId = null;
        }
        el.removeEventListener('canplay', onReady);
        el.removeEventListener('error', onAbort);
        if (!finished && this.activeMode === 'youtube') {
          el.muted = this.muted;
        }
      };
      this.pendingUpgradeCleanup = cleanup;

      const onAbort = () => {
        if (finished) return;
        finished = true;
        this.cancelPendingUpgrade();
        if (this.activeMode === 'youtube') {
          el.muted = this.muted;
        }
      };

      const onReady = () => {
        if (finished) return;
        if (
          this.activeMode !== 'youtube' ||
          this.currentTrack?.id !== track.id ||
          !this.isPlaying
        ) {
          onAbort();
          return;
        }
        finished = true;
        this.cancelPendingUpgrade();

        const liveAt = Math.max(0, readLiveYtTime());
        const targetStartSec = Math.floor(liveAt);
        const scId = this.parseScStreamId(playbackUrl);
        this.currentTimeSec = liveAt;
        this.pendingSeekTarget = liveAt > 0.35 ? { sec: liveAt, setAtMs: Date.now() } : null;
        this.remoteRetryCount = 0;
        this.currentTrack = track;
        if (scId && liveAt >= 2 && !this.canElementSeekDirectly(el, liveAt)) {
          const seekedUrl = `/api/music/sc-stream?id=${scId}&startSec=${targetStartSec}`;
          this.scSeekOffsetSec = targetStartSec;
          el.setAttribute('data-mx-src', seekedUrl);
          el.src = seekedUrl;
          if (shouldUseRemoteDsp) {
            this.tryConnectRemoteElementToWebAudio(el, seekedUrl);
          }
          this.currentTimeSec = targetStartSec;
          this.pendingSeekTarget = { sec: targetStartSec, setAtMs: Date.now() };
        } else {
          this.scSeekOffsetSec = 0;
          if (shouldUseRemoteDsp) {
            this.tryConnectRemoteElementToWebAudio(el, playbackUrl);
          }
          if (liveAt > 0.35 && (!Number.isFinite(el.duration) || el.duration <= 0 || liveAt < el.duration - 1)) {
            const seekToLive = () => {
              if (this.activeMode !== 'remote' || this.currentTrack?.id !== track.id) return;
              try {
                el.currentTime = liveAt;
              } catch {
                // Ignore seek errors before seekable range settles
              }
            };
            if (el.readyState >= 1) {
              seekToLive();
            } else {
              el.addEventListener('loadedmetadata', seekToLive, { once: true });
            }
          }
        }
        el.playbackRate = this.playbackRate;
        el.muted = this.muted;
        this.applyEffectiveOutputVolume(this.crossfadeGainScale);

        const prevYt = this.ytPlayer;
        const canRevert = () =>
          this.activeMode === 'remote' &&
          this.currentTrack?.id === track.id &&
          this.isPlaying;

        this.activeMode = 'remote';
        this.clearYtStallTimer();
        if (prevYt && this.ytReady) {
          try {
            prevYt.pauseVideo();
          } catch {
            // Ignore
          }
        }
        this.armRemoteStallTimer();
        void el.play().then(
          () => {
            if (this.activeMode === 'remote' && this.currentTrack?.id === track.id) {
              this.startLoop();
            }
          },
          (err: unknown) => {
            const name =
              err && typeof err === 'object' && 'name' in err
                ? String((err as { name?: unknown }).name)
                : '';
            if (name === 'AbortError' || !canRevert()) return;
            // In foreground, if the browser refuses seamless swap, keep YouTube alive cleanly
            if (!(typeof document !== 'undefined' && document.hidden)) {
              this.clearRemoteStallTimer();
              this.activeMode = 'youtube';
              this.setBuffering(false);
              if (prevYt && this.ytReady) {
                try {
                  prevYt.playVideo();
                } catch {
                  // Ignore
                }
              }
              if (this.isPlaying) {
                if (this.ytPlayingTrackId !== track.id) {
                  this.armYtStallTimer();
                }
                this.startLoop();
              }
              return;
            }
            this.clearRemoteStallTimer();
            this.setBuffering(false);
            this.callbacks.onRemoteStallFallback?.(track);
          },
        );
      };

      el.muted = this.muted;
      el.preload = 'auto';
      if (el.getAttribute('data-mx-src') !== playbackUrl) {
        el.removeAttribute('data-mx-unlock');
        el.setAttribute('data-mx-src', playbackUrl);
        el.src = playbackUrl;
        el.load();
      }
      if (el.readyState >= 3) {
        onReady();
        return true;
      }
      el.addEventListener('canplay', onReady, { once: true });
      el.addEventListener('error', onAbort, { once: true });
      timeoutId = window.setTimeout(onAbort, 5000);
      return true;
    }

    this.cancelPendingUpgrade();
    const resumeAt = Math.max(0, readLiveYtTime());
    const scIdBg = this.parseScStreamId(playbackUrl);
    const useScOffset = Boolean(scIdBg && resumeAt >= 2);
    const targetStartSec = useScOffset ? Math.floor(resumeAt) : 0;
    const effectivePlaybackUrl = useScOffset
      ? `/api/music/sc-stream?id=${scIdBg}&startSec=${targetStartSec}`
      : playbackUrl;
    const effectiveResumeAt = useScOffset ? targetStartSec : resumeAt;
    this.currentTimeSec = effectiveResumeAt;
    this.scSeekOffsetSec = useScOffset ? targetStartSec : 0;
    this.pendingSeekTarget = effectiveResumeAt > 0.5 ? { sec: effectiveResumeAt, setAtMs: Date.now() } : null;
    const shouldPlay = this.isPlaying;
    this.currentTrack = track;
    this.clearYtStallTimer();

    if (this.ytPlayer && this.ytReady) {
      try {
        this.ytPlayer.pauseVideo();
      } catch {
        // Ignore
      }
    }

    this.remoteRetryCount = 0;
    const el = this.ensureAudioElement(true);
    if (!el) return false;

    const alreadyAtTarget =
      !useScOffset && el.getAttribute('data-mx-src') === effectivePlaybackUrl && el.readyState >= 1;
    if (el.getAttribute('data-mx-src') !== effectivePlaybackUrl) {
      el.removeAttribute('data-mx-unlock');
      el.setAttribute('data-mx-src', effectivePlaybackUrl);
      el.src = effectivePlaybackUrl;
    }
    if (shouldUseRemoteDsp) {
      this.tryConnectRemoteElementToWebAudio(el, effectivePlaybackUrl);
    }
    el.muted = this.muted;
    el.playbackRate = this.playbackRate;
    this.applyEffectiveOutputVolume(this.crossfadeGainScale);

    const handlePlayError = (err: unknown) => {
      const name =
        err && typeof err === 'object' && 'name' in err ? String((err as { name?: unknown }).name) : '';
      if (name === 'AbortError') return;
      if (this.activeMode !== 'remote' || !this.isPlaying || this.currentTrack?.id !== track.id) return;
      this.clearRemoteStallTimer();
      this.setBuffering(false);
      if (typeof document !== 'undefined' && document.hidden) {
        if (name === 'NotAllowedError' || name === 'NotSupportedError' || !this.retryRemotePlayback(track, el)) {
          this.callbacks.onRemoteStallFallback?.(track);
        }
        return;
      }
      this.triggerRemoteFallback(track);
    };

    const applySeekAndPlay = () => {
      if (this.activeMode !== 'remote' || this.currentTrack?.id !== track.id) return;
      if (
        !useScOffset &&
        resumeAt > 0.5 &&
        (!Number.isFinite(el.duration) || el.duration <= 0 || resumeAt < el.duration - 1)
      ) {
        try {
          el.currentTime = resumeAt;
        } catch {
          // Ignore seek errors before metadata finishes
        }
      }
      if (shouldPlay && el.paused) {
        this.armRemoteStallTimer();
        void el.play().catch(handlePlayError);
      }
    };

    this.activeMode = 'remote';
    if (useScOffset || alreadyAtTarget || resumeAt <= 0.5) {
      // With SoundCloud startSec the stream already begins at targetStartSec, so play immediately.
      if (el.readyState >= 1 || useScOffset || resumeAt <= 0.5) {
        applySeekAndPlay();
      } else {
        el.addEventListener('loadedmetadata', applySeekAndPlay, { once: true });
      }
    } else {
      // Wait for metadata before calling play() so non-SC streams seek to resumeAt instead of playing from 0:00.
      el.addEventListener('loadedmetadata', applySeekAndPlay, { once: true });
    }
    if (shouldPlay) {
      this.startLoop();
    }
    return true;
  }

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;

      this.ctx = new AudioCtx();
      this.ctx.addEventListener('statechange', () => {
        if (
          this.ctx &&
          this.ctx.state === 'suspended' &&
          this.isPlaying &&
          this.activeMode !== 'native' &&
          this.activeMode !== 'youtube'
        ) {
          void this.ctx.resume().catch(() => {});
        }
      });
      this.analyser = this.ctx.createAnalyser();
      this.analyser.fftSize = 256;
      this.analyser.smoothingTimeConstant = 0.6;

      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.muted ? 0 : this.volume;

      // Auto-preamp headroom BEFORE the EQ stops positive band boosts from clipping internally
      this.preampGain = this.ctx.createGain();
      this.preampGain.gain.value = Math.pow(10, this.computeEffectivePreampDb() / 20);

      // Dedicated quick tonal controls placed ahead of the 10-band EQ
      this.bassBoostFilter = this.ctx.createBiquadFilter();
      this.bassBoostFilter.type = 'lowshelf';
      this.bassBoostFilter.frequency.value = 95;
      this.bassBoostFilter.gain.value = this.bassBoostDb;

      this.vocalClarityFilter = this.ctx.createBiquadFilter();
      this.vocalClarityFilter.type = 'peaking';
      this.vocalClarityFilter.frequency.value = 2400;
      this.vocalClarityFilter.Q.value = 1.0;
      this.vocalClarityFilter.gain.value = this.vocalClarityDb;

      this.eqFilters = EQ10_FREQUENCIES.map((band, index) => {
        const filter = this.ctx!.createBiquadFilter();
        filter.frequency.value = band.frequency;
        filter.gain.value = this.eq10Gains[index] ?? 0;
        if (index === 0) {
          filter.type = 'lowshelf';
        } else if (index === EQ10_FREQUENCIES.length - 1) {
          filter.type = 'highshelf';
        } else {
          filter.type = 'peaking';
          filter.Q.value = 1.4;
        }
        return filter;
      });

      this.compressor = this.ctx.createDynamicsCompressor();
      this.compMakeupGain = this.ctx.createGain();

      // Transparent brickwall peak limiter prevents digital clipping / crackling at high volume
      this.limiter = this.ctx.createDynamicsCompressor();
      this.limiter.threshold.value = -1.0;
      this.limiter.knee.value = 0;
      this.limiter.ratio.value = 20;
      this.limiter.attack.value = 0.002;
      this.limiter.release.value = 0.08;

      // Stereo stage: seamless crossfade between normal stereo, mono downmix, and gentle headphone crossfeed
      this.stageInput = this.ctx.createGain();
      this.stageOutput = this.ctx.createGain();

      this.stageBypassGain = this.ctx.createGain();
      this.stageInput.connect(this.stageBypassGain);
      this.stageBypassGain.connect(this.stageOutput);

      const monoSplitter = this.ctx.createChannelSplitter(2);
      const monoSum = this.ctx.createGain();
      monoSum.gain.value = 0.5;
      const monoMerger = this.ctx.createChannelMerger(2);
      this.stageMonoGain = this.ctx.createGain();
      this.stageInput.connect(monoSplitter);
      monoSplitter.connect(monoSum, 0);
      monoSplitter.connect(monoSum, 1);
      monoSum.connect(monoMerger, 0, 0);
      monoSum.connect(monoMerger, 0, 1);
      monoMerger.connect(this.stageMonoGain);
      this.stageMonoGain.connect(this.stageOutput);

      const cfSplitter = this.ctx.createChannelSplitter(2);
      const cfMerger = this.ctx.createChannelMerger(2);
      const cfDirectL = this.ctx.createGain();
      const cfDirectR = this.ctx.createGain();
      cfDirectL.gain.value = 0.84;
      cfDirectR.gain.value = 0.84;
      const cfLowL = this.ctx.createBiquadFilter();
      const cfLowR = this.ctx.createBiquadFilter();
      cfLowL.type = 'lowpass';
      cfLowR.type = 'lowpass';
      cfLowL.frequency.value = 700;
      cfLowR.frequency.value = 700;
      const cfCrossL = this.ctx.createGain();
      const cfCrossR = this.ctx.createGain();
      cfCrossL.gain.value = 0.2;
      cfCrossR.gain.value = 0.2;
      this.stageCrossfeedGain = this.ctx.createGain();
      this.stageInput.connect(cfSplitter);
      cfSplitter.connect(cfDirectL, 0);
      cfDirectL.connect(cfMerger, 0, 0);
      cfSplitter.connect(cfDirectR, 1);
      cfDirectR.connect(cfMerger, 0, 1);
      cfSplitter.connect(cfLowL, 0);
      cfLowL.connect(cfCrossL);
      cfCrossL.connect(cfMerger, 0, 1);
      cfSplitter.connect(cfLowR, 1);
      cfLowR.connect(cfCrossR);
      cfCrossR.connect(cfMerger, 0, 0);
      cfMerger.connect(this.stageCrossfeedGain);
      this.stageCrossfeedGain.connect(this.stageOutput);

      if (typeof this.ctx.createStereoPanner === 'function') {
        this.stereoPanner = this.ctx.createStereoPanner();
        this.stereoPanner.pan.value = this.balance;
      }

      this.applyStereoStageNode();
      this.applyNormalizationNode();

      this.synthBus = this.ctx.createGain();
      this.synthBus.gain.value = 0.72;

      this.synthBus.connect(this.preampGain);
      this.preampGain.connect(this.bassBoostFilter);
      this.bassBoostFilter.connect(this.vocalClarityFilter);
      let prevNode: AudioNode = this.vocalClarityFilter;
      for (const filter of this.eqFilters) {
        prevNode.connect(filter);
        prevNode = filter;
      }
      prevNode.connect(this.compressor);
      this.compressor.connect(this.compMakeupGain);
      this.compMakeupGain.connect(this.limiter);
      this.limiter.connect(this.stageInput);
      if (this.stereoPanner) {
        this.stageOutput.connect(this.stereoPanner);
        this.stereoPanner.connect(this.analyser);
      } else {
        this.stageOutput.connect(this.analyser);
      }
      this.analyser.connect(this.masterGain);
      this.masterGain.connect(this.ctx.destination);
    }

    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  private computeEffectivePreampDb(): number {
    const baseEqPreamp = computeEqPreampDb(this.eq10Gains);
    const quickPeak = Math.max(this.bassBoostDb * 0.75, this.vocalClarityDb * 0.75);
    const combined =
      baseEqPreamp < 0 && quickPeak > 0
        ? baseEqPreamp - Math.min(3.5, quickPeak * 0.4)
        : Math.min(baseEqPreamp, -quickPeak * 0.8);
    return Math.max(-14, Math.min(0, Math.round(combined * 10) / 10));
  }

  private applyPreampNode(): void {
    if (!this.preampGain || !this.ctx) return;
    const preampLinear = Math.pow(10, this.computeEffectivePreampDb() / 20);
    this.preampGain.gain.setTargetAtTime(preampLinear, this.ctx.currentTime, 0.025);
  }

  private applyStereoStageNode(): void {
    if (!this.ctx || !this.stageBypassGain || !this.stageMonoGain || !this.stageCrossfeedGain) return;
    const now = this.ctx.currentTime;
    const monoTarget = this.monoMode ? 1 : 0;
    const crossfeedTarget = !this.monoMode && this.crossfeed ? 1 : 0;
    const bypassTarget = !this.monoMode && !this.crossfeed ? 1 : 0;
    this.stageMonoGain.gain.setTargetAtTime(monoTarget, now, 0.025);
    this.stageCrossfeedGain.gain.setTargetAtTime(crossfeedTarget, now, 0.025);
    this.stageBypassGain.gain.setTargetAtTime(bypassTarget, now, 0.025);
  }

  private isSameOriginAudioUrl(url: string): boolean {
    if (!url) return false;
    if (url.startsWith('/api/music/sc-stream') || url.startsWith('/api/music/stream')) {
      return true;
    }
    if (typeof window === 'undefined') return false;
    try {
      const parsed = new URL(url, window.location.origin);
      return parsed.origin === window.location.origin;
    } catch {
      return false;
    }
  }

  private tryConnectRemoteElementToWebAudio(el: HTMLAudioElement, playbackUrl: string): boolean {
    if (this.isMobileWeb() || !this.isSameOriginAudioUrl(playbackUrl)) {
      return false;
    }
    const existing = this.remoteSourceNodes.get(el);
    if (existing) {
      el.volume = 1;
      return true;
    }
    const ctx = this.ensureContext();
    if (!ctx || !this.preampGain) {
      return false;
    }
    try {
      const node = ctx.createMediaElementSource(el);
      node.connect(this.preampGain);
      this.remoteSourceNodes.set(el, node);
      el.volume = 1;
      return true;
    } catch {
      return false;
    }
  }

  private isRemoteAudioTrack(track: Track | null): boolean {
    if (!track) return false;
    if (track.sourceType === 'stream' && Boolean(track.streamUrl)) return true;
    return Boolean(
      track.sourceType === 'local' &&
        track.objectUrl &&
        /^https?:\/\//i.test(track.objectUrl),
    );
  }

  private getDirectMediaUrl(track: Track | null): string | null {
    if (!track) return null;
    if (track.sourceType === 'stream') return track.streamUrl ?? null;
    if (track.sourceType === 'local') return track.objectUrl ?? null;
    return null;
  }

  private isProxyableStreamUrl(rawUrl: string): boolean {
    if (hasNativeAudioPlayer()) return false;
    try {
      const parsed = new URL(rawUrl);
      const host = parsed.hostname.toLowerCase();
      return (
        host === 'saavncdn.com' ||
        host.endsWith('.saavncdn.com') ||
        host === 'jiosaavn.com' ||
        host.endsWith('.jiosaavn.com') ||
        host === 'audius.co' ||
        host.endsWith('.audius.co') ||
        host === 'soundhelix.com' ||
        host.endsWith('.soundhelix.com')
      );
    } catch {
      return false;
    }
  }

  private toPlaybackStreamUrl(rawUrl: string): string {
    if (rawUrl.startsWith('/api/music/')) {
      return rawUrl;
    }
    if (this.isProxyableStreamUrl(rawUrl)) {
      return `/api/music/stream?url=${encodeURIComponent(rawUrl)}`;
    }
    return rawUrl;
  }

  private parseScStreamId(url: string | null | undefined): string | null {
    if (!url) return null;
    const m = /^\/api\/music\/sc-stream\?id=(\d{4,14})(?:&.*)?$/.exec(url.trim());
    return m ? m[1] : null;
  }

  private getRemoteBaseSrc(el: HTMLAudioElement | null | undefined): string | null {
    const src = el?.getAttribute('data-mx-src');
    if (!src) return null;
    const scId = this.parseScStreamId(src);
    return scId ? `/api/music/sc-stream?id=${scId}` : src;
  }

  private isAbsoluteSeekableTimeline(el: HTMLAudioElement): boolean {
    if (this.scSeekOffsetSec <= 0) return false;
    try {
      if (el.seekable && el.seekable.length > 0 && el.seekable.start(0) > 2) {
        return true;
      }
    } catch {
      // Ignore seekable read errors
    }
    return false;
  }

  private getRemoteLogicalTime(el: HTMLAudioElement): number {
    const raw = Number.isFinite(el.currentTime) && el.currentTime >= 0 ? el.currentTime : 0;
    if (this.scSeekOffsetSec <= 0) return raw;
    if (this.isAbsoluteSeekableTimeline(el)) return raw;
    return raw + this.scSeekOffsetSec;
  }

  private canElementSeekDirectly(el: HTMLAudioElement, targetLogicalSec: number): boolean {
    const localTarget = this.isAbsoluteSeekableTimeline(el)
      ? targetLogicalSec
      : targetLogicalSec - this.scSeekOffsetSec;
    if (localTarget < 0) return false;
    try {
      for (let i = 0; i < el.seekable.length; i += 1) {
        const start = el.seekable.start(i);
        const end = el.seekable.end(i);
        if (localTarget >= start - 0.1 && localTarget <= end + 0.1) {
          return true;
        }
      }
    } catch {
      return false;
    }
    return false;
  }

  private attachRemoteListeners(el: HTMLAudioElement): void {
    el.addEventListener('loadedmetadata', () => {
      if (
        el === this.remoteAudioEl &&
        this.activeMode === 'remote' &&
        this.currentTrack &&
        Number.isFinite(el.duration) &&
        el.duration > 0
      ) {
        const reported = Math.round(el.duration);
        const isSuspiciousShortChunk = reported < 35 && this.currentTrack.durationSec > 45;
        const isSegmentTail =
          this.scSeekOffsetSec > 0 &&
          !this.isAbsoluteSeekableTimeline(el) &&
          reported < this.currentTrack.durationSec - 10;
        if (!isSuspiciousShortChunk && !isSegmentTail) {
          this.callbacks.onDurationChange?.(this.currentTrack.id, reported);
        }
      }
    });
    el.addEventListener('loadeddata', () => {
      if (el === this.remoteAudioEl) {
        this.clearRemoteStallTimer();
        if (this.activeMode === 'remote') {
          this.setBuffering(false);
        }
      }
    });
    el.addEventListener('ended', () => {
      if (el === this.remoteAudioEl && this.activeMode === 'remote') {
        this.isPlaying = false;
        this.setBuffering(false);
        this.stopLoop();
        this.callbacks.onTrackEnded();
      }
    });
    el.addEventListener('playing', () => {
      if (el !== this.remoteAudioEl) return;
      this.remoteRetryCount = 0;
      this.clearRemoteRetryTimer();
      this.clearRemoteStallTimer();
      this.setBuffering(false);
      const provider = detectStreamProviderKey(
        this.currentTrack?.streamUrl,
        this.currentTrack?.streamProvider,
      );
      const latency = this.lastTrackLoadMs > 0 ? Math.max(0, performance.now() - this.lastTrackLoadMs) : undefined;
      recordProviderSuccess(provider, latency);
      this.notifyPlaybackStarted();
    });
    el.addEventListener('canplay', () => {
      if (el === this.remoteAudioEl) {
        this.clearRemoteStallTimer();
        if (this.activeMode === 'remote') {
          this.setBuffering(false);
        }
      }
    });
    el.addEventListener('timeupdate', () => {
      if (el !== this.remoteAudioEl || this.activeMode !== 'remote' || !this.currentTrack) return;
      const logicalTime = this.getRemoteLogicalTime(el);
      if (!this.shouldAcceptReportedTime(logicalTime)) return;
      this.currentTimeSec = logicalTime;
      const nowMs = performance.now();
      if (nowMs - this.lastRemoteTimeEmitMs >= 240) {
        this.lastRemoteTimeEmitMs = nowMs;
        this.callbacks.onTimeUpdate(logicalTime);
      }
    });
    el.addEventListener('waiting', () => {
      if (el !== this.remoteAudioEl || this.activeMode !== 'remote' || !this.isPlaying) return;
      if (this.currentTimeSec > 1) recordStreamBuffering();
      this.setBuffering(true);
      this.armRemoteStallTimer();
    });
    el.addEventListener('stalled', () => {
      if (el !== this.remoteAudioEl || this.activeMode !== 'remote' || !this.isPlaying) return;
      if (this.currentTimeSec > 1) recordStreamBuffering();
      this.setBuffering(true);
      this.armRemoteStallTimer();
    });
    el.addEventListener('error', () => {
      if (el !== this.remoteAudioEl) return;
      this.clearRemoteStallTimer();
      if (this.activeMode === 'remote') {
        this.setBuffering(false);
      }
      if (this.activeMode === 'remote' && this.currentTrack) {
        const provider = detectStreamProviderKey(
          this.currentTrack.streamUrl,
          this.currentTrack.streamProvider,
        );
        recordProviderSlowOrFail(provider, true);
        const isHidden = typeof document !== 'undefined' && document.hidden;
        if (this.retryRemotePlayback(this.currentTrack, el)) {
          return;
        }
        // Do NOT kill direct <audio> to switch to a YouTube iframe while hidden on mobile;
        // let App try a fresh direct stream or auto-advance cleanly to the next song.
        if (isHidden) {
          this.callbacks.onRemoteStallFallback?.(this.currentTrack);
          return;
        }
        const usableYt = this.pickPlayableYtVideoId(this.currentTrack);
        if (usableYt) {
          this.activeMode = 'youtube';
          this.loadYouTubeTrack(usableYt, this.isPlaying);
          if (this.isPlaying) {
            this.startLoop();
          }
        } else {
          this.callbacks.onRemoteStallFallback?.(this.currentTrack);
        }
      }
    });
  }

  private clearRemoteRetryTimer(): void {
    if (this.remoteRetryTimer !== null) {
      window.clearTimeout(this.remoteRetryTimer);
      this.remoteRetryTimer = null;
    }
  }

  private retryRemotePlayback(track: Track, el: HTMLAudioElement): boolean {
    if (!this.isPlaying || this.remoteRetryCount >= 3) return false;
    const rawSrc = el.getAttribute('data-mx-src') || el.src;
    if (!rawSrc) return false;
    this.remoteRetryCount += 1;
    const resumeAt = Math.max(0, this.currentTimeSec || this.getRemoteLogicalTime(el) || 0);
    const delayMs = this.remoteRetryCount === 1 ? 450 : this.remoteRetryCount === 2 ? 1100 : 2200;
    const scId = this.parseScStreamId(rawSrc);
    const scResumeSec = scId && resumeAt > 2 ? Math.floor(resumeAt) : 0;
    const retryUrl = scId
      ? scResumeSec > 0
        ? `/api/music/sc-stream?id=${scId}&startSec=${scResumeSec}`
        : `/api/music/sc-stream?id=${scId}`
      : stepDownStreamBitrate(rawSrc);
    this.clearRemoteRetryTimer();
    this.remoteRetryTimer = window.setTimeout(() => {
      this.remoteRetryTimer = null;
      if (
        this.activeMode !== 'remote' ||
        !this.isPlaying ||
        this.currentTrack?.id !== track.id ||
        this.remoteAudioEl !== el
      ) {
        return;
      }
      try {
        if (scId) {
          this.scSeekOffsetSec = scResumeSec;
        }
        if (retryUrl) {
          el.setAttribute('data-mx-src', retryUrl);
          el.src = retryUrl;
        }
        el.muted = this.muted;
        el.playbackRate = this.playbackRate;
        el.load();
        if (!scId && resumeAt > 0.5) {
          const restorePos = () => {
            try {
              el.currentTime = resumeAt;
            } catch {
              // Ignore seek errors
            }
          };
          el.addEventListener('loadedmetadata', restorePos, { once: true });
        }
        this.armRemoteStallTimer();
        void el.play().catch((err: unknown) => {
          const name =
            err && typeof err === 'object' && 'name' in err ? String((err as { name?: unknown }).name) : '';
          if (name === 'AbortError') return;
          if (this.activeMode !== 'remote' || !this.isPlaying || this.currentTrack?.id !== track.id) {
            return;
          }
          this.clearRemoteStallTimer();
          this.setBuffering(false);
          if (typeof document !== 'undefined' && document.hidden) {
            if (!this.retryRemotePlayback(track, el)) {
              this.callbacks.onRemoteStallFallback?.(track);
            }
            return;
          }
          this.triggerRemoteFallback(track);
        });
      } catch {
        this.clearRemoteStallTimer();
        this.setBuffering(false);
        if (typeof document !== 'undefined' && document.hidden) {
          this.callbacks.onRemoteStallFallback?.(track);
          return;
        }
        this.triggerRemoteFallback(track);
      }
    }, delayMs);
    return true;
  }

  private pickPlayableYtVideoId(track: Track): string | null {
    const candidates = [track.ytVideoId, ...(track.altYtVideoIds ?? [])];
    for (const id of candidates) {
      if (id && !this.blockedYtVideoIds.has(id)) {
        return id;
      }
    }
    return null;
  }

  private notifyPlaybackStarted(): void {
    if (!this.currentTrack) return;
    if (this.startedNotifyTrackId === this.currentTrack.id) return;
    this.startedNotifyTrackId = this.currentTrack.id;
    this.setBuffering(false);
    this.callbacks.onPlaybackStarted?.(this.currentTrack);
  }

  private setBuffering(next: boolean): void {
    if (this.isBuffering === next) return;
    this.isBuffering = next;
    this.callbacks.onBufferingChange?.(next);
  }

  private ensureAudioElement(isRemote: boolean): HTMLAudioElement | null {
    if (typeof window === 'undefined') return null;
    if (isRemote) {
      if (!this.remoteAudioEl) {
        const el = new Audio();
        el.preload = 'auto';
        el.setAttribute('playsinline', '');
        el.setAttribute('webkit-playsinline', '');
        el.setAttribute('x-webkit-airplay', 'allow');
        this.attachRemoteListeners(el);
        this.remoteAudioEl = el;
      }
      this.remoteAudioEl.muted = this.muted;
      this.remoteAudioEl.volume = this.muted
        ? 0
        : this.volume * this.crossfadeGainScale * this.sleepFadeScale;
      return this.remoteAudioEl;
    }

    if (!this.audioEl) {
      const el = new Audio();
      el.preload = 'metadata';
      el.setAttribute('playsinline', '');
      el.setAttribute('webkit-playsinline', '');
      el.setAttribute('x-webkit-airplay', 'allow');
      el.addEventListener('timeupdate', () => {
        if (this.activeMode !== 'local' || !this.currentTrack) return;
        if (!this.shouldAcceptReportedTime(el.currentTime)) return;
        this.currentTimeSec = el.currentTime;
        const nowMs = performance.now();
        if (nowMs - this.lastRemoteTimeEmitMs >= 240) {
          this.lastRemoteTimeEmitMs = nowMs;
          this.callbacks.onTimeUpdate(el.currentTime);
        }
      });
      el.addEventListener('ended', () => {
        if (this.activeMode === 'local') {
          this.isPlaying = false;
          this.stopLoop();
          this.callbacks.onTrackEnded();
        }
      });
      el.addEventListener('error', () => {
        if (this.activeMode === 'local' && this.currentTrack) {
          this.setBuffering(false);
          this.callbacks.onRemoteStallFallback?.(this.currentTrack);
        }
      });
      this.audioEl = el;
    }

    // On mobile browsers, routing <audio> through AudioContext causes background OS suspension
    // to silence local/offline tracks. Keep direct native <audio> output on mobile web.
    if (!this.isMobileWeb()) {
      const ctx = this.ensureContext();
      if (ctx && !this.mediaSource && this.eqFilters.length > 0) {
        try {
          this.mediaSource = ctx.createMediaElementSource(this.audioEl);
          this.mediaSource.connect(this.preampGain ?? this.eqFilters[0]);
        } catch {
          // Ignore reattach
        }
      }
    }

    return this.audioEl;
  }

  private ensureYouTubeHost(): HTMLDivElement | null {
    if (typeof document === 'undefined') return null;
    if (!this.ytHostEl) {
      const host = document.createElement('div');
      host.id = 'melodix-yt-host';
      host.setAttribute('aria-hidden', 'true');
      host.style.cssText =
        'position:fixed;right:0;bottom:0;width:200px;height:200px;opacity:0.001;pointer-events:none;z-index:-1;';
      const inner = document.createElement('div');
      inner.id = 'melodix-yt-player';
      host.appendChild(inner);
      document.body.appendChild(host);
      this.ytHostEl = host;
    }
    return this.ytHostEl;
  }

  private syncYtPlayerSettings(): void {
    if (!this.ytPlayer || !this.ytReady) return;
    const vol = this.muted
      ? 0
      : Math.round(this.volume * this.crossfadeGainScale * this.sleepFadeScale * 100);
    if (this.lastYtVolume !== vol) {
      this.lastYtVolume = vol;
      this.ytPlayer.setVolume(vol);
    }
    if (this.lastYtMuted !== this.muted) {
      this.lastYtMuted = this.muted;
      if (this.muted) this.ytPlayer.mute();
      else this.ytPlayer.unMute();
    }
    if (this.lastYtRate !== this.playbackRate) {
      this.lastYtRate = this.playbackRate;
      this.ytPlayer.setPlaybackRate(this.playbackRate);
    }
  }

  private createYouTubePlayer(initialVideoId?: string, initialAutoPlay = false): void {
    this.ensureYouTubeHost();
    void loadYouTubeIframeApi().then((YT) => {
      if (!YT || this.ytPlayer) return;
      const target = document.getElementById('melodix-yt-player');
      if (!target) return;

      const effectiveVideoId = this.pendingYtVideoId ?? initialVideoId;
      this.ytPlayer = new YT.Player(target, {
        height: 200,
        width: 200,
        ...(effectiveVideoId ? { videoId: effectiveVideoId } : {}),
        playerVars: {
          autoplay: (this.pendingYtPlay || initialAutoPlay) ? 1 : 0,
          controls: 0,
          disablekb: 1,
          fs: 0,
          modestbranding: 1,
          playsinline: 1,
          rel: 0,
          origin: window.location.origin,
        },
        events: {
          onReady: () => {
            this.ytReady = true;
            if (!this.ytPlayer) return;
            this.syncYtPlayerSettings();
            if (this.activeMode === 'youtube' && this.pendingYtVideoId) {
              const startSec = this.currentTimeSec > 0.5 ? this.currentTimeSec : 0;
              if (this.pendingYtPlay) {
                if (startSec > 0.5) {
                  this.ytPlayer.loadVideoById(this.pendingYtVideoId, startSec);
                } else {
                  this.ytPlayer.loadVideoById(this.pendingYtVideoId);
                }
              } else if (startSec > 0.5) {
                this.ytPlayer.cueVideoById(this.pendingYtVideoId, startSec);
              } else {
                this.ytPlayer.cueVideoById(this.pendingYtVideoId);
              }
            }
          },
          onStateChange: (ev) => {
            if (this.activeMode !== 'youtube' || !this.ytPlayer) return;
            if (ev.data === YT.PlayerState.PLAYING) {
              this.clearYtStallTimer();
              this.setBuffering(false);
              if (this.currentTrack) {
                this.ytPlayingTrackId = this.currentTrack.id;
              }
              this.notifyPlaybackStarted();
              if (this.isPlaying && this.tickTimer === null) {
                this.startLoop();
              }
              try {
                const dur = this.ytPlayer.getDuration();
                if (this.currentTrack && Number.isFinite(dur) && dur > 10) {
                  this.callbacks.onDurationChange?.(this.currentTrack.id, Math.round(dur));
                }
              } catch {
                // Ignore transient YouTube duration query error
              }
            } else if (ev.data === YT.PlayerState.BUFFERING) {
              if (this.isPlaying) {
                this.setBuffering(true);
              }
            } else if (ev.data === YT.PlayerState.PAUSED || ev.data === 5) {
              this.setBuffering(false);
            } else if (ev.data === YT.PlayerState.ENDED) {
              this.clearYtStallTimer();
              this.setBuffering(false);
              this.isPlaying = false;
              this.stopLoop();
              this.callbacks.onTrackEnded();
            }
          },
          onError: (ev) => {
            if (this.activeMode === 'youtube') {
              this.clearYtStallTimer();
              this.setBuffering(false);
              const failedId = this.activeYtVideoId ?? this.pendingYtVideoId ?? this.currentTrack?.ytVideoId;
              const code = typeof ev?.data === 'number' ? ev.data : undefined;
              if (failedId && (code === 2 || code === 5 || code === 100 || code === 101 || code === 150)) {
                this.blockedYtVideoIds.add(failedId);
              }
              if (this.currentTrack && this.callbacks.onYouTubeFallback) {
                this.callbacks.onYouTubeFallback(this.currentTrack, failedId ?? undefined, code);
              } else {
                this.isPlaying = false;
                this.stopLoop();
              }
            }
          },
        },
      });
    });
  }

  public prewarmYouTube(): void {
    if (typeof window === 'undefined' || hasNativeAudioPlayer()) return;
    if (this.ytPlayer || this.ytReady) return;
    this.createYouTubePlayer();
  }

  public preloadTrack(track: Track): void {
    if (typeof window === 'undefined' || hasNativeAudioPlayer()) return;
    if (track.sourceType !== 'stream') return;

    const mediaUrl = this.getDirectMediaUrl(track);
    if (!mediaUrl) return;
    const isScStream = mediaUrl.startsWith('/api/music/sc-stream');
    if (!isScStream && !this.isProxyableStreamUrl(mediaUrl)) return;
    if (this.warmedUrls.has(mediaUrl)) return;
    if (this.warmedUrls.size > 200) {
      const first = this.warmedUrls.values().next().value;
      if (first) this.warmedUrls.delete(first);
    }
    this.warmedUrls.add(mediaUrl);
    // Warm the first ~10 seconds in server RAM without touching the active player or YouTube iframe
    const warmUrl = isScStream
      ? `${mediaUrl}${mediaUrl.includes('?') ? '&' : '?'}warm=1`
      : `/api/music/warm?url=${encodeURIComponent(mediaUrl)}`;
    void fetch(warmUrl).catch(() => {});
  }

  private clearStandbyRemote(): void {
    this.standbyRemoteUrl = null;
    if (this.standbyRemoteAudioEl) {
      try {
        this.standbyRemoteAudioEl.pause();
        this.standbyRemoteAudioEl.removeAttribute('data-mx-src');
        this.standbyRemoteAudioEl.removeAttribute('src');
        this.standbyRemoteAudioEl.load();
      } catch {
        // Ignore teardown issues on standby deck
      }
    }
  }

  /**
   * Primes the next track for near-zero-gap transitions in background and foreground:
   * - On Android native APK: queues the next direct stream inside Media3 ExoPlayer.
   * - On Web / Desktop / PWA: pre-buffers the next track on a standby <audio> deck
   *   so loadTrack() can hot-swap elements instead of resetting src and re-decoding.
   */
  public preloadNextTrack(track: Track | null): void {
    if (typeof window === 'undefined') return;

    if (!track || track.sourceType !== 'stream') {
      if (hasNativeAudioPlayer()) {
        nativeAudioQueueNext({ url: '' });
      }
      this.clearStandbyRemote();
      return;
    }

    const mediaUrl = this.getDirectMediaUrl(track);
    if (!mediaUrl || !this.isRemoteAudioTrack(track)) {
      if (hasNativeAudioPlayer()) {
        nativeAudioQueueNext({ url: '' });
      }
      this.clearStandbyRemote();
      return;
    }

    if (hasNativeAudioPlayer()) {
      nativeAudioQueueNext({
        url: mediaUrl,
        userAgent: track.streamUserAgent,
        trackId: track.id,
      });
      return;
    }

    const playbackUrl = this.toPlaybackStreamUrl(mediaUrl);
    if (this.remoteAudioEl?.getAttribute('data-mx-src') === playbackUrl) {
      return;
    }
    if (this.standbyRemoteUrl === playbackUrl && this.standbyRemoteAudioEl && !this.standbyRemoteAudioEl.error) {
      return;
    }

    // On mobile browsers (iOS Safari / Android Chrome), keep playback pinned to the single
    // user-gesture-unlocked <audio> element instead of creating a second standby deck that
    // could hit NotAllowedError during background auto-advance. Warm server RAM instead.
    if (this.isMobileWeb() || this.isBuffering) {
      this.clearStandbyRemote();
      this.preloadTrack(track);
      return;
    }

    if (!this.standbyRemoteAudioEl) {
      const el = new Audio();
      el.preload = 'auto';
      el.setAttribute('playsinline', '');
      el.setAttribute('webkit-playsinline', '');
      el.setAttribute('x-webkit-airplay', 'allow');
      this.attachRemoteListeners(el);
      this.standbyRemoteAudioEl = el;
    }

    const standby = this.standbyRemoteAudioEl;
    this.standbyRemoteUrl = playbackUrl;
    try {
      standby.pause();
      standby.volume = this.muted
        ? 0
        : this.volume * this.crossfadeGainScale * this.sleepFadeScale;
      standby.playbackRate = this.playbackRate;
      standby.setAttribute('data-mx-src', playbackUrl);
      standby.src = playbackUrl;
      standby.load();
    } catch {
      this.clearStandbyRemote();
    }
  }

  private loadYouTubeTrack(videoId: string, autoPlay: boolean): void {
    this.pendingYtVideoId = videoId;
    this.activeYtVideoId = videoId;
    this.pendingYtPlay = autoPlay;
    this.ytPlayingTrackId = null;

    if (autoPlay) {
      this.setBuffering(true);
      this.armYtStallTimer();
    } else {
      this.setBuffering(false);
      this.clearYtStallTimer();
    }

    if (this.ytPlayer && this.ytReady) {
      const startSec = this.currentTimeSec > 0.5 ? this.currentTimeSec : 0;
      try {
        if (autoPlay) {
          if (startSec > 0.5) {
            this.ytPlayer.loadVideoById(videoId, startSec);
          } else {
            this.ytPlayer.loadVideoById(videoId);
          }
        } else if (startSec > 0.5) {
          this.ytPlayer.cueVideoById(videoId, startSec);
        } else {
          this.ytPlayer.cueVideoById(videoId);
        }
        this.syncYtPlayerSettings();
      } catch {
        // Retry once via fresh player if the existing iframe instance threw during load
        this.ytReady = false;
        this.ytPlayer = null;
        this.createYouTubePlayer(videoId, autoPlay);
      }
      return;
    }

    this.createYouTubePlayer(videoId, autoPlay);
  }

  public replayCurrentTrack(): boolean {
    if (!this.currentTrack) return false;
    this.cancelPendingUpgrade();
    this.stopLoop();
    this.clearRemoteRetryTimer();
    this.clearRemoteStallTimer();
    this.clearYtStallTimer();
    this.remoteRetryCount = 0;
    this.currentTimeSec = 0;
    this.lastExplicitSeekZeroMs = Date.now();
    this.pendingSeekTarget = { sec: 0, setAtMs: Date.now() };
    this.lastRemoteTimeEmitMs = performance.now();
    this.lastNativePosForBuffer = -1;
    this.crossfadeGainScale = 1;
    this.crossfadeInDurationMs = 0;
    this.pendingCrossfadeIn = false;
    this.silenceAccumulatorMs = 0;
    this.analyserHadSignal = false;
    this.synthStepIndex = 0;
    this.synthStepAccumulatorMs = 0;
    this.startedNotifyTrackId = null;
    this.applyEffectiveOutputVolume(1);
    this.callbacks.onTimeUpdate(0);

    if (this.activeMode === 'native') {
      // ExoPlayer stays paused/ended on resume() after STATE_ENDED; clear nativeLoadedUrl
      // so play() restarts cleanly from positionSec: 0.
      this.nativeLoadedUrl = null;
      this.play();
      return true;
    }

    if (this.activeMode === 'remote' && this.remoteAudioEl) {
      const el = this.remoteAudioEl;
      const scId = this.parseScStreamId(el.getAttribute('data-mx-src') || el.src);
      if (scId && this.scSeekOffsetSec > 0) {
        this.scSeekOffsetSec = 0;
        const baseUrl = `/api/music/sc-stream?id=${scId}`;
        el.setAttribute('data-mx-src', baseUrl);
        el.src = baseUrl;
      } else if (el.error) {
        el.load();
      } else {
        const resetZero = () => {
          try {
            el.currentTime = 0;
          } catch {
            // Ignore seek errors before metadata finishes
          }
        };
        if (el.readyState >= 1) {
          resetZero();
        } else {
          el.addEventListener('loadedmetadata', resetZero, { once: true });
        }
      }
      this.play();
      return true;
    }

    if (this.activeMode === 'local' && this.audioEl) {
      try {
        this.audioEl.currentTime = 0;
      } catch {
        // Ignore seek errors before metadata finishes
      }
      this.play();
      return true;
    }

    if (this.activeMode === 'youtube') {
      if (this.ytPlayer && this.ytReady) {
        this.isPlaying = true;
        this.pendingYtPlay = true;
        this.setBuffering(true);
        this.armYtStallTimer();
        try {
          this.ytPlayer.seekTo(0, true);
          this.ytPlayer.playVideo();
        } catch {
          return false;
        }
        this.startLoop();
        return true;
      }
      return false;
    }

    if (this.activeMode === 'synth') {
      this.play();
      return true;
    }

    return false;
  }

  public loadTrack(track: Track, autoPlay: boolean): void {
    this.cancelPendingUpgrade();
    const incomingMediaUrl = this.getDirectMediaUrl(track);
    const incomingIsRemote = this.isRemoteAudioTrack(track);
    const incomingWillUseNative =
      Boolean(incomingMediaUrl) &&
      (track.sourceType === 'local' || track.sourceType === 'stream') &&
      incomingIsRemote &&
      hasNativeAudioPlayer();
    const incomingYtId = this.pickPlayableYtVideoId(track);

    // If the exact same track and media source are already loaded, resume/pause in place instead of resetting to 0:00
    // (unless it already reached the end, in which case restart cleanly from 0:00).
    if (this.currentTrack?.id === track.id) {
      const sameNative =
        incomingWillUseNative &&
        this.activeMode === 'native' &&
        Boolean(incomingMediaUrl) &&
        (this.nativeLoadedUrl === incomingMediaUrl || this.pendingNativeUrl === incomingMediaUrl);
      const sameRemote =
        !incomingWillUseNative &&
        incomingIsRemote &&
        this.activeMode === 'remote' &&
        incomingMediaUrl !== null &&
        this.getRemoteBaseSrc(this.remoteAudioEl) === this.toPlaybackStreamUrl(incomingMediaUrl);
      const sameLocal =
        !incomingIsRemote &&
        this.activeMode === 'local' &&
        Boolean(incomingMediaUrl) &&
        this.audioEl?.getAttribute('data-mx-src') === incomingMediaUrl;
      const sameYt =
        !incomingMediaUrl &&
        this.activeMode === 'youtube' &&
        Boolean(incomingYtId) &&
        (this.activeYtVideoId === incomingYtId || this.pendingYtVideoId === incomingYtId);

      if (sameNative || sameRemote || sameLocal || sameYt) {
        this.currentTrack = track;
        if (autoPlay) {
          let isYtEnded = false;
          if (sameYt && this.ytPlayer && this.ytReady) {
            try {
              // YT.PlayerState.ENDED === 0
              isYtEnded = this.ytPlayer.getPlayerState?.() === 0;
            } catch {
              isYtEnded = false;
            }
          }
          const hasEnded =
            (sameRemote && Boolean(this.remoteAudioEl?.ended)) ||
            (sameLocal && Boolean(this.audioEl?.ended)) ||
            isYtEnded;
          if (hasEnded) {
            this.replayCurrentTrack();
          } else {
            this.play();
          }
        } else {
          this.pause();
        }
        return;
      }
    }

    const isSameTrackReload = this.currentTrack?.id === track.id;
    let preservedPos = 0;
    if (isSameTrackReload) {
      let livePos = Number.isFinite(this.currentTimeSec) ? Math.max(0, this.currentTimeSec) : 0;
      if (this.activeMode === 'youtube' && this.ytPlayer && this.ytReady && typeof this.ytPlayer.getCurrentTime === 'function') {
        try {
          const ytPos = Number(this.ytPlayer.getCurrentTime());
          if (Number.isFinite(ytPos) && ytPos > livePos) livePos = ytPos;
        } catch {
          // Ignore YouTube time query errors
        }
      } else if (this.activeMode === 'remote' && this.remoteAudioEl && Number.isFinite(this.remoteAudioEl.currentTime)) {
        livePos = Math.max(livePos, this.getRemoteLogicalTime(this.remoteAudioEl));
      } else if (this.activeMode === 'local' && this.audioEl && Number.isFinite(this.audioEl.currentTime)) {
        livePos = Math.max(livePos, this.audioEl.currentTime);
      }
      const prevDur = this.getActiveDurationSec();
      const wasAtEnd =
        (prevDur > 10 && livePos >= prevDur - 1.5) ||
        (this.activeMode === 'remote' && Boolean(this.remoteAudioEl?.ended)) ||
        (this.activeMode === 'local' && Boolean(this.audioEl?.ended));
      preservedPos = wasAtEnd ? 0 : livePos;
    }

    this.stopLoop();
    this.clearRemoteRetryTimer();
    this.remoteRetryCount = 0;
    this.scSeekOffsetSec = 0;
    this.currentTrack = track;
    this.currentTimeSec = preservedPos;
    this.applyNormalizationNode();
    this.applyEffectiveOutputVolume(this.crossfadeGainScale);
    this.syncNativeEffects();
    this.lastTrackLoadMs = Date.now();
    this.lastExplicitSeekZeroMs = 0;
    this.pendingSeekTarget = null;
    this.ytPlayingTrackId = null;
    this.startedNotifyTrackId = null;
    this.synthStepIndex = 0;
    this.synthStepAccumulatorMs = 0;
    this.pendingNativeUrl = null;
    this.nativeLoadedUrl = null;
    this.silenceAccumulatorMs = 0;
    this.analyserHadSignal = false;
    if (autoPlay && this.crossfadeSec > 0 && this.pendingCrossfadeIn) {
      this.crossfadeGainScale = 0.02;
      this.crossfadeInStartMs = performance.now();
      this.crossfadeInDurationMs = Math.min(this.crossfadeSec, 6) * 1000;
    } else {
      this.crossfadeGainScale = 1;
      this.crossfadeInDurationMs = 0;
    }
    this.pendingCrossfadeIn = false;

    const mediaUrl = this.getDirectMediaUrl(track);
    const isRemote = this.isRemoteAudioTrack(track);
    const willUseNative =
      Boolean(mediaUrl) &&
      (track.sourceType === 'local' || track.sourceType === 'stream') &&
      isRemote &&
      hasNativeAudioPlayer();
    const usableYtVideoId = this.pickPlayableYtVideoId(track);
    const willUseYouTube =
      !(mediaUrl && (track.sourceType === 'local' || track.sourceType === 'stream')) &&
      track.sourceType === 'stream' &&
      Boolean(usableYtVideoId);

    const willUseRemote =
      Boolean(mediaUrl && (track.sourceType === 'local' || track.sourceType === 'stream')) &&
      !willUseNative &&
      isRemote;
    const willUseLocal =
      Boolean(mediaUrl && (track.sourceType === 'local' || track.sourceType === 'stream')) &&
      !willUseNative &&
      !isRemote;

    const incomingPlaybackUrl =
      willUseRemote && mediaUrl ? this.toPlaybackStreamUrl(mediaUrl) : null;
    const canSwapStandby = Boolean(
      !this.isMobileWeb() &&
        willUseRemote &&
        incomingPlaybackUrl &&
        this.standbyRemoteAudioEl &&
        this.standbyRemoteUrl === incomingPlaybackUrl &&
        !this.standbyRemoteAudioEl.error &&
        this.standbyRemoteAudioEl.readyState >= 1,
    );

    // Skip redundant pause() when immediately replacing src on the same <audio> element
    // so mobile OS keeps background audio focus alive between songs.
    if (this.audioEl && !(willUseLocal && autoPlay && this.activeMode === 'local')) {
      this.audioEl.pause();
    }
    if (this.remoteAudioEl && (canSwapStandby || !(willUseRemote && autoPlay && this.activeMode === 'remote'))) {
      this.remoteAudioEl.pause();
    }
    // Skip redundant pauseVideo postMessage when loadVideoById immediately replaces the active video
    if (this.ytPlayer && this.ytReady && !(willUseYouTube && autoPlay)) {
      this.ytPlayer.pauseVideo();
    }
    // Skip redundant pause service intent when immediately replacing the active ExoPlayer stream
    if (hasNativeAudioPlayer() && this.activeMode === 'native' && !(willUseNative && autoPlay)) {
      nativeAudioPause();
    }

    let ytAlreadyStarted = false;
    if (mediaUrl && (track.sourceType === 'local' || track.sourceType === 'stream')) {
      if (willUseNative) {
        this.activeMode = 'native';
        this.pendingNativeUrl = mediaUrl;
      } else {
        this.activeMode = isRemote ? 'remote' : 'local';
        const playbackUrl = isRemote ? this.toPlaybackStreamUrl(mediaUrl) : mediaUrl;
        const shouldUseRemoteDsp = isRemote && !this.isMobileWeb() && this.isSameOriginAudioUrl(playbackUrl);
        const standbyCompatible =
          canSwapStandby &&
          this.standbyRemoteAudioEl &&
          (shouldUseRemoteDsp || !this.remoteSourceNodes.has(this.standbyRemoteAudioEl));
        if (standbyCompatible && this.standbyRemoteAudioEl) {
          const prevActive = this.remoteAudioEl;
          const promoted = this.standbyRemoteAudioEl;
          this.remoteAudioEl = promoted;
          this.standbyRemoteAudioEl = prevActive;
          this.standbyRemoteUrl = null;
          if (prevActive) {
            try {
              prevActive.pause();
              prevActive.removeAttribute('data-mx-src');
              prevActive.removeAttribute('src');
              prevActive.load();
            } catch {
              // Ignore cleanup errors on retired deck
            }
          }
          const connected = shouldUseRemoteDsp
            ? this.tryConnectRemoteElementToWebAudio(promoted, playbackUrl)
            : this.remoteSourceNodes.has(promoted);
          promoted.muted = this.muted;
          promoted.volume = connected
            ? 1
            : this.muted
              ? 0
              : this.volume * this.crossfadeGainScale * this.sleepFadeScale;
          promoted.playbackRate = this.playbackRate;
          if (preservedPos > 0.5) {
            if (!Number.isFinite(promoted.duration) || promoted.duration <= 0 || preservedPos < promoted.duration - 1) {
              try {
                promoted.currentTime = preservedPos;
              } catch {
                // Ignore seek errors on freshly swapped deck
              }
            }
          } else if (promoted.currentTime > 0.05) {
            try {
              promoted.currentTime = 0;
            } catch {
              // Ignore seek errors on freshly swapped deck
            }
          }
        } else {
          // If an already Web-Audio-bound remote element must play a cross-origin URL,
          // swap to a fresh unbound element so CORS never silences playback.
          if (
            isRemote &&
            !shouldUseRemoteDsp &&
            this.remoteAudioEl &&
            this.remoteSourceNodes.has(this.remoteAudioEl)
          ) {
            try {
              this.remoteAudioEl.pause();
              this.remoteAudioEl.removeAttribute('data-mx-src');
              this.remoteAudioEl.removeAttribute('src');
              this.remoteAudioEl.load();
            } catch {
              // Ignore cleanup errors
            }
            this.remoteAudioEl = null;
          }
          const el = this.ensureAudioElement(isRemote);
          if (el) {
            el.removeAttribute('data-mx-unlock');
            el.muted = this.muted;
            const urlChanged = el.getAttribute('data-mx-src') !== playbackUrl;
            if (urlChanged) {
              el.setAttribute('data-mx-src', playbackUrl);
              el.src = playbackUrl;
            } else if (el.error) {
              el.load();
            }
            if (isRemote && shouldUseRemoteDsp) {
              this.tryConnectRemoteElementToWebAudio(el, playbackUrl);
            }
            if (preservedPos > 0.5) {
              const seekBack = () => {
                if (this.currentTrack?.id !== track.id) return;
                if (!Number.isFinite(el.duration) || el.duration <= 0 || preservedPos < el.duration - 1) {
                  try {
                    el.currentTime = preservedPos;
                  } catch {
                    // Ignore seek errors before metadata finishes
                  }
                }
              };
              if (el.readyState >= 1) {
                seekBack();
              } else {
                el.addEventListener('loadedmetadata', seekBack, { once: true });
              }
            } else if (!urlChanged && el.currentTime > 0) {
              el.currentTime = 0;
            }
            el.playbackRate = this.playbackRate;
          }
        }
      }
    } else if (willUseYouTube && usableYtVideoId) {
      this.activeMode = 'youtube';
      // Defer heavy YouTube iframe initialization until user actually starts playback on mobile/native
      if (autoPlay || !hasNativeAudioPlayer()) {
        this.loadYouTubeTrack(usableYtVideoId, autoPlay);
        ytAlreadyStarted = autoPlay;
      }
    } else if (track.sourceType === 'stream' && track.ytVideoId && autoPlay && this.callbacks.onYouTubeFallback) {
      // Every local YouTube candidate is known embed-blocked — jump straight to failover in 0ms
      this.activeMode = 'youtube';
      this.isPlaying = true;
      this.callbacks.onTimeUpdate(preservedPos);
      this.callbacks.onYouTubeFallback(track, track.ytVideoId, 150);
      return;
    } else {
      this.activeMode = 'synth';
    }

    this.callbacks.onTimeUpdate(preservedPos);

    this.lastNativePosForBuffer = -1;
    if (autoPlay) {
      this.setBuffering(willUseNative || willUseRemote || willUseYouTube);
      if (ytAlreadyStarted) {
        this.isPlaying = true;
        this.startLoop();
      } else {
        this.play();
      }
    } else {
      this.setBuffering(false);
      this.isPlaying = false;
    }
  }

  public play(): void {
    if (!this.currentTrack) return;
    if (
      this.activeMode === 'synth' ||
      this.activeMode === 'local' ||
      (this.activeMode === 'remote' && this.remoteAudioEl && this.remoteSourceNodes.has(this.remoteAudioEl))
    ) {
      this.ensureContext();
    } else if (this.ctx && this.ctx.state === 'suspended' && this.activeMode !== 'native') {
      void this.ctx.resume().catch(() => {});
    }
    this.isPlaying = true;

    if (this.activeMode === 'native') {
      const targetUrl = this.pendingNativeUrl ?? this.getDirectMediaUrl(this.currentTrack);
      if (targetUrl && this.nativeLoadedUrl === targetUrl) {
        nativeAudioResume();
      } else if (targetUrl) {
        this.setBuffering(true);
        this.nativeLoadedUrl = targetUrl;
        nativeAudioPlayStream({
          url: targetUrl,
          userAgent: this.currentTrack.streamUserAgent,
          trackId: this.currentTrack.id,
          positionSec: this.currentTimeSec,
          volume: this.muted ? 0 : this.volume,
          playbackRate: this.playbackRate,
          autoPlay: true,
        });
      }
      return;
    }

    if (this.activeMode === 'remote' && this.remoteAudioEl) {
      const playingTrack = this.currentTrack;
      this.remoteAudioEl.removeAttribute('data-mx-unlock');
      this.remoteAudioEl.muted = this.muted;
      this.remoteAudioEl.playbackRate = this.playbackRate;
      if (this.remoteAudioEl.readyState < 3) {
        this.setBuffering(true);
      }
      this.armRemoteStallTimer();
      void this.remoteAudioEl.play().then(() => {
        this.remoteAudioUnlocked = true;
      }).catch((err: unknown) => {
        const name = err && typeof err === 'object' && 'name' in err ? String((err as { name?: unknown }).name) : '';
        if (name === 'AbortError') return;
        if (this.activeMode === 'remote' && this.isPlaying && this.currentTrack?.id === playingTrack.id) {
          this.clearRemoteStallTimer();
          this.setBuffering(false);
          if (typeof document !== 'undefined' && document.hidden) {
            if (this.remoteAudioEl && !this.retryRemotePlayback(playingTrack, this.remoteAudioEl)) {
              this.callbacks.onRemoteStallFallback?.(playingTrack);
            }
            return;
          }
          this.triggerRemoteFallback(playingTrack);
        }
      });
    } else if (this.activeMode === 'local' && this.audioEl) {
      const playingTrack = this.currentTrack;
      this.setBuffering(false);
      if (this.mediaSource && this.ctx && this.ctx.state === 'suspended') {
        void this.ctx.resume().catch(() => {});
      }
      this.applyEffectiveOutputVolume(this.crossfadeGainScale);
      this.audioEl.muted = this.muted;
      this.audioEl.playbackRate = this.playbackRate;
      void this.audioEl.play().catch((err: unknown) => {
        const name = err && typeof err === 'object' && 'name' in err ? String((err as { name?: unknown }).name) : '';
        if (name === 'AbortError') return;
        if (this.activeMode === 'local' && this.isPlaying && this.currentTrack?.id === playingTrack.id) {
          this.callbacks.onRemoteStallFallback?.(playingTrack);
        }
      });
    } else if (this.activeMode === 'youtube') {
      this.pendingYtPlay = true;
      this.setBuffering(true);
      this.armYtStallTimer();
      if (this.ytPlayer && this.ytReady) {
        this.ytPlayer.playVideo();
      } else {
        const usableYt = this.pickPlayableYtVideoId(this.currentTrack);
        if (usableYt) {
          this.loadYouTubeTrack(usableYt, true);
        } else if (this.currentTrack.ytVideoId && this.callbacks.onYouTubeFallback) {
          this.callbacks.onYouTubeFallback(this.currentTrack, this.currentTrack.ytVideoId, 150);
        }
      }
    } else if (this.activeMode === 'synth' && this.currentTrack.composition) {
      this.setBuffering(false);
      this.triggerSynthStep(this.currentTrack.composition, this.synthStepIndex);
    }

    this.startLoop();
  }

  public pause(): void {
    this.cancelPendingUpgrade();
    this.isPlaying = false;
    this.pendingYtPlay = false;
    this.setBuffering(false);
    this.stopLoop();
    if (this.activeMode === 'native') {
      nativeAudioPause();
    }
    if (this.audioEl) {
      this.audioEl.pause();
    }
    if (this.remoteAudioEl) {
      this.remoteAudioEl.pause();
    }
    if (this.ytPlayer && this.ytReady) {
      this.ytPlayer.pauseVideo();
    }
  }

  /**
   * Softly silences the previous native stream while keeping the Android foreground service,
   * WakeLock, and WifiLock alive so resolving the next track never stalls under Doze mode.
   */
  public beginNativeTransition(): void {
    this.pendingYtPlay = false;
    this.stopLoop();
    if (this.activeMode === 'native' && hasNativeAudioPlayer()) {
      nativeAudioBeginTransition();
    }
  }

  public seek(seconds: number): void {
    if (!this.currentTrack) return;
    const clamped = Math.max(0, Math.min(this.currentTrack.durationSec, seconds));
    if (clamped < 1) {
      this.lastExplicitSeekZeroMs = Date.now();
    } else {
      this.lastExplicitSeekZeroMs = 0;
    }
    this.pendingSeekTarget = { sec: clamped, setAtMs: Date.now() };
    this.currentTimeSec = clamped;
    this.lastRemoteTimeEmitMs = performance.now();

    if (this.activeMode === 'native') {
      nativeAudioSeek(clamped);
    } else if (this.activeMode === 'remote' && this.remoteAudioEl) {
      const el = this.remoteAudioEl;
      const scId = this.parseScStreamId(el.getAttribute('data-mx-src') || el.src);
      if (scId && !this.canElementSeekDirectly(el, clamped)) {
        const targetStartSec = clamped < 2 ? 0 : Math.floor(clamped);
        const nextUrl =
          targetStartSec > 0
            ? `/api/music/sc-stream?id=${scId}&startSec=${targetStartSec}`
            : `/api/music/sc-stream?id=${scId}`;
        this.scSeekOffsetSec = targetStartSec;
        this.pendingSeekTarget = { sec: targetStartSec > 0 ? targetStartSec : clamped, setAtMs: Date.now() };
        this.currentTimeSec = targetStartSec > 0 ? targetStartSec : clamped;
        const wasPlaying = this.isPlaying;
        const playingTrack = this.currentTrack;
        try {
          el.setAttribute('data-mx-src', nextUrl);
          el.src = nextUrl;
          el.muted = this.muted;
          el.playbackRate = this.playbackRate;
          if (wasPlaying) {
            this.setBuffering(true);
            this.armRemoteStallTimer();
            void el.play().catch((err: unknown) => {
              const name =
                err && typeof err === 'object' && 'name' in err
                  ? String((err as { name?: unknown }).name)
                  : '';
              if (name === 'AbortError') return;
              if (
                this.activeMode === 'remote' &&
                this.isPlaying &&
                this.currentTrack?.id === playingTrack.id &&
                !this.retryRemotePlayback(playingTrack, el)
              ) {
                this.callbacks.onRemoteStallFallback?.(playingTrack);
              }
            });
          } else {
            el.load();
          }
        } catch {
          // Ignore seek errors on segment switch
        }
      } else {
        const localTarget = this.isAbsoluteSeekableTimeline(el)
          ? clamped
          : Math.max(0, clamped - this.scSeekOffsetSec);
        const applyLocalSeek = () => {
          try {
            el.currentTime = localTarget;
          } catch {
            // Ignore seek errors before media metadata is ready
          }
        };
        if (el.readyState >= 1) {
          applyLocalSeek();
        } else {
          el.addEventListener('loadedmetadata', applyLocalSeek, { once: true });
        }
      }
    } else if (this.activeMode === 'local' && this.audioEl) {
      this.audioEl.currentTime = clamped;
    } else if (this.activeMode === 'youtube' && this.ytPlayer && this.ytReady) {
      this.ytPlayer.seekTo(clamped, true);
    } else if (this.currentTrack.composition) {
      const stepDurationSec = 60 / this.currentTrack.composition.bpm / 4;
      this.synthStepIndex = Math.floor(clamped / stepDurationSec);
      this.synthStepAccumulatorMs = 0;
    }

    this.crossfadeGainScale = 1;
    this.crossfadeInDurationMs = 0;
    this.pendingCrossfadeIn = false;
    this.silenceAccumulatorMs = 0;
    this.applyEffectiveOutputVolume(1);
    this.callbacks.onTimeUpdate(clamped);
  }

  private shouldAcceptReportedTime(reportedSec: number): boolean {
    if (!Number.isFinite(reportedSec) || reportedSec < 0) return false;
    const pending = this.pendingSeekTarget;
    if (!pending) return true;
    const elapsedMs = Date.now() - pending.setAtMs;
    if (Math.abs(reportedSec - pending.sec) <= 1.25) {
      this.pendingSeekTarget = null;
      return true;
    }
    if (elapsedMs < 1500) {
      return false;
    }
    this.pendingSeekTarget = null;
    return true;
  }

  private getTrackLoudnessScale(): number {
    if (!this.normalizeVolume) return 1;
    const raw = this.currentTrack?.loudnessDb;
    if (typeof raw !== 'number' || !Number.isFinite(raw)) {
      const provider = detectStreamProviderKey(
        this.currentTrack?.streamUrl,
        this.currentTrack?.streamProvider,
      );
      if (this.dynamicProfile === 'loud') {
        return provider === 'sc' ? 0.96 : provider === 'audius' ? 0.98 : 1;
      }
      if (this.dynamicProfile === 'soft') {
        return provider === 'sc' ? 0.80 : provider === 'audius' ? 0.84 : 0.88;
      }
      return provider === 'sc' ? 0.86 : provider === 'audius' ? 0.90 : 0.93;
    }
    // YouTube Music loudnessDb is relative to -14 LUFS (+ = louder track, - = quieter track).
    // On HTMLAudioElement (max gain 1.0), attenuate loud tracks cleanly without distorting quiet ones.
    const profileOffsetDb = this.dynamicProfile === 'loud' ? 2.5 : this.dynamicProfile === 'soft' ? -1 : 0;
    const adjustDb = Math.max(-10, Math.min(0, -raw + profileOffsetDb));
    return Math.pow(10, adjustDb / 20);
  }

  private applyEffectiveOutputVolume(scale = this.crossfadeGainScale): void {
    const clampedScale = Math.max(0, Math.min(1, scale));
    this.crossfadeGainScale = clampedScale;
    const baseEffective = this.muted ? 0 : this.volume * clampedScale * this.sleepFadeScale;
    const normScale = this.getTrackLoudnessScale();
    const remoteEffective = Math.max(0, Math.min(1, baseEffective * normScale));
    if (hasNativeAudioPlayer()) {
      nativeAudioSetVolume(remoteEffective);
    }
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(baseEffective, this.ctx.currentTime, 0.02);
    }
    if (this.audioEl && !this.mediaSource) {
      this.audioEl.muted = this.muted;
      this.audioEl.volume = remoteEffective;
    }
    if (this.remoteAudioEl) {
      this.remoteAudioEl.muted = this.muted;
      this.remoteAudioEl.volume = this.remoteSourceNodes.has(this.remoteAudioEl) ? 1 : remoteEffective;
    }
    if (this.standbyRemoteAudioEl) {
      this.standbyRemoteAudioEl.muted = this.muted;
      this.standbyRemoteAudioEl.volume = this.remoteSourceNodes.has(this.standbyRemoteAudioEl) ? 1 : baseEffective;
    }
    if (this.ytPlayer && this.ytReady) {
      this.syncYtPlayerSettings();
    }
  }

  public setSleepFadeScale(scale: number): void {
    this.sleepFadeScale = Math.max(0, Math.min(1, Number.isFinite(scale) ? scale : 1));
    this.applyEffectiveOutputVolume(this.crossfadeGainScale);
  }

  public setVolume(volume: number): void {
    this.volume = Math.max(0, Math.min(1, volume));
    this.applyEffectiveOutputVolume(this.crossfadeGainScale);
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    this.setVolume(this.volume);
  }

  public setPlaybackRate(rate: number): void {
    this.playbackRate = Math.max(0.5, Math.min(2, rate));
    if (hasNativeAudioPlayer()) {
      nativeAudioSetRate(this.playbackRate);
    }
    if (this.audioEl) {
      this.audioEl.playbackRate = this.playbackRate;
    }
    if (this.remoteAudioEl) {
      this.remoteAudioEl.playbackRate = this.playbackRate;
    }
    if (this.standbyRemoteAudioEl) {
      this.standbyRemoteAudioEl.playbackRate = this.playbackRate;
    }
    if (this.ytPlayer && this.ytReady) {
      this.syncYtPlayerSettings();
    }
  }

  public handleNativePlaybackState(positionSec: number, durationSec: number): void {
    if (this.activeMode !== 'native' || !this.currentTrack) return;
    if (Number.isFinite(durationSec) && durationSec > 10) {
      const roundedDur = Math.round(durationSec);
      if (Math.abs(roundedDur - this.currentTrack.durationSec) > 1) {
        this.callbacks.onDurationChange?.(this.currentTrack.id, roundedDur);
      }
    }
    if (Number.isFinite(positionSec) && positionSec >= 0) {
      // Ignore transient 0s blips from ExoPlayer when resuming/pausing mid-song
      const nowMs = Date.now();
      const justLoadedOrSoughtZero =
        nowMs - this.lastTrackLoadMs < 1200 || nowMs - this.lastExplicitSeekZeroMs < 2000;
      if (positionSec < 0.25 && this.currentTimeSec > 2 && !justLoadedOrSoughtZero) {
        return;
      }
      if (!this.shouldAcceptReportedTime(positionSec)) {
        return;
      }
      if (this.isBuffering && this.isPlaying && positionSec > this.lastNativePosForBuffer + 0.05) {
        this.setBuffering(false);
      }
      this.lastNativePosForBuffer = positionSec;
      this.currentTimeSec = positionSec;
      this.callbacks.onTimeUpdate(positionSec);
    }
  }

  public handleNativeEnded(): void {
    if (this.activeMode !== 'native') return;
    this.isPlaying = false;
    this.setBuffering(false);
    this.stopLoop();
    this.callbacks.onTrackEnded();
  }

  public handleNativeError(): void {
    if (this.activeMode !== 'native' || !this.currentTrack) return;
    this.nativeLoadedUrl = null;
    this.setBuffering(false);
    if (this.callbacks.onNativeStreamError) {
      this.callbacks.onNativeStreamError(this.currentTrack);
      return;
    }
    this.fallbackNativeToWeb(this.currentTrack);
  }

  public fallbackNativeToWeb(track: Track): void {
    if (!this.currentTrack || this.currentTrack.id !== track.id) return;
    this.nativeLoadedUrl = null;
    const isHidden = typeof document !== 'undefined' && document.hidden;
    const hasNative = hasNativeAudioPlayer();
    const url = this.getDirectMediaUrl(track);
    if (url && /^https?:\/\//i.test(url) && !isHidden) {
      this.activeMode = 'remote';
      const el = this.ensureAudioElement(true);
      if (el) {
        const resumeAt = this.currentTimeSec;
        el.src = url;
        el.playbackRate = this.playbackRate;
        if (resumeAt > 0.5) {
          const applySeek = () => {
            if (this.activeMode !== 'remote' || this.currentTrack?.id !== track.id) return;
            if (!Number.isFinite(el.duration) || el.duration <= 0 || resumeAt < el.duration - 1) {
              try {
                el.currentTime = resumeAt;
              } catch {
                // Ignore seek error before metadata
              }
            }
          };
          if (el.readyState >= 1) applySeek();
          else el.addEventListener('loadedmetadata', applySeek, { once: true });
        }
        if (this.isPlaying) void el.play().catch(() => {});
        return;
      }
    }
    const usableYt = this.pickPlayableYtVideoId(track);
    if (isHidden && !hasNative) {
      // On mobile web browsers (Safari/Chrome), hidden iframes are suspended by the OS.
      this.callbacks.onRemoteStallFallback?.(track);
      return;
    }
    if (usableYt) {
      this.activeMode = 'youtube';
      this.loadYouTubeTrack(usableYt, this.isPlaying);
      return;
    }
    if (isHidden) {
      this.callbacks.onRemoteStallFallback?.(track);
    }
  }

  private syncNativeEffects(): void {
    if (!hasNativeAudioPlayer()) return;
    const rawLoudness = this.currentTrack?.loudnessDb;
    nativeAudioSetEffects({
      eqGains: [...this.eq10Gains],
      normalize: this.normalizeVolume,
      dynamicProfile: this.dynamicProfile,
      loudnessDb: typeof rawLoudness === 'number' && Number.isFinite(rawLoudness) ? rawLoudness : null,
      preampDb: this.computeEffectivePreampDb(),
      bassBoostDb: this.bassBoostDb,
      vocalClarityDb: this.vocalClarityDb,
      balance: this.balance,
      monoMode: this.monoMode,
      crossfeed: this.crossfeed,
    });
  }

  private applyNormalizationNode(): void {
    if (!this.compressor || !this.compMakeupGain || !this.ctx) return;
    const now = this.ctx.currentTime;
    const rawLoudness = this.currentTrack?.loudnessDb;
    const hasRealLoudness = typeof rawLoudness === 'number' && Number.isFinite(rawLoudness);
    // Pure linear gain matching -14 LUFS when real loudnessDb is present (Spotify-style)
    const realTrackGainDb = hasRealLoudness ? Math.max(-10, Math.min(6, -rawLoudness)) : 0;

    if (!this.normalizeVolume) {
      if (this.dynamicProfile === 'loud') {
        this.compressor.threshold.setTargetAtTime(-20, now, 0.03);
        this.compressor.knee.setTargetAtTime(18, now, 0.03);
        this.compressor.ratio.setTargetAtTime(3.5, now, 0.03);
        this.compressor.attack.setTargetAtTime(0.008, now, 0.03);
        this.compressor.release.setTargetAtTime(0.22, now, 0.03);
        this.compMakeupGain.gain.setTargetAtTime(1.16, now, 0.04);
      } else {
        // 'soft' / 'normal' without normalization: transparent bypass (pure fidelity)
        this.compressor.threshold.setTargetAtTime(0, now, 0.03);
        this.compressor.knee.setTargetAtTime(0, now, 0.03);
        this.compressor.ratio.setTargetAtTime(1, now, 0.03);
        this.compressor.attack.setTargetAtTime(0.003, now, 0.03);
        this.compressor.release.setTargetAtTime(0.25, now, 0.03);
        this.compMakeupGain.gain.setTargetAtTime(1, now, 0.04);
      }
      return;
    }

    if (this.dynamicProfile === 'soft') {
      // Pure fidelity: zero compression, only linear loudnessDb gain adjustment
      this.compressor.threshold.setTargetAtTime(0, now, 0.03);
      this.compressor.knee.setTargetAtTime(0, now, 0.03);
      this.compressor.ratio.setTargetAtTime(1, now, 0.03);
      this.compressor.attack.setTargetAtTime(0.003, now, 0.03);
      this.compressor.release.setTargetAtTime(0.25, now, 0.03);
      const gainLinear = hasRealLoudness ? Math.pow(10, Math.max(-10, Math.min(4, realTrackGainDb - 1)) / 20) : 1;
      this.compMakeupGain.gain.setTargetAtTime(gainLinear, now, 0.04);
    } else if (this.dynamicProfile === 'loud') {
      // Street/car profile: firmer dynamic leveling + +2.5 dB loudness lift (protected by peak limiter)
      this.compressor.threshold.setTargetAtTime(-26, now, 0.03);
      this.compressor.knee.setTargetAtTime(20, now, 0.03);
      this.compressor.ratio.setTargetAtTime(5.5, now, 0.03);
      this.compressor.attack.setTargetAtTime(0.006, now, 0.03);
      this.compressor.release.setTargetAtTime(0.22, now, 0.03);
      const targetDb = hasRealLoudness ? Math.max(-8, Math.min(6, realTrackGainDb + 2.5)) : 2.2;
      this.compMakeupGain.gain.setTargetAtTime(Math.pow(10, targetDb / 20), now, 0.04);
    } else {
      // 'normal': balanced Spotify-like leveling with gentle glue compression
      this.compressor.threshold.setTargetAtTime(-18, now, 0.03);
      this.compressor.knee.setTargetAtTime(18, now, 0.03);
      this.compressor.ratio.setTargetAtTime(hasRealLoudness ? 2.2 : 3.5, now, 0.03);
      this.compressor.attack.setTargetAtTime(0.012, now, 0.03);
      this.compressor.release.setTargetAtTime(0.28, now, 0.03);
      const targetDb = hasRealLoudness ? Math.max(-10, Math.min(5, realTrackGainDb)) : 1.0;
      this.compMakeupGain.gain.setTargetAtTime(Math.pow(10, targetDb / 20), now, 0.04);
    }
  }

  public setNormalizeVolume(enabled: boolean): void {
    this.normalizeVolume = Boolean(enabled);
    this.applyNormalizationNode();
    this.applyEffectiveOutputVolume(this.crossfadeGainScale);
    this.syncNativeEffects();
  }

  public setDynamicProfile(profile: DynamicProfile): void {
    if (profile !== 'soft' && profile !== 'normal' && profile !== 'loud') return;
    this.dynamicProfile = profile;
    this.applyNormalizationNode();
    this.applyEffectiveOutputVolume(this.crossfadeGainScale);
    this.syncNativeEffects();
  }

  public setCrossfadeSec(seconds: number): void {
    this.crossfadeSec = Math.max(0, Math.min(12, Math.round(seconds || 0)));
    if (this.crossfadeSec === 0) {
      this.pendingCrossfadeIn = false;
      this.crossfadeInDurationMs = 0;
      if (this.crossfadeGainScale < 1) {
        this.applyEffectiveOutputVolume(1);
      }
    }
  }

  public setSkipSilence(enabled: boolean): void {
    this.skipSilence = Boolean(enabled);
    this.silenceAccumulatorMs = 0;
  }

  public setEq10Gains(gains: readonly number[]): void {
    const next = new Array<number>(10);
    for (let i = 0; i < 10; i += 1) {
      const val = Number(gains[i]);
      next[i] = Number.isFinite(val) ? Math.max(-12, Math.min(12, val)) : 0;
    }
    this.eq10Gains = next;
    if (this.ctx) {
      const now = this.ctx.currentTime;
      this.applyPreampNode();
      this.eqFilters.forEach((filter, idx) => {
        filter.gain.setTargetAtTime(next[idx] ?? 0, now, 0.03);
      });
    }
    this.syncNativeEffects();
  }

  public setBassBoostDb(db: number): void {
    const next = Number.isFinite(db) ? Math.max(0, Math.min(10, db)) : 0;
    this.bassBoostDb = next;
    if (this.ctx && this.bassBoostFilter) {
      this.bassBoostFilter.gain.setTargetAtTime(next, this.ctx.currentTime, 0.03);
      this.applyPreampNode();
    }
    this.syncNativeEffects();
  }

  public setVocalClarityDb(db: number): void {
    const next = Number.isFinite(db) ? Math.max(0, Math.min(8, db)) : 0;
    this.vocalClarityDb = next;
    if (this.ctx && this.vocalClarityFilter) {
      this.vocalClarityFilter.gain.setTargetAtTime(next, this.ctx.currentTime, 0.03);
      this.applyPreampNode();
    }
    this.syncNativeEffects();
  }

  public setBalance(value: number): void {
    const next = Number.isFinite(value) ? Math.max(-1, Math.min(1, value)) : 0;
    this.balance = next;
    if (this.ctx && this.stereoPanner) {
      this.stereoPanner.pan.setTargetAtTime(next, this.ctx.currentTime, 0.025);
    }
    this.syncNativeEffects();
  }

  public setMonoMode(enabled: boolean): void {
    this.monoMode = Boolean(enabled);
    this.applyStereoStageNode();
    this.syncNativeEffects();
  }

  public setCrossfeed(enabled: boolean): void {
    this.crossfeed = Boolean(enabled);
    this.applyStereoStageNode();
    this.syncNativeEffects();
  }

  public setEqGains(gains: [number, number, number, number, number]): void {
    // Interpolate legacy 5-band tuple (60, 230, 910, 3.6k, 14k) across 10 bands
    const interpolated: number[] = [
      gains[0],
      gains[0],
      (gains[0] + gains[1]) / 2,
      gains[1],
      (gains[1] + gains[2]) / 2,
      gains[2],
      (gains[2] + gains[3]) / 2,
      gains[3],
      (gains[3] + gains[4]) / 2,
      gains[4],
    ];
    this.setEq10Gains(interpolated);
  }

  private getActiveDurationSec(): number {
    if (this.activeMode === 'remote' && this.remoteAudioEl && Number.isFinite(this.remoteAudioEl.duration) && this.remoteAudioEl.duration > 10) {
      const isSegmentTail =
        this.scSeekOffsetSec > 0 &&
        !this.isAbsoluteSeekableTimeline(this.remoteAudioEl) &&
        (this.currentTrack?.durationSec ?? 0) > this.remoteAudioEl.duration + 10;
      if (!isSegmentTail) {
        return this.remoteAudioEl.duration;
      }
    }
    if (this.activeMode === 'local' && this.audioEl && Number.isFinite(this.audioEl.duration) && this.audioEl.duration > 10) {
      return this.audioEl.duration;
    }
    if (this.activeMode === 'youtube' && this.ytPlayer && this.ytReady) {
      try {
        const d = this.ytPlayer.getDuration();
        if (Number.isFinite(d) && d > 10) return d;
      } catch {
        // Ignore transient YouTube duration query error
      }
    }
    return this.currentTrack?.durationSec ?? 0;
  }

  public getEnergyLevel(): number {
    if (!this.analyser || !this.isPlaying || this.muted || this.volume <= 0.001) {
      return 0;
    }
    if (!this.energyBuf || this.energyBuf.length !== this.analyser.frequencyBinCount) {
      this.energyBuf = new Uint8Array(new ArrayBuffer(this.analyser.frequencyBinCount));
    }
    this.analyser.getByteFrequencyData(this.energyBuf);
    let bassSum = 0;
    const count = Math.min(20, this.energyBuf.length);
    for (let i = 0; i < count; i += 1) {
      bassSum += this.energyBuf[i];
    }
    return count > 0 ? Math.min(1, bassSum / (count * 210)) : 0;
  }

  public getFrequencyData(target: Uint8Array<ArrayBuffer>): boolean {
    if (!this.analyser || !this.isPlaying || this.muted || this.volume <= 0.001) {
      target.fill(0);
      return false;
    }
    this.analyser.getByteFrequencyData(target);
    let sum = 0;
    for (let i = 0; i < target.length; i += 1) {
      sum += target[i];
    }
    return sum > 0;
  }

  private startLoop(): void {
    this.stopTickTimer();
    if (this.activeMode === 'native') return;
    this.lastTickMs = performance.now();

    const tick = () => {
      if (!this.isPlaying || !this.currentTrack) {
        this.tickTimer = null;
        return;
      }
      let stopAfterTick = false;
      try {
        const now = performance.now();
        const deltaMs = Math.min(250, now - this.lastTickMs);
        this.lastTickMs = now;

        if (this.activeMode === 'remote' && this.remoteAudioEl) {
          const logicalTime = this.getRemoteLogicalTime(this.remoteAudioEl);
          if (this.shouldAcceptReportedTime(logicalTime)) {
            this.currentTimeSec = logicalTime;
            this.callbacks.onTimeUpdate(logicalTime);
          }
        } else if (this.activeMode === 'local' && this.audioEl) {
          if (this.shouldAcceptReportedTime(this.audioEl.currentTime)) {
            this.currentTimeSec = this.audioEl.currentTime;
            this.callbacks.onTimeUpdate(this.audioEl.currentTime);
          }
        } else if (this.activeMode === 'youtube') {
          if (this.ytPlayer && this.ytReady) {
            try {
              const ytTime = Number(this.ytPlayer.getCurrentTime());
              if (this.shouldAcceptReportedTime(ytTime)) {
                this.currentTimeSec = ytTime;
                this.callbacks.onTimeUpdate(ytTime);
              }
            } catch {
              // Ignore transient YouTube time query error so loop keeps ticking
            }
            if (!(this.currentTrack.durationSec > 10)) {
              try {
                const dur = Number(this.ytPlayer.getDuration());
                if (Number.isFinite(dur) && dur > 10) {
                  this.callbacks.onDurationChange?.(this.currentTrack.id, Math.round(dur));
                }
              } catch {
                // Ignore transient YouTube duration query error
              }
            }
          }
        } else if (this.activeMode === 'synth') {
          const deltaSec = (deltaMs / 1000) * this.playbackRate;
          this.currentTimeSec += deltaSec;

        if (this.currentTrack.composition) {
          const stepMs = (60 / this.currentTrack.composition.bpm / 4) * 1000;
          this.synthStepAccumulatorMs += deltaMs * this.playbackRate;
          while (this.synthStepAccumulatorMs >= stepMs) {
            this.synthStepAccumulatorMs -= stepMs;
            this.synthStepIndex += 1;
            this.triggerSynthStep(this.currentTrack.composition, this.synthStepIndex);
          }
        }

        if (this.currentTimeSec >= this.currentTrack.durationSec) {
          this.currentTimeSec = this.currentTrack.durationSec;
          this.callbacks.onTimeUpdate(this.currentTimeSec);
          this.isPlaying = false;
          this.stopLoop();
          stopAfterTick = true;
          this.callbacks.onTrackEnded();
          return;
        }

        this.callbacks.onTimeUpdate(this.currentTimeSec);
      }

      // Crossfade envelope (works across remote, local, youtube, and synth)
      const activeDuration = this.getActiveDurationSec();
      if (this.crossfadeInDurationMs > 0) {
        const progress = Math.min(1, Math.max(0, (now - this.crossfadeInStartMs) / this.crossfadeInDurationMs));
        const eased = Math.sin(progress * Math.PI * 0.5);
        this.applyEffectiveOutputVolume(Math.max(0.02, eased));
        if (progress >= 1) {
          this.crossfadeInDurationMs = 0;
          this.applyEffectiveOutputVolume(1);
        }
      } else if (
        this.crossfadeSec > 0 &&
        activeDuration > this.crossfadeSec * 2 + 4 &&
        this.currentTimeSec > 2
      ) {
        const remaining = activeDuration - this.currentTimeSec;
        if (remaining <= this.crossfadeSec && remaining >= 0) {
          const ratio = Math.max(0, Math.min(1, remaining / this.crossfadeSec));
          this.pendingCrossfadeIn = true;
          this.applyEffectiveOutputVolume(Math.sin(ratio * Math.PI * 0.5));
        } else if (this.crossfadeGainScale < 1) {
          this.applyEffectiveOutputVolume(1);
        }
      } else if (this.crossfadeGainScale < 1) {
        this.applyEffectiveOutputVolume(1);
      }

      // Leading & trailing silence skip + gentle RMS auto-leveling (for Web Audio analysed sources: local, synth, and same-origin remote)
      const isRemoteWebAudio =
        this.activeMode === 'remote' &&
        Boolean(this.remoteAudioEl && this.remoteSourceNodes.has(this.remoteAudioEl));
      if (
        (this.skipSilence || this.normalizeVolume) &&
        this.analyser &&
        (this.activeMode === 'local' || this.activeMode === 'synth' || isRemoteWebAudio)
      ) {
        if (!this.timeDomainBuf || this.timeDomainBuf.length !== this.analyser.fftSize) {
          this.timeDomainBuf = new Uint8Array(new ArrayBuffer(this.analyser.fftSize));
        }
        this.analyser.getByteTimeDomainData(this.timeDomainBuf);
        let sumSq = 0;
        for (let i = 0; i < this.timeDomainBuf.length; i += 1) {
          const sample = (this.timeDomainBuf[i] - 128) / 128;
          sumSq += sample * sample;
        }
        const rms = Math.sqrt(sumSq / this.timeDomainBuf.length);
        if (rms > 0.03) {
          this.analyserHadSignal = true;
        }

        // Smooth RMS auto-leveling when track lacks explicit loudnessDb metadata (slow EMA + noise gate to prevent pumping)
        if (
          this.normalizeVolume &&
          this.compMakeupGain &&
          this.ctx &&
          (typeof this.currentTrack?.loudnessDb !== 'number' || !Number.isFinite(this.currentTrack.loudnessDb)) &&
          this.currentTimeSec > 4 &&
          rms > 0.055
        ) {
          this.rmsEma = this.rmsEma > 0 ? this.rmsEma * 0.92 + rms * 0.08 : rms;
          const targetRms = this.dynamicProfile === 'loud' ? 0.21 : this.dynamicProfile === 'soft' ? 0.15 : 0.18;
          const desired = Math.max(0.78, Math.min(1.18, targetRms / Math.max(0.08, this.rmsEma)));
          this.compMakeupGain.gain.setTargetAtTime(desired, this.ctx.currentTime, 2.5);
        }

        if (this.skipSilence) {
          const activeMediaEl = isRemoteWebAudio ? this.remoteAudioEl : this.audioEl;
          // Leading silence skip (first 8 seconds before any real audio arrives)
          if (
            !this.analyserHadSignal &&
            (this.activeMode === 'local' || isRemoteWebAudio) &&
            activeMediaEl &&
            this.currentTimeSec >= 0.25 &&
            this.currentTimeSec < 8 &&
            activeDuration > 25 &&
            rms < 0.012
          ) {
            const nextPos = Math.min(8, activeMediaEl.currentTime + 0.45);
            activeMediaEl.currentTime = nextPos;
            this.currentTimeSec = nextPos;
          } else if (
            // Trailing silence skip (last 12 seconds)
            this.analyserHadSignal &&
            activeDuration > 20 &&
            this.currentTimeSec > 15 &&
            this.currentTimeSec >= activeDuration - 12
          ) {
            if (rms < 0.012) {
              this.silenceAccumulatorMs += deltaMs;
              if (this.silenceAccumulatorMs >= 1400) {
                this.silenceAccumulatorMs = 0;
                this.pendingCrossfadeIn = this.crossfadeSec > 0;
                this.isPlaying = false;
                this.stopLoop();
                if (activeMediaEl) activeMediaEl.pause();
                stopAfterTick = true;
                this.callbacks.onTrackEnded();
                return;
              }
            } else {
              this.silenceAccumulatorMs = 0;
            }
          }
        }
      }

      } catch {
        // Keep the playback progress timer alive across transient media errors
      } finally {
        if (!stopAfterTick && this.isPlaying && this.currentTrack && this.activeMode !== 'native') {
          const nextDelay = this.activeMode === 'synth' ? 100 : 250;
          this.tickTimer = window.setTimeout(tick, nextDelay);
        } else if (stopAfterTick) {
          // Leave any timer started synchronously by onTrackEnded intact
        } else {
          this.tickTimer = null;
        }
      }
    };

    const initialDelay = this.activeMode === 'synth' ? 100 : 250;
    this.tickTimer = window.setTimeout(tick, initialDelay);
  }

  private clearRemoteStallTimer(): void {
    if (this.remoteSoftStallTimer !== null) {
      window.clearTimeout(this.remoteSoftStallTimer);
      this.remoteSoftStallTimer = null;
    }
    if (this.remoteStallTimer !== null) {
      window.clearTimeout(this.remoteStallTimer);
      this.remoteStallTimer = null;
    }
  }

  private triggerRemoteFallback(track: Track): void {
    if (!this.remoteAudioEl) return;
    this.remoteAudioEl.pause();
    if (typeof document !== 'undefined' && document.hidden) {
      this.callbacks.onRemoteStallFallback?.(track);
      return;
    }
    const usableYt = this.pickPlayableYtVideoId(track);
    if (usableYt) {
      this.activeMode = 'youtube';
      this.loadYouTubeTrack(usableYt, true);
    } else {
      this.callbacks.onRemoteStallFallback?.(track);
    }
  }

  private armRemoteStallTimer(): void {
    this.clearRemoteStallTimer();
    const track = this.currentTrack;
    if (!track || !this.remoteAudioEl) return;
    const expectedId = track.id;

    // While backgrounded, avoid aggressive stall timers that would wrongly downgrade direct <audio> to a YouTube iframe
    const isHidden = typeof document !== 'undefined' && document.hidden;
    if (isHidden && this.remoteAudioEl.readyState >= 2) {
      return;
    }

    const provider = detectStreamProviderKey(track.streamUrl, track.streamProvider);
    const { softTimeoutMs, hardTimeoutMs } = getAdaptiveStreamFailoverMs({
      provider,
      isHidden,
    });

    // Fast failover if the remote server hasn't delivered even the first frame
    this.remoteSoftStallTimer = window.setTimeout(() => {
      this.remoteSoftStallTimer = null;
      if (
        this.activeMode === 'remote' &&
        this.isPlaying &&
        this.currentTrack?.id === expectedId &&
        this.remoteAudioEl &&
        this.remoteAudioEl.readyState < 2
      ) {
        recordProviderSlowOrFail(provider, false);
        if (typeof document !== 'undefined' && document.hidden) {
          if (!this.retryRemotePlayback(track, this.remoteAudioEl)) {
            this.clearRemoteStallTimer();
            this.setBuffering(false);
            this.callbacks.onRemoteStallFallback?.(track);
          }
          return;
        }
        this.clearRemoteStallTimer();
        this.triggerRemoteFallback(track);
      }
    }, softTimeoutMs);

    // Secondary failover if metadata arrived but playback is still stalled buffering
    this.remoteStallTimer = window.setTimeout(() => {
      this.remoteStallTimer = null;
      if (
        this.activeMode === 'remote' &&
        this.isPlaying &&
        this.currentTrack?.id === expectedId &&
        this.remoteAudioEl &&
        this.remoteAudioEl.readyState < 3
      ) {
        recordProviderSlowOrFail(provider, true);
        if (typeof document !== 'undefined' && document.hidden) {
          if (!this.retryRemotePlayback(track, this.remoteAudioEl)) {
            this.clearRemoteStallTimer();
            this.setBuffering(false);
            this.callbacks.onRemoteStallFallback?.(track);
          }
          return;
        }
        this.triggerRemoteFallback(track);
      }
    }, hardTimeoutMs);
  }

  private clearYtStallTimer(): void {
    if (this.ytStallTimer !== null) {
      window.clearTimeout(this.ytStallTimer);
      this.ytStallTimer = null;
    }
  }

  private armYtStallTimer(): void {
    this.clearYtStallTimer();
    const track = this.currentTrack;
    if (!track || !this.callbacks.onYouTubeFallback) return;
    const expectedId = track.id;
    const failedId = this.activeYtVideoId ?? this.pendingYtVideoId ?? track.ytVideoId;
    const timeoutMs = this.ytReady ? 6500 : 8500;
    this.ytStallTimer = window.setTimeout(() => {
      this.ytStallTimer = null;
      if (
        this.activeMode === 'youtube' &&
        this.isPlaying &&
        this.currentTrack?.id === expectedId &&
        this.ytPlayingTrackId !== expectedId
      ) {
        // Do not permanently block an official YouTube master just for buffering slowly
        this.callbacks.onYouTubeFallback?.(track, failedId ?? undefined);
      }
    }, timeoutMs);
  }

  private stopTickTimer(): void {
    if (this.tickTimer !== null) {
      window.clearTimeout(this.tickTimer);
      this.tickTimer = null;
    }
  }

  private stopLoop(): void {
    this.clearRemoteStallTimer();
    this.clearYtStallTimer();
    this.stopTickTimer();
  }

  private triggerSynthStep(comp: SynthComposition, globalStep: number): void {
    const ctx = this.ctx;
    const bus = this.synthBus;
    if (!ctx || !bus || ctx.state !== 'running') return;

    const now = ctx.currentTime;
    const stepDur = (60 / comp.bpm / 4) / this.playbackRate;
    const step16 = globalStep % 16;
    const barIndex = Math.floor(globalStep / 16) % comp.chords.length;

    if (step16 === 0) {
      const chord = comp.chords[barIndex];
      const padFilter = ctx.createBiquadFilter();
      padFilter.type = 'lowpass';
      padFilter.frequency.setValueAtTime(comp.cutoffHz * 0.65, now);

      const padGain = ctx.createGain();
      padGain.gain.setValueAtTime(0.001, now);
      padGain.gain.linearRampToValueAtTime(0.055, now + Math.min(0.45, stepDur * 3));
      padGain.gain.exponentialRampToValueAtTime(0.001, now + stepDur * 15.5);

      padFilter.connect(padGain);
      padGain.connect(bus);

      for (const note of chord) {
        const osc = ctx.createOscillator();
        osc.type = comp.padWave;
        osc.frequency.setValueAtTime(midiToFreq(note), now);
        osc.connect(padFilter);
        osc.start(now);
        osc.stop(now + stepDur * 16);
      }
    }

    const bassMidi = comp.bass[step16];
    if (bassMidi !== null && bassMidi !== undefined) {
      const osc = ctx.createOscillator();
      const filter = ctx.createBiquadFilter();
      const gain = ctx.createGain();

      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(midiToFreq(bassMidi), now);

      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(comp.cutoffHz * 0.5, now);
      filter.frequency.exponentialRampToValueAtTime(160, now + stepDur * 1.4);

      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.18, now + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.001, now + stepDur * 1.5);

      osc.connect(filter);
      filter.connect(gain);
      gain.connect(bus);
      osc.start(now);
      osc.stop(now + stepDur * 1.6);
    }

    const leadMidi = comp.melody[step16];
    if (leadMidi !== null && leadMidi !== undefined) {
      const osc = ctx.createOscillator();
      const filter = ctx.createBiquadFilter();
      const gain = ctx.createGain();

      osc.type = comp.leadWave;
      osc.frequency.setValueAtTime(midiToFreq(leadMidi), now);

      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(comp.cutoffHz, now);
      filter.Q.value = 2.2;

      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.11, now + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.001, now + stepDur * 1.8);

      osc.connect(filter);
      filter.connect(gain);
      gain.connect(bus);
      osc.start(now);
      osc.stop(now + stepDur * 1.9);
    }

    if (comp.hasKick && step16 % 4 === 0) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(125, now);
      osc.frequency.exponentialRampToValueAtTime(42, now + 0.11);

      gain.gain.setValueAtTime(0.28, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);

      osc.connect(gain);
      gain.connect(bus);
      osc.start(now);
      osc.stop(now + 0.19);
    }

    if (comp.hasSnare && (step16 === 4 || step16 === 12)) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(210, now);
      osc.frequency.exponentialRampToValueAtTime(95, now + 0.08);
      gain.gain.setValueAtTime(0.09, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.11);
      osc.connect(gain);
      gain.connect(bus);
      osc.start(now);
      osc.stop(now + 0.12);
    }

    if (comp.hasHat && step16 % 2 === 1) {
      const osc = ctx.createOscillator();
      const filter = ctx.createBiquadFilter();
      const gain = ctx.createGain();
      osc.type = 'square';
      osc.frequency.setValueAtTime(6400, now);
      filter.type = 'highpass';
      filter.frequency.setValueAtTime(5200, now);
      gain.gain.setValueAtTime(0.025, now);
      gain.gain.exponentialRampToValueAtTime(0.0008, now + 0.045);
      osc.connect(filter);
      filter.connect(gain);
      gain.connect(bus);
      osc.start(now);
      osc.stop(now + 0.05);
    }
  }

  public dispose(): void {
    this.cancelPendingUpgrade();
    this.stopLoop();
    this.clearRemoteRetryTimer();
    if (this.visibilityHandler && typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', this.visibilityHandler);
      this.visibilityHandler = null;
    }
    if (this.networkRecoveryTimer !== null && typeof window !== 'undefined') {
      window.clearTimeout(this.networkRecoveryTimer);
      this.networkRecoveryTimer = null;
    }
    if (this.networkRecoveryHandler && typeof window !== 'undefined') {
      window.removeEventListener('online', this.networkRecoveryHandler);
      const conn = getNetworkConnection();
      conn?.removeEventListener?.('change', this.networkRecoveryHandler);
      this.networkRecoveryHandler = null;
    }
    if (this.audioEl) {
      this.audioEl.pause();
      this.audioEl.src = '';
    }
    if (this.remoteAudioEl) {
      this.remoteAudioEl.pause();
      this.remoteAudioEl.src = '';
    }
    this.clearStandbyRemote();
    this.standbyRemoteAudioEl = null;
    this.warmedUrls.clear();
    if (this.ytPlayer) {
      try {
        this.ytPlayer.destroy();
      } catch {
        // Ignore teardown issues
      }
      this.ytPlayer = null;
    }
    if (this.ytHostEl) {
      this.ytHostEl.remove();
      this.ytHostEl = null;
    }
    if (this.ctx) {
      void this.ctx.close().catch(() => {});
      this.ctx = null;
    }
  }
}
