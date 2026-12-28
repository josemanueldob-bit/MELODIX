/*
 * SPDX-License-Identifier: GPL-3.0-or-later
 * Copyright (C) 2026 Colaboradores de MeloDix
 */

import { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowUpCircle,
  CheckCircle2,
  Download,
  ExternalLink,
  RefreshCw,
  X,
} from 'lucide-react';
import {
  getDesktopBridge,
  isCapacitorNative,
  isElectronDesktop,
  type DesktopUpdateProgress,
} from '../services/platform';
import {
  canUseNativeApkUpdater,
  startNativeApkUpdate,
  subscribeNativeApkUpdateProgress,
  type AndroidUpdateProgress,
} from '../services/nativeMedia';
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

function formatSizeMb(bytes: number | null | undefined): string | null {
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
  const [statusTone, setStatusTone] = useState<'info' | 'error'>('info');
  const [applyingSw, setApplyingSw] = useState(false);
  const [checkingWebUpdate, setCheckingWebUpdate] = useState(false);
  const [desktopUpdating, setDesktopUpdating] = useState(false);
  const [desktopProgress, setDesktopProgress] = useState<DesktopUpdateProgress | null>(null);
  const [androidUpdating, setAndroidUpdating] = useState(false);
  const [androidProgress, setAndroidProgress] = useState<AndroidUpdateProgress | null>(null);
  const [androidNeedsPermission, setAndroidNeedsPermission] = useState(false);
  const [downloadStarted, setDownloadStarted] = useState(false);

  const isElectron = isElectronDesktop();
  const isAndroidNative = isCapacitorNative();
  const desktopBridge = isElectron ? getDesktopBridge() : null;
  const canUseDesktopUpdater = Boolean(desktopBridge?.installUpdate);
  const canUseAndroidUpdater = isAndroidNative && canUseNativeApkUpdater();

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

  // Subscribe to Electron in-app updater progress events
  useEffect(() => {
    if (!desktopBridge?.onUpdateProgress) return;
    return desktopBridge.onUpdateProgress((progress) => {
      setDesktopProgress(progress);
      if (progress.phase === 'launching') {
        setStatusTone('info');
        setActionStatus('Descarga completada. Abriendo instalador y cerrando MeloDix...');
      } else if (progress.phase === 'done') {
        setDesktopUpdating(false);
        setDownloadStarted(true);
        setStatusTone('info');
        setActionStatus(
          'Descarga completada. Se ha abierto la carpeta con la nueva versión para que la ejecutes.',
        );
      } else if (progress.phase === 'error') {
        setDesktopUpdating(false);
        setStatusTone('error');
        setActionStatus(
          progress.message || 'No se pudo descargar la actualización dentro de la app.',
        );
      }
    });
  }, [desktopBridge]);

  // Subscribe to Android native APK in-app updater progress events
  useEffect(() => {
    if (!isAndroidNative) return;
    return subscribeNativeApkUpdateProgress((progress) => {
      setAndroidProgress(progress);
      if (progress.phase === 'downloading') {
        setStatusTone('info');
        if (progress.message) {
          setActionStatus(progress.message);
        }
      } else if (progress.phase === 'permission') {
        setAndroidUpdating(false);
        setAndroidNeedsPermission(true);
        setStatusTone('info');
        setActionStatus(
          progress.message ||
            'Activa «Instalar apps desconocidas» para MeloDix y pulsa de nuevo para instalar el APK descargado.',
        );
      } else if (progress.phase === 'launching') {
        setAndroidUpdating(false);
        setAndroidNeedsPermission(false);
        setDownloadStarted(true);
        setStatusTone('info');
        setActionStatus('Descarga completada. Abriendo instalador de Android...');
      } else if (progress.phase === 'error') {
        setAndroidUpdating(false);
        setStatusTone('error');
        setActionStatus(
          progress.message || 'No se pudo descargar la actualización dentro de la app.',
        );
      }
    });
  }, [isAndroidNative]);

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
          if (isElectron || isAndroidNative) {
            const target = pickPlatformDownload(data, {
              isPortable: Boolean(desktopBridge?.isPortable),
            });
            if (!target.isDirectAsset) return;
          }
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
    let installingRef: ServiceWorker | null = null;
    let onInstallingStateChange: (() => void) | null = null;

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
            if (installingRef && onInstallingStateChange) {
              installingRef.removeEventListener('statechange', onInstallingStateChange);
            }
            installingRef = installing;
            onInstallingStateChange = () => {
              if (!cancelled && installing.state === 'installed' && sw.controller) {
                setWaitingWorker(installing);
              }
            };
            installing.addEventListener('statechange', onInstallingStateChange);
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
        if (installingRef && onInstallingStateChange) {
          installingRef.removeEventListener('statechange', onInstallingStateChange);
        }
      } catch {
        // Ignore cleanup errors
      }
    };
  }, []);

  const hasUpdate = Boolean(releaseUpdate || waitingWorker);
  const visible = splashCleared && hasUpdate && !dismissed;

  const isUpdating = desktopUpdating || androidUpdating;

  const handleDismiss = useCallback(() => {
    if (isUpdating) return;
    setDismissed(true);
  }, [isUpdating]);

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

  const platformTarget = releaseUpdate
    ? pickPlatformDownload(releaseUpdate, { isPortable: Boolean(desktopBridge?.isPortable) })
    : null;
  const sizeLabel = platformTarget
    ? formatSizeMb(platformTarget.sizeBytes)
    : releaseUpdate
      ? formatSizeMb(releaseUpdate.sizeBytes)
      : null;
  const notesPreview = releaseUpdate ? formatReleaseNotesPreview(releaseUpdate.releaseNotes) : [];

  const applyServiceWorker = (worker: ServiceWorker) => {
    setApplyingSw(true);
    setStatusTone('info');
    setActionStatus('Instalando actualización y reiniciando MeloDix...');
    let fallbackTimer: number | null = null;
    const reloadOnSwitch = () => {
      if (fallbackTimer !== null) {
        window.clearTimeout(fallbackTimer);
        fallbackTimer = null;
      }
      window.location.reload();
    };
    try {
      if (typeof navigator !== 'undefined' && navigator.serviceWorker?.addEventListener) {
        navigator.serviceWorker.addEventListener('controllerchange', reloadOnSwitch, {
          once: true,
        });
      }
      worker.postMessage({ type: 'SKIP_WAITING' });
    } catch {
      // Reload fallback runs right below
    }
    fallbackTimer = window.setTimeout(() => {
      fallbackTimer = null;
      if (worker.state === 'activated' || worker.state === 'redundant') {
        window.location.reload();
      } else {
        setApplyingSw(false);
        setActionStatus('La actualización tardó más de lo normal. Recarga la página para aplicarla.');
      }
    }, 3500);
  };

  const handleWebCheckAndUpdate = async () => {
    setCheckingWebUpdate(true);
    setStatusTone('info');
    setActionStatus('Comprobando si la nueva versión web está lista...');
    try {
      if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
        const reg = await navigator.serviceWorker.getRegistration();
        if (reg) {
          await reg.update().catch(() => {});
          if (reg.waiting) {
            setWaitingWorker(reg.waiting);
            applyServiceWorker(reg.waiting);
            return;
          }
          if (reg.installing) {
            const installing = reg.installing;
            await new Promise<void>((resolve) => {
              const onState = () => {
                if (installing.state === 'installed' || installing.state === 'redundant') {
                  window.clearTimeout(timeout);
                  installing.removeEventListener('statechange', onState);
                  resolve();
                }
              };
              const timeout = window.setTimeout(() => {
                installing.removeEventListener('statechange', onState);
                resolve();
              }, 4500);
              installing.addEventListener('statechange', onState);
            });
            if (reg.waiting) {
              setWaitingWorker(reg.waiting);
              applyServiceWorker(reg.waiting);
              return;
            }
          }
        }
      }
      setStatusTone('info');
      setActionStatus(
        'La versión web aún no se ha actualizado en el servidor. Recarga la página en unos minutos o pulsa «Descargar» para instalar la app.',
      );
    } finally {
      setCheckingWebUpdate(false);
    }
  };

  const handleInstallUpdate = () => {
    if (waitingWorker) {
      applyServiceWorker(waitingWorker);
      return;
    }

    // 1. Electron desktop: real in-app download + progress + auto-launch installer + quit
    if (canUseDesktopUpdater && desktopBridge?.installUpdate && platformTarget?.isDirectAsset) {
      setDesktopUpdating(true);
      setStatusTone('info');
      setDesktopProgress({ phase: 'downloading', receivedBytes: 0, totalBytes: 0, percent: 0 });
      setActionStatus(`Descargando ${platformTarget.filename}...`);
      void desktopBridge
        .installUpdate({
          url: platformTarget.url,
          filename: platformTarget.filename,
        })
        .then((res) => {
          if (!res?.ok) {
            setDesktopUpdating(false);
            setStatusTone('error');
            setActionStatus(
              res?.error ||
                'No se pudo actualizar automáticamente. Pulsa «Descargar» para bajarla desde el navegador.',
            );
          }
        })
        .catch(() => {
          setDesktopUpdating(false);
          setStatusTone('error');
          setActionStatus(
            'No se pudo actualizar automáticamente. Pulsa «Descargar» para bajarla desde el navegador.',
          );
        });
      return;
    }

    // 2. Android native APK: in-app download + progress + FileProvider system installer
    if (canUseAndroidUpdater && platformTarget?.isDirectAsset) {
      setAndroidUpdating(true);
      setStatusTone('info');
      setAndroidProgress({
        phase: 'downloading',
        receivedBytes: 0,
        totalBytes: platformTarget.sizeBytes ?? 0,
        percent: 0,
      });
      setActionStatus(
        androidNeedsPermission
          ? 'Abriendo instalador de Android...'
          : `Descargando ${platformTarget.filename}...`,
      );
      void startNativeApkUpdate({
        url: platformTarget.url,
        filename: platformTarget.filename,
      }).then((res) => {
        if (res.unimplemented) {
          setAndroidUpdating(false);
          setAndroidProgress(null);
          triggerFileDownload(platformTarget.url, platformTarget.filename);
          setDownloadStarted(true);
          setStatusTone('info');
          setActionStatus(platformTarget.installHint);
          return;
        }
        if (res.needsPermission) {
          setAndroidUpdating(false);
          setAndroidNeedsPermission(true);
          setStatusTone('info');
          setActionStatus(
            'Activa «Instalar apps desconocidas» para MeloDix y pulsa de nuevo para instalar el APK descargado.',
          );
          return;
        }
        if (!res.ok) {
          setAndroidUpdating(false);
          setStatusTone('error');
          setActionStatus(
            res.error ||
              'No se pudo actualizar automáticamente. Pulsa «Descargar» para bajarla desde el navegador.',
          );
        }
      });
      return;
    }

    // 3. Web / PWA (not native Android, not Electron): check SW first instead of looping downloads
    if (!isElectron && !isAndroidNative) {
      void handleWebCheckAndUpdate();
      return;
    }

    // 4. Older Android APK or fallback external download
    if (platformTarget) {
      triggerFileDownload(platformTarget.url, platformTarget.filename);
      setDownloadStarted(true);
      setStatusTone('info');
      setActionStatus(platformTarget.installHint);
    }
  };

  const handleDownloadClick = () => {
    if (!platformTarget) {
      if (onOpenDownloads) {
        setDismissed(true);
        onOpenDownloads();
      }
      return;
    }
    if (isElectron && desktopBridge?.openExternalUpdate) {
      void desktopBridge.openExternalUpdate(platformTarget.url).then((res) => {
        if (!res?.ok) {
          triggerFileDownload(platformTarget.url, platformTarget.filename);
        }
      });
    } else {
      triggerFileDownload(platformTarget.url, platformTarget.filename);
    }
    setDownloadStarted(true);
    setStatusTone('info');
    setActionStatus(platformTarget.installHint);
  };

  const activeProgress = desktopUpdating ? desktopProgress : androidProgress;
  const isBusy = applyingSw || checkingWebUpdate || isUpdating;
  const percent = activeProgress?.percent ?? null;

  let primaryLabel = 'Instalar actualización';
  if (applyingSw) {
    primaryLabel = 'Instalando...';
  } else if (checkingWebUpdate) {
    primaryLabel = 'Comprobando...';
  } else if (isUpdating) {
    primaryLabel =
      activeProgress?.phase === 'launching'
        ? 'Abriendo instalador...'
        : percent !== null
          ? `Descargando ${percent}%...`
          : 'Descargando...';
  } else if (!waitingWorker && canUseDesktopUpdater && platformTarget?.isDirectAsset) {
    primaryLabel =
      platformTarget.platform === 'windows-setup'
        ? 'Descargar e instalar ahora'
        : 'Descargar nueva versión';
  } else if (!waitingWorker && isAndroidNative && platformTarget?.isDirectAsset) {
    if (androidNeedsPermission) {
      primaryLabel = 'Instalar APK descargado';
    } else {
      primaryLabel = downloadStarted ? 'Volver a descargar APK' : 'Descargar e instalar APK';
    }
  } else if (!waitingWorker && !isElectron && !isAndroidNative) {
    primaryLabel = 'Actualizar ahora';
  }

  const descriptionText = waitingWorker
    ? 'Se ha descargado una nueva versión de la aplicación web. ¿Quieres instalarla ahora para aplicar los cambios?'
    : canUseDesktopUpdater && platformTarget?.platform === 'windows-setup'
      ? 'La nueva versión se descargará aquí mismo, se abrirá el instalador y MeloDix se cerrará para actualizarse correctamente.'
      : isAndroidNative
        ? 'La nueva versión se descargará aquí mismo y se abrirá el instalador de Android para actualizar encima sin perder tus datos.'
        : 'Hay una nueva versión disponible. Pulsa actualizar para comprobar la web o descárgala directamente para tu dispositivo.';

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
            disabled={isUpdating}
            aria-label="Cerrar aviso de actualización"
            className="p-1.5 rounded-full text-[#A79EC4] hover:text-white hover:bg-white/10 transition-colors shrink-0 disabled:opacity-40"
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

        <p className="text-xs sm:text-[13px] text-[#CFC6E8] leading-relaxed">{descriptionText}</p>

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

        {isUpdating && (
          <div className="space-y-1.5">
            <div className="h-2 w-full overflow-hidden rounded-full bg-white/10">
              <div
                className="h-full rounded-full bg-gradient-to-r from-[#9333EA] to-[#C084FC] transition-[width] duration-150"
                style={{ width: `${percent !== null ? Math.max(4, percent) : 25}%` }}
              />
            </div>
            {activeProgress && activeProgress.receivedBytes > 0 && (
              <p className="text-[11px] text-[#A79EC4] tabular-nums text-right">
                {formatSizeMb(activeProgress.receivedBytes)}
                {activeProgress.totalBytes > 0
                  ? ` / ${formatSizeMb(activeProgress.totalBytes)}`
                  : ''}
              </p>
            )}
          </div>
        )}

        {actionStatus && (
          <div
            className={`rounded-xl border px-3.5 py-2.5 text-xs flex items-start gap-2 leading-snug ${
              statusTone === 'error'
                ? 'border-rose-500/40 bg-rose-950/35 text-rose-200'
                : 'border-emerald-500/35 bg-emerald-950/35 text-emerald-200'
            }`}
          >
            {statusTone === 'error' ? (
              <AlertCircle className="h-4 w-4 text-rose-400 shrink-0 mt-0.5" aria-hidden="true" />
            ) : (
              <CheckCircle2
                className="h-4 w-4 text-emerald-400 shrink-0 mt-0.5"
                aria-hidden="true"
              />
            )}
            <span>{actionStatus}</span>
          </div>
        )}

        <div className="flex flex-col gap-2 pt-1">
          <button
            type="button"
            onClick={handleInstallUpdate}
            disabled={isBusy}
            className="w-full py-2.5 px-4 rounded-xl bg-[#9333EA] hover:bg-[#A855F7] text-white text-sm font-semibold transition-colors flex items-center justify-center gap-2 disabled:opacity-65 whitespace-nowrap"
          >
            {isBusy ? (
              <RefreshCw className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : (
              <ArrowUpCircle className="h-4 w-4" aria-hidden="true" />
            )}
            <span>{primaryLabel}</span>
          </button>

          <div className="flex items-center gap-2">
            {releaseUpdate && (
              <button
                type="button"
                onClick={handleDownloadClick}
                disabled={isUpdating}
                className="flex-1 py-2.5 px-4 rounded-xl border border-[#453175] bg-[#1C1235] hover:bg-[#271949] text-[#E9D5FF] text-xs font-semibold transition-colors flex items-center justify-center gap-1.5 whitespace-nowrap disabled:opacity-50"
              >
                {platformTarget?.isDirectAsset ? (
                  <Download className="h-3.5 w-3.5 text-[#C084FC]" aria-hidden="true" />
                ) : (
                  <ExternalLink className="h-3.5 w-3.5 text-[#C084FC]" aria-hidden="true" />
                )}
                <span>{statusTone === 'error' ? 'Abrir descarga' : 'Descargar'}</span>
              </button>
            )}

            <button
              type="button"
              onClick={handleDismiss}
              disabled={isUpdating}
              className="flex-1 py-2.5 px-4 rounded-xl border border-white/10 bg-white/[0.04] hover:bg-white/[0.08] text-xs font-semibold text-[#D5CCEE] transition-colors whitespace-nowrap disabled:opacity-50"
            >
              No
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
