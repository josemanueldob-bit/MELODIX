/*
 * SPDX-License-Identifier: GPL-3.0-or-later
 * Copyright (C) 2026 Colaboradores de MeloDix
 */

export interface IntroSoundHandle {
  isSuspended: () => boolean;
  resumeAndPlay: () => Promise<boolean>;
  stop: () => void;
}

function createStudioReverbBuffer(ctx: AudioContext, durationSec = 2.2): AudioBuffer {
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
      const env = Math.pow(1 - i / length, 2.7);
      data[i] = (b0 + b1 + b2) * 0.35 * env;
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

function scheduleNetflixStyleSting(ctx: AudioContext, masterOut: GainNode): void {
  const now = ctx.currentTime;

  const convolver = ctx.createConvolver();
  convolver.buffer = createStudioReverbBuffer(ctx, 2.3);
  const wetGain = ctx.createGain();
  wetGain.gain.setValueAtTime(0.36, now);
  convolver.connect(wetGain);
  wetGain.connect(masterOut);

  const dryBus = ctx.createGain();
  dryBus.gain.setValueAtTime(0.85, now);
  dryBus.connect(masterOut);
  dryBus.connect(convolver);

  // Beat 1 (t = 0.06s): Tight cinema sub-thump ("tu-")
  const beat1Time = now + 0.06;
  const sub1 = ctx.createOscillator();
  const sub1Gain = ctx.createGain();
  sub1.type = 'sine';
  sub1.frequency.setValueAtTime(98, beat1Time);
  sub1.frequency.exponentialRampToValueAtTime(46, beat1Time + 0.19);
  sub1Gain.gain.setValueAtTime(0.0001, beat1Time);
  sub1Gain.gain.linearRampToValueAtTime(0.55, beat1Time + 0.014);
  sub1Gain.gain.exponentialRampToValueAtTime(0.0001, beat1Time + 0.28);
  sub1.connect(sub1Gain);
  sub1Gain.connect(dryBus);
  sub1.start(beat1Time);
  sub1.stop(beat1Time + 0.32);

  // Beat 2 (t = 0.34s): Deep resonant anchor ("-DUM")
  const beat2Time = now + 0.34;
  const sub2 = ctx.createOscillator();
  const sub2Gain = ctx.createGain();
  sub2.type = 'sine';
  sub2.frequency.setValueAtTime(84, beat2Time);
  sub2.frequency.exponentialRampToValueAtTime(41.2, beat2Time + 0.22); // E1
  sub2Gain.gain.setValueAtTime(0.0001, beat2Time);
  sub2Gain.gain.linearRampToValueAtTime(0.7, beat2Time + 0.018);
  sub2Gain.gain.exponentialRampToValueAtTime(0.0001, beat2Time + 1.85);
  sub2.connect(sub2Gain);
  sub2Gain.connect(dryBus);
  sub2.start(beat2Time);
  sub2.stop(beat2Time + 1.9);

  // Warm analog fifth + ninth pad swell (E2, B2, E3, G#3, B3, F#4)
  const chordFilter = ctx.createBiquadFilter();
  chordFilter.type = 'lowpass';
  chordFilter.Q.setValueAtTime(1.1, beat2Time);
  chordFilter.frequency.setValueAtTime(220, beat2Time);
  chordFilter.frequency.exponentialRampToValueAtTime(2400, beat2Time + 0.55);
  chordFilter.frequency.exponentialRampToValueAtTime(680, beat2Time + 2.2);

  const shaper = ctx.createWaveShaper();
  shaper.curve = createWarmClipCurve();
  shaper.oversample = '2x';

  const chordGain = ctx.createGain();
  chordGain.gain.setValueAtTime(0.0001, beat2Time);
  chordGain.gain.linearRampToValueAtTime(0.24, beat2Time + 0.09);
  chordGain.gain.exponentialRampToValueAtTime(0.0001, beat2Time + 2.35);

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
    voiceGain.gain.setValueAtTime(i < 2 ? 0.24 : 0.12, beat2Time);
    osc.connect(voiceGain);
    voiceGain.connect(chordFilter);
    osc.start(beat2Time);
    osc.stop(beat2Time + 2.45);
  }

  // Phase 3 (t = 2.25s): Silky slow air whoosh as the stage dissolves into the app
  const whooshTime = now + 2.25;
  const noiseLen = Math.floor(ctx.sampleRate * 1.85);
  const noiseBuf = ctx.createBuffer(1, noiseLen, ctx.sampleRate);
  const noiseData = noiseBuf.getChannelData(0);
  for (let i = 0; i < noiseLen; i += 1) {
    noiseData[i] = Math.random() * 2 - 1;
  }

  const noiseSrc = ctx.createBufferSource();
  noiseSrc.buffer = noiseBuf;

  const bandpass = ctx.createBiquadFilter();
  bandpass.type = 'bandpass';
  bandpass.Q.setValueAtTime(1.4, whooshTime);
  bandpass.frequency.setValueAtTime(240, whooshTime);
  bandpass.frequency.exponentialRampToValueAtTime(1450, whooshTime + 0.45);
  bandpass.frequency.exponentialRampToValueAtTime(280, whooshTime + 1.72);

  const whooshGain = ctx.createGain();
  whooshGain.gain.setValueAtTime(0.0001, whooshTime);
  whooshGain.gain.linearRampToValueAtTime(0.14, whooshTime + 0.34);
  whooshGain.gain.exponentialRampToValueAtTime(0.0001, whooshTime + 1.78);

  noiseSrc.connect(bandpass);
  bandpass.connect(whooshGain);
  whooshGain.connect(dryBus);
  noiseSrc.start(whooshTime);
  noiseSrc.stop(whooshTime + 1.82);
}

export function createIntroSoundController(): IntroSoundHandle {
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
    masterOut = ctx.createGain();
    masterOut.gain.setValueAtTime(0.75, ctx.currentTime);
    masterOut.connect(ctx.destination);
    return ctx;
  };

  const triggerPlayIfRunning = (): boolean => {
    if (stopped || hasPlayed || !ctx || !masterOut) return false;
    if (ctx.state !== 'running') return false;
    hasPlayed = true;
    scheduleNetflixStyleSting(ctx, masterOut);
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
          masterOut.gain.cancelScheduledValues(now);
          masterOut.gain.setValueAtTime(masterOut.gain.value, now);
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
