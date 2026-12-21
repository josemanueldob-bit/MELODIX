/*
 * SPDX-License-Identifier: GPL-3.0-or-later
 * Copyright (C) 2026 Colaboradores de MeloDix
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import {
  ArrowUpCircle,
  CheckCircle2,
  Download,
  Loader2,
  RefreshCw,
  X,
} from 'lucide-react';
import {
  formatReleaseNotesPreview,
  getCurrentAppVersion,
  isNewerVersion,
  normalizeVersionLabel,
  pickPlatformDownload,
  type ReleaseUpdateInfo,
} from '../utils/appUpdate';
import { isTvBackKey } from './TvModeStageParts';
import type { AppLanguage } from '../types/music';

export type TvUpdateCheckStatus = 'idle' | 'checking' | 'available' | 'up-to-date' | 'error';

export interface TvUpdateState {
  currentVersion: string;
  status: TvUpdateCheckStatus;
  release: ReleaseUpdateInfo | null;
  hasUpdate: boolean;
  tvApkUrl: string;
  tvSizeBytes: number | null;
  checkNow: () => Promise<void>;
}

const TV_APK_FALLBACK_URL =
  'https://github.com/josemanueldob-bit/MELODIX/releases/latest/download/MeloDix-TV.apk';

function formatSizeMb(bytes: number | null | undefined): string | null {
  if (!bytes || bytes <= 0) return null;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function triggerTvApkDownload(url: string): void {
  const link = document.createElement('a');
  link.href = url;
  link.download = 'MeloDix-TV.apk';
  link.rel = 'noopener noreferrer';
  link.target = '_blank';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}

export function useTvUpdateChecker(enabled = true): TvUpdateState {
  const currentVersion = getCurrentAppVersion();
  const [status, setStatus] = useState<TvUpdateCheckStatus>('idle');
  const [release, setRelease] = useState<ReleaseUpdateInfo | null>(null);
  const inFlightRef = useRef(false);

  const checkNow = useCallback(async () => {
    if (inFlightRef.current) return;
    inFlightRef.current = true;
    setStatus('checking');
    try {
      const win = window as unknown as { __melodixApiReady?: Promise<void> };
      if (win.__melodixApiReady) {
        await win.__melodixApiReady;
      }
      const res = await fetch('/api/releases/apk-status?fresh=1', { cache: 'no-store' });
      if (!res.ok) throw new Error('status_failed');
      const data = (await res.json()) as ReleaseUpdateInfo | null;
      if (!data || typeof data.version !== 'string' || !data.version.trim()) {
        setStatus('error');
        return;
      }
      setRelease(data);
      if (isNewerVersion(data.version, currentVersion)) {
        setStatus('available');
      } else {
        setStatus('up-to-date');
      }
    } catch {
      setStatus('error');
    } finally {
      inFlightRef.current = false;
    }
  }, [currentVersion]);

  useEffect(() => {
    if (!enabled) return;
    const timer = window.setTimeout(() => {
      void checkNow();
    }, 2600);
    return () => window.clearTimeout(timer);
  }, [enabled, checkNow]);

  const hasUpdate = Boolean(
    status === 'available' && release && isNewerVersion(release.version, currentVersion),
  );
  const target = release ? pickPlatformDownload(release, { forceTv: true }) : null;
  const tvApkUrl = target?.url || TV_APK_FALLBACK_URL;
  const tvSizeBytes = target?.sizeBytes ?? release?.tvSizeBytes ?? null;

  return {
    currentVersion,
    status,
    release,
    hasUpdate,
    tvApkUrl,
    tvSizeBytes,
    checkNow,
  };
}

interface TvUpdateSettingsCardProps {
  language: AppLanguage;
  update: TvUpdateState;
  onOpenUpdateModal: () => void;
}

export function TvUpdateSettingsCard({
  language,
  update,
  onOpenUpdateModal,
}: TvUpdateSettingsCardProps) {
  const isEn = language === 'en';
  const isChecking = update.status === 'checking';
  const sizeLabel = formatSizeMb(update.tvSizeBytes);

  return (
    <div className="flex flex-col gap-3 rounded-2xl bg-white/[0.05] px-5 py-4">
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <div className="flex items-center gap-2 text-base font-medium text-white">
            <ArrowUpCircle
              className={`h-4 w-4 shrink-0 ${update.hasUpdate ? 'text-[#C084FC]' : 'text-white/75'}`}
              aria-hidden="true"
            />
            <span>{isEn ? 'TV App Updates' : 'Actualizaciones de TV'}</span>
          </div>
          <p className="mt-1 text-xs text-white/60">
            {isChecking
              ? isEn
                ? 'Checking for updates...'
                : 'Comprobando si hay una versión nueva...'
              : update.hasUpdate && update.release
                ? isEn
                  ? `New version ready: ${normalizeVersionLabel(update.release.version)}${sizeLabel ? ` · ${sizeLabel}` : ''}`
                  : `Nueva versión disponible: ${normalizeVersionLabel(update.release.version)}${sizeLabel ? ` · ${sizeLabel}` : ''}`
                : update.status === 'up-to-date'
                  ? isEn
                    ? `You are up to date (${normalizeVersionLabel(update.currentVersion)}).`
                    : `Tienes la última versión (${normalizeVersionLabel(update.currentVersion)}).`
                  : update.status === 'error'
                    ? isEn
                      ? 'Could not check right now. Try again.'
                      : 'No se pudo comprobar ahora. Reintenta en unos segundos.'
                    : isEn
                      ? `Current version: ${normalizeVersionLabel(update.currentVersion)}`
                      : `Versión instalada: ${normalizeVersionLabel(update.currentVersion)}`}
          </p>
        </div>

        <span className="rounded-lg bg-white/10 px-2.5 py-1 font-mono text-xs text-white/80 shrink-0 tabular-nums">
          {normalizeVersionLabel(update.currentVersion)}
        </span>
      </div>

      <div className="flex flex-wrap items-center gap-2.5">
        {update.hasUpdate && (
          <button
            type="button"
            data-tv-focusable="true"
            onClick={onOpenUpdateModal}
            className="flex items-center gap-2 px-4 py-2 rounded-xl bg-white hover:bg-white/90 text-sm font-semibold text-[#090611] transition-colors"
          >
            <Download className="h-4 w-4" aria-hidden="true" />
            <span>
              {isEn ? 'Update now' : 'Actualizar ahora'}
            </span>
          </button>
        )}

        <button
          type="button"
          data-tv-focusable="true"
          disabled={isChecking}
          onClick={() => void update.checkNow()}
          className="flex items-center gap-2 px-4 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-sm font-medium text-white transition-colors disabled:opacity-60"
        >
          {isChecking ? (
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          ) : (
            <RefreshCw className="h-4 w-4" aria-hidden="true" />
          )}
          <span>{isEn ? 'Check for updates' : 'Buscar actualización'}</span>
        </button>
      </div>
    </div>
  );
}

interface TvUpdateModalProps {
  open: boolean;
  language: AppLanguage;
  update: TvUpdateState;
  onClose: () => void;
}

export function TvUpdateModal({
  open,
  language,
  update,
  onClose,
}: TvUpdateModalProps) {
  const isEn = language === 'en';
  const [downloadStarted, setDownloadStarted] = useState(false);
  const [qrDataUrl, setQrDataUrl] = useState('');
  const primaryBtnRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!open) {
      setDownloadStarted(false);
      return;
    }
    const timer = window.setTimeout(() => {
      primaryBtnRef.current?.focus();
    }, 60);
    return () => window.clearTimeout(timer);
  }, [open]);

  useEffect(() => {
    if (!open || !update.tvApkUrl) return;
    let cancelled = false;
    QRCode.toDataURL(update.tvApkUrl, {
      width: 260,
      margin: 2,
      errorCorrectionLevel: 'M',
      color: { dark: '#0A0713', light: '#FFFFFF' },
    })
      .then((url) => {
        if (!cancelled) setQrDataUrl(url);
      })
      .catch(() => {
        if (!cancelled) setQrDataUrl('');
      });
    return () => {
      cancelled = true;
    };
  }, [open, update.tvApkUrl]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (isTvBackKey(e, false)) {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open || !update.release) return null;

  const sizeLabel = formatSizeMb(update.tvSizeBytes);
  const notesPreview = formatReleaseNotesPreview(update.release.releaseNotes);

  return (
    <div
      className="fixed inset-0 z-[210] flex items-center justify-center bg-black/80 backdrop-blur-md p-6 lg:p-10"
      role="dialog"
      aria-modal="true"
      aria-labelledby="tv-update-title"
    >
      <div className="w-full max-w-3xl rounded-3xl border border-white/15 bg-gradient-to-b from-[#161028] to-[#090611] p-7 lg:p-9 shadow-2xl shadow-black/80 text-white">
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            <p className="inline-flex items-center gap-2 font-mono text-xs uppercase tracking-[0.18em] text-[#C084FC]">
              <ArrowUpCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{isEn ? 'TV update ready' : 'Actualización para TV lista'}</span>
            </p>
            <h2
              id="tv-update-title"
              className="mt-2 font-display text-3xl lg:text-4xl font-bold tracking-tight text-white"
            >
              MeloDix TV {normalizeVersionLabel(update.release.version)}
            </h2>
          </div>

          <button
            type="button"
            data-tv-focusable="true"
            onClick={onClose}
            aria-label={isEn ? 'Close' : 'Cerrar'}
            className="flex h-11 w-11 items-center justify-center rounded-full bg-white/10 hover:bg-white/20 text-white transition-colors shrink-0"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        <div className="mt-6 grid grid-cols-1 md:grid-cols-[1fr_200px] gap-6 lg:gap-8 items-center">
          <div className="flex flex-col gap-4">
            <div className="flex flex-wrap items-center gap-2.5 text-sm">
              <span className="rounded-lg bg-white/10 px-3 py-1 font-mono text-white/75 tabular-nums">
                {normalizeVersionLabel(update.currentVersion)}
              </span>
              <span className="text-white/40" aria-hidden="true">→</span>
              <span className="rounded-lg border border-[#7E22CE]/60 bg-[#2E1065]/60 px-3 py-1 font-mono font-semibold text-[#F3E8FF] tabular-nums">
                {normalizeVersionLabel(update.release.version)}
              </span>
              {sizeLabel && (
                <span className="text-xs text-white/55 tabular-nums ml-1">{sizeLabel}</span>
              )}
            </div>

            <p className="text-sm lg:text-base text-white/75 leading-relaxed">
              {isEn
                ? 'Download MeloDix-TV.apk directly without re-entering any Downloader code. When it finishes, open it from Downloads to update in place without losing your data.'
                : 'Descarga la nueva MeloDix-TV.apk directamente desde aquí, sin volver a meter el código de Downloader. Al terminar, ábrela desde Descargas para actualizar encima sin perder tus datos.'}
            </p>

            {notesPreview.length > 0 && (
              <ul className="rounded-2xl border border-white/10 bg-black/30 px-4 py-3 space-y-1.5 text-xs lg:text-sm text-white/80">
                {notesPreview.map((line, idx) => (
                  <li key={idx} className="flex items-start gap-2.5 leading-snug">
                    <span className="mt-2 h-1.5 w-1.5 rounded-full bg-[#C084FC] shrink-0" />
                    <span>{line}</span>
                  </li>
                ))}
              </ul>
            )}

            {downloadStarted && (
              <div className="flex items-start gap-2.5 rounded-2xl border border-emerald-500/35 bg-emerald-950/35 px-4 py-3 text-xs lg:text-sm text-emerald-200 leading-snug">
                <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0 mt-0.5" aria-hidden="true" />
                <span>
                  {isEn
                    ? 'Download started. When finished, open Notifications or Files → Downloads → MeloDix-TV.apk to install over your current version.'
                    : 'Descarga iniciada. Cuando termine, abre Notificaciones o Archivos → Descargas → MeloDix-TV.apk para instalar encima.'}
                </span>
              </div>
            )}

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <button
                ref={primaryBtnRef}
                type="button"
                data-tv-focusable="true"
                onClick={() => {
                  triggerTvApkDownload(update.tvApkUrl);
                  setDownloadStarted(true);
                }}
                className="flex items-center gap-2.5 px-6 py-3.5 rounded-xl bg-white hover:bg-white/90 text-[#090611] text-base font-semibold transition-colors"
              >
                <Download className="h-5 w-5" aria-hidden="true" />
                <span>
                  {downloadStarted
                    ? isEn
                      ? 'Download again'
                      : 'Volver a descargar APK'
                    : isEn
                      ? 'Download MeloDix-TV.apk'
                      : 'Descargar MeloDix-TV.apk'}
                </span>
              </button>

              <button
                type="button"
                data-tv-focusable="true"
                onClick={onClose}
                className="px-5 py-3.5 rounded-xl bg-white/10 hover:bg-white/20 text-white text-base font-medium transition-colors"
              >
                {isEn ? 'Later' : 'Más tarde'}
              </button>
            </div>
          </div>

          {/* Direct APK QR backup if a TV WebView restricts direct downloads */}
          <div className="hidden md:flex flex-col items-center gap-3">
            <div className="h-[180px] w-[180px] rounded-2xl bg-white p-2.5 shadow-xl shadow-black/60 flex items-center justify-center">
              {qrDataUrl ? (
                <img
                  src={qrDataUrl}
                  alt={isEn ? 'Direct download QR for MeloDix-TV.apk' : 'QR de descarga directa de MeloDix-TV.apk'}
                  className="h-full w-full object-contain rounded-lg"
                />
              ) : (
                <Loader2 className="h-7 w-7 animate-spin text-[#1D1530]" aria-hidden="true" />
              )}
            </div>
            <p className="text-[11px] text-white/55 text-center leading-snug">
              {isEn
                ? 'Backup QR to download MeloDix-TV.apk'
                : 'QR alternativo por si tu TV bloquea descargas directas'}
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
