/*
 * SPDX-License-Identifier: GPL-3.0-or-later
 * Copyright (C) 2026 Colaboradores de MeloDix
 */

import { useEffect, useMemo, useRef, useState, type ChangeEvent, type CSSProperties } from 'react';
import {
  BarChart2,
  BookOpen,
  Check,
  CheckCircle2,
  Cloud,
  Database,
  Download,
  ExternalLink,
  Gauge,
  Globe,
  HardDrive,
  Heart,
  Info,
  Library,
  Link2,
  LogIn,
  MessageSquare,
  MicVocal,
  Paintbrush,
  Palette,
  PanelLeft,
  Play,
  RefreshCw,
  Repeat,
  RotateCcw,
  Scale,
  Search,
  Settings,
  Shuffle,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Upload,
  Volume2,
  VolumeX,
  Wifi,
  X,
} from 'lucide-react';
import { ACCENT_THEMES } from '../utils/accentTheme';
import {
  MAX_PINNED_FAV_TRACKS,
  MAX_QUEUE_TEMP_TRACKS,
  clearTempAudioCache,
  getTempCacheStats,
  loadAutoCacheFavoritesWifi,
  saveAutoCacheFavoritesWifi,
  subscribeTempAudioCache,
} from '../services/tempAudioCache';
import {
  getNetworkQualityInfo,
  loadAudioQualityPref,
  saveAudioQualityPref,
  type AudioQualityPref,
} from '../utils/streamHealth';
import { getCurrentAppVersion } from '../utils/appUpdate';
import { getTranslations } from '../utils/i18n';
import {
  DEFAULT_DISCORD_RPC_CONFIG,
  getDiscordRpcStatus,
  isValidDiscordClientId,
  subscribeDiscordRpcStatus,
  type DiscordRpcConfig,
  type DiscordRpcStatus,
} from '../services/discordRpc';
import {
  DEFAULT_AUDIO_PRO_CONFIG,
  type AudioProConfig,
} from '../services/audioProPrefs';
import { isElectronDesktop } from '../services/platform';
import { MobileSettingsLayout } from './MobileSettingsLayout';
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
  Track,
} from '../types/music';
import { extractDominantColor, type AdaptiveRgb } from '../utils/coverColor';

type SettingsSectionId =
  | 'general'
  | 'integrations'
  | 'playback'
  | 'audio'
  | 'library'
  | 'lyrics'
  | 'appearance'
  | 'scrobbler'
  | 'sources'
  | 'about';

interface SettingsViewProps {
  currentTrack: Track | null;
  volume: number;
  muted: boolean;
  playbackRate: number;
  repeatMode: RepeatMode;
  shuffle: boolean;
  expandedSidebar: boolean;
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
  firestoreProjectId: string;
  firestoreDatabaseId: string;
  discordRpcConfig?: DiscordRpcConfig;
  onUpdateDiscordRpcConfig?: (patch: Partial<DiscordRpcConfig>) => void;
  audioProConfig?: AudioProConfig;
  onUpdateAudioProConfig?: (patch: Partial<AudioProConfig>) => void;
  onUpdatePreferences: (patch: Partial<AppPreferences>) => void;
  onResetPreferences: () => void;
  onExportBackup: () => void;
  onImportBackup: (file: File) => Promise<void>;
  onClearListeningHistory: () => void;
  onClearSavedCache: () => void;
  onOpenAuth: () => void;
  onChangeVolume: (vol: number) => void;
  onToggleMute: () => void;
  onChangePlaybackRate: (rate: number) => void;
  onCycleRepeat: () => void;
  onToggleShuffle: () => void;
  onToggleExpandedSidebar: () => void;
  onNavigate: (view: NavView) => void;
  onOpenFullLicense: () => void;
}

const SPEED_OPTIONS = [0.75, 1, 1.25, 1.5];

const SECTIONS: Array<{
  id: SettingsSectionId;
  label: string;
  icon: typeof Settings;
  keywords: string;
}> = [
  {
    id: 'general',
    label: 'General',
    icon: Settings,
    keywords: 'general inicio idioma language english ingles español barra lateral pwa instalar arranque animaciones',
  },
  {
    id: 'integrations',
    label: 'Integraciones',
    icon: Link2,
    keywords: 'cuenta google firebase firestore nube sincronizacion base datos discord rpc rich presence estado portada escritorio',
  },
  {
    id: 'playback',
    label: 'Reproducción',
    icon: Play,
    keywords: 'reproduccion velocidad aleatorio repeticion cola playback',
  },
  {
    id: 'audio',
    label: 'Audio',
    icon: Volume2,
    keywords: 'audio volumen silencio ecualizador bandas eq sonido crossfade transicion normalizacion autoeq canvas',
  },
  {
    id: 'library',
    label: 'Biblioteca',
    icon: Library,
    keywords: 'biblioteca respaldo exportar importar json cache pistas listas favoritos',
  },
  {
    id: 'lyrics',
    label: 'Letras',
    icon: MicVocal,
    keywords: 'letras sincronizadas lrclib alineacion tamaño color adaptativo portada',
  },
  {
    id: 'appearance',
    label: 'Apariencia',
    icon: Paintbrush,
    keywords: 'apariencia tema visualizador espectro densidad animaciones',
  },
  {
    id: 'scrobbler',
    label: 'Estadísticas',
    icon: Heart,
    keywords: 'estadisticas historial tiempo escucha scrobbler reiniciar',
  },
  {
    id: 'sources',
    label: 'Fuentes',
    icon: Cloud,
    keywords: 'fuentes youtube music audius jiosaavn lrclib proveedor busqueda',
  },
  {
    id: 'about',
    label: 'Acerca de',
    icon: Info,
    keywords: 'acerca licencia gpl-3.0 version software libre proyecto codigo fuente',
  },
];

function SettingToggleRow({
  icon: Icon,
  title,
  description,
  checked,
  onToggle,
  onLabel = 'Activo',
  offLabel = 'Desactivado',
}: {
  icon: typeof Settings;
  title: string;
  description: string;
  checked: boolean;
  onToggle: () => void;
  onLabel?: string;
  offLabel?: string;
}) {
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-pressed={checked}
      className="w-full flex items-center justify-between gap-4 py-3 text-left group"
    >
      <span className="flex items-center gap-3 min-w-0">
        <span className="h-9 w-9 rounded-lg border border-white/10 bg-black/25 flex items-center justify-center text-[#C084FC] shrink-0">
          <Icon className="h-4 w-4" aria-hidden="true" />
        </span>
        <span className="min-w-0">
          <span className="block text-sm font-medium text-[#F5F3FF] group-hover:text-white transition-colors">
            {title}
          </span>
          <span className="block text-xs text-[#B6A9D6]/85 mt-0.5">{description}</span>
        </span>
      </span>
      <span
        className={`px-3 py-1 rounded-full font-mono text-[11px] transition-colors shrink-0 ${
          checked
            ? 'bg-[#9333EA] text-white'
            : 'bg-black/30 text-[#A79EC4] border border-white/10'
        }`}
      >
        {checked ? onLabel : offLabel}
      </span>
    </button>
  );
}

export function SettingsView({
  currentTrack,
  volume,
  muted,
  playbackRate,
  repeatMode,
  shuffle,
  expandedSidebar,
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
  firestoreProjectId,
  firestoreDatabaseId,
  discordRpcConfig = DEFAULT_DISCORD_RPC_CONFIG,
  onUpdateDiscordRpcConfig,
  audioProConfig = DEFAULT_AUDIO_PRO_CONFIG,
  onUpdateAudioProConfig,
  onUpdatePreferences,
  onResetPreferences,
  onExportBackup,
  onImportBackup,
  onClearListeningHistory,
  onClearSavedCache,
  onOpenAuth,
  onChangeVolume,
  onToggleMute,
  onChangePlaybackRate,
  onCycleRepeat,
  onToggleShuffle,
  onToggleExpandedSidebar,
  onNavigate,
  onOpenFullLicense,
}: SettingsViewProps) {
  const [activeSection, setActiveSection] = useState<SettingsSectionId>('general');
  const [searchQuery, setSearchQuery] = useState('');
  const [statusNote, setStatusNote] = useState('');
  const [adaptiveRgb, setAdaptiveRgb] = useState<AdaptiveRgb>({ r: 58, g: 24, b: 96 });
  const [confirmClearStats, setConfirmClearStats] = useState(false);
  const [avatarError, setAvatarError] = useState(false);
  const isDesktopApp = isElectronDesktop();
  const [discordClientIdInput, setDiscordClientIdInput] = useState(discordRpcConfig.clientId);
  const [discordStatus, setDiscordStatus] = useState<DiscordRpcStatus>({
    state: isDesktopApp ? 'disabled' : 'unsupported',
    clientIdConfigured: isValidDiscordClientId(discordRpcConfig.clientId),
    error: null,
  });

  useEffect(() => {
    setDiscordClientIdInput(discordRpcConfig.clientId);
  }, [discordRpcConfig.clientId]);

  useEffect(() => {
    if (!isDesktopApp) return;
    let active = true;
    void getDiscordRpcStatus().then((status) => {
      if (active && status) setDiscordStatus(status);
    });
    const unsubscribe = subscribeDiscordRpcStatus((status) => {
      if (active && status) setDiscordStatus(status);
    });
    return () => {
      active = false;
      unsubscribe();
    };
  }, [isDesktopApp]);

  const t = getTranslations(preferences.language ?? 'es').settings;
  const appVersion = getCurrentAppVersion();

  useEffect(() => {
    setAvatarError(false);
  }, [userPhotoUrl]);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!currentTrack?.coverUrl || !preferences.lyricsAdaptiveColor) {
      setAdaptiveRgb({ r: 58, g: 24, b: 96 });
      return;
    }
    let cancelled = false;
    void extractDominantColor(currentTrack.coverUrl).then((rgb) => {
      if (!cancelled) setAdaptiveRgb(rgb);
    });
    return () => {
      cancelled = true;
    };
  }, [currentTrack?.coverUrl, preferences.lyricsAdaptiveColor]);

  const effectiveVolume = muted ? 0 : volume;
  const volumePercent = Math.round(effectiveVolume * 100);
  const isSignedIn = Boolean(userEmail || userName);

  const visibleSections = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const localized = SECTIONS.map((s) => ({
      ...s,
      label: t.sections[s.id] ?? s.label,
    }));
    if (!q) return localized;
    return localized.filter(
      (s) => s.label.toLowerCase().includes(q) || s.keywords.toLowerCase().includes(q),
    );
  }, [searchQuery, t]);

  useEffect(() => {
    if (visibleSections.length > 0 && !visibleSections.some((s) => s.id === activeSection)) {
      setActiveSection(visibleSections[0].id);
    }
  }, [visibleSections, activeSection]);

  const showToast = (msg: string) => {
    setStatusNote(msg);
    window.setTimeout(() => {
      setStatusNote((curr) => (curr === msg ? '' : curr));
    }, 3500);
  };

  const handleFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      await onImportBackup(file);
      showToast('Copia de seguridad restaurada correctamente.');
    } catch {
      showToast('El archivo seleccionado no es un respaldo válido de MeloDix.');
    }
  };

  const { r, g, b } = adaptiveRgb;
  const backdropStyle: CSSProperties | undefined =
    preferences.accentTheme === 'glass'
      ? undefined
      : {
          background: `radial-gradient(circle at 22% 18%, rgba(${r}, ${g}, ${b}, 0.55) 0%, rgba(16, 10, 30, 0.92) 55%, rgba(9, 6, 17, 0.98) 100%)`,
        };

  return (
    <section
      aria-label={t.ariaLabel}
      style={backdropStyle}
      className="glass-panel-clear -mx-3 -my-4 sm:-mx-4 sm:-my-5 lg:-mx-7 lg:-my-6 min-h-[calc(100dvh-116px)] lg:min-h-[calc(100vh-116px)] px-3 py-4 sm:px-7 sm:py-6 flex flex-col gap-5"
    >
      {/* Shared backup file input for both mobile and desktop */}
      <input
        ref={fileInputRef}
        type="file"
        accept="application/json,.json"
        onChange={(e) => void handleFileChange(e)}
        className="hidden"
      />

      {/* Mobile Header + Native Grouped Settings List (reference design adapted to MeloDix) */}
      <div className="md:hidden flex flex-col gap-3">
        <div className="flex items-center justify-between gap-3 px-0.5">
          <h2 className="font-display text-2xl font-bold tracking-tight text-[#F5F3FF]">
            {t.title}
          </h2>
          {statusNote && (
            <span
              role="status"
              className="text-[11px] font-medium text-[#E9D5FF] bg-[#9333EA]/25 border border-[#C084FC]/35 px-2.5 py-1 rounded-lg truncate max-w-[55%]"
            >
              {statusNote}
            </span>
          )}
        </div>
        <MobileSettingsLayout
          volume={volume}
          muted={muted}
          playbackRate={playbackRate}
          repeatMode={repeatMode}
          shuffle={shuffle}
          eqPreset={eqPreset}
          preferences={preferences}
          favoriteCount={favoriteCount}
          playlistCount={playlistCount}
          savedCount={savedCount}
          listeningCount={listeningCount}
          userEmail={userEmail}
          userName={userName}
          userPhotoUrl={userPhotoUrl}
          syncing={syncing}
          isAdmin={isAdmin}
          appVersion={appVersion}
          audioProConfig={audioProConfig}
          onUpdateAudioProConfig={onUpdateAudioProConfig}
          onUpdatePreferences={onUpdatePreferences}
          onResetPreferences={onResetPreferences}
          onExportBackup={onExportBackup}
          onTriggerImportBackup={() => fileInputRef.current?.click()}
          onClearListeningHistory={onClearListeningHistory}
          onClearSavedCache={onClearSavedCache}
          onOpenAuth={onOpenAuth}
          onChangeVolume={onChangeVolume}
          onToggleMute={onToggleMute}
          onChangePlaybackRate={onChangePlaybackRate}
          onCycleRepeat={onCycleRepeat}
          onToggleShuffle={onToggleShuffle}
          onNavigate={onNavigate}
          onOpenFullLicense={onOpenFullLicense}
          showToast={showToast}
        />
      </div>

      {/* Top Settings Search Bar (Desktop) */}
      <div className="hidden md:flex flex-wrap items-center justify-between gap-3">
        <div className="relative w-full max-w-md">
          <Search
            className="h-3.5 w-3.5 text-white/55 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
            aria-hidden="true"
          />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={t.searchPlaceholder}
            aria-label={t.searchLabel}
            className="w-full rounded-xl border border-white/10 bg-[#0D0818]/78 pl-9 pr-8 py-2 text-xs text-white placeholder:text-white/45 focus:border-[#C084FC]/70 focus:outline-none"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              aria-label={t.clearSearch}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-white/55 hover:text-white"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        {statusNote && (
          <div
            role="status"
            className="inline-flex items-center gap-2 rounded-xl border border-[#C084FC]/40 bg-[#9333EA]/20 px-3.5 py-1.5 text-xs text-[#F5F3FF]"
          >
            <CheckCircle2 className="h-3.5 w-3.5 text-[#C084FC]" aria-hidden="true" />
            <span>{statusNote}</span>
          </div>
        )}
      </div>

      {/* Two-Column Desktop Settings Architecture */}
      <div className="hidden md:flex flex-1 flex-row gap-6 lg:gap-8 items-start">
        {/* Left Navigation Column */}
        <aside className="w-full md:w-60 lg:w-64 shrink-0 flex flex-col gap-3">
          <div className="px-2">
            <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-[#C084FC]">
              {t.systemEyebrow}
            </p>
            <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-white mt-0.5">
              {t.title}
            </h2>
          </div>

          <nav
            aria-label={t.categoriesAria}
            className="flex md:flex-col gap-1 overflow-x-auto no-scrollbar md:overflow-visible pb-2 md:pb-0"
          >
            {visibleSections.length === 0 ? (
              <p className="px-3 py-2 text-xs text-white/55">{t.noMatches}</p>
            ) : (
              visibleSections.map((sec) => {
                const Icon = sec.icon;
                const active = activeSection === sec.id;
                return (
                  <button
                    key={sec.id}
                    type="button"
                    onClick={() => setActiveSection(sec.id)}
                    aria-current={active ? 'page' : undefined}
                    className={`flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-medium transition-colors whitespace-nowrap shrink-0 text-left ${
                      active
                        ? 'bg-white/12 text-white border border-white/15 shadow-sm'
                        : 'text-white/65 hover:text-white hover:bg-white/6 border border-transparent'
                    }`}
                  >
                    <Icon
                      className={`h-4 w-4 shrink-0 ${active ? 'text-[#C084FC]' : 'text-white/55'}`}
                      aria-hidden="true"
                    />
                    <span>{sec.label}</span>
                  </button>
                );
              })
            )}
          </nav>
        </aside>

        {/* Right Detail Panel */}
        <div className="flex-1 w-full max-w-3xl flex flex-col gap-5 pb-8">
          {activeSection === 'general' && (
            <div className="rounded-2xl border border-white/10 bg-black/25 backdrop-blur-md overflow-hidden">
              <div className="px-6 py-4 border-b border-white/10 bg-white/[0.03]">
                <h3 className="font-display text-base font-bold text-white">{t.generalTitle}</h3>
                <p className="text-xs text-white/60 mt-0.5">{t.generalSubtitle}</p>
              </div>
              <div className="p-6 flex flex-col divide-y divide-white/8">
                <div className="pb-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-start gap-3">
                    <span className="h-9 w-9 rounded-lg border border-white/10 bg-black/25 flex items-center justify-center text-[#C084FC] shrink-0">
                      <Globe className="h-4 w-4" aria-hidden="true" />
                    </span>
                    <div>
                      <p className="text-sm font-medium text-white">{t.languageTitle}</p>
                      <p className="text-xs text-white/60 mt-0.5">{t.languageSubtitle}</p>
                    </div>
                  </div>
                  <div
                    className="flex items-center gap-1 rounded-xl border border-white/10 bg-black/30 p-1 shrink-0"
                    role="radiogroup"
                    aria-label={t.languageTitle}
                  >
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
                          role="radio"
                          aria-checked={active}
                          onClick={() => {
                            onUpdatePreferences({ language: opt.id });
                            showToast(getTranslations(opt.id).settings.languageUpdated(opt.label));
                          }}
                          className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                            active
                              ? 'bg-[#9333EA] text-white'
                              : 'text-white/65 hover:text-white'
                          }`}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <p className="text-sm font-medium text-white">{t.startupViewTitle}</p>
                    <p className="text-xs text-white/60 mt-0.5">{t.startupViewSubtitle}</p>
                  </div>
                  <div className="flex items-center gap-1 rounded-xl border border-white/10 bg-black/30 p-1">
                    {(
                      [
                        { id: 'home', label: t.startupHome },
                        { id: 'explore', label: t.startupExplore },
                        { id: 'library', label: t.startupLibrary },
                      ] as Array<{ id: StartupView; label: string }>
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => {
                          onUpdatePreferences({ defaultStartupView: opt.id });
                          showToast(t.startupViewToast(opt.label));
                        }}
                        className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                          preferences.defaultStartupView === opt.id
                            ? 'bg-[#9333EA] text-white'
                            : 'text-white/65 hover:text-white'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                <SettingToggleRow
                  icon={PanelLeft}
                  title={t.expandSidebarTitle}
                  description={t.expandSidebarDesc}
                  checked={expandedSidebar}
                  onToggle={onToggleExpandedSidebar}
                  onLabel={t.expanded}
                  offLabel={t.compact}
                />

                <SettingToggleRow
                  icon={MicVocal}
                  title={t.autoLyricsTitle}
                  description={t.autoLyricsDesc}
                  checked={preferences.autoOpenLyricsOnPlay}
                  onToggle={() =>
                    onUpdatePreferences({ autoOpenLyricsOnPlay: !preferences.autoOpenLyricsOnPlay })
                  }
                  onLabel={t.auto}
                  offLabel={t.manual}
                />

                <div className="pt-4 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="text-sm font-medium text-white">{t.resetTitle}</p>
                    <p className="text-xs text-white/60 mt-0.5">{t.resetSubtitle}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      onResetPreferences();
                      showToast(t.resetToast);
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-white/15 bg-white/5 hover:bg-white/10 text-xs font-medium text-white/85 transition-colors"
                  >
                    <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{t.resetBtn}</span>
                  </button>
                </div>
              </div>
            </div>
          )}

          {activeSection === 'integrations' && (
            <div className="flex flex-col gap-4">
              <div className="rounded-2xl border border-white/10 bg-black/25 backdrop-blur-md overflow-hidden">
                <div className="px-6 py-4 border-b border-white/10 bg-white/[0.03] flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="font-display text-base font-bold text-white">
                      Cuenta y Firebase Firestore
                    </h3>
                    <p className="text-xs text-white/60 mt-0.5">
                      Sincronización en la nube de listas, favoritos, ajustes y tiempo de escucha
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={onOpenAuth}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#9333EA] hover:bg-[#A855F7] text-xs font-semibold text-white transition-colors"
                  >
                    <LogIn className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{isSignedIn ? 'Gestionar sesión' : 'Conectar cuenta'}</span>
                  </button>
                </div>

                <div className="p-4 sm:p-6 flex flex-col gap-4">
                  <div className="rounded-xl border border-white/10 bg-black/30 p-4 flex items-center gap-3.5">
                    {isSignedIn && userPhotoUrl && !avatarError ? (
                      <img
                        src={userPhotoUrl}
                        alt={userName || userEmail || 'Foto de cuenta'}
                        referrerPolicy="no-referrer"
                        onError={() => setAvatarError(true)}
                        className="h-10 w-10 rounded-full object-cover border border-[#C084FC]/50 shrink-0"
                      />
                    ) : (
                      <div className="h-10 w-10 rounded-xl bg-[#9333EA]/20 border border-[#C084FC]/35 flex items-center justify-center text-[#C084FC] shrink-0">
                        <Database className="h-5 w-5" aria-hidden="true" />
                      </div>
                    )}
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-semibold text-white">
                        {isSignedIn
                          ? `${userName || userEmail} · ${syncing ? 'Sincronizando...' : 'Conectado a Firestore'}`
                          : 'Modo local activo (sin sesión iniciada)'}
                      </p>
                      <p className="text-xs text-white/60 mt-0.5 truncate font-mono">
                        Proyecto: {firestoreProjectId} · DB: {firestoreDatabaseId}
                      </p>
                    </div>
                  </div>

                  <div className="rounded-xl border border-white/10 bg-white/[0.03] p-4 flex flex-col gap-2 text-xs text-white/75 leading-relaxed">
                    <p className="font-semibold text-white">¿Cómo conectar y sincronizar con Firestore?</p>
                    <p>
                      1. La configuración de Firebase ya está enlazada en{' '}
                      <code className="font-mono text-[#E9D5FF]">firebase-applet-config.json</code> y{' '}
                      <code className="font-mono text-[#E9D5FF]">src/services/firebase.ts</code>.
                    </p>
                    <p>
                      2. Pulsa <strong>Conectar cuenta</strong> y elige <strong>Continuar con Google</strong>{' '}
                      para autenticar tu usuario y sincronizar automáticamente tus datos en{' '}
                      <code className="font-mono text-[#E9D5FF]">users/&#123;uid&#125;</code>.
                    </p>
                    <p>
                      3. Si deseas usar correo y contraseña, activa el proveedor Correo/Contraseña en Firebase Console → Authentication → Sign-in method.
                    </p>
                  </div>
                </div>
              </div>

              <div className="rounded-2xl border border-white/10 bg-black/25 backdrop-blur-md overflow-hidden">
                <div className="px-6 py-4 border-b border-white/10 bg-white/[0.03] flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <span className="h-9 w-9 rounded-lg border border-[#5865F2]/40 bg-[#5865F2]/20 flex items-center justify-center text-[#99AAB5] shrink-0">
                      <MessageSquare className="h-4 w-4 text-[#A5B4FC]" aria-hidden="true" />
                    </span>
                    <div>
                      <h3 className="font-display text-base font-bold text-white">
                        Discord Rich Presence (Escritorio)
                      </h3>
                      <p className="text-xs text-white/60 mt-0.5">
                        Muestra título, artista, portada y progreso en vivo en tu perfil de Discord (Windows y Linux)
                      </p>
                    </div>
                  </div>
                  <span
                    className={`px-2.5 py-1 rounded-full font-mono text-[11px] border ${
                      !isDesktopApp
                        ? 'border-white/15 bg-white/5 text-white/60'
                        : discordStatus.state === 'connected'
                          ? 'border-emerald-400/40 bg-emerald-500/15 text-emerald-200'
                          : discordStatus.state === 'error'
                            ? 'border-rose-400/40 bg-rose-500/15 text-rose-200'
                            : discordStatus.state === 'waiting_discord' || discordStatus.state === 'connecting'
                              ? 'border-amber-400/40 bg-amber-500/15 text-amber-200'
                              : discordStatus.state === 'missing_client_id'
                                ? 'border-[#C084FC]/40 bg-[#9333EA]/15 text-[#E9D5FF]'
                                : 'border-white/15 bg-white/5 text-white/65'
                    }`}
                  >
                    {!isDesktopApp
                      ? 'Solo escritorio'
                      : discordStatus.state === 'connected'
                        ? 'Conectado a Discord'
                        : discordStatus.state === 'connecting'
                          ? 'Conectando…'
                          : discordStatus.state === 'waiting_discord'
                            ? 'Esperando a Discord'
                            : discordStatus.state === 'missing_client_id'
                              ? 'Falta Client ID'
                              : discordStatus.state === 'error'
                                ? 'Error IPC'
                                : 'Desactivado'}
                  </span>
                </div>

                <div className="p-4 sm:p-6 flex flex-col gap-4">
                  <SettingToggleRow
                    icon={MessageSquare}
                    title="Mostrar lo que escuchas en Discord"
                    description="Envía canción actual, portada HTTPS, barra de tiempo, estado play/pausa y botones directos"
                    checked={discordRpcConfig.enabled}
                    onToggle={() => {
                      const nextEnabled = !discordRpcConfig.enabled;
                      onUpdateDiscordRpcConfig?.({ enabled: nextEnabled });
                      showToast(
                        nextEnabled
                          ? isDesktopApp
                            ? isValidDiscordClientId(discordRpcConfig.clientId) || discordStatus.clientIdConfigured
                              ? 'Discord Rich Presence activado.'
                              : 'Activado. Introduce tu Client ID de Discord para conectar.'
                            : 'Guardado. Se activará automáticamente al abrir MeloDix en escritorio.'
                          : 'Discord Rich Presence desactivado.',
                      );
                    }}
                    onLabel="Activado"
                    offLabel="Desactivado"
                  />

                  <div className="rounded-xl border border-white/10 bg-black/30 p-4 flex flex-col gap-3">
                    <div className="flex flex-col sm:flex-row sm:items-end gap-2.5">
                      <label className="flex-1 flex flex-col gap-1.5">
                        <span className="text-xs font-medium text-white/85">
                          Application ID / Client ID de Discord <span className="text-white/45 font-normal">(opcional)</span>
                        </span>
                        <input
                          type="text"
                          inputMode="numeric"
                          value={discordClientIdInput}
                          onChange={(e) => setDiscordClientIdInput(e.target.value)}
                          placeholder="Usando el ID oficial de MeloDix por defecto"
                          className="w-full rounded-lg border border-white/15 bg-black/40 px-3 py-2 font-mono text-xs text-white placeholder:text-white/35 focus:border-[#A855F7] focus:outline-none"
                        />
                      </label>
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            const trimmed = discordClientIdInput.trim();
                            if (trimmed && !isValidDiscordClientId(trimmed)) {
                              showToast('El Client ID debe ser numérico (15 a 22 dígitos).');
                              return;
                            }
                            onUpdateDiscordRpcConfig?.({ clientId: trimmed });
                            showToast(
                              trimmed
                                ? 'Client ID de Discord guardado.'
                                : 'Usando el Client ID oficial de MeloDix.',
                            );
                          }}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#5865F2] hover:bg-[#4752C4] text-xs font-semibold text-white transition-colors"
                        >
                          <Check className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Guardar</span>
                        </button>
                        {discordRpcConfig.clientId && (
                          <button
                            type="button"
                            onClick={() => {
                              setDiscordClientIdInput('');
                              onUpdateDiscordRpcConfig?.({ clientId: '' });
                              showToast('Client ID personalizado eliminado.');
                            }}
                            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-white/15 bg-white/5 hover:bg-white/10 text-xs font-medium text-white/80 transition-colors"
                          >
                            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Limpiar</span>
                          </button>
                        )}
                      </div>
                    </div>

                    {discordStatus.error && (
                      <p className="text-xs text-rose-300 font-mono">{discordStatus.error}</p>
                    )}

                    <div className="text-xs text-white/65 leading-relaxed flex flex-col gap-1">
                      <p>
                        MeloDix ya incluye su propio <strong>Application ID</strong> oficial de Discord. Solo activa el interruptor teniendo Discord abierto en tu PC.
                      </p>
                      <p>
                        Si prefieres usar tu propia app, puedes pegar su ID de{' '}
                        <a
                          href="https://discord.com/developers/applications"
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-[#A5B4FC] hover:underline inline-flex items-center gap-1"
                        >
                          Discord Developer Portal
                          <ExternalLink className="h-3 w-3" aria-hidden="true" />
                        </a>{' '}
                        (no hace falta ningún secreto).
                      </p>
                      {!isDesktopApp && (
                        <p className="text-amber-200/80">
                          Nota: los navegadores web y Android no permiten conexión IPC local con Discord; esta función actúa automáticamente en la app de escritorio (Windows/Linux).
                        </p>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}

          {activeSection === 'playback' && (
            <div className="rounded-2xl border border-white/10 bg-black/25 backdrop-blur-md overflow-hidden">
              <div className="px-6 py-4 border-b border-white/10 bg-white/[0.03]">
                <h3 className="font-display text-base font-bold text-white">Reproducción</h3>
                <p className="text-xs text-white/60 mt-0.5">
                  Velocidad del motor de audio, orden de cola y repetición continua
                </p>
              </div>
              <div className="p-6 flex flex-col divide-y divide-white/8">
                <div className="pb-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="flex items-center gap-3">
                    <span className="h-9 w-9 rounded-lg border border-white/10 bg-black/25 flex items-center justify-center text-[#C084FC] shrink-0">
                      <Gauge className="h-4 w-4" aria-hidden="true" />
                    </span>
                    <div>
                      <p className="text-sm font-medium text-white">Velocidad de reproducción</p>
                      <p className="text-xs text-white/60">Aplicable a todas las pistas y streams</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-1 bg-black/30 p-1 rounded-xl border border-white/10">
                    {SPEED_OPTIONS.map((rate) => {
                      const selected = Math.abs(playbackRate - rate) < 0.01;
                      return (
                        <button
                          key={rate}
                          type="button"
                          onClick={() => onChangePlaybackRate(rate)}
                          aria-pressed={selected}
                          className={`px-3 py-1.5 rounded-lg font-mono text-xs tabular-nums transition-colors ${
                            selected
                              ? 'bg-[#9333EA] text-white font-semibold'
                              : 'text-white/65 hover:text-white'
                          }`}
                        >
                          {rate}x
                        </button>
                      );
                    })}
                  </div>
                </div>

                <SettingToggleRow
                  icon={Shuffle}
                  title="Orden aleatorio"
                  description="Mezcla la cola actual automáticamente al pasar a la siguiente pista"
                  checked={shuffle}
                  onToggle={onToggleShuffle}
                  onLabel="Activado"
                  offLabel="Secuencial"
                />

                <div className="pt-4 flex items-center justify-between gap-4">
                  <div className="flex items-center gap-3">
                    <span className="h-9 w-9 rounded-lg border border-white/10 bg-black/25 flex items-center justify-center text-[#C084FC] shrink-0">
                      <Repeat className="h-4 w-4" aria-hidden="true" />
                    </span>
                    <div>
                      <p className="text-sm font-medium text-white">Modo de repetición</p>
                      <p className="text-xs text-white/60">Ciclo al finalizar la canción o lista</p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={onCycleRepeat}
                    className="px-3.5 py-1.5 rounded-xl border border-white/15 bg-white/8 hover:bg-white/15 font-mono text-xs text-[#E9D5FF] transition-colors"
                  >
                    {repeatMode === 'off'
                      ? 'Desactivado'
                      : repeatMode === 'all'
                        ? 'Cola completa'
                        : 'Una canción'}
                  </button>
                </div>
              </div>
            </div>
          )}

          {activeSection === 'audio' && (
            <div className="rounded-2xl border border-white/10 bg-black/25 backdrop-blur-md overflow-hidden">
              <div className="px-6 py-4 border-b border-white/10 bg-white/[0.03] flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="font-display text-base font-bold text-white">Audio y Ecualizador</h3>
                  <p className="text-xs text-white/60 mt-0.5">
                    Control de salida maestro, crossfade y ecualizador de 10 bandas con AutoEQ
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate({ type: 'equalizer' })}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-white/15 bg-white/10 hover:bg-white/15 text-xs font-medium text-white transition-colors"
                >
                  <SlidersHorizontal className="h-3.5 w-3.5 text-[#C084FC]" aria-hidden="true" />
                  <span>Abrir ecualizador</span>
                </button>
              </div>
              <div className="p-6 flex flex-col gap-5">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      onClick={onToggleMute}
                      aria-label={muted || volume === 0 ? 'Activar sonido' : 'Silenciar audio'}
                      className="h-10 w-10 rounded-lg border border-white/15 bg-black/30 flex items-center justify-center text-[#C084FC] hover:text-white transition-colors shrink-0"
                    >
                      {muted || volume === 0 ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
                    </button>
                    <div>
                      <p className="text-sm font-medium text-white">Volumen principal</p>
                      <p className="text-xs text-white/60">
                        {muted ? 'Audio silenciado' : `Nivel activo al ${volumePercent}%`}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-3 w-full sm:w-64">
                    <input
                      type="range"
                      min={0}
                      max={1}
                      step={0.01}
                      value={effectiveVolume}
                      onChange={(e) => onChangeVolume(Number(e.target.value))}
                      aria-label="Volumen en ajustes"
                      style={{ '--slider-progress': `${volumePercent}%` } as CSSProperties}
                      className="studio-slider flex-1"
                    />
                    <span className="font-mono text-xs tabular-nums text-white/85 w-10 text-right">
                      {volumePercent}%
                    </span>
                  </div>
                </div>

                <div className="pt-4 border-t border-white/10 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div>
                    <p className="text-sm font-medium text-white">Crossfade real entre canciones</p>
                    <p className="text-xs text-white/60 mt-0.5">
                      {audioProConfig.crossfadeSec > 0
                        ? `Fundido suave de salida y entrada de ${audioProConfig.crossfadeSec} s`
                        : 'Desactivado (cambio directo entre pistas)'}
                    </p>
                  </div>
                  <div className="flex items-center gap-3 w-full sm:w-64">
                    <input
                      type="range"
                      min={0}
                      max={12}
                      step={1}
                      value={audioProConfig.crossfadeSec}
                      onChange={(e) =>
                        onUpdateAudioProConfig?.({ crossfadeSec: Number(e.target.value) })
                      }
                      aria-label="Duración del crossfade en segundos"
                      style={{ '--slider-progress': `${(audioProConfig.crossfadeSec / 12) * 100}%` } as CSSProperties}
                      className="studio-slider flex-1"
                    />
                    <span className="font-mono text-xs tabular-nums text-white/85 w-12 text-right">
                      {audioProConfig.crossfadeSec === 0 ? 'OFF' : `${audioProConfig.crossfadeSec}s`}
                    </span>
                  </div>
                </div>

                <div className="border-t border-white/10 flex flex-col divide-y divide-white/8">
                  <SettingToggleRow
                    icon={Gauge}
                    title="Normalización de volumen"
                    description="Iguala el volumen entre canciones usando la sonoridad real (loudnessDb) estilo Spotify"
                    checked={audioProConfig.normalizeVolume}
                    onToggle={() => {
                      const next = !audioProConfig.normalizeVolume;
                      onUpdateAudioProConfig?.({ normalizeVolume: next });
                      showToast(next ? 'Normalización de volumen activada.' : 'Normalización desactivada.');
                    }}
                  />

                  <div className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="flex items-start gap-3 min-w-0">
                      <div className="h-9 w-9 shrink-0 rounded-xl bg-white/5 border border-white/10 flex items-center justify-center text-[#C084FC]">
                        <Gauge className="h-4 w-4" aria-hidden="true" />
                      </div>
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-white">Perfil de dinámica</p>
                        <p className="text-xs text-white/60 mt-0.5">
                          {audioProConfig.dynamicProfile === 'soft'
                            ? 'Suave (Fiel): sin compresión, ideal para cascos buenos'
                            : audioProConfig.dynamicProfile === 'loud'
                              ? 'Potente: volumen más uniforme para calle o coche'
                              : 'Normal: equilibrio entre pegada y volumen constante'}
                        </p>
                      </div>
                    </div>
                    <div className="inline-flex items-center gap-1 rounded-lg border border-white/12 bg-black/30 p-0.5 shrink-0">
                      {(
                        [
                          { id: 'soft', label: 'Suave' },
                          { id: 'normal', label: 'Normal' },
                          { id: 'loud', label: 'Potente' },
                        ] as const
                      ).map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => {
                            onUpdateAudioProConfig?.({ dynamicProfile: opt.id });
                            showToast(
                              opt.id === 'soft'
                                ? 'Perfil de dinámica: Suave (máxima fidelidad).'
                                : opt.id === 'loud'
                                  ? 'Perfil de dinámica: Potente (calle/coche).'
                                  : 'Perfil de dinámica: Normal.',
                            );
                          }}
                          aria-pressed={audioProConfig.dynamicProfile === opt.id}
                          className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap ${
                            audioProConfig.dynamicProfile === opt.id
                              ? 'bg-[#9333EA] text-white'
                              : 'text-white/70 hover:text-white hover:bg-white/10'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <SettingToggleRow
                    icon={RefreshCw}
                    title="Saltar silencios finales"
                    description="Avanza automáticamente si detecta silencio prolongado al final de pistas locales"
                    checked={audioProConfig.skipSilence}
                    onToggle={() => {
                      const next = !audioProConfig.skipSilence;
                      onUpdateAudioProConfig?.({ skipSilence: next });
                      showToast(next ? 'Salto de silencios activado.' : 'Salto de silencios desactivado.');
                    }}
                  />

                  <SettingToggleRow
                    icon={Sparkles}
                    title="Fondo animado tipo Canvas"
                    description="Visuales fluidos con los colores de la portada que reaccionan al ritmo en Letras"
                    checked={audioProConfig.canvasBackground}
                    onToggle={() => {
                      const next = !audioProConfig.canvasBackground;
                      onUpdateAudioProConfig?.({ canvasBackground: next });
                      showToast(next ? 'Fondo animado Canvas activado.' : 'Fondo animado Canvas desactivado.');
                    }}
                  />
                </div>

                {/* Adaptive Audio Quality (Wi-Fi vs Data) + Temp Anti-Cut Cache */}
                <AudioStabilitySettingsPanel showToast={showToast} />

                <div className="pt-4 border-t border-white/10 flex items-center justify-between gap-4">
                  <div>
                    <p className="text-sm font-medium text-white">Preajuste de ecualización activo</p>
                    <p className="text-xs text-white/60 mt-0.5">
                      {audioProConfig.autoEqId
                        ? `AutoEQ activo (${audioProConfig.autoEqId})`
                        : `10 bandas · ${audioProConfig.eq10PresetId} (clásico: ${eqPreset})`}
                    </p>
                  </div>
                  <span className="px-3 py-1 rounded-full bg-[#9333EA]/25 border border-[#C084FC]/35 font-mono text-xs text-[#E9D5FF] uppercase">
                    {audioProConfig.autoEqId ? 'AutoEQ' : audioProConfig.eq10PresetId}
                  </span>
                </div>
              </div>
            </div>
          )}

          {activeSection === 'library' && (
            <div className="rounded-2xl border border-white/10 bg-black/25 backdrop-blur-md overflow-hidden">
              <div className="px-6 py-4 border-b border-white/10 bg-white/[0.03]">
                <h3 className="font-display text-base font-bold text-white">Biblioteca y respaldo</h3>
                <p className="text-xs text-white/60 mt-0.5">
                  {favoriteCount} favoritas · {playlistCount} listas · {savedCount} pistas disponibles
                </p>
              </div>
              <div className="p-6 flex flex-col gap-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <button
                    type="button"
                    onClick={() => {
                      onExportBackup();
                      showToast('Respaldo JSON descargado.');
                    }}
                    className="flex items-center gap-3 p-4 rounded-xl border border-white/10 bg-white/[0.04] hover:bg-white/[0.08] text-left transition-colors"
                  >
                    <Download className="h-5 w-5 text-[#C084FC] shrink-0" aria-hidden="true" />
                    <div>
                      <p className="text-sm font-semibold text-white">Exportar respaldo JSON</p>
                      <p className="text-xs text-white/60 mt-0.5">
                        Guarda listas, favoritos y preferencias
                      </p>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="flex items-center gap-3 p-4 rounded-xl border border-white/10 bg-white/[0.04] hover:bg-white/[0.08] text-left transition-colors"
                  >
                    <Upload className="h-5 w-5 text-[#C084FC] shrink-0" aria-hidden="true" />
                    <div>
                      <p className="text-sm font-semibold text-white">Importar respaldo JSON</p>
                      <p className="text-xs text-white/60 mt-0.5">
                        Restaura una copia guardada previamente
                      </p>
                    </div>
                  </button>
                </div>

                <div className="pt-3 border-t border-white/10 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <HardDrive className="h-4 w-4 text-[#C084FC]" aria-hidden="true" />
                    <div>
                      <p className="text-sm font-medium text-white">Limpiar caché de pistas exploradas</p>
                      <p className="text-xs text-white/60">
                        Elimina pistas en caché temporal sin borrar tus favoritos ni tus listas
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      onClearSavedCache();
                      showToast('Caché temporal de biblioteca limpiada.');
                    }}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-white/15 bg-white/5 hover:bg-white/10 text-xs font-medium text-white/85 transition-colors"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Limpiar caché</span>
                  </button>
                </div>
              </div>
            </div>
          )}

          {activeSection === 'lyrics' && (
            <div className="rounded-2xl border border-white/10 bg-black/25 backdrop-blur-md overflow-hidden">
              <div className="px-6 py-4 border-b border-white/10 bg-white/[0.03]">
                <h3 className="font-display text-base font-bold text-white">Letras sincronizadas</h3>
                <p className="text-xs text-white/60 mt-0.5">
                  Personaliza el escenario inmersivo de portada y letra (LRCLIB)
                </p>
              </div>
              <div className="p-6 flex flex-col divide-y divide-white/8">
                <SettingToggleRow
                  icon={MicVocal}
                  title="Abrir portada y letra automáticamente"
                  description="Abre la pantalla completa de portada y letra al pulsar cualquier canción"
                  checked={preferences.autoOpenLyricsOnPlay}
                  onToggle={() =>
                    onUpdatePreferences({ autoOpenLyricsOnPlay: !preferences.autoOpenLyricsOnPlay })
                  }
                  onLabel="Sí"
                  offLabel="No"
                />

                <SettingToggleRow
                  icon={Sparkles}
                  title="Color adaptativo desde la portada"
                  description="Extrae el tono dominante de la carátula para teñir el fondo de Letras y Ajustes"
                  checked={preferences.lyricsAdaptiveColor}
                  onToggle={() =>
                    onUpdatePreferences({ lyricsAdaptiveColor: !preferences.lyricsAdaptiveColor })
                  }
                  onLabel="Adaptativo"
                  offLabel="Violeta fijo"
                />

                <div className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <p className="text-sm font-medium text-white">Alineación de versos</p>
                    <p className="text-xs text-white/60">Posición del bloque de texto junto a la carátula</p>
                  </div>
                  <div className="flex items-center gap-1 rounded-xl border border-white/10 bg-black/30 p-1">
                    {(
                      [
                        { id: 'left', label: 'Izquierda' },
                        { id: 'center', label: 'Centro' },
                        { id: 'right', label: 'Derecha' },
                      ] as Array<{ id: LyricsAlign; label: string }>
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => onUpdatePreferences({ lyricsAlign: opt.id })}
                        className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                          preferences.lyricsAlign === opt.id
                            ? 'bg-[#9333EA] text-white'
                            : 'text-white/65 hover:text-white'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <p className="text-sm font-medium text-white">Tamaño de tipografía en letras</p>
                    <p className="text-xs text-white/60">Escala de lectura en el escenario de portada</p>
                  </div>
                  <div className="flex items-center gap-1 rounded-xl border border-white/10 bg-black/30 p-1">
                    {(
                      [
                        { id: 'normal', label: 'Normal' },
                        { id: 'large', label: 'Grande' },
                        { id: 'cinema', label: 'Cine' },
                      ] as Array<{ id: LyricsFontSize; label: string }>
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => onUpdatePreferences({ lyricsFontSize: opt.id })}
                        className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                          preferences.lyricsFontSize === opt.id
                            ? 'bg-[#9333EA] text-white'
                            : 'text-white/65 hover:text-white'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                <SettingToggleRow
                  icon={Info}
                  title="Mostrar marcas de tiempo por verso"
                  description="Muestra el minuto y segundo exacto delante de cada línea sincronizada"
                  checked={preferences.lyricsShowTimestamps}
                  onToggle={() =>
                    onUpdatePreferences({ lyricsShowTimestamps: !preferences.lyricsShowTimestamps })
                  }
                  onLabel="Visibles"
                  offLabel="Ocultas"
                />
              </div>
            </div>
          )}

          {activeSection === 'appearance' && (
            <div className="rounded-2xl border border-white/10 bg-black/25 backdrop-blur-md overflow-hidden">
              <div className="px-6 py-4 border-b border-white/10 bg-white/[0.03]">
                <h3 className="font-display text-base font-bold text-white">{t.appearanceTitle}</h3>
                <p className="text-xs text-white/60 mt-0.5">{t.appearanceSubtitle}</p>
              </div>
              <div className="p-6 flex flex-col divide-y divide-white/8">
                <div className="pb-5 flex flex-col gap-3">
                  <div className="flex items-start gap-3">
                    <span className="h-9 w-9 rounded-lg border border-white/12 bg-white/[0.06] flex items-center justify-center text-[#C084FC] shrink-0">
                      <Palette className="h-4 w-4" aria-hidden="true" />
                    </span>
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-white">{t.accentColorTitle}</p>
                      <p className="text-xs text-white/60 mt-0.5">{t.accentColorSubtitle}</p>
                    </div>
                  </div>

                  <div
                    className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 pt-1"
                    role="radiogroup"
                    aria-label={t.accentColorTitle}
                  >
                    {ACCENT_THEMES.map((theme) => {
                      const active = preferences.accentTheme === theme.id;
                      const isGlass = Boolean(theme.isGlass);
                      return (
                        <button
                          key={theme.id}
                          type="button"
                          role="radio"
                          aria-checked={active}
                          onClick={() => onUpdatePreferences({ accentTheme: theme.id })}
                          className={`relative rounded-xl border p-3 flex items-center gap-2.5 text-left transition-colors ${
                            active
                              ? 'border-white/50 bg-white/[0.14] text-white'
                              : isGlass
                                ? 'border-white/20 bg-white/[0.06] hover:bg-white/[0.11] text-white/90'
                                : 'border-white/10 bg-white/[0.04] hover:bg-white/[0.08] text-white/80'
                          }`}
                        >
                          <span
                            className={`h-7 w-7 rounded-full shrink-0 flex items-center justify-center ${
                              isGlass
                                ? 'border border-white/55 shadow-[inset_0_1px_2px_rgba(255,255,255,0.65)]'
                                : 'border border-white/25'
                            }`}
                            style={{
                              background: isGlass
                                ? 'linear-gradient(135deg, rgba(255,255,255,0.48) 0%, rgba(56,189,248,0.45) 45%, rgba(168,85,247,0.52) 100%)'
                                : `linear-gradient(135deg, ${theme.swatchSecondary} 0%, ${theme.swatch} 100%)`,
                            }}
                          >
                            {active ? (
                              <Check className="h-3.5 w-3.5 text-white stroke-[3]" aria-hidden="true" />
                            ) : isGlass ? (
                              <Sparkles className="h-3.5 w-3.5 text-white/90" aria-hidden="true" />
                            ) : null}
                          </span>
                          <div className="min-w-0">
                            <p className="text-xs font-semibold truncate">{theme.name}</p>
                            {theme.isPrimary && (
                              <p className="text-[10px] text-white/60 truncate">{t.primaryTheme}</p>
                            )}
                            {isGlass && (
                              <p className="text-[10px] text-white/60 truncate">
                                {preferences.language === 'en' ? 'Dynamic' : 'Dinámico'}
                              </p>
                            )}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <SettingToggleRow
                  icon={Sparkles}
                  title="Fondo adaptativo por carátula"
                  description="Adapta los degradados de Letras y Ajustes según el color dominante de la portada"
                  checked={preferences.lyricsAdaptiveColor}
                  onToggle={() =>
                    onUpdatePreferences({ lyricsAdaptiveColor: !preferences.lyricsAdaptiveColor })
                  }
                  onLabel="Activo"
                  offLabel="Desactivado"
                />

                {isAdmin && (
                  <div className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                      <p className="text-sm font-medium text-white">Ambiente estacional (Admin)</p>
                      <p className="text-xs text-white/60">
                        Detalle sutil del fondo superior según la época del año
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-1 rounded-xl border border-white/10 bg-black/30 p-1">
                      {(
                        [
                          { id: 'auto', label: 'Auto' },
                          { id: 'summer', label: 'Verano' },
                          { id: 'autumn', label: 'Otoño' },
                          { id: 'winter', label: 'Invierno' },
                          { id: 'off', label: 'No' },
                        ] as Array<{ id: SeasonTheme; label: string }>
                      ).map((opt) => {
                        const currentSeasonPref: SeasonTheme = preferences.seasonOverride ?? 'auto';
                        const active = currentSeasonPref === opt.id;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => onUpdatePreferences({ seasonOverride: opt.id })}
                            className={`px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                              active
                                ? 'bg-[#9333EA] text-white'
                                : 'text-white/65 hover:text-white'
                            }`}
                          >
                            {opt.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                <SettingToggleRow
                  icon={BarChart2}
                  title="Mostrar visualizador de espectro"
                  description="Muestra las barras de frecuencia en tiempo real en la vista de Biblioteca"
                  checked={preferences.showSpectrumVisualizer}
                  onToggle={() =>
                    onUpdatePreferences({ showSpectrumVisualizer: !preferences.showSpectrumVisualizer })
                  }
                  onLabel="Visible"
                  offLabel="Oculto"
                />

                <SettingToggleRow
                  icon={PanelLeft}
                  title="Barra lateral expandida en escritorio"
                  description="Mantiene visibles las etiquetas de Inicio, Explorar, Listas y Ajustes"
                  checked={expandedSidebar}
                  onToggle={onToggleExpandedSidebar}
                  onLabel="Expandida"
                  offLabel="Compacta"
                />

                <SettingToggleRow
                  icon={RefreshCw}
                  title="Reducir animaciones y desplazamientos suaves"
                  description="Desactiva desplazamientos suaves y zoom sutil de carátulas"
                  checked={preferences.reducedMotion}
                  onToggle={() =>
                    onUpdatePreferences({ reducedMotion: !preferences.reducedMotion })
                  }
                  onLabel="Reducidas"
                  offLabel="Completas"
                />
              </div>
            </div>
          )}

          {activeSection === 'scrobbler' && (
            <div className="rounded-2xl border border-white/10 bg-black/25 backdrop-blur-md overflow-hidden">
              <div className="px-6 py-4 border-b border-white/10 bg-white/[0.03] flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="font-display text-base font-bold text-white">
                    Estadísticas y tiempo de escucha
                  </h3>
                  <p className="text-xs text-white/60 mt-0.5">
                    {listeningCount} sesiones registradas en tu historial
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate({ type: 'stats' })}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-white/15 bg-white/10 hover:bg-white/15 text-xs font-medium text-white transition-colors"
                >
                  <BarChart2 className="h-3.5 w-3.5 text-[#C084FC]" aria-hidden="true" />
                  <span>Abrir estadísticas</span>
                </button>
              </div>
              <div className="p-6 flex flex-col divide-y divide-white/8">
                <SettingToggleRow
                  icon={Heart}
                  title="Registrar tiempo real de escucha"
                  description="Cuenta los segundos reproducidos para tus artistas, canciones y horas más activas"
                  checked={preferences.trackListeningStats}
                  onToggle={() =>
                    onUpdatePreferences({ trackListeningStats: !preferences.trackListeningStats })
                  }
                  onLabel="Registrando"
                  offLabel="Pausado"
                />

                <div className="pt-4 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="text-sm font-medium text-white">Reiniciar historial local</p>
                    <p className="text-xs text-white/60">
                      Borra los registros guardados localmente en este dispositivo
                    </p>
                  </div>
                  {confirmClearStats ? (
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          onClearListeningHistory();
                          setConfirmClearStats(false);
                          showToast('Historial de escucha local eliminado.');
                        }}
                        className="px-3 py-1.5 rounded-lg bg-[#EF4444] hover:bg-[#DC2626] text-xs font-semibold text-white transition-colors"
                      >
                        Confirmar borrado
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmClearStats(false)}
                        className="px-3 py-1.5 rounded-lg border border-white/15 text-xs text-white/80 hover:bg-white/10"
                      >
                        Cancelar
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmClearStats(true)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-white/15 bg-white/5 hover:bg-white/10 text-xs font-medium text-white/85 transition-colors"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Borrar historial</span>
                    </button>
                  )}
                </div>
              </div>
            </div>
          )}

          {activeSection === 'sources' && (
            <div className="rounded-2xl border border-white/10 bg-black/25 backdrop-blur-md overflow-hidden">
              <div className="px-4 sm:px-6 py-4 border-b border-white/10 bg-white/[0.03]">
                <h3 className="font-display text-base font-bold text-white">Fuentes y clientes</h3>
                <p className="text-xs text-white/60 mt-0.5">
                  Proveedores externos compatibles a los que se conecta MeloDix como cliente abierto
                </p>
              </div>
              <div className="p-4 sm:p-6 flex flex-col gap-5">
                <div className="rounded-xl border border-[#C084FC]/30 bg-[#9333EA]/12 p-4 text-xs text-white/85 leading-relaxed">
                  <p className="font-semibold text-[#E9D5FF]">
                    Cliente abierto e independiente compatible con YouTube Music
                  </p>
                  <p className="mt-1 text-white/75">
                    MeloDix funciona únicamente como un cliente reproductor de código abierto (GNU GPL-3.0). No aloja música ni está afiliado oficialmente con YouTube Music ni Google; consulta el catálogo público bajo demanda y combina la reproducción con JioSaavn HD, Audius y letras de LRCLIB.
                  </p>
                </div>

                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <p className="text-sm font-medium text-white">Proveedor predeterminado en Explorar</p>
                    <p className="text-xs text-white/60 mt-0.5">
                      Fuente prioritaria al buscar canciones y artistas
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-1 rounded-xl border border-white/10 bg-black/30 p-1">
                    {(
                      [
                        { id: 'all', label: 'Todas' },
                        { id: 'ytmusic', label: 'YouTube Music (Cliente)' },
                        { id: 'audius', label: 'Audius' },
                      ] as Array<{ id: PreferredSource; label: string }>
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => {
                          onUpdatePreferences({ preferredSource: opt.id });
                          showToast(`Fuente por defecto: ${opt.label}`);
                        }}
                        className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                          preferences.preferredSource === opt.id
                            ? 'bg-[#9333EA] text-white'
                            : 'text-white/65 hover:text-white'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  {[
                    {
                      name: 'Cliente YouTube Music',
                      desc: 'Acceso como cliente abierto a catálogo, perfiles de artista y álbumes completos',
                      status: 'Cliente activo',
                    },
                    {
                      name: 'JioSaavn AAC 320',
                      desc: 'Enriquecimiento automático de flujo de audio directo HD',
                      status: 'Activo',
                    },
                    {
                      name: 'Audius Streaming',
                      desc: 'Música independiente y electrónica descentralizada',
                      status: 'Activo',
                    },
                    {
                      name: 'LRCLIB Lyrics',
                      desc: 'Letras sincronizadas en formato LRC y texto plano',
                      status: 'Activo',
                    },
                  ].map((src) => (
                    <div
                      key={src.name}
                      className="rounded-xl border border-white/10 bg-white/[0.03] p-3.5 flex items-start justify-between gap-2"
                    >
                      <div>
                        <p className="font-semibold text-white">{src.name}</p>
                        <p className="text-white/60 mt-1 leading-relaxed">{src.desc}</p>
                      </div>
                      <span className="px-2 py-0.5 rounded-full bg-[#9333EA]/25 text-[#E9D5FF] font-mono text-[10px] shrink-0">
                        {src.status}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {activeSection === 'about' && (
            <div className="rounded-2xl border border-white/10 bg-black/25 backdrop-blur-md overflow-hidden">
              <div className="px-6 py-4 border-b border-white/10 bg-white/[0.03]">
                <h3 className="font-display text-base font-bold text-white">{t.aboutTitle}</h3>
                <p className="text-xs text-white/60 mt-0.5">{t.aboutSubtitle}</p>
              </div>

              <div className="p-6 flex flex-col gap-6">
                {/* Header row inspired directly by Screenshot 2 */}
                <div className="flex flex-wrap items-center justify-between gap-4">
                  <div className="flex items-center gap-3.5">
                    <img
                      src="/pwa-512x512.png"
                      alt="Emblema de MeloDix"
                      className="h-12 w-12 rounded-xl object-cover border border-white/15 shrink-0"
                    />
                    <div>
                      <p className="font-display text-base font-bold text-white">
                        MeloDix Web &amp; PWA
                      </p>
                      <p className="text-xs text-white/65 mt-0.5">
                        {t.aboutVersionLine(appVersion)}
                      </p>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={onOpenFullLicense}
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-xl border border-white/15 bg-white/8 hover:bg-white/15 text-xs font-semibold text-white transition-colors"
                  >
                    <BookOpen className="h-3.5 w-3.5 text-[#C084FC]" aria-hidden="true" />
                    <span>{t.viewLicense}</span>
                  </button>
                </div>

                <p className="text-xs text-white/70 leading-relaxed">
                  <strong>MeloDix</strong> es software libre copyleft publicado bajo la licencia{' '}
                  <span className="text-white font-medium">GNU General Public License v3.0</span>.
                  Garantiza las cuatro libertades fundamentales: usar, estudiar, compartir y mejorar el código fuente.
                </p>

                {/* Project Links Row styled like Screenshot 2 */}
                <div className="flex flex-col gap-2.5">
                  <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-white/50">
                    Proyecto
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    <a
                      href="https://github.com/josemanueldob-bit/MeloDix0.1"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl border border-white/10 bg-white/[0.04] hover:bg-white/[0.09] text-xs font-medium text-white transition-colors"
                    >
                      <Globe className="h-3.5 w-3.5 text-[#C084FC]" aria-hidden="true" />
                      <span>Código fuente</span>
                      <ExternalLink className="h-3 w-3 ml-auto text-white/45" aria-hidden="true" />
                    </a>
                    <a
                      href="https://www.gnu.org/licenses/gpl-3.0.html"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl border border-white/10 bg-white/[0.04] hover:bg-white/[0.09] text-xs font-medium text-white transition-colors"
                    >
                      <Scale className="h-3.5 w-3.5 text-[#C084FC]" aria-hidden="true" />
                      <span>Texto GNU GPL-3.0</span>
                      <ExternalLink className="h-3 w-3 ml-auto text-white/45" aria-hidden="true" />
                    </a>
                    <button
                      type="button"
                      onClick={onOpenFullLicense}
                      className="flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl border border-white/10 bg-white/[0.04] hover:bg-white/[0.09] text-xs font-medium text-white transition-colors text-left"
                    >
                      <BookOpen className="h-3.5 w-3.5 text-[#C084FC]" aria-hidden="true" />
                      <span>Licencia local</span>
                    </button>
                  </div>
                </div>

                {/* Four Freedoms Grid */}
                <div className="flex flex-col gap-2.5">
                  <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-white/50">
                    Cuatro libertades GPL-3.0
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                    <div className="rounded-xl border border-white/10 bg-black/25 p-3.5">
                      <p className="font-semibold text-[#C084FC]">01. Uso sin restricciones</p>
                      <p className="text-white/65 mt-1 leading-relaxed">
                        Ejecuta MeloDix libremente para escucha personal, educativa o comunitaria.
                      </p>
                    </div>
                    <div className="rounded-xl border border-white/10 bg-black/25 p-3.5">
                      <p className="font-semibold text-[#C084FC]">02. Código fuente auditable</p>
                      <p className="text-white/65 mt-1 leading-relaxed">
                        Estudia el motor Web Audio, las reglas de Firestore o adapta la interfaz.
                      </p>
                    </div>
                    <div className="rounded-xl border border-white/10 bg-black/25 p-3.5">
                      <p className="font-semibold text-[#C084FC]">03. Libre redistribución</p>
                      <p className="text-white/65 mt-1 leading-relaxed">
                        Comparte copias exactas o versiones mejoradas con la comunidad.
                      </p>
                    </div>
                    <div className="rounded-xl border border-white/10 bg-black/25 p-3.5">
                      <p className="font-semibold text-[#C084FC]">04. Copyleft recíproco</p>
                      <p className="text-white/65 mt-1 leading-relaxed">
                        Cualquier obra derivada debe mantenerse bajo licencia GPL-3.0-or-later.
                      </p>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}

function AudioStabilitySettingsPanel({ showToast }: { showToast: (msg: string) => void }) {
  const [qualityPref, setQualityPref] = useState<AudioQualityPref>(() => loadAudioQualityPref());
  const [cacheStats, setCacheStats] = useState(() => getTempCacheStats());
  const [autoCacheFavs, setAutoCacheFavs] = useState(() => loadAutoCacheFavoritesWifi());
  const [clearing, setClearing] = useState(false);

  useEffect(() => {
    setCacheStats(getTempCacheStats());
    return subscribeTempAudioCache(() => {
      setCacheStats(getTempCacheStats());
      setAutoCacheFavs(loadAutoCacheFavoritesWifi());
    });
  }, []);

  const netInfo = getNetworkQualityInfo(qualityPref);
  const mbText = (cacheStats.bytes / (1024 * 1024)).toFixed(1).replace('.', ',');

  const handleSelectQuality = (next: AudioQualityPref) => {
    setQualityPref(next);
    saveAudioQualityPref(next);
    const label =
      next === 'auto'
        ? 'Calidad adaptativa activada (alta en Wi-Fi, ligera en datos).'
        : next === 'high'
          ? 'Calidad fijada en alta (320 kbps).'
          : 'Modo ahorro de datos activado (160 kbps).';
    showToast(label);
  };

  const handleToggleAutoCacheFavs = () => {
    const next = !autoCacheFavs;
    setAutoCacheFavs(next);
    saveAutoCacheFavoritesWifi(next);
    showToast(
      next
        ? 'Tus favoritas se guardarán automáticamente en caché al estar en Wi-Fi.'
        : 'Caché automática de favoritas en Wi-Fi desactivada.',
    );
  };

  const handleClearTempCache = async () => {
    setClearing(true);
    try {
      await clearTempAudioCache();
      setCacheStats(getTempCacheStats());
      showToast('Caché temporal anti-cortes vaciada.');
    } finally {
      setClearing(false);
    }
  };

  return (
    <div className="pt-4 border-t border-white/10 flex flex-col gap-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-start gap-3 min-w-0">
          <div className="h-9 w-9 shrink-0 rounded-xl bg-white/5 border border-white/10 flex items-center justify-center text-[#C084FC]">
            <Wifi className="h-4 w-4" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <p className="text-sm font-medium text-white">Calidad adaptativa (Wi-Fi / datos)</p>
            <p className="text-xs text-white/60 mt-0.5">{netInfo.label}</p>
          </div>
        </div>

        <div className="inline-flex items-center gap-1 rounded-lg border border-white/12 bg-black/30 p-0.5 shrink-0">
          {(
            [
              { id: 'auto', label: 'Auto' },
              { id: 'high', label: 'Alta' },
              { id: 'data', label: 'Ligera' },
            ] as const
          ).map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => handleSelectQuality(opt.id)}
              aria-pressed={qualityPref === opt.id}
              className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap ${
                qualityPref === opt.id
                  ? 'bg-[#9333EA] text-white'
                  : 'text-white/70 hover:text-white hover:bg-white/10'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      <div className="flex items-center justify-between gap-3">
        <div className="flex items-start gap-3 min-w-0">
          <div className="h-9 w-9 shrink-0 rounded-xl bg-white/5 border border-white/10 flex items-center justify-center text-[#C084FC]">
            <HardDrive className="h-4 w-4" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <p className="text-sm font-medium text-white">Guardar favoritas automáticamente en Wi-Fi</p>
            <p className="text-xs text-white/60 mt-0.5">
              Deja listas hasta {MAX_PINNED_FAV_TRACKS} favoritas en segundo plano para que suenen al instante al bloquear el móvil (sin usar datos móviles).
            </p>
          </div>
        </div>

        <button
          type="button"
          role="switch"
          aria-checked={autoCacheFavs}
          aria-label="Guardar favoritas automáticamente en Wi-Fi"
          onClick={handleToggleAutoCacheFavs}
          className={`relative h-6 w-11 shrink-0 rounded-full border transition-colors ${
            autoCacheFavs
              ? 'bg-[#9333EA] border-[#A855F7]'
              : 'bg-white/10 border-white/15'
          }`}
        >
          <span
            className={`block h-4 w-4 rounded-full bg-white shadow transition-transform ${
              autoCacheFavs ? 'translate-x-5.5' : 'translate-x-1'
            }`}
          />
        </button>
      </div>

      <div className="flex items-center justify-between gap-3">
        <div className="flex items-start gap-3 min-w-0">
          <div className="h-9 w-9 shrink-0 rounded-xl bg-white/5 border border-white/10 flex items-center justify-center text-[#C084FC]">
            <HardDrive className="h-4 w-4" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <p className="text-sm font-medium text-white">Caché inteligente para segundo plano</p>
            <p className="text-xs text-white/60 mt-0.5">
              {cacheStats.count > 0
                ? `${cacheStats.queueCount} en cola · ${cacheStats.pinnedCount} favoritas · ${mbText} MB (máx. ${MAX_QUEUE_TEMP_TRACKS} cola / ${MAX_PINNED_FAV_TRACKS} fav.)`
                : 'Precarga automáticamente las próximas 3 canciones de la cola en Wi-Fi para evitar cortes o saltos'}
            </p>
          </div>
        </div>

        {cacheStats.count > 0 && (
          <button
            type="button"
            disabled={clearing}
            onClick={() => void handleClearTempCache()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-white/15 bg-white/5 hover:bg-white/10 text-xs font-medium text-white/85 transition-colors disabled:opacity-50 shrink-0"
          >
            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Limpiar</span>
          </button>
        )}
      </div>
    </div>
  );
}

