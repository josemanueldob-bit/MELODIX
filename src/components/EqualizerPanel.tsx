/*
 * SPDX-License-Identifier: GPL-3.0-or-later
 * Copyright (C) 2026 Colaboradores de MeloDix
 */

import { useMemo, useState, type CSSProperties } from 'react';
import {
  Bluetooth,
  BookmarkPlus,
  Car,
  Check,
  Headphones,
  Moon,
  RefreshCw,
  RotateCcw,
  Search,
  Speaker,
  Trash2,
  Usb,
  X,
} from 'lucide-react';
import type { ConnectedAudioOutput } from '../services/nativeMedia';
import {
  AUDIO_DEVICE_PROFILES,
  AUTOEQ_PROFILES,
  EQ10_FREQUENCIES,
  EQ10_PRESETS,
  loadCustomDeviceProfiles,
  saveCustomDeviceProfiles,
  type AudioDeviceProfile,
  type AutoEqProfile,
  type Eq10Gains,
} from '../services/audioProPrefs';

interface EqualizerPanelProps {
  eq10Gains: Eq10Gains;
  eq10PresetId: string;
  autoEqId: string | null;
  playbackRate: number;
  bassBoostDb: number;
  vocalClarityDb: number;
  balance: number;
  monoMode: boolean;
  crossfeed: boolean;
  deviceProfileId: string | null;
  onSelectPreset: (presetId: string, gains: Eq10Gains) => void;
  onChangeBand: (index: number, valueDb: number) => void;
  onSelectAutoEq: (profile: AutoEqProfile | null) => void;
  onReset: () => void;
  onChangePlaybackRate: (rate: number) => void;
  onChangeBassBoost: (db: number) => void;
  onChangeVocalClarity: (db: number) => void;
  onChangeBalance: (balance: number) => void;
  onToggleMono: (enabled: boolean) => void;
  onToggleCrossfeed: (enabled: boolean) => void;
  onApplyDeviceProfile: (profile: AudioDeviceProfile) => void;
  autoEqAutoApply: boolean;
  onToggleAutoEqAutoApply: (enabled: boolean) => void;
  connectedAudioOutputs: ReadonlyArray<ConnectedAudioOutput>;
  detectedAutoEqMatch: { device: ConnectedAudioOutput; profile: AutoEqProfile } | null;
  onRefreshAudioOutputs: () => void;
}

const SPEED_OPTIONS = [0.75, 1, 1.25, 1.5];

function getDeviceProfileIcon(id: string) {
  if (id === 'car') return Car;
  if (id === 'speaker') return Speaker;
  if (id === 'night') return Moon;
  return Headphones;
}

function formatBalanceLabel(val: number): string {
  if (Math.abs(val) < 0.03) return 'Centro';
  const pct = Math.round(Math.abs(val) * 100);
  return val < 0 ? `I ${pct}%` : `D ${pct}%`;
}

export function EqualizerPanel({
  eq10Gains,
  eq10PresetId,
  autoEqId,
  playbackRate,
  bassBoostDb,
  vocalClarityDb,
  balance,
  monoMode,
  crossfeed,
  deviceProfileId,
  onSelectPreset,
  onChangeBand,
  onSelectAutoEq,
  onReset,
  onChangePlaybackRate,
  onChangeBassBoost,
  onChangeVocalClarity,
  onChangeBalance,
  onToggleMono,
  onToggleCrossfeed,
  onApplyDeviceProfile,
  autoEqAutoApply,
  onToggleAutoEqAutoApply,
  connectedAudioOutputs,
  detectedAutoEqMatch,
  onRefreshAudioOutputs,
}: EqualizerPanelProps) {
  const [autoEqQuery, setAutoEqQuery] = useState('');
  const primaryOutput = connectedAudioOutputs[0] ?? null;
  const [customProfiles, setCustomProfiles] = useState<AudioDeviceProfile[]>(() =>
    loadCustomDeviceProfiles(),
  );
  const [savingProfile, setSavingProfile] = useState(false);
  const [newProfileName, setNewProfileName] = useState('');

  const allProfiles = useMemo(
    () => [...AUDIO_DEVICE_PROFILES, ...customProfiles],
    [customProfiles],
  );

  const handleSaveCustomProfile = () => {
    const cleanName = newProfileName.trim().slice(0, 28);
    if (!cleanName) return;
    const profile: AudioDeviceProfile = {
      id: `custom-${Date.now()}`,
      name: cleanName,
      description: 'Perfil guardado con tu ajuste actual',
      isCustom: true,
      config: {
        eq10PresetId,
        eq10Gains: [...eq10Gains] as Eq10Gains,
        autoEqId,
        bassBoostDb,
        vocalClarityDb,
        balance,
        monoMode,
        crossfeed,
      },
    };
    const next = [profile, ...customProfiles].slice(0, 8);
    setCustomProfiles(next);
    saveCustomDeviceProfiles(next);
    onApplyDeviceProfile(profile);
    setNewProfileName('');
    setSavingProfile(false);
  };

  const handleDeleteCustomProfile = (id: string) => {
    const next = customProfiles.filter((p) => p.id !== id);
    setCustomProfiles(next);
    saveCustomDeviceProfiles(next);
  };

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
      <div className="rounded-xl border border-[#282142] bg-[#130F21] p-4 sm:p-6 flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-lg font-semibold text-[#F5F3FF]">
              Perfiles de audio por dispositivo
            </h2>
            <p className="text-xs text-[#A79EC4] mt-0.5">
              Cambia EQ, graves, voz, dinámica y crossfeed en un toque según dónde escuches.
            </p>
          </div>
          {!savingProfile ? (
            <button
              type="button"
              onClick={() => setSavingProfile(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#322952] bg-[#1B1530] hover:bg-[#241C3F] text-xs font-medium text-[#DDD6FE] transition-colors whitespace-nowrap"
            >
              <BookmarkPlus className="h-3.5 w-3.5 text-[#C084FC]" aria-hidden="true" />
              <span>Guardar actual</span>
            </button>
          ) : (
            <form
              className="flex items-center gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                handleSaveCustomProfile();
              }}
            >
              <input
                type="text"
                value={newProfileName}
                onChange={(e) => setNewProfileName(e.target.value)}
                placeholder="Ej. Mis cascos"
                maxLength={28}
                autoFocus
                className="w-36 rounded-lg border border-[#3E276B] bg-[#0A0812] px-2.5 py-1.5 text-xs text-[#F5F3FF] placeholder:text-[#716496] focus:border-[#9333EA] focus:outline-none"
              />
              <button
                type="submit"
                disabled={!newProfileName.trim()}
                className="px-2.5 py-1.5 rounded-lg bg-[#9333EA] hover:bg-[#A855F7] disabled:opacity-40 text-xs font-semibold text-white transition-colors"
              >
                Guardar
              </button>
              <button
                type="button"
                onClick={() => {
                  setSavingProfile(false);
                  setNewProfileName('');
                }}
                aria-label="Cancelar"
                className="p-1.5 rounded-lg border border-[#322952] bg-[#1B1530] text-[#A79EC4] hover:text-white transition-colors"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </form>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
          {allProfiles.map((profile) => {
            const Icon = getDeviceProfileIcon(profile.id);
            const active = deviceProfileId === profile.id;
            return (
              <div
                key={profile.id}
                className={`group relative rounded-lg border transition-colors flex items-start gap-2.5 p-3 ${
                  active
                    ? 'bg-[#2A194A] border-[#9333EA] text-white'
                    : 'bg-[#0F0C1B] border-[#282142] text-[#DDD6FE] hover:bg-[#1B1530] hover:border-[#3A2F63]'
                }`}
              >
                <button
                  type="button"
                  onClick={() => onApplyDeviceProfile(profile)}
                  aria-pressed={active}
                  className="flex items-start gap-2.5 text-left flex-1 min-w-0"
                >
                  <div
                    className={`h-8 w-8 rounded-lg flex items-center justify-center shrink-0 border ${
                      active
                        ? 'bg-[#9333EA]/25 border-[#C084FC]/40 text-[#E9D5FF]'
                        : 'bg-[#1B1530] border-[#322952] text-[#C084FC]'
                    }`}
                  >
                    <Icon className="h-4 w-4" aria-hidden="true" />
                  </div>
                  <div className="min-w-0">
                    <span className="block text-xs font-semibold text-[#F5F3FF] truncate">
                      {profile.name}
                    </span>
                    <span className="block text-[11px] leading-snug text-[#A79EC4] line-clamp-2 mt-0.5">
                      {profile.description}
                    </span>
                  </div>
                </button>
                {profile.isCustom && (
                  <button
                    type="button"
                    onClick={() => handleDeleteCustomProfile(profile.id)}
                    aria-label={`Eliminar perfil ${profile.name}`}
                    className="p-1 rounded-md text-[#8B7FA8] hover:text-rose-300 hover:bg-rose-500/10 transition-colors shrink-0"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                )}
              </div>
            );
          })}
        </div>
      </div>

      <div className="rounded-xl border border-[#282142] bg-[#130F21] p-4 sm:p-6 flex flex-col gap-5">
        <div>
          <h2 className="font-display text-lg font-semibold text-[#F5F3FF]">
            Controles rápidos de sonido
          </h2>
          <p className="text-xs text-[#A79EC4] mt-0.5">
            Ajusta graves, voz, balance y escena estéreo en tiempo real en web, PC y Android APK (sobre audio nativo, local y streams compatibles).
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <div className="rounded-lg border border-[#282142] bg-[#0F0C1B] p-3.5 flex flex-col gap-2.5">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="quick-bass-boost" className="text-xs font-semibold text-[#F5F3FF]">
                Bass Boost
              </label>
              <span className="font-mono text-xs tabular-nums text-[#C084FC]">
                +{bassBoostDb.toFixed(1)} dB
              </span>
            </div>
            <input
              id="quick-bass-boost"
              type="range"
              min={0}
              max={10}
              step={0.5}
              value={bassBoostDb}
              onChange={(e) => onChangeBassBoost(Number(e.target.value))}
              style={{ '--slider-progress': `${(bassBoostDb / 10) * 100}%` } as CSSProperties}
              className="studio-slider w-full"
            />
            <span className="text-[11px] text-[#8B7FA8]">
              Refuerzo limpio en 95 Hz con limitador anti-distorsión.
            </span>
          </div>

          <div className="rounded-lg border border-[#282142] bg-[#0F0C1B] p-3.5 flex flex-col gap-2.5">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="quick-vocal-clarity" className="text-xs font-semibold text-[#F5F3FF]">
                Claridad vocal
              </label>
              <span className="font-mono text-xs tabular-nums text-[#C084FC]">
                +{vocalClarityDb.toFixed(1)} dB
              </span>
            </div>
            <input
              id="quick-vocal-clarity"
              type="range"
              min={0}
              max={8}
              step={0.5}
              value={vocalClarityDb}
              onChange={(e) => onChangeVocalClarity(Number(e.target.value))}
              style={{ '--slider-progress': `${(vocalClarityDb / 8) * 100}%` } as CSSProperties}
              className="studio-slider w-full"
            />
            <span className="text-[11px] text-[#8B7FA8]">
              Realza presencia de voz e instrumentos medios (2,4 kHz).
            </span>
          </div>

          <div className="rounded-lg border border-[#282142] bg-[#0F0C1B] p-3.5 flex flex-col gap-2.5">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="quick-balance-lr" className="text-xs font-semibold text-[#F5F3FF]">
                Balance L / R
              </label>
              <div className="flex items-center gap-2">
                <span className="font-mono text-xs tabular-nums text-[#C084FC]">
                  {formatBalanceLabel(balance)}
                </span>
                {Math.abs(balance) >= 0.03 && (
                  <button
                    type="button"
                    onClick={() => onChangeBalance(0)}
                    className="text-[10px] font-medium text-[#A79EC4] hover:text-white underline"
                  >
                    Centrar
                  </button>
                )}
              </div>
            </div>
            <input
              id="quick-balance-lr"
              type="range"
              min={-1}
              max={1}
              step={0.05}
              value={balance}
              onChange={(e) => onChangeBalance(Number(e.target.value))}
              style={{ '--slider-progress': `${((balance + 1) / 2) * 100}%` } as CSSProperties}
              className="studio-slider w-full"
            />
            <div className="flex justify-between font-mono text-[10px] text-[#8B7FA8]">
              <span>I</span>
              <span>Centro</span>
              <span>D</span>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <button
            type="button"
            onClick={() => onToggleMono(!monoMode)}
            aria-pressed={monoMode}
            className={`text-left rounded-lg border p-3.5 flex items-center justify-between gap-3 transition-colors ${
              monoMode
                ? 'bg-[#2A194A] border-[#9333EA]'
                : 'bg-[#0F0C1B] border-[#282142] hover:bg-[#1B1530]'
            }`}
          >
            <div className="min-w-0">
              <span className="block text-xs font-semibold text-[#F5F3FF]">Modo Mono</span>
              <span className="block text-[11px] text-[#A79EC4] mt-0.5">
                Une ambos canales para no perder instrumentos al escuchar con un solo auricular.
              </span>
            </div>
            <span
              aria-hidden="true"
              className={`h-5 w-9 rounded-full p-0.5 transition-colors shrink-0 flex items-center ${
                monoMode ? 'bg-[#9333EA] justify-end' : 'bg-[#282142] justify-start'
              }`}
            >
              <span className="h-4 w-4 rounded-full bg-white shadow-sm" />
            </span>
          </button>

          <button
            type="button"
            onClick={() => onToggleCrossfeed(!crossfeed)}
            aria-pressed={crossfeed}
            className={`text-left rounded-lg border p-3.5 flex items-center justify-between gap-3 transition-colors ${
              crossfeed && !monoMode
                ? 'bg-[#2A194A] border-[#9333EA]'
                : 'bg-[#0F0C1B] border-[#282142] hover:bg-[#1B1530]'
            }`}
          >
            <div className="min-w-0">
              <span className="block text-xs font-semibold text-[#F5F3FF]">
                Crossfeed suave (auriculares)
              </span>
              <span className="block text-[11px] text-[#A79EC4] mt-0.5">
                {monoMode
                  ? 'En pausa mientras el modo Mono está activo.'
                  : 'Mezcla sutilmente izquierda y derecha para un sonido más natural y menos fatiga.'}
              </span>
            </div>
            <span
              aria-hidden="true"
              className={`h-5 w-9 rounded-full p-0.5 transition-colors shrink-0 flex items-center ${
                crossfeed && !monoMode ? 'bg-[#9333EA] justify-end' : 'bg-[#282142] justify-start'
              }`}
            >
              <span className="h-4 w-4 rounded-full bg-white shadow-sm" />
            </span>
          </button>
        </div>
      </div>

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
                Curvas inspiradas en Harman con detección automática en Android APK y equipos compatibles.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => onToggleAutoEqAutoApply(!autoEqAutoApply)}
              aria-pressed={autoEqAutoApply}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap ${
                autoEqAutoApply
                  ? 'border-[#9333EA] bg-[#2A194A] text-[#F5F3FF]'
                  : 'border-[#322952] bg-[#1B1530] text-[#A79EC4] hover:text-white'
              }`}
            >
              {autoEqAutoApply && <Check className="h-3.5 w-3.5 text-[#C084FC]" aria-hidden="true" />}
              <span>Auto-aplicar</span>
            </button>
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
        </div>

        <div className="rounded-lg border border-[#282142] bg-[#0F0C1B] px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex items-center gap-2.5 min-w-0">
            {(() => {
              const targetDevice = detectedAutoEqMatch?.device ?? primaryOutput;
              const DevIcon =
                targetDevice?.kind === 'bluetooth'
                  ? Bluetooth
                  : targetDevice?.kind === 'usb'
                    ? Usb
                    : Headphones;
              return <DevIcon className="h-4 w-4 text-[#C084FC] shrink-0" aria-hidden="true" />;
            })()}
            <div className="min-w-0">
              {detectedAutoEqMatch ? (
                <p className="text-xs text-[#F5F3FF] truncate">
                  <span className="font-semibold">{detectedAutoEqMatch.device.name}</span>
                  <span className="text-[#A79EC4]">
                    {' '}
                    · Perfil compatible: {detectedAutoEqMatch.profile.brand}{' '}
                    {detectedAutoEqMatch.profile.model}
                  </span>
                </p>
              ) : primaryOutput ? (
                <p className="text-xs text-[#DDD6FE] truncate">
                  Conectado: <span className="font-semibold">{primaryOutput.name}</span>
                  <span className="text-[#8B7FA8]"> · Sin perfil específico (elige uno abajo)</span>
                </p>
              ) : (
                <p className="text-xs text-[#8B7FA8]">
                  Ningún auricular externo detectado. Conecta tus cascos Bluetooth/USB o elige un modelo manualmente.
                </p>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {detectedAutoEqMatch && activeAutoEq?.id !== detectedAutoEqMatch.profile.id && (
              <button
                type="button"
                onClick={() => onSelectAutoEq(detectedAutoEqMatch.profile)}
                className="px-2.5 py-1 rounded-md bg-[#9333EA] hover:bg-[#A855F7] text-[11px] font-semibold text-white transition-colors whitespace-nowrap"
              >
                Aplicar ahora
              </button>
            )}
            {detectedAutoEqMatch && activeAutoEq?.id === detectedAutoEqMatch.profile.id && (
              <span className="inline-flex items-center gap-1 rounded-md bg-[#2A194A] border border-[#7E22CE]/60 px-2 py-0.5 text-[11px] font-medium text-[#E9D5FF] whitespace-nowrap">
                <Check className="h-3 w-3 text-[#C084FC]" aria-hidden="true" />
                Aplicado
              </span>
            )}
            <button
              type="button"
              onClick={onRefreshAudioOutputs}
              aria-label="Detectar auriculares conectados"
              title="Detectar auriculares conectados"
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-[#322952] bg-[#1B1530] hover:bg-[#241C3F] text-[11px] font-medium text-[#DDD6FE] transition-colors whitespace-nowrap"
            >
              <RefreshCw className="h-3 w-3" aria-hidden="true" />
              <span>Detectar</span>
            </button>
          </div>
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
            placeholder="Buscar modelo (ej. AirPods, Sony XM5, OPPO, JBL...)"
            className="w-full rounded-lg border border-[#322952] bg-[#0A0812] pl-9 pr-3 py-2 text-xs text-[#F5F3FF] placeholder:text-[#716496] focus:border-[#9333EA] focus:outline-none"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2 max-h-56 overflow-y-auto pr-1">
          {filteredAutoEq.map((profile) => {
            const isSelected = activeAutoEq?.id === profile.id;
            const isDetected = detectedAutoEqMatch?.profile.id === profile.id;
            return (
              <button
                key={profile.id}
                type="button"
                onClick={() => onSelectAutoEq(profile)}
                aria-pressed={isSelected}
                className={`text-left px-3 py-2.5 rounded-lg border transition-colors flex flex-col gap-0.5 ${
                  isSelected
                    ? 'bg-[#2A194A] border-[#9333EA] text-white'
                    : isDetected
                      ? 'bg-[#1D1333] border-[#7E22CE]/70 text-[#F5F3FF] hover:bg-[#241842]'
                      : 'bg-[#0F0C1B] border-[#282142] text-[#DDD6FE] hover:bg-[#1B1530] hover:border-[#3A2F63]'
                }`}
              >
                <div className="flex items-center justify-between gap-1.5 min-w-0">
                  <span className="text-[10px] font-mono uppercase tracking-wider text-[#A79EC4] truncate">
                    {profile.brand} · {profile.target}
                  </span>
                  {isDetected && (
                    <span className="shrink-0 rounded bg-[#9333EA]/25 px-1.5 py-[1px] text-[9px] font-semibold text-[#D8B4FE]">
                      Detectado
                    </span>
                  )}
                </div>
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
