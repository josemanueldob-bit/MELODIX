/*
 * SPDX-License-Identifier: GPL-3.0-or-later
 * Copyright (C) 2026 Colaboradores de MeloDix
 */

import type { Track } from '../types/music';

export interface ParsedImportEntry {
  id: string;
  query: string;
  titleHint: string;
  artistHint: string;
}

export function extractYouTubePlaylistId(raw: string): string | null {
  const input = raw.trim();
  if (!input) return null;

  // Direct playlist IDs (PL..., OLAK5uy_..., UU..., RD..., FL...)
  if (/^(PL|OLAK5uy_|UU|FL|LL)[A-Za-z0-9_-]{8,80}$/.test(input)) {
    return input;
  }

  try {
    const parsed = new URL(input.startsWith('http') ? input : `https://${input}`);
    const host = parsed.hostname.toLowerCase();
    if (
      host.includes('youtube.com') ||
      host.includes('youtu.be') ||
      host.includes('youtube-nocookie.com')
    ) {
      const listParam = parsed.searchParams.get('list')?.trim() ?? '';
      if (/^[A-Za-z0-9_-]{10,80}$/.test(listParam)) {
        return listParam;
      }
    }
  } catch {
    // Not a URL
  }
  return null;
}

export function detectExternalPlaylistUrl(raw: string): 'spotify' | 'apple_music' | null {
  const input = raw.trim();
  if (!input) return null;
  if (/^spotify:(playlist|album):[A-Za-z0-9]{10,40}$/i.test(input)) {
    return 'spotify';
  }
  try {
    const parsed = new URL(input.startsWith('http') ? input : `https://${input}`);
    const host = parsed.hostname.toLowerCase();
    if (host === 'open.spotify.com' && /\/(playlist|album)\/[A-Za-z0-9]{10,40}/i.test(parsed.pathname)) {
      return 'spotify';
    }
    if (host === 'music.apple.com' && /\/(playlist|album)\//i.test(parsed.pathname)) {
      return 'apple_music';
    }
  } catch {
    // Not a URL
  }
  return null;
}

function splitCsvLine(line: string, delimiter: string): string[] {
  const out: string[] = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delimiter && !inQuotes) {
      out.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  out.push(current.trim());
  return out;
}

function parseEntryParts(rawLine: string): { titleHint: string; artistHint: string; query: string } | null {
  const cleaned = rawLine
    .replace(/^\uFEFF/, '')
    .replace(/^\s*(?:\d+[.)\-:]\s+|[-*•·]\s+)/, '')
    .replace(/\s+/g, ' ')
    .trim();

  if (!cleaned || cleaned.length < 2) return null;
  if (/^https?:\/\//i.test(cleaned)) return null;

  const sepMatch = cleaned.match(/^(.+?)\s+[–—-]\s+(.+)$/);
  if (sepMatch) {
    const left = sepMatch[1].trim();
    const right = sepMatch[2].trim();
    if (left && right) {
      return { titleHint: left, artistHint: right, query: `${left} ${right}` };
    }
  }

  return { titleHint: cleaned, artistHint: '', query: cleaned };
}

function toEntries(rawList: Array<{ titleHint: string; artistHint: string; query: string }>): ParsedImportEntry[] {
  const seen = new Set<string>();
  const result: ParsedImportEntry[] = [];
  for (const item of rawList) {
    const q = item.query.replace(/\s+/g, ' ').trim();
    if (!q || q.length < 2) continue;
    const key = q.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push({
      id: `imp-${result.length}-${key.slice(0, 12)}`,
      query: q,
      titleHint: item.titleHint.trim() || q,
      artistHint: item.artistHint.trim(),
    });
    if (result.length >= 250) break;
  }
  return result;
}

export function parsePlaylistImportText(rawText: string, fileName = ''): {
  entries: ParsedImportEntry[];
  suggestedName: string;
} {
  const text = rawText.replace(/^\uFEFF/, '').trim();
  const baseFileName = fileName
    ? fileName.replace(/\.(txt|csv|m3u8?|json)$/i, '').replace(/[_-]+/g, ' ').trim()
    : '';

  if (!text) return { entries: [], suggestedName: baseFileName };

  // 1. JSON export support
  if (text.startsWith('[') || text.startsWith('{')) {
    try {
      const parsed = JSON.parse(text) as unknown;
      const rootObj =
        parsed && typeof parsed === 'object' && !Array.isArray(parsed)
          ? (parsed as { name?: string; title?: string; tracks?: unknown[]; items?: unknown[] })
          : null;
      const list = Array.isArray(parsed)
        ? parsed
        : Array.isArray(rootObj?.tracks)
          ? rootObj.tracks
          : Array.isArray(rootObj?.items)
            ? rootObj.items
            : null;
      if (list) {
        const items: Array<{ titleHint: string; artistHint: string; query: string }> = [];
        for (const row of list) {
          if (typeof row === 'string') {
            const p = parseEntryParts(row);
            if (p) items.push(p);
          } else if (row && typeof row === 'object') {
            const rec = row as {
              track?: { name?: string; title?: string; artists?: Array<{ name?: string }> };
              title?: string;
              name?: string;
              artist?: string;
              artists?: string | Array<string | { name?: string }>;
            };
            const target = rec.track ?? rec;
            const title = String(target.title ?? target.name ?? '').trim();
            let artist = '';
            if (typeof rec.artist === 'string') {
              artist = rec.artist.trim();
            } else if (typeof target.artists === 'string') {
              artist = target.artists.trim();
            } else if (Array.isArray(target.artists)) {
              artist = target.artists
                .map((a) => (typeof a === 'string' ? a : a?.name ?? ''))
                .filter(Boolean)
                .join(', ');
            }
            if (title) {
              items.push({
                titleHint: title,
                artistHint: artist,
                query: artist ? `${title} ${artist}` : title,
              });
            }
          }
        }
        const suggestedName =
          (typeof rootObj?.name === 'string' && rootObj.name.trim()) ||
          (typeof rootObj?.title === 'string' && rootObj.title.trim()) ||
          baseFileName;
        return { entries: toEntries(items), suggestedName };
      }
    } catch {
      // Fall through to text/CSV parsing
    }
  }

  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);

  // 2. M3U / M3U8 support
  if (text.includes('#EXTM3U') || lines.some((l) => l.startsWith('#EXTINF:'))) {
    const items: Array<{ titleHint: string; artistHint: string; query: string }> = [];
    let expectMediaLineAfterExtinf = false;
    for (const line of lines) {
      if (line.startsWith('#EXTINF:')) {
        const commaIdx = line.indexOf(',');
        const label = commaIdx >= 0 ? line.slice(commaIdx + 1).trim() : '';
        const p = parseEntryParts(label);
        if (p) {
          items.push(p);
          expectMediaLineAfterExtinf = true;
        }
      } else if (!line.startsWith('#')) {
        if (expectMediaLineAfterExtinf) {
          expectMediaLineAfterExtinf = false;
          continue;
        }
        if (!/^https?:\/\//i.test(line)) {
          const fileBase =
            line.split(/[\\/]/).pop()?.replace(/\.(mp3|m4a|flac|ogg|wav|opus|aac)$/i, '') ?? '';
          const p = parseEntryParts(fileBase);
          if (p) items.push(p);
        }
      }
    }
    return { entries: toEntries(items), suggestedName: baseFileName };
  }

  // 3. CSV support (Spotify/Exportify, Apple Music, generic title/artist CSV)
  const firstLine = lines[0] ?? '';
  const isCsv =
    fileName.toLowerCase().endsWith('.csv') ||
    /^(track name|title|song|canción|cancion|name)[,;]/i.test(firstLine) ||
    (lines.length >= 2 && (firstLine.includes('","') || firstLine.split(',').length >= 3));

  if (isCsv && lines.length >= 1) {
    const delimiter = firstLine.includes(';') && firstLine.split(';').length > firstLine.split(',').length ? ';' : ',';
    const headerCols = splitCsvLine(firstLine, delimiter).map((c) => c.toLowerCase());
    const titleIdx = headerCols.findIndex((c) =>
      /^(track name|track|title|song|canción|cancion|nombre|name|título|titulo)$/.test(c),
    );
    const artistIdx = headerCols.findIndex((c) =>
      /^(artist name\(s\)|artist name|artists?|artista\(s\)|artista|author)$/.test(c),
    );
    const hasHeader = titleIdx >= 0 || artistIdx >= 0;
    const startRow = hasHeader ? 1 : 0;
    const tCol = titleIdx >= 0 ? titleIdx : 0;
    const aCol = artistIdx >= 0 ? artistIdx : 1;

    const items: Array<{ titleHint: string; artistHint: string; query: string }> = [];
    for (let i = startRow; i < lines.length; i += 1) {
      const cols = splitCsvLine(lines[i], delimiter);
      const t = (cols[tCol] ?? '').trim();
      const a = (cols[aCol] ?? '').replace(/\s*;\s*/g, ', ').replace(/\s+/g, ' ').trim();
      if (!t || /^https?:\/\//i.test(t)) continue;
      items.push({ titleHint: t, artistHint: a, query: a ? `${t} ${a}` : t });
    }
    if (items.length > 0) {
      return { entries: toEntries(items), suggestedName: baseFileName };
    }
  }

  // 4. Plain text lines ("Canción - Artista", "Artista – Canción", or song name)
  const plainItems: Array<{ titleHint: string; artistHint: string; query: string }> = [];
  for (const line of lines) {
    if (line.startsWith('#')) continue;
    const p = parseEntryParts(line);
    if (p) plainItems.push(p);
  }
  return { entries: toEntries(plainItems), suggestedName: baseFileName };
}

function normMatch(s: string): string {
  return s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\p{L}\p{N}\s]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function scoreTrackCandidate(candidate: Track, entry: ParsedImportEntry): number {
  const cTitle = normMatch(candidate.title);
  const cArtist = normMatch(candidate.artist);
  const eTitle = normMatch(entry.titleHint);
  const eArtist = normMatch(entry.artistHint);
  let score = 0;

  if (eTitle) {
    if (cTitle === eTitle) score += 5;
    else if (cTitle.includes(eTitle) || eTitle.includes(cTitle)) score += 3;
    if (eArtist && (cTitle.includes(eArtist) || cArtist.includes(eTitle))) score += 2;
  }
  if (eArtist) {
    if (cArtist === eArtist) score += 5;
    else if (cArtist.includes(eArtist) || eArtist.includes(cArtist)) score += 3;
  }
  if (candidate.ytVideoId) score += 1;
  return score;
}

export async function resolveImportEntries(
  entries: ParsedImportEntry[],
  onProgress?: (done: number, total: number) => void,
  signal?: AbortSignal,
): Promise<{ matched: Track[]; unmatched: ParsedImportEntry[] }> {
  const matched: Track[] = [];
  const unmatched: ParsedImportEntry[] = [];
  const seenIds = new Set<string>();
  const total = entries.length;
  let completed = 0;
  let cursor = 0;
  const concurrency = Math.min(3, Math.max(1, total));

  const worker = async () => {
    while (cursor < total) {
      if (signal?.aborted) break;
      const idx = cursor;
      cursor += 1;
      const entry = entries[idx];
      try {
        const res = await fetch(
          `/api/music/search?q=${encodeURIComponent(entry.query)}&source=all`,
          { signal },
        );
        if (!res.ok) {
          unmatched.push(entry);
        } else {
          const data = (await res.json()) as { tracks?: Track[] };
          const candidates = Array.isArray(data.tracks) ? data.tracks.slice(0, 6) : [];
          if (candidates.length === 0) {
            unmatched.push(entry);
          } else {
            let best = candidates[0];
            let bestScore = scoreTrackCandidate(best, entry);
            for (let i = 1; i < candidates.length; i += 1) {
              const s = scoreTrackCandidate(candidates[i], entry);
              if (s > bestScore) {
                bestScore = s;
                best = candidates[i];
              }
            }
            if (!seenIds.has(best.id)) {
              seenIds.add(best.id);
              matched.push(best);
            }
          }
        }
      } catch {
        if (signal?.aborted) break;
        unmatched.push(entry);
      } finally {
        completed += 1;
        onProgress?.(completed, total);
      }
    }
  };

  await Promise.all(Array.from({ length: concurrency }, () => worker()));
  return { matched, unmatched };
}
