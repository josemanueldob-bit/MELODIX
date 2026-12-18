/*
 * SPDX-License-Identifier: GPL-3.0-or-later
 * Copyright (C) 2026 Colaboradores de MeloDix
 */

export interface IntroSoundHandle {
  isSuspended: () => boolean;
  resumeAndPlay: () => Promise<boolean>;
  stop: () => void;
}

export interface IntroSoundOptions {
  mobile?: boolean;
}

function createStudioReverbBuffer(ctx: AudioContext, durationSec = 1.9): AudioBuffer {
  const rate = ctx.sampleRate;
  const length = Math.floor(rate * durationSec);
  const impulse = ctx.createBuffer(2, length, rate);

  for (let ch = 0; ch < 2; ch += 1) {
    const data = impulse.getChannelData(ch);
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    for (let i = 0; i < length; i += 1) {
      const white = Math.random() * 2 - 1;
      // Gentle pink-tinted studio tail
      b0 = 0.997 * b0 + white * 0.029;
      b1 = 0.985 * b1 + white * 0.032;
      b2 = 0.95 * b2 + white * 0.048;
      const env = Math.pow(1 - i / length, 2.9);
      data[i] = (b0 + b1 + b2) * 0.32 * env;
    }
  }
  return impulse;
}

function createWarmClipCurve(): Float32Array<ArrayBuffer> {
  const n = 512;
  const buffer = new ArrayBuffer(n * 4);
  const curve = new Float32Array(buffer);
  for (let i = 0; i < n; i += 1) {
    const x = (i * 2) / n - 1;
    curve[i] = ((3 + 12) * x * 20 * (Math.PI / 180)) / (Math.PI + 12 * Math.abs(x));
  }
  return curve;
}

function scheduleAirWhoosh(
  ctx: AudioContext,
  destination: AudioNode,
  startAt: number,
  durationSec: number,
  peakGain: number,
): void {
  const noiseLen = Math.floor(ctx.sampleRate * durationSec);
  const noiseBuf = ctx.createBuffer(1, noiseLen, ctx.sampleRate);
  const noiseData = noiseBuf.getChannelData(0);
  // Gently smoothed white noise to avoid harsh hiss on small phone speakers
  let prev = 0;
  for (let i = 0; i < noiseLen; i += 1) {
    const white = Math.random() * 2 - 1;
    prev = prev * 0.45 + white * 0.55;
    noiseData[i] = prev;
  }

  const noiseSrc = ctx.createBufferSource();
  noiseSrc.buffer = noiseBuf;

  const bandpass = ctx.createBiquadFilter();
  bandpass.type = 'bandpass';
  bandpass.Q.setValueAtTime(1.2, startAt);
  bandpass.frequency.setValueAtTime(260, startAt);
  bandpass.frequency.exponentialRampToValueAtTime(1320, startAt + durationSec * 0.34);
  bandpass.frequency.exponentialRampToValueAtTime(290, startAt + durationSec * 0.94);

  const whooshGain = ctx.createGain();
  whooshGain.gain.setValueAtTime(0.0001, startAt);
  whooshGain.gain.linearRampToValueAtTime(peakGain, startAt + durationSec * 0.25);
  whooshGain.gain.exponentialRampToValueAtTime(0.0001, startAt + durationSec * 0.96);

  noiseSrc.connect(bandpass);
  bandpass.connect(whooshGain);
  whooshGain.connect(destination);
  noiseSrc.start(startAt);
  noiseSrc.stop(startAt + durationSec);
}

function scheduleMobileCleanSting(ctx: AudioContext, masterOut: GainNode): void {
  const now = ctx.currentTime;

  // Lightweight studio space using a soft low-passed delay instead of ConvolverNode
  const dryBus = ctx.createGain();
  dryBus.gain.setValueAtTime(0.88, now);
  dryBus.connect(masterOut);

  const delay = ctx.createDelay(0.5);
  delay.delayTime.setValueAtTime(0.17, now);
  const delayFilter = ctx.createBiquadFilter();
  delayFilter.type = 'lowpass';
  delayFilter.frequency.setValueAtTime(1550, now);
  const feedback = ctx.createGain();
  feedback.gain.setValueAtTime(0.24, now);
  const wetGain = ctx.createGain();
  wetGain.gain.setValueAtTime(0.22, now);

  dryBus.connect(delay);
  delay.connect(delayFilter);
  delayFilter.connect(feedback);
  feedback.connect(delay);
  delayFilter.connect(wetGain);
  wetGain.connect(masterOut);

  // High-pass safety filter so tiny mobile speakers don't rattle/crackle below 50 Hz
  const speakerGuard = ctx.createBiquadFilter();
  speakerGuard.type = 'highpass';
  speakerGuard.frequency.setValueAtTime(52, now);
  speakerGuard.Q.setValueAtTime(0.7, now);
  speakerGuard.connect(dryBus);

  // Beat 1 (t = 0.05s): Clean punchy intro thump ("tu-")
  const beat1Time = now + 0.05;
  const sub1 = ctx.createOscillator();
  const sub1Gain = ctx.createGain();
  sub1.type = 'sine';
  sub1.frequency.setValueAtTime(118, beat1Time);
  sub1.frequency.exponentialRampToValueAtTime(64, beat1Time + 0.17);
  sub1Gain.gain.setValueAtTime(0.0001, beat1Time);
  sub1Gain.gain.linearRampToValueAtTime(0.4, beat1Time + 0.016);
  sub1Gain.gain.exponentialRampToValueAtTime(0.0001, beat1Time + 0.25);
  sub1.connect(sub1Gain);
  sub1Gain.connect(speakerGuard);
  sub1.start(beat1Time);
  sub1.stop(beat1Time + 0.28);

  // Beat 2 (t = 0.30s): Warm resonant anchor ("-DUM") tuned cleanly for phone speakers
  const beat2Time = now + 0.3;
  const sub2 = ctx.createOscillator();
  const sub2Gain = ctx.createGain();
  sub2.type = 'sine';
  sub2.frequency.setValueAtTime(104, beat2Time);
  sub2.frequency.exponentialRampToValueAtTime(58, beat2Time + 0.2);
  sub2Gain.gain.setValueAtTime(0.0001, beat2Time);
  sub2Gain.gain.linearRampToValueAtTime(0.44, beat2Time + 0.02);
  sub2Gain.gain.exponentialRampToValueAtTime(0.0001, beat2Time + 1.55);
  sub2.connect(sub2Gain);
  sub2Gain.connect(speakerGuard);
  sub2.start(beat2Time);
  sub2.stop(beat2Time + 1.6);

  // Soft harmonic body layer (E2 + B2 + E3 + G#3 + B3 + F#4) with clean sine/triangle voices
  const chordFilter = ctx.createBiquadFilter();
  chordFilter.type = 'lowpass';
  chordFilter.Q.setValueAtTime(0.85, beat2Time);
  chordFilter.frequency.setValueAtTime(280, beat2Time);
  chordFilter.frequency.exponentialRampToValueAtTime(1850, beat2Time + 0.48);
  chordFilter.frequency.exponentialRampToValueAtTime(560, beat2Time + 2.05);

  const chordGain = ctx.createGain();
  chordGain.gain.setValueAtTime(0.0001, beat2Time);
  chordGain.gain.linearRampToValueAtTime(0.24, beat2Time + 0.09);
  chordGain.gain.exponentialRampToValueAtTime(0.0001, beat2Time + 2.2);

  chordFilter.connect(chordGain);
  chordGain.connect(speakerGuard);

  const freqs = [110, 164.81, 207.65, 246.94, 329.63, 415.3];
  for (let i = 0; i < freqs.length; i += 1) {
    const osc = ctx.createOscillator();
    osc.type = i < 2 ? 'sine' : 'triangle';
    osc.frequency.setValueAtTime(freqs[i], beat2Time);
    osc.detune.setValueAtTime((i % 2 === 0 ? -1 : 1) * (1.8 + i * 0.7), beat2Time);
    const voiceGain = ctx.createGain();
    voiceGain.gain.setValueAtTime(i < 2 ? 0.2 : 0.095, beat2Time);
    osc.connect(voiceGain);
    voiceGain.connect(chordFilter);
    osc.start(beat2Time);
    osc.stop(beat2Time + 2.25);
  }

  // Gentle closing air fade aligned with the 3s splash dissolve
  scheduleAirWhoosh(ctx, dryBus, now + 1.65, 1.15, 0.075);
}

function scheduleNetflixStyleSting(ctx: AudioContext, masterOut: GainNode): void {
  const now = ctx.currentTime;

  const convolver = ctx.createConvolver();
  convolver.buffer = createStudioReverbBuffer(ctx, 1.9);
  const wetGain = ctx.createGain();
  wetGain.gain.setValueAtTime(0.32, now);
  convolver.connect(wetGain);
  wetGain.connect(masterOut);

  const dryBus = ctx.createGain();
  dryBus.gain.setValueAtTime(0.82, now);
  dryBus.connect(masterOut);
  dryBus.connect(convolver);

  // Beat 1 (t = 0.05s): Tight cinema sub-thump ("tu-")
  const beat1Time = now + 0.05;
  const sub1 = ctx.createOscillator();
  const sub1Gain = ctx.createGain();
  sub1.type = 'sine';
  sub1.frequency.setValueAtTime(98, beat1Time);
  sub1.frequency.exponentialRampToValueAtTime(46, beat1Time + 0.18);
  sub1Gain.gain.setValueAtTime(0.0001, beat1Time);
  sub1Gain.gain.linearRampToValueAtTime(0.48, beat1Time + 0.014);
  sub1Gain.gain.exponentialRampToValueAtTime(0.0001, beat1Time + 0.26);
  sub1.connect(sub1Gain);
  sub1Gain.connect(dryBus);
  sub1.start(beat1Time);
  sub1.stop(beat1Time + 0.3);

  // Beat 2 (t = 0.31s): Deep resonant anchor ("-DUM")
  const beat2Time = now + 0.31;
  const sub2 = ctx.createOscillator();
  const sub2Gain = ctx.createGain();
  sub2.type = 'sine';
  sub2.frequency.setValueAtTime(84, beat2Time);
  sub2.frequency.exponentialRampToValueAtTime(41.2, beat2Time + 0.22); // E1
  sub2Gain.gain.setValueAtTime(0.0001, beat2Time);
  sub2Gain.gain.linearRampToValueAtTime(0.6, beat2Time + 0.018);
  sub2Gain.gain.exponentialRampToValueAtTime(0.0001, beat2Time + 1.65);
  sub2.connect(sub2Gain);
  sub2Gain.connect(dryBus);
  sub2.start(beat2Time);
  sub2.stop(beat2Time + 1.72);

  // Warm analog fifth + ninth pad swell (E2, B2, E3, G#3, B3, F#4)
  const chordFilter = ctx.createBiquadFilter();
  chordFilter.type = 'lowpass';
  chordFilter.Q.setValueAtTime(1.1, beat2Time);
  chordFilter.frequency.setValueAtTime(220, beat2Time);
  chordFilter.frequency.exponentialRampToValueAtTime(2300, beat2Time + 0.48);
  chordFilter.frequency.exponentialRampToValueAtTime(640, beat2Time + 1.95);

  const shaper = ctx.createWaveShaper();
  shaper.curve = createWarmClipCurve();
  shaper.oversample = '2x';

  const chordGain = ctx.createGain();
  chordGain.gain.setValueAtTime(0.0001, beat2Time);
  chordGain.gain.linearRampToValueAtTime(0.22, beat2Time + 0.08);
  chordGain.gain.exponentialRampToValueAtTime(0.0001, beat2Time + 2.15);

  chordFilter.connect(shaper);
  shaper.connect(chordGain);
  chordGain.connect(dryBus);

  const freqs = [82.41, 123.47, 164.81, 207.65, 246.94, 369.99];
  for (let i = 0; i < freqs.length; i += 1) {
    const osc = ctx.createOscillator();
    osc.type = i < 2 ? 'triangle' : 'sawtooth';
    osc.frequency.setValueAtTime(freqs[i], beat2Time);
    osc.detune.setValueAtTime((i % 2 === 0 ? -1 : 1) * (3 + i * 1.1), beat2Time);
    const voiceGain = ctx.createGain();
    voiceGain.gain.setValueAtTime(i < 2 ? 0.22 : 0.11, beat2Time);
    osc.connect(voiceGain);
    voiceGain.connect(chordFilter);
    osc.start(beat2Time);
    osc.stop(beat2Time + 2.22);
  }

  // Closing silky air whoosh synced with the 3s splash dissolve
  scheduleAirWhoosh(ctx, dryBus, now + 1.62, 1.24, 0.11);
}

export function createIntroSoundController(options: IntroSoundOptions = {}): IntroSoundHandle {
  const isMobile = Boolean(options.mobile);
  let ctx: AudioContext | null = null;
  let masterOut: GainNode | null = null;
  let hasPlayed = false;
  let stopped = false;

  const ensureContext = () => {
    if (stopped) return null;
    if (ctx) return ctx;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;
    ctx = new AudioCtx();

    // Soft dynamics limiter prevents digital clipping/crackle on mobile and laptop speakers
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.setValueAtTime(-12, ctx.currentTime);
    limiter.knee.setValueAtTime(16, ctx.currentTime);
    limiter.ratio.setValueAtTime(6, ctx.currentTime);
    limiter.attack.setValueAtTime(0.006, ctx.currentTime);
    limiter.release.setValueAtTime(0.16, ctx.currentTime);
    limiter.connect(ctx.destination);

    masterOut = ctx.createGain();
    masterOut.gain.setValueAtTime(0.0001, ctx.currentTime);
    masterOut.gain.linearRampToValueAtTime(isMobile ? 0.62 : 0.68, ctx.currentTime + 0.012);
    masterOut.connect(limiter);
    return ctx;
  };

  const triggerPlayIfRunning = (): boolean => {
    if (stopped || hasPlayed || !ctx || !masterOut) return false;
    if (ctx.state !== 'running') return false;
    hasPlayed = true;
    if (isMobile) {
      scheduleMobileCleanSting(ctx, masterOut);
    } else {
      scheduleNetflixStyleSting(ctx, masterOut);
    }
    return true;
  };

  // Attempt immediate initialization on mount
  try {
    const c = ensureContext();
    if (c) {
      if (c.state === 'running') {
        triggerPlayIfRunning();
      } else {
        void c.resume().then(() => {
          triggerPlayIfRunning();
        }).catch(() => {});
      }
    }
  } catch {
    // Ignore restricted audio environments
  }

  return {
    isSuspended: () => Boolean(ctx && ctx.state === 'suspended' && !hasPlayed),
    resumeAndPlay: async () => {
      try {
        const c = ensureContext();
        if (!c) return false;
        if (c.state === 'suspended') {
          await c.resume();
        }
        return triggerPlayIfRunning();
      } catch {
        return false;
      }
    },
    stop: () => {
      stopped = true;
      if (ctx && masterOut) {
        try {
          const now = ctx.currentTime;
          const safeCurrent = Math.max(0.0001, masterOut.gain.value);
          masterOut.gain.cancelScheduledValues(now);
          masterOut.gain.setValueAtTime(safeCurrent, now);
          masterOut.gain.exponentialRampToValueAtTime(0.0001, now + 0.18);
          const ref = ctx;
          window.setTimeout(() => {
            void ref.close().catch(() => {});
          }, 220);
        } catch {
          void ctx.close().catch(() => {});
        }
      }
      ctx = null;
      masterOut = null;
    },
  };
}
