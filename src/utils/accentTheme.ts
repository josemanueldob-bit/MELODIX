/*
 * SPDX-License-Identifier: GPL-3.0-or-later
 * Copyright (C) 2026 Colaboradores de MeloDix
 */

import type { AccentTheme } from '../types/music';
import type { AdaptivePalette } from './coverColor';

export interface AccentThemeOption {
  id: AccentTheme;
  name: string;
  swatch: string;
  swatchSecondary: string;
  themeColor: string;
  isPrimary?: boolean;
  isGlass?: boolean;
}

export const DEFAULT_ACCENT_THEME: AccentTheme = 'purple';

export const ACCENT_THEMES: AccentThemeOption[] = [
  {
    id: 'purple',
    name: 'Morado',
    swatch: '#9333EA',
    swatchSecondary: '#C084FC',
    themeColor: '#0A0713',
    isPrimary: true,
  },
  {
    id: 'blue',
    name: 'Azul',
    swatch: '#2563EB',
    swatchSecondary: '#60A5FA',
    themeColor: '#070C18',
  },
  {
    id: 'green',
    name: 'Esmeralda',
    swatch: '#16A34A',
    swatchSecondary: '#4ADE80',
    themeColor: '#07130D',
  },
  {
    id: 'rose',
    name: 'Carmesí',
    swatch: '#E11D48',
    swatchSecondary: '#FB7185',
    themeColor: '#14070B',
  },
  {
    id: 'pink',
    name: 'Rosa',
    swatch: '#EC4899',
    swatchSecondary: '#F472B6',
    themeColor: '#140710',
  },
  {
    id: 'glass',
    name: 'Cristal',
    swatch: '#7C3AED',
    swatchSecondary: '#38BDF8',
    themeColor: '#0A0B14',
    isGlass: true,
  },
];

export function isValidAccentTheme(value: unknown): value is AccentTheme {
  return (
    value === 'purple' ||
    value === 'blue' ||
    value === 'green' ||
    value === 'rose' ||
    value === 'pink' ||
    value === 'glass'
  );
}

const GLASS_VAR_KEYS = [
  '--mx-glass-r1',
  '--mx-glass-g1',
  '--mx-glass-b1',
  '--mx-glass-r2',
  '--mx-glass-g2',
  '--mx-glass-b2',
  '--mx-glass-ar',
  '--mx-glass-ag',
  '--mx-glass-ab',
  '--mx-glass-sr',
  '--mx-glass-sg',
  '--mx-glass-sb',
] as const;

export function applyGlassPalette(palette: AdaptivePalette | null): void {
  if (typeof document === 'undefined') return;
  const style = document.documentElement.style;
  if (!palette) {
    for (const key of GLASS_VAR_KEYS) {
      style.removeProperty(key);
    }
    return;
  }
  style.setProperty('--mx-glass-r1', String(palette.primary.r));
  style.setProperty('--mx-glass-g1', String(palette.primary.g));
  style.setProperty('--mx-glass-b1', String(palette.primary.b));
  style.setProperty('--mx-glass-r2', String(palette.secondary.r));
  style.setProperty('--mx-glass-g2', String(palette.secondary.g));
  style.setProperty('--mx-glass-b2', String(palette.secondary.b));
  style.setProperty('--mx-glass-ar', String(palette.accent.r));
  style.setProperty('--mx-glass-ag', String(palette.accent.g));
  style.setProperty('--mx-glass-ab', String(palette.accent.b));
  style.setProperty('--mx-glass-sr', String(palette.soft.r));
  style.setProperty('--mx-glass-sg', String(palette.soft.g));
  style.setProperty('--mx-glass-sb', String(palette.soft.b));
}

export function applyAccentTheme(theme: AccentTheme): void {
  if (typeof document === 'undefined') return;
  const safeTheme: AccentTheme = isValidAccentTheme(theme) ? theme : DEFAULT_ACCENT_THEME;
  document.documentElement.setAttribute('data-accent', safeTheme);

  const option = ACCENT_THEMES.find((t) => t.id === safeTheme);
  if (option) {
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute('content', option.themeColor);
    }
  }
}
