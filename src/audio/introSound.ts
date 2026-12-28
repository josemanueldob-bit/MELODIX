/*
 * SPDX-License-Identifier: GPL-3.0-or-later
 * Copyright (C) 2026 Colaboradores de MeloDix
 */

export const INTRO_SPLASH_DURATION_SEC = 3.6;
export const INTRO_SPLASH_DURATION_MS = INTRO_SPLASH_DURATION_SEC * 1000;

export interface IntroSoundHandle {
  isSuspended: () => boolean;
  hasStarted: () => boolean;
  resumeAndPlay: () => Promise<boolean>;
  releaseAfterTail: () => void;
  stop: () => void;
}

export interface IntroSoundOptions {
  mobile?: boolean;
  onStart?: () => void;
}

// 100 BPM musical grid aligned 1:1 with CSS keyframes (3.60s total = 6 beats)
const BEAT_SEC = 0.6;
const CUE_BREATH_START = 0.0;          // 0.00%
const CUE_PICKUP_TU = BEAT_SEC * 0.5;  // 0.30s (8.33%) — upbeat "tu-"
const CUE_ANCHOR_DUM = BEAT_SEC * 1.0; // 0.60s (16.67%) — Beat 1 "DUM"
const CUE_RING_ECHO = BEAT_SEC * 1.5;  // 0.90s (25.00%) — Beat 1.5 echo
const CUE_SHEEN_BEAT = BEAT_SEC * 2.0; // 1.20s (33.33%) — Beat 2 sheen & chimes
const CUE_PEAK_BEAT = BEAT_SEC * 3.0;  // 1.80s (50.00%) — Beat 3 harmonic peak
const CUE_FADE_BEAT = BEAT_SEC * 4.0;  // 2.40s (66.67%) — Beat 4 dissolve sweep
const CUE_CLOSE_SWEEP_DUR = BEAT_SEC * 2.0; // 1.20s (2.40s -> 3.60s)
const STEP_16TH = BEAT_SEC * 0.25;     // 0.15s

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
  filter.frequency.exponentialRampToValueAtTime(peakHz, startAt + durationSec * 0.38);
  filter.frequency.exponentialRampToValueAtTime(toHz, startAt + durationSec * 0.96);

  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, startAt);
  g.gain.linearRampToValueAtTime(peakGain, startAt + durationSec * 0.3);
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
  // Fundamental + faint octave sparkle using pure sine partials
  const oscMain = ctx.createOscillator();
  const oscOver = ctx.createOscillator();
  oscMain.type = 'sine';
  oscOver.type = 'sine';
  oscMain.frequency.setValueAtTime(freq, startAt);
  oscOver.frequency.setValueAtTime(freq * 2, startAt);

  const mainGain = ctx.createGain();
  mainGain.gain.setValueAtTime(0.0001, startAt);
  mainGain.gain.linearRampToValueAtTime(peakGain, startAt + 0.04);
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
 * Mobile studio sonic logo tuned for small speakers on the exact 100 BPM / 3.60s grid:
 * 0.30s upbeat "tu-" -> 0.60s Eadd9 anchor "DUM" -> 1.20/1.35/1.50s chimes -> 2.40-3.60s silk sweep.
 */
function scheduleMobileStudioSting(ctx: AudioContext, masterOut: GainNode): void {
  const now = ctx.currentTime + 0.015;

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
  reverb.buffer = createStudioReverbBuffer(ctx, 1.35, 0.016, 0.68);
  const wetGain = ctx.createGain();
  wetGain.gain.setValueAtTime(0.28, now);

  const dryBus = ctx.createGain();
  dryBus.gain.setValueAtTime(0.86, now);

  dryBus.connect(warmth);
  dryBus.connect(reverb);
  reverb.connect(wetGain);
  wetGain.connect(warmth);
  warmth.connect(hp);
  hp.connect(lp);
  lp.connect(masterOut);

  // Soft opening breath rising into the pickup & Beat 1
  scheduleStereoAirSweep(ctx, dryBus, now + CUE_BREATH_START, CUE_ANCHOR_DUM, 0.036, 260, 980, 420);

  // Upbeat (0.30s): clean woody pickup ("tu-") synced with emblem lean-in
  const t1 = now + CUE_PICKUP_TU;
  const pick = ctx.createOscillator();
  const pickGain = ctx.createGain();
  pick.type = 'triangle';
  pick.frequency.setValueAtTime(196, t1); // G3
  pick.frequency.exponentialRampToValueAtTime(164.81, t1 + 0.22); // E3
  pickGain.gain.setValueAtTime(0.0001, t1);
  pickGain.gain.linearRampToValueAtTime(0.22, t1 + 0.018);
  pickGain.gain.exponentialRampToValueAtTime(0.0001, t1 + 0.29);
  pick.connect(pickGain);
  pickGain.connect(dryBus);
  pick.start(t1);
  pick.stop(t1 + 0.34);

  // Beat 1 (0.60s): warm Eadd9 anchor ("-DUM") synced to emblem lock + Ring 1
  const t2 = now + CUE_ANCHOR_DUM;
  const chord: Array<{ freq: number; at: number; dur: number; peak: number; wave: OscillatorType; pan: number }> = [
    { freq: 164.81, at: 0, dur: 2.35, peak: 0.25, wave: 'triangle', pan: 0 },      // E3 body
    { freq: 246.94, at: 0, dur: 2.4, peak: 0.16, wave: 'sine', pan: -0.25 },       // B3 fifth
    { freq: 329.63, at: 0.02, dur: 2.45, peak: 0.14, wave: 'sine', pan: 0.25 },    // E4 octave
    { freq: 415.3, at: 0.05, dur: 2.35, peak: 0.095, wave: 'sine', pan: -0.35 },   // G#4 major third
    { freq: 369.99, at: 0.09, dur: 2.35, peak: 0.078, wave: 'sine', pan: 0.35 },   // F#4 ninth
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

  // Beat 2 (1.20s, 1.35s, 1.50s): strict 16th-note rising glass chimes synced with wordmark reveal & Ring 2
  scheduleGlassHarmonic(ctx, dryBus, 659.25, now + CUE_SHEEN_BEAT, 1.85, 0.054, -0.3);                  // E5
  scheduleGlassHarmonic(ctx, dryBus, 739.99, now + CUE_SHEEN_BEAT + STEP_16TH, 1.8, 0.048, 0.3);        // F#5
  scheduleGlassHarmonic(ctx, dryBus, 987.77, now + CUE_SHEEN_BEAT + STEP_16TH * 2, 1.75, 0.042, 0.04);  // B5

  // Beat 3 (1.80s): delicate harmonic peak bloom synced with emblem breath
  scheduleGlassHarmonic(ctx, dryBus, 1318.51, now + CUE_PEAK_BEAT, 1.45, 0.022, 0);                     // E6

  // Beat 4 -> Beat 6 (2.40s -> 3.60s): silk closing sweep synced with dissolve
  scheduleStereoAirSweep(ctx, dryBus, now + CUE_FADE_BEAT, CUE_CLOSE_SWEEP_DUR, 0.055, 320, 1450, 320);
}

/**
 * Desktop / full-range studio sonic logo on the exact 100 BPM / 3.60s musical grid:
 * 0.00s breath -> 0.30s pickup "tu-" -> 0.60s sub anchor "DUM" + Eadd9 pad ->
 * 0.90s pulse echo -> 1.20-1.65s 16th-note sheen arpeggio -> 1.80s peak bloom ->
 * 2.40-3.60s stereo dissolve sweep + natural hall reverb tail.
 */
function scheduleDesktopStudioSting(ctx: AudioContext, masterOut: GainNode): void {
  const now = ctx.currentTime + 0.015;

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
  convolver.buffer = createStudioReverbBuffer(ctx, 2.0, 0.024, 0.62);
  const wetGain = ctx.createGain();
  wetGain.gain.setValueAtTime(0.36, now);
  convolver.connect(wetGain);
  wetGain.connect(dcCut);

  const dryBus = ctx.createGain();
  dryBus.gain.setValueAtTime(0.84, now);
  dryBus.connect(dcCut);
  dryBus.connect(convolver);

  // Beat 0 -> Beat 1 (0.00s -> 0.60s): soft opening breath as M outline draws in
  scheduleStereoAirSweep(ctx, dryBus, now + CUE_BREATH_START, CUE_ANCHOR_DUM, 0.055, 190, 920, 360);

  // Upbeat (0.30s): tight cinema sub-pickup ("tu-") exactly half a beat before Beat 1
  const beatPickup = now + CUE_PICKUP_TU;
  const sub1 = ctx.createOscillator();
  const sub1Harm = ctx.createOscillator();
  const sub1Gain = ctx.createGain();
  sub1.type = 'sine';
  sub1Harm.type = 'triangle';
  sub1.frequency.setValueAtTime(102, beatPickup);
  sub1.frequency.exponentialRampToValueAtTime(49, beatPickup + 0.18);
  sub1Harm.frequency.setValueAtTime(204, beatPickup);
  sub1Harm.frequency.exponentialRampToValueAtTime(98, beatPickup + 0.16);

  const sub1HarmGain = ctx.createGain();
  sub1HarmGain.gain.setValueAtTime(0.16, beatPickup);

  sub1Gain.gain.setValueAtTime(0.0001, beatPickup);
  sub1Gain.gain.linearRampToValueAtTime(0.44, beatPickup + 0.014);
  sub1Gain.gain.exponentialRampToValueAtTime(0.0001, beatPickup + 0.28);

  sub1.connect(sub1Gain);
  sub1Harm.connect(sub1HarmGain);
  sub1HarmGain.connect(sub1Gain);
  sub1Gain.connect(dryBus);
  sub1.start(beatPickup);
  sub1Harm.start(beatPickup);
  sub1.stop(beatPickup + 0.32);
  sub1Harm.stop(beatPickup + 0.3);

  // Beat 1 (0.60s): deep resonant anchor ("-DUM", E1 + subtle E2 warmth) synced with M lock + Ring 1
  const beat1 = now + CUE_ANCHOR_DUM;
  const sub2 = ctx.createOscillator();
  const sub2Body = ctx.createOscillator();
  const sub2Gain = ctx.createGain();
  const sub2BodyGain = ctx.createGain();
  sub2.type = 'sine';
  sub2Body.type = 'triangle';
  sub2.frequency.setValueAtTime(86, beat1);
  sub2.frequency.exponentialRampToValueAtTime(41.2, beat1 + 0.22); // E1
  sub2Body.frequency.setValueAtTime(164.81, beat1);
  sub2Body.frequency.exponentialRampToValueAtTime(82.41, beat1 + 0.24); // E2

  sub2BodyGain.gain.setValueAtTime(0.22, beat1);

  sub2Gain.gain.setValueAtTime(0.0001, beat1);
  sub2Gain.gain.linearRampToValueAtTime(0.56, beat1 + 0.018);
  sub2Gain.gain.exponentialRampToValueAtTime(0.0001, beat1 + 2.3);

  sub2.connect(sub2Gain);
  sub2Body.connect(sub2BodyGain);
  sub2BodyGain.connect(sub2Gain);
  sub2Gain.connect(dryBus);
  sub2.start(beat1);
  sub2Body.start(beat1);
  sub2.stop(beat1 + 2.38);
  sub2Body.stop(beat1 + 2.36);

  // Beat 1.5 (0.90s): subtle low-mid echo pulse synced with Pulse Ring 2
  const beatEcho = now + CUE_RING_ECHO;
  const echoOsc = ctx.createOscillator();
  const echoGain = ctx.createGain();
  echoOsc.type = 'sine';
  echoOsc.frequency.setValueAtTime(123.47, beatEcho); // B2 fifth echo
  echoGain.gain.setValueAtTime(0.0001, beatEcho);
  echoGain.gain.linearRampToValueAtTime(0.095, beatEcho + 0.03);
  echoGain.gain.exponentialRampToValueAtTime(0.0001, beatEcho + 0.9);
  echoOsc.connect(echoGain);
  echoGain.connect(dryBus);
  echoOsc.start(beatEcho);
  echoOsc.stop(beatEcho + 0.95);

  // Wide stereo analog Eadd9 pad swell (peaks cleanly into Beat 3 = 1.80s)
  const chordFilter = ctx.createBiquadFilter();
  chordFilter.type = 'lowpass';
  chordFilter.Q.setValueAtTime(1.15, beat1);
  chordFilter.frequency.setValueAtTime(210, beat1);
  chordFilter.frequency.exponentialRampToValueAtTime(2750, now + CUE_PEAK_BEAT);
  chordFilter.frequency.exponentialRampToValueAtTime(540, now + CUE_FADE_BEAT + CUE_CLOSE_SWEEP_DUR);

  const shaper = ctx.createWaveShaper();
  shaper.curve = createWarmSaturationCurve(2.2);
  shaper.oversample = '2x';

  const chordGain = ctx.createGain();
  chordGain.gain.setValueAtTime(0.0001, beat1);
  chordGain.gain.linearRampToValueAtTime(0.22, beat1 + 0.12);
  chordGain.gain.linearRampToValueAtTime(0.2, now + CUE_PEAK_BEAT);
  chordGain.gain.exponentialRampToValueAtTime(0.0001, now + CUE_FADE_BEAT + CUE_CLOSE_SWEEP_DUR + 0.15);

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

  const padEnd = now + CUE_FADE_BEAT + CUE_CLOSE_SWEEP_DUR + 0.22;
  for (const v of voices) {
    const osc = ctx.createOscillator();
    osc.type = v.wave;
    osc.frequency.setValueAtTime(v.freq, beat1);
    osc.detune.setValueAtTime(v.detune, beat1);
    const vg = ctx.createGain();
    vg.gain.setValueAtTime(v.gain, beat1);
    osc.connect(vg);
    connectPanned(ctx, vg, chordFilter, v.pan);
    osc.start(beat1);
    osc.stop(padEnd);
  }

  // Beat 2 (1.20s -> 1.65s): strict 16th-note crystalline arpeggio synced with specular sheen crossing the M
  scheduleGlassHarmonic(ctx, dryBus, 493.88, now + CUE_SHEEN_BEAT, 1.95, 0.056, -0.4);                 // B4
  scheduleGlassHarmonic(ctx, dryBus, 659.25, now + CUE_SHEEN_BEAT + STEP_16TH, 1.9, 0.06, 0.35);         // E5
  scheduleGlassHarmonic(ctx, dryBus, 739.99, now + CUE_SHEEN_BEAT + STEP_16TH * 2, 1.85, 0.05, -0.2);    // F#5
  scheduleGlassHarmonic(ctx, dryBus, 987.77, now + CUE_SHEEN_BEAT + STEP_16TH * 3, 1.75, 0.04, 0.45);    // B5

  // Beat 3 (1.80s): delicate harmonic air bell at full bloom peak
  scheduleGlassHarmonic(ctx, dryBus, 1318.51, now + CUE_PEAK_BEAT, 1.6, 0.024, 0);                       // E6

  // Beat 4 -> Beat 6 (2.40s -> 3.60s): closing silky stereo sweep synced with full dissolve into app
  scheduleStereoAirSweep(ctx, dryBus, now + CUE_FADE_BEAT, CUE_CLOSE_SWEEP_DUR, 0.095, 250, 1480, 280);
}

export function createIntroSoundController(options: IntroSoundOptions = {}): IntroSoundHandle {
  const isMobile = Boolean(options.mobile);
  let ctx: AudioContext | null = null;
  let masterOut: GainNode | null = null;
  let hasPlayed = false;
  let stopped = false;
  let released = false;

  const ensureContext = () => {
    if (stopped || released) return null;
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
    if (stopped || released || hasPlayed || !ctx || !masterOut) return false;
    if (ctx.state !== 'running') return false;
    hasPlayed = true;
    if (isMobile) {
      scheduleMobileStudioSting(ctx, masterOut);
    } else {
      scheduleDesktopStudioSting(ctx, masterOut);
    }
    options.onStart?.();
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
    hasStarted: () => hasPlayed,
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
    releaseAfterTail: () => {
      if (stopped || released) return;
      released = true;
      const ref = ctx;
      ctx = null;
      masterOut = null;
      if (!ref) return;
      const tailMs = hasPlayed ? (isMobile ? 1400 : 2100) : 100;
      window.setTimeout(() => {
        void ref.close().catch(() => {});
      }, tailMs);
    },
    stop: () => {
      if (stopped || released) return;
      stopped = true;
      const ref = ctx;
      const gainNode = masterOut;
      ctx = null;
      masterOut = null;
      if (!ref) return;
      if (gainNode) {
        try {
          const now = ref.currentTime;
          const param = gainNode.gain as AudioParam & { cancelAndHoldAtTime?: (t: number) => void };
          if (typeof param.cancelAndHoldAtTime === 'function') {
            param.cancelAndHoldAtTime(now);
          } else {
            const safeCurrent = Math.max(0.0001, Math.min(1, param.value));
            param.cancelScheduledValues(now);
            param.setValueAtTime(safeCurrent, now);
          }
          param.linearRampToValueAtTime(0.0001, now + 0.28);
          window.setTimeout(() => {
            void ref.close().catch(() => {});
          }, 340);
          return;
        } catch {
          // Fall through to direct close
        }
      }
      void ref.close().catch(() => {});
    },
  };
}
