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

/**
 * Generates a damped stereo scoring-stage impulse response with a short
 * predelay so the tail feels spacious and warm without metallic fizz.
 */
function createStudioReverbBuffer(
  ctx: AudioContext,
  durationSec = 2.0,
  predelaySec = 0.022,
  damping = 0.62,
): AudioBuffer {
  const rate = ctx.sampleRate;
  const predelaySamples = Math.floor(rate * predelaySec);
  const length = Math.floor(rate * durationSec);
  const impulse = ctx.createBuffer(2, length, rate);

  for (let ch = 0; ch < 2; ch += 1) {
    const data = impulse.getChannelData(ch);
    let lp = 0;
    let b0 = 0;
    let b1 = 0;
    for (let i = predelaySamples; i < length; i += 1) {
      const progress = (i - predelaySamples) / Math.max(1, length - predelaySamples);
      const white = Math.random() * 2 - 1;
      // Soft pink + low-pass damping for a silky hall decay
      b0 = 0.992 * b0 + white * 0.042;
      b1 = 0.965 * b1 + white * 0.056;
      const mixed = b0 + b1;
      lp = lp * damping + mixed * (1 - damping);
      const earlyFade = Math.min(1, (i - predelaySamples) / (rate * 0.018));
      const env = earlyFade * Math.pow(1 - progress, 2.7);
      data[i] = lp * 0.42 * env;
    }
  }
  return impulse;
}

/**
 * Gentle analog-style soft saturation curve that adds warm even harmonics
 * without harsh clipping on small laptop or phone speakers.
 */
function createWarmSaturationCurve(drive = 2.4): Float32Array<ArrayBuffer> {
  const n = 512;
  const buffer = new ArrayBuffer(n * 4);
  const curve = new Float32Array(buffer);
  const norm = Math.tanh(drive);
  for (let i = 0; i < n; i += 1) {
    const x = (i * 2) / n - 1;
    curve[i] = Math.tanh(x * drive) / norm;
  }
  return curve;
}

function connectPanned(
  ctx: AudioContext,
  node: AudioNode,
  destination: AudioNode,
  pan: number,
): void {
  if (typeof ctx.createStereoPanner === 'function') {
    const panner = ctx.createStereoPanner();
    panner.pan.setValueAtTime(Math.max(-1, Math.min(1, pan)), ctx.currentTime);
    node.connect(panner);
    panner.connect(destination);
  } else {
    node.connect(destination);
  }
}

function scheduleStereoAirSweep(
  ctx: AudioContext,
  destination: AudioNode,
  startAt: number,
  durationSec: number,
  peakGain: number,
  fromHz: number,
  peakHz: number,
  toHz: number,
): void {
  const noiseLen = Math.floor(ctx.sampleRate * durationSec);
  const noiseBuf = ctx.createBuffer(2, noiseLen, ctx.sampleRate);

  for (let ch = 0; ch < 2; ch += 1) {
    const data = noiseBuf.getChannelData(ch);
    let prev = 0;
    for (let i = 0; i < noiseLen; i += 1) {
      const white = Math.random() * 2 - 1;
      // Smooth brown-tinted air texture so sweeps never sound like static hiss
      prev = prev * 0.72 + white * 0.28;
      data[i] = prev;
    }
  }

  const src = ctx.createBufferSource();
  src.buffer = noiseBuf;

  const filter = ctx.createBiquadFilter();
  filter.type = 'bandpass';
  filter.Q.setValueAtTime(1.05, startAt);
  filter.frequency.setValueAtTime(fromHz, startAt);
  filter.frequency.exponentialRampToValueAtTime(peakHz, startAt + durationSec * 0.36);
  filter.frequency.exponentialRampToValueAtTime(toHz, startAt + durationSec * 0.96);

  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, startAt);
  g.gain.linearRampToValueAtTime(peakGain, startAt + durationSec * 0.28);
  g.gain.exponentialRampToValueAtTime(0.0001, startAt + durationSec * 0.98);

  src.connect(filter);
  filter.connect(g);
  g.connect(destination);
  src.start(startAt);
  src.stop(startAt + durationSec + 0.04);
}

function scheduleGlassHarmonic(
  ctx: AudioContext,
  destination: AudioNode,
  freq: number,
  startAt: number,
  durationSec: number,
  peakGain: number,
  pan: number,
): void {
  // Fundamental + faint fifth/octave sparkle using pure sine partials
  const oscMain = ctx.createOscillator();
  const oscOver = ctx.createOscillator();
  oscMain.type = 'sine';
  oscOver.type = 'sine';
  oscMain.frequency.setValueAtTime(freq, startAt);
  oscOver.frequency.setValueAtTime(freq * 2, startAt);

  const mainGain = ctx.createGain();
  mainGain.gain.setValueAtTime(0.0001, startAt);
  mainGain.gain.linearRampToValueAtTime(peakGain, startAt + 0.045);
  mainGain.gain.exponentialRampToValueAtTime(0.0001, startAt + durationSec);

  const overGain = ctx.createGain();
  overGain.gain.setValueAtTime(0.0001, startAt);
  overGain.gain.linearRampToValueAtTime(peakGain * 0.24, startAt + 0.025);
  overGain.gain.exponentialRampToValueAtTime(0.0001, startAt + durationSec * 0.62);

  oscMain.connect(mainGain);
  oscOver.connect(overGain);
  connectPanned(ctx, mainGain, destination, pan);
  connectPanned(ctx, overGain, destination, -pan * 0.65);

  oscMain.start(startAt);
  oscOver.start(startAt);
  oscMain.stop(startAt + durationSec + 0.06);
  oscOver.stop(startAt + durationSec * 0.66 + 0.06);
}

/**
 * Mobile studio sonic logo tuned for small speakers:
 * removes sub-bass rattle, adds upper bass harmonics so the "tu-DUM" reads
 * cleanly on phones, and tops with a warm stereo glass shimmer.
 */
function scheduleMobileStudioSting(ctx: AudioContext, masterOut: GainNode): void {
  const now = ctx.currentTime;

  const hp = ctx.createBiquadFilter();
  hp.type = 'highpass';
  hp.frequency.setValueAtTime(135, now);
  hp.Q.setValueAtTime(0.7, now);

  const lp = ctx.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.setValueAtTime(3800, now);
  lp.Q.setValueAtTime(0.65, now);

  const warmth = ctx.createWaveShaper();
  warmth.curve = createWarmSaturationCurve(1.65);

  const reverb = ctx.createConvolver();
  reverb.buffer = createStudioReverbBuffer(ctx, 1.25, 0.016, 0.68);
  const wetGain = ctx.createGain();
  wetGain.gain.setValueAtTime(0.26, now);

  const dryBus = ctx.createGain();
  dryBus.gain.setValueAtTime(0.86, now);

  dryBus.connect(warmth);
  dryBus.connect(reverb);
  reverb.connect(wetGain);
  wetGain.connect(warmth);
  warmth.connect(hp);
  hp.connect(lp);
  lp.connect(masterOut);

  // Beat 1: clean woody pickup ("tu-") synced with SVG outline start
  const t1 = now + 0.06;
  const pick = ctx.createOscillator();
  const pickGain = ctx.createGain();
  pick.type = 'triangle';
  pick.frequency.setValueAtTime(196, t1); // G3
  pick.frequency.exponentialRampToValueAtTime(164.81, t1 + 0.16); // E3
  pickGain.gain.setValueAtTime(0.0001, t1);
  pickGain.gain.linearRampToValueAtTime(0.22, t1 + 0.018);
  pickGain.gain.exponentialRampToValueAtTime(0.0001, t1 + 0.34);
  pick.connect(pickGain);
  pickGain.connect(dryBus);
  pick.start(t1);
  pick.stop(t1 + 0.38);

  // Beat 2: warm E-major-9 anchor ("-DUM") with audible second harmonic
  const t2 = now + 0.32;
  const chord: Array<{ freq: number; at: number; dur: number; peak: number; wave: OscillatorType; pan: number }> = [
    { freq: 164.81, at: 0, dur: 1.85, peak: 0.24, wave: 'triangle', pan: 0 },      // E3 body
    { freq: 246.94, at: 0, dur: 1.9, peak: 0.16, wave: 'sine', pan: -0.25 },       // B3 fifth
    { freq: 329.63, at: 0.02, dur: 1.95, peak: 0.14, wave: 'sine', pan: 0.25 },    // E4 octave
    { freq: 415.3, at: 0.06, dur: 1.85, peak: 0.095, wave: 'sine', pan: -0.35 },   // G#4 major third
    { freq: 369.99, at: 0.11, dur: 1.85, peak: 0.075, wave: 'sine', pan: 0.35 },   // F#4 ninth
  ];

  for (const n of chord) {
    const start = t2 + n.at;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = n.wave;
    osc.frequency.setValueAtTime(n.freq, start);
    g.gain.setValueAtTime(0.0001, start);
    g.gain.linearRampToValueAtTime(n.peak, start + 0.055);
    g.gain.exponentialRampToValueAtTime(0.0001, start + n.dur);
    osc.connect(g);
    connectPanned(ctx, g, dryBus, n.pan);
    osc.start(start);
    osc.stop(start + n.dur + 0.06);
  }

  // Light-beam glass shimmer synced to the M sheen sweep (~0.68s)
  scheduleGlassHarmonic(ctx, dryBus, 659.25, now + 0.66, 1.55, 0.055, -0.3);  // E5
  scheduleGlassHarmonic(ctx, dryBus, 739.99, now + 0.78, 1.5, 0.048, 0.3);    // F#5
  scheduleGlassHarmonic(ctx, dryBus, 987.77, now + 0.9, 1.45, 0.04, 0.05);    // B5

  // Gentle closing silk sweep fading into app reveal
  scheduleStereoAirSweep(ctx, dryBus, now + 1.58, 1.15, 0.055, 320, 1450, 340);
}

/**
 * Desktop / full-range studio sonic logo synced to the 2.85s M emblem entrance:
 * punchy two-beat sub impact, wide stereo analog Eadd9 pad swell, delicate
 * sheen harmonics, scoring-stage reverb, and silky stereo transition sweep.
 */
function scheduleDesktopStudioSting(ctx: AudioContext, masterOut: GainNode): void {
  const now = ctx.currentTime;

  // Clean low-cut to remove inaudible DC rumble
  const dcCut = ctx.createBiquadFilter();
  dcCut.type = 'highpass';
  dcCut.frequency.setValueAtTime(32, now);
  dcCut.Q.setValueAtTime(0.7, now);

  // Subtle presence polish so the emblem sparkles without harshness
  const airShelf = ctx.createBiquadFilter();
  airShelf.type = 'highshelf';
  airShelf.frequency.setValueAtTime(4200, now);
  airShelf.gain.setValueAtTime(2.2, now);

  dcCut.connect(airShelf);
  airShelf.connect(masterOut);

  const convolver = ctx.createConvolver();
  convolver.buffer = createStudioReverbBuffer(ctx, 2.05, 0.024, 0.62);
  const wetGain = ctx.createGain();
  wetGain.gain.setValueAtTime(0.36, now);
  convolver.connect(wetGain);
  wetGain.connect(dcCut);

  const dryBus = ctx.createGain();
  dryBus.gain.setValueAtTime(0.84, now);
  dryBus.connect(dcCut);
  dryBus.connect(convolver);

  // Soft opening breath as the M vector stroke starts drawing
  scheduleStereoAirSweep(ctx, dryBus, now + 0.02, 0.56, 0.055, 190, 920, 360);

  // Beat 1 (t = 0.06s): Tight cinema sub-pickup ("tu-")
  const beat1 = now + 0.06;
  const sub1 = ctx.createOscillator();
  const sub1Harm = ctx.createOscillator();
  const sub1Gain = ctx.createGain();
  sub1.type = 'sine';
  sub1Harm.type = 'triangle';
  sub1.frequency.setValueAtTime(102, beat1);
  sub1.frequency.exponentialRampToValueAtTime(49, beat1 + 0.16);
  sub1Harm.frequency.setValueAtTime(204, beat1);
  sub1Harm.frequency.exponentialRampToValueAtTime(98, beat1 + 0.14);

  const sub1HarmGain = ctx.createGain();
  sub1HarmGain.gain.setValueAtTime(0.16, beat1);

  sub1Gain.gain.setValueAtTime(0.0001, beat1);
  sub1Gain.gain.linearRampToValueAtTime(0.44, beat1 + 0.012);
  sub1Gain.gain.exponentialRampToValueAtTime(0.0001, beat1 + 0.28);

  sub1.connect(sub1Gain);
  sub1Harm.connect(sub1HarmGain);
  sub1HarmGain.connect(sub1Gain);
  sub1Gain.connect(dryBus);
  sub1.start(beat1);
  sub1Harm.start(beat1);
  sub1.stop(beat1 + 0.32);
  sub1Harm.stop(beat1 + 0.3);

  // Beat 2 (t = 0.33s): Deep resonant anchor ("-DUM", E1 + subtle E2 warmth)
  const beat2 = now + 0.33;
  const sub2 = ctx.createOscillator();
  const sub2Body = ctx.createOscillator();
  const sub2Gain = ctx.createGain();
  const sub2BodyGain = ctx.createGain();
  sub2.type = 'sine';
  sub2Body.type = 'triangle';
  sub2.frequency.setValueAtTime(86, beat2);
  sub2.frequency.exponentialRampToValueAtTime(41.2, beat2 + 0.2); // E1
  sub2Body.frequency.setValueAtTime(164.81, beat2);
  sub2Body.frequency.exponentialRampToValueAtTime(82.41, beat2 + 0.22); // E2

  sub2BodyGain.gain.setValueAtTime(0.22, beat2);

  sub2Gain.gain.setValueAtTime(0.0001, beat2);
  sub2Gain.gain.linearRampToValueAtTime(0.56, beat2 + 0.016);
  sub2Gain.gain.exponentialRampToValueAtTime(0.0001, beat2 + 1.85);

  sub2.connect(sub2Gain);
  sub2Body.connect(sub2BodyGain);
  sub2BodyGain.connect(sub2Gain);
  sub2Gain.connect(dryBus);
  sub2.start(beat2);
  sub2Body.start(beat2);
  sub2.stop(beat2 + 1.92);
  sub2Body.stop(beat2 + 1.9);

  // Wide stereo analog Eadd9 pad swell (E2, B2, E3, G#3, B3, F#4)
  const chordFilter = ctx.createBiquadFilter();
  chordFilter.type = 'lowpass';
  chordFilter.Q.setValueAtTime(1.15, beat2);
  chordFilter.frequency.setValueAtTime(210, beat2);
  chordFilter.frequency.exponentialRampToValueAtTime(2650, beat2 + 0.52);
  chordFilter.frequency.exponentialRampToValueAtTime(620, beat2 + 2.15);

  const shaper = ctx.createWaveShaper();
  shaper.curve = createWarmSaturationCurve(2.2);
  shaper.oversample = '2x';

  const chordGain = ctx.createGain();
  chordGain.gain.setValueAtTime(0.0001, beat2);
  chordGain.gain.linearRampToValueAtTime(0.22, beat2 + 0.09);
  chordGain.gain.exponentialRampToValueAtTime(0.0001, beat2 + 2.28);

  chordFilter.connect(shaper);
  shaper.connect(chordGain);
  chordGain.connect(dryBus);

  const voices: Array<{ freq: number; wave: OscillatorType; gain: number; detune: number; pan: number }> = [
    { freq: 82.41, wave: 'triangle', gain: 0.24, detune: -3, pan: -0.15 },   // E2
    { freq: 123.47, wave: 'triangle', gain: 0.21, detune: 3, pan: 0.15 },    // B2
    { freq: 164.81, wave: 'sawtooth', gain: 0.095, detune: -5, pan: -0.45 }, // E3
    { freq: 207.65, wave: 'sawtooth', gain: 0.085, detune: 6, pan: 0.48 },   // G#3
    { freq: 246.94, wave: 'sawtooth', gain: 0.08, detune: -4, pan: -0.62 },  // B3
    { freq: 369.99, wave: 'sawtooth', gain: 0.072, detune: 5, pan: 0.62 },   // F#4
  ];

  for (const v of voices) {
    const osc = ctx.createOscillator();
    osc.type = v.wave;
    osc.frequency.setValueAtTime(v.freq, beat2);
    osc.detune.setValueAtTime(v.detune, beat2);
    const vg = ctx.createGain();
    vg.gain.setValueAtTime(v.gain, beat2);
    osc.connect(vg);
    connectPanned(ctx, vg, chordFilter, v.pan);
    osc.start(beat2);
    osc.stop(beat2 + 2.34);
  }

  // Crystalline harmonic shimmer synced to the specular sheen crossing the M (~0.68s)
  scheduleGlassHarmonic(ctx, dryBus, 493.88, now + 0.64, 1.75, 0.055, -0.4); // B4
  scheduleGlassHarmonic(ctx, dryBus, 659.25, now + 0.74, 1.7, 0.06, 0.35);   // E5
  scheduleGlassHarmonic(ctx, dryBus, 739.99, now + 0.86, 1.65, 0.048, -0.2); // F#5
  scheduleGlassHarmonic(ctx, dryBus, 987.77, now + 0.98, 1.55, 0.036, 0.45); // B5

  // Closing silky stereo sweep synced with the 2.85s dissolve into the app
  scheduleStereoAirSweep(ctx, dryBus, now + 1.58, 1.24, 0.095, 250, 1480, 290);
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

    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.setValueAtTime(isMobile ? -6.5 : -9.5, ctx.currentTime);
    limiter.knee.setValueAtTime(16, ctx.currentTime);
    limiter.ratio.setValueAtTime(isMobile ? 3.2 : 4.5, ctx.currentTime);
    limiter.attack.setValueAtTime(0.006, ctx.currentTime);
    limiter.release.setValueAtTime(0.16, ctx.currentTime);
    limiter.connect(ctx.destination);

    masterOut = ctx.createGain();
    masterOut.gain.setValueAtTime(0.0001, ctx.currentTime);
    masterOut.gain.linearRampToValueAtTime(isMobile ? 0.54 : 0.68, ctx.currentTime + 0.025);
    masterOut.connect(limiter);
    return ctx;
  };

  const triggerPlayIfRunning = (): boolean => {
    if (stopped || hasPlayed || !ctx || !masterOut) return false;
    if (ctx.state !== 'running') return false;
    hasPlayed = true;
    if (isMobile) {
      scheduleMobileStudioSting(ctx, masterOut);
    } else {
      scheduleDesktopStudioSting(ctx, masterOut);
    }
    return true;
  };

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
