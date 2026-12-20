/*
 * SPDX-License-Identifier: GPL-3.0-or-later
 * Copyright (C) 2026 Colaboradores de MeloDix
 */

import type { Playlist, Track } from '../types/music';

const LOCAL_COVERS_STORAGE_KEY = 'melodix_playlist_covers_v1';
const MAX_LOCAL_COVERS = 60;
const MAX_DATA_URL_LENGTH = 140_000;

export function validateCoverImageUrl(raw: string): {
  valid: boolean;
  normalized?: string;
  error?: string;
} {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { valid: false, error: 'Introduce una dirección de imagen válida.' };
  }
  if (trimmed.length > 600) {
    return { valid: false, error: 'El enlace es demasiado largo (máximo 600 caracteres).' };
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return { valid: false, error: 'La imagen debe empezar por https:// o http://.' };
    }
    return { valid: true, normalized: parsed.toString() };
  } catch {
    return { valid: false, error: 'El enlace de imagen no tiene un formato válido.' };
  }
}

export function isRemoteCoverUrl(url?: string): boolean {
  if (!url) return false;
  return (url.startsWith('https://') || url.startsWith('http://')) && url.length <= 600;
}

function readLocalCoverMap(): Record<string, string> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(LOCAL_COVERS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof k === 'string' && typeof v === 'string' && v.startsWith('data:image/')) {
        out[k] = v;
      }
    }
    return out;
  } catch {
    return {};
  }
}

function writeLocalCoverMap(map: Record<string, string>): void {
  if (typeof window === 'undefined') return;
  try {
    const entries = Object.entries(map);
    const trimmed =
      entries.length > MAX_LOCAL_COVERS ? Object.fromEntries(entries.slice(-MAX_LOCAL_COVERS)) : map;
    window.localStorage.setItem(LOCAL_COVERS_STORAGE_KEY, JSON.stringify(trimmed));
  } catch {
    // Ignore storage quota errors
  }
}

export function getLocalPlaylistCover(playlistId: string): string | undefined {
  const map = readLocalCoverMap();
  return map[playlistId];
}

export function setLocalPlaylistCover(playlistId: string, dataUrl: string): boolean {
  if (!dataUrl.startsWith('data:image/') || dataUrl.length > MAX_DATA_URL_LENGTH * 1.5) {
    return false;
  }
  const map = readLocalCoverMap();
  map[playlistId] = dataUrl;
  writeLocalCoverMap(map);
  return true;
}

export function clearLocalPlaylistCover(playlistId: string): void {
  const map = readLocalCoverMap();
  if (!(playlistId in map)) return;
  delete map[playlistId];
  writeLocalCoverMap(map);
}

/**
 * Resolves the effective custom cover for a playlist (local device upload takes precedence,
 * then cloud-synced remote coverUrl). Returns undefined if the playlist uses automatic collage.
 */
export function resolveCustomPlaylistCover(
  playlist: Pick<Playlist, 'id' | 'coverUrl'>,
  localCovers?: Record<string, string>,
): string | undefined {
  const local = localCovers ? localCovers[playlist.id] : getLocalPlaylistCover(playlist.id);
  if (local) return local;
  if (playlist.coverUrl && isRemoteCoverUrl(playlist.coverUrl)) return playlist.coverUrl;
  return undefined;
}

export function loadAllLocalPlaylistCovers(): Record<string, string> {
  return readLocalCoverMap();
}

export function getPlaylistMosaicCovers(
  playlist: Pick<Playlist, 'id' | 'coverUrl'>,
  resolvedTracks: Track[],
  localCovers?: Record<string, string>,
): { customCover?: string; mosaic: string[] } {
  const customCover = resolveCustomPlaylistCover(playlist, localCovers);
  if (customCover) {
    return { customCover, mosaic: [customCover] };
  }
  const mosaic: string[] = [];
  for (const tr of resolvedTracks) {
    if (tr.coverUrl && !mosaic.includes(tr.coverUrl)) {
      mosaic.push(tr.coverUrl);
      if (mosaic.length >= 4) break;
    }
  }
  return { mosaic };
}

/**
 * Compresses an uploaded image file to a crisp square data URL suitable for localStorage.
 */
export function compressImageFileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!file.type.startsWith('image/')) {
      reject(new Error('El archivo seleccionado no es una imagen.'));
      return;
    }
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('No se pudo leer la imagen.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('No se pudo abrir la imagen seleccionada.'));
      img.onload = () => {
        const size = 280;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Tu navegador no permite procesar imágenes.'));
          return;
        }
        // Center-crop to square
        const srcW = img.naturalWidth || img.width;
        const srcH = img.naturalHeight || img.height;
        const side = Math.min(srcW, srcH);
        const sx = Math.max(0, (srcW - side) / 2);
        const sy = Math.max(0, (srcH - side) / 2);
        ctx.fillStyle = '#0E0919';
        ctx.fillRect(0, 0, size, size);
        ctx.drawImage(img, sx, sy, side, side, 0, 0, size, size);

        let result = canvas.toDataURL('image/webp', 0.8);
        if (!result.startsWith('data:image/webp') || result.length > MAX_DATA_URL_LENGTH) {
          result = canvas.toDataURL('image/jpeg', 0.78);
        }
        if (result.length > MAX_DATA_URL_LENGTH) {
          result = canvas.toDataURL('image/jpeg', 0.62);
        }
        resolve(result);
      };
      img.src = typeof reader.result === 'string' ? reader.result : '';
    };
    reader.readAsDataURL(file);
  });
}
