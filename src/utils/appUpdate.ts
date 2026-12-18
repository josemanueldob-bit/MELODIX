/*
 * SPDX-License-Identifier: GPL-3.0-or-later
 * Copyright (C) 2026 Colaboradores de MeloDix
 */

import { isCapacitorNative } from '../services/standaloneApi';

declare const __APP_VERSION__: string | undefined;

export interface ReleaseUpdateInfo {
  available: boolean;
  downloadUrl: string;
  version: string;
  sizeBytes: number | null;
  releasesPageUrl: string;
  actionsPageUrl: string;
  desktopAvailable?: boolean;
  desktopWindowsUrl?: string;
  desktopPortableUrl?: string;
  desktopLinuxUrl?: string;
  releaseNotes?: string;
  publishedAt?: string | null;
}

export interface PlatformDownloadTarget {
  label: string;
  url: string;
  filename: string;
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
  return '1.2.0';
}

export function normalizeVersionLabel(raw: string): string {
  const clean = typeof raw === 'string' ? raw.trim().replace(/^v/i, '') : '';
  return clean ? `v${clean}` : 'v1.2.0';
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

export function pickPlatformDownload(release: ReleaseUpdateInfo): PlatformDownloadTarget {
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent.toLowerCase() : '';
  const isAndroid = isCapacitorNative() || ua.includes('android');
  const isWindows = ua.includes('windows') || ua.includes('win32') || ua.includes('win64');
  const isLinux = ua.includes('linux') && !isAndroid;

  if (isAndroid && release.available && release.downloadUrl) {
    return {
      label: 'Android APK',
      url: release.downloadUrl,
      filename: 'MeloDix.apk',
      isDirectAsset: true,
      installHint: 'Descarga iniciada. Abre MeloDix.apk para instalar la nueva versión.',
    };
  }

  if (isWindows && release.desktopAvailable && release.desktopWindowsUrl) {
    return {
      label: 'Windows Setup',
      url: release.desktopWindowsUrl,
      filename: 'MeloDix-Windows-Setup.exe',
      isDirectAsset: true,
      installHint: 'Descarga iniciada. Ejecuta MeloDix-Windows-Setup.exe para actualizar.',
    };
  }

  if (isLinux && release.desktopAvailable && release.desktopLinuxUrl) {
    return {
      label: 'Linux AppImage',
      url: release.desktopLinuxUrl,
      filename: 'MeloDix-Linux.AppImage',
      isDirectAsset: true,
      installHint: 'Descarga iniciada. Sustituye tu AppImage anterior por la nueva versión.',
    };
  }

  return {
    label: 'GitHub Releases',
    url: release.releasesPageUrl || release.downloadUrl,
    filename: '',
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
    .filter((line) => line.length >= 4 && line.length <= 140)
    .slice(0, 4);
}
