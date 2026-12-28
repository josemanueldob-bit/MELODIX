/*
 * SPDX-License-Identifier: GPL-3.0-or-later
 * Copyright (C) 2026 Colaboradores de MeloDix
 */

import type { FollowedArtist } from '../types/music';

function shortHash(value: string): string {
  let h = 2166136261;
  for (let i = 0; i < value.length; i += 1) {
    h ^= value.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36);
}

export function normalizeArtistKey(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

export function buildFollowedArtistId(name: string, browseId?: string): string {
  const lowered = name.trim().toLowerCase();
  const ascii = lowered
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  const hasNonLatin = /[^\p{ASCII}]/u.test(
    lowered.normalize('NFD').replace(/[\u0300-\u036f]/g, ''),
  );
  if (ascii && !hasNonLatin) {
    return `art_${ascii}`.slice(0, 120);
  }
  if (lowered) {
    const h = shortHash(lowered);
    return ascii ? `art_${ascii.slice(0, 40)}_u${h}` : `art_u_${h}`;
  }
  const cleanBrowse = (browseId ?? '').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 110);
  return cleanBrowse ? `art_${cleanBrowse}` : 'art_unknown';
}

export function isArtistFollowed(
  list: FollowedArtist[],
  name: string,
  browseId?: string,
): boolean {
  const targetId = buildFollowedArtistId(name, browseId);
  const targetKey = normalizeArtistKey(name);
  return list.some(
    (item) =>
      item.id === targetId ||
      (browseId && item.browseId === browseId) ||
      (targetKey.length > 0 && normalizeArtistKey(item.name) === targetKey),
  );
}

export function sanitizeFollowedArtists(raw: unknown): FollowedArtist[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: FollowedArtist[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Partial<FollowedArtist>;
    if (typeof obj.name !== 'string' || !obj.name.trim()) continue;
    const cleanName = obj.name.trim().slice(0, 120);
    const id =
      typeof obj.id === 'string' && /^[a-zA-Z0-9_-]+$/.test(obj.id)
        ? obj.id.slice(0, 128)
        : buildFollowedArtistId(cleanName, typeof obj.browseId === 'string' ? obj.browseId : undefined);
    if (seen.has(id)) continue;
    seen.add(id);
    out.push({
      id,
      name: cleanName,
      ...(typeof obj.browseId === 'string' && obj.browseId.trim()
        ? { browseId: obj.browseId.trim().slice(0, 120) }
        : {}),
      ...(typeof obj.avatarUrl === 'string' && obj.avatarUrl.trim()
        ? { avatarUrl: obj.avatarUrl.trim().slice(0, 600) }
        : {}),
      ...(typeof obj.subtitle === 'string' && obj.subtitle.trim()
        ? { subtitle: obj.subtitle.trim().slice(0, 120) }
        : {}),
      followedAtMs:
        typeof obj.followedAtMs === 'number' && Number.isFinite(obj.followedAtMs) && obj.followedAtMs > 0
          ? Math.round(obj.followedAtMs)
          : Date.now(),
    });
    if (out.length >= 200) break;
  }
  return out;
}

export function toggleFollowedArtistInList(
  list: FollowedArtist[],
  input: { name: string; browseId?: string; avatarUrl?: string; subtitle?: string },
): { next: FollowedArtist[]; added: boolean; record: FollowedArtist } {
  const cleanName = input.name.trim().slice(0, 120);
  const id = buildFollowedArtistId(cleanName, input.browseId);
  const targetKey = normalizeArtistKey(cleanName);
  const existingIdx = list.findIndex(
    (item) =>
      item.id === id ||
      (input.browseId && item.browseId === input.browseId) ||
      (targetKey.length > 0 && normalizeArtistKey(item.name) === targetKey),
  );
  if (existingIdx >= 0) {
    const removed = list[existingIdx];
    return {
      next: list.filter((_, i) => i !== existingIdx),
      added: false,
      record: removed,
    };
  }
  const record: FollowedArtist = {
    id,
    name: cleanName,
    ...(input.browseId?.trim() ? { browseId: input.browseId.trim().slice(0, 120) } : {}),
    ...(input.avatarUrl?.trim() ? { avatarUrl: input.avatarUrl.trim().slice(0, 600) } : {}),
    ...(input.subtitle?.trim() ? { subtitle: input.subtitle.trim().slice(0, 120) } : {}),
    followedAtMs: Date.now(),
  };
  return {
    next: [record, ...list].slice(0, 200),
    added: true,
    record,
  };
}
