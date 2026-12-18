/*
 * SPDX-License-Identifier: GPL-3.0-or-later
 * Copyright (C) 2026 Colaboradores de MeloDix
 */

export function parseDurationText(raw: string | undefined | null): number {
  if (!raw) return 0;
  const match = raw.match(/(\d{1,2}:)?\d{1,2}:\d{2}/);
  if (!match) return 0;
  const parts = match[0].split(':').map((n) => Number(n));
  if (parts.some((n) => !Number.isFinite(n))) return 0;
  if (parts.length === 2) {
    return parts[0] * 60 + parts[1];
  }
  if (parts.length === 3) {
    return parts[0] * 3600 + parts[1] * 60 + parts[2];
  }
  return 0;
}

export function normalizeMatchText(input: string): string {
  return input
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\((feat\.?|ft\.?|con|with|official.*|audio.*|video.*|lyric.*|remix.*|remastered.*)\)/gi, '')
    .replace(/\[.*?\]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function isExactTrackMatch(params: {
  targetTitle: string;
  targetArtist: string;
  candidateTitle: string;
  candidateArtist: string;
  candidateDurationSec: number;
}): boolean {
  const {
    targetTitle,
    targetArtist,
    candidateTitle,
    candidateArtist,
    candidateDurationSec,
  } = params;

  if (!Number.isFinite(candidateDurationSec) || candidateDurationSec < 60) {
    return false;
  }

  const normTargetTitle = normalizeMatchText(targetTitle);
  const normCandTitle = normalizeMatchText(candidateTitle);
  if (!normTargetTitle || !normCandTitle) return false;

  const titleMatches =
    normTargetTitle === normCandTitle ||
    (normTargetTitle.length >= 4 && normCandTitle.includes(normTargetTitle)) ||
    (normCandTitle.length >= 4 && normTargetTitle.includes(normCandTitle));

  if (!titleMatches) return false;

  const normTargetArtist = normalizeMatchText(targetArtist);
  const normCandArtist = normalizeMatchText(candidateArtist);
  if (!normTargetArtist || !normCandArtist) return false;

  if (
    normCandArtist.includes(normTargetArtist) ||
    normTargetArtist.includes(normCandArtist)
  ) {
    return true;
  }

  const targetTokens = normTargetArtist.split(' ').filter((t) => t.length >= 3);
  const candTokens = new Set(normCandArtist.split(' ').filter((t) => t.length >= 3));
  return targetTokens.some((tok) => candTokens.has(tok));
}

export function getGreetingByHour(hour: number): string {
  if (hour >= 6 && hour < 13) return 'Buenos días';
  if (hour >= 13 && hour < 20) return 'Buenas tardes';
  return 'Buenas noches';
}
