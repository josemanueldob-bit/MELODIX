/*
 * SPDX-License-Identifier: GPL-3.0-or-later
 * Copyright (C) 2026 Colaboradores de MeloDix
 */

import { useCallback, useEffect, useState } from 'react';
import { ArrowUpCircle, CheckCircle2, Download, RefreshCw, X } from 'lucide-react';
import {
  formatReleaseNotesPreview,
  getCurrentAppVersion,
  isNewerVersion,
  normalizeVersionLabel,
  pickPlatformDownload,
  type ReleaseUpdateInfo,
} from '../utils/appUpdate';

interface AppUpdateModalProps {
  reducedMotion?: boolean;
  onOpenDownloads?: () => void;
}

function formatSizeMb(bytes: number | null): string | null {
  if (!bytes || bytes <= 0) return null;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function triggerFileDownload(url: string, filename: string): void {
  const link = document.createElement('a');
  link.href = url;
  if (filename) {
    link.download = filename;
  }
  link.rel = 'noopener noreferrer';
  link.target = '_blank';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}

export function AppUpdateModal({ reducedMotion = false, onOpenDownloads }: AppUpdateModalProps) {
  const currentVersion = getCurrentAppVersion();
  const [releaseUpdate, setReleaseUpdate] = useState<ReleaseUpdateInfo | null>(null);
  const [waitingWorker, setWaitingWorker] = useState<ServiceWorker | null>(null);
  const [splashCleared, setSplashCleared] = useState(reducedMotion);
  const [dismissed, setDismissed] = useState(false);
  const [actionStatus, setActionStatus] = useState<string>('');
  const [applyingSw, setApplyingSw] = useState(false);

  // Wait until the 3-second entrance splash finishes so the prompt never overlaps it
  useEffect(() => {
    if (reducedMotion) {
      setSplashCleared(true);
      return;
    }
    const timer = window.setTimeout(() => {
      setSplashCleared(true);
    }, 3250);
    return () => window.clearTimeout(timer);
  }, [reducedMotion]);

  // Check GitHub Releases every single time the user enters the app
  useEffect(() => {
    let cancelled = false;
    let retryTimer: number | null = null;

    const checkRelease = async (attempt: number) => {
      try {
        const win = window as unknown as { __melodixApiReady?: Promise<void> };
        if (win.__melodixApiReady) {
          await win.__melodixApiReady;
        }
        if (cancelled) return;
        const res = await fetch('/api/releases/apk-status?fresh=1');
        if (!res.ok) throw new Error('status_failed');
        const data = (await res.json()) as ReleaseUpdateInfo | null;
        if (cancelled || !data || typeof data.version !== 'string' || !data.version.trim()) return;
        if (isNewerVersion(data.version, currentVersion)) {
          setReleaseUpdate(data);
        }
      } catch {
        if (!cancelled && attempt < 2) {
          retryTimer = window.setTimeout(() => {
            void checkRelease(attempt + 1);
          }, 2500);
        }
      }
    };

    void checkRelease(0);

    return () => {
      cancelled = true;
      if (retryTimer !== null) {
        window.clearTimeout(retryTimer);
      }
    };
  }, [currentVersion]);

  // Also detect waiting PWA Service Worker updates on web/PWA
  useEffect(() => {
    if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
    let cancelled = false;
    let regRef: ServiceWorkerRegistration | null = null;
    let onUpdateFound: (() => void) | null = null;

    try {
      const sw = navigator.serviceWorker;
      if (!sw || typeof sw.getRegistration !== 'function') return;

      sw.getRegistration()
        .then((reg) => {
          if (cancelled || !reg) return;
          regRef = reg;

          if (reg.waiting && sw.controller) {
            setWaitingWorker(reg.waiting);
          }

          onUpdateFound = () => {
            const installing = reg.installing;
            if (!installing) return;
            installing.addEventListener('statechange', () => {
              if (!cancelled && installing.state === 'installed' && sw.controller) {
                setWaitingWorker(installing);
              }
            });
          };
          reg.addEventListener('updatefound', onUpdateFound);
          void reg.update().catch(() => {});
        })
        .catch(() => {
          // Ignore unsupported service worker environments
        });
    } catch {
      // Ignore restricted WebView environments where accessing serviceWorker throws
    }

    return () => {
      cancelled = true;
      try {
        if (regRef && onUpdateFound) {
          regRef.removeEventListener('updatefound', onUpdateFound);
        }
      } catch {
        // Ignore cleanup errors
      }
    };
  }, []);

  const hasUpdate = Boolean(releaseUpdate || waitingWorker);
  const visible = splashCleared && hasUpdate && !dismissed;

  const handleDismiss = useCallback(() => {
    setDismissed(true);
  }, []);

  useEffect(() => {
    if (!visible) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        handleDismiss();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [visible, handleDismiss]);

  if (!visible) return null;

  const platformTarget = releaseUpdate ? pickPlatformDownload(releaseUpdate) : null;
  const sizeLabel = releaseUpdate ? formatSizeMb(releaseUpdate.sizeBytes) : null;
  const notesPreview = releaseUpdate ? formatReleaseNotesPreview(releaseUpdate.releaseNotes) : [];

  const handleInstallUpdate = () => {
    if (waitingWorker) {
      setApplyingSw(true);
      setActionStatus('Instalando actualización y reiniciando MeloDix...');
      const reloadOnSwitch = () => {
        window.location.reload();
      };
      try {
        if (typeof navigator !== 'undefined' && navigator.serviceWorker?.addEventListener) {
          navigator.serviceWorker.addEventListener('controllerchange', reloadOnSwitch, { once: true });
        }
        waitingWorker.postMessage({ type: 'SKIP_WAITING' });
      } catch {
        // Reload fallback runs right below
      }
      window.setTimeout(() => {
        window.location.reload();
      }, 1500);
      return;
    }

    if (platformTarget) {
      triggerFileDownload(platformTarget.url, platformTarget.filename);
      setActionStatus(platformTarget.installHint);
    }
  };

  const handleDownloadOnly = () => {
    if (platformTarget) {
      triggerFileDownload(platformTarget.url, platformTarget.filename);
      setActionStatus(platformTarget.installHint);
      return;
    }
    if (onOpenDownloads) {
      setDismissed(true);
      onOpenDownloads();
    }
  };

  const handleOpenDownloadsPortal = () => {
    setDismissed(true);
    onOpenDownloads?.();
  };

  return (
    <div
      className="fixed inset-0 z-[90] flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="melodix-update-title"
    >
      <div className="w-full max-w-md rounded-2xl border border-[#432F73] bg-gradient-to-b from-[#17102B] to-[#0B0716] p-5 sm:p-6 flex flex-col gap-4 shadow-2xl shadow-black/80">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <img
              src="/pwa-512x512.png"
              alt="MeloDix"
              className="h-12 w-12 rounded-xl object-cover border border-white/15 shrink-0"
            />
            <div className="min-w-0">
              <p className="inline-flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-[0.18em] text-[#C084FC]">
                <ArrowUpCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>Actualización disponible</span>
              </p>
              <h2
                id="melodix-update-title"
                className="font-display text-lg font-bold text-white leading-tight mt-0.5"
              >
                {releaseUpdate
                  ? `MeloDix ${normalizeVersionLabel(releaseUpdate.version)} está listo`
                  : 'Nueva versión de MeloDix lista'}
              </h2>
            </div>
          </div>

          <button
            type="button"
            onClick={handleDismiss}
            aria-label="Cerrar aviso de actualización"
            className="p-1.5 rounded-full text-[#A79EC4] hover:text-white hover:bg-white/10 transition-colors shrink-0"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs text-[#D5CCEE]">
          <span className="rounded-lg border border-white/10 bg-white/[0.04] px-2.5 py-1 font-mono text-[11px] text-[#B9AED8]">
            Actual: {normalizeVersionLabel(currentVersion)}
          </span>
          {releaseUpdate && (
            <>
              <span className="text-[#8B7FA8]" aria-hidden="true">
                →
              </span>
              <span className="rounded-lg border border-[#7E22CE]/60 bg-[#2E1065]/55 px-2.5 py-1 font-mono text-[11px] font-semibold text-[#F3E8FF]">
                Nueva: {normalizeVersionLabel(releaseUpdate.version)}
              </span>
            </>
          )}
          {sizeLabel && (
            <span className="text-[11px] text-[#9E91BF] ml-auto tabular-nums">{sizeLabel}</span>
          )}
        </div>

        <p className="text-xs sm:text-[13px] text-[#CFC6E8] leading-relaxed">
          {releaseUpdate
            ? 'Hay una nueva versión disponible. ¿Quieres instalar la actualización, descargarla ahora o continuar sin actualizar?'
            : 'Se ha descargado una nueva versión de la aplicación web. ¿Quieres instalarla ahora para aplicar los cambios?'}
        </p>

        {notesPreview.length > 0 && (
          <ul className="rounded-xl border border-white/10 bg-black/25 px-3.5 py-2.5 space-y-1.5 text-xs text-[#CFC6E8]">
            {notesPreview.map((line, idx) => (
              <li key={idx} className="flex items-start gap-2 leading-snug">
                <span className="mt-1.5 h-1.5 w-1.5 rounded-full bg-[#C084FC] shrink-0" />
                <span>{line}</span>
              </li>
            ))}
          </ul>
        )}

        {actionStatus && (
          <div className="rounded-xl border border-emerald-500/35 bg-emerald-950/35 px-3.5 py-2.5 text-xs text-emerald-200 flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0" aria-hidden="true" />
            <span>{actionStatus}</span>
          </div>
        )}

        <div className="flex flex-col gap-2 pt-1">
          <button
            type="button"
            onClick={handleInstallUpdate}
            disabled={applyingSw}
            className="w-full py-2.5 px-4 rounded-xl bg-[#9333EA] hover:bg-[#A855F7] text-white text-sm font-semibold transition-colors flex items-center justify-center gap-2 disabled:opacity-60 whitespace-nowrap"
          >
            {applyingSw ? (
              <RefreshCw className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : (
              <ArrowUpCircle className="h-4 w-4" aria-hidden="true" />
            )}
            <span>{applyingSw ? 'Instalando...' : 'Instalar actualización'}</span>
          </button>

          <div className="flex items-center gap-2">
            {releaseUpdate && (
              <button
                type="button"
                onClick={waitingWorker ? handleDownloadOnly : handleOpenDownloadsPortal}
                className="flex-1 py-2.5 px-4 rounded-xl border border-[#453175] bg-[#1C1235] hover:bg-[#271949] text-[#E9D5FF] text-xs font-semibold transition-colors flex items-center justify-center gap-1.5 whitespace-nowrap"
              >
                <Download className="h-3.5 w-3.5 text-[#C084FC]" aria-hidden="true" />
                <span>Descargar</span>
              </button>
            )}

            <button
              type="button"
              onClick={handleDismiss}
              className="flex-1 py-2.5 px-4 rounded-xl border border-white/10 bg-white/[0.04] hover:bg-white/[0.08] text-xs font-semibold text-[#D5CCEE] transition-colors whitespace-nowrap"
            >
              No
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
