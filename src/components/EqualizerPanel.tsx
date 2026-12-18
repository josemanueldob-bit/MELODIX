/*
 * SPDX-License-Identifier: GPL-3.0-or-later
 * Copyright (C) 2026 Colaboradores de MeloDix
 */

import type { CSSProperties } from 'react';
import { RotateCcw } from 'lucide-react';
import { EQ_FREQUENCIES, EQ_PRESETS } from '../data/catalog';
import type { EqPresetId } from '../types/music';

interface EqualizerPanelProps {
  gains: [number, number, number, number, number];
  activePreset: EqPresetId;
  playbackRate: number;
  onSelectPreset: (presetId: EqPresetId) => void;
  onChangeBand: (index: number, valueDb: number) => void;
  onReset: () => void;
  onChangePlaybackRate: (rate: number) => void;
}

const SPEED_OPTIONS = [0.75, 1, 1.25, 1.5];

export function EqualizerPanel({
  gains,
  activePreset,
  playbackRate,
  onSelectPreset,
  onChangeBand,
  onReset,
  onChangePlaybackRate,
}: EqualizerPanelProps) {
  const width = 640;
  const height = 140;
  const padX = 48;
  const usableW = width - padX * 2;
  const midY = height / 2;
  const scaleY = (height - 32) / 24;

  const points = gains.map((g, i) => {
    const x = padX + (i / (gains.length - 1)) * usableW;
    const y = midY - g * scaleY;
    return { x, y, g };
  });

  const linePath = points
    .map((pt, i) => `${i === 0 ? 'M' : 'L'} ${pt.x.toFixed(1)} ${pt.y.toFixed(1)}`)
    .join(' ');

  const areaPath = `${linePath} L ${points[points.length - 1].x.toFixed(1)} ${height} L ${points[0].x.toFixed(1)} ${height} Z`;

  return (
    <section aria-label="Ecualizador paramétrico de cinco bandas" className="flex flex-col gap-6">
      <div className="rounded-xl border border-[#282142] bg-[#130F21] p-4 sm:p-6 flex flex-col gap-5 sm:gap-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="font-display text-xl font-semibold text-[#F5F3FF]">
              Ecualizador de 5 Bandas
            </h2>
            <p className="text-sm text-[#A79EC4] mt-1">
              Procesamiento en tiempo real mediante filtros bicuadráticos Web Audio.
            </p>
          </div>
          <div className="flex items-center gap-3">
            <span className="font-mono text-xs text-[#A79EC4]">
              Perfil:{' '}
              <strong className="text-[#F5F3FF] font-medium">
                {activePreset === 'custom'
                  ? 'Personalizado'
                  : EQ_PRESETS.find((p) => p.id === activePreset)?.name}
              </strong>
            </span>
            <button
              type="button"
              onClick={onReset}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#322952] bg-[#1B1530] hover:bg-[#241C3F] text-xs font-medium text-[#DDD6FE] transition-colors whitespace-nowrap"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Restablecer</span>
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Perfiles de ecualización">
          {EQ_PRESETS.map((preset) => {
            const isSelected = activePreset === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => onSelectPreset(preset.id)}
                aria-pressed={isSelected}
                className={`px-3.5 py-2 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                  isSelected
                    ? 'bg-[#9333EA] text-white font-semibold'
                    : 'bg-[#1B1530] text-[#DDD6FE] hover:bg-[#241C3F] border border-[#322952]'
                }`}
              >
                {preset.name}
              </button>
            );
          })}
        </div>

        <div className="rounded-lg border border-[#282142] bg-[#0A0812] p-4">
          <svg
            viewBox={`0 0 ${width} ${height}`}
            className="w-full h-36 overflow-visible"
            role="img"
            aria-label="Curva de respuesta en frecuencia del ecualizador"
          >
            <line x1={padX} y1={midY} x2={width - padX} y2={midY} stroke="#282142" strokeDasharray="4 4" />
            <line x1={padX} y1={midY - 6 * scaleY} x2={width - padX} y2={midY - 6 * scaleY} stroke="#1B1530" />
            <line x1={padX} y1={midY + 6 * scaleY} x2={width - padX} y2={midY + 6 * scaleY} stroke="#1B1530" />

            <path d={areaPath} fill="#9333EA" fillOpacity="0.16" />
            <path d={linePath} fill="none" stroke="#A855F7" strokeWidth="2.5" strokeLinejoin="round" />

            {points.map((pt, i) => (
              <g key={EQ_FREQUENCIES[i].frequency}>
                <circle cx={pt.x} cy={pt.y} r="5" fill="#C084FC" stroke="#0A0812" strokeWidth="2" />
              </g>
            ))}
          </svg>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-5 gap-4">
          {EQ_FREQUENCIES.map((band, idx) => {
            const val = gains[idx] ?? 0;
            const formatted = `${val > 0 ? '+' : ''}${val.toFixed(1)} dB`;
            return (
              <div
                key={band.frequency}
                className="rounded-lg border border-[#282142] bg-[#0F0C1B] p-3 sm:p-4 flex flex-col gap-2.5 sm:gap-3"
              >
                <div className="flex items-center justify-between sm:flex-col sm:items-start gap-1">
                  <label
                    htmlFor={`eq-band-${band.frequency}`}
                    className="font-mono text-xs font-medium text-[#DDD6FE]"
                  >
                    {band.label}
                  </label>
                  <span className="font-mono text-xs tabular-nums text-[#C084FC]">{formatted}</span>
                </div>
                <input
                  id={`eq-band-${band.frequency}`}
                  type="range"
                  min={-12}
                  max={12}
                  step={0.5}
                  value={val}
                  onChange={(e) => onChangeBand(idx, Number(e.target.value))}
                  aria-label={`Ganancia en ${band.label}`}
                  style={{ '--slider-progress': `${((val + 12) / 24) * 100}%` } as CSSProperties}
                  className="studio-slider w-full"
                />
                <div className="flex justify-between font-mono text-[10px] text-[#8B7FA8]">
                  <span>-12</span>
                  <span>0</span>
                  <span>+12</span>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      <div className="rounded-xl border border-[#282142] bg-[#130F21] p-4 sm:p-6 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h3 className="font-display text-base font-semibold text-[#F5F3FF]">
            Velocidad de reproducción
          </h3>
          <p className="text-xs text-[#A79EC4] mt-0.5">
            Ajusta el tempo del sintetizador o la velocidad del audio local.
          </p>
        </div>
        <div className="flex items-center gap-2" role="group" aria-label="Velocidad de reproducción">
          {SPEED_OPTIONS.map((rate) => {
            const active = Math.abs(playbackRate - rate) < 0.01;
            return (
              <button
                key={rate}
                type="button"
                onClick={() => onChangePlaybackRate(rate)}
                aria-pressed={active}
                className={`px-3.5 py-2 rounded-lg font-mono text-xs tabular-nums transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-[#9333EA] text-white font-semibold'
                    : 'bg-[#1B1530] text-[#DDD6FE] hover:bg-[#241C3F] border border-[#322952]'
                }`}
              >
                {rate}x
              </button>
            );
          })}
        </div>
      </div>
    </section>
  );
}
