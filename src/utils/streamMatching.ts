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

export function stripCatalogNoise(input: string): string {
  return String(input || '')
    .replace(/\s*[\(\[]\s*(?:feat\.?|ft\.?|con|with)\b[^)\]]*[\)\]]/gi, ' ')
    .replace(
      /\s*[\(\[]\s*(?:official|oficial|video|audio|lyric(?:s)?|letra|visualizer|hd|hq|4k|mv|videoclip|remaster(?:ed|izado|izada)?|en\s+directo|en\s+vivo|ao\s+vivo|live(?:\s+session|\s+at|\s+en)?|a\s+colors\s+show|deluxe|bonus\s+track|explicit|clean|radio\s+edit|extended|album\s+version|versi[oó]n\s+[aá]lbum|edici[oó]n\s+especial|gira\s+\d+)\b[^)\]]*[\)\]]/gi,
      ' ',
    )
    .replace(
      /\s+-\s+(?:remaster(?:ed|izado|izada)?(?:\s+\d{4})?|en\s+directo(?:\s+.*)?|en\s+vivo(?:\s+.*)?|ao\s+vivo(?:\s+.*)?|a\s+colors\s+show|gira\s+\d+\s+aniversario.*|single|ep|radio\s+edit|explicit|clean|deluxe|bonus\s+track|versi[oó]n\s+[aá]lbum)\s*$/gi,
      ' ',
    )
    .replace(/\s+(?:feat\.?|ft\.?)\s+.*$/i, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function normalizeMatchText(input: string): string {
  return input
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\((?:feat\.?|ft\.?|con|with)\b[^)]*\)/gi, '')
    .replace(/\((?:official|video|audio|lyric|lyrics|visualizer|hd|hq|mv|remix|remaster(?:ed|izado|izada)?)\b[^)]*\)/gi, '')
    .replace(/\[.*?\]/g, '')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function buildCleanStreamQuery(title: string, artist: string): string {
  const cleanTitle = normalizeMatchText(stripCatalogNoise(title) || title);
  const cleanArtist = artist
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\((?:feat\.?|ft\.?|con|with)\b[^)]*\)/gi, ' ')
    .replace(/\[.*?\]/g, ' ')
    .replace(/\b(?:feat\.?|ft\.?|con|with|and|y|x)\b/gi, ' ')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return `${cleanTitle} ${cleanArtist}`.replace(/\s+/g, ' ').trim();
}

export function extractPrimaryArtistToken(artist: string): string {
  const firstPart = artist.split(/\s*(?:,|&|\by\b|\bx\b|\bfeat\.?\b|\bft\.?\b|\bcon\b|\band\b)\s*/i)[0] ?? artist;
  return firstPart
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function isExactTrackMatch(params: {
  targetTitle: string;
  targetArtist: string;
  targetDurationSec?: number;
  candidateTitle: string;
  candidateArtist: string;
  candidateDurationSec: number;
}): boolean {
  const {
    targetTitle,
    targetArtist,
    targetDurationSec,
    candidateTitle,
    candidateArtist,
    candidateDurationSec,
  } = params;

  if (!Number.isFinite(candidateDurationSec) || candidateDurationSec < 60) {
    return false;
  }

  if (
    targetDurationSec &&
    Number.isFinite(targetDurationSec) &&
    targetDurationSec > 60 &&
    Math.abs(candidateDurationSec - targetDurationSec) > 35
  ) {
    return false;
  }

  const canonTitle = (s: string) =>
    normalizeMatchText(s)
      .replace(/\ben vivo\b/g, 'live')
      .replace(/\bacustic[oa]\b/g, 'acoustic')
      .replace(/\bspeed up\b/g, 'sped up');
  const normTargetTitle = canonTitle(targetTitle);
  const normCandTitle = canonTitle(candidateTitle);
  if (!normTargetTitle || !normCandTitle) return false;

  const normTargetArtist = normalizeMatchText(targetArtist);
  const normCandArtist = normalizeMatchText(candidateArtist);

  // Never match a track whose title is merely the target artist name inside a video title
  // (e.g. "La Pantera - Quiero más (Vídeo Oficial)" must NOT match "La Pantera" by Sierra Norteña)
  if (
    normTargetArtist &&
    normCandTitle === normTargetArtist &&
    normTargetTitle !== normTargetArtist
  ) {
    return false;
  }

  // Never substitute slowed/reverb/nightcore/karaoke/cover/instrumental/live/remix versions for the original song
  const rawLower = (input: string) =>
    input
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '');
  const targetRaw = rawLower(targetTitle);
  const candRaw = rawLower(candidateTitle);
  const bannedVariantRegex =
    /\b(?:slowed|reverb|nightcore|sped\s*up|speed\s*up|karaoke|instrumental|8d|16d|cover|tribute|tributo|parody|parodia|acustic[oa]|acoustic|en\s+vivo|en\s+directo|ao\s+vivo|live|remix|mashup|mash\s+up|megamix|mixtape|edit|flip|bootleg|rework|extended|dirty\s+short|open\s+show|vip\s+mix|club\s+mix|radio\s+edit|intro\s+edit|outro\s+edit|free\s+dl|free\s+download|free\s+dowload|audio\s+dan[ao]{1,2}o?|lo[\s-]?fi|piano\s+version|guitar\s+version|version\s+lenta|sin\s+voz|pista|playback|afro\s*house|tech\s*house|hardstyle|guaracha|cumbia\s+version|mambo\s+remix)\b/gi;
  const extractVariantTokens = (text: string): Set<string> => {
    const out = new Set<string>();
    const matches = text.match(bannedVariantRegex);
    if (!matches) return out;
    for (const m of matches) {
      const normalized = m.replace(/[\s-]+/g, ' ').trim();
      out.add(
        normalized === 'speed up'
          ? 'sped up'
          : normalized === 'acustica'
            ? 'acustico'
            : normalized === 'en directo' || normalized === 'ao vivo'
              ? 'en vivo'
              : normalized,
      );
    }
    return out;
  };
  const targetVariants = extractVariantTokens(targetRaw);
  const candVariants = extractVariantTokens(candRaw);
  // Reject unrequested DJ "A x B" mashups when neither targetTitle nor targetArtist uses " x "
  if (
    /\s+x\s+/i.test(candRaw) &&
    !/\s+x\s+/i.test(targetRaw) &&
    !/\s+x\s+/i.test(rawLower(targetArtist)) &&
    /\b(?:intro|outro|edit|remix|mashup|dj|free|dl|download|dowload|ia|ai)\b/i.test(candRaw)
  ) {
    return false;
  }
  for (const variant of candVariants) {
    // Treat "live", "en vivo", "en directo", and "ao vivo" as equivalent live variants, and "acoustic"/"acustico"
    const hasEquivalent =
      targetVariants.has(variant) ||
      (variant === 'live' && targetVariants.has('en vivo')) ||
      (variant === 'en vivo' && targetVariants.has('live')) ||
      (variant === 'acoustic' && targetVariants.has('acustico')) ||
      (variant === 'acustico' && targetVariants.has('acoustic'));
    if (!hasEquivalent) {
      return false;
    }
  }
  const requiredWhenRequested = new Set([
    'live',
    'en vivo',
    'acoustic',
    'acustico',
    'karaoke',
    'instrumental',
    'slowed',
    'nightcore',
    'sped up',
    'cover',
    'sin voz',
  ]);
  for (const variant of targetVariants) {
    if (!requiredWhenRequested.has(variant)) continue;
    const hasEquivalent =
      candVariants.has(variant) ||
      (variant === 'live' && candVariants.has('en vivo')) ||
      (variant === 'en vivo' && candVariants.has('live')) ||
      (variant === 'acoustic' && candVariants.has('acustico')) ||
      (variant === 'acustico' && candVariants.has('acoustic'));
    if (!hasEquivalent) {
      return false;
    }
  }

  const videoBoilerplate = new Set([
    'video', 'oficial', 'official', 'audio', 'lyric', 'lyrics', 'letra',
    'visualizer', 'music', 'mv', 'hd', 'hq', '4k', 'en', 'vivo', 'live',
  ]);
  const stripArtistAndBoilerplate = (raw: string): string[] => {
    const artistTokens = new Set(normTargetArtist.split(' ').filter(Boolean));
    return raw
      .split(' ')
      .filter((tok) => tok.length > 0 && !videoBoilerplate.has(tok) && !artistTokens.has(tok));
  };

  let titleMatches = false;
  if (normTargetTitle === normCandTitle) {
    titleMatches = true;
  } else if (normTargetTitle.length >= 4 && normCandTitle.includes(normTargetTitle)) {
    titleMatches = true;
  } else if (normCandTitle.length >= 4 && normTargetTitle.includes(normCandTitle)) {
    const coreTarget = stripArtistAndBoilerplate(normTargetTitle);
    const coreCand = normCandTitle.split(' ').filter(Boolean);
    const overlap = coreTarget.filter((tok) => coreCand.includes(tok)).length;
    titleMatches =
      coreTarget.length > 0 &&
      overlap >= Math.ceil(coreTarget.length * 0.75) &&
      coreCand.length >= Math.ceil(coreTarget.length * 0.65);
  }

  if (!titleMatches) return false;

  // Also extract featured artists embedded in candidateTitle (e.g. "LAMINE YAMAL (feat. La Pantera)")
  const rawCandCombined = `${candidateArtist} ${candidateTitle}`
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!normTargetArtist || (!normCandArtist && !rawCandCombined)) return false;

  if (
    (normCandArtist && (normCandArtist.includes(normTargetArtist) || normTargetArtist.includes(normCandArtist))) ||
    rawCandCombined.includes(normTargetArtist)
  ) {
    return true;
  }

  const ignoredTokens = new Set(['feat', 'with', 'con', 'and', 'the', 'los', 'las', 'del', 'por', 'para', 'una', 'uno']);
  const targetTokens = normTargetArtist
    .split(' ')
    .filter((t) => t.length >= 3 && !ignoredTokens.has(t));
  const candArtistTokens = new Set(
    normCandArtist.split(' ').filter((t) => t.length >= 3 && !ignoredTokens.has(t)),
  );
  const candTokens = new Set(
    rawCandCombined.split(' ').filter((t) => t.length >= 3 && !ignoredTokens.has(t)),
  );
  if (targetTokens.length === 0) return false;
  // Require strict match when target artist is a short article phrase (e.g. "la pantera" vs "acido pantera")
  const hasLeadingArticle = /^(?:la|el|los|las|the)\s+/i.test(normTargetArtist);
  if (hasLeadingArticle && targetTokens.length === 1) {
    return normCandArtist === normTargetArtist || rawCandCombined.includes(normTargetArtist);
  }
  const matchedInArtist = targetTokens.filter((tok) => candArtistTokens.has(tok)).length;
  const matchedInCombined = targetTokens.filter((tok) => candTokens.has(tok)).length;
  if (targetTokens.length === 1) {
    return matchedInCombined === 1;
  }
  return matchedInArtist >= 1 && matchedInCombined >= Math.ceil(targetTokens.length * 0.6);
}

export function getGreetingByHour(hour: number, lang: 'es' | 'en' = 'es'): string {
  if (lang === 'en') {
    if (hour >= 5 && hour < 12) return 'Good morning';
    if (hour >= 12 && hour < 19) return 'Good afternoon';
    return 'Good evening';
  }
  if (hour >= 6 && hour < 13) return 'Buenos días';
  if (hour >= 13 && hour < 20) return 'Buenas tardes';
  return 'Buenas noches';
}

export interface PinnedYouTubeTrack {
  ytVideoId: string;
  altYtVideoIds: string[];
  durationSec: number;
}

export function getPinnedYouTubeTrack(title: string, artist: string): PinnedYouTubeTrack | null {
  const normTitle = normalizeMatchText(title);
  const normArtist = normalizeMatchText(artist);

  if (normTitle.includes('quiero mas') && normArtist.includes('la pantera')) {
    return {
      ytVideoId: 'baieKyREmJQ',
      altYtVideoIds: ['OI-ofZNs5js', 'jQPfH8uj71Q'],
      durationSec: 152,
    };
  }

  if (normTitle.includes('la graciosa') && normArtist.includes('quevedo')) {
    return {
      ytVideoId: 'Kev3r6W4TPo',
      altYtVideoIds: ['XIhVeTBHE8c', '4dpn9FIORh8', 'xebF5OtpDso', 'hboxhxGh4Gg'],
      durationSec: 257,
    };
  }

  return null;
}

