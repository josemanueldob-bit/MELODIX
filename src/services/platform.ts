/*
 * SPDX-License-Identifier: GPL-3.0-or-later
 * Copyright (C) 2026 Colaboradores de MeloDix
 */

interface CapacitorGlobal {
  isNativePlatform?: () => boolean;
}

interface MeloDixDesktopBridge {
  isElectron?: boolean;
  quitApp?: () => Promise<void> | void;
}

export function isCapacitorNative(): boolean {
  if (typeof window === 'undefined') return false;
  const cap = (window as unknown as { Capacitor?: CapacitorGlobal }).Capacitor;
  return Boolean(cap?.isNativePlatform?.());
}

export function isElectronDesktop(): boolean {
  if (typeof window === 'undefined') return false;
  const desktop = (window as unknown as { melodixDesktop?: MeloDixDesktopBridge }).melodixDesktop;
  return Boolean(desktop?.isElectron) || /Electron/i.test(navigator.userAgent);
}

export function isDesktopPointerDevice(): boolean {
  if (typeof window === 'undefined') return false;
  if (isCapacitorNative()) return false;
  if (isElectronDesktop()) return true;
  try {
    return window.matchMedia('(hover: hover) and (pointer: fine)').matches;
  } catch {
    return false;
  }
}

export function isSmartTvDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  return /MeloDixTV|Android TV|GoogleTV|SMART-TV|SmartTV|Tizen|Web0S|BRAVIA|AFT[A-Z0-9]+|CrKey/i.test(ua);
}

export function quitDesktopApp(): boolean {
  if (typeof window === 'undefined') return false;
  const desktop = (window as unknown as { melodixDesktop?: MeloDixDesktopBridge }).melodixDesktop;
  if (typeof desktop?.quitApp === 'function') {
    void desktop.quitApp();
    return true;
  }
  return false;
}
