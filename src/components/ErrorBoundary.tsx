/*
 * SPDX-License-Identifier: GPL-3.0-or-later
 * Copyright (C) 2026 Colaboradores de MeloDix
 */

import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle, RotateCcw, Trash2 } from 'lucide-react';

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
  errorLocation: string;
  clearingCache: boolean;
}

const TEMP_CACHE_KEYS = ['melodix:homeFeedCache:v1'];

function formatErrorLocation(raw?: string): string {
  if (!raw) return '';
  const line = raw
    .split('\n')
    .map((l) => l.trim())
    .find((l) => l.length > 0 && !l.startsWith('Error:'));
  return line ? line.slice(0, 180) : '';
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = {
    hasError: false,
    errorMessage: '',
    errorLocation: '',
    clearingCache: false,
  };

  static getDerivedStateFromError(error: Error): Partial<ErrorBoundaryState> {
    const name = error?.name && error.name !== 'Error' ? `${error.name}: ` : '';
    const message = error?.message || String(error || 'Se produjo un error inesperado.');
    return {
      hasError: true,
      errorMessage: `${name}${message}`.slice(0, 320),
      errorLocation: formatErrorLocation(error?.stack),
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('MeloDix ErrorBoundary:', error, info);
    if (!this.state.errorLocation && info?.componentStack) {
      this.setState({
        errorLocation: formatErrorLocation(info.componentStack),
      });
    }
  }

  private handleClearCacheAndReload = async () => {
    this.setState({ clearingCache: true });
    try {
      for (const key of TEMP_CACHE_KEYS) {
        try {
          window.localStorage.removeItem(key);
        } catch {
          // Ignore storage access errors
        }
      }
      if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
        const regs = await navigator.serviceWorker.getRegistrations().catch(() => []);
        await Promise.all(regs.map((r) => r.unregister().catch(() => false)));
      }
      if (typeof caches !== 'undefined') {
        const names = await caches.keys().catch(() => []);
        await Promise.all(names.map((n) => caches.delete(n).catch(() => false)));
      }
    } catch {
      // Proceed to reload even if cleanup fails
    } finally {
      window.location.reload();
    }
  };

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen w-full bg-[#090611] text-[#F5F3FF] flex items-center justify-center px-6 pt-[calc(1.5rem+var(--safe-top,0px))] pb-[calc(1.5rem+var(--safe-bottom,0px))]">
          <div className="max-w-md w-full rounded-2xl border border-[#38275E] bg-[#140E24] p-6 flex flex-col gap-4 text-center">
            <div className="mx-auto h-12 w-12 rounded-full bg-[#9333EA]/20 text-[#C084FC] flex items-center justify-center">
              <AlertTriangle className="h-6 w-6" aria-hidden="true" />
            </div>
            <h1 className="font-display text-xl font-bold text-[#F5F3FF]">
              Algo falló en MeloDix
            </h1>
            <p className="text-sm text-[#A79EC4]">
              Recarga la aplicación para restablecer la sesión de audio y sincronización.
            </p>

            {(this.state.errorMessage || this.state.errorLocation) && (
              <div className="w-full rounded-xl border border-[#38275E]/80 bg-[#0B0716] px-3.5 py-2.5 text-left max-h-32 overflow-y-auto select-text">
                {this.state.errorMessage && (
                  <p className="font-mono text-[11px] leading-relaxed text-[#E9D5FF] break-words">
                    {this.state.errorMessage}
                  </p>
                )}
                {this.state.errorLocation && (
                  <p className="mt-1 font-mono text-[10px] leading-snug text-[#9E91BF] break-all">
                    {this.state.errorLocation}
                  </p>
                )}
              </div>
            )}

            <div className="flex flex-col gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="w-full inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-full bg-[#9333EA] hover:bg-[#A855F7] text-white text-sm font-semibold transition-colors"
              >
                <RotateCcw className="h-4 w-4" aria-hidden="true" />
                <span>Recargar MeloDix</span>
              </button>

              <button
                type="button"
                disabled={this.state.clearingCache}
                onClick={() => {
                  void this.handleClearCacheAndReload();
                }}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 rounded-full border border-[#38275E] bg-white/[0.04] hover:bg-white/[0.08] text-[#D5CCEE] text-xs font-medium transition-colors disabled:opacity-60"
              >
                <Trash2 className="h-3.5 w-3.5 text-[#C084FC]" aria-hidden="true" />
                <span>
                  {this.state.clearingCache
                    ? 'Limpiando caché...'
                    : 'Limpiar caché y recargar'}
                </span>
              </button>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
