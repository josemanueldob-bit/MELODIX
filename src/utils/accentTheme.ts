/*
 * SPDX-License-Identifier: GPL-3.0-or-later
 * Copyright (C) 2026 Colaboradores de MeloDix
 */

import type { AccentTheme } from '../types/music';

export interface AccentThemeOption {
  id: AccentTheme;
  name: string;
  swatch: string;
  swatchSecondary: string;
  themeColor: string;
  isPrimary?: boolean;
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
];

export function isValidAccentTheme(value: unknown): value is AccentTheme {
  return (
    value === 'purple' ||
    value === 'blue' ||
    value === 'green' ||
    value === 'rose' ||
    value === 'pink'
  );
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
