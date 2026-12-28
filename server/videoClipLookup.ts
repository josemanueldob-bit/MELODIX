/*
 * SPDX-License-Identifier: GPL-3.0-or-later
 * Copyright (C) 2026 Colaboradores de MeloDix
 */

import type { Express, Request, Response } from 'express';

const CACHE_TTL_MS = 12 * 60 * 60 * 1000;
const NEGATIVE_CACHE_TTL_MS = 30 * 60 * 1000;
const MAX_CACHE_ENTRIES = 400;
const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

interface VideoClipResult {
  found: boolean;
  ytVideoId: string | null;
  title?: string;
  channel?: string;
  thumbnailUrl?: string;
  durationSec?: number;
}

interface CacheEntry {
  result: VideoClipResult;
  expiresAt: number;
}

function normalizeText(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function compactAlnum(value: string): string {
  return normalizeText(value).replace(/\s+/g, '');
}

function parseLengthSec(text: string | undefined): number {
  if (!text) return 0;
  const parts = text.split(':').map((n) => Number(n.trim()));
  if (parts.some((n) => !Number.isFinite(n))) return 0;
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  return 0;
}

function extractArtistTokens(rawArtist: string): string[] {
  const parts = rawArtist
    .split(/,|&|\/|\bfeat\.?\b|\bft\.?\b|\bwith\b|\bcon\b|\bx\b|\by\b|\band\b/i)
    .map((p) => normalizeText(p))
    .filter((p) => p.length >= 2);
  const full = normalizeText(rawArtist);
  const set = new Set<string>(parts);
  if (full.length >= 2) set.add(full);
  return Array.from(set);
}

function stripChannelSuffixes(channelName: string): string {
  return normalizeText(
    channelName
      .replace(/\bvevo\b/gi, '')
      .replace(/\bofficial\b/gi, '')
      .replace(/\boficial\b/gi, '')
      .replace(/\bmusic\b/gi, '')
      .replace(/\bmusica\b/gi, '')
      .replace(/\brecords\b/gi, '')
      .replace(/\btv\b/gi, '')
      .replace(/\bchannel\b/gi, ''),
  );
}

function channelBelongsToArtist(
  channelName: string,
  artistTokens: string[],
): { matches: boolean; exact: boolean; isVevo: boolean } {
  const rawNorm = normalizeText(channelName);
  const isVevo = /\bvevo\b/i.test(channelName) || compactAlnum(channelName).endsWith('vevo');
  const cleanedChannel = stripChannelSuffixes(channelName);
  const compactChannel = compactAlnum(cleanedChannel);
  const compactRaw = compactAlnum(channelName);

  if (!compactChannel && !compactRaw) {
    return { matches: false, exact: false, isVevo: false };
  }

  // Reject Topic auto-generated static album-art channels
  if (/\btopic\b/.test(rawNorm)) {
    return { matches: false, exact: false, isVevo: false };
  }

  // Reject obvious fan / compilation / random uploader channels
  if (
    /\b(fans?|fandom|fanpage|parodia|parody|cover|karaoke|lyrics?|letras?|reacts?|reaccion|reaction|vlog|podcast|clips?|tv\s*show|entrevista|interview|tributo|tribute|remixes|mixes|compilation|recopilacion|hits|playlist|radio|noticias|news|edits?|tiktok|shorts?)\b/.test(
      rawNorm,
    )
  ) {
    return { matches: false, exact: false, isVevo: false };
  }

  for (const token of artistTokens) {
    const compactArtist = compactAlnum(token);
    if (compactArtist.length < 3) continue;

    // Exact match after stripping VEVO / Official / Music
    if (cleanedChannel === token || compactChannel === compactArtist) {
      return { matches: true, exact: true, isVevo };
    }

    // Channel like "QuevedoVEVO" or "ElvisCrespoVEVO"
    if (isVevo && (compactRaw === `${compactArtist}vevo` || compactRaw.startsWith(`${compactArtist}vevo`))) {
      return { matches: true, exact: true, isVevo: true };
    }

    // Word-boundary artist name inside a short official label/artist channel name
    if (
      cleanedChannel.length <= token.length + 14 &&
      (new RegExp(`(^|\\s)${token.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(\\s|$)`).test(cleanedChannel))
    ) {
      return { matches: true, exact: false, isVevo };
    }
  }

  return { matches: false, exact: false, isVevo: false };
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function scoreCandidate(
  videoTitle: string,
  channelName: string,
  durSec: number,
  targetTitle: string,
  artistTokens: string[],
  targetDurationSec: number,
  isVerifiedBadge: boolean,
): number {
  const normVTitle = normalizeText(videoTitle);
  const normTitle = normalizeText(targetTitle);

  if (!normTitle) return -100;

  // Word-boundary match so short titles never match unrelated songs
  const titleRegex = new RegExp(`(^|\\s)${escapeRegex(normTitle)}(\\s|$)`);
  if (!titleRegex.test(normVTitle)) return -100;

  // HARD REQUIREMENT: the channel MUST belong to the actual artist(s)!
  const ownerCheck = channelBelongsToArtist(channelName, artistTokens);
  if (!ownerCheck.matches) {
    return -100;
  }

  // HARD REQUIREMENT: title must explicitly declare an official music video clip
  // (rejects static album-art / plain title uploads such as "El Reloj - SOLVERA")
  const hasExplicitVideoMarker =
    /\b(official music video|video oficial|videoclip oficial|official video|videoclip|video clip|video musical|official mv|mv)\b/.test(
      normVTitle,
    );
  if (!hasExplicitVideoMarker) {
    return -85;
  }

  // Reject junk / non-music-video / fan-made uploads even on artist channel
  if (
    /\b(shorts?|reaction|reaccion|tutorial|karaoke|instrumental|8d audio|slowed|reverb|nightcore|sped up|full album|album completo|playlist|1 hour|1 hora|behind the scenes|detras de camaras|making of|teaser|trailer|preview|adelanto|snippet|entrevista|interview|vlog|unboxing|challenge|tiktok|baile|dance practice|coreografia|parodia|parody|tributo|tribute|fan\s*made|fanmade|unofficial|no oficial|amv|gmv|extended|loop)\b/.test(
      normVTitle,
    )
  ) {
    return -100;
  }

  // Reject static lyric / official audio / visualizer-only tracks (show HD cover art instead)
  if (
    /\b(lyric|lyrics|letra|official audio|audio oficial|audio|visualizer|visualiser)\b/.test(normVTitle) &&
    !/\b(official music video|video oficial|videoclip oficial|official video|videoclip|video clip)\b/.test(
      normVTitle,
    )
  ) {
    return -80;
  }

  // Reject live / acoustic / cover / remix unless target title asks for it
  if (
    /\b(cover|acoustic|acustico|en vivo|live|concert|concierto|session|sesiones)\b/.test(normVTitle) &&
    !/\b(live|en vivo|acoustic|acustico|cover|session)\b/.test(normTitle)
  ) {
    return -80;
  }
  if (/\bremix\b/.test(normVTitle) && !/\bremix\b/.test(normTitle)) {
    return -80;
  }

  // Duration sanity (allow longer cinematic intros/outros for official artist videos)
  if (durSec < 60 || durSec > 660) {
    return -90;
  }
  const hasStrongOfficialMarker =
    /\b(official music video|video oficial|videoclip oficial|official video|videoclip|video clip|official mv)\b/.test(
      normVTitle,
    );
  if (targetDurationSec > 0) {
    const diff = durSec - targetDurationSec;
    if (diff < -25) {
      return -80;
    }
    const maxExtra = ownerCheck.exact && hasStrongOfficialMarker ? 240 : 95;
    if (diff > maxExtra) {
      return -80;
    }
  }

  const artistInTitle = artistTokens.some((tok) => {
    if (tok.length < 3) return false;
    return new RegExp(`(^|\\s)${escapeRegex(tok)}(\\s|$)`).test(normVTitle);
  });

  // Require either exact/VEVO artist channel OR artist name explicitly in the video title
  if (!ownerCheck.exact && !ownerCheck.isVevo && !artistInTitle) {
    return -80;
  }

  let score = 60;
  if (ownerCheck.exact) score += 25;
  if (ownerCheck.isVevo) score += 20;
  if (isVerifiedBadge) score += 20;
  if (/\b(official music video|video oficial|videoclip oficial|official video|videoclip|video clip|official mv)\b/.test(normVTitle)) {
    score += 30;
  }
  if (artistInTitle) {
    score += 12;
  }
  if (targetDurationSec > 0) {
    const diff = durSec - targetDurationSec;
    if (diff >= -10 && diff <= 55) score += 15;
  }

  return score;
}

interface YtSearchPayload {
  contents?: {
    twoColumnSearchResultsRenderer?: {
      primaryContents?: {
        sectionListRenderer?: {
          contents?: Array<{
            itemSectionRenderer?: {
              contents?: Array<{
                videoRenderer?: {
                  videoId?: string;
                  title?: { runs?: Array<{ text?: string }> };
                  longBylineText?: { runs?: Array<{ text?: string }> };
                  ownerText?: { runs?: Array<{ text?: string }> };
                  ownerBadges?: Array<{
                    metadataBadgeRenderer?: {
                      style?: string;
                      tooltip?: string;
                    };
                  }>;
                  lengthText?: { simpleText?: string };
                };
              }>;
            };
          }>;
        };
      };
    };
  };
}

async function searchOfficialMusicVideo(
  title: string,
  artist: string,
  durationSec: number,
): Promise<VideoClipResult> {
  const artistTokens = extractArtistTokens(artist);
  if (artistTokens.length === 0) {
    return { found: false, ytVideoId: null };
  }

  const query = `${artist} ${title} video oficial`.trim();
  const res = await fetch('https://www.youtube.com/youtubei/v1/search?prettyPrint=false', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'User-Agent': USER_AGENT,
      Accept: 'application/json',
    },
    body: JSON.stringify({
      context: {
        client: {
          clientName: 'WEB',
          clientVersion: '2.20250101.00.00',
          hl: 'es',
          gl: 'ES',
        },
      },
      query,
    }),
    signal: AbortSignal.timeout(5500),
  });

  if (!res.ok) {
    throw new Error(`HTTP ${res.status}`);
  }

  const payload = (await res.json()) as YtSearchPayload;
  const sections =
    payload.contents?.twoColumnSearchResultsRenderer?.primaryContents?.sectionListRenderer
      ?.contents ?? [];

  let best: {
    score: number;
    ytVideoId: string;
    title: string;
    channel: string;
    thumbnailUrl: string;
    durationSec: number;
  } | null = null;

  for (const sec of sections) {
    for (const item of sec.itemSectionRenderer?.contents ?? []) {
      const v = item.videoRenderer;
      if (!v?.videoId || !/^[A-Za-z0-9_-]{11}$/.test(v.videoId)) continue;
      const vTitle = (v.title?.runs ?? []).map((r) => r.text ?? '').join('').trim();
      const channel =
        (v.ownerText?.runs ?? v.longBylineText?.runs ?? []).map((r) => r.text ?? '').join('').trim();
      const isVerifiedBadge = Boolean(
        v.ownerBadges?.some((b) => {
          const style = b.metadataBadgeRenderer?.style || '';
          return style.includes('VERIFIED') || style.includes('ARTIST');
        }),
      );
      const dur = parseLengthSec(v.lengthText?.simpleText);
      const score = scoreCandidate(
        vTitle,
        channel,
        dur,
        title,
        artistTokens,
        durationSec,
        isVerifiedBadge,
      );
      // Strict threshold: only accept genuinely high-confidence official artist videos
      if (score < 85) continue;
      if (!best || score > best.score) {
        best = {
          score,
          ytVideoId: v.videoId,
          title: vTitle,
          channel,
          thumbnailUrl: `https://i.ytimg.com/vi/${v.videoId}/maxresdefault.jpg`,
          durationSec: dur,
        };
      }
    }
  }

  if (!best) {
    return { found: false, ytVideoId: null };
  }

  return {
    found: true,
    ytVideoId: best.ytVideoId,
    title: best.title,
    channel: best.channel,
    thumbnailUrl: best.thumbnailUrl,
    durationSec: best.durationSec > 0 ? best.durationSec : undefined,
  };
}

interface CaptionCue {
  timeSec: number;
  text: string;
}

interface VideoClipSyncResult {
  matched: boolean;
  offsetSec: number;
  matchCount: number;
  source: 'captions' | 'none';
}

interface CaptionCacheEntry {
  cues: CaptionCue[];
  expiresAt: number;
}

const CAPTION_STOP_TOKENS = new Set([
  'music',
  'musica',
  'instrumental',
  'applause',
  'cheering',
  'singing',
  'intro',
  'outro',
  'chorus',
  'verse',
]);

function tokenizeLyricLine(text: string): string[] {
  const cleaned = text
    .replace(/\[[^\]]*\]|\([^)]*\)|♪|♫/g, ' ')
    .trim();
  const norm = normalizeText(cleaned);
  if (!norm) return [];
  return norm
    .split(' ')
    .filter((tok) => tok.length >= 2 && !CAPTION_STOP_TOKENS.has(tok));
}

function lyricTokenSimilarity(a: string[], b: string[]): number {
  if (a.length < 2 || b.length < 2) return 0;
  const setA = new Set(a);
  const setB = new Set(b);
  let overlap = 0;
  for (const tok of setA) {
    if (setB.has(tok)) overlap += 1;
  }
  if (overlap < 2) return 0;
  const minLen = Math.min(setA.size, setB.size);
  const unionLen = setA.size + setB.size - overlap;
  const containment = overlap / minLen;
  const jaccard = overlap / unionLen;
  return containment * 0.65 + jaccard * 0.35;
}

function parseJson3Captions(raw: unknown): CaptionCue[] {
  const events = (raw as { events?: Array<{ tStartMs?: number; segs?: Array<{ utf8?: string }> }> })?.events;
  if (!Array.isArray(events)) return [];
  const cues: CaptionCue[] = [];
  for (const ev of events) {
    if (typeof ev.tStartMs !== 'number' || !Array.isArray(ev.segs)) continue;
    const text = ev.segs
      .map((s) => (typeof s.utf8 === 'string' ? s.utf8 : ''))
      .join('')
      .replace(/\s+/g, ' ')
      .trim();
    if (!text || text.length < 3) continue;
    if (tokenizeLyricLine(text).length < 2) continue;
    cues.push({
      timeSec: ev.tStartMs / 1000,
      text,
    });
  }
  return cues;
}

function extractCaptionTracksFromWatchHtml(html: string): Array<{ baseUrl?: string; kind?: string; languageCode?: string }> {
  const marker = '"captionTracks":';
  const idx = html.indexOf(marker);
  if (idx === -1) return [];
  const start = html.indexOf('[', idx + marker.length);
  if (start === -1) return [];
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = start; i < html.length && i < start + 60_000; i += 1) {
    const ch = html[i];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }
    if (ch === '"') inString = true;
    else if (ch === '[') depth += 1;
    else if (ch === ']') {
      depth -= 1;
      if (depth === 0) {
        try {
          const parsed = JSON.parse(html.slice(start, i + 1));
          return Array.isArray(parsed) ? parsed : [];
        } catch {
          return [];
        }
      }
    }
  }
  return [];
}

async function fetchYouTubeCaptions(ytVideoId: string): Promise<CaptionCue[]> {
  let tracks: Array<{ baseUrl?: string; kind?: string; languageCode?: string }> = [];

  const clients = [
    { clientName: 'WEB', clientVersion: '2.20250101.00.00', hl: 'es', gl: 'ES' },
    { clientName: 'IOS', clientVersion: '19.45.4', hl: 'en', gl: 'US' },
  ];

  for (const client of clients) {
    try {
      const res = await fetch('https://www.youtube.com/youtubei/v1/player?prettyPrint=false', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'User-Agent': USER_AGENT,
          Accept: 'application/json',
        },
        body: JSON.stringify({
          context: { client },
          videoId: ytVideoId,
        }),
        signal: AbortSignal.timeout(4000),
      });
      if (!res.ok) continue;
      const data = (await res.json()) as {
        captions?: {
          playerCaptionsTracklistRenderer?: {
            captionTracks?: Array<{ baseUrl?: string; kind?: string; languageCode?: string }>;
          };
        };
      };
      const found = data?.captions?.playerCaptionsTracklistRenderer?.captionTracks;
      if (Array.isArray(found) && found.length > 0) {
        tracks = found;
        break;
      }
    } catch {
      // Try next client
    }
  }

  if (tracks.length === 0) {
    try {
      const htmlRes = await fetch(`https://www.youtube.com/watch?v=${encodeURIComponent(ytVideoId)}`, {
        headers: {
          'User-Agent': USER_AGENT,
          'Accept-Language': 'es-ES,es;q=0.9,en-US;q=0.8,en;q=0.7',
        },
        signal: AbortSignal.timeout(4500),
      });
      if (htmlRes.ok) {
        const html = await htmlRes.text();
        tracks = extractCaptionTracksFromWatchHtml(html);
      }
    } catch {
      // Silent fallback
    }
  }

  const isAllowedCaptionUrl = (raw: string): boolean => {
    try {
      const u = new URL(raw);
      if (u.protocol !== 'https:' || u.username || u.password) return false;
      const host = u.hostname.toLowerCase();
      return host === 'youtube.com' || host.endsWith('.youtube.com') || host === 'googlevideo.com' || host.endsWith('.googlevideo.com');
    } catch {
      return false;
    }
  };

  const usable = tracks
    .filter((t): t is { baseUrl: string; kind?: string; languageCode?: string } => typeof t.baseUrl === 'string' && isAllowedCaptionUrl(t.baseUrl))
    .sort((a, b) => {
      // Prefer manual (non-ASR) captions over auto-generated ones
      const aAsr = a.kind === 'asr' ? 1 : 0;
      const bAsr = b.kind === 'asr' ? 1 : 0;
      return aAsr - bAsr;
    });

  for (const track of usable.slice(0, 2)) {
    try {
      const sep = track.baseUrl.includes('?') ? '&' : '?';
      const captionUrl = /[?&]fmt=/.test(track.baseUrl)
        ? track.baseUrl
        : `${track.baseUrl}${sep}fmt=json3`;
      const capRes = await fetch(captionUrl, {
        headers: { 'User-Agent': USER_AGENT },
        signal: AbortSignal.timeout(4000),
      });
      if (!capRes.ok) continue;
      const json = await capRes.json();
      const cues = parseJson3Captions(json);
      if (cues.length >= 4) return cues;
    } catch {
      // Try next track
    }
  }

  return [];
}

function estimateOffsetFromCaptions(
  lyrics: Array<{ timeSec: number; text: string }>,
  cues: CaptionCue[],
): VideoClipSyncResult {
  if (lyrics.length < 3 || cues.length < 3) {
    return { matched: false, offsetSec: 0, matchCount: 0, source: 'none' };
  }

  const lyricTokens = lyrics
    .map((line) => ({ timeSec: line.timeSec, tokens: tokenizeLyricLine(line.text) }))
    .filter((entry) => entry.tokens.length >= 2);
  const cueTokens = cues
    .map((cue) => ({ timeSec: cue.timeSec, tokens: tokenizeLyricLine(cue.text) }))
    .filter((entry) => entry.tokens.length >= 2);

  if (lyricTokens.length < 3 || cueTokens.length < 3) {
    return { matched: false, offsetSec: 0, matchCount: 0, source: 'none' };
  }

  const diffs: Array<{ diff: number; score: number }> = [];
  for (const line of lyricTokens) {
    let bestScore = 0;
    let bestDiff = 0;
    for (const cue of cueTokens) {
      const diff = cue.timeSec - line.timeSec;
      if (diff < -60 || diff > 180) continue;
      const sim = lyricTokenSimilarity(line.tokens, cue.tokens);
      if (sim > bestScore) {
        bestScore = sim;
        bestDiff = diff;
      }
    }
    if (bestScore >= 0.58) {
      diffs.push({ diff: bestDiff, score: bestScore });
    }
  }

  if (diffs.length < 2) {
    return { matched: false, offsetSec: 0, matchCount: 0, source: 'none' };
  }

  // Find the largest agreeing cluster within ±2.5s
  let bestCluster: Array<{ diff: number; score: number }> = [];
  for (const anchor of diffs) {
    const cluster = diffs.filter((d) => Math.abs(d.diff - anchor.diff) <= 2.5);
    if (cluster.length > bestCluster.length) {
      bestCluster = cluster;
    }
  }

  const avgScore =
    bestCluster.reduce((sum, item) => sum + item.score, 0) / Math.max(1, bestCluster.length);
  const hasConsensus = bestCluster.length >= 3 || (bestCluster.length >= 2 && avgScore >= 0.8);
  if (!hasConsensus) {
    return { matched: false, offsetSec: 0, matchCount: bestCluster.length, source: 'none' };
  }

  const sorted = bestCluster.map((d) => d.diff).sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  const median =
    sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
  const rounded = Math.round(median * 2) / 2;

  return {
    matched: true,
    offsetSec: Math.max(-60, Math.min(180, rounded)),
    matchCount: bestCluster.length,
    source: 'captions',
  };
}

export function registerVideoClipRoutes(app: Express): void {
  const cache = new Map<string, CacheEntry>();
  const captionCache = new Map<string, CaptionCacheEntry>();

  app.get('/api/music/video-clip', async (req: Request, res: Response) => {
    const title = typeof req.query.title === 'string' ? req.query.title.trim().slice(0, 160) : '';
    const artist = typeof req.query.artist === 'string' ? req.query.artist.trim().slice(0, 160) : '';
    const durationSec = Math.max(0, Math.min(1800, Number(req.query.durationSec) || 0));

    if (!title || !artist) {
      res.status(400).json({ found: false, ytVideoId: null });
      return;
    }

    const normArtist = normalizeText(artist) || artist.toLowerCase().trim();
    const normTitle = normalizeText(title) || title.toLowerCase().trim();
    const key = `v5::${normArtist}::${normTitle}`;
    const now = Date.now();
    const cached = cache.get(key);
    if (cached && now < cached.expiresAt) {
      res.setHeader('Cache-Control', 'public, max-age=3600');
      res.json(cached.result);
      return;
    }

    try {
      const result = await searchOfficialMusicVideo(title, artist, durationSec);
      if (cache.size >= MAX_CACHE_ENTRIES) {
        const oldest = cache.keys().next().value;
        if (oldest) cache.delete(oldest);
      }
      cache.set(key, {
        result,
        expiresAt: now + (result.found ? CACHE_TTL_MS : NEGATIVE_CACHE_TTL_MS),
      });
      res.setHeader('Cache-Control', result.found ? 'public, max-age=3600' : 'public, max-age=600');
      res.json(result);
    } catch {
      res.json({ found: false, ytVideoId: null });
    }
  });

  app.post('/api/music/video-clip-sync', async (req: Request, res: Response) => {
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as {
      ytVideoId?: unknown;
      lyrics?: unknown;
    };
    const ytVideoId = typeof body.ytVideoId === 'string' ? body.ytVideoId.trim() : '';
    if (!/^[A-Za-z0-9_-]{11}$/.test(ytVideoId)) {
      res.status(400).json({ matched: false, offsetSec: 0, matchCount: 0, source: 'none' });
      return;
    }
    const rawLyrics = Array.isArray(body.lyrics) ? body.lyrics : [];
    const lyrics = rawLyrics
      .slice(0, 200)
      .map((item) => {
        const row = item as { timeSec?: unknown; text?: unknown };
        const timeSec = Number(row?.timeSec);
        const text = typeof row?.text === 'string' ? row.text.trim().slice(0, 240) : '';
        return { timeSec, text };
      })
      .filter((row) => Number.isFinite(row.timeSec) && row.timeSec >= 0 && row.text.length >= 3);

    if (lyrics.length < 3) {
      res.json({ matched: false, offsetSec: 0, matchCount: 0, source: 'none' });
      return;
    }

    const now = Date.now();
    let cues: CaptionCue[];
    const cached = captionCache.get(ytVideoId);
    if (cached && now < cached.expiresAt) {
      cues = cached.cues;
    } else {
      cues = await fetchYouTubeCaptions(ytVideoId);
      if (captionCache.size >= MAX_CACHE_ENTRIES) {
        const oldest = captionCache.keys().next().value;
        if (oldest) captionCache.delete(oldest);
      }
      captionCache.set(ytVideoId, {
        cues,
        expiresAt: now + (cues.length > 0 ? CACHE_TTL_MS : NEGATIVE_CACHE_TTL_MS),
      });
    }

    const syncResult = estimateOffsetFromCaptions(lyrics, cues);
    res.setHeader('Cache-Control', 'public, max-age=1800');
    res.json(syncResult);
  });
}
