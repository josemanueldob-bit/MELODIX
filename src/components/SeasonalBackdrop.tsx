/*
 * SPDX-License-Identifier: GPL-3.0-or-later
 * Copyright (C) 2026 Colaboradores de MeloDix
 */

import { memo, useEffect, useState, type CSSProperties } from 'react';
import type { ActiveSeason } from '../utils/season';

interface SeasonalBackdropProps {
  season: ActiveSeason;
  reducedMotion?: boolean;
}

const WASH_STYLES: Record<Exclude<ActiveSeason, 'none'>, string> = {
  winter:
    'linear-gradient(180deg, rgba(56, 118, 178, 0.28) 0%, rgba(28, 64, 108, 0.12) 52%, transparent 100%)',
  autumn:
    'linear-gradient(180deg, rgba(206, 94, 28, 0.28) 0%, rgba(120, 48, 16, 0.13) 54%, transparent 100%)',
  summer:
    'linear-gradient(180deg, rgba(16, 152, 172, 0.28) 0%, rgba(10, 82, 104, 0.13) 54%, transparent 100%)',
};

interface SnowflakeSpec {
  left: string;
  size: number;
  opacity: number;
  dur: string;
  delay: string;
  sway: string;
  kind: 'crystal' | 'dot';
  alt?: boolean;
}

const SNOWFLAKES: readonly SnowflakeSpec[] = [
  // Foreground crisp crystals
  { left: '6%', size: 14, opacity: 0.44, dur: '13s', delay: '-2s', sway: '26px', kind: 'crystal' },
  { left: '19%', size: 12, opacity: 0.36, dur: '15.5s', delay: '-8.5s', sway: '20px', kind: 'crystal', alt: true },
  { left: '34%', size: 16, opacity: 0.42, dur: '14.5s', delay: '-4.2s', sway: '28px', kind: 'crystal' },
  { left: '49%', size: 11, opacity: 0.34, dur: '16.5s', delay: '-11s', sway: '22px', kind: 'crystal', alt: true },
  { left: '64%', size: 15, opacity: 0.4, dur: '13.8s', delay: '-6s', sway: '24px', kind: 'crystal' },
  { left: '78%', size: 17, opacity: 0.42, dur: '15s', delay: '-13s', sway: '30px', kind: 'crystal', alt: true },
  { left: '91%', size: 13, opacity: 0.38, dur: '14.2s', delay: '-3.5s', sway: '22px', kind: 'crystal' },
  // Midground delicate crystals
  { left: '12%', size: 8, opacity: 0.28, dur: '18s', delay: '-10s', sway: '18px', kind: 'crystal', alt: true },
  { left: '26%', size: 9, opacity: 0.32, dur: '17s', delay: '-1.5s', sway: '16px', kind: 'crystal' },
  { left: '41%', size: 7, opacity: 0.26, dur: '19.5s', delay: '-14.5s', sway: '20px', kind: 'crystal', alt: true },
  { left: '56%', size: 10, opacity: 0.34, dur: '16s', delay: '-7.2s', sway: '18px', kind: 'crystal' },
  { left: '71%', size: 8, opacity: 0.3, dur: '18.8s', delay: '-12.4s', sway: '16px', kind: 'crystal', alt: true },
  { left: '84%', size: 9, opacity: 0.32, dur: '17.4s', delay: '-5.8s', sway: '22px', kind: 'crystal' },
  { left: '96%', size: 7, opacity: 0.26, dur: '20s', delay: '-9.2s', sway: '14px', kind: 'crystal', alt: true },
  // Background soft snow dust
  { left: '3%', size: 3.5, opacity: 0.3, dur: '21s', delay: '-3s', sway: '14px', kind: 'dot', alt: true },
  { left: '15%', size: 4, opacity: 0.34, dur: '19s', delay: '-12s', sway: '12px', kind: 'dot' },
  { left: '23%', size: 2.5, opacity: 0.24, dur: '23s', delay: '-6.5s', sway: '16px', kind: 'dot', alt: true },
  { left: '31%', size: 4.5, opacity: 0.32, dur: '18.5s', delay: '-15s', sway: '14px', kind: 'dot' },
  { left: '38%', size: 3, opacity: 0.28, dur: '22s', delay: '-2.8s', sway: '18px', kind: 'dot', alt: true },
  { left: '45%', size: 3.5, opacity: 0.3, dur: '20.5s', delay: '-9.5s', sway: '12px', kind: 'dot' },
  { left: '53%', size: 2.5, opacity: 0.25, dur: '24s', delay: '-16.2s', sway: '16px', kind: 'dot', alt: true },
  { left: '60%', size: 4, opacity: 0.34, dur: '19.2s', delay: '-4.8s', sway: '14px', kind: 'dot' },
  { left: '68%', size: 3, opacity: 0.26, dur: '21.5s', delay: '-13.8s', sway: '18px', kind: 'dot', alt: true },
  { left: '74%', size: 4.5, opacity: 0.3, dur: '18.2s', delay: '-7.8s', sway: '14px', kind: 'dot' },
  { left: '88%', size: 3, opacity: 0.28, dur: '22.5s', delay: '-1.2s', sway: '15px', kind: 'dot', alt: true },
  { left: '94%', size: 3.5, opacity: 0.3, dur: '20s', delay: '-10.6s', sway: '12px', kind: 'dot' },
];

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
  { left: '10%', top: '22%', size: 4, opacity: 0.38, dur: '12s', delay: '-3s' },
  { left: '24%', top: '14%', size: 3, opacity: 0.3, dur: '15s', delay: '-8s' },
  { left: '39%', top: '28%', size: 5, opacity: 0.32, dur: '13.5s', delay: '-5s' },
  { left: '54%', top: '16%', size: 3.5, opacity: 0.34, dur: '16s', delay: '-11s' },
  { left: '68%', top: '24%', size: 4, opacity: 0.38, dur: '14s', delay: '-6s' },
  { left: '81%', top: '14%', size: 5, opacity: 0.3, dur: '17s', delay: '-9s' },
  { left: '91%', top: '26%', size: 3, opacity: 0.28, dur: '13s', delay: '-1s' },
  { left: '46%', top: '34%', size: 2.5, opacity: 0.26, dur: '14.5s', delay: '-4s' },
] as const;

const OUTER_STYLE = { contain: 'strict' as const };
const PALM_FADE_STYLE: CSSProperties = {
  maskImage: 'linear-gradient(to bottom, rgba(0,0,0,1) 66%, rgba(0,0,0,0) 100%)',
  WebkitMaskImage: 'linear-gradient(to bottom, rgba(0,0,0,1) 66%, rgba(0,0,0,0) 100%)',
};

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

const WindPalm = memo(function WindPalm({
  className,
  animate,
  gentle = false,
  delayOffset = '0s',
}: {
  className: string;
  animate: boolean;
  gentle?: boolean;
  delayOffset?: string;
}) {
  const trunkClass = animate
    ? gentle
      ? 'seasonal-palm-sway-gentle'
      : 'seasonal-palm-sway'
    : undefined;
  const frondA = animate ? 'seasonal-frond-a' : undefined;
  const frondB = animate ? 'seasonal-frond-b' : undefined;
  const frondC = animate ? 'seasonal-frond-c' : undefined;

  return (
    <svg
      className={className}
      style={PALM_FADE_STYLE}
      viewBox="0 0 200 185"
      fill="currentColor"
      aria-hidden="true"
    >
      <g
        className={trunkClass}
        style={animate ? { animationDelay: delayOffset } : undefined}
      >
        {/* Curved palm trunk anchored near bottom-center */}
        <path d="M108 184 Q102 124 96 63 L105 63 Q114 122 124 184 Z" opacity="0.92" />
        {/* Subtle trunk rings for silhouette depth */}
        <path
          d="M100 90 Q105 88 109 90 M103 112 Q108 110 113 112 M106 136 Q112 134 118 136 M110 160 Q116 158 122 160"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.2"
          opacity="0.32"
        />

        {/* Upper crown left frond */}
        <g className={frondA} style={animate ? { animationDelay: '-0.8s' } : undefined}>
          <path d="M100 62 Q78 28 38 20 Q56 30 68 38 Q48 34 36 32 Q58 42 76 48 Q88 54 100 62 Z" />
          <path d="M100 62 Q68 48 44 48 Q56 54 66 56 Q52 60 44 64 Q72 60 100 62 Z" opacity="0.88" />
        </g>

        {/* High center-left & top fronds */}
        <g className={frondB} style={animate ? { animationDelay: '-2.1s' } : undefined}>
          <path d="M100 62 Q86 24 68 6 Q76 22 80 34 Q68 20 58 14 Q76 32 88 48 Q95 56 100 62 Z" />
          <path d="M100 62 Q106 24 118 4 Q112 22 108 36 Q120 20 130 12 Q114 32 105 50 Z" opacity="0.94" />
        </g>

        {/* Right arching fronds — catch wind gusts first */}
        <g className={frondC} style={animate ? { animationDelay: '-0.2s' } : undefined}>
          <path d="M100 62 Q128 30 168 22 Q148 34 134 42 Q154 38 168 38 Q144 48 124 54 Q110 58 100 62 Z" />
          <path d="M100 62 Q138 52 174 68 Q154 64 138 64 Q156 74 166 84 Q138 72 118 68 Q106 64 100 62 Z" opacity="0.9" />
        </g>

        {/* Lower drooping left frond */}
        <g className={frondB} style={animate ? { animationDelay: '-3.4s' } : undefined}>
          <path d="M100 62 Q68 64 42 86 Q56 78 68 74 Q54 88 48 102 Q72 82 88 72 Q96 66 100 62 Z" opacity="0.86" />
        </g>

        {/* Lower drooping right frond */}
        <g className={frondA} style={animate ? { animationDelay: '-1.6s' } : undefined}>
          <path d="M100 62 Q126 76 146 112 Q132 96 120 86 Q128 106 130 122 Q116 96 104 76 Z" opacity="0.82" />
        </g>

        {/* Coconuts cluster at crown */}
        <circle cx="96" cy="64" r="3.4" opacity="0.95" />
        <circle cx="103" cy="65" r="3.2" opacity="0.9" />
        <circle cx="99.5" cy="68.5" r="2.9" opacity="0.85" />
      </g>
    </svg>
  );
});

const WinterLayer = memo(function WinterLayer({ animate }: { animate: boolean }) {
  return (
    <>
      <div className="relative h-full w-full text-[#D6ECFF]">
        {SNOWFLAKES.map((flake, idx) => {
          const animClass = animate
            ? flake.alt
              ? 'absolute -top-2 seasonal-snow-fall-alt'
              : 'absolute -top-2 seasonal-snow-fall'
            : 'absolute';
          const style: CSSProperties & { '--flake-opacity': number; '--flake-sway': string } = {
            left: flake.left,
            top: animate ? undefined : `${(idx * 13) % 78}%`,
            opacity: animate ? 0 : flake.opacity,
            animationDuration: animate ? flake.dur : undefined,
            animationDelay: animate ? flake.delay : undefined,
            '--flake-opacity': flake.opacity,
            '--flake-sway': flake.sway,
          };
          return (
            <span key={idx} className={animClass} style={style}>
              {flake.kind === 'crystal' ? (
                <MinimalSnowflake size={flake.size} />
              ) : (
                <span
                  className="block rounded-full bg-current"
                  style={{ width: `${flake.size}px`, height: `${flake.size}px` }}
                />
              )}
            </span>
          );
        })}
      </div>
      <svg
        className="absolute right-0 bottom-0 h-24 w-[420px] opacity-[0.08] text-[#DDF0FF] transform-gpu"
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
      {/* Hero coastal palm on the right with articulated wind-reactive fronds */}
      <WindPalm
        className="absolute right-[2%] top-6 h-60 w-60 sm:h-72 sm:w-72 opacity-[0.34] text-[#5CE1E6] transform-gpu"
        animate={animate}
      />
      {/* Secondary distant palm swaying gently in the same sea breeze */}
      <WindPalm
        className="hidden sm:block absolute left-[46%] top-12 h-52 w-52 opacity-[0.16] text-[#4FD1D9] -scale-x-100 transform-gpu"
        animate={animate}
        gentle
        delayOffset="-3.5s"
      />
      <WindPalm
        className="hidden md:block absolute -left-8 top-16 h-48 w-48 opacity-[0.14] text-[#5CE1E6] transform-gpu"
        animate={animate}
        gentle
        delayOffset="-6.2s"
      />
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
