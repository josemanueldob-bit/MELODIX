/*
 * SPDX-License-Identifier: GPL-3.0-or-later
 * Copyright (C) 2026 Colaboradores de MeloDix
 */

import { isCapacitorNative, isSmartTvDevice } from '../services/platform';

declare const __APP_VERSION__: string | undefined;

export interface ReleaseUpdateInfo {
  available: boolean;
  downloadUrl: string;
  version: string;
  sizeBytes: number | null;
  tvDownloadUrl?: string;
  tvSizeBytes?: number | null;
  releasesPageUrl: string;
  actionsPageUrl: string;
  desktopAvailable?: boolean;
  desktopWindowsUrl?: string;
  desktopPortableUrl?: string;
  desktopLinuxUrl?: string;
  desktopWindowsSizeBytes?: number | null;
  desktopPortableSizeBytes?: number | null;
  desktopLinuxSizeBytes?: number | null;
  releaseNotes?: string;
  publishedAt?: string | null;
}

export interface PlatformDownloadTarget {
  platform: 'android' | 'windows-setup' | 'windows-portable' | 'linux' | 'other';
  label: string;
  url: string;
  filename: string;
  sizeBytes: number | null;
  isDirectAsset: boolean;
  installHint: string;
}

export function getCurrentAppVersion(): string {
  try {
    if (typeof __APP_VERSION__ === 'string' && __APP_VERSION__.trim()) {
      return __APP_VERSION__.trim().replace(/^v/i, '');
    }
  } catch {
    // Fallback when constant is undefined
  }
  return '2.4.0';
}

export function normalizeVersionLabel(raw: string): string {
  const clean = typeof raw === 'string' ? raw.trim().replace(/^v/i, '') : '';
  return clean ? `v${clean}` : 'v2.4.0';
}

export function parseVersionParts(raw: string): [number, number, number] {
  const cleaned =
    typeof raw === 'string' ? raw.trim().replace(/^v/i, '').split(/[-+\s]/)[0] || '' : '';
  const nums = cleaned.split('.').map((p) => {
    const n = parseInt(p, 10);
    return Number.isFinite(n) && n >= 0 ? n : 0;
  });
  return [nums[0] || 0, nums[1] || 0, nums[2] || 0];
}

export function compareVersions(a: string, b: string): number {
  const pa = parseVersionParts(a);
  const pb = parseVersionParts(b);
  for (let i = 0; i < 3; i += 1) {
    if (pa[i] !== pb[i]) return pa[i] - pb[i];
  }
  return 0;
}

export function isNewerVersion(remoteVersion: string, currentVersion: string): boolean {
  if (!remoteVersion || !currentVersion) return false;
  return compareVersions(remoteVersion, currentVersion) > 0;
}

export function pickPlatformDownload(
  release: ReleaseUpdateInfo,
  options?: { isPortable?: boolean; forceTv?: boolean },
): PlatformDownloadTarget {
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent.toLowerCase() : '';
  const isAndroid = isCapacitorNative() || ua.includes('android');
  const isWindows = ua.includes('windows') || ua.includes('win32') || ua.includes('win64');
  const isLinux = ua.includes('linux') && !isAndroid;

  if (options?.forceTv || (isAndroid && release.available && release.downloadUrl)) {
    const isTv = Boolean(options?.forceTv) || isSmartTvDevice();
    const tvFallbackUrl =
      'https://github.com/josemanueldob-bit/MELODIX/releases/latest/download/MeloDix-TV.apk';
    const chosenUrl = isTv ? release.tvDownloadUrl || tvFallbackUrl : release.downloadUrl;
    const chosenFilename = isTv ? 'MeloDix-TV.apk' : 'MeloDix.apk';
    const chosenSize = isTv
      ? (release.tvSizeBytes ?? null)
      : (release.sizeBytes ?? null);
    return {
      platform: 'android',
      label: isTv ? 'Android TV APK' : 'Android APK',
      url: chosenUrl,
      filename: chosenFilename,
      sizeBytes: chosenSize,
      isDirectAsset: true,
      installHint: isTv
        ? `Descarga iniciada. Cuando termine, abre Notificaciones o Archivos → Descargas y pulsa ${chosenFilename} para actualizar encima sin perder tus datos ni volver a escribir el código.`
        : `Descarga iniciada. Cuando termine, toca la notificación o abre Archivos → Descargas y pulsa ${chosenFilename} para actualizar encima sin perder tus datos.`,
    };
  }

  if (isWindows && options?.isPortable && release.desktopAvailable && release.desktopPortableUrl) {
    return {
      platform: 'windows-portable',
      label: 'Windows Portable',
      url: release.desktopPortableUrl,
      filename: 'MeloDix-Windows-Portable.exe',
      sizeBytes: release.desktopPortableSizeBytes ?? null,
      isDirectAsset: true,
      installHint:
        'Descarga completada. Sustituye tu archivo MeloDix-Windows-Portable.exe anterior por el nuevo y ábrelo.',
    };
  }

  if (isWindows && release.desktopAvailable && release.desktopWindowsUrl) {
    return {
      platform: 'windows-setup',
      label: 'Windows Setup',
      url: release.desktopWindowsUrl,
      filename: 'MeloDix-Windows-Setup.exe',
      sizeBytes: release.desktopWindowsSizeBytes ?? null,
      isDirectAsset: true,
      installHint:
        'Descarga iniciada. Cierra MeloDix y ejecuta MeloDix-Windows-Setup.exe desde Descargas para completar la actualización.',
    };
  }

  if (isLinux && release.desktopAvailable && release.desktopLinuxUrl) {
    return {
      platform: 'linux',
      label: 'Linux AppImage',
      url: release.desktopLinuxUrl,
      filename: 'MeloDix-Linux.AppImage',
      sizeBytes: release.desktopLinuxSizeBytes ?? null,
      isDirectAsset: true,
      installHint: 'Descarga iniciada. Sustituye tu AppImage anterior por la nueva versión.',
    };
  }

  return {
    platform: 'other',
    label: 'GitHub Releases',
    url: release.releasesPageUrl || release.downloadUrl,
    filename: '',
    sizeBytes: null,
    isDirectAsset: false,
    installHint: 'Abriendo la página oficial de descarga para instalar la última versión.',
  };
}

export function formatReleaseNotesPreview(body?: string): string[] {
  if (typeof body !== 'string' || !body) return [];
  return body
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !line.startsWith('#'))
    .map((line) => line.replace(/^[-*•]\s+/, '').replace(/\*\*/g, '').replace(/`/g, ''))
    .filter((line) => !/^(android|windows|linux)\s*(\([^)]*\))?\s*:\s*melodix/i.test(line))
    .filter((line) => line.length >= 4 && line.length <= 140)
    .slice(0, 4);
}
