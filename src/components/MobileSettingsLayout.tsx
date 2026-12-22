/*
 * SPDX-License-Identifier: GPL-3.0-or-later
 * Copyright (C) 2026 Colaboradores de MeloDix
 */

import { useEffect, useState, type CSSProperties, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import {
  Activity,
  BarChart2,
  BookOpen,
  Check,
  ChevronRight,
  Cloud,
  Download,
  Gauge,
  Globe,
  HardDrive,
  Home,
  Info,
  Languages,
  LogIn,
  LogOut,
  MicVocal,
  Palette,
  Play,
  Repeat,
  RotateCcw,
  Scale,
  Shuffle,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Upload,
  User,
  Volume2,
  VolumeX,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import { ACCENT_THEMES } from '../utils/accentTheme';
import {
  clearTempAudioCache,
  getTempCacheStats,
  loadAutoCacheFavoritesWifi,
  saveAutoCacheFavoritesWifi,
  subscribeTempAudioCache,
} from '../services/tempAudioCache';
import {
  formatBytes,
  getOfflineStorageSummary,
  subscribeOfflineCache,
} from '../services/offlineCache';
import {
  loadAudioQualityPref,
  saveAudioQualityPref,
  type AudioQualityPref,
} from '../utils/streamHealth';
import type { AudioProConfig } from '../services/audioProPrefs';
import type {
  AppLanguage,
  AppPreferences,
  EqPresetId,
  LyricsAlign,
  LyricsFontSize,
  NavView,
  PreferredSource,
  RepeatMode,
  SeasonTheme,
  StartupView,
} from '../types/music';

type SheetId =
  | 'quality'
  | 'crossfade'
  | 'speed'
  | 'language'
  | 'startup'
  | 'appearance'
  | 'lyrics'
  | 'source'
  | 'clearStats'
  | null;

const SPEED_OPTIONS = [0.75, 1, 1.25, 1.5];
const MAX_TEMP_CACHE_BYTES = 45 * 1024 * 1024;

interface MobileSettingsLayoutProps {
  volume: number;
  muted: boolean;
  playbackRate: number;
  repeatMode: RepeatMode;
  shuffle: boolean;
  eqPreset: EqPresetId;
  preferences: AppPreferences;
  favoriteCount: number;
  playlistCount: number;
  savedCount: number;
  listeningCount: number;
  userEmail?: string | null;
  userName?: string | null;
  userPhotoUrl?: string | null;
  syncing?: boolean;
  isAdmin?: boolean;
  appVersion: string;
  audioProConfig: AudioProConfig;
  onUpdateAudioProConfig?: (patch: Partial<AudioProConfig>) => void;
  onUpdatePreferences: (patch: Partial<AppPreferences>) => void;
  onResetPreferences: () => void;
  onExportBackup: () => void;
  onTriggerImportBackup: () => void;
  onClearListeningHistory: () => void;
  onClearSavedCache: () => void;
  onOpenAuth: () => void;
  onChangeVolume: (vol: number) => void;
  onToggleMute: () => void;
  onChangePlaybackRate: (rate: number) => void;
  onCycleRepeat: () => void;
  onToggleShuffle: () => void;
  onNavigate: (view: NavView) => void;
  onOpenFullLicense: () => void;
  showToast: (msg: string) => void;
}

function SwitchControl({ checked }: { checked: boolean }) {
  return (
    <span
      aria-hidden="true"
      className={`relative inline-flex h-[26px] w-[46px] shrink-0 items-center rounded-full p-[3px] transition-colors duration-200 ${
        checked ? 'bg-[#9333EA]' : 'bg-white/20'
      }`}
    >
      <span
        className={`h-5 w-5 rounded-full bg-white shadow-sm transition-transform duration-200 ${
          checked ? 'translate-x-5' : 'translate-x-0'
        }`}
      />
    </span>
  );
}

function SectionLabel({ children }: { children: ReactNode }) {
  return (
    <h3 className="px-1.5 mb-2 text-[11px] font-semibold uppercase tracking-[0.08em] text-[#9A8FBC]">
      {children}
    </h3>
  );
}

function GroupCard({ children }: { children: ReactNode }) {
  return (
    <div className="rounded-2xl border border-white/[0.08] bg-[#140E24] divide-y divide-white/[0.06] overflow-hidden">
      {children}
    </div>
  );
}

function NavRow({
  icon: Icon,
  label,
  value,
  onClick,
  showChevron = true,
  destructive = false,
}: {
  icon: typeof Info;
  label: string;
  value?: string;
  onClick?: () => void;
  showChevron?: boolean;
  destructive?: boolean;
}) {
  const interactive = Boolean(onClick);
  const content = (
    <>
      <span className="flex items-center gap-3.5 min-w-0">
        <Icon
          className={`h-[18px] w-[18px] shrink-0 ${destructive ? 'text-rose-400' : 'text-[#C4B7E8]'}`}
          aria-hidden="true"
        />
        <span
          className={`text-[14.5px] font-medium truncate ${
            destructive ? 'text-rose-300' : 'text-[#F5F3FF]'
          }`}
        >
          {label}
        </span>
      </span>
      <span className="flex items-center gap-1.5 shrink-0 max-w-[46%]">
        {value && (
          <span className="text-[12.5px] text-[#9A8FBC] truncate tabular-nums">{value}</span>
        )}
        {showChevron && interactive && (
          <ChevronRight className="h-4 w-4 text-[#736794] shrink-0" aria-hidden="true" />
        )}
      </span>
    </>
  );

  if (!interactive) {
    return (
      <div className="min-h-[52px] px-4 py-3 flex items-center justify-between gap-3 w-full">
        {content}
      </div>
    );
  }

  return (
    <button
      type="button"
      onClick={onClick}
      className="min-h-[52px] px-4 py-3 flex items-center justify-between gap-3 w-full text-left active:bg-white/[0.06] transition-colors"
    >
      {content}
    </button>
  );
}

function ToggleRow({
  icon: Icon,
  label,
  checked,
  onToggle,
}: {
  icon: typeof Info;
  label: string;
  checked: boolean;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={onToggle}
      className="min-h-[52px] px-4 py-3 flex items-center justify-between gap-3 w-full text-left active:bg-white/[0.06] transition-colors"
    >
      <span className="flex items-center gap-3.5 min-w-0">
        <Icon className="h-[18px] w-[18px] text-[#C4B7E8] shrink-0" aria-hidden="true" />
        <span className="text-[14.5px] font-medium text-[#F5F3FF] truncate">{label}</span>
      </span>
      <SwitchControl checked={checked} />
    </button>
  );
}

function SheetModal({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const modal = (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title}
      className="fixed inset-0 z-[140] flex items-end justify-center bg-black/75 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-t-3xl border-t border-white/15 bg-[#120C22] px-5 pt-3 pb-[max(1.5rem,env(safe-area-inset-bottom))] shadow-2xl shadow-black/85 max-h-[82dvh] overflow-y-auto flex flex-col gap-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mx-auto h-1 w-10 rounded-full bg-white/30" />
        <div className="flex items-center justify-between gap-3">
          <h4 className="font-display text-base font-bold text-[#F5F3FF]">{title}</h4>
          <button
            type="button"
            aria-label="Cerrar"
            onClick={onClose}
            className="h-8 w-8 rounded-full bg-white/[0.1] text-[#D8D0F0] active:bg-white/[0.18] flex items-center justify-center"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
        {children}
      </div>
    </div>
  );

  if (typeof document !== 'undefined') {
    return createPortal(modal, document.body);
  }
  return modal;
}

export function MobileSettingsLayout({
  volume,
  muted,
  playbackRate,
  repeatMode,
  shuffle,
  eqPreset,
  preferences,
  favoriteCount,
  playlistCount,
  savedCount,
  listeningCount,
  userEmail,
  userName,
  userPhotoUrl,
  syncing,
  isAdmin = false,
  appVersion,
  audioProConfig,
  onUpdateAudioProConfig,
  onUpdatePreferences,
  onResetPreferences,
  onExportBackup,
  onTriggerImportBackup,
  onClearListeningHistory,
  onClearSavedCache,
  onOpenAuth,
  onChangeVolume,
  onToggleMute,
  onChangePlaybackRate,
  onCycleRepeat,
  onToggleShuffle,
  onNavigate,
  onOpenFullLicense,
  showToast,
}: MobileSettingsLayoutProps) {
  const [openSheet, setOpenSheet] = useState<SheetId>(null);
  const [avatarError, setAvatarError] = useState(false);
  const [qualityPref, setQualityPref] = useState<AudioQualityPref>(() => loadAudioQualityPref());
  const [cacheStats, setCacheStats] = useState(() => getTempCacheStats());
  const [autoCacheFavs, setAutoCacheFavs] = useState(() => loadAutoCacheFavoritesWifi());
  const [offlineSummary, setOfflineSummary] = useState(() => getOfflineStorageSummary());
  const [clearingCache, setClearingCache] = useState(false);

  const isEn = preferences.language === 'en';
  const isSignedIn = Boolean(userEmail || userName);

  useEffect(() => {
    setAvatarError(false);
  }, [userPhotoUrl]);

  useEffect(() => {
    setCacheStats(getTempCacheStats());
    const unsubTemp = subscribeTempAudioCache(() => {
      setCacheStats(getTempCacheStats());
      setAutoCacheFavs(loadAutoCacheFavoritesWifi());
    });
    setOfflineSummary(getOfflineStorageSummary());
    const unsubOffline = subscribeOfflineCache(() => setOfflineSummary(getOfflineStorageSummary()));
    return () => {
      unsubTemp();
      unsubOffline();
    };
  }, []);

  const activeThemeObj =
    ACCENT_THEMES.find((t) => t.id === preferences.accentTheme) ?? ACCENT_THEMES[0];

  const qualityLabel =
    qualityPref === 'high'
      ? isEn
        ? 'High (320 kbps)'
        : 'Alta (320 kbps)'
      : qualityPref === 'data'
        ? isEn
          ? 'Light (160 kbps)'
          : 'Ligera (160 kbps)'
        : isEn
          ? 'Adaptive'
          : 'Automática';

  const repeatLabel =
    repeatMode === 'off'
      ? isEn
        ? 'Off'
        : 'No'
      : repeatMode === 'all'
        ? isEn
          ? 'Queue'
          : 'Cola'
        : isEn
          ? 'One'
          : 'Una';

  const startupLabel =
    preferences.defaultStartupView === 'explore'
      ? isEn
        ? 'Explore'
        : 'Explorar'
      : preferences.defaultStartupView === 'library'
        ? isEn
          ? 'Library'
          : 'Biblioteca'
        : isEn
          ? 'Home'
          : 'Inicio';

  const sourceLabel =
    preferences.preferredSource === 'ytmusic'
      ? 'YouTube Music'
      : preferences.preferredSource === 'audius'
        ? 'Audius'
        : isEn
          ? 'All'
          : 'Todas';

  const eqLabel = audioProConfig.autoEqId
    ? `AutoEQ`
    : `${audioProConfig.eq10PresetId !== 'flat' ? audioProConfig.eq10PresetId : eqPreset}`;

  const totalUsedBytes = offlineSummary.totalBytes + cacheStats.bytes;
  const barDenom = Math.max(totalUsedBytes, MAX_TEMP_CACHE_BYTES, 1);
  const offlinePct = Math.min(100, (offlineSummary.totalBytes / barDenom) * 100);
  const cachePct = Math.min(100 - offlinePct, (cacheStats.bytes / barDenom) * 100);

  const handleSelectQuality = (next: AudioQualityPref) => {
    setQualityPref(next);
    saveAudioQualityPref(next);
    setOpenSheet(null);
    showToast(
      next === 'auto'
        ? 'Calidad adaptativa activada.'
        : next === 'high'
          ? 'Calidad fijada en alta (320 kbps).'
          : 'Modo ahorro activado (160 kbps).',
    );
  };

  const handleClearTempCache = async () => {
    setClearingCache(true);
    try {
      await clearTempAudioCache();
      setCacheStats(getTempCacheStats());
      showToast('Caché temporal vaciada.');
    } finally {
      setClearingCache(false);
    }
  };

  const effectiveVolume = muted ? 0 : volume;
  const volumePercent = Math.round(effectiveVolume * 100);

  return (
    <div className="md:hidden flex flex-col gap-6 pb-8 -mx-1">
      {/* Top Profile Card */}
      <button
        type="button"
        onClick={onOpenAuth}
        className="w-full rounded-2xl border border-white/[0.08] bg-[#140E24] p-4 flex items-center gap-3.5 text-left active:bg-[#1B1330] transition-colors"
      >
        {isSignedIn && userPhotoUrl && !avatarError ? (
          <img
            src={userPhotoUrl}
            alt={userName || userEmail || 'Perfil'}
            referrerPolicy="no-referrer"
            onError={() => setAvatarError(true)}
            className="h-14 w-14 rounded-full object-cover border border-[#C084FC]/40 shrink-0"
          />
        ) : (
          <div className="h-14 w-14 rounded-full bg-[#241840] border border-[#C084FC]/30 flex items-center justify-center text-[#C084FC] shrink-0">
            <User className="h-6 w-6" aria-hidden="true" />
          </div>
        )}
        <div className="min-w-0 flex-1">
          <p className="font-display text-[17px] font-bold text-[#F5F3FF] truncate">
            {isSignedIn ? userName || userEmail : isEn ? 'Local mode' : 'Modo local'}
          </p>
          <p className="text-[12.5px] text-[#9A8FBC] truncate mt-0.5">
            {isSignedIn
              ? syncing
                ? isEn
                  ? 'Syncing library…'
                  : 'Sincronizando biblioteca…'
                : userEmail || (isEn ? 'Synced account' : 'Cuenta sincronizada')
              : isEn
                ? 'Sign in to sync your lists'
                : 'Inicia sesión para sincronizar tus listas'}
          </p>
        </div>
        <ChevronRight className="h-5 w-5 text-[#736794] shrink-0" aria-hidden="true" />
      </button>

      {/* CUENTA */}
      <section>
        <SectionLabel>{isEn ? 'Account' : 'Cuenta'}</SectionLabel>
        <GroupCard>
          <NavRow
            icon={User}
            label={isEn ? 'Account details' : 'Detalles de la cuenta'}
            value={isSignedIn ? (syncing ? '…' : 'Activa') : isEn ? 'Guest' : 'Local'}
            onClick={onOpenAuth}
          />
          <NavRow
            icon={BarChart2}
            label={isEn ? 'Listening stats' : 'Estadísticas de escucha'}
            value={`${listeningCount} ${isEn ? 'plays' : 'sesiones'}`}
            onClick={() => onNavigate({ type: 'stats' })}
          />
        </GroupCard>
      </section>

      {/* AUDIO Y REPRODUCCIÓN */}
      <section>
        <SectionLabel>{isEn ? 'Audio & Playback' : 'Audio y reproducción'}</SectionLabel>
        <GroupCard>
          <NavRow
            icon={Wifi}
            label={isEn ? 'Streaming quality' : 'Calidad del streaming'}
            value={qualityLabel}
            onClick={() => setOpenSheet('quality')}
          />
          <NavRow
            icon={SlidersHorizontal}
            label={isEn ? 'Equalizer' : 'Ecualizador'}
            value={eqLabel}
            onClick={() => onNavigate({ type: 'equalizer' })}
          />
          <ToggleRow
            icon={Volume2}
            label={isEn ? 'Volume normalization' : 'Normalización de volumen'}
            checked={audioProConfig.normalizeVolume}
            onToggle={() => {
              const next = !audioProConfig.normalizeVolume;
              onUpdateAudioProConfig?.({ normalizeVolume: next });
              showToast(next ? 'Normalización activada.' : 'Normalización desactivada.');
            }}
          />
          <div className="px-4 py-3 flex items-center justify-between gap-3 border-t border-white/[0.06]">
            <div className="min-w-0">
              <p className="text-[13px] font-medium text-[#F5F3FF]">
                {isEn ? 'Dynamic profile' : 'Perfil de dinámica'}
              </p>
              <p className="text-[11px] text-[#9A8FBC] truncate">
                {audioProConfig.dynamicProfile === 'soft'
                  ? isEn
                    ? 'Faithful (headphones)'
                    : 'Fiel (cascos)'
                  : audioProConfig.dynamicProfile === 'loud'
                    ? isEn
                      ? 'Punchy (street / car)'
                      : 'Potente (calle / coche)'
                    : isEn
                      ? 'Balanced'
                      : 'Equilibrado'}
              </p>
            </div>
            <div className="inline-flex items-center gap-0.5 rounded-lg border border-white/10 bg-black/30 p-0.5 shrink-0">
              {(
                [
                  { id: 'soft', label: isEn ? 'Soft' : 'Suave' },
                  { id: 'normal', label: 'Normal' },
                  { id: 'loud', label: isEn ? 'Loud' : 'Potente' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => {
                    onUpdateAudioProConfig?.({ dynamicProfile: opt.id });
                    showToast(
                      opt.id === 'soft'
                        ? 'Dinámica: Suave (máxima fidelidad).'
                        : opt.id === 'loud'
                          ? 'Dinámica: Potente (calle / coche).'
                          : 'Dinámica: Normal.',
                    );
                  }}
                  aria-pressed={audioProConfig.dynamicProfile === opt.id}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors whitespace-nowrap ${
                    audioProConfig.dynamicProfile === opt.id
                      ? 'bg-[#9333EA] text-white'
                      : 'text-white/70 hover:text-white'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
          <NavRow
            icon={Activity}
            label={isEn ? 'Crossfade' : 'Transición gradual (Crossfade)'}
            value={
              audioProConfig.crossfadeSec > 0
                ? `${audioProConfig.crossfadeSec} s`
                : isEn
                  ? 'Off'
                  : 'Desactivado'
            }
            onClick={() => setOpenSheet('crossfade')}
          />
          <ToggleRow
            icon={Play}
            label={isEn ? 'Skip trailing silence' : 'Saltar silencios finales'}
            checked={audioProConfig.skipSilence}
            onToggle={() => {
              const next = !audioProConfig.skipSilence;
              onUpdateAudioProConfig?.({ skipSilence: next });
              showToast(next ? 'Salto de silencios activado.' : 'Salto de silencios desactivado.');
            }}
          />
          <NavRow
            icon={Gauge}
            label={isEn ? 'Playback speed' : 'Velocidad de reproducción'}
            value={`${playbackRate}x`}
            onClick={() => setOpenSheet('speed')}
          />
          <ToggleRow
            icon={Shuffle}
            label={isEn ? 'Shuffle playback' : 'Orden aleatorio'}
            checked={shuffle}
            onToggle={onToggleShuffle}
          />
          <NavRow
            icon={Repeat}
            label={isEn ? 'Repeat mode' : 'Modo de repetición'}
            value={repeatLabel}
            onClick={onCycleRepeat}
          />
        </GroupCard>
      </section>

      {/* DESCARGAS Y ALMACENAMIENTO */}
      <section>
        <SectionLabel>{isEn ? 'Downloads & Storage' : 'Descargas y almacenamiento'}</SectionLabel>
        <GroupCard>
          <NavRow
            icon={WifiOff}
            label={isEn ? 'Offline downloads' : 'Canciones descargadas'}
            value={`${offlineSummary.count} ${offlineSummary.count === 1 ? 'pista' : 'pistas'}`}
            onClick={() => onNavigate({ type: 'downloads' })}
          />
          <ToggleRow
            icon={Wifi}
            label={isEn ? 'Auto-cache favorites on Wi-Fi' : 'Cachear favoritas en Wi-Fi'}
            checked={autoCacheFavs}
            onToggle={() => {
              const next = !autoCacheFavs;
              setAutoCacheFavs(next);
              saveAutoCacheFavoritesWifi(next);
              showToast(
                next
                  ? 'Favoritas guardadas automáticamente en Wi-Fi.'
                  : 'Caché automática de favoritas desactivada.',
              );
            }}
          />
          <div className="px-4 py-3.5 flex flex-col gap-2.5">
            <div className="flex items-center justify-between gap-3">
              <span className="flex items-center gap-3.5 min-w-0">
                <HardDrive className="h-[18px] w-[18px] text-[#C4B7E8] shrink-0" aria-hidden="true" />
                <span className="text-[14.5px] font-medium text-[#F5F3FF]">
                  {isEn ? 'Storage' : 'Almacenamiento'}
                </span>
              </span>
              <button
                type="button"
                disabled={clearingCache || (cacheStats.count === 0 && savedCount === 0)}
                onClick={() => {
                  void handleClearTempCache();
                }}
                className="px-2.5 py-1 rounded-lg bg-white/[0.08] active:bg-white/[0.14] text-[11.5px] font-semibold text-[#E6E0F8] disabled:opacity-45 shrink-0"
              >
                {clearingCache ? '…' : isEn ? 'Clear cache' : 'Borrar caché'}
              </button>
            </div>
            <div className="h-1.5 w-full rounded-full bg-white/[0.12] overflow-hidden flex">
              {offlinePct > 0 && (
                <div className="h-full bg-[#9333EA]" style={{ width: `${Math.max(2, offlinePct)}%` }} />
              )}
              {cachePct > 0 && (
                <div className="h-full bg-[#D8B4FE]" style={{ width: `${Math.max(2, cachePct)}%` }} />
              )}
            </div>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11.5px] text-[#9A8FBC] tabular-nums">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-sm bg-[#9333EA]" aria-hidden="true" />
                {isEn ? 'Offline' : 'Offline'}: {formatBytes(offlineSummary.totalBytes)}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-sm bg-[#D8B4FE]" aria-hidden="true" />
                {isEn ? 'Cache' : 'Caché'}: {formatBytes(cacheStats.bytes)}
                {cacheStats.pinnedCount > 0 ? ` (${cacheStats.pinnedCount} fav.)` : ''}
              </span>
            </div>
          </div>
          <NavRow
            icon={Download}
            label={isEn ? 'Export JSON backup' : 'Exportar copia de seguridad'}
            value={`${playlistCount} listas`}
            onClick={() => {
              onExportBackup();
              showToast('Respaldo JSON descargado.');
            }}
          />
          <NavRow
            icon={Upload}
            label={isEn ? 'Import JSON backup' : 'Importar copia de seguridad'}
            onClick={onTriggerImportBackup}
          />
          <NavRow
            icon={Trash2}
            label={isEn ? 'Clear explored cache' : 'Limpiar pistas exploradas'}
            value={`${savedCount}`}
            onClick={() => {
              onClearSavedCache();
              showToast('Caché temporal de biblioteca limpiada.');
            }}
          />
        </GroupCard>
      </section>

      {/* PREFERENCIAS */}
      <section>
        <SectionLabel>{isEn ? 'Preferences' : 'Preferencias'}</SectionLabel>
        <GroupCard>
          <NavRow
            icon={Palette}
            label={isEn ? 'Theme & colors' : 'Color y apariencia'}
            value={activeThemeObj.name}
            onClick={() => setOpenSheet('appearance')}
          />
          <NavRow
            icon={MicVocal}
            label={isEn ? 'Synced lyrics' : 'Letras sincronizadas'}
            value={preferences.lyricsAlign === 'center' ? 'Centro' : preferences.lyricsAlign === 'right' ? 'Derecha' : 'Izquierda'}
            onClick={() => setOpenSheet('lyrics')}
          />
          <NavRow
            icon={Globe}
            label={isEn ? 'Language' : 'Idioma'}
            value={isEn ? 'English' : 'Español'}
            onClick={() => setOpenSheet('language')}
          />
          <NavRow
            icon={Home}
            label={isEn ? 'Startup view' : 'Pantalla de inicio'}
            value={startupLabel}
            onClick={() => setOpenSheet('startup')}
          />
          <NavRow
            icon={Cloud}
            label={isEn ? 'Default source' : 'Fuente en Explorar'}
            value={sourceLabel}
            onClick={() => setOpenSheet('source')}
          />
          <ToggleRow
            icon={Sparkles}
            label={isEn ? 'Animated Canvas background' : 'Fondo animado Canvas'}
            checked={audioProConfig.canvasBackground}
            onToggle={() => {
              const next = !audioProConfig.canvasBackground;
              onUpdateAudioProConfig?.({ canvasBackground: next });
              showToast(next ? 'Fondo animado activado.' : 'Fondo animado desactivado.');
            }}
          />
          <ToggleRow
            icon={Activity}
            label={isEn ? 'Reduce animations' : 'Reducir animaciones'}
            checked={preferences.reducedMotion}
            onToggle={() =>
              onUpdatePreferences({ reducedMotion: !preferences.reducedMotion })
            }
          />
          <ToggleRow
            icon={BarChart2}
            label={isEn ? 'Track listening history' : 'Registrar historial de escucha'}
            checked={preferences.trackListeningStats}
            onToggle={() =>
              onUpdatePreferences({ trackListeningStats: !preferences.trackListeningStats })
            }
          />
          <NavRow
            icon={Trash2}
            label={isEn ? 'Clear local history' : 'Borrar historial local'}
            destructive
            onClick={() => setOpenSheet('clearStats')}
          />
        </GroupCard>
      </section>

      {/* INFORMACIÓN */}
      <section>
        <SectionLabel>{isEn ? 'Information' : 'Información'}</SectionLabel>
        <GroupCard>
          <NavRow
            icon={Info}
            label={isEn ? 'About MeloDix' : 'Acerca de MeloDix'}
            onClick={() => onNavigate({ type: 'about' })}
          />
          <NavRow
            icon={BookOpen}
            label={isEn ? 'GNU GPL-3.0 license' : 'Licencia GNU GPL-3.0'}
            onClick={onOpenFullLicense}
          />
          <NavRow
            icon={Scale}
            label={isEn ? 'App version' : 'Versión de la app'}
            value={`v${appVersion}`}
            showChevron={false}
          />
        </GroupCard>
      </section>

      {/* Bottom Primary Session Action */}
      <div className="flex flex-col gap-2.5 pt-1">
        <button
          type="button"
          onClick={onOpenAuth}
          className={`min-h-[52px] w-full rounded-2xl border px-4 py-3 flex items-center justify-center gap-2.5 text-[14.5px] font-semibold transition-colors ${
            isSignedIn
              ? 'border-rose-500/25 bg-[#140E24] text-rose-400 active:bg-rose-500/10'
              : 'border-[#9333EA]/40 bg-[#140E24] text-[#C084FC] active:bg-[#9333EA]/15'
          }`}
        >
          {isSignedIn ? (
            <LogOut className="h-[18px] w-[18px]" aria-hidden="true" />
          ) : (
            <LogIn className="h-[18px] w-[18px]" aria-hidden="true" />
          )}
          <span>
            {isSignedIn
              ? isEn
                ? 'Manage / Sign out'
                : 'Cerrar o gestionar sesión'
              : isEn
                ? 'Sign in with Google'
                : 'Iniciar sesión'}
          </span>
        </button>

        <button
          type="button"
          onClick={() => {
            onResetPreferences();
            showToast('Ajustes restablecidos.');
          }}
          className="inline-flex items-center justify-center gap-1.5 py-2 text-xs font-medium text-[#9A8FBC] active:text-white"
        >
          <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
          <span>{isEn ? 'Reset preferences' : 'Restablecer ajustes'}</span>
        </button>
      </div>

      {/* Bottom Sheets */}
      {openSheet === 'quality' && (
        <SheetModal
          title={isEn ? 'Streaming quality' : 'Calidad del streaming'}
          onClose={() => setOpenSheet(null)}
        >
          <div className="flex flex-col gap-1.5">
            {(
              [
                {
                  id: 'auto',
                  title: isEn ? 'Adaptive' : 'Automática',
                  desc: isEn
                    ? 'High on Wi-Fi, lighter on mobile data or weak signal'
                    : 'Alta en Wi-Fi, ligera con datos o poca señal',
                },
                {
                  id: 'high',
                  title: isEn ? 'High (320 kbps)' : 'Alta (320 kbps)',
                  desc: isEn ? 'Best audio quality always' : 'Máxima calidad siempre',
                },
                {
                  id: 'data',
                  title: isEn ? 'Light (160 kbps)' : 'Ligera (160 kbps)',
                  desc: isEn ? 'Saves mobile data and loads faster' : 'Ahorra datos y carga antes',
                },
              ] as const
            ).map((opt) => {
              const selected = qualityPref === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => handleSelectQuality(opt.id)}
                  className={`w-full rounded-xl px-4 py-3 flex items-center justify-between gap-3 text-left transition-colors ${
                    selected ? 'bg-[#9333EA]/22 border border-[#A855F7]/50' : 'bg-white/[0.04] border border-transparent'
                  }`}
                >
                  <div>
                    <p className="text-sm font-semibold text-[#F5F3FF]">{opt.title}</p>
                    <p className="text-xs text-[#9A8FBC] mt-0.5">{opt.desc}</p>
                  </div>
                  {selected && <Check className="h-4 w-4 text-[#C084FC] shrink-0" />}
                </button>
              );
            })}
          </div>
        </SheetModal>
      )}

      {openSheet === 'crossfade' && (
        <SheetModal
          title={isEn ? 'Crossfade & volume' : 'Crossfade y volumen'}
          onClose={() => setOpenSheet(null)}
        >
          <div className="flex flex-col gap-5 py-1">
            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between">
                <span className="text-sm font-medium text-[#F5F3FF]">
                  {isEn ? 'Crossfade duration' : 'Duración del crossfade'}
                </span>
                <span className="font-mono text-xs tabular-nums text-[#C084FC]">
                  {audioProConfig.crossfadeSec === 0 ? 'OFF' : `${audioProConfig.crossfadeSec} s`}
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={12}
                step={1}
                value={audioProConfig.crossfadeSec}
                onChange={(e) => onUpdateAudioProConfig?.({ crossfadeSec: Number(e.target.value) })}
                style={{ '--slider-progress': `${(audioProConfig.crossfadeSec / 12) * 100}%` } as CSSProperties}
                className="studio-slider w-full"
              />
            </div>

            <div className="flex flex-col gap-2 pt-3 border-t border-white/[0.08]">
              <div className="flex items-center justify-between">
                <button
                  type="button"
                  onClick={onToggleMute}
                  className="inline-flex items-center gap-2 text-sm font-medium text-[#F5F3FF]"
                >
                  {muted || volume === 0 ? (
                    <VolumeX className="h-4 w-4 text-[#C084FC]" />
                  ) : (
                    <Volume2 className="h-4 w-4 text-[#C084FC]" />
                  )}
                  <span>{isEn ? 'Master volume' : 'Volumen principal'}</span>
                </button>
                <span className="font-mono text-xs tabular-nums text-[#C084FC]">
                  {volumePercent}%
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={1}
                step={0.01}
                value={effectiveVolume}
                onChange={(e) => onChangeVolume(Number(e.target.value))}
                style={{ '--slider-progress': `${volumePercent}%` } as CSSProperties}
                className="studio-slider w-full"
              />
            </div>
          </div>
        </SheetModal>
      )}

      {openSheet === 'speed' && (
        <SheetModal
          title={isEn ? 'Playback speed' : 'Velocidad de reproducción'}
          onClose={() => setOpenSheet(null)}
        >
          <div className="grid grid-cols-4 gap-2">
            {SPEED_OPTIONS.map((rate) => {
              const selected = Math.abs(playbackRate - rate) < 0.01;
              return (
                <button
                  key={rate}
                  type="button"
                  onClick={() => {
                    onChangePlaybackRate(rate);
                    setOpenSheet(null);
                  }}
                  className={`py-3 rounded-xl font-mono text-sm font-semibold transition-colors ${
                    selected
                      ? 'bg-[#9333EA] text-white'
                      : 'bg-white/[0.06] text-[#D8D0F0] active:bg-white/[0.12]'
                  }`}
                >
                  {rate}x
                </button>
              );
            })}
          </div>
        </SheetModal>
      )}

      {openSheet === 'language' && (
        <SheetModal title={isEn ? 'Language' : 'Idioma'} onClose={() => setOpenSheet(null)}>
          <div className="flex flex-col gap-1.5">
            {(
              [
                { id: 'es', label: 'Español' },
                { id: 'en', label: 'English' },
              ] as Array<{ id: AppLanguage; label: string }>
            ).map((opt) => {
              const active = (preferences.language ?? 'es') === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => {
                    onUpdatePreferences({ language: opt.id });
                    setOpenSheet(null);
                  }}
                  className={`w-full rounded-xl px-4 py-3 flex items-center justify-between text-left ${
                    active ? 'bg-[#9333EA]/22 border border-[#A855F7]/50' : 'bg-white/[0.04] border border-transparent'
                  }`}
                >
                  <span className="inline-flex items-center gap-2.5 text-sm font-semibold text-[#F5F3FF]">
                    <Languages className="h-4 w-4 text-[#C084FC]" aria-hidden="true" />
                    {opt.label}
                  </span>
                  {active && <Check className="h-4 w-4 text-[#C084FC]" />}
                </button>
              );
            })}
          </div>
        </SheetModal>
      )}

      {openSheet === 'startup' && (
        <SheetModal
          title={isEn ? 'Startup view' : 'Pantalla de inicio'}
          onClose={() => setOpenSheet(null)}
        >
          <div className="flex flex-col gap-1.5">
            {(
              [
                { id: 'home', label: isEn ? 'Home' : 'Inicio' },
                { id: 'explore', label: isEn ? 'Explore' : 'Explorar' },
                { id: 'library', label: isEn ? 'Library' : 'Biblioteca' },
              ] as Array<{ id: StartupView; label: string }>
            ).map((opt) => {
              const active = preferences.defaultStartupView === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => {
                    onUpdatePreferences({ defaultStartupView: opt.id });
                    setOpenSheet(null);
                  }}
                  className={`w-full rounded-xl px-4 py-3 flex items-center justify-between text-left ${
                    active ? 'bg-[#9333EA]/22 border border-[#A855F7]/50' : 'bg-white/[0.04] border border-transparent'
                  }`}
                >
                  <span className="text-sm font-semibold text-[#F5F3FF]">{opt.label}</span>
                  {active && <Check className="h-4 w-4 text-[#C084FC]" />}
                </button>
              );
            })}
          </div>
        </SheetModal>
      )}

      {openSheet === 'appearance' && (
        <SheetModal
          title={isEn ? 'Theme & colors' : 'Color y apariencia'}
          onClose={() => setOpenSheet(null)}
        >
          <div className="flex flex-col gap-4">
            <div className="grid grid-cols-2 gap-2">
              {ACCENT_THEMES.map((theme) => {
                const active = preferences.accentTheme === theme.id;
                const isGlass = Boolean(theme.isGlass);
                return (
                  <button
                    key={theme.id}
                    type="button"
                    onClick={() => onUpdatePreferences({ accentTheme: theme.id })}
                    className={`rounded-xl border p-3 flex items-center gap-2.5 text-left ${
                      active
                        ? 'border-[#C084FC]/60 bg-[#9333EA]/20 text-white'
                        : 'border-white/10 bg-white/[0.04] text-white/85'
                    }`}
                  >
                    <span
                      className="h-7 w-7 rounded-full shrink-0 flex items-center justify-center border border-white/25"
                      style={{
                        background: isGlass
                          ? 'linear-gradient(135deg, rgba(255,255,255,0.48) 0%, rgba(56,189,248,0.45) 45%, rgba(168,85,247,0.52) 100%)'
                          : `linear-gradient(135deg, ${theme.swatchSecondary} 0%, ${theme.swatch} 100%)`,
                      }}
                    >
                      {active && <Check className="h-3.5 w-3.5 text-white stroke-[3]" />}
                    </span>
                    <span className="text-xs font-semibold truncate">{theme.name}</span>
                  </button>
                );
              })}
            </div>

            <div className="rounded-xl border border-white/[0.08] bg-black/20 divide-y divide-white/[0.06] overflow-hidden">
              <ToggleRow
                icon={Sparkles}
                label={isEn ? 'Adaptive cover colors' : 'Color adaptativo por portada'}
                checked={preferences.lyricsAdaptiveColor}
                onToggle={() =>
                  onUpdatePreferences({ lyricsAdaptiveColor: !preferences.lyricsAdaptiveColor })
                }
              />
              <ToggleRow
                icon={BarChart2}
                label={isEn ? 'Spectrum visualizer' : 'Visualizador de espectro'}
                checked={preferences.showSpectrumVisualizer}
                onToggle={() =>
                  onUpdatePreferences({
                    showSpectrumVisualizer: !preferences.showSpectrumVisualizer,
                  })
                }
              />
            </div>

            {isAdmin && (
              <div className="flex flex-col gap-2">
                <p className="text-xs font-semibold text-[#9A8FBC]">Ambiente estacional (Admin)</p>
                <div className="flex flex-wrap gap-1.5">
                  {(
                    [
                      { id: 'auto', label: 'Auto' },
                      { id: 'summer', label: 'Verano' },
                      { id: 'autumn', label: 'Otoño' },
                      { id: 'winter', label: 'Invierno' },
                      { id: 'off', label: 'No' },
                    ] as Array<{ id: SeasonTheme; label: string }>
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => onUpdatePreferences({ seasonOverride: opt.id })}
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold ${
                        (preferences.seasonOverride ?? 'auto') === opt.id
                          ? 'bg-[#9333EA] text-white'
                          : 'bg-white/[0.06] text-white/75'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        </SheetModal>
      )}

      {openSheet === 'lyrics' && (
        <SheetModal
          title={isEn ? 'Synced lyrics' : 'Letras sincronizadas'}
          onClose={() => setOpenSheet(null)}
        >
          <div className="flex flex-col gap-4">
            <div className="rounded-xl border border-white/[0.08] bg-black/20 divide-y divide-white/[0.06] overflow-hidden">
              <ToggleRow
                icon={MicVocal}
                label={isEn ? 'Auto-open on play' : 'Abrir al reproducir'}
                checked={preferences.autoOpenLyricsOnPlay}
                onToggle={() =>
                  onUpdatePreferences({ autoOpenLyricsOnPlay: !preferences.autoOpenLyricsOnPlay })
                }
              />
              <ToggleRow
                icon={Info}
                label={isEn ? 'Show timestamps' : 'Mostrar marcas de tiempo'}
                checked={preferences.lyricsShowTimestamps}
                onToggle={() =>
                  onUpdatePreferences({ lyricsShowTimestamps: !preferences.lyricsShowTimestamps })
                }
              />
            </div>

            <div className="flex flex-col gap-2">
              <p className="text-xs font-semibold text-[#9A8FBC]">
                {isEn ? 'Alignment' : 'Alineación'}
              </p>
              <div className="grid grid-cols-3 gap-2">
                {(
                  [
                    { id: 'left', label: isEn ? 'Left' : 'Izquierda' },
                    { id: 'center', label: isEn ? 'Center' : 'Centro' },
                    { id: 'right', label: isEn ? 'Right' : 'Derecha' },
                  ] as Array<{ id: LyricsAlign; label: string }>
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => onUpdatePreferences({ lyricsAlign: opt.id })}
                    className={`py-2.5 rounded-xl text-xs font-semibold ${
                      preferences.lyricsAlign === opt.id
                        ? 'bg-[#9333EA] text-white'
                        : 'bg-white/[0.06] text-white/75'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-col gap-2">
              <p className="text-xs font-semibold text-[#9A8FBC]">
                {isEn ? 'Font size' : 'Tamaño de letra'}
              </p>
              <div className="grid grid-cols-3 gap-2">
                {(
                  [
                    { id: 'normal', label: 'Normal' },
                    { id: 'large', label: isEn ? 'Large' : 'Grande' },
                    { id: 'cinema', label: isEn ? 'Cinema' : 'Cine' },
                  ] as Array<{ id: LyricsFontSize; label: string }>
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => onUpdatePreferences({ lyricsFontSize: opt.id })}
                    className={`py-2.5 rounded-xl text-xs font-semibold ${
                      preferences.lyricsFontSize === opt.id
                        ? 'bg-[#9333EA] text-white'
                        : 'bg-white/[0.06] text-white/75'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </SheetModal>
      )}

      {openSheet === 'source' && (
        <SheetModal
          title={isEn ? 'Default source in Explore' : 'Fuente en Explorar'}
          onClose={() => setOpenSheet(null)}
        >
          <div className="flex flex-col gap-1.5">
            {(
              [
                { id: 'all', label: isEn ? 'All sources' : 'Todas las fuentes' },
                { id: 'ytmusic', label: 'YouTube Music' },
                { id: 'audius', label: 'Audius' },
              ] as Array<{ id: PreferredSource; label: string }>
            ).map((opt) => {
              const active = preferences.preferredSource === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => {
                    onUpdatePreferences({ preferredSource: opt.id });
                    setOpenSheet(null);
                    showToast(`Fuente por defecto: ${opt.label}`);
                  }}
                  className={`w-full rounded-xl px-4 py-3 flex items-center justify-between text-left ${
                    active ? 'bg-[#9333EA]/22 border border-[#A855F7]/50' : 'bg-white/[0.04] border border-transparent'
                  }`}
                >
                  <span className="text-sm font-semibold text-[#F5F3FF]">{opt.label}</span>
                  {active && <Check className="h-4 w-4 text-[#C084FC]" />}
                </button>
              );
            })}
          </div>
        </SheetModal>
      )}

      {openSheet === 'clearStats' && (
        <SheetModal
          title={isEn ? 'Clear local history?' : '¿Borrar historial local?'}
          onClose={() => setOpenSheet(null)}
        >
          <p className="text-xs text-[#A79EC4] leading-relaxed">
            {isEn
              ? `This deletes ${listeningCount} local listening records on this device. Your playlists and favorites stay safe.`
              : `Se borrarán las ${listeningCount} sesiones guardadas en este dispositivo. Tus listas y favoritos seguirán intactos (${favoriteCount} favoritos).`}
          </p>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setOpenSheet(null)}
              className="flex-1 py-2.5 rounded-xl bg-white/[0.08] text-xs font-semibold text-[#F5F3FF]"
            >
              {isEn ? 'Cancel' : 'Cancelar'}
            </button>
            <button
              type="button"
              onClick={() => {
                onClearListeningHistory();
                setOpenSheet(null);
                showToast('Historial local eliminado.');
              }}
              className="flex-1 py-2.5 rounded-xl bg-rose-500 text-xs font-semibold text-white"
            >
              {isEn ? 'Delete' : 'Confirmar borrado'}
            </button>
          </div>
        </SheetModal>
      )}
    </div>
  );
}
