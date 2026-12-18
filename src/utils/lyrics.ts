/*
 * SPDX-License-Identifier: GPL-3.0-or-later
 * Copyright (C) 2026 Colaboradores de MeloDix
 */

import type { LyricLine } from '../types/music';

const TIMESTAMP_REGEX = /\[(\d{1,3}):(\d{2})(?:\.(\d{1,3}))?\]/g;

export function parseLrc(rawLrc: string | null | undefined): LyricLine[] {
  if (!rawLrc || !rawLrc.trim()) return [];

  const parsed: LyricLine[] = [];
  const rawLines = rawLrc.split(/\r?\n/);

  for (const line of rawLines) {
    const matches = Array.from(line.matchAll(TIMESTAMP_REGEX));
    if (matches.length === 0) continue;

    const cleanText = line.replace(TIMESTAMP_REGEX, '').trim();
    if (!cleanText) continue;

    for (const match of matches) {
      const mins = Number(match[1]);
      const secs = Number(match[2]);
      const fracRaw = match[3] ?? '0';
      const frac = Number(`0.${fracRaw}`);
      if (Number.isFinite(mins) && Number.isFinite(secs) && Number.isFinite(frac)) {
        parsed.push({
          timeSec: mins * 60 + secs + frac,
          text: cleanText,
        });
      }
    }
  }

  parsed.sort((a, b) => a.timeSec - b.timeSec);
  return parsed;
}

export function getActiveLyricIndex(
  lines: readonly LyricLine[],
  currentTimeSec: number,
): number {
  if (lines.length === 0 || !Number.isFinite(currentTimeSec)) return -1;

  // Small lookahead (0.15s) keeps highlighting responsive with sung cadence
  const target = currentTimeSec + 0.15;
  let active = -1;

  for (let i = 0; i < lines.length; i += 1) {
    if (lines[i].timeSec <= target) {
      active = i;
    } else {
      break;
    }
  }

  return active;
}
