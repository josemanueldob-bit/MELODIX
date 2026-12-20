/*
 * SPDX-License-Identifier: GPL-3.0-or-later
 * Copyright (C) 2026 Colaboradores de MeloDix
 */

import { useMemo, useState, type CSSProperties } from 'react';
import { Headphones, RotateCcw, Search, X } from 'lucide-react';
import {
  AUTOEQ_PROFILES,
  EQ10_FREQUENCIES,
  EQ10_PRESETS,
  type AutoEqProfile,
  type Eq10Gains,
} from '../services/audioProPrefs';

interface EqualizerPanelProps {
  eq10Gains: Eq10Gains;
  eq10PresetId: string;
  autoEqId: string | null;
  playbackRate: number;
  onSelectPreset: (presetId: string, gains: Eq10Gains) => void;
  onChangeBand: (index: number, valueDb: number) => void;
  onSelectAutoEq: (profile: AutoEqProfile | null) => void;
  onReset: () => void;
  onChangePlaybackRate: (rate: number) => void;
}

const SPEED_OPTIONS = [0.75, 1, 1.25, 1.5];

export function EqualizerPanel({
  eq10Gains,
  eq10PresetId,
  autoEqId,
  playbackRate,
  onSelectPreset,
  onChangeBand,
  onSelectAutoEq,
  onReset,
  onChangePlaybackRate,
}: EqualizerPanelProps) {
  const [autoEqQuery, setAutoEqQuery] = useState('');

  const activeAutoEq = useMemo(
    () => (autoEqId ? AUTOEQ_PROFILES.find((p) => p.id === autoEqId) ?? null : null),
    [autoEqId],
  );

  const filteredAutoEq = useMemo(() => {
    const q = autoEqQuery.trim().toLowerCase();
    if (!q) return AUTOEQ_PROFILES;
    return AUTOEQ_PROFILES.filter(
      (p) =>
        p.brand.toLowerCase().includes(q) ||
        p.model.toLowerCase().includes(q) ||
        `${p.brand} ${p.model}`.toLowerCase().includes(q),
    );
  }, [autoEqQuery]);

  const width = 760;
  const height = 152;
  const padX = 36;
  const usableW = width - padX * 2;
  const midY = height / 2;
  const scaleY = (height - 34) / 24;

  const points = eq10Gains.map((g, i) => {
    const x = padX + (i / (eq10Gains.length - 1)) * usableW;
    const y = midY - g * scaleY;
    return { x, y, g };
  });

  // Smooth cubic bezier curve through the 10 frequency bands
  const linePath = points
    .map((pt, i) => {
      if (i === 0) return `M ${pt.x.toFixed(1)} ${pt.y.toFixed(1)}`;
      const prev = points[i - 1];
      const cx = ((prev.x + pt.x) / 2).toFixed(1);
      return `C ${cx} ${prev.y.toFixed(1)}, ${cx} ${pt.y.toFixed(1)}, ${pt.x.toFixed(1)} ${pt.y.toFixed(1)}`;
    })
    .join(' ');

  const areaPath = `${linePath} L ${points[points.length - 1].x.toFixed(1)} ${height} L ${points[0].x.toFixed(1)} ${height} Z`;

  const activeLabel = activeAutoEq
    ? `AutoEQ · ${activeAutoEq.brand} ${activeAutoEq.model}`
    : eq10PresetId === 'custom'
      ? 'Personalizado'
      : EQ10_PRESETS.find((p) => p.id === eq10PresetId)?.name ?? 'Personalizado';

  return (
    <section aria-label="Ecualizador paramétrico de diez bandas con AutoEQ" className="flex flex-col gap-6">
      <div className="rounded-xl border border-[#282142] bg-[#130F21] p-4 sm:p-6 flex flex-col gap-5 sm:gap-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="font-display text-xl font-semibold text-[#F5F3FF]">
              Ecualizador de 10 Bandas + AutoEQ
            </h2>
            <p className="text-sm text-[#A79EC4] mt-1">
              Ajuste fino de 31 Hz a 16 kHz con perfiles de compensación por auriculares.
            </p>
          </div>
          <div className="flex items-center gap-3 flex-wrap">
            <span className="font-mono text-xs text-[#A79EC4]">
              Perfil:{' '}
              <strong className="text-[#F5F3FF] font-medium">{activeLabel}</strong>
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
          {EQ10_PRESETS.map((preset) => {
            const isSelected = !activeAutoEq && eq10PresetId === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => onSelectPreset(preset.id, [...preset.gains] as Eq10Gains)}
                aria-pressed={isSelected}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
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

        <div className="rounded-lg border border-[#282142] bg-[#0A0812] p-3 sm:p-4">
          <svg
            viewBox={`0 0 ${width} ${height}`}
            className="w-full h-36 overflow-visible"
            role="img"
            aria-label="Curva de respuesta en frecuencia del ecualizador de 10 bandas"
          >
            <line x1={padX} y1={midY} x2={width - padX} y2={midY} stroke="#282142" strokeDasharray="4 4" />
            <line x1={padX} y1={midY - 6 * scaleY} x2={width - padX} y2={midY - 6 * scaleY} stroke="#1B1530" />
            <line x1={padX} y1={midY + 6 * scaleY} x2={width - padX} y2={midY + 6 * scaleY} stroke="#1B1530" />

            <path d={areaPath} fill="#9333EA" fillOpacity="0.16" />
            <path d={linePath} fill="none" stroke="#A855F7" strokeWidth="2.5" strokeLinejoin="round" />

            {points.map((pt, i) => (
              <g key={EQ10_FREQUENCIES[i].frequency}>
                <circle cx={pt.x} cy={pt.y} r="4.5" fill="#C084FC" stroke="#0A0812" strokeWidth="2" />
              </g>
            ))}
          </svg>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-5 lg:grid-cols-10 gap-2.5">
          {EQ10_FREQUENCIES.map((band, idx) => {
            const val = eq10Gains[idx] ?? 0;
            const formatted = `${val > 0 ? '+' : ''}${val.toFixed(1)}`;
            return (
              <div
                key={band.frequency}
                className="rounded-lg border border-[#282142] bg-[#0F0C1B] p-2.5 flex flex-col gap-2"
              >
                <div className="flex items-center justify-between gap-1">
                  <label
                    htmlFor={`eq10-band-${band.frequency}`}
                    className="font-mono text-[10px] font-medium text-[#DDD6FE] whitespace-nowrap"
                  >
                    {band.label.replace(' Hz', '').replace(' kHz', 'k')}
                  </label>
                  <span className="font-mono text-[10px] tabular-nums text-[#C084FC]">{formatted}</span>
                </div>
                <input
                  id={`eq10-band-${band.frequency}`}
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
                <div className="flex justify-between font-mono text-[9px] text-[#8B7FA8]">
                  <span>-12</span>
                  <span>+12</span>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      <div className="rounded-xl border border-[#282142] bg-[#130F21] p-4 sm:p-6 flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="h-9 w-9 rounded-lg bg-[#24163F] border border-[#3E276B] flex items-center justify-center shrink-0">
              <Headphones className="h-4 w-4 text-[#C084FC]" aria-hidden="true" />
            </div>
            <div>
              <h3 className="font-display text-base font-semibold text-[#F5F3FF]">
                Perfiles AutoEQ por auriculares
              </h3>
              <p className="text-xs text-[#A79EC4] mt-0.5">
                Curvas inspiradas en Harman para equilibrar tus cascos o earbuds.
              </p>
            </div>
          </div>
          {activeAutoEq && (
            <button
              type="button"
              onClick={() => onSelectAutoEq(null)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#322952] bg-[#1B1530] hover:bg-[#241C3F] text-xs font-medium text-[#DDD6FE] transition-colors whitespace-nowrap"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Quitar AutoEQ</span>
            </button>
          )}
        </div>

        <div className="relative">
          <Search
            className="h-4 w-4 text-[#8B7FA8] pointer-events-none absolute left-3 top-1/2 -translate-y-1/2"
            aria-hidden="true"
          />
          <input
            type="search"
            value={autoEqQuery}
            onChange={(e) => setAutoEqQuery(e.target.value)}
            placeholder="Buscar modelo (ej. AirPods, Sony XM5, Sennheiser, JBL...)"
            className="w-full rounded-lg border border-[#322952] bg-[#0A0812] pl-9 pr-3 py-2 text-xs text-[#F5F3FF] placeholder:text-[#716496] focus:border-[#9333EA] focus:outline-none"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2 max-h-56 overflow-y-auto pr-1">
          {filteredAutoEq.map((profile) => {
            const isSelected = activeAutoEq?.id === profile.id;
            return (
              <button
                key={profile.id}
                type="button"
                onClick={() => onSelectAutoEq(profile)}
                aria-pressed={isSelected}
                className={`text-left px-3 py-2.5 rounded-lg border transition-colors flex flex-col gap-0.5 ${
                  isSelected
                    ? 'bg-[#2A194A] border-[#9333EA] text-white'
                    : 'bg-[#0F0C1B] border-[#282142] text-[#DDD6FE] hover:bg-[#1B1530] hover:border-[#3A2F63]'
                }`}
              >
                <span className="text-[10px] font-mono uppercase tracking-wider text-[#A79EC4]">
                  {profile.brand} · {profile.target}
                </span>
                <span className="text-xs font-medium text-[#F5F3FF] truncate">
                  {profile.model}
                </span>
              </button>
            );
          })}
          {filteredAutoEq.length === 0 && (
            <p className="col-span-full text-xs text-[#8B7FA8] py-4 text-center">
              No se encontró ningún modelo para «{autoEqQuery}».
            </p>
          )}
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
