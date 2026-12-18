/*
 * SPDX-License-Identifier: GPL-3.0-or-later
 * Copyright (C) 2026 Colaboradores de MeloDix
 */

import { useState } from 'react';
import {
  Check,
  Copy,
  Download,
  ExternalLink,
  Laptop,
  Share2,
  Smartphone,
  WifiOff,
  X,
} from 'lucide-react';
import { useOnlineStatus, usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  compact?: boolean;
  onOpenPortal?: () => void;
}

export function PWAInstallButton({ compact = false, onOpenPortal }: PWAInstallButtonProps) {
  const { isInstallable, isInstalled, isIOS, isAndroid, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);
  const [copied, setCopied] = useState(false);

  if (isInstalled) return null;

  const isInIframe =
    typeof window !== 'undefined' &&
    (() => {
      try {
        return window.self !== window.top;
      } catch {
        return true;
      }
    })();

  const appUrl = typeof window !== 'undefined' ? window.location.origin : '';
  const canWebShare =
    typeof navigator !== 'undefined' && typeof navigator.share === 'function';

  const handleClick = async () => {
    if (isInstallable) {
      const accepted = await install();
      if (accepted) return;
    }
    setShowGuide(true);
  };

  const handleCopyUrl = async () => {
    if (!appUrl) return;
    try {
      await navigator.clipboard.writeText(appUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Fallback ignored if clipboard denied
    }
  };

  const handleShareUrl = async () => {
    if (!appUrl || !canWebShare) return;
    try {
      await navigator.share({
        title: 'MeloDix',
        text: 'Instala MeloDix en tu móvil',
        url: appUrl,
      });
    } catch {
      // User cancelled share sheet
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={() => void handleClick()}
        aria-label="Instalar MeloDix en tu teléfono o PC"
        className={`inline-flex items-center gap-1.5 rounded-lg border border-[#453175] bg-[#1C1235] hover:bg-[#271949] text-[#E9D5FF] font-medium transition-colors whitespace-nowrap ${
          compact ? 'px-2.5 py-1.5 text-xs' : 'px-3.5 py-2 text-xs'
        }`}
      >
        <Download className="h-3.5 w-3.5 text-[#C084FC]" aria-hidden="true" />
        <span>
          {compact
            ? isInstallable
              ? 'Instalar app'
              : 'Instalar'
            : 'Instalar en móvil o PC'}
        </span>
      </button>

      {showGuide && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Instalar MeloDix en el teléfono o PC"
        >
          <div className="w-full max-w-lg rounded-2xl border border-[#3B2A66] bg-[#130F21] p-5 sm:p-6 flex flex-col gap-4 shadow-2xl shadow-black/70 max-h-[90vh] overflow-y-auto">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="font-display text-lg font-bold text-[#F5F3FF]">
                  Descargar e instalar MeloDix en el teléfono
                </h3>
                <p className="text-xs text-[#A79EC4] mt-0.5">
                  Instala MeloDix como app independiente con icono propio y pantalla completa en Android, iPhone y PC.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                aria-label="Cerrar instrucciones de instalación"
                className="p-1.5 rounded-lg text-[#A79EC4] hover:text-white hover:bg-white/10"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {appUrl && (
              <div className="rounded-xl border border-[#453175] bg-[#1A1230] p-3.5 flex flex-col gap-2.5">
                <p className="text-xs font-semibold text-[#E9D5FF]">
                  {isInIframe
                    ? 'Ábrelo en una pestaña directa del navegador (o envía el enlace a tu móvil) para instalarlo:'
                    : 'Abre este enlace en tu teléfono para instalar la app:'}
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  <a
                    href={appUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#9333EA] hover:bg-[#A855F7] text-white text-xs font-semibold transition-colors"
                  >
                    <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Abrir en pestaña directa</span>
                  </a>
                  <button
                    type="button"
                    onClick={() => void handleCopyUrl()}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#3E2B6B] bg-[#120C22] hover:bg-[#231742] text-xs font-medium text-[#E9D5FF] transition-colors"
                  >
                    {copied ? (
                      <>
                        <Check className="h-3.5 w-3.5 text-[#1ED760]" aria-hidden="true" />
                        <span>Enlace copiado</span>
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5 text-[#C084FC]" aria-hidden="true" />
                        <span>Copiar enlace</span>
                      </>
                    )}
                  </button>
                  {canWebShare && (
                    <button
                      type="button"
                      onClick={() => void handleShareUrl()}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#3E2B6B] bg-[#120C22] hover:bg-[#231742] text-xs font-medium text-[#E9D5FF] transition-colors"
                    >
                      <Share2 className="h-3.5 w-3.5 text-[#C084FC]" aria-hidden="true" />
                      <span>Enviar al móvil</span>
                    </button>
                  )}
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div
                className={`rounded-xl border p-4 flex flex-col gap-2 ${
                  isIOS || isAndroid
                    ? 'border-[#7E22CE] bg-[#191030]'
                    : 'border-[#2C204A] bg-[#0D0818]'
                }`}
              >
                <div className="flex items-center gap-2 text-sm font-bold text-[#F5F3FF]">
                  <Smartphone className="h-4 w-4 text-[#C084FC]" aria-hidden="true" />
                  <span>Teléfono (Android / iPhone)</span>
                </div>
                <ol className="text-xs text-[#D3C9ED] space-y-1.5 leading-relaxed list-decimal list-inside">
                  <li>
                    <strong>Android (Chrome):</strong> abre el enlace directo y pulsa el menú{' '}
                    <span className="font-mono">⋮</span> &gt; <strong>Instalar aplicación</strong>.
                  </li>
                  <li>
                    <strong>iPhone / iPad (Safari):</strong> abre el enlace, pulsa{' '}
                    <strong>Compartir</strong> y elige{' '}
                    <strong>Añadir a pantalla de inicio</strong>.
                  </li>
                </ol>
              </div>

              <div className="rounded-xl border border-[#2C204A] bg-[#0D0818] p-4 flex flex-col gap-2">
                <div className="flex items-center gap-2 text-sm font-bold text-[#F5F3FF]">
                  <Laptop className="h-4 w-4 text-[#C084FC]" aria-hidden="true" />
                  <span>Ordenador (Windows / Mac)</span>
                </div>
                <ol className="text-xs text-[#D3C9ED] space-y-1.5 leading-relaxed list-decimal list-inside">
                  <li>
                    Abre en <strong>Chrome</strong> o <strong>Edge</strong> y pulsa el icono de{' '}
                    <strong>Instalar</strong> en la barra de direcciones.
                  </li>
                  <li>
                    En <strong>Safari (Mac)</strong>: menú <em>Archivo</em> &gt;{' '}
                    <strong>Añadir al Dock</strong>.
                  </li>
                </ol>
              </div>
            </div>

            {isIOS && (
              <p className="text-[11px] text-[#A79EC4]">
                En iPhone y iPad usa Safari para poder añadir MeloDix a tu pantalla de inicio.
              </p>
            )}

            <div className="flex flex-wrap items-center gap-2">
              {onOpenPortal && (
                <button
                  type="button"
                  onClick={() => {
                    setShowGuide(false);
                    onOpenPortal();
                  }}
                  className="flex-1 py-2.5 px-4 rounded-xl border border-[#463178] bg-[#1C1235] hover:bg-[#271949] text-xs font-semibold text-[#E9D5FF] transition-colors whitespace-nowrap"
                >
                  Ver centro de descargas
                </button>
              )}
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                className="flex-1 py-2.5 px-4 rounded-xl bg-[#251845] hover:bg-[#312059] border border-[#463178] text-xs font-semibold text-white transition-colors"
              >
                Cerrar
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

export function QuickWebInstallModal() {
  const { isInstallable, isInstalled, isIOS, isAndroid, install } = usePWAInstall();
  const [open, setOpen] = useState(() => {
    if (typeof window === 'undefined') return false;
    const params = new URLSearchParams(window.location.search);
    return params.get('install') === '1';
  });
  const [installing, setInstalling] = useState(false);

  if (!open) return null;

  const dismiss = () => {
    setOpen(false);
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      if (url.searchParams.has('install')) {
        url.searchParams.delete('install');
        window.history.replaceState({}, '', `${url.pathname}${url.search}${url.hash}`);
      }
    }
  };

  const handleInstallNow = async () => {
    if (!isInstallable) return;
    setInstalling(true);
    try {
      const accepted = await install();
      if (accepted) {
        dismiss();
      }
    } finally {
      setInstalling(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="Instalar MeloDix como aplicación"
    >
      <div className="w-full max-w-md rounded-2xl border border-[#4D3480] bg-gradient-to-b from-[#170E2E] to-[#0B0617] p-6 flex flex-col gap-4 shadow-2xl shadow-black/75">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="font-mono text-[11px] uppercase tracking-widest text-[#C084FC]">
              Instalación instantánea
            </p>
            <h3 className="font-display text-xl font-bold text-white mt-0.5">
              Instalar MeloDix en tu dispositivo
            </h3>
          </div>
          <button
            type="button"
            onClick={dismiss}
            aria-label="Cerrar asistente de instalación"
            className="p-1.5 rounded-full text-[#A79EC4] hover:text-white hover:bg-white/10"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {isInstalled ? (
          <div className="rounded-xl border border-emerald-500/35 bg-emerald-950/30 p-4 text-xs text-emerald-200 flex items-center gap-2.5">
            <Check className="h-4 w-4 text-emerald-400 shrink-0" aria-hidden="true" />
            <span>MeloDix ya está instalado en este dispositivo.</span>
          </div>
        ) : isInstallable ? (
          <button
            type="button"
            onClick={() => void handleInstallNow()}
            disabled={installing}
            className="w-full py-3.5 px-5 rounded-xl bg-[#9333EA] hover:bg-[#A855F7] text-white text-sm font-bold shadow-lg shadow-purple-900/40 transition-colors flex items-center justify-center gap-2 disabled:opacity-60"
          >
            <Download className="h-4 w-4" aria-hidden="true" />
            <span>{installing ? 'Abriendo instalador...' : 'Instalar MeloDix ahora'}</span>
          </button>
        ) : (
          <div className="rounded-xl border border-white/10 bg-white/[0.03] p-4 flex flex-col gap-2 text-xs text-[#D5CCEE] leading-relaxed">
            {isIOS ? (
              <p>
                En <strong>Safari (iPhone/iPad)</strong>: pulsa el botón{' '}
                <strong>Compartir</strong> y elige <strong>Añadir a pantalla de inicio</strong>.
              </p>
            ) : isAndroid ? (
              <p>
                En <strong>Chrome (Android)</strong>: abre el menú{' '}
                <span className="font-mono font-bold">⋮</span> arriba a la derecha y pulsa{' '}
                <strong>Instalar aplicación</strong> o <strong>Añadir a pantalla de inicio</strong>.
              </p>
            ) : (
              <p>
                En <strong>Chrome o Edge</strong>: haz clic en el icono de{' '}
                <strong>Instalar MeloDix</strong> en la barra de direcciones arriba a la derecha.
              </p>
            )}
          </div>
        )}

        <button
          type="button"
          onClick={dismiss}
          className="w-full py-2.5 px-4 rounded-xl border border-white/10 bg-white/[0.04] hover:bg-white/[0.08] text-xs font-semibold text-[#E9D5FF] transition-colors"
        >
          Continuar al reproductor
        </button>
      </div>
    </div>
  );
}

export function OfflineIndicator() {
  const isOnline = useOnlineStatus();
  if (isOnline) return null;

  return (
    <div
      role="status"
      className="fixed bottom-20 left-3 z-50 flex items-center gap-2 rounded-lg border border-amber-400/40 bg-amber-950/90 px-3 py-1.5 text-xs font-medium text-amber-200 shadow-lg backdrop-blur-md"
    >
      <WifiOff className="h-3.5 w-3.5 text-amber-400" aria-hidden="true" />
      <span>Sin conexión — usando datos en caché</span>
    </div>
  );
}
