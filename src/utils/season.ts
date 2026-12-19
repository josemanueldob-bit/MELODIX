/*
 * SPDX-License-Identifier: GPL-3.0-or-later
 * Copyright (C) 2026 Colaboradores de MeloDix
 */

import type { SeasonTheme } from '../types/music';

export type ActiveSeason = 'summer' | 'autumn' | 'winter' | 'none';

/**
 * Meteorological season (Northern Hemisphere):
 * - Dec, Jan, Feb -> winter
 * - Jun, Jul, Aug -> summer
 * - Sep, Oct, Nov -> autumn
 * - Mar, Apr, May -> none (clean default appearance)
 */
export function detectCurrentSeason(date: Date = new Date()): ActiveSeason {
  const month = date.getMonth(); // 0 = Jan, 11 = Dec
  if (month === 11 || month === 0 || month === 1) return 'winter';
  if (month >= 5 && month <= 7) return 'summer';
  if (month >= 8 && month <= 10) return 'autumn';
  return 'none';
}

export function resolveEffectiveSeason(
  preference: SeasonTheme | undefined,
  isAdmin: boolean,
  date: Date = new Date(),
): ActiveSeason {
  if (isAdmin && preference && preference !== 'auto') {
    if (preference === 'off') return 'none';
    return preference;
  }
  return detectCurrentSeason(date);
}

export function isValidSeasonTheme(val: unknown): val is SeasonTheme {
  return val === 'auto' || val === 'summer' || val === 'autumn' || val === 'winter' || val === 'off';
}
