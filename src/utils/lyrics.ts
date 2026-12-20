/*
 * SPDX-License-Identifier: GPL-3.0-or-later
 * Copyright (C) 2026 Colaboradores de MeloDix
 */

import type { LyricLine, LyricWord, LyricsPayload } from '../types/music';

const TIMESTAMP_REGEX = /\[(\d{1,3}):(\d{2})(?:\.(\d{1,3}))?\]/g;
const ENHANCED_WORD_REGEX = /<(\d{1,3}):(\d{2})(?:\.(\d{1,3}))?>/g;
const VOWEL_CHARS = new Set('aeiouáéíóúàèìòùäëïöüâêîôûyAEIOUÁÉÍÓÚÀÈÌÒÙÄËÏÖÜÂÊÎÔÛY');
const SOFT_PUNCT_CHARS = new Set(',;:');
const HARD_PUNCT_CHARS = new Set('.!?…');
const ALL_PUNCT_CHARS = new Set('.,!?;:…\'"()-');
const CHAR_GROUP_CACHE = new WeakMap<LyricLine, WordCharGroup[]>();

export const PRO_LYRICS_STORAGE_KEY = 'melodix_lyrics_pro_v1';

function toSeconds(minRaw: string, secRaw: string, fracRaw?: string): number {
  const mins = Number(minRaw);
  const secs = Number(secRaw);
  let frac = 0;
  if (fracRaw) {
    const len = fracRaw.length;
    const rawNum = Number(fracRaw);
    frac = len === 1 ? rawNum * 0.1 : len === 2 ? rawNum * 0.01 : rawNum * 0.001;
  }
  if (!Number.isFinite(mins) || !Number.isFinite(secs) || !Number.isFinite(frac)) {
    return NaN;
  }
  return mins * 60 + secs + frac;
}

function estimateWordWeight(word: string): number {
  const len = word.length;
  if (len === 0) return 0.4;
  let vowels = 0;
  for (let i = 0; i < len; i += 1) {
    if (VOWEL_CHARS.has(word[i])) vowels += 1;
  }
  const syllables = vowels > 0 ? vowels : Math.max(1, Math.round(len * 0.4));
  let weight = len * 0.68 + syllables * 0.72;
  const lastChar = word[len - 1];
  if (SOFT_PUNCT_CHARS.has(lastChar)) weight += 0.9;
  else if (HARD_PUNCT_CHARS.has(lastChar)) weight += 1.25;
  return weight > 0.85 ? weight : 0.85;
}

function parseEnhancedWords(rawContent: string, lineStartSec: number): {
  cleanText: string;
  words: LyricWord[];
  hasWordTiming: boolean;
} {
  // Fast path: standard LRC lines (95%+ of songs) have no '<' character
  if (rawContent.indexOf('<') === -1) {
    return {
      cleanText: rawContent.trim(),
      words: [],
      hasWordTiming: false,
    };
  }

  ENHANCED_WORD_REGEX.lastIndex = 0;
  const matches: Array<{ index: number; end: number; timeSec: number }> = [];
  let execMatch: RegExpExecArray | null;
  while ((execMatch = ENHANCED_WORD_REGEX.exec(rawContent)) !== null) {
    const segTime = toSeconds(execMatch[1], execMatch[2], execMatch[3]);
    if (Number.isFinite(segTime)) {
      matches.push({
        index: execMatch.index,
        end: execMatch.index + execMatch[0].length,
        timeSec: segTime,
      });
    }
  }

  if (matches.length === 0) {
    return {
      cleanText: rawContent.trim(),
      words: [],
      hasWordTiming: false,
    };
  }

  const rawSegments: Array<{ timeSec: number; text: string }> = [];
  if (matches[0].index > 0) {
    const leading = rawContent.slice(0, matches[0].index).trim();
    if (leading) {
      rawSegments.push({ timeSec: lineStartSec, text: leading });
    }
  }

  for (let i = 0; i < matches.length; i += 1) {
    const m = matches[i];
    const endIdx = i + 1 < matches.length ? matches[i + 1].index : rawContent.length;
    const segText = rawContent.slice(m.end, endIdx).trim();
    if (segText) {
      rawSegments.push({ timeSec: m.timeSec, text: segText });
    }
  }

  if (rawSegments.length === 0) {
    return {
      cleanText: '',
      words: [],
      hasWordTiming: false,
    };
  }

  const words: LyricWord[] = new Array(rawSegments.length);
  const textParts: string[] = new Array(rawSegments.length);
  for (let i = 0; i < rawSegments.length; i += 1) {
    const seg = rawSegments[i];
    const nextStart = i + 1 < rawSegments.length ? rawSegments[i + 1].timeSec : seg.timeSec + 0.55;
    words[i] = {
      timeSec: seg.timeSec,
      endSec: Math.max(seg.timeSec + 0.12, nextStart),
      text: seg.text,
    };
    textParts[i] = seg.text;
  }

  return {
    cleanText: textParts.join(' '),
    words,
    hasWordTiming: true,
  };
}

function buildEstimatedWords(text: string, startSec: number, endSec: number): LyricWord[] {
  const len = text.length;
  if (len === 0) return [];

  // Single-pass whitespace tokenizer (avoids regex split + filter allocations)
  const tokens: string[] = [];
  const weights: number[] = [];
  let sumWeights = 0;
  let start = -1;
  for (let i = 0; i <= len; i += 1) {
    const chCode = i < len ? text.charCodeAt(i) : 32;
    const isSpace = chCode === 32 || chCode === 9 || chCode === 10 || chCode === 13;
    if (!isSpace && start === -1) {
      start = i;
    } else if (isSpace && start !== -1) {
      const tok = text.slice(start, i);
      tokens.push(tok);
      const w = estimateWordWeight(tok);
      weights.push(w);
      sumWeights += w;
      start = -1;
    }
  }

  const count = tokens.length;
  if (count === 0) return [];
  const totalDur = Math.max(0.45, endSec - startSec);
  const invSum = totalDur / (sumWeights || 1);
  const hardEnd = startSec + totalDur;

  const words: LyricWord[] = new Array(count);
  let cursor = startSec;
  for (let idx = 0; idx < count; idx += 1) {
    const wordStart = cursor;
    const nextCursor = idx === count - 1 ? hardEnd : Math.min(hardEnd, cursor + weights[idx] * invSum);
    cursor = nextCursor;
    words[idx] = {
      timeSec: wordStart,
      endSec: nextCursor > wordStart + 0.08 ? nextCursor : wordStart + 0.08,
      text: tokens[idx],
    };
  }
  return words;
}

export function parseLrc(
  rawLrc: string | null | undefined,
  fallbackDurationSec?: number,
): LyricLine[] {
  if (!rawLrc || rawLrc.length === 0) return [];

  const parsed: LyricLine[] = [];
  let lrcOffsetSec = 0;
  const totalLen = rawLrc.length;
  let lineStart = 0;

  while (lineStart < totalLen) {
    let lineEnd = rawLrc.indexOf('\n', lineStart);
    if (lineEnd === -1) lineEnd = totalLen;
    let effectiveEnd = lineEnd;
    if (effectiveEnd > lineStart && rawLrc.charCodeAt(effectiveEnd - 1) === 13) {
      effectiveEnd -= 1;
    }

    if (effectiveEnd > lineStart) {
      const line = rawLrc.slice(lineStart, effectiveEnd);
      if (line.charCodeAt(0) === 91 || line.indexOf('[') !== -1) {
        const offsetMatch = line.match(/^\[offset:\s*([+-]?\d+)\s*\]$/i);
        if (offsetMatch) {
          const parsedMs = Number(offsetMatch[1]);
          if (Number.isFinite(parsedMs)) {
            lrcOffsetSec = Math.max(-30, Math.min(30, parsedMs / 1000));
          }
          lineStart = lineEnd + 1;
          continue;
        }
        TIMESTAMP_REGEX.lastIndex = 0;
        let lastTagEnd = 0;
        const times: number[] = [];
        let m: RegExpExecArray | null;
        while ((m = TIMESTAMP_REGEX.exec(line)) !== null) {
          const t = toSeconds(m[1], m[2], m[3]);
          if (Number.isFinite(t)) {
            times.push(t);
          }
          lastTagEnd = m.index + m[0].length;
        }
        if (times.length > 0 && lastTagEnd < line.length) {
          const contentRaw = line.slice(lastTagEnd);
          const trimmed = contentRaw.trim();
          if (trimmed.length > 0) {
            const enhanced =
              trimmed.indexOf('<') === -1
                ? { cleanText: trimmed, words: [], hasWordTiming: false }
                : parseEnhancedWords(trimmed, times[0]);
            if (enhanced.cleanText) {
              for (let i = 0; i < times.length; i += 1) {
                parsed.push({
                  timeSec: times[i],
                  text: enhanced.cleanText,
                  words: enhanced.hasWordTiming ? enhanced.words : undefined,
                  hasWordTiming: enhanced.hasWordTiming,
                });
              }
            }
          }
        }
      }
    }
    lineStart = lineEnd + 1;
  }

  if (parsed.length === 0) return [];
  // Per LRC spec, positive [offset:+1000] shifts lyrics earlier by 1.0s
  if (lrcOffsetSec !== 0) {
    for (let i = 0; i < parsed.length; i += 1) {
      const shifted = Math.max(0, parsed[i].timeSec - lrcOffsetSec);
      parsed[i].timeSec = shifted;
      if (parsed[i].words) {
        for (const w of parsed[i].words!) {
          w.timeSec = Math.max(0, w.timeSec - lrcOffsetSec);
          w.endSec = Math.max(w.timeSec + 0.08, w.endSec - lrcOffsetSec);
        }
      }
    }
  }
  parsed.sort((a, b) => a.timeSec - b.timeSec);

  // Compute natural line end times & syllable-weighted word timings for smooth letter-by-letter sweep
  for (let i = 0; i < parsed.length; i += 1) {
    const line = parsed[i];
    const nextLine = parsed[i + 1];
    const charCount = Math.max(1, line.text.length);
    const naturalCap = Math.min(8.5, Math.max(1.5, charCount * 0.115 + 0.9));

    if (line.hasWordTiming && line.words && line.words.length > 0) {
      const lastWord = line.words[line.words.length - 1];
      const maxEnd = nextLine ? Math.max(line.timeSec + 0.35, nextLine.timeSec - 0.08) : lastWord.endSec;
      line.endSec = Math.min(maxEnd, Math.max(lastWord.endSec, line.timeSec + 0.5));
      continue;
    }

    let rawEnd: number;
    if (nextLine) {
      const gap = nextLine.timeSec - line.timeSec;
      rawEnd = gap > 0.35 ? nextLine.timeSec - 0.16 : nextLine.timeSec;
      if (rawEnd > line.timeSec + naturalCap) rawEnd = line.timeSec + naturalCap;
    } else if (fallbackDurationSec && fallbackDurationSec > line.timeSec + 0.5) {
      rawEnd = Math.min(fallbackDurationSec, line.timeSec + naturalCap);
    } else {
      rawEnd = line.timeSec + Math.min(4.8, naturalCap);
    }

    const endSec = rawEnd > line.timeSec + 0.55 ? rawEnd : line.timeSec + 0.55;
    line.endSec = endSec;
    line.words = buildEstimatedWords(line.text, line.timeSec, endSec);
  }

  return parsed;
}

export interface CharTiming {
  ch: string;
  startSec: number;
  endSec: number;
}

export interface WordCharGroup {
  wordIndex: number;
  chars: CharTiming[];
}

export function getLineWordCharGroups(line: LyricLine): WordCharGroup[] {
  const cached = CHAR_GROUP_CACHE.get(line);
  if (cached) return cached;

  const words =
    line.words && line.words.length > 0
      ? line.words
      : buildEstimatedWords(line.text, line.timeSec, line.endSec ?? line.timeSec + 3.0);

  const groups: WordCharGroup[] = new Array(words.length);
  for (let wordIndex = 0; wordIndex < words.length; wordIndex += 1) {
    const word = words[wordIndex];
    const graphemes = Array.from(word.text);
    const total = graphemes.length || 1;
    const dur = Math.max(0.08, word.endSec - word.timeSec);
    const weights = new Array<number>(graphemes.length);
    let sum = 0;

    for (let i = 0; i < graphemes.length; i += 1) {
      const ch = graphemes[i];
      const w = VOWEL_CHARS.has(ch) ? 1.2 : ALL_PUNCT_CHARS.has(ch) ? 0.55 : 0.92;
      weights[i] = w;
      sum += w;
    }

    const invSum = dur / (sum || total);
    const chars: CharTiming[] = new Array(graphemes.length);
    let cursor = word.timeSec;
    for (let idx = 0; idx < graphemes.length; idx += 1) {
      const startSec = cursor;
      const endSec = idx === graphemes.length - 1 ? word.endSec : cursor + weights[idx] * invSum;
      cursor = endSec;
      chars[idx] = {
        ch: graphemes[idx],
        startSec,
        endSec: endSec > startSec + 0.015 ? endSec : startSec + 0.015,
      };
    }

    groups[wordIndex] = { wordIndex, chars };
  }

  CHAR_GROUP_CACHE.set(line, groups);
  return groups;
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

export function loadProLyricsPref(): boolean {
  if (typeof window === 'undefined') return true;
  try {
    const raw = window.localStorage.getItem(PRO_LYRICS_STORAGE_KEY);
    if (raw === null) return true;
    return raw === '1' || raw === 'true';
  } catch {
    return true;
  }
}

export function saveProLyricsPref(enabled: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(PRO_LYRICS_STORAGE_KEY, enabled ? '1' : '0');
  } catch {
    // Ignore storage quota errors
  }
}

const LYRICS_CACHE_MAX = 40;
const LYRICS_CACHE_TTL_MS = 30 * 60 * 1000;
const lyricsMemoryCache = new Map<string, { payload: LyricsPayload; atMs: number }>();
const lyricsInFlight = new Map<string, Promise<LyricsPayload>>();
const lyricsListeners = new Set<() => void>();

function buildLyricsCacheKey(title: string, artist: string, album?: string): string {
  return `${title.trim().toLowerCase()}||${artist.trim().toLowerCase()}||${(album ?? '').trim().toLowerCase()}`;
}

export function subscribeLyricsCache(listener: () => void): () => void {
  lyricsListeners.add(listener);
  return () => {
    lyricsListeners.delete(listener);
  };
}

export function getCachedLyrics(
  title: string | undefined,
  artist?: string,
  album?: string,
): LyricsPayload | null {
  if (!title?.trim()) return null;
  const key = buildLyricsCacheKey(title, artist ?? '', album);
  const hit = lyricsMemoryCache.get(key);
  if (!hit) return null;
  if (Date.now() - hit.atMs > LYRICS_CACHE_TTL_MS) {
    lyricsMemoryCache.delete(key);
    return null;
  }
  return hit.payload;
}

export function setCachedLyrics(
  title: string,
  artist: string,
  payload: LyricsPayload,
  album?: string,
): void {
  if (!title.trim()) return;
  const key = buildLyricsCacheKey(title, artist, album);
  if (lyricsMemoryCache.has(key)) {
    lyricsMemoryCache.delete(key);
  }
  lyricsMemoryCache.set(key, { payload, atMs: Date.now() });
  while (lyricsMemoryCache.size > LYRICS_CACHE_MAX) {
    const oldestKey = lyricsMemoryCache.keys().next().value;
    if (oldestKey === undefined) break;
    lyricsMemoryCache.delete(oldestKey);
  }
  for (const listener of lyricsListeners) {
    listener();
  }
}

export async function fetchLyricsCached(
  title: string,
  artist: string,
  album?: string,
  durationSec?: number,
): Promise<LyricsPayload> {
  const cleanTitle = title.trim();
  const cleanArtist = artist.trim();
  const cleanAlbum = (album ?? '').trim();
  const validDuration =
    typeof durationSec === 'number' && Number.isFinite(durationSec) && durationSec >= 15
      ? Math.round(durationSec)
      : 0;
  const cached = getCachedLyrics(cleanTitle, cleanArtist, cleanAlbum);
  const cachedDurationMismatch =
    cached &&
    validDuration > 0 &&
    typeof cached.matchedDurationSec === 'number' &&
    cached.matchedDurationSec > 0 &&
    Math.abs(cached.matchedDurationSec - validDuration) >= 3;
  if (cached && !cachedDurationMismatch) return cached;

  const baseKey = buildLyricsCacheKey(cleanTitle, cleanArtist, cleanAlbum);
  const inFlightKey = validDuration > 0 ? `${baseKey}||${validDuration}` : baseKey;
  const existing = lyricsInFlight.get(inFlightKey);
  if (existing) return existing;

  const params = new URLSearchParams({ track: cleanTitle });
  if (cleanArtist) params.set('artist', cleanArtist);
  if (cleanAlbum) params.set('album', cleanAlbum);
  if (validDuration > 0) params.set('duration', String(validDuration));

  const req = fetch(`/api/music/lyrics?${params.toString()}`)
    .then(async (res) => {
      const data = (await res.json()) as LyricsPayload;
      if (!data.error) {
        setCachedLyrics(cleanTitle, cleanArtist, data, cleanAlbum);
      }
      return data;
    })
    .finally(() => {
      lyricsInFlight.delete(inFlightKey);
    });

  lyricsInFlight.set(inFlightKey, req);
  return req;
}

export function prefetchLyricsForTrack(
  track: { title?: string; artist?: string; album?: string; durationSec?: number } | null | undefined,
): void {
  if (!track?.title?.trim()) return;
  const cached = getCachedLyrics(track.title, track.artist, track.album);
  const dur =
    typeof track.durationSec === 'number' && Number.isFinite(track.durationSec) && track.durationSec >= 15
      ? Math.round(track.durationSec)
      : 0;
  const mismatch =
    cached &&
    dur > 0 &&
    typeof cached.matchedDurationSec === 'number' &&
    cached.matchedDurationSec > 0 &&
    Math.abs(cached.matchedDurationSec - dur) >= 3;
  if (cached && !mismatch) return;
  void fetchLyricsCached(track.title, track.artist ?? '', track.album, dur || undefined).catch(() => {});
}

