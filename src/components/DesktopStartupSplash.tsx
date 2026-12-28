/*
 * SPDX-License-Identifier: GPL-3.0-or-later
 * Copyright (C) 2026 Colaboradores de MeloDix
 */

import { useCallback, useEffect, useRef, useState, type AnimationEvent, type CSSProperties } from 'react';
import { ArrowRight, Volume2 } from 'lucide-react';
import {
  createIntroSoundController,
  INTRO_SPLASH_DURATION_MS,
  INTRO_SPLASH_DURATION_SEC,
  type IntroSoundHandle,
} from '../audio/introSound';
import { isCapacitorNative, isSmartTvDevice } from '../services/platform';

interface DesktopStartupSplashProps {
  reducedMotion?: boolean;
  isReady?: boolean;
}

const SPECTRUM_BARS = [
  { delay: '0ms', height: '42%', opacity: 0.32 },
  { delay: '150ms', height: '64%', opacity: 0.48 },
  { delay: '300ms', height: '86%', opacity: 0.65 },
  { delay: '150ms', height: '100%', opacity: 0.8 },
  { delay: '0ms', height: '78%', opacity: 0.6 },
  { delay: '150ms', height: '100%', opacity: 0.8 },
  { delay: '300ms', height: '86%', opacity: 0.65 },
  { delay: '150ms', height: '64%', opacity: 0.48 },
  { delay: '0ms', height: '42%', opacity: 0.32 },
];

export function DesktopStartupSplash({
  reducedMotion = false,
  isReady = false,
}: DesktopStartupSplashProps) {
  const isTv = typeof window !== 'undefined' && isSmartTvDevice();
  const isMobileOrNative =
    typeof window !== 'undefined' && !isTv && (isCapacitorNative() || window.innerWidth < 1024);
  const [mounted, setMounted] = useState(true);
  const [manualExiting, setManualExiting] = useState(false);
  const [audioHintVisible, setAudioHintVisible] = useState(false);
  const [animReady, setAnimReady] = useState(() => reducedMotion);
  const exitStartedRef = useRef(false);
  const naturalExitRef = useRef(false);
  const animStartedRef = useRef(reducedMotion);
  const soundRef = useRef<IntroSoundHandle | null>(null);
  const fallbackEndTimerRef = useRef<number | null>(null);
  const unmountTimerRef = useRef<number | null>(null);

  const completeNaturalExit = useCallback(() => {
    if (exitStartedRef.current) return;
    exitStartedRef.current = true;
    naturalExitRef.current = true;
    if (fallbackEndTimerRef.current !== null) {
      window.clearTimeout(fallbackEndTimerRef.current);
      fallbackEndTimerRef.current = null;
    }
    // Keep AudioContext alive briefly so the hall reverb tail fades naturally into silence
    soundRef.current?.releaseAfterTail();
    setMounted(false);
  }, []);

  const skipIntro = useCallback(() => {
    if (exitStartedRef.current) return;
    exitStartedRef.current = true;
    if (fallbackEndTimerRef.current !== null) {
      window.clearTimeout(fallbackEndTimerRef.current);
      fallbackEndTimerRef.current = null;
    }
    setManualExiting(true);
    soundRef.current?.stop();
    unmountTimerRef.current = window.setTimeout(() => {
      setMounted(false);
    }, 340);
  }, []);

  const unlockAudio = useCallback(() => {
    const controller = soundRef.current;
    if (!controller) return;
    void controller.resumeAndPlay().then((played) => {
      if (played) {
        setAudioHintVisible(false);
      }
    });
  }, []);

  const handleContainerAnimationEnd = useCallback(
    (e: AnimationEvent<HTMLDivElement>) => {
      if (e.target !== e.currentTarget) return;
      if (e.animationName === 'splashContainerFade' || e.animationName === 'mobileSplashContainer') {
        completeNaturalExit();
      }
    },
    [completeNaturalExit],
  );

  useEffect(() => {
    if (!mounted) return;
    let raf1: number | null = null;
    let raf2: number | null = null;
    let audioGraceTimer: number | null = null;
    let hintTimer: number | null = null;
    let activeController: IntroSoundHandle | null = null;
    let cancelled = false;

    const beginVisualTimeline = () => {
      if (cancelled || animStartedRef.current) return;
      animStartedRef.current = true;
      if (audioGraceTimer !== null) {
        window.clearTimeout(audioGraceTimer);
        audioGraceTimer = null;
      }
      setAnimReady(true);
      // Generous safety net so animationend always wins under normal rendering
      fallbackEndTimerRef.current = window.setTimeout(() => {
        completeNaturalExit();
      }, INTRO_SPLASH_DURATION_MS + 380);
    };

    const startIntroSequence = () => {
      if (cancelled) return;
      if (reducedMotion) {
        animStartedRef.current = true;
        setAnimReady(true);
        fallbackEndTimerRef.current = window.setTimeout(() => {
          completeNaturalExit();
        }, 420);
        return;
      }

      const controller = createIntroSoundController({
        mobile: isMobileOrNative,
        onStart: () => {
          if (cancelled || animStartedRef.current) return;
          // Lock the CSS keyframe timeline to the exact frame audio begins
          beginVisualTimeline();
        },
      });
      activeController = controller;
      soundRef.current = controller;

      // If autoplay was allowed synchronously, beginVisualTimeline already fired via onStart.
      // Otherwise wait up to 140ms for AudioContext.resume() before starting visuals regardless.
      if (!animStartedRef.current) {
        audioGraceTimer = window.setTimeout(() => {
          beginVisualTimeline();
        }, 140);
      }

      hintTimer = window.setTimeout(() => {
        if (!cancelled && controller.isSuspended()) {
          setAudioHintVisible(true);
        }
      }, 220);
    };

    if (!reducedMotion) {
      // Wait for first painted frame so visual, timer, and audio start cleanly in lockstep
      raf1 = window.requestAnimationFrame(() => {
        raf2 = window.requestAnimationFrame(startIntroSequence);
      });
    } else {
      startIntroSequence();
    }

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' || e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        skipIntro();
      }
    };
    window.addEventListener('keydown', onKeyDown);

    return () => {
      cancelled = true;
      if (raf1 !== null) window.cancelAnimationFrame(raf1);
      if (raf2 !== null) window.cancelAnimationFrame(raf2);
      if (audioGraceTimer !== null) window.clearTimeout(audioGraceTimer);
      if (hintTimer !== null) window.clearTimeout(hintTimer);
      if (fallbackEndTimerRef.current !== null) {
        window.clearTimeout(fallbackEndTimerRef.current);
        fallbackEndTimerRef.current = null;
      }
      if (unmountTimerRef.current !== null) {
        window.clearTimeout(unmountTimerRef.current);
        unmountTimerRef.current = null;
      }
      window.removeEventListener('keydown', onKeyDown);
      if (!naturalExitRef.current) {
        activeController?.stop();
      }
      soundRef.current = null;
    };
  }, [mounted, reducedMotion, isMobileOrNative, completeNaturalExit, skipIntro]);

  // Only expedite exit in reduced-motion mode; full entrance animation always plays completely
  useEffect(() => {
    if (!mounted || !reducedMotion || !isReady || exitStartedRef.current) return;
    const timer = window.setTimeout(() => {
      completeNaturalExit();
    }, 180);
    return () => window.clearTimeout(timer);
  }, [mounted, reducedMotion, isReady, completeNaturalExit]);

  if (!mounted) return null;

  const splashDuration = `${INTRO_SPLASH_DURATION_SEC}s`;
  const useMobileSplash = isMobileOrNative && !reducedMotion;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Entrada de MeloDix"
      onPointerDown={unlockAudio}
      onAnimationEnd={handleContainerAnimationEnd}
      style={{ '--splash-duration': splashDuration, contain: 'layout style paint' } as CSSProperties}
      className={`fixed inset-0 z-[200] flex items-center justify-center overflow-hidden bg-[#05020B] select-none ${
        manualExiting
          ? 'opacity-0 pointer-events-none transition-opacity duration-300 ease-out'
          : reducedMotion
            ? 'opacity-100'
            : animReady
              ? useMobileSplash
                ? 'mobile-splash-container'
                : 'splash-container-anim'
              : 'opacity-100'
      }`}
    >
      {/* Subtle radial studio depth vignette */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            'radial-gradient(circle at 50% 48%, rgba(88, 28, 135, 0.22) 0%, rgba(17, 8, 34, 0.65) 45%, #040209 100%)',
        }}
      />

      {/* Acoustic pulse rings + studio horizon hairline */}
      {!reducedMotion && useMobileSplash && animReady && (
        <>
          <div
            aria-hidden="true"
            className="pointer-events-none absolute h-48 w-48 rounded-full border border-[#C084FC]/45 mobile-splash-ring"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute h-48 w-48 rounded-full border border-[#A855F7]/30 mobile-splash-ring-echo"
          />
        </>
      )}
      {!reducedMotion && !useMobileSplash && animReady && (
        <>
          <div
            aria-hidden="true"
            className="pointer-events-none absolute h-56 w-56 sm:h-72 sm:w-72 rounded-full border border-[#C084FC]/35 splash-pulse-ring-1"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute h-56 w-56 sm:h-72 sm:w-72 rounded-full border border-[#9333EA]/30 splash-pulse-ring-2"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute h-[1px] w-[min(76vw,540px)] bg-gradient-to-r from-transparent via-[#E9D5FF]/45 to-transparent splash-horizon-anim"
          />
        </>
      )}

      {/* Expanding violet ambient bloom */}
      <div
        aria-hidden="true"
        className={`pointer-events-none absolute h-[360px] w-[360px] sm:h-[520px] sm:w-[520px] rounded-full ${
          reducedMotion || useMobileSplash
            ? 'opacity-60'
            : animReady
              ? 'splash-glow-anim'
              : 'opacity-0'
        }`}
        style={{
          background:
            'radial-gradient(circle, rgba(168, 85, 247, 0.28) 0%, rgba(107, 33, 168, 0.14) 45%, transparent 72%)',
        }}
      />

      {/* Symmetrical fine harmonic lines breathing in 100 BPM behind the emblem (desktop) */}
      {!reducedMotion && !useMobileSplash && animReady && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute flex items-center justify-center gap-3 sm:gap-4 h-36 sm:h-44 splash-spectrum-stage"
        >
          {SPECTRUM_BARS.map((bar, idx) => (
            <span
              key={idx}
              style={{
                height: bar.height,
                opacity: bar.opacity,
                animationDelay: bar.delay,
              }}
              className="w-[1.5px] rounded-full bg-gradient-to-t from-transparent via-[#C084FC] to-transparent splash-spectrum-bar"
            />
          ))}
        </div>
      )}

      {/* Top-right Skip button & optional audio unlock cue when browser blocks autoplay */}
      <div className="absolute top-[calc(0.75rem+var(--safe-top))] right-5 sm:top-[calc(1.25rem+var(--safe-top))] sm:right-8 z-30 flex items-center gap-2">
        {audioHintVisible && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              unlockAudio();
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-white/15 bg-white/5 hover:bg-white/10 text-xs font-medium text-[#E9D5FF] transition-colors whitespace-nowrap"
          >
            <Volume2 className="h-3.5 w-3.5 text-[#C084FC]" aria-hidden="true" />
            <span>Activar sonido</span>
          </button>
        )}
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            skipIntro();
          }}
          className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-medium text-[#C7BBE3]/85 hover:text-white hover:bg-white/10 transition-colors whitespace-nowrap"
        >
          <span>Saltar</span>
          <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      </div>

      {/* Unified Razor-Sharp Vector M Emblem + Clean Wordmark */}
      <div className="relative z-20 flex flex-col items-center justify-center pointer-events-none">
        <div
          className={`relative w-36 h-[120px] sm:w-52 sm:h-42 lg:w-60 lg:h-48 flex items-center justify-center ${
            reducedMotion
              ? ''
              : animReady
                ? useMobileSplash
                  ? 'mobile-splash-m'
                  : 'splash-m-stage'
                : useMobileSplash
                  ? 'opacity-75 scale-[0.91]'
                  : 'opacity-0 scale-[0.9]'
          }`}
        >
          <svg
            viewBox="0 0 240 200"
            className={`w-full h-full overflow-visible ${
              useMobileSplash ? '' : 'drop-shadow-[0_14px_40px_rgba(147,51,234,0.45)]'
            }`}
            aria-hidden="true"
          >
            <defs>
              <linearGradient id="mUnifiedBody" x1="10%" y1="0%" x2="90%" y2="100%">
                <stop offset="0%" stopColor="#FFFFFF" />
                <stop offset="22%" stopColor="#E9D5FF" />
                <stop offset="56%" stopColor="#9333EA" />
                <stop offset="100%" stopColor="#4C1D95" />
              </linearGradient>
              <linearGradient id="mFacetShadow" x1="0%" y1="100%" x2="100%" y2="0%">
                <stop offset="0%" stopColor="#3B0764" />
                <stop offset="55%" stopColor="#7E22CE" />
                <stop offset="100%" stopColor="#D8B4FE" />
              </linearGradient>
              <linearGradient id="mSheenBeam" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor="rgba(255,255,255,0)" />
                <stop offset="45%" stopColor="rgba(255,255,255,0.65)" />
                <stop offset="55%" stopColor="rgba(255,255,255,0.85)" />
                <stop offset="100%" stopColor="rgba(255,255,255,0)" />
              </linearGradient>
              <clipPath id="mShapeClip">
                <path d="M16 178 L42 22 L120 96 L198 22 L224 178 L190 178 L174 84 L120 138 L66 84 L50 178 Z" />
              </clipPath>
            </defs>

            {/* Precision vector outline stroke (desktop) */}
            {!useMobileSplash && (
              <path
                d="M16 178 L42 22 L120 96 L198 22 L224 178 L190 178 L174 84 L120 138 L66 84 L50 178 Z"
                fill="none"
                stroke="#E9D5FF"
                strokeWidth="2.2"
                strokeLinejoin="round"
                className={reducedMotion || !animReady ? 'opacity-0' : 'splash-m-stroke'}
              />
            )}

            {/* Unified architectural M body — always painted immediately on mobile */}
            <g className={reducedMotion || useMobileSplash ? '' : animReady ? 'splash-m-fill' : 'opacity-0'}>
              <path
                d="M16 178 L42 22 L120 96 L198 22 L224 178 L190 178 L174 84 L120 138 L66 84 L50 178 Z"
                fill="url(#mUnifiedBody)"
              />
              {/* Inner angled facets for sculpted studio depth */}
              <path
                d="M42 22 L66 84 L50 178 L16 178 Z"
                fill="url(#mFacetShadow)"
                opacity="0.72"
              />
              <path
                d="M198 22 L174 84 L190 178 L224 178 Z"
                fill="url(#mFacetShadow)"
                opacity="0.58"
              />
              {/* Crisp upper bevel highlights */}
              <path
                d="M42 22 L120 96 L198 22 L195 31 L120 102 L45 31 Z"
                fill="#FFFFFF"
                opacity="0.68"
              />

              {/* Specular light sweep gliding smoothly across the unified M (desktop) */}
              {!reducedMotion && !useMobileSplash && animReady && (
                <g clipPath="url(#mShapeClip)">
                  <rect
                    x="-120"
                    y="-20"
                    width="110"
                    height="260"
                    transform="skewX(-24)"
                    fill="url(#mSheenBeam)"
                    className="splash-m-sheen"
                  />
                </g>
              )}
            </g>
          </svg>
        </div>

        <div
          className={`mt-5 flex items-center justify-center text-center ${
            reducedMotion
              ? 'opacity-100'
              : animReady
                ? useMobileSplash
                  ? 'mobile-splash-wordmark'
                  : 'splash-wordmark-anim'
                : 'opacity-0'
          }`}
        >
          <span className="font-display text-2xl sm:text-3xl font-bold tracking-[0.24em] text-[#F5F3FF]">
            MELODIX
          </span>
        </div>
      </div>
    </div>
  );
}
