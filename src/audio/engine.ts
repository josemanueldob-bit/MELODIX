/*
 * SPDX-License-Identifier: GPL-3.0-or-later
 * Copyright (C) 2026 Colaboradores de MeloDix
 */

import { EQ_FREQUENCIES } from '../data/catalog';
import {
  hasNativeAudioPlayer,
  nativeAudioPause,
  nativeAudioPlayStream,
  nativeAudioResume,
  nativeAudioSeek,
  nativeAudioSetRate,
  nativeAudioSetVolume,
} from '../services/nativeMedia';
import type { SynthComposition, Track } from '../types/music';

function midiToFreq(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

interface YtPlayerInstance {
  loadVideoById(videoId: string): void;
  cueVideoById(videoId: string): void;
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
        onError?: () => void;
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
}

export class SonataAudioEngine {
  private ctx: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private masterGain: GainNode | null = null;
  private eqFilters: BiquadFilterNode[] = [];
  private synthBus: GainNode | null = null;

  private audioEl: HTMLAudioElement | null = null;
  private remoteAudioEl: HTMLAudioElement | null = null;
  private mediaSource: MediaElementAudioSourceNode | null = null;

  private ytPlayer: YtPlayerInstance | null = null;
  private ytHostEl: HTMLDivElement | null = null;
  private ytReady = false;
  private pendingYtVideoId: string | null = null;
  private pendingYtPlay = false;
  private pendingNativeUrl: string | null = null;
  private nativeLoadedUrl: string | null = null;
  private activeMode: 'synth' | 'local' | 'remote' | 'youtube' | 'native' = 'synth';

  private currentTrack: Track | null = null;
  private isPlaying = false;
  private currentTimeSec = 0;
  private playbackRate = 1;
  private volume = 0.8;
  private muted = false;
  private eqGains: [number, number, number, number, number] = [0, 0, 0, 0, 0];

  private tickTimer: number | null = null;
  private lastTickMs = 0;
  private synthStepAccumulatorMs = 0;
  private synthStepIndex = 0;

  private callbacks: AudioEngineCallbacks;

  constructor(callbacks: AudioEngineCallbacks) {
    this.callbacks = callbacks;
  }

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;

      this.ctx = new AudioCtx();
      this.analyser = this.ctx.createAnalyser();
      this.analyser.fftSize = 128;
      this.analyser.smoothingTimeConstant = 0.78;

      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.muted ? 0 : this.volume;

      this.eqFilters = EQ_FREQUENCIES.map((band, index) => {
        const filter = this.ctx!.createBiquadFilter();
        filter.frequency.value = band.frequency;
        filter.gain.value = this.eqGains[index] ?? 0;
        if (index === 0) {
          filter.type = 'lowshelf';
        } else if (index === EQ_FREQUENCIES.length - 1) {
          filter.type = 'highshelf';
        } else {
          filter.type = 'peaking';
          filter.Q.value = 1.1;
        }
        return filter;
      });

      this.synthBus = this.ctx.createGain();
      this.synthBus.gain.value = 0.72;

      let prevNode: AudioNode = this.synthBus;
      for (const filter of this.eqFilters) {
        prevNode.connect(filter);
        prevNode = filter;
      }
      prevNode.connect(this.analyser);
      this.analyser.connect(this.masterGain);
      this.masterGain.connect(this.ctx.destination);
    }

    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {});
    }
    return this.ctx;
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

  private ensureAudioElement(isRemote: boolean): HTMLAudioElement | null {
    if (typeof window === 'undefined') return null;
    if (isRemote) {
      if (!this.remoteAudioEl) {
        const el = new Audio();
        el.preload = 'auto';
        el.addEventListener('loadedmetadata', () => {
          if (
            this.activeMode === 'remote' &&
            this.currentTrack &&
            Number.isFinite(el.duration) &&
            el.duration > 0
          ) {
            this.callbacks.onDurationChange?.(this.currentTrack.id, Math.round(el.duration));
          }
        });
        el.addEventListener('ended', () => {
          if (this.activeMode === 'remote') {
            this.isPlaying = false;
            this.stopLoop();
            this.callbacks.onTrackEnded();
          }
        });
        el.addEventListener('error', () => {
          if (
            this.activeMode === 'remote' &&
            this.currentTrack?.ytVideoId
          ) {
            // Fail over seamlessly to full-length YouTube Music player
            this.activeMode = 'youtube';
            this.loadYouTubeTrack(this.currentTrack.ytVideoId, this.isPlaying);
          }
        });
        this.remoteAudioEl = el;
      }
      this.remoteAudioEl.volume = this.muted ? 0 : this.volume;
      return this.remoteAudioEl;
    }

    if (!this.audioEl) {
      const el = new Audio();
      el.preload = 'metadata';
      el.addEventListener('ended', () => {
        if (this.activeMode === 'local') {
          this.isPlaying = false;
          this.stopLoop();
          this.callbacks.onTrackEnded();
        }
      });
      this.audioEl = el;
    }

    const ctx = this.ensureContext();
    if (ctx && !this.mediaSource && this.eqFilters.length > 0) {
      try {
        this.mediaSource = ctx.createMediaElementSource(this.audioEl);
        this.mediaSource.connect(this.eqFilters[0]);
      } catch {
        // Ignore reattach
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
        'position:fixed;left:-9999px;top:-9999px;width:200px;height:200px;opacity:0;pointer-events:none;';
      const inner = document.createElement('div');
      inner.id = 'melodix-yt-player';
      host.appendChild(inner);
      document.body.appendChild(host);
      this.ytHostEl = host;
    }
    return this.ytHostEl;
  }

  public prewarmYouTube(): void {
    if (typeof window === 'undefined' || hasNativeAudioPlayer()) return;
    if (this.ytPlayer || this.ytReady) return;
    this.ensureYouTubeHost();
    void loadYouTubeIframeApi().then((YT) => {
      if (!YT || this.ytPlayer) return;
      const target = document.getElementById('melodix-yt-player');
      if (!target) return;

      this.ytPlayer = new YT.Player(target, {
        height: 200,
        width: 200,
        playerVars: {
          autoplay: 0,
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
            this.ytPlayer.setVolume(this.muted ? 0 : Math.round(this.volume * 100));
            if (this.muted) this.ytPlayer.mute();
            else this.ytPlayer.unMute();
            this.ytPlayer.setPlaybackRate(this.playbackRate);
            if (this.activeMode === 'youtube' && this.pendingYtVideoId) {
              if (this.pendingYtPlay) {
                this.ytPlayer.loadVideoById(this.pendingYtVideoId);
              } else {
                this.ytPlayer.cueVideoById(this.pendingYtVideoId);
              }
            }
          },
          onStateChange: (ev) => {
            if (this.activeMode !== 'youtube' || !this.ytPlayer) return;
            if (ev.data === YT.PlayerState.PLAYING) {
              const dur = this.ytPlayer.getDuration();
              if (this.currentTrack && Number.isFinite(dur) && dur > 10) {
                this.callbacks.onDurationChange?.(this.currentTrack.id, Math.round(dur));
              }
            } else if (ev.data === YT.PlayerState.ENDED) {
              this.isPlaying = false;
              this.stopLoop();
              this.callbacks.onTrackEnded();
            }
          },
          onError: () => {
            if (this.activeMode === 'youtube') {
              this.isPlaying = false;
              this.stopLoop();
            }
          },
        },
      });
    });
  }

  private loadYouTubeTrack(videoId: string, autoPlay: boolean): void {
    this.pendingYtVideoId = videoId;
    this.pendingYtPlay = autoPlay;

    if (this.ytPlayer && this.ytReady) {
      if (autoPlay) {
        this.ytPlayer.loadVideoById(videoId);
      } else {
        this.ytPlayer.cueVideoById(videoId);
      }
      this.ytPlayer.setVolume(this.muted ? 0 : Math.round(this.volume * 100));
      this.ytPlayer.setPlaybackRate(this.playbackRate);
      return;
    }

    this.ensureYouTubeHost();
    void loadYouTubeIframeApi().then((YT) => {
      if (!YT || this.ytPlayer) return;
      const target = document.getElementById('melodix-yt-player');
      if (!target) return;

      this.ytPlayer = new YT.Player(target, {
        height: 200,
        width: 200,
        videoId: this.pendingYtVideoId ?? videoId,
        playerVars: {
          autoplay: this.pendingYtPlay ? 1 : 0,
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
            this.ytPlayer.setVolume(this.muted ? 0 : Math.round(this.volume * 100));
            if (this.muted) this.ytPlayer.mute();
            else this.ytPlayer.unMute();
            this.ytPlayer.setPlaybackRate(this.playbackRate);
            if (this.activeMode === 'youtube' && this.pendingYtVideoId) {
              if (this.pendingYtPlay) {
                this.ytPlayer.loadVideoById(this.pendingYtVideoId);
              } else {
                this.ytPlayer.cueVideoById(this.pendingYtVideoId);
              }
            }
          },
          onStateChange: (ev) => {
            if (this.activeMode !== 'youtube' || !this.ytPlayer) return;
            if (ev.data === YT.PlayerState.PLAYING) {
              const dur = this.ytPlayer.getDuration();
              if (this.currentTrack && Number.isFinite(dur) && dur > 10) {
                this.callbacks.onDurationChange?.(this.currentTrack.id, Math.round(dur));
              }
            } else if (ev.data === YT.PlayerState.ENDED) {
              this.isPlaying = false;
              this.stopLoop();
              this.callbacks.onTrackEnded();
            }
          },
          onError: () => {
            if (this.activeMode === 'youtube') {
              this.isPlaying = false;
              this.stopLoop();
            }
          },
        },
      });
    });
  }

  public loadTrack(track: Track, autoPlay: boolean): void {
    this.stopLoop();
    this.currentTrack = track;
    this.currentTimeSec = 0;
    this.synthStepIndex = 0;
    this.synthStepAccumulatorMs = 0;
    this.pendingNativeUrl = null;
    this.nativeLoadedUrl = null;

    const mediaUrl = this.getDirectMediaUrl(track);
    const willUseNative =
      Boolean(mediaUrl) &&
      (track.sourceType === 'local' || track.sourceType === 'stream') &&
      this.isRemoteAudioTrack(track) &&
      hasNativeAudioPlayer();

    if (this.audioEl) {
      this.audioEl.pause();
      this.audioEl.currentTime = 0;
    }
    if (this.remoteAudioEl) {
      this.remoteAudioEl.pause();
      this.remoteAudioEl.currentTime = 0;
    }
    if (this.ytPlayer && this.ytReady) {
      this.ytPlayer.pauseVideo();
    }
    // Skip redundant pause service intent when immediately replacing the active ExoPlayer stream
    if (hasNativeAudioPlayer() && this.activeMode === 'native' && !(willUseNative && autoPlay)) {
      nativeAudioPause();
    }

    if (mediaUrl && (track.sourceType === 'local' || track.sourceType === 'stream')) {
      const isRemote = this.isRemoteAudioTrack(track);
      if (willUseNative) {
        this.activeMode = 'native';
        this.pendingNativeUrl = mediaUrl;
      } else {
        this.activeMode = isRemote ? 'remote' : 'local';
        const el = this.ensureAudioElement(isRemote);
        if (el) {
          el.src = mediaUrl;
          el.playbackRate = this.playbackRate;
        }
      }
    } else if (track.sourceType === 'stream' && track.ytVideoId) {
      this.activeMode = 'youtube';
      // Defer heavy YouTube iframe initialization until user actually starts playback on mobile/native
      if (autoPlay || !hasNativeAudioPlayer()) {
        this.loadYouTubeTrack(track.ytVideoId, autoPlay);
      }
    } else {
      this.activeMode = 'synth';
    }

    this.callbacks.onTimeUpdate(0);

    if (autoPlay) {
      this.play();
    } else {
      this.isPlaying = false;
    }
  }

  public play(): void {
    if (!this.currentTrack) return;
    if (this.activeMode === 'synth' || this.activeMode === 'local') {
      this.ensureContext();
    }
    this.isPlaying = true;

    if (this.activeMode === 'native') {
      const targetUrl = this.pendingNativeUrl ?? this.getDirectMediaUrl(this.currentTrack);
      if (targetUrl && this.nativeLoadedUrl === targetUrl) {
        nativeAudioResume();
      } else if (targetUrl) {
        this.nativeLoadedUrl = targetUrl;
        nativeAudioPlayStream({
          url: targetUrl,
          userAgent: this.currentTrack.streamUserAgent,
          positionSec: this.currentTimeSec,
          volume: this.muted ? 0 : this.volume,
          playbackRate: this.playbackRate,
          autoPlay: true,
        });
      }
      return;
    }

    if (this.activeMode === 'remote' && this.remoteAudioEl) {
      this.remoteAudioEl.playbackRate = this.playbackRate;
      void this.remoteAudioEl.play().catch(() => {});
    } else if (this.activeMode === 'local' && this.audioEl) {
      this.audioEl.playbackRate = this.playbackRate;
      void this.audioEl.play().catch(() => {});
    } else if (this.activeMode === 'youtube') {
      this.pendingYtPlay = true;
      if (this.ytPlayer && this.ytReady) {
        this.ytPlayer.playVideo();
      } else if (this.currentTrack.ytVideoId) {
        this.loadYouTubeTrack(this.currentTrack.ytVideoId, true);
      }
    } else if (this.activeMode === 'synth' && this.currentTrack.composition) {
      this.triggerSynthStep(this.currentTrack.composition, this.synthStepIndex);
    }

    this.startLoop();
  }

  public pause(): void {
    this.isPlaying = false;
    this.pendingYtPlay = false;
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

  public seek(seconds: number): void {
    if (!this.currentTrack) return;
    const clamped = Math.max(0, Math.min(this.currentTrack.durationSec, seconds));
    this.currentTimeSec = clamped;

    if (this.activeMode === 'native') {
      nativeAudioSeek(clamped);
    } else if (this.activeMode === 'remote' && this.remoteAudioEl) {
      this.remoteAudioEl.currentTime = clamped;
    } else if (this.activeMode === 'local' && this.audioEl) {
      this.audioEl.currentTime = clamped;
    } else if (this.activeMode === 'youtube' && this.ytPlayer && this.ytReady) {
      this.ytPlayer.seekTo(clamped, true);
    } else if (this.currentTrack.composition) {
      const stepDurationSec = 60 / this.currentTrack.composition.bpm / 4;
      this.synthStepIndex = Math.floor(clamped / stepDurationSec);
      this.synthStepAccumulatorMs = 0;
    }

    this.callbacks.onTimeUpdate(clamped);
  }

  public setVolume(volume: number): void {
    this.volume = Math.max(0, Math.min(1, volume));
    if (hasNativeAudioPlayer()) {
      nativeAudioSetVolume(this.muted ? 0 : this.volume);
    }
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(
        this.muted ? 0 : this.volume,
        this.ctx.currentTime,
        0.02,
      );
    }
    if (this.audioEl && !this.mediaSource) {
      this.audioEl.volume = this.muted ? 0 : this.volume;
    }
    if (this.remoteAudioEl) {
      this.remoteAudioEl.volume = this.muted ? 0 : this.volume;
    }
    if (this.ytPlayer && this.ytReady) {
      this.ytPlayer.setVolume(this.muted ? 0 : Math.round(this.volume * 100));
      if (this.muted) this.ytPlayer.mute();
      else this.ytPlayer.unMute();
    }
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
    if (this.ytPlayer && this.ytReady) {
      this.ytPlayer.setPlaybackRate(this.playbackRate);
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
      this.currentTimeSec = positionSec;
      this.callbacks.onTimeUpdate(positionSec);
    }
  }

  public handleNativeEnded(): void {
    if (this.activeMode !== 'native') return;
    this.isPlaying = false;
    this.stopLoop();
    this.callbacks.onTrackEnded();
  }

  public handleNativeError(): void {
    if (this.activeMode !== 'native' || !this.currentTrack) return;
    this.nativeLoadedUrl = null;
    if (this.callbacks.onNativeStreamError) {
      this.callbacks.onNativeStreamError(this.currentTrack);
      return;
    }
    this.fallbackNativeToWeb(this.currentTrack);
  }

  public fallbackNativeToWeb(track: Track): void {
    if (!this.currentTrack || this.currentTrack.id !== track.id) return;
    this.nativeLoadedUrl = null;
    const url = this.getDirectMediaUrl(track);
    if (url) {
      this.activeMode = 'remote';
      const el = this.ensureAudioElement(true);
      if (el) {
        el.src = url;
        el.playbackRate = this.playbackRate;
        if (this.isPlaying) void el.play().catch(() => {});
        return;
      }
    }
    if (track.ytVideoId) {
      this.activeMode = 'youtube';
      this.loadYouTubeTrack(track.ytVideoId, this.isPlaying);
    }
  }

  public setEqGains(gains: [number, number, number, number, number]): void {
    this.eqGains = [...gains];
    if (this.ctx) {
      this.eqFilters.forEach((filter, idx) => {
        filter.gain.setTargetAtTime(gains[idx] ?? 0, this.ctx!.currentTime, 0.03);
      });
    }
  }

  public getFrequencyData(target: Uint8Array<ArrayBuffer>): boolean {
    if (!this.analyser || !this.isPlaying) return false;
    this.analyser.getByteFrequencyData(target);
    let sum = 0;
    for (let i = 0; i < target.length; i += 1) {
      sum += target[i];
    }
    return sum > 0;
  }

  private startLoop(): void {
    this.stopLoop();
    if (this.activeMode === 'native') return;
    this.lastTickMs = performance.now();

    const tick = () => {
      if (!this.isPlaying || !this.currentTrack) return;
      const now = performance.now();
      const deltaMs = Math.min(250, now - this.lastTickMs);
      this.lastTickMs = now;

      if (this.activeMode === 'remote' && this.remoteAudioEl) {
        if (Number.isFinite(this.remoteAudioEl.currentTime)) {
          this.currentTimeSec = this.remoteAudioEl.currentTime;
          this.callbacks.onTimeUpdate(this.remoteAudioEl.currentTime);
        }
      } else if (this.activeMode === 'local' && this.audioEl) {
        if (Number.isFinite(this.audioEl.currentTime)) {
          this.currentTimeSec = this.audioEl.currentTime;
          this.callbacks.onTimeUpdate(this.audioEl.currentTime);
        }
      } else if (this.activeMode === 'youtube' && this.ytPlayer && this.ytReady) {
        const ytTime = this.ytPlayer.getCurrentTime();
        if (Number.isFinite(ytTime) && ytTime >= 0) {
          this.currentTimeSec = ytTime;
          this.callbacks.onTimeUpdate(ytTime);
        }
      } else {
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
          this.callbacks.onTrackEnded();
          return;
        }

        this.callbacks.onTimeUpdate(this.currentTimeSec);
      }

      this.tickTimer = window.setTimeout(tick, 100);
    };

    this.tickTimer = window.setTimeout(tick, 100);
  }

  private stopLoop(): void {
    if (this.tickTimer !== null) {
      window.clearTimeout(this.tickTimer);
      this.tickTimer = null;
    }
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
    this.stopLoop();
    if (this.audioEl) {
      this.audioEl.pause();
      this.audioEl.src = '';
    }
    if (this.remoteAudioEl) {
      this.remoteAudioEl.pause();
      this.remoteAudioEl.src = '';
    }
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
