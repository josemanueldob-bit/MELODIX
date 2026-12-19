/*
 * SPDX-License-Identifier: GPL-3.0-or-later
 * Copyright (C) 2026 Colaboradores de MeloDix
 */

import { memo, useEffect, useState } from 'react';
import type { ActiveSeason } from '../utils/season';

interface SeasonalBackdropProps {
  season: ActiveSeason;
  reducedMotion?: boolean;
}

const WASH_STYLES: Record<Exclude<ActiveSeason, 'none'>, string> = {
  winter:
    'linear-gradient(180deg, rgba(56, 118, 178, 0.24) 0%, rgba(28, 64, 108, 0.11) 52%, transparent 100%)',
  autumn:
    'linear-gradient(180deg, rgba(206, 94, 28, 0.28) 0%, rgba(120, 48, 16, 0.13) 54%, transparent 100%)',
  summer:
    'linear-gradient(180deg, rgba(16, 152, 172, 0.28) 0%, rgba(10, 82, 104, 0.13) 54%, transparent 100%)',
};

const SNOWFLAKES = [
  { left: '8%', top: '8%', size: 11, opacity: 0.34, dur: '18s', delay: '-2s' },
  { left: '22%', top: '14%', size: 7, opacity: 0.24, dur: '22s', delay: '-9s' },
  { left: '37%', top: '6%', size: 14, opacity: 0.32, dur: '25s', delay: '-5s' },
  { left: '51%', top: '18%', size: 6, opacity: 0.22, dur: '19s', delay: '-12s' },
  { left: '63%', top: '9%', size: 10, opacity: 0.28, dur: '23s', delay: '-3s' },
  { left: '76%', top: '16%', size: 16, opacity: 0.3, dur: '26s', delay: '-14s' },
  { left: '88%', top: '7%', size: 9, opacity: 0.26, dur: '20s', delay: '-7s' },
  { left: '94%', top: '22%', size: 12, opacity: 0.2, dur: '24s', delay: '-11s' },
  { left: '15%', top: '26%', size: 5, opacity: 0.2, dur: '17s', delay: '-6s' },
  { left: '44%', top: '28%', size: 6, opacity: 0.18, dur: '21s', delay: '-1s' },
] as const;

const AUTUMN_LEAVES = [
  { left: '8%', top: '12%', size: 16, opacity: 0.34, dur: '24s', delay: '-3s', rot: '-24deg', variant: 0, color: '#F08A3C' },
  { left: '20%', top: '6%', size: 13, opacity: 0.28, dur: '21s', delay: '-11s', rot: '28deg', variant: 1, color: '#E07030' },
  { left: '34%', top: '18%', size: 22, opacity: 0.42, dur: '26s', delay: '-6s', rot: '-14deg', variant: 0, color: '#F49A4A' },
  { left: '49%', top: '9%', size: 18, opacity: 0.38, dur: '23s', delay: '-14s', rot: '18deg', variant: 1, color: '#D9682B' },
  { left: '62%', top: '16%', size: 24, opacity: 0.45, dur: '25s', delay: '-8s', rot: '-18deg', variant: 0, color: '#F08A3C' },
  { left: '74%', top: '7%', size: 15, opacity: 0.32, dur: '20s', delay: '-2s', rot: '34deg', variant: 1, color: '#E87B35' },
  { left: '84%', top: '19%', size: 20, opacity: 0.4, dur: '27s', delay: '-16s', rot: '-30deg', variant: 0, color: '#F49A4A' },
  { left: '92%', top: '10%', size: 14, opacity: 0.3, dur: '22s', delay: '-9s', rot: '22deg', variant: 1, color: '#D9682B' },
  { left: '42%', top: '28%', size: 12, opacity: 0.24, dur: '19s', delay: '-5s', rot: '-8deg', variant: 1, color: '#E87B35' },
] as const;

const SUMMER_MOTES = [
  { left: '10%', top: '22%', size: 4, opacity: 0.34, dur: '16s', delay: '-3s' },
  { left: '24%', top: '12%', size: 3, opacity: 0.28, dur: '20s', delay: '-8s' },
  { left: '39%', top: '26%', size: 5, opacity: 0.3, dur: '18s', delay: '-5s' },
  { left: '54%', top: '15%', size: 3, opacity: 0.32, dur: '22s', delay: '-11s' },
  { left: '68%', top: '24%', size: 4, opacity: 0.36, dur: '19s', delay: '-6s' },
  { left: '81%', top: '14%', size: 5, opacity: 0.28, dur: '23s', delay: '-9s' },
  { left: '91%', top: '28%', size: 3, opacity: 0.26, dur: '17s', delay: '-1s' },
] as const;

const OUTER_STYLE = { contain: 'strict' as const };
const PALM_PATH =
  'M98 158 Q96 105 90 68 Q62 56 34 64 Q58 46 86 52 Q64 32 42 22 Q70 22 92 44 Q88 18 82 4 Q98 18 100 44 Q122 20 150 18 Q128 32 106 50 Q138 42 164 56 Q134 56 106 66 Q128 84 142 106 Q116 86 102 74 Q106 112 108 158 Z';

const MinimalSnowflake = memo(function MinimalSnowflake({ size }: { size: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      aria-hidden="true"
    >
      <path d="M12 2v20M2 12h20M4.93 4.93l14.14 14.14M19.07 4.93L4.93 19.07" />
      <path d="M12 5l-2-2M12 5l2-2M12 19l-2 2M12 19l2 2M5 12l-2-2M5 12l-2 2M19 12l2-2M19 12l2 2" />
    </svg>
  );
});

const MinimalLeaf = memo(function MinimalLeaf({ size, variant }: { size: number; variant: 0 | 1 }) {
  if (variant === 1) {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
        <path d="M17.5 3.5C12 3.8 6.8 7.4 5.2 13.4c-.6 2.2-.4 4.2.1 5.6l1.7-1.7c2.4.5 5.4.1 7.8-1.6 3.9-2.8 5.2-7.8 2.7-12.2ZM6.6 20.6l6.7-6.7c.4-.4.4-1 0-1.4s-1-.4-1.4 0l-6.7 6.7 1.4 1.4Z" />
      </svg>
    );
  }
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M12 2L14 7.5L18.5 6L16.5 10.5L21 12L15.5 14.5L17 18.5L12.7 16.5V22H11.3V16.5L7 18.5L8.5 14.5L3 12L7.5 10.5L5.5 6L10 7.5L12 2Z" />
    </svg>
  );
});

const WinterLayer = memo(function WinterLayer({ animate }: { animate: boolean }) {
  const animClass = animate ? 'absolute seasonal-drift-slow' : 'absolute';
  return (
    <>
      <div className="relative h-full w-full text-[#CFE9FF]">
        {SNOWFLAKES.map((flake, idx) => (
          <span
            key={idx}
            className={animClass}
            style={{
              left: flake.left,
              top: flake.top,
              opacity: flake.opacity,
              animationDuration: animate ? flake.dur : undefined,
              animationDelay: animate ? flake.delay : undefined,
            }}
          >
            <MinimalSnowflake size={flake.size} />
          </span>
        ))}
      </div>
      <svg
        className="absolute right-0 bottom-0 h-24 w-[420px] opacity-[0.07] text-[#DDF0FF] transform-gpu"
        viewBox="0 0 420 100"
        preserveAspectRatio="none"
        fill="currentColor"
      >
        <path d="M0 100 Q110 42 220 74 T420 48 L420 100 Z" />
      </svg>
    </>
  );
});

const AutumnLayer = memo(function AutumnLayer({ animate }: { animate: boolean }) {
  const animClass = animate ? 'absolute seasonal-drift-leaf' : 'absolute';
  return (
    <>
      <div className="relative h-full w-full">
        {AUTUMN_LEAVES.map((leaf, idx) => (
          <span
            key={idx}
            className={animClass}
            style={{
              left: leaf.left,
              top: leaf.top,
              color: leaf.color,
              opacity: leaf.opacity,
              transform: `rotate(${leaf.rot})`,
              animationDuration: animate ? leaf.dur : undefined,
              animationDelay: animate ? leaf.delay : undefined,
            }}
          >
            <MinimalLeaf size={leaf.size} variant={leaf.variant} />
          </span>
        ))}
      </div>
      <svg
        className="hidden sm:block absolute -right-6 top-8 h-36 w-56 opacity-[0.14] text-[#D97432] transform-gpu"
        viewBox="0 0 220 140"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
      >
        <path d="M220 18 Q170 28 124 62 T46 92" />
        <path d="M168 34 Q146 22 126 16" />
        <path d="M126 60 Q106 46 84 48" />
        <circle cx="122" cy="14" r="3" fill="currentColor" />
        <circle cx="80" cy="48" r="2.5" fill="currentColor" />
        <circle cx="42" cy="94" r="3" fill="currentColor" />
      </svg>
    </>
  );
});

const SummerLayer = memo(function SummerLayer({ animate }: { animate: boolean }) {
  const animClass = animate
    ? 'absolute rounded-full bg-current seasonal-mote'
    : 'absolute rounded-full bg-current';
  return (
    <>
      <svg
        className="absolute right-[4%] top-4 h-52 w-52 opacity-[0.26] text-[#5CE1E6] transform-gpu"
        viewBox="0 0 180 160"
        fill="currentColor"
      >
        <path d={PALM_PATH} />
      </svg>
      <svg
        className="hidden sm:block absolute left-[48%] top-2 h-44 w-44 opacity-[0.17] text-[#4FD1D9] -scale-x-100 transform-gpu"
        viewBox="0 0 180 160"
        fill="currentColor"
      >
        <path d={PALM_PATH} />
      </svg>
      <svg
        className="hidden md:block absolute -left-8 top-8 h-40 w-40 opacity-[0.15] text-[#5CE1E6] transform-gpu"
        viewBox="0 0 180 160"
        fill="currentColor"
      >
        <path d={PALM_PATH} />
      </svg>
      <div className="relative h-full w-full text-[#9EF3F6]">
        {SUMMER_MOTES.map((mote, idx) => (
          <span
            key={idx}
            className={animClass}
            style={{
              left: mote.left,
              top: mote.top,
              width: `${mote.size}px`,
              height: `${mote.size}px`,
              opacity: mote.opacity,
              animationDuration: animate ? mote.dur : undefined,
              animationDelay: animate ? mote.delay : undefined,
            }}
          />
        ))}
      </div>
    </>
  );
});

export const SeasonalBackdrop = memo(function SeasonalBackdrop({
  season,
  reducedMotion = false,
}: SeasonalBackdropProps) {
  const [tabVisible, setTabVisible] = useState(
    () => (typeof document === 'undefined' ? true : !document.hidden),
  );

  useEffect(() => {
    if (season === 'none' || reducedMotion || typeof document === 'undefined') return;
    const handleVisibility = () => setTabVisible(!document.hidden);
    document.addEventListener('visibilitychange', handleVisibility);
    return () => document.removeEventListener('visibilitychange', handleVisibility);
  }, [season, reducedMotion]);

  if (season === 'none') return null;

  const animate = !reducedMotion && tabVisible;

  return (
    <div
      aria-hidden="true"
      data-season={season}
      data-season-paused={animate ? 'false' : 'true'}
      style={OUTER_STYLE}
      className="pointer-events-none fixed inset-x-0 top-0 h-[380px] -z-10 overflow-hidden select-none"
    >
      <div
        className="absolute inset-0 transition-opacity duration-700"
        style={{ background: WASH_STYLES[season] }}
      />
      <div className="relative h-full w-full pt-12">
        {season === 'winter' && <WinterLayer animate={animate} />}
        {season === 'autumn' && <AutumnLayer animate={animate} />}
        {season === 'summer' && <SummerLayer animate={animate} />}
      </div>
    </div>
  );
});
