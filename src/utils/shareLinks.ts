/*
 * SPDX-License-Identifier: GPL-3.0-or-later
 * Copyright (C) 2026 Colaboradores de MeloDix
 */

import type { Track } from '../types/music';
import { isCapacitorNative, isElectronDesktop } from '../services/platform';

export const PUBLIC_WEB_FALLBACK_ORIGIN = 'https://josemanueldob-bit.github.io/MeloDix';
export const PENDING_FRIEND_INVITE_KEY = 'melodix_pending_friend_invite_v1';

export interface SharedPlaylistPayload {
  name: string;
  tracks: Track[];
}

export function getPublicShareBaseUrl(): string {
  if (typeof window === 'undefined') return PUBLIC_WEB_FALLBACK_ORIGIN;
  const host = window.location.hostname.toLowerCase();
  const isLocalPackaged =
    isCapacitorNative() ||
    isElectronDesktop() ||
    host === 'localhost' ||
    host === '127.0.0.1';
  if (isLocalPackaged) {
    return PUBLIC_WEB_FALLBACK_ORIGIN;
  }
  const cleanOrigin = window.location.origin.replace(/\/+$/, '');
  return cleanOrigin || PUBLIC_WEB_FALLBACK_ORIGIN;
}

function buildUrl(params: Record<string, string>): string {
  const base = getPublicShareBaseUrl();
  const qs = new URLSearchParams();
  for (const [key, val] of Object.entries(params)) {
    if (val && val.trim()) qs.set(key, val.trim());
  }
  const sep = base.includes('?') ? '&' : '?';
  return `${base}/${sep === '?' ? '?' : '&'}${qs.toString()}`.replace(/\/\?/, '/?');
}

export function normalizeFriendCodeParam(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const clean = raw.trim().toUpperCase();
  if (!/^MDX-[A-Z0-9_-]{3,28}$/.test(clean) && !/^[A-Z0-9_-]{4,32}$/.test(clean)) {
    return null;
  }
  return clean;
}

export function buildFriendInviteUrl(friendCode: string, displayName?: string | null): string {
  const code = normalizeFriendCodeParam(friendCode) ?? friendCode.trim().toUpperCase();
  const params: Record<string, string> = { friend: code };
  if (displayName?.trim()) {
    params.from = displayName.trim().slice(0, 40);
  }
  return buildUrl(params);
}

export function buildFriendInviteWhatsAppText(
  friendCode: string,
  displayName?: string | null,
): string {
  const url = buildFriendInviteUrl(friendCode, displayName);
  const who = displayName?.trim() ? `Soy ${displayName.trim()}. ` : '';
  return `¡Agrégame en MeloDix para escuchar música gratis y sin anuncios juntos! ${who}Toca este enlace y nos añadimos al instante:\n${url}`;
}

export function buildTrackShareUrl(track: Track): string {
  const params: Record<string, string> = {
    track: track.id,
    title: track.title.slice(0, 80),
    artist: track.artist.slice(0, 60),
  };
  if (track.ytVideoId && /^[A-Za-z0-9_-]{8,16}$/.test(track.ytVideoId)) {
    params.yt = track.ytVideoId;
  }
  if (track.coverUrl && /^https:\/\//i.test(track.coverUrl) && track.coverUrl.length <= 260) {
    params.cover = track.coverUrl;
  }
  if (track.album && track.album !== track.title) {
    params.album = track.album.slice(0, 60);
  }
  return buildUrl(params);
}

export function buildTrackWhatsAppText(track: Track): string {
  const url = buildTrackShareUrl(track);
  return `Escucha "${track.title}" de ${track.artist} gratis y sin anuncios en MeloDix:\n${url}`;
}

interface CompactSharedTrack {
  t: string;
  a: string;
  y?: string;
  c?: string;
  d?: number;
}

export function buildPlaylistShareUrl(name: string, tracks: Track[]): string {
  const safeName = (name || 'Mi playlist').trim().slice(0, 50);
  const items: CompactSharedTrack[] = [];
  let charBudget = 1600;

  for (const tr of tracks.slice(0, 18)) {
    const entry: CompactSharedTrack = {
      t: tr.title.slice(0, 48),
      a: tr.artist.slice(0, 38),
    };
    if (tr.ytVideoId && /^[A-Za-z0-9_-]{8,16}$/.test(tr.ytVideoId)) {
      entry.y = tr.ytVideoId;
    }
    if (tr.coverUrl && /^https:\/\//i.test(tr.coverUrl) && tr.coverUrl.length <= 180) {
      entry.c = tr.coverUrl;
    }
    if (tr.durationSec && tr.durationSec > 0) {
      entry.d = Math.round(tr.durationSec);
    }
    const cost = JSON.stringify(entry).length + 2;
    if (items.length >= 1 && charBudget - cost < 0) break;
    charBudget -= cost;
    items.push(entry);
  }

  let encoded = '';
  try {
    const json = JSON.stringify(items);
    const bytes = new TextEncoder().encode(json);
    let bin = '';
    for (let i = 0; i < bytes.length; i += 1) bin += String.fromCharCode(bytes[i]);
    encoded = btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  } catch {
    encoded = '';
  }

  const params: Record<string, string> = { playlist: safeName };
  if (encoded) params.tracks = encoded;
  const firstCover = tracks[0]?.coverUrl;
  if (firstCover && /^https:\/\//i.test(firstCover) && firstCover.length <= 240) {
    params.cover = firstCover;
  }
  return buildUrl(params);
}

export function buildPlaylistWhatsAppText(name: string, tracks: Track[]): string {
  const url = buildPlaylistShareUrl(name, tracks);
  const countLabel = tracks.length === 1 ? '1 canción' : `${tracks.length} canciones`;
  return `Te comparto mi playlist "${name}" (${countLabel}) en MeloDix. Ábrela y escúchala al instante:\n${url}`;
}

export function parseSharedPlaylistParams(
  rawName: string | null,
  rawTracks: string | null,
): SharedPlaylistPayload | null {
  const name = rawName?.trim().slice(0, 80);
  if (!name) return null;
  const tracks: Track[] = [];
  if (rawTracks) {
    try {
      const b64 = rawTracks.replace(/-/g, '+').replace(/_/g, '/');
      const padded = b64 + '='.repeat((4 - (b64.length % 4)) % 4);
      const bin = atob(padded);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
      const json = new TextDecoder().decode(bytes);
      const parsed = JSON.parse(json) as unknown;
      if (Array.isArray(parsed)) {
        parsed.slice(0, 25).forEach((item, idx) => {
          if (!item || typeof item !== 'object') return;
          const rec = item as Partial<CompactSharedTrack>;
          const title = typeof rec.t === 'string' ? rec.t.trim().slice(0, 80) : '';
          const artist = typeof rec.a === 'string' ? rec.a.trim().slice(0, 60) : '';
          if (!title) return;
          const ytVideoId =
            typeof rec.y === 'string' && /^[A-Za-z0-9_-]{8,16}$/.test(rec.y) ? rec.y : undefined;
          const coverUrl =
            typeof rec.c === 'string' && /^https:\/\//i.test(rec.c) ? rec.c : '/pwa-512x512.png';
          const asciiSlug = title
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, '-')
            .replace(/^-+|-+$/g, '')
            .slice(0, 24);
          let titleHash = 2166136261;
          const sig = `${artist.toLowerCase()}::${title.toLowerCase()}`;
          for (let i = 0; i < sig.length; i += 1) {
            titleHash ^= sig.charCodeAt(i);
            titleHash = Math.imul(titleHash, 16777619);
          }
          const id = ytVideoId
            ? `yt-${ytVideoId}`
            : `shared-${idx}-${asciiSlug || `u${(titleHash >>> 0).toString(36)}`}`;
          tracks.push({
            id,
            title,
            artist: artist || 'Artista',
            album: name,
            genre: 'Música',
            year: new Date().getFullYear(),
            durationSec: typeof rec.d === 'number' && rec.d > 0 ? rec.d : 210,
            coverUrl,
            sourceType: 'stream',
            streamProvider: 'YouTube Music',
            isPreview: false,
            formatLabel: 'HD',
            sampleRateLabel: 'Audio HD · Completa',
            ...(ytVideoId ? { ytVideoId } : {}),
          });
        });
      }
    } catch {
      // Malformed shared tracks payload
    }
  }
  if (tracks.length === 0) return null;
  return { name, tracks };
}

export function buildWhatsAppUrl(text: string): string {
  return `https://wa.me/?text=${encodeURIComponent(text)}`;
}

export function openWhatsAppShare(text: string): void {
  const url = buildWhatsAppUrl(text);
  const a = document.createElement('a');
  a.href = url;
  a.target = '_blank';
  a.rel = 'noopener noreferrer';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
}

export async function copyTextToClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fallback below
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.focus();
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

export function buildAppShareWhatsAppText(): string {
  const url = getPublicShareBaseUrl();
  return `Prueba MeloDix gratis: música sin anuncios, letras sincronizadas, importar listas de Spotify y tarjetas Wrapped para historias:\n${url}/descargas.html`;
}
