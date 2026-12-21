/*
 * SPDX-License-Identifier: GPL-3.0-or-later
 * Copyright (C) 2026 Colaboradores de MeloDix
 */

import { Moon, X } from 'lucide-react';
import { formatSleepTimerRemaining } from './TvModeStageParts';

export type GlobalSleepTimerMode =
  | { kind: 'off' }
  | { kind: 'minutes'; minutes: number; endAtMs: number }
  | { kind: 'end-of-track' };

const PRESET_MINUTES = [5, 10, 15, 30, 45, 60] as const;

interface SleepTimerModalProps {
  open: boolean;
  mode: GlobalSleepTimerMode;
  remainingMs: number;
  hasTrack: boolean;
  onSelectMinutes: (minutes: number) => void;
  onSelectEndOfTrack: () => void;
  onClear: () => void;
  onClose: () => void;
}

export function SleepTimerModal({
  open,
  mode,
  remainingMs,
  hasTrack,
  onSelectMinutes,
  onSelectEndOfTrack,
  onClear,
  onClose,
}: SleepTimerModalProps) {
  if (!open) return null;

  const isActive = mode.kind !== 'off';

  return (
    <div
      className="fixed inset-0 z-[85] flex items-end sm:items-center justify-center bg-black/70 p-0 sm:p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="sleep-timer-title"
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-sm rounded-t-3xl sm:rounded-2xl border border-[#3F2C6B] bg-gradient-to-b from-[#170F2C] to-[#0B0716] p-5 pb-[calc(1.25rem+var(--safe-bottom))] sm:pb-5 shadow-2xl shadow-black/80"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-3 mb-4">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#2E1065]/70 border border-[#7E22CE]/50 text-[#D8B4FE] shrink-0">
              <Moon className="h-4 w-4" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <h2 id="sleep-timer-title" className="font-display text-base font-bold text-white leading-tight">
                Temporizador de apagado
              </h2>
              <p className="text-[11px] text-[#A79EC4] mt-0.5 truncate">
                {mode.kind === 'minutes'
                  ? `Se apagará en ${formatSleepTimerRemaining(remainingMs)} con bajada suave`
                  : mode.kind === 'end-of-track'
                    ? 'Se pausará al terminar esta canción'
                    : 'Pausa la música suavemente para dormir'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar temporizador"
            className="p-1.5 rounded-full text-[#A79EC4] hover:text-white hover:bg-white/10 transition-colors"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="grid grid-cols-3 gap-2">
          {PRESET_MINUTES.map((mins) => {
            const active = mode.kind === 'minutes' && mode.minutes === mins;
            return (
              <button
                key={mins}
                type="button"
                onClick={() => {
                  onSelectMinutes(mins);
                  onClose();
                }}
                className={`py-3 rounded-xl border text-sm font-semibold tabular-nums transition-colors ${
                  active
                    ? 'border-[#A855F7] bg-[#6B21A8]/55 text-white'
                    : 'border-white/10 bg-white/[0.04] hover:bg-white/[0.09] text-[#E9D5FF]'
                }`}
              >
                {mins} min
              </button>
            );
          })}
        </div>

        <div className="mt-2.5 flex flex-col gap-2">
          <button
            type="button"
            disabled={!hasTrack}
            onClick={() => {
              onSelectEndOfTrack();
              onClose();
            }}
            className={`w-full py-2.5 px-4 rounded-xl border text-xs font-semibold transition-colors disabled:opacity-40 ${
              mode.kind === 'end-of-track'
                ? 'border-[#A855F7] bg-[#6B21A8]/55 text-white'
                : 'border-white/10 bg-white/[0.04] hover:bg-white/[0.09] text-[#E9D5FF]'
            }`}
          >
            Al terminar esta canción
          </button>

          {isActive && (
            <button
              type="button"
              onClick={() => {
                onClear();
                onClose();
              }}
              className="w-full py-2.5 px-4 rounded-xl border border-rose-500/35 bg-rose-950/30 hover:bg-rose-950/50 text-xs font-semibold text-rose-200 transition-colors"
            >
              Desactivar temporizador
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
