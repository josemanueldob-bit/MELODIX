/*
 * SPDX-License-Identifier: GPL-3.0-or-later
 * Copyright (C) 2026 Colaboradores de MeloDix
 */

import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = {
    hasError: false,
    errorMessage: '',
  };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      errorMessage: error.message || 'Se produjo un error inesperado.',
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('MeloDix ErrorBoundary:', error, info);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen w-full bg-[#090611] text-[#F5F3FF] flex items-center justify-center p-6">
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
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="mx-auto inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-[#9333EA] hover:bg-[#A855F7] text-white text-sm font-semibold transition-colors"
            >
              <RotateCcw className="h-4 w-4" aria-hidden="true" />
              <span>Recargar MeloDix</span>
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
