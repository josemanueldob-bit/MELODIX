/*
 * SPDX-License-Identifier: GPL-3.0-or-later
 * Copyright (C) 2026 Colaboradores de MeloDix
 */

import {
  lazy,
  memo,
  startTransition,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import {
  ArrowLeft,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock3,
  Download,
  ExternalLink,
  Flame,
  Heart,
  ListMusic,
  ListPlus,
  Loader2,
  Menu,
  MessageCircle,
  Pause,
  Pencil,
  Play,
  Plus,
  Search,
  Shuffle,
  Tv,
  User as UserIcon,
  WifiOff,
  X,
} from 'lucide-react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { SonataAudioEngine } from './audio/engine';
import { DEFAULT_PLAYLISTS } from './data/catalog';
import { DesktopStartupSplash } from './components/DesktopStartupSplash';
import { HomeView, type HomeFeedData } from './components/HomeView';
import { SeasonalBackdrop } from './components/SeasonalBackdrop';
import {
  AddToPlaylistModal,
  ExitAppModal,
  LicenseModal,
  NewPlaylistModal,
} from './components/Modals';
import { EditPlaylistModal, type PlaylistCoverChoice } from './components/EditPlaylistModal';
import { OfflineIndicator, QuickWebInstallModal } from './components/PWAInstallButton';
import { Sidebar } from './components/Sidebar';
import {
  SearchSuggestionsDropdown,
  useSearchSuggestions,
  type SearchSuggestionItem,
} from './components/SearchSuggestionsDropdown';
import { SpectrumVisualizer } from './components/SpectrumVisualizer';
import { TrackList } from './components/TrackList';
import { TransportBar } from './components/TransportBar';
import type { GlobalSleepTimerMode } from './components/SleepTimerModal';

const AboutView = lazy(() => import('./components/AboutView').then((m) => ({ default: m.AboutView })));
const AlbumView = lazy(() => import('./components/AlbumView').then((m) => ({ default: m.AlbumView })));
const AppUpdateModal = lazy(() => import('./components/AppUpdateModal').then((m) => ({ default: m.AppUpdateModal })));
const ArtistView = lazy(() => import('./components/ArtistView').then((m) => ({ default: m.ArtistView })));
const AuthModal = lazy(() => import('./components/AuthModal').then((m) => ({ default: m.AuthModal })));
const DownloadsPortalView = lazy(() => import('./components/DownloadsPortalView').then((m) => ({ default: m.DownloadsPortalView })));
const EqualizerPanel = lazy(() => import('./components/EqualizerPanel').then((m) => ({ default: m.EqualizerPanel })));
const ExploreView = lazy(() => import('./components/ExploreView').then((m) => ({ default: m.ExploreView })));
const loadLyricsView = () => import('./components/LyricsView');
const LyricsView = lazy(() => loadLyricsView().then((m) => ({ default: m.LyricsView })));
const OfflineDownloadsView = lazy(() => import('./components/OfflineDownloadsView').then((m) => ({ default: m.OfflineDownloadsView })));
const SettingsView = lazy(() => import('./components/SettingsView').then((m) => ({ default: m.SettingsView })));
const ShareCardModal = lazy(() => import('./components/ShareCardModal').then((m) => ({ default: m.ShareCardModal })));
const SharedLinkBanner = lazy(() => import('./components/SharedLinkBanner').then((m) => ({ default: m.SharedLinkBanner })));
const SleepTimerModal = lazy(() => import('./components/SleepTimerModal').then((m) => ({ default: m.SleepTimerModal })));
const SourceSwitcherModal = lazy(() => import('./components/SourceSwitcherModal').then((m) => ({ default: m.SourceSwitcherModal })));
import type { MusicSourceOption } from './components/SourceSwitcherModal';
const loadStatsView = () => import('./components/StatsView');
const StatsView = lazy(() => loadStatsView().then((m) => ({ default: m.StatsView })));
const TogetherView = lazy(() => import('./components/TogetherView').then((m) => ({ default: m.TogetherView })));
const loadWrappedView = () => import('./components/WrappedView');
const WrappedView = lazy(() => loadWrappedView().then((m) => ({ default: m.WrappedView })));
const TvModeView = lazy(() => import('./components/TvModeView').then((m) => ({ default: m.TvModeView })));
const TvPairMobileModal = lazy(() =>
  import('./components/TvPairMobileModal').then((m) => ({ default: m.TvPairMobileModal })),
);
import { MobileSheetController } from './utils/mobileSheetController';
import type { FriendInviteBannerState } from './components/SharedLinkBanner';
import {
  PENDING_FRIEND_INVITE_KEY,
  buildPlaylistWhatsAppText,
  buildTrackWhatsAppText,
  normalizeFriendCodeParam,
  openWhatsAppShare,
  parseSharedPlaylistParams,
  type SharedPlaylistPayload,
} from './utils/shareLinks';
import {
  buildDirectStreamResolveUrl,
  isHiddenDocument,
  mergeResolvedStreamPatch,
  registerBatchYtPrewarmer,
  requestBatchYtPrewarm,
  stripUnplayableSignedYtUrl,
  type ResolvedStreamPayload,
} from './utils/streamResolve';
import {
  applyTrackDirectoryIds,
  extractPermanentIdsFromResolved,
  getCachedTrackDirectoryIds,
  lookupTrackDirectoryIds,
  saveTrackDirectoryIds,
} from './services/trackDirectory';
import {
  FIREBASE_DATABASE_ID,
  FIREBASE_PROJECT_ID,
  auth,
  isAdminUser,
  logoutAccount,
} from './services/firebase';
import {
  ensureAndLoadUserCloudData,
  loadFullDailyPlayLogs,
  lookupUserForFriend,
  publishFriendIdentity,
  sendFriendRequest,
  subscribeIncomingFriendRequests,
  subscribeIncomingInvites,
  getTogetherServerNowMs,
  subscribeRoomLive,
  syncFollowedArtistDelete,
  syncFollowedArtistUpsert,
  syncDailyListeningEvents,
  syncPlaylistDelete,
  syncPlaylistUpsert,
  syncSavedTrack,
  syncUserPreferences,
  updateRoomPlaybackState,
} from './services/lazyCloud';
import {
  detectBrowserAudioOutputs,
  getNativeConnectedAudioOutputs,
  hasNativeAudioOutputDetection,
  registerNativeMediaHandler,
  subscribeNativeAudioOutputs,
  syncNativeMediaSession,
  warmupNativeAudioEngine,
  type ConnectedAudioOutput,
} from './services/nativeMedia';
import {
  applyDiscordRpcConfig,
  clearDiscordPresence,
  loadDiscordRpcConfig,
  saveDiscordRpcConfig,
  syncDiscordPresence,
  type DiscordRpcConfig,
} from './services/discordRpc';
import {
  DEFAULT_AUDIO_PRO_CONFIG,
  loadAudioProConfig,
  matchAutoEqProfileByDeviceName,
  saveAudioProConfig,
  type AudioDeviceProfile,
  type AudioProConfig,
  type AutoEqProfile,
  type Eq10Gains,
} from './services/audioProPrefs';
import {
  downloadAlbumOffline,
  formatBytes,
  getOfflineStorageSummary,
  getOfflineTrackIds,
  getOfflineTrackPlayback,
  getOfflineTracksList,
  getWifiSyncPlaylistIds,
  hasOfflineTrack,
  removeOfflineTrack,
  setActiveOfflineTrackId,
  subscribeOfflineCache,
  type OfflineAlbumProgress,
} from './services/offlineCache';
import {
  AUTO_CACHE_FAVS_EVENT,
  MAX_PINNED_FAV_TRACKS,
  cacheTempAudioTrack,
  getTempCachedAudioUrlSync,
  hasTempCachedTrack,
  loadAutoCacheFavoritesWifi,
  setActiveTempTrackId,
  warmTempCacheBlobsFromDisk,
} from './services/tempAudioCache';
import {
  getBufferPressureLevel,
  getNetworkConnection,
  getNetworkQualityInfo,
  isWifiForAutoCache,
  pickStreamUrlForQuality,
  shouldAllowTempPreload,
  stepDownStreamBitrate,
} from './utils/streamHealth';
import {
  isCapacitorNative,
  isDesktopPointerDevice,
  isElectronDesktop,
  isSmartTvDevice,
  quitDesktopApp,
} from './services/platform';
import {
  RESOLVED_CACHE_STORAGE_KEY,
  loadInitialResolvedCache,
  serializeResolvedCache,
} from './utils/resolvedTrackCache';
import type {
  AppPreferences,
  ArtistAlbum,
  ArtistSummary,
  DiscoveryMoodId,
  EqPresetId,
  FollowedArtist,
  FollowedReleaseItem,
  FriendRequestRecord,
  ListeningEvent,
  NavView,
  PersistedLibraryState,
  Playlist,
  QueueVarietyMode,
  RepeatMode,
  TogetherInviteRecord,
  TogetherQueueItem,
  TogetherRoomRecord,
  Top100CountryCode,
  Track,
} from './types/music';
import {
  isTrackDisliked,
  loadDiscoveryFeedback,
  recordTrackSkipInState,
  saveDiscoveryFeedback,
  toggleDislikeTrackInState,
  type DiscoveryFeedbackState,
} from './utils/discoveryFeedback';
import { applyQueueVarietyMode } from './utils/recommendations';
import { toggleFollowedArtistInList } from './utils/followedArtists';
import { normalizeMusicGenre, sanitizeFormatLabel } from './utils/genre';
import { toLocalDateKey } from './utils/listeningStats';
import {
  addTrackToPlaylist,
  clampEqGain,
  createPlaylistRecord,
  formatDuration,
  getFilteredTracks,
  getPresetGains,
  removeTrackFromPlaylist,
  reorderTrackInPlaylist,
  resolveNextTrackIndex,
  sanitizeCachedStreamTrack,
  sanitizePersistedState,
  toggleFavoriteId,
  updatePlaylistDetails,
} from './utils/playerLogic';
import {
  clearLocalPlaylistCover,
  getPlaylistMosaicCovers,
  loadAllLocalPlaylistCovers,
  setLocalPlaylistCover,
} from './utils/playlistCovers';
import {
  buildMostPlayedPlaylist,
  buildRecentlyAddedPlaylist,
  loadTrackAddedAtMap,
  recordTrackAddedTimestamps,
  type SmartPlaylistId,
} from './utils/smartPlaylists';
import {
  applyAccentTheme,
  applyGlassPalette,
  DEFAULT_ACCENT_THEME,
  isValidAccentTheme,
} from './utils/accentTheme';
import { useVisibilityPause } from './hooks/useVisibilityPause';
import {
  DEFAULT_GLASS_PALETTE,
  extractAdaptivePalette,
  extractDominantColor,
  type AdaptivePalette,
} from './utils/coverColor';
import { prefetchLyricsForTrack } from './utils/lyrics';
import { setPlaybackTimeSec, usePlaybackTimeSec } from './utils/playbackClock';
import {
  DEFAULT_LANGUAGE,
  getTranslations,
  isValidLanguage,
} from './utils/i18n';
import {
  isValidSeasonTheme,
  resolveEffectiveSeason,
} from './utils/season';
import { triggerHaptic } from './utils/haptics';

const STORAGE_KEY = 'melodix_state_v1';
const LEGACY_STORAGE_KEY = 'sonata_libre_state_v1';
const RESOLVED_CACHE_MAX_ENTRIES = 500;
const PREFS_KEY = 'melodix_prefs_v1';
const LISTENING_STORAGE_KEY = 'melodix_listening_v1';
const HOME_FEED_CACHE_KEY = 'melodix:homeFeedCache:v2';
const LAST_TRACK_STORAGE_KEY = 'melodix_last_track_v1';
const FALLBACK_ART = '/pwa-512x512.png';

const PlaybackTimeReadout = memo(function PlaybackTimeReadout({
  durationSec,
}: {
  durationSec: number;
}) {
  const sec = usePlaybackTimeSec('whole');
  return (
    <span className="hidden sm:inline font-mono text-xs tabular-nums text-[#A79EC4]">
      {formatDuration(sec)} / {formatDuration(durationSec)}
    </span>
  );
});

const LiveSpectrumVisualizer = memo(function LiveSpectrumVisualizer({
  engine,
  isPlaying,
  muted,
  volume,
  bpm,
  trackId,
  genre,
}: {
  engine: SonataAudioEngine | null;
  isPlaying: boolean;
  muted: boolean;
  volume: number;
  bpm?: number;
  trackId: string;
  genre: string;
}) {
  const sec = usePlaybackTimeSec('whole');
  return (
    <SpectrumVisualizer
      engine={engine}
      isPlaying={isPlaying}
      muted={muted}
      volume={volume}
      bpm={bpm}
      currentTimeSec={sec}
      trackId={trackId}
      genre={genre}
    />
  );
});

function loadInitialLastPlayedTrack(): Track | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(LAST_TRACK_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<Track> | null;
    if (
      !parsed ||
      typeof parsed !== 'object' ||
      typeof parsed.id !== 'string' ||
      !parsed.id ||
      typeof parsed.title !== 'string' ||
      !parsed.title ||
      typeof parsed.artist !== 'string' ||
      !parsed.artist
    ) {
      return null;
    }
    if (parsed.sourceType === 'local' || parsed.id.startsWith('trk-')) {
      return null;
    }
    const baseTrack: Track = {
      ...(parsed as Track),
      objectUrl: undefined,
    };
    return baseTrack.sourceType === 'stream' ? sanitizeCachedStreamTrack(baseTrack) : baseTrack;
  } catch {
    return null;
  }
}

function persistLastPlayedTrack(track: Track): void {
  if (typeof window === 'undefined') return;
  if (track.sourceType === 'local' || track.id.startsWith('trk-')) return;
  try {
    const cleaned = track.sourceType === 'stream' ? sanitizeCachedStreamTrack(track) : track;
    const storable: Track = {
      ...cleaned,
      objectUrl: undefined,
      // Signed stream URLs expire quickly; keep ytVideoId for instant cue and re-resolve fresh URL on Play
      ...(cleaned.sourceType === 'stream' && cleaned.ytVideoId
        ? { streamUrl: undefined, streamUserAgent: undefined }
        : {}),
    };
    window.localStorage.setItem(LAST_TRACK_STORAGE_KEY, JSON.stringify(storable));
  } catch {
    // Ignore storage quota issues
  }
}

function loadCachedHomeFeed(): HomeFeedData | null {
  if (typeof window === 'undefined') return null;
  try {
    window.localStorage.removeItem('melodix:homeFeedCache:v1');
    const raw = window.localStorage.getItem(HOME_FEED_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<HomeFeedData> | null;
    if (!parsed || typeof parsed !== 'object') return null;
    const charts = Array.isArray(parsed.charts) ? parsed.charts : [];
    const moreForYou = Array.isArray(parsed.moreForYou) ? parsed.moreForYou : [];
    const mixes = Array.isArray(parsed.mixes) ? parsed.mixes : [];
    const audius = Array.isArray(parsed.audius) ? parsed.audius : [];
    const forgottenFavorites = Array.isArray(parsed.forgottenFavorites)
      ? parsed.forgottenFavorites
      : [];
    const featured = parsed.featured ?? null;
    if (!featured && charts.length === 0 && moreForYou.length === 0 && audius.length === 0) {
      return null;
    }
    return {
      featured,
      moreForYou,
      mixes,
      forgottenFavorites,
      charts,
      audius,
    };
  } catch {
    return null;
  }
}

const DEFAULT_PERSISTED: PersistedLibraryState = {
  favoriteIds: [],
  playlists: DEFAULT_PLAYLISTS,
  volume: 0.8,
  eqPreset: 'flat',
  eqGains: [0, 0, 0, 0, 0],
  savedStreamTracks: [],
  followedArtists: [],
};

function loadInitialState(): PersistedLibraryState {
  if (typeof window === 'undefined') return DEFAULT_PERSISTED;
  try {
    const raw =
      window.localStorage.getItem(STORAGE_KEY) ?? window.localStorage.getItem(LEGACY_STORAGE_KEY);
    if (!raw) return DEFAULT_PERSISTED;
    const sanitized = sanitizePersistedState(JSON.parse(raw), DEFAULT_PERSISTED);
    return {
      ...sanitized,
      favoriteIds: sanitized.favoriteIds.filter((id) => !id.startsWith('trk-')),
      playlists: sanitized.playlists.map((pl) => ({
        ...pl,
        trackIds: pl.trackIds.filter((id) => !id.startsWith('trk-')),
      })),
    };
  } catch {
    return DEFAULT_PERSISTED;
  }
}

const LYRICS_DEFAULTS_V14_KEY = 'melodix_lyrics_defaults_v14';

const DEFAULT_PREFERENCES: AppPreferences = {
  autoOpenLyricsOnPlay: true,
  lyricsAdaptiveColor: true,
  lyricsAlign: 'left',
  lyricsFontSize: 'cinema',
  lyricsShowTimestamps: false,
  defaultStartupView: 'home',
  trackListeningStats: true,
  reducedMotion: false,
  preferredSource: 'all',
  showSpectrumVisualizer: true,
  crossfadeVisualGlow: true,
  compactCards: false,
  accentTheme: DEFAULT_ACCENT_THEME,
  language: DEFAULT_LANGUAGE,
  seasonOverride: 'auto',
};

function loadInitialPreferences(): AppPreferences {
  if (typeof window === 'undefined') return DEFAULT_PREFERENCES;
  try {
    const raw = window.localStorage.getItem(PREFS_KEY);
    if (!raw) return DEFAULT_PREFERENCES;
    const p = JSON.parse(raw) as Partial<AppPreferences>;
    const migratedV14 = window.localStorage.getItem(LYRICS_DEFAULTS_V14_KEY) === '1';
    if (!migratedV14) {
      window.localStorage.setItem(LYRICS_DEFAULTS_V14_KEY, '1');
    }
    return {
      autoOpenLyricsOnPlay:
        typeof p.autoOpenLyricsOnPlay === 'boolean'
          ? p.autoOpenLyricsOnPlay
          : DEFAULT_PREFERENCES.autoOpenLyricsOnPlay,
      lyricsAdaptiveColor:
        typeof p.lyricsAdaptiveColor === 'boolean'
          ? p.lyricsAdaptiveColor
          : DEFAULT_PREFERENCES.lyricsAdaptiveColor,
      lyricsAlign:
        migratedV14 && (p.lyricsAlign === 'left' || p.lyricsAlign === 'center' || p.lyricsAlign === 'right')
          ? p.lyricsAlign
          : DEFAULT_PREFERENCES.lyricsAlign,
      lyricsFontSize:
        migratedV14 && (p.lyricsFontSize === 'normal' || p.lyricsFontSize === 'large' || p.lyricsFontSize === 'cinema')
          ? p.lyricsFontSize
          : DEFAULT_PREFERENCES.lyricsFontSize,
      lyricsShowTimestamps:
        typeof p.lyricsShowTimestamps === 'boolean'
          ? p.lyricsShowTimestamps
          : DEFAULT_PREFERENCES.lyricsShowTimestamps,
      defaultStartupView:
        p.defaultStartupView === 'home' ||
        p.defaultStartupView === 'explore' ||
        p.defaultStartupView === 'library'
          ? p.defaultStartupView
          : DEFAULT_PREFERENCES.defaultStartupView,
      trackListeningStats:
        typeof p.trackListeningStats === 'boolean'
          ? p.trackListeningStats
          : DEFAULT_PREFERENCES.trackListeningStats,
      reducedMotion:
        typeof p.reducedMotion === 'boolean'
          ? p.reducedMotion
          : DEFAULT_PREFERENCES.reducedMotion,
      preferredSource:
        p.preferredSource === 'all' ||
        p.preferredSource === 'ytmusic' ||
        p.preferredSource === 'audius'
          ? p.preferredSource
          : DEFAULT_PREFERENCES.preferredSource,
      showSpectrumVisualizer:
        typeof p.showSpectrumVisualizer === 'boolean'
          ? p.showSpectrumVisualizer
          : DEFAULT_PREFERENCES.showSpectrumVisualizer,
      crossfadeVisualGlow:
        typeof p.crossfadeVisualGlow === 'boolean'
          ? p.crossfadeVisualGlow
          : DEFAULT_PREFERENCES.crossfadeVisualGlow,
      compactCards:
        typeof p.compactCards === 'boolean'
          ? p.compactCards
          : DEFAULT_PREFERENCES.compactCards,
      accentTheme: isValidAccentTheme(p.accentTheme)
        ? p.accentTheme
        : DEFAULT_PREFERENCES.accentTheme,
      language: isValidLanguage(p.language)
        ? p.language
        : DEFAULT_PREFERENCES.language,
      seasonOverride: isValidSeasonTheme(p.seasonOverride)
        ? p.seasonOverride
        : DEFAULT_PREFERENCES.seasonOverride,
    };
  } catch {
    return DEFAULT_PREFERENCES;
  }
}

function loadInitialListeningEvents(): ListeningEvent[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(LISTENING_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item): item is ListeningEvent => {
        if (!item || typeof item !== 'object') return false;
        const r = item as Record<string, unknown>;
        return (
          typeof r.id === 'string' &&
          typeof r.trackId === 'string' &&
          typeof r.title === 'string' &&
          typeof r.artist === 'string' &&
          typeof r.listenedSec === 'number' &&
          r.listenedSec > 0 &&
          typeof r.playedAtMs === 'number'
        );
      })
      .slice(0, 500);
  } catch {
    return [];
  }
}

export default function App() {
  const initialPersisted = useMemo(() => loadInitialState(), []);
  const initialPrefs = useMemo(() => loadInitialPreferences(), []);
  const [initialCachedFeed] = useState<HomeFeedData | null>(() => loadCachedHomeFeed());
  const [initialLastPlayedTrack] = useState<Track | null>(() => loadInitialLastPlayedTrack());
  const initialCueTrack = useMemo(() => {
    if (initialLastPlayedTrack) return initialLastPlayedTrack;
    if (!initialCachedFeed) return null;
    return (
      initialCachedFeed.featured ??
      initialCachedFeed.charts[0] ??
      initialCachedFeed.moreForYou[0] ??
      initialCachedFeed.mixes[0] ??
      null
    );
  }, [initialLastPlayedTrack, initialCachedFeed]);

  const [savedStreamTracks, setSavedStreamTracks] = useState<Track[]>(
    initialPersisted.savedStreamTracks ?? [],
  );
  const [followedArtists, setFollowedArtists] = useState<FollowedArtist[]>(
    initialPersisted.followedArtists ?? [],
  );
  const [followedArtistTracks, setFollowedArtistTracks] = useState<Track[]>([]);
  const followedFetchTriedRef = useRef<Set<string>>(new Set());
  const [streamSessionTracks, setStreamSessionTracks] = useState<Track[]>(() => {
    if (!initialCachedFeed) return [];
    return initialCachedFeed.charts.length > 0
      ? initialCachedFeed.charts
      : [
          ...(initialCachedFeed.featured ? [initialCachedFeed.featured] : []),
          ...initialCachedFeed.moreForYou,
          ...initialCachedFeed.mixes,
        ];
  });
  const [favoriteIds, setFavoriteIds] = useState<string[]>(initialPersisted.favoriteIds);
  const [playlists, setPlaylists] = useState<Playlist[]>(initialPersisted.playlists);
  const [volume, setVolume] = useState<number>(initialPersisted.volume);
  const [muted, setMuted] = useState(false);
  const [eqGains, setEqGains] = useState<[number, number, number, number, number]>(
    initialPersisted.eqGains,
  );
  const [eqPreset, setEqPreset] = useState<EqPresetId>(initialPersisted.eqPreset);
  const [preferences, setPreferences] = useState<AppPreferences>(initialPrefs);
  const autoOpenLyricsOnPlay = preferences.autoOpenLyricsOnPlay;
  const [discordRpcConfig, setDiscordRpcConfig] = useState<DiscordRpcConfig>(() =>
    loadDiscordRpcConfig(),
  );
  const [audioProConfig, setAudioProConfig] = useState<AudioProConfig>(() =>
    loadAudioProConfig(),
  );
  const [connectedAudioOutputs, setConnectedAudioOutputs] = useState<ConnectedAudioOutput[]>([]);
  const lastAutoAppliedOutputKeyRef = useRef<string>('');
  const [offlineSummary, setOfflineSummary] = useState<{ count: number; totalBytes: number }>(() =>
    getOfflineStorageSummary(),
  );
  const [offlineIds, setOfflineIds] = useState<Set<string>>(() => new Set(getOfflineTrackIds()));
  const [wifiSyncIdsKey, setWifiSyncIdsKey] = useState<string>(() =>
    getWifiSyncPlaylistIds().join('|'),
  );
  const [localPlaylistCovers, setLocalPlaylistCovers] = useState<Record<string, string>>(() =>
    loadAllLocalPlaylistCovers(),
  );
  const [editingPlaylistId, setEditingPlaylistId] = useState<string | null>(null);
  const [trackAddedAtMap, setTrackAddedAtMap] = useState<Record<string, number>>(() =>
    loadTrackAddedAtMap(),
  );
  const [libraryActionSheet, setLibraryActionSheet] = useState<{
    title: string;
    subtitle: string;
    coverUrl?: string;
    isFavorites?: boolean;
    playlistId?: string;
    tracks: Track[];
  } | null>(null);
  const [batchDownload, setBatchDownload] = useState<{
    title: string;
    progress: OfflineAlbumProgress;
  } | null>(null);
  const batchDownloadAbortRef = useRef<AbortController | null>(null);
  const libPressTimerRef = useRef<number | null>(null);
  const libPressStartRef = useRef<{ x: number; y: number } | null>(null);
  const suppressLibClickUntilRef = useRef<number>(0);
  useEffect(() => {
    const sync = () => {
      setOfflineSummary(getOfflineStorageSummary());
      setOfflineIds(new Set(getOfflineTrackIds()));
      setWifiSyncIdsKey(getWifiSyncPlaylistIds().join('|'));
    };
    sync();
    return subscribeOfflineCache(sync);
  }, []);
  useEffect(() => {
    return () => {
      if (libPressTimerRef.current !== null) {
        window.clearTimeout(libPressTimerRef.current);
        libPressTimerRef.current = null;
      }
    };
  }, []);
  const lastDiscordSyncRef = useRef<{
    enabled: boolean;
    trackId: string | null;
    isPlaying: boolean;
    durationSec: number;
    playbackRate: number;
    positionSec: number;
    syncedAtMs: number;
  } | null>(null);

  const handleUpdateAudioProConfig = useCallback((patch: Partial<AudioProConfig>) => {
    setAudioProConfig((prev) => {
      const next = saveAudioProConfig({ ...prev, ...patch });
      if (patch.eq10Gains !== undefined) {
        engineRef.current?.setEq10Gains(next.eq10Gains);
      }
      if (patch.crossfadeSec !== undefined) {
        engineRef.current?.setCrossfadeSec(next.crossfadeSec);
      }
      if (patch.normalizeVolume !== undefined) {
        engineRef.current?.setNormalizeVolume(next.normalizeVolume);
      }
      if (patch.dynamicProfile !== undefined) {
        engineRef.current?.setDynamicProfile(next.dynamicProfile);
      }
      if (patch.skipSilence !== undefined) {
        engineRef.current?.setSkipSilence(next.skipSilence);
      }
      if (patch.bassBoostDb !== undefined) {
        engineRef.current?.setBassBoostDb(next.bassBoostDb);
      }
      if (patch.vocalClarityDb !== undefined) {
        engineRef.current?.setVocalClarityDb(next.vocalClarityDb);
      }
      if (patch.balance !== undefined) {
        engineRef.current?.setBalance(next.balance);
      }
      if (patch.monoMode !== undefined) {
        engineRef.current?.setMonoMode(next.monoMode);
      }
      if (patch.crossfeed !== undefined) {
        engineRef.current?.setCrossfeed(next.crossfeed);
      }
      return next;
    });
  }, []);

  const handleUpdateDiscordRpcConfig = useCallback((patch: Partial<DiscordRpcConfig>) => {
    setDiscordRpcConfig((prev) => {
      const next = saveDiscordRpcConfig({
        enabled: patch.enabled !== undefined ? patch.enabled : prev.enabled,
        clientId: patch.clientId !== undefined ? patch.clientId : prev.clientId,
      });
      return next;
    });
  }, []);

  const lyricsPrefetchedRef = useRef(false);
  const prefetchLyricsView = useCallback(() => {
    if (lyricsPrefetchedRef.current) return;
    lyricsPrefetchedRef.current = true;
    void loadLyricsView();
  }, []);

  const [viewHistory, setViewHistory] = useState<NavView[]>(() => {
    if (typeof window !== 'undefined') {
      const p = window.location.pathname.toLowerCase();
      const params = new URLSearchParams(window.location.search);
      const hash = window.location.hash.toLowerCase();
      if (
        p === '/tv' ||
        p === '/tv/' ||
        params.get('tv') === '1' ||
        params.get('mode') === 'tv' ||
        hash === '#/tv' ||
        hash === '#tv' ||
        isSmartTvDevice()
      ) {
        return [{ type: 'tv' }];
      }
      if (p === '/descargas' || p === '/web' || p === '/descargas.html') {
        return [{ type: 'portal' }];
      }
    }
    return [{ type: initialPrefs.defaultStartupView }];
  });
  const isTvLocked = useMemo(() => isSmartTvDevice(), []);
  const [historyIndex, setHistoryIndex] = useState(0);
  const activeView = viewHistory[historyIndex] ?? { type: 'home' };

  const [desktopSidebarExpanded, setDesktopSidebarExpanded] = useState(false);
  const [globalSearchInput, setGlobalSearchInput] = useState('');
  const [topSearchFocused, setTopSearchFocused] = useState(false);
  const [exploreSearchRequest, setExploreSearchRequest] = useState<{
    query: string;
    nonce: number;
  } | null>(null);

  const isLocalFilterView =
    activeView.type === 'library' ||
    activeView.type === 'favorites' ||
    activeView.type === 'playlist' ||
    activeView.type === 'smartPlaylist';
  const topSearchSuggest = useSearchSuggestions(
    globalSearchInput,
    topSearchFocused && !isLocalFilterView,
  );

  const [librarySearchQuery, setLibrarySearchQuery] = useState('');
  const [selectedGenre, setSelectedGenre] = useState('Todos');

  const [homeFeed, setHomeFeed] = useState<HomeFeedData | null>(initialCachedFeed);
  const hasHomeFeedRef = useRef<boolean>(Boolean(initialCachedFeed));
  const [feedLoading, setFeedLoading] = useState<boolean>(() => !initialCachedFeed);
  const [feedError, setFeedError] = useState('');

  const [currentTrackId, setCurrentTrackId] = useState<string | null>(
    () => initialCueTrack?.id ?? null,
  );
  const currentTrackIdRef = useRef<string | null>(initialCueTrack?.id ?? null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isAudioBuffering, setIsAudioBuffering] = useState(false);
  const [shuffle, setShuffle] = useState(false);
  const [repeatMode, setRepeatMode] = useState<RepeatMode>('all');
  const [playbackRate, setPlaybackRate] = useState(1);
  const [blockedTrackNotice, setBlockedTrackNotice] = useState<{
    trackId: string;
    title: string;
    ytVideoId?: string;
  } | null>(null);

  // Discovery, skip learning, dislikes, variety mode, mood & Top 100 country (localStorage only — 0 Firestore quota)
  const [discoveryFeedback, setDiscoveryFeedback] = useState<DiscoveryFeedbackState>(() =>
    loadDiscoveryFeedback(),
  );
  const discoveryFeedbackRef = useRef(discoveryFeedback);
  discoveryFeedbackRef.current = discoveryFeedback;

  const [discoveryPool, setDiscoveryPool] = useState<Track[]>([]);
  const [followedReleases, setFollowedReleases] = useState<FollowedReleaseItem[]>([]);
  const [exploreInitialTab, setExploreInitialTab] = useState<'trending' | 'top100'>('trending');
  const [discoveryToast, setDiscoveryToast] = useState<{
    message: string;
    undoTrack?: Track;
  } | null>(null);
  const discoveryToastTimerRef = useRef<number | null>(null);
  const radioExtendInFlightRef = useRef(false);
  const infiniteRadioSeedRef = useRef<Track | null>(null);

  const showDiscoveryToast = useCallback((message: string, undoTrack?: Track) => {
    if (discoveryToastTimerRef.current) {
      window.clearTimeout(discoveryToastTimerRef.current);
    }
    setDiscoveryToast({ message, undoTrack });
    discoveryToastTimerRef.current = window.setTimeout(() => {
      setDiscoveryToast(null);
      discoveryToastTimerRef.current = null;
    }, 4500);
  }, []);

  useEffect(() => {
    saveDiscoveryFeedback(discoveryFeedback);
  }, [discoveryFeedback]);

  const handleChangeVarietyMode = useCallback((mode: QueueVarietyMode) => {
    setDiscoveryFeedback((prev) => ({ ...prev, queueVarietyMode: mode }));
    const label =
      mode === 'discover'
        ? 'Cola: Descubrir nuevo'
        : mode === 'favorites'
          ? 'Cola: Mis favoritos'
          : 'Cola: Equilibrado';
    showDiscoveryToast(label);
  }, [showDiscoveryToast]);

  const handleCycleVarietyMode = useCallback(() => {
    const order: QueueVarietyMode[] = ['balanced', 'discover', 'favorites'];
    const cur = discoveryFeedbackRef.current.queueVarietyMode;
    const next = order[(order.indexOf(cur) + 1) % order.length];
    handleChangeVarietyMode(next);
  }, [handleChangeVarietyMode]);

  const handleChangeMood = useCallback((mood: DiscoveryMoodId) => {
    setDiscoveryFeedback((prev) => ({ ...prev, selectedMood: mood }));
  }, []);

  const handleChangeTopCountry = useCallback((country: Top100CountryCode) => {
    setDiscoveryFeedback((prev) => ({ ...prev, selectedTopCountry: country }));
  }, []);

  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [newPlaylistOpen, setNewPlaylistOpen] = useState(false);
  const [licenseOpen, setLicenseOpen] = useState(false);
  const [exitConfirmOpen, setExitConfirmOpen] = useState(false);
  const [exitBrowserHint, setExitBrowserHint] = useState(false);
  const [addToPlaylistTrack, setAddToPlaylistTrack] = useState<Track | null>(null);

  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [tvPairRequest, setTvPairRequest] = useState<{ sessionId: string; shortCode: string } | null>(
    () => {
      if (typeof window === 'undefined') return null;
      const params = new URLSearchParams(window.location.search);
      const sessionId = params.get('tvpair') || '';
      const shortCode = params.get('c') || '';
      if (/^[a-f0-9]{32}$/.test(sessionId) && /^[A-Za-z0-9]{6}$/.test(shortCode)) {
        return { sessionId, shortCode: shortCode.toUpperCase() };
      }
      return null;
    },
  );
  const [avatarLoadError, setAvatarLoadError] = useState(false);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [cloudSyncing, setCloudSyncing] = useState(false);
  const [cloudSyncError, setCloudSyncError] = useState('');
  const [friendInviteBanner, setFriendInviteBanner] = useState<FriendInviteBannerState | null>(null);
  const [sharedTrackBanner, setSharedTrackBanner] = useState<Track | null>(null);
  const [sharedPlaylistBanner, setSharedPlaylistBanner] = useState<SharedPlaylistPayload | null>(null);
  const processingFriendCodeRef = useRef<string | null>(null);
  const [listeningEvents, setListeningEvents] = useState<ListeningEvent[]>(() =>
    loadInitialListeningEvents(),
  );

  const listeningEventsRef = useRef(listeningEvents);
  listeningEventsRef.current = listeningEvents;
  const listeningEventsCount = listeningEvents.length;

  // Load fresh similar-artist discovery pool (cached 2h locally, 0 Firestore cost)
  useEffect(() => {
    let active = true;
    const topArtistsMap = new Map<string, number>();
    for (const ev of listeningEventsRef.current.slice(-80)) {
      const name = ev.artist?.trim();
      if (!name) continue;
      topArtistsMap.set(name, (topArtistsMap.get(name) ?? 0) + Math.max(1, ev.listenedSec / 30));
    }
    for (const fa of followedArtists.slice(0, 4)) {
      if (fa.name?.trim()) {
        topArtistsMap.set(fa.name.trim(), (topArtistsMap.get(fa.name.trim()) ?? 0) + 10);
      }
    }
    const seedNames = Array.from(topArtistsMap.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3)
      .map(([name]) => name);
    if (seedNames.length === 0) return;

    const cacheKey = `melodix_discovery_pool_v1_${seedNames.map((n) => n.toLowerCase()).join('|')}`;
    try {
      const raw = window.localStorage.getItem(cacheKey);
      if (raw) {
        const parsed = JSON.parse(raw) as { tracks?: Track[]; expiresAt?: number };
        if (parsed && Array.isArray(parsed.tracks) && typeof parsed.expiresAt === 'number' && parsed.expiresAt > Date.now()) {
          setDiscoveryPool(parsed.tracks);
          return;
        }
      }
    } catch {
      // Ignore cache read error
    }

    const params = new URLSearchParams({
      artists: seedNames.join(','),
      limit: '24',
    });
    void fetch(`/api/music/radio?${params.toString()}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { tracks?: Track[] } | null) => {
        if (!active || !data || !Array.isArray(data.tracks) || data.tracks.length === 0) return;
        setDiscoveryPool(data.tracks);
        try {
          window.localStorage.setItem(
            cacheKey,
            JSON.stringify({ tracks: data.tracks, expiresAt: Date.now() + 2 * 60 * 60 * 1000 }),
          );
        } catch {
          // Ignore storage error
        }
      })
      .catch(() => {});

    return () => {
      active = false;
    };
  }, [followedArtists, listeningEventsCount]);

  // Load latest releases from followed artists (cached 1h locally, 0 Firestore cost)
  useEffect(() => {
    let active = true;
    const names = followedArtists.slice(0, 8).map((a) => a.name.trim()).filter(Boolean);
    if (names.length === 0) {
      setFollowedReleases([]);
      return;
    }

    const cacheKey = `melodix_followed_rel_v1_${names.map((n) => n.toLowerCase()).sort().join('|')}`;
    try {
      const raw = window.localStorage.getItem(cacheKey);
      if (raw) {
        const parsed = JSON.parse(raw) as { releases?: FollowedReleaseItem[]; expiresAt?: number };
        if (parsed && Array.isArray(parsed.releases) && typeof parsed.expiresAt === 'number' && parsed.expiresAt > Date.now()) {
          setFollowedReleases(parsed.releases);
          return;
        }
      }
    } catch {
      // Ignore cache read error
    }

    const params = new URLSearchParams({ artists: names.join(',') });
    void fetch(`/api/music/followed-releases?${params.toString()}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { releases?: FollowedReleaseItem[] } | null) => {
        if (!active || !data || !Array.isArray(data.releases)) return;
        setFollowedReleases(data.releases);
        try {
          window.localStorage.setItem(
            cacheKey,
            JSON.stringify({ releases: data.releases, expiresAt: Date.now() + 60 * 60 * 1000 }),
          );
        } catch {
          // Ignore storage error
        }
      })
      .catch(() => {});

    return () => {
      active = false;
    };
  }, [followedArtists]);
  const [incomingInvites, setIncomingInvites] = useState<TogetherInviteRecord[]>([]);
  const [incomingFriendRequests, setIncomingFriendRequests] = useState<FriendRequestRecord[]>([]);
  const [activeSyncedRoomId, setActiveSyncedRoomId] = useState<string | null>(null);
  const [togetherRulesMissing, setTogetherRulesMissing] = useState(false);

  const isAdmin = isAdminUser(currentUser);

  useEffect(() => {
    setAvatarLoadError(false);
  }, [currentUser?.photoURL]);

  const topSearchInputRef = useRef<HTMLInputElement | null>(null);
  const engineRef = useRef<SonataAudioEngine | null>(null);
  const resolvedTrackCacheRef = useRef<Map<string, Partial<Track>>>(
    typeof window !== 'undefined' ? loadInitialResolvedCache(isCapacitorNative()) : new Map(),
  );
  const resolvedCacheSaveTimerRef = useRef<number | null>(null);
  const remoteFallbackTriedRef = useRef<Set<string>>(new Set());
  const MAX_BG_SKIPS = 8;
  const bgSkipStreakRef = useRef(0);
  const ytFallbackTriedRef = useRef<Set<string>>(new Set());
  const failedYtIdsRef = useRef<Map<string, Set<string>>>(new Map());
  const ytAltAttemptsRef = useRef<Map<string, number>>(new Map());
  const streamLookupTriedRef = useRef<Set<string>>(new Set());
  const streamLookupFailedRef = useRef<Map<string, number>>(new Map());
  const STREAM_FAIL_TTL_MS = 2 * 60 * 1000;
  const isStreamLookupRecentlyFailed = (trackId: string): boolean => {
    const ts = streamLookupFailedRef.current.get(trackId);
    if (!ts) return false;
    if (Date.now() - ts > STREAM_FAIL_TTL_MS) {
      streamLookupFailedRef.current.delete(trackId);
      return false;
    }
    return true;
  };
  const markStreamLookupFailed = (trackId: string): void => {
    streamLookupFailedRef.current.set(trackId, Date.now());
  };
  const resolveInFlightRef = useRef<Map<string, Promise<Track | null>>>(new Map());
  const streamResolveInFlightRef = useRef<Map<string, Promise<ResolvedStreamPayload | null>>>(
    new Map(),
  );
  const activeTempCacheTimerRef = useRef<number | null>(null);
  const fgBackupPrefetchTimerRef = useRef<number | null>(null);
  const scheduleActiveTempCache = useCallback((candidate: Track) => {
    if (typeof window === 'undefined') return;
    if (activeTempCacheTimerRef.current !== null) {
      window.clearTimeout(activeTempCacheTimerRef.current);
      activeTempCacheTimerRef.current = null;
    }
    const targetId = candidate.id;
    // Wait until the first seconds of playback are streaming smoothly before downloading the full file
    activeTempCacheTimerRef.current = window.setTimeout(() => {
      activeTempCacheTimerRef.current = null;
      if (currentTrackIdRef.current !== targetId) return;
      void cacheTempAudioTrack(candidate);
    }, 3500);
  }, []);
  const preloadQueueRef = useRef<() => void>(() => {});
  const nextQueuedTrackIdRef = useRef<string | null>(null);
  const nativeRetryTriedRef = useRef<Map<string, number>>(new Map());
  const cloudHydratedUidRef = useRef<string | null>(null);
  const currentUserRef = useRef<User | null>(null);
  const playlistsRef = useRef<Playlist[]>(playlists);
  const favoriteIdsRef = useRef<string[]>(favoriteIds);
  const followedArtistsRef = useRef<FollowedArtist[]>(followedArtists);
  const activeSyncedRoomRef = useRef<TogetherRoomRecord | null>(null);
  const syncedRoomQueueRef = useRef<TogetherQueueItem[]>([]);
  const isApplyingRemoteSyncRef = useRef(false);
  const currentTimeSecRef = useRef(0);
  const setCurrentTimeSec = useCallback((sec: number) => {
    const safeSec = Number.isFinite(sec) && sec > 0 ? sec : 0;
    currentTimeSecRef.current = safeSec;
    lastUiTimeUpdateRef.current = safeSec;
    setPlaybackTimeSec(safeSec);
  }, []);
  const isPlayingRef = useRef(isPlaying);
  const currentTrackRef = useRef<Track | null>(null);

  useEffect(() => {
    currentTrackIdRef.current = currentTrackId;
    setActiveOfflineTrackId(currentTrackId);
    setActiveTempTrackId(currentTrackId);
  }, [currentTrackId]);

  useEffect(() => {
    currentUserRef.current = currentUser;
  }, [currentUser]);

  useEffect(() => {
    playlistsRef.current = playlists;
  }, [playlists]);

  useEffect(() => {
    followedArtistsRef.current = followedArtists;
  }, [followedArtists]);

  useEffect(() => {
    favoriteIdsRef.current = favoriteIds;
  }, [favoriteIds]);

  const mainScrollRef = useRef<HTMLElement | null>(null);
  const viewHistoryRef = useRef<NavView[]>(viewHistory);
  const historyIndexRef = useRef(historyIndex);
  const lastNonLyricsViewRef = useRef<NavView>(
    activeView.type === 'lyrics' ? { type: 'home' } : activeView,
  );
  const lastNonLyricsIndexRef = useRef(activeView.type === 'lyrics' ? -1 : historyIndex);
  const savedScrollBeforeLyricsRef = useRef<number | null>(null);
  const scrollPositionsByIndexRef = useRef<Map<number, number>>(new Map());
  const scrollPositionsByViewKeyRef = useRef<Map<string, number>>(new Map());
  const pendingScrollRestoreRef = useRef<{ mode: 'restore' | 'top'; scrollTop: number } | null>(null);
  const prevViewTypeRef = useRef<NavView['type']>(activeView.type);
  const activeViewTypeRef = useRef<NavView['type']>(activeView.type);
  const lastUiTimeUpdateRef = useRef(-1);
  const playbackQueueRef = useRef<Track[]>([]);
  const skipNextPrefsSyncRef = useRef(false);
  const lastSyncedPrefsSigRef = useRef<string>('');
  const fullHistoryRequestedUidRef = useRef<string | null>(null);

  // Single persistent mobile Now Playing sheet state & controller
  const [isMobileViewport, setIsMobileViewport] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth < 1024 : false,
  );
  const [mobileSheetEngaged, setMobileSheetEngaged] = useState(false);
  const mobileShellRef = useRef<HTMLDivElement | null>(null);
  const mobileSheetRef = useRef<HTMLDivElement | null>(null);
  const mobileSheetBackdropRef = useRef<HTMLDivElement | null>(null);
  const mobileSheetHandleRef = useRef<HTMLDivElement | null>(null);
  const mobileFooterElRef = useRef<HTMLElement | null>(null);
  const mobileSheetCtrlRef = useRef<MobileSheetController | null>(null);

  // Global Sleep Timer (Audio Pro) & Share Card modal state
  const [sleepTimerMode, setSleepTimerMode] = useState<GlobalSleepTimerMode>({ kind: 'off' });
  const [sleepRemainingMs, setSleepRemainingMs] = useState(0);
  const [sleepTimerModalOpen, setSleepTimerModalOpen] = useState(false);
  const [sourceSwitcherOpen, setSourceSwitcherOpen] = useState(false);
  const [shareCardTrack, setShareCardTrack] = useState<Track | null>(null);
  const sleepTimerModeRef = useRef<GlobalSleepTimerMode>(sleepTimerMode);
  sleepTimerModeRef.current = sleepTimerMode;

  const clearSleepTimer = useCallback(() => {
    setSleepTimerMode({ kind: 'off' });
    setSleepRemainingMs(0);
    engineRef.current?.setSleepFadeScale(1);
  }, []);

  const handleSetSleepMinutes = useCallback((minutes: number) => {
    const endAtMs = Date.now() + Math.max(1, minutes) * 60_000;
    setSleepTimerMode({ kind: 'minutes', minutes, endAtMs });
    setSleepRemainingMs(Math.max(1, minutes) * 60_000);
    engineRef.current?.setSleepFadeScale(1);
  }, []);

  const handleSetSleepEndOfTrack = useCallback(() => {
    setSleepTimerMode({ kind: 'end-of-track' });
    setSleepRemainingMs(0);
    engineRef.current?.setSleepFadeScale(1);
  }, []);

  useEffect(() => {
    if (sleepTimerMode.kind !== 'minutes') return;
    const endAt = sleepTimerMode.endAtMs;
    const tick = () => {
      const rem = endAt - Date.now();
      if (rem <= 0) {
        engineRef.current?.pause();
        setIsPlaying(false);
        engineRef.current?.setSleepFadeScale(1);
        setSleepTimerMode({ kind: 'off' });
        setSleepRemainingMs(0);
        return;
      }
      setSleepRemainingMs(rem);
      // Gentle 12-second fade-out before pausing
      if (rem <= 12_000) {
        const ratio = Math.max(0.02, rem / 12_000);
        engineRef.current?.setSleepFadeScale(ratio * ratio);
      } else {
        engineRef.current?.setSleepFadeScale(1);
      }
    };
    tick();
    const id = window.setInterval(tick, 500);
    return () => window.clearInterval(id);
  }, [sleepTimerMode]);

  const sleepTimerLabel = useMemo(() => {
    if (sleepTimerMode.kind === 'end-of-track') return 'Fin';
    if (sleepTimerMode.kind === 'minutes' && sleepRemainingMs > 0) {
      const totalSec = Math.ceil(sleepRemainingMs / 1000);
      const mins = Math.floor(totalSec / 60);
      const secs = totalSec % 60;
      return `${mins}:${String(secs).padStart(2, '0')}`;
    }
    return null;
  }, [sleepTimerMode, sleepRemainingMs]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const mq = window.matchMedia('(max-width: 1023px)');
    const sync = () => setIsMobileViewport(mq.matches);
    sync();
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, []);

  useEffect(() => {
    viewHistoryRef.current = viewHistory;
  }, [viewHistory]);

  useEffect(() => {
    historyIndexRef.current = historyIndex;
  }, [historyIndex]);

  useEffect(() => {
    const prevType = prevViewTypeRef.current;
    prevViewTypeRef.current = activeView.type;
    activeViewTypeRef.current = activeView.type;

    if (activeView.type !== 'lyrics' && activeView.type !== 'tv') {
      lastNonLyricsViewRef.current = activeView;
      lastNonLyricsIndexRef.current = historyIndex;
    }

    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      if (activeView.type === 'tv') {
        if (url.searchParams.get('tv') !== '1' && !url.pathname.toLowerCase().startsWith('/tv')) {
          url.searchParams.set('tv', '1');
          window.history.replaceState(null, '', url.toString());
        }
      } else if (url.searchParams.get('tv') === '1' || url.searchParams.get('mode') === 'tv') {
        url.searchParams.delete('tv');
        url.searchParams.delete('mode');
        window.history.replaceState(null, '', url.toString());
      }
    }

    if (pendingScrollRestoreRef.current) {
      const pending = pendingScrollRestoreRef.current;
      pendingScrollRestoreRef.current = null;
      if (!(isMobileViewport && activeView.type === 'lyrics') && activeView.type !== 'tv') {
        const el = mainScrollRef.current;
        if (el) {
          if (pending.mode === 'top') {
            el.scrollTop = 0;
          } else if (pending.scrollTop > 0) {
            const targetScroll = pending.scrollTop;
            let cancelled = false;
            const timeouts: number[] = [];
            const cancel = () => {
              cancelled = true;
              for (const id of timeouts) window.clearTimeout(id);
            };
            const applyScroll = () => {
              if (cancelled || !mainScrollRef.current) return;
              const node = mainScrollRef.current;
              const maxScroll = Math.max(0, node.scrollHeight - node.clientHeight);
              node.scrollTop = Math.min(targetScroll, maxScroll);
              if (maxScroll >= targetScroll - 2 && Math.abs(node.scrollTop - targetScroll) <= 2) {
                cancel();
              }
            };
            el.addEventListener('wheel', cancel, { passive: true, once: true });
            el.addEventListener('touchstart', cancel, { passive: true, once: true });
            el.addEventListener('pointerdown', cancel, { passive: true, once: true });
            requestAnimationFrame(() => {
              applyScroll();
              requestAnimationFrame(applyScroll);
            });
            timeouts.push(
              window.setTimeout(applyScroll, 90),
              window.setTimeout(applyScroll, 220),
              window.setTimeout(applyScroll, 420),
            );
            return () => {
              cancel();
              el.removeEventListener('wheel', cancel);
              el.removeEventListener('touchstart', cancel);
              el.removeEventListener('pointerdown', cancel);
            };
          } else {
            el.scrollTop = 0;
          }
        }
      }
    } else if (!isMobileViewport && prevType === 'lyrics' && activeView.type !== 'lyrics') {
      const targetScroll = savedScrollBeforeLyricsRef.current;
      savedScrollBeforeLyricsRef.current = null;
      if (typeof targetScroll === 'number' && targetScroll > 0) {
        const restore = () => {
          if (mainScrollRef.current) {
            mainScrollRef.current.scrollTop = targetScroll;
          }
        };
        requestAnimationFrame(() => {
          restore();
          requestAnimationFrame(restore);
        });
      }
    }
  }, [activeView, historyIndex, isMobileViewport]);

  useEffect(() => {
    isPlayingRef.current = isPlaying;
  }, [isPlaying]);

  useEffect(() => {
    applyAccentTheme(preferences.accentTheme);
  }, [preferences.accentTheme]);

  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.documentElement.lang = preferences.language;
    }
  }, [preferences.language]);

  const i18n = useMemo(() => getTranslations(preferences.language), [preferences.language]);

  const getViewScrollKey = useCallback((view: NavView): string => {
    switch (view.type) {
      case 'artist':
        return `artist:${(view.artistId || view.artistName || '').trim().toLowerCase()}`;
      case 'album':
        return `album:${view.albumId}`;
      case 'playlist':
        return `playlist:${view.playlistId}`;
      case 'smartPlaylist':
        return `smart:${view.smartId}`;
      case 'together':
        return `together:${view.initialTab ?? 'listen'}:${view.roomId ?? ''}:${view.playlistId ?? ''}`;
      default:
        return view.type;
    }
  }, []);

  const saveCurrentScroll = useCallback(() => {
    const idx = historyIndexRef.current;
    const currentView = viewHistoryRef.current[idx];
    if (!currentView || currentView.type === 'lyrics' || currentView.type === 'tv') {
      return;
    }
    const currentScroll = mainScrollRef.current?.scrollTop ?? 0;
    scrollPositionsByIndexRef.current.set(idx, currentScroll);
    scrollPositionsByViewKeyRef.current.set(getViewScrollKey(currentView), currentScroll);
  }, [getViewScrollKey]);

  const navigateHistoryTo = useCallback(
    (targetIdx: number) => {
      const history = viewHistoryRef.current;
      const clampedIdx = Math.max(0, Math.min(history.length - 1, targetIdx));
      if (clampedIdx === historyIndexRef.current) return;
      saveCurrentScroll();
      const targetView = history[clampedIdx];
      if (targetView && targetView.type !== 'lyrics' && targetView.type !== 'tv') {
        const savedByIdx = scrollPositionsByIndexRef.current.get(clampedIdx);
        const saved =
          typeof savedByIdx === 'number'
            ? savedByIdx
            : scrollPositionsByViewKeyRef.current.get(getViewScrollKey(targetView)) ?? 0;
        pendingScrollRestoreRef.current = { mode: 'restore', scrollTop: saved };
      } else {
        pendingScrollRestoreRef.current = null;
      }
      setHistoryIndex(clampedIdx);
    },
    [getViewScrollKey, saveCurrentScroll],
  );

  const goBack = useCallback(() => {
    if (historyIndexRef.current <= 0) return;
    navigateHistoryTo(historyIndexRef.current - 1);
  }, [navigateHistoryTo]);

  const goForward = useCallback(() => {
    if (historyIndexRef.current >= viewHistoryRef.current.length - 1) return;
    navigateHistoryTo(historyIndexRef.current + 1);
  }, [navigateHistoryTo]);

  const navigateTo = useCallback(
    (nextView: NavView) => {
      if (isTvLocked && nextView.type !== 'tv') {
        return;
      }
      saveCurrentScroll();
      if (nextView.type === 'lyrics' && activeViewTypeRef.current !== 'lyrics') {
        savedScrollBeforeLyricsRef.current = mainScrollRef.current?.scrollTop ?? 0;
        const idx = historyIndexRef.current;
        const currentView = viewHistoryRef.current[idx];
        if (currentView && currentView.type !== 'lyrics') {
          lastNonLyricsViewRef.current = currentView;
          lastNonLyricsIndexRef.current = idx;
        }
      }

      setViewHistory((prev) => {
        const sliced = prev.slice(0, historyIndex + 1);
        const current = sliced[sliced.length - 1];
        const samePlaylist =
          nextView.type !== 'playlist' ||
          (current?.type === 'playlist' && current.playlistId === nextView.playlistId);
        const sameArtist =
          nextView.type !== 'artist' ||
          (current?.type === 'artist' &&
            current.artistName === nextView.artistName &&
            current.artistId === nextView.artistId);
        const sameAlbum =
          nextView.type !== 'album' ||
          (current?.type === 'album' && current.albumId === nextView.albumId);
        const sameTogether =
          nextView.type !== 'together' ||
          (current?.type === 'together' &&
            current.initialTab === nextView.initialTab &&
            current.roomId === nextView.roomId &&
            current.playlistId === nextView.playlistId);

        if (
          current?.type === nextView.type &&
          samePlaylist &&
          sameArtist &&
          sameAlbum &&
          sameTogether
        ) {
          return prev;
        }
        const updated = [...sliced, nextView];
        const nextIdx = updated.length - 1;
        for (const key of Array.from(scrollPositionsByIndexRef.current.keys())) {
          if (key >= nextIdx) {
            scrollPositionsByIndexRef.current.delete(key);
          }
        }
        if (nextView.type !== 'lyrics' && nextView.type !== 'tv') {
          pendingScrollRestoreRef.current = { mode: 'top', scrollTop: 0 };
        } else {
          pendingScrollRestoreRef.current = null;
        }
        setHistoryIndex(nextIdx);
        return updated;
      });
    },
    [historyIndex, isTvLocked, saveCurrentScroll],
  );

  const leaveLyrics = useCallback(() => {
    const history = viewHistoryRef.current;
    const idx = historyIndexRef.current;
    if (idx > 0 && history[idx - 1]?.type !== 'lyrics') {
      navigateHistoryTo(idx - 1);
      return;
    }
    for (let i = idx - 1; i >= 0; i -= 1) {
      if (history[i]?.type !== 'lyrics') {
        navigateHistoryTo(i);
        return;
      }
    }
    const fallbackIdx = lastNonLyricsIndexRef.current;
    if (fallbackIdx >= 0 && fallbackIdx < history.length && history[fallbackIdx]?.type !== 'lyrics') {
      navigateHistoryTo(fallbackIdx);
      return;
    }
    navigateTo(lastNonLyricsViewRef.current);
  }, [navigateHistoryTo, navigateTo]);

  const handleOpenMobileLyricsRef = useRef<() => void>(() => {});
  const handleCloseMobileLyricsRef = useRef<() => void>(() => {});
  handleOpenMobileLyricsRef.current = () => {
    if (currentTrackRef.current && activeViewTypeRef.current !== 'lyrics') {
      startTransition(() => {
        navigateTo({ type: 'lyrics' });
      });
    }
  };
  handleCloseMobileLyricsRef.current = () => {
    if (activeViewTypeRef.current === 'lyrics') {
      startTransition(() => {
        leaveLyrics();
      });
    }
  };

  useEffect(() => {
    const ctrl = new MobileSheetController({
      onRequestOpen: () => handleOpenMobileLyricsRef.current(),
      onRequestClose: () => handleCloseMobileLyricsRef.current(),
      onEngagedChange: (engaged) => setMobileSheetEngaged(engaged),
    });
    mobileSheetCtrlRef.current = ctrl;
    ctrl.setReducedMotion(preferences.reducedMotion);
    ctrl.setElements({
      sheetEl: mobileSheetRef.current,
      backdropEl: mobileSheetBackdropRef.current,
      shellEl: mobileShellRef.current,
      footerEl: mobileFooterElRef.current,
      handleEl: mobileSheetHandleRef.current,
    });
    return () => {
      ctrl.dispose();
      mobileSheetCtrlRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    mobileSheetCtrlRef.current?.setReducedMotion(preferences.reducedMotion);
  }, [preferences.reducedMotion]);

  const handleFooterElChange = useCallback((el: HTMLElement | null) => {
    mobileFooterElRef.current = el;
    mobileSheetCtrlRef.current?.setElements({ footerEl: el });
  }, []);

  const handleMobileSheetDragBegin = useCallback(
    (mode: 'up' | 'down', clientY: number, seedY?: number, seedTimeMs?: number) => {
      mobileSheetCtrlRef.current?.beginDrag(mode, clientY, seedY, seedTimeMs);
    },
    [],
  );

  const handleMobileSheetDragMove = useCallback((clientY: number) => {
    mobileSheetCtrlRef.current?.moveDrag(clientY);
  }, []);

  const handleMobileSheetDragEnd = useCallback((clientY: number | null, cancelled: boolean) => {
    mobileSheetCtrlRef.current?.endDrag(clientY, cancelled);
  }, []);

  const handleOpenMobileLyricsInstant = useCallback(() => {
    if (!currentTrackRef.current) return;
    if (isMobileViewport && mobileSheetCtrlRef.current) {
      mobileSheetCtrlRef.current.animateOpen();
      return;
    }
    navigateTo({ type: 'lyrics' });
  }, [isMobileViewport, navigateTo]);

  const handleMinimizeMobileLyrics = useCallback(() => {
    if (isMobileViewport && mobileSheetCtrlRef.current) {
      mobileSheetCtrlRef.current.animateClose();
      return;
    }
    leaveLyrics();
  }, [isMobileViewport, leaveLyrics]);

  const openArtist = useCallback(
    (artistName: string, artistId?: string) => {
      const cleaned = artistName.trim();
      if (!cleaned && !artistId) return;
      navigateTo({
        type: 'artist',
        artistName: cleaned || 'Artista',
        artistId,
      });
    },
    [navigateTo],
  );

  const openAlbum = useCallback(
    (album: ArtistAlbum, artistName: string, artistId?: string) => {
      navigateTo({
        type: 'album',
        albumId: album.browseId,
        albumTitle: album.title,
        artistName: artistName || 'Artista',
        artistId,
        coverUrl: album.coverUrl,
        year: album.year,
        typeLabel: album.typeLabel,
      });
    },
    [navigateTo],
  );

  const updatePreferences = useCallback((patch: Partial<AppPreferences>) => {
    setPreferences((prev) => ({ ...prev, ...patch }));
  }, []);

  const resetPreferences = useCallback(() => {
    setPreferences(DEFAULT_PREFERENCES);
  }, []);

  const canGoBack = historyIndex > 0;
  const canGoForward = historyIndex < viewHistory.length - 1;

  const loadFeed = useCallback(async () => {
    if (!hasHomeFeedRef.current) {
      setFeedLoading(true);
    }
    setFeedError('');
    try {
      const res = await fetch('/api/music/explore');
      if (!res.ok) throw new Error('Error de red');
      const data = (await res.json()) as HomeFeedData & { partialError?: boolean };
      const parsedFeed: HomeFeedData = {
        featured: data.featured ?? null,
        moreForYou: Array.isArray(data.moreForYou) ? data.moreForYou : [],
        mixes: Array.isArray(data.mixes) ? data.mixes : [],
        forgottenFavorites: Array.isArray(data.forgottenFavorites) ? data.forgottenFavorites : [],
        charts: Array.isArray(data.charts) ? data.charts : [],
        audius: Array.isArray(data.audius) ? data.audius : [],
      };
      setHomeFeed(parsedFeed);
      hasHomeFeedRef.current = true;

      const hasContent =
        Boolean(parsedFeed.featured) ||
        parsedFeed.charts.length > 0 ||
        parsedFeed.moreForYou.length > 0 ||
        parsedFeed.audius.length > 0;
      if (hasContent) {
        try {
          window.localStorage.setItem(HOME_FEED_CACHE_KEY, JSON.stringify(parsedFeed));
        } catch {
          // Ignore storage quota issues
        }
      }

      const initialPool =
        parsedFeed.charts.length > 0
          ? parsedFeed.charts
          : [
              ...(parsedFeed.featured ? [parsedFeed.featured] : []),
              ...parsedFeed.moreForYou,
              ...parsedFeed.mixes,
            ];
      if (initialPool.length > 0) {
        setStreamSessionTracks((prev) => (prev.length > 0 ? prev : initialPool));
      }

      const cueTrack = parsedFeed.featured ?? initialPool[0] ?? null;
      if (cueTrack && !currentTrackIdRef.current) {
        currentTrackIdRef.current = cueTrack.id;
        setCurrentTrackId(cueTrack.id);
        engineRef.current?.loadTrack(cueTrack, false);
      }

      if (data.partialError && !hasContent) {
        setFeedError('No se pudo conectar con los catálogos externos.');
      }
    } catch {
      if (!hasHomeFeedRef.current) {
        setFeedError('Error al cargar música en tiempo real.');
      }
    } finally {
      setFeedLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadFeed();
  }, [loadFeed]);

  // Ctrl+F shortcut to focus top Search bar
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') {
        e.preventDefault();
        topSearchInputRef.current?.focus();
        topSearchInputRef.current?.select();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // Escape on desktop prompts confirmation before exiting the app
  useEffect(() => {
    const onEscapeKeyDown = (e: KeyboardEvent) => {
      if (
        e.key !== 'Escape' ||
        e.defaultPrevented ||
        e.repeat ||
        e.ctrlKey ||
        e.altKey ||
        e.metaKey ||
        e.shiftKey
      ) {
        return;
      }
      if (!isDesktopPointerDevice()) return;
      if (exitConfirmOpen) return;

      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      if (
        newPlaylistOpen ||
        Boolean(editingPlaylistId) ||
        licenseOpen ||
        authModalOpen ||
        Boolean(addToPlaylistTrack) ||
        mobileSidebarOpen ||
        topSearchFocused ||
        activeView.type === 'wrapped' ||
        activeView.type === 'tv'
      ) {
        return;
      }
      if (document.querySelector('[role="dialog"][aria-modal="true"]')) {
        return;
      }
      if (document.fullscreenElement && !isElectronDesktop()) {
        return;
      }

      e.preventDefault();
      setExitBrowserHint(false);
      setExitConfirmOpen(true);
    };

    window.addEventListener('keydown', onEscapeKeyDown);
    return () => window.removeEventListener('keydown', onEscapeKeyDown);
  }, [
    exitConfirmOpen,
    newPlaylistOpen,
    editingPlaylistId,
    licenseOpen,
    authModalOpen,
    addToPlaylistTrack,
    mobileSidebarOpen,
    topSearchFocused,
    activeView.type,
  ]);

  const handleConfirmExitApp = useCallback(() => {
    engineRef.current?.pause();
    setIsPlaying(false);
    if (quitDesktopApp()) {
      return;
    }
    try {
      window.close();
    } catch {
      // Browsers ignore window.close() on tabs not opened by script
    }
    window.setTimeout(() => {
      if (!window.closed) {
        setExitBrowserHint(true);
      }
    }, 120);
  }, []);

  const feedTracks = useMemo(() => {
    if (!homeFeed) return [];
    return [
      homeFeed.featured,
      ...homeFeed.moreForYou,
      ...homeFeed.mixes,
      ...homeFeed.forgottenFavorites,
      ...homeFeed.charts,
      ...homeFeed.audius,
    ].filter((t): t is Track => Boolean(t));
  }, [homeFeed]);

  const libraryTracks = useMemo(() => {
    const normalizeTrack = (track: Track): Track => ({
      ...track,
      genre: normalizeMusicGenre(track.genre, track),
      formatLabel: sanitizeFormatLabel(track.formatLabel),
    });
    const map = new Map<string, Track>();
    for (const t of savedStreamTracks) {
      map.set(t.id, normalizeTrack(t));
    }
    for (const t of feedTracks) {
      if (!map.has(t.id)) map.set(t.id, normalizeTrack(t));
    }
    return Array.from(map.values());
  }, [savedStreamTracks, feedTracks]);

  const allKnownTracks = useMemo(() => {
    const map = new Map<string, Track>();
    for (const t of libraryTracks) map.set(t.id, t);
    for (const t of followedArtistTracks) {
      if (!map.has(t.id)) map.set(t.id, t);
    }
    for (const t of streamSessionTracks) {
      if (!map.has(t.id)) map.set(t.id, t);
    }
    if (initialLastPlayedTrack && !map.has(initialLastPlayedTrack.id)) {
      map.set(initialLastPlayedTrack.id, initialLastPlayedTrack);
    }
    return Array.from(map.values());
  }, [libraryTracks, followedArtistTracks, streamSessionTracks, initialLastPlayedTrack]);

  const mostPlayedSmart = useMemo(
    () =>
      buildMostPlayedPlaylist({
        listeningEvents,
        allKnownTracks,
      }),
    [listeningEvents, allKnownTracks],
  );

  const recentlyAddedSmart = useMemo(
    () =>
      buildRecentlyAddedPlaylist({
        favoriteIds,
        playlists,
        savedStreamTracks,
        allKnownTracks,
        addedAtMap: trackAddedAtMap,
      }),
    [favoriteIds, playlists, savedStreamTracks, allKnownTracks, trackAddedAtMap],
  );

  const filteredTracks = useMemo(() => {
    if (activeView.type === 'smartPlaylist') {
      const base =
        activeView.smartId === 'most_played' ? mostPlayedSmart.tracks : recentlyAddedSmart;
      const q = librarySearchQuery.trim().toLowerCase();
      if (!q) return base;
      return base.filter(
        (t) =>
          t.title.toLowerCase().includes(q) ||
          t.artist.toLowerCase().includes(q) ||
          t.album.toLowerCase().includes(q) ||
          t.genre.toLowerCase().includes(q),
      );
    }
    return getFilteredTracks({
      tracks: libraryTracks,
      view: activeView,
      favoriteIds,
      playlists,
      searchQuery: librarySearchQuery,
      selectedGenre,
    });
  }, [
    libraryTracks,
    activeView,
    favoriteIds,
    playlists,
    librarySearchQuery,
    selectedGenre,
    mostPlayedSmart.tracks,
    recentlyAddedSmart,
  ]);

  const currentTrack = useMemo(
    () => allKnownTracks.find((t) => t.id === currentTrackId) ?? null,
    [allKnownTracks, currentTrackId],
  );
  currentTrackRef.current = currentTrack;

  useEffect(() => {
    const ctrl = mobileSheetCtrlRef.current;
    if (!ctrl) return;
    ctrl.setElements({
      sheetEl: mobileSheetRef.current,
      backdropEl: mobileSheetBackdropRef.current,
      shellEl: mobileShellRef.current,
      footerEl: mobileFooterElRef.current,
      handleEl: mobileSheetHandleRef.current,
    });
    if (!isMobileViewport || !currentTrack) {
      ctrl.reset();
      return;
    }
    ctrl.syncOpenState(activeView.type === 'lyrics', true);
  }, [isMobileViewport, currentTrack?.id, activeView.type]);

  const lastSavedTrackIdRef = useRef<string | null>(initialLastPlayedTrack?.id ?? null);
  useEffect(() => {
    if (!currentTrack || currentTrack.sourceType === 'local') return;
    const isUserSelectedChange = currentTrack.id !== initialCueTrack?.id;
    if (!isPlaying && !isUserSelectedChange && lastSavedTrackIdRef.current !== currentTrack.id) {
      return;
    }
    if (lastSavedTrackIdRef.current === currentTrack.id && !isPlaying) return;
    lastSavedTrackIdRef.current = currentTrack.id;
    persistLastPlayedTrack(currentTrack);
  }, [currentTrack, isPlaying, initialCueTrack?.id]);

  useEffect(() => {
    if (!currentTrack || lyricsPrefetchedRef.current) return;
    const timer = window.setTimeout(() => {
      prefetchLyricsView();
    }, 350);
    return () => window.clearTimeout(timer);
  }, [currentTrack, prefetchLyricsView]);

  // Preload current track lyrics and dominant color right away so the rising mobile sheet shows real lyrics from frame 0
  useEffect(() => {
    if (!currentTrack) return;
    const timer = window.setTimeout(() => {
      prefetchLyricsForTrack(currentTrack);
      if (currentTrack.coverUrl) {
        void extractDominantColor(currentTrack.coverUrl);
      }
    }, 180);
    return () => window.clearTimeout(timer);
  }, [currentTrack?.id, currentTrack?.title, currentTrack?.artist, currentTrack?.album, currentTrack?.coverUrl]);

  const isGlassTheme = preferences.accentTheme === 'glass';
  const [glassPalette, setGlassPalette] = useState<AdaptivePalette>(DEFAULT_GLASS_PALETTE);
  const [glassArtError, setGlassArtError] = useState(false);

  useEffect(() => {
    setGlassArtError(false);
  }, [currentTrack?.coverUrl]);

  useEffect(() => {
    if (!isGlassTheme) {
      applyGlassPalette(null);
      return;
    }
    let cancelled = false;
    const coverUrl = currentTrack?.coverUrl;
    if (!coverUrl) {
      setGlassPalette(DEFAULT_GLASS_PALETTE);
      applyGlassPalette(DEFAULT_GLASS_PALETTE);
      return;
    }
    void extractAdaptivePalette(coverUrl).then((palette) => {
      if (cancelled) return;
      setGlassPalette(palette);
      applyGlassPalette(palette);
    });
    return () => {
      cancelled = true;
    };
  }, [isGlassTheme, currentTrack?.coverUrl]);

  useEffect(() => {
    try {
      const payload: PersistedLibraryState = {
        favoriteIds,
        playlists,
        volume,
        eqPreset,
        eqGains,
        savedStreamTracks,
        followedArtists,
      };
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // Ignore storage quota issues
    }
  }, [favoriteIds, playlists, volume, eqPreset, eqGains, savedStreamTracks, followedArtists]);

  // Fetch extra songs for up to 3 followed artists after initial paint so first load stays fast on mobile
  useEffect(() => {
    if (followedArtists.length === 0) return;
    const toFetch = followedArtists
      .slice(0, 3)
      .filter((a) => !followedFetchTriedRef.current.has(a.id));
    if (toFetch.length === 0) return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      for (const artist of toFetch) {
        followedFetchTriedRef.current.add(artist.id);
        void fetch(`/api/music/search?q=${encodeURIComponent(artist.name)}&source=all`)
          .then((res) => (res.ok ? res.json() : null))
          .then((data: { tracks?: Track[] } | null) => {
            if (cancelled || !data?.tracks || !Array.isArray(data.tracks)) return;
            const topFew = data.tracks.slice(0, 6);
            if (topFew.length === 0) return;
            setFollowedArtistTracks((prev) => {
              const seen = new Set(prev.map((t) => t.id));
              const additions = topFew.filter((t) => t && t.id && !seen.has(t.id));
              return additions.length > 0 ? [...additions, ...prev].slice(0, 60) : prev;
            });
          })
          .catch(() => {});
      }
    }, 1500);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [followedArtists]);

  useEffect(() => {
    try {
      window.localStorage.setItem(PREFS_KEY, JSON.stringify(preferences));
    } catch {
      // Ignore storage quota issues
    }
  }, [preferences]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      try {
        window.localStorage.setItem(
          LISTENING_STORAGE_KEY,
          JSON.stringify(listeningEvents.slice(0, 500)),
        );
      } catch {
        // Ignore storage quota issues
      }
    }, 800);
    return () => window.clearTimeout(timer);
  }, [listeningEvents]);

  // Keep latest local snapshots in refs for clean Firebase sign-in hydration
  const localSnapshotRef = useRef({
    volume,
    eqPreset,
    eqGains,
    autoOpenLyricsOnPlay,
    preferences,
    playlists,
    favoriteIds,
    savedStreamTracks,
    followedArtists,
    allKnownTracks,
    listeningEvents,
  });
  localSnapshotRef.current = {
    volume,
    eqPreset,
    eqGains,
    autoOpenLyricsOnPlay,
    preferences,
    playlists,
    favoriteIds,
    savedStreamTracks,
    followedArtists,
    allKnownTracks,
    listeningEvents,
  };

  // Parse incoming share links (?friend=, ?track=, ?playlist=) once on boot
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const friendParam = normalizeFriendCodeParam(params.get('friend'));
    const fromParam = params.get('from')?.trim().slice(0, 50) || null;
    const trackParam = params.get('track')?.trim() || '';
    const ytParam = params.get('yt')?.trim() || '';
    const titleParam = params.get('title')?.trim().slice(0, 100) || '';
    const artistParam = params.get('artist')?.trim().slice(0, 80) || '';
    const albumParam = params.get('album')?.trim().slice(0, 80) || '';
    const coverParam = params.get('cover')?.trim() || '';
    const playlistParam = params.get('playlist')?.trim() || '';
    const tracksParam = params.get('tracks')?.trim() || '';

    let mutatedUrl = false;
    if (friendParam) {
      try {
        localStorage.setItem(
          PENDING_FRIEND_INVITE_KEY,
          JSON.stringify({ code: friendParam, fromName: fromParam, savedAt: Date.now() }),
        );
      } catch {
        // Ignore storage errors
      }
      setFriendInviteBanner({
        code: friendParam,
        fromName: fromParam,
        status: 'needs_auth',
      });
      params.delete('friend');
      params.delete('from');
      mutatedUrl = true;
    } else {
      try {
        const rawPending = localStorage.getItem(PENDING_FRIEND_INVITE_KEY);
        if (rawPending) {
          const parsed = JSON.parse(rawPending) as { code?: string; fromName?: string | null; savedAt?: number };
          const code = normalizeFriendCodeParam(parsed?.code);
          if (code && (!parsed.savedAt || Date.now() - parsed.savedAt < 86_400_000)) {
            setFriendInviteBanner({
              code,
              fromName: typeof parsed.fromName === 'string' ? parsed.fromName : null,
              status: 'needs_auth',
            });
          } else {
            localStorage.removeItem(PENDING_FRIEND_INVITE_KEY);
          }
        }
      } catch {
        // Ignore malformed cache
      }
    }

    if ((trackParam || ytParam) && titleParam) {
      const validYt = /^[A-Za-z0-9_-]{8,16}$/.test(ytParam) ? ytParam : undefined;
      const safeCover = /^https:\/\//i.test(coverParam) ? coverParam : '/pwa-512x512.png';
      setSharedTrackBanner({
        id: validYt ? `yt-${validYt}` : trackParam || `shared-${Date.now()}`,
        title: titleParam,
        artist: artistParam || 'Artista',
        album: albumParam || titleParam,
        genre: 'Música',
        year: new Date().getFullYear(),
        durationSec: 210,
        coverUrl: safeCover,
        sourceType: 'stream',
        streamProvider: 'YouTube Music',
        isPreview: false,
        formatLabel: 'HD',
        sampleRateLabel: 'Audio HD · Completa',
        ...(validYt ? { ytVideoId: validYt } : {}),
      });
      params.delete('track');
      params.delete('yt');
      params.delete('title');
      params.delete('artist');
      params.delete('album');
      params.delete('cover');
      mutatedUrl = true;
    }

    if (playlistParam && tracksParam) {
      const parsedPlaylist = parseSharedPlaylistParams(playlistParam, tracksParam);
      if (parsedPlaylist) {
        setSharedPlaylistBanner(parsedPlaylist);
      }
      params.delete('playlist');
      params.delete('tracks');
      params.delete('cover');
      mutatedUrl = true;
    }

    if (mutatedUrl) {
      const nextQs = params.toString();
      const nextUrl = `${window.location.pathname}${nextQs ? `?${nextQs}` : ''}${window.location.hash}`;
      try {
        window.history.replaceState({}, '', nextUrl);
      } catch {
        // Ignore history restriction
      }
    }
  }, []);

  // Automatically process pending friend invite once signed in
  useEffect(() => {
    if (!authReady || !currentUser || !friendInviteBanner) return;
    if (friendInviteBanner.status !== 'needs_auth') return;
    const code = friendInviteBanner.code;
    if (processingFriendCodeRef.current === code) return;
    processingFriendCodeRef.current = code;

    let cancelled = false;
    setFriendInviteBanner((prev) => (prev ? { ...prev, status: 'adding' } : prev));

    void (async () => {
      try {
        const target = await lookupUserForFriend(code);
        if (cancelled) return;
        if (!target) {
          try {
            localStorage.removeItem(PENDING_FRIEND_INVITE_KEY);
          } catch {
            // ignore
          }
          setFriendInviteBanner({
            code,
            fromName: friendInviteBanner.fromName,
            status: 'error',
            message: 'No encontramos esa cuenta todavía. Pídele a tu amigo que abra MeloDix una vez.',
          });
          return;
        }
        const outcome = await sendFriendRequest(currentUser, target);
        if (cancelled) return;
        try {
          localStorage.removeItem(PENDING_FRIEND_INVITE_KEY);
        } catch {
          // ignore
        }
        const messages: Record<typeof outcome, string> = {
          sent: `Solicitud de amistad enviada a ${target.displayName}.`,
          accepted_mutual: `¡Conectados! Ya sois amigos con ${target.displayName}.`,
          already_friends: `${target.displayName} ya está en tu lista de amigos.`,
          already_pending: `Ya tienes una solicitud pendiente con ${target.displayName}.`,
        };
        setFriendInviteBanner({
          code,
          fromName: target.displayName,
          status: outcome,
          message: messages[outcome],
        });
      } catch (err) {
        if (cancelled) return;
        try {
          localStorage.removeItem(PENDING_FRIEND_INVITE_KEY);
        } catch {
          // ignore
        }
        setFriendInviteBanner({
          code,
          fromName: friendInviteBanner.fromName,
          status: 'error',
          message: err instanceof Error ? err.message : 'No se pudo completar la solicitud de amistad.',
        });
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [authReady, currentUser, friendInviteBanner]);

  // Subscribe to Firebase Auth & hydrate cross-device state
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (user) => {
      setCurrentUser(user);
      setAuthReady(true);
      if (!user) {
        cloudHydratedUidRef.current = null;
        setCloudSyncing(false);
        setCloudSyncError('');
        return;
      }

      if (cloudHydratedUidRef.current === user.uid) return;
      setCloudSyncing(true);
      setCloudSyncError('');

      const initialSnap = localSnapshotRef.current;
      void ensureAndLoadUserCloudData(user, {
        volume: initialSnap.volume,
        eqPreset: initialSnap.eqPreset,
        eqGains: initialSnap.eqGains,
        autoOpenLyricsOnPlay: initialSnap.autoOpenLyricsOnPlay,
        appPreferences: initialSnap.preferences,
      })
        .then((cloud) => {
          if (cloud.skipped) {
            cloudHydratedUidRef.current = user.uid;
            if (dirtyListenEventsRef.current.size > 0) {
              void flushDirtyDailyLogs('login_merge');
            }
            return;
          }
          const snap = localSnapshotRef.current;

          if (cloud.preferences) {
            skipNextPrefsSyncRef.current = true;
            setVolume(cloud.preferences.volume);
            setEqPreset(cloud.preferences.eqPreset);
            setEqGains(cloud.preferences.eqGains);
            const cloudAppPrefs = cloud.preferences.appPreferences;
            if (cloudAppPrefs) {
              setPreferences((prev) => ({
                ...prev,
                ...cloudAppPrefs,
                autoOpenLyricsOnPlay:
                  typeof cloudAppPrefs.autoOpenLyricsOnPlay === 'boolean'
                    ? cloudAppPrefs.autoOpenLyricsOnPlay
                    : cloud.preferences!.autoOpenLyricsOnPlay,
              }));
              if (cloudAppPrefs.accentTheme) {
                applyAccentTheme(cloudAppPrefs.accentTheme);
              }
            } else {
              // Backfill existing accounts created before v1.55 with this device's preferences once
              setPreferences((prev) => ({
                ...prev,
                autoOpenLyricsOnPlay: cloud.preferences!.autoOpenLyricsOnPlay,
              }));
              void syncUserPreferences(user.uid, {
                volume: cloud.preferences.volume,
                eqPreset: cloud.preferences.eqPreset,
                eqGains: cloud.preferences.eqGains,
                autoOpenLyricsOnPlay: cloud.preferences.autoOpenLyricsOnPlay,
                appPreferences: {
                  ...snap.preferences,
                  autoOpenLyricsOnPlay: cloud.preferences.autoOpenLyricsOnPlay,
                },
              }).catch(() => {});
            }
            engineRef.current?.setVolume(cloud.preferences.volume);
            engineRef.current?.setEqGains(cloud.preferences.eqGains);
          }

          // Merge favorites
          const mergedFavs = Array.from(new Set([...cloud.favoriteIds, ...snap.favoriteIds]));
          setFavoriteIds(mergedFavs);
          const mergedFavSet = new Set(mergedFavs);

          // Merge playlists (keep cloud playlists + upload any local custom or track-bearing playlists)
          const defaultIds = new Set(DEFAULT_PLAYLISTS.map((p) => p.id));
          const cloudPlMap = new Map(cloud.playlists.map((p) => [p.id, p]));
          const mergedPlaylists = [...cloud.playlists];
          for (const localPl of snap.playlists) {
            const existingCloud = cloudPlMap.get(localPl.id);
            if (!existingCloud) {
              const isCustom = !defaultIds.has(localPl.id);
              if (localPl.trackIds.length > 0 || isCustom || cloud.playlists.length === 0) {
                mergedPlaylists.push(localPl);
                if (localPl.trackIds.length > 0 || isCustom) {
                  void syncPlaylistUpsert(user.uid, localPl, true).catch((err) => {
                    console.error('Error subiendo playlist local a Firestore:', err);
                  });
                }
              }
            } else {
              const missingInCloud = localPl.trackIds.filter(
                (id) => !existingCloud.trackIds.includes(id),
              );
              if (missingInCloud.length > 0) {
                const unionIds = Array.from(
                  new Set([...existingCloud.trackIds, ...localPl.trackIds]),
                );
                const mergedPl = { ...existingCloud, trackIds: unionIds };
                const idx = mergedPlaylists.findIndex((p) => p.id === localPl.id);
                if (idx >= 0) mergedPlaylists[idx] = mergedPl;
                void syncPlaylistUpsert(user.uid, mergedPl, false).catch((err) => {
                  console.error('Error fusionando playlist en Firestore:', err);
                });
              }
            }
          }
          if (mergedPlaylists.length > 0) {
            setPlaylists(mergedPlaylists);
          }

          // Merge saved tracks & upload any track referenced by playlists or favorites that is missing in cloud
          const trackMap = new Map<string, Track>();
          for (const t of cloud.savedTracks) trackMap.set(t.id, t);
          for (const t of snap.savedStreamTracks) {
            if (!trackMap.has(t.id)) trackMap.set(t.id, t);
          }

          const knownTrackMap = new Map<string, Track>();
          for (const t of snap.allKnownTracks) knownTrackMap.set(t.id, t);
          for (const t of snap.savedStreamTracks) knownTrackMap.set(t.id, t);

          const cloudTrackIds = new Set(cloud.savedTracks.map((t) => t.id));
          const neededInCloudIds = new Set<string>(mergedFavs);
          for (const pl of mergedPlaylists) {
            for (const tid of pl.trackIds) {
              neededInCloudIds.add(tid);
            }
          }

          for (const tid of neededInCloudIds) {
            const localFound = knownTrackMap.get(tid);
            if (localFound && !trackMap.has(tid) && localFound.sourceType === 'stream') {
              trackMap.set(tid, localFound);
            }
            if (!cloudTrackIds.has(tid) && localFound) {
              void syncSavedTrack(user.uid, localFound, mergedFavSet.has(tid)).catch((err) => {
                console.error('Error subiendo canción de playlist/favoritos a Firestore:', err);
              });
            }
          }
          setSavedStreamTracks(Array.from(trackMap.values()));

          // Merge listening history (recent dailyPlayLogs + legacy migration + local + pending dirty queue)
          const evMap = new Map<string, ListeningEvent>();
          for (const ev of cloud.listeningEvents) {
            const prev = evMap.get(ev.id);
            if (!prev || ev.listenedSec > prev.listenedSec) evMap.set(ev.id, ev);
          }
          const recentCutoff = cloud.recentCutoffDateKey ?? '';
          const missingInCloud: ListeningEvent[] = [];
          const checkAndMergeLocal = (ev: ListeningEvent) => {
            const cloudPrev = evMap.get(ev.id);
            if (!cloudPrev || ev.listenedSec > cloudPrev.listenedSec) {
              evMap.set(ev.id, ev);
              // Only re-upload events inside the fetched startup window (older days weren't downloaded yet)
              if (ev.listenedSec >= 8 && (!recentCutoff || ev.dateKey >= recentCutoff)) {
                missingInCloud.push(ev);
              }
            }
          };
          for (const ev of snap.listeningEvents) checkAndMergeLocal(ev);
          for (const ev of dirtyListenEventsRef.current.values()) {
            const cloudPrev = evMap.get(ev.id);
            if (!cloudPrev || ev.listenedSec > cloudPrev.listenedSec) {
              evMap.set(ev.id, ev);
              if (ev.listenedSec >= 8) missingInCloud.push(ev);
            }
          }

          // Queue offline/unsynced events into a single daily batch instead of 1 write per song
          if (missingInCloud.length > 0) {
            const sortedMissing = [...missingInCloud]
              .sort((a, b) => b.playedAtMs - a.playedAtMs)
              .slice(0, 200);
            for (const ev of sortedMissing) {
              dirtyListenEventsRef.current.set(ev.id, ev);
            }
            persistDirtyListenEvents();
          }

          const mergedEvents = Array.from(evMap.values())
            .sort((a, b) => b.playedAtMs - a.playedAtMs)
            .slice(0, 500);
          setListeningEvents(mergedEvents);

          // Merge followed artists
          const followedMap = new Map<string, FollowedArtist>();
          for (const fa of cloud.followedArtists) followedMap.set(fa.id, fa);
          for (const fa of snap.followedArtists) {
            if (!followedMap.has(fa.id)) {
              followedMap.set(fa.id, fa);
              void syncFollowedArtistUpsert(user.uid, fa).catch(() => {});
            }
          }
          const mergedFollowed = Array.from(followedMap.values())
            .sort((a, b) => b.followedAtMs - a.followedAtMs)
            .slice(0, 200);
          setFollowedArtists(mergedFollowed);

          cloudHydratedUidRef.current = user.uid;
          if (dirtyListenEventsRef.current.size > 0) {
            void flushDirtyDailyLogs('login_merge');
          }
        })
        .catch((err) => {
          console.error('Error cargando datos de Firestore:', err);
          setCloudSyncError(
            'No se pudo sincronizar con Firestore. Revisa tu conexión o que las reglas de Firestore estén publicadas.',
          );
        })
        .finally(() => {
          setCloudSyncing(false);
        });
    });
    return () => unsub();
  }, []);

  const isBgPaused = useVisibilityPause(90_000);

  // Together friend identity + incoming friend requests & room/playlist invitations (paused after 90s in background)
  useEffect(() => {
    if (!currentUser) {
      setIncomingInvites([]);
      setIncomingFriendRequests([]);
      setTogetherRulesMissing(false);
      setActiveSyncedRoomId(null);
      activeSyncedRoomRef.current = null;
      syncedRoomQueueRef.current = [];
      return;
    }
    if (isBgPaused) return;

    setTogetherRulesMissing(false);
    const onTogetherPermError = (err: Error) => {
      if (err.message.toLowerCase().includes('permission')) {
        setTogetherRulesMissing(true);
      }
    };

    void publishFriendIdentity(currentUser).catch(() => {});
    const unsubInvites = subscribeIncomingInvites(
      currentUser.uid,
      setIncomingInvites,
      onTogetherPermError,
    );
    const unsubFriendReqs = subscribeIncomingFriendRequests(
      currentUser.uid,
      setIncomingFriendRequests,
      onTogetherPermError,
    );

    return () => {
      unsubInvites();
      unsubFriendReqs();
    };
  }, [currentUser, isBgPaused]);

  // Lazy-load full 90-day listening history only when opening/hovering Stats or Wrapped
  const ensureFullListeningHistory = useCallback(() => {
    const uid = currentUserRef.current?.uid;
    if (!uid || fullHistoryRequestedUidRef.current === uid) return;
    fullHistoryRequestedUidRef.current = uid;
    void loadFullDailyPlayLogs(uid)
      .then((cloudEvents) => {
        if (!cloudEvents || cloudEvents.length === 0) return;
        setListeningEvents((prev) => {
          const map = new Map<string, ListeningEvent>();
          for (const ev of cloudEvents) {
            const existing = map.get(ev.id);
            if (!existing || ev.listenedSec > existing.listenedSec) map.set(ev.id, ev);
          }
          for (const ev of prev) {
            const existing = map.get(ev.id);
            if (!existing || ev.listenedSec > existing.listenedSec) map.set(ev.id, ev);
          }
          for (const ev of dirtyListenEventsRef.current.values()) {
            const existing = map.get(ev.id);
            if (!existing || ev.listenedSec > existing.listenedSec) map.set(ev.id, ev);
          }
          return Array.from(map.values())
            .sort((a, b) => b.playedAtMs - a.playedAtMs)
            .slice(0, 1200);
        });
      })
      .catch(() => {
        fullHistoryRequestedUidRef.current = null;
      });
  }, []);

  const handlePrefetchView = useCallback(
    (viewType: NavView['type']) => {
      if (viewType === 'stats') {
        void loadStatsView();
        ensureFullListeningHistory();
      } else if (viewType === 'wrapped') {
        void loadWrappedView();
        ensureFullListeningHistory();
      }
    },
    [ensureFullListeningHistory],
  );

  useEffect(() => {
    if (activeView.type === 'stats' || activeView.type === 'wrapped') {
      ensureFullListeningHistory();
    }
  }, [activeView.type, ensureFullListeningHistory]);

  // Debounced + deduplicated cloud preferences sync (saves writes when sliding volume/EQ or repeating values)
  useEffect(() => {
    if (!currentUser || cloudHydratedUidRef.current !== currentUser.uid) return;
    const sig = JSON.stringify({
      uid: currentUser.uid,
      volume,
      eqPreset,
      eqGains,
      autoOpenLyricsOnPlay,
      preferences,
    });
    if (skipNextPrefsSyncRef.current) {
      skipNextPrefsSyncRef.current = false;
      lastSyncedPrefsSigRef.current = sig;
      return;
    }
    if (lastSyncedPrefsSigRef.current === sig) return;
    const timer = window.setTimeout(() => {
      lastSyncedPrefsSigRef.current = sig;
      void syncUserPreferences(currentUser.uid, {
        volume,
        eqPreset,
        eqGains,
        autoOpenLyricsOnPlay,
        appPreferences: preferences,
      }).catch(() => {
        if (lastSyncedPrefsSigRef.current === sig) {
          lastSyncedPrefsSigRef.current = '';
        }
      });
    }, 3000);
    return () => window.clearTimeout(timer);
  }, [currentUser, volume, eqPreset, eqGains, autoOpenLyricsOnPlay, preferences]);

  // Real-time listening tracker (persists locally every 5s; syncs to Firestore in 1 daily doc every 45m or on minimize/close)
  const DIRTY_LISTEN_EVENTS_KEY = 'melodix_dirty_listen_events_v1';
  const DAILY_SYNC_INTERVAL_MS = 45 * 60 * 1000;
  const BACKGROUND_SYNC_THROTTLE_MS = 60 * 1000;

  const dirtyListenEventsRef = useRef<Map<string, ListeningEvent>>(
    (() => {
      const m = new Map<string, ListeningEvent>();
      if (typeof window === 'undefined') return m;
      try {
        const raw = window.localStorage.getItem(DIRTY_LISTEN_EVENTS_KEY);
        if (!raw) return m;
        const parsed = JSON.parse(raw) as unknown;
        if (Array.isArray(parsed)) {
          for (const item of parsed.slice(0, 200)) {
            if (
              item &&
              typeof item === 'object' &&
              typeof (item as ListeningEvent).id === 'string' &&
              typeof (item as ListeningEvent).trackId === 'string' &&
              typeof (item as ListeningEvent).listenedSec === 'number'
            ) {
              m.set((item as ListeningEvent).id, item as ListeningEvent);
            }
          }
        }
      } catch {
        // Ignore corrupted dirty queue
      }
      return m;
    })(),
  );
  const dailySyncInFlightRef = useRef(false);
  const lastDailySyncAtRef = useRef(0);

  const persistDirtyListenEvents = useCallback(() => {
    if (typeof window === 'undefined') return;
    try {
      const list = Array.from(dirtyListenEventsRef.current.values())
        .sort((a, b) => b.playedAtMs - a.playedAtMs)
        .slice(0, 200);
      if (list.length === 0) {
        window.localStorage.removeItem(DIRTY_LISTEN_EVENTS_KEY);
      } else {
        window.localStorage.setItem(DIRTY_LISTEN_EVENTS_KEY, JSON.stringify(list));
      }
    } catch {
      // Ignore storage quota errors
    }
  }, []);

  const flushDirtyDailyLogs = useCallback(
    async (reason: 'periodic' | 'background' | 'unload' | 'login_merge') => {
      const uid = currentUserRef.current?.uid;
      if (!uid || cloudHydratedUidRef.current !== uid) return;
      if (dirtyListenEventsRef.current.size === 0 || dailySyncInFlightRef.current) return;

      const now = Date.now();
      if (reason === 'background' && now - lastDailySyncAtRef.current < BACKGROUND_SYNC_THROTTLE_MS) {
        return;
      }

      const snapshotMap = new Map(dirtyListenEventsRef.current);
      const batch = Array.from(snapshotMap.values());
      dailySyncInFlightRef.current = true;
      try {
        await syncDailyListeningEvents(uid, batch);
        lastDailySyncAtRef.current = Date.now();
        // Only clear events whose listenedSec has not grown while upload was in flight
        for (const [id, sentEv] of snapshotMap.entries()) {
          const cur = dirtyListenEventsRef.current.get(id);
          if (cur && cur.listenedSec <= sentEv.listenedSec) {
            dirtyListenEventsRef.current.delete(id);
          }
        }
        persistDirtyListenEvents();
      } catch {
        // Keep events in dirty queue so next flush retries cleanly
      } finally {
        dailySyncInFlightRef.current = false;
      }
    },
    [persistDirtyListenEvents],
  );

  const activeListenSessionRef = useRef<{
    eventId: string;
    track: Track;
    startedAtMs: number;
    lastTickMs: number;
    accumulatedSec: number;
    lastLocalSavedSec: number;
    lastCloudSec: number;
    createdInCloud: boolean;
    cloudInFlight: boolean;
    queuedCloudEvent: { uid: string; event: ListeningEvent } | null;
  } | null>(null);

  const flushListeningSession = useCallback(
    (forceSave: boolean) => {
      const session = activeListenSessionRef.current;
      if (!session) return;
      const roundedSec = Math.round(session.accumulatedSec);
      if (roundedSec < 5) return;

      const eventRecord: ListeningEvent = {
        id: session.eventId,
        trackId: session.track.id,
        title: session.track.title,
        artist: session.track.artist,
        album: session.track.album || session.track.title,
        genre: normalizeMusicGenre(session.track.genre, session.track),
        ...(session.track.coverUrl ? { coverUrl: session.track.coverUrl } : {}),
        durationSec: session.track.durationSec || 180,
        listenedSec: roundedSec,
        dateKey: toLocalDateKey(session.startedAtMs),
        hour: new Date(session.startedAtMs).getHours(),
        playedAtMs: session.startedAtMs,
      };

      if (forceSave || roundedSec - session.lastLocalSavedSec >= 5) {
        session.lastLocalSavedSec = roundedSec;
        setListeningEvents((prev) => {
          const idx = prev.findIndex((e) => e.id === eventRecord.id);
          if (idx >= 0) {
            const updated = [...prev];
            updated[idx] = eventRecord;
            return updated;
          }
          return [eventRecord, ...prev].slice(0, 500);
        });
      }

      // Queue into daily dirty batch (0 immediate Firestore writes on track change/pause)
      if (roundedSec >= 8 && roundedSec > session.lastCloudSec) {
        session.lastCloudSec = roundedSec;
        dirtyListenEventsRef.current.set(eventRecord.id, eventRecord);
        if (forceSave) {
          persistDirtyListenEvents();
        }
      }
    },
    [persistDirtyListenEvents],
  );

  useEffect(() => {
    if (!isPlaying || !currentTrack || !preferences.trackListeningStats) {
      flushListeningSession(true);
      return;
    }

    const existing = activeListenSessionRef.current;
    if (!existing || existing.track.id !== currentTrack.id) {
      if (existing) {
        flushListeningSession(true);
      }
      const now = Date.now();
      activeListenSessionRef.current = {
        eventId: `ev_${now}_${Math.random().toString(36).slice(2, 7)}`,
        track: currentTrack,
        startedAtMs: now,
        lastTickMs: now,
        accumulatedSec: 0,
        lastLocalSavedSec: 0,
        lastCloudSec: 0,
        createdInCloud: false,
        cloudInFlight: false,
        queuedCloudEvent: null,
      };
    } else {
      existing.lastTickMs = Date.now();
      existing.track = currentTrack;
    }

    const interval = window.setInterval(() => {
      const session = activeListenSessionRef.current;
      if (!session) return;
      const now = Date.now();
      const deltaSec = Math.min(2, Math.max(0, (now - session.lastTickMs) / 1000));
      session.lastTickMs = now;
      session.accumulatedSec += deltaSec;
      flushListeningSession(false);
    }, 1000);

    return () => {
      window.clearInterval(interval);
    };
  }, [isPlaying, currentTrack, preferences.trackListeningStats, flushListeningSession]);

  const patchTrackEverywhereRef = useRef<(patched: Track) => void>(() => {});
  const persistResolvedCacheEntryRef = useRef<(trackId: string, patch: Partial<Track>) => void>(() => {});

  useEffect(() => {
    const flushUnload = () => {
      flushListeningSession(true);
      void flushDirtyDailyLogs('unload');
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        flushListeningSession(true);
        void flushDirtyDailyLogs('background');
        // When leaving the app on mobile web or native APK while playing via YouTube iframe,
        // hand off to a direct audio stream so the OS does not suspend audio.
        // On desktop browsers, YouTube iframe audio keeps playing smoothly in background tabs,
        // so swapping players on tab switch is unnecessary and can reset playback to 0:00.
        const activeTrack = currentTrackRef.current;
        const isNativeApp = isCapacitorNative();
        const isMobileBrowser =
          typeof navigator !== 'undefined' &&
          (/Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent) ||
            (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1));
        if (
          activeTrack &&
          isPlayingRef.current &&
          (isMobileBrowser || isNativeApp) &&
          engineRef.current?.getActiveMode() === 'youtube'
        ) {
          const targetId = activeTrack.id;
          const skipInBackground = () => {
            // On native Android APK, MeloDixWebView + MeloDixMediaService keep YouTube iframe audio alive
            // in the background and with the screen locked — never skip the user's song!
            if (isNativeApp) return;
            if (
              document.visibilityState !== 'hidden' ||
              !isPlayingRef.current ||
              currentTrackIdRef.current !== targetId
            ) {
              return;
            }
            if (bgSkipStreakRef.current < MAX_BG_SKIPS) {
              bgSkipStreakRef.current += 1;
              advanceRef.current('next', true);
            } else {
              setIsAudioBuffering(false);
            }
          };

          const cachedPatch = resolvedTrackCacheRef.current.get(targetId);
          const candidateRaw: Track = cachedPatch ? { ...activeTrack, ...cachedPatch } : activeTrack;
          const candidate: Track = stripUnplayableSignedYtUrl(candidateRaw, isNativeApp);
          if (candidate.streamUrl) {
            if (!engineRef.current.tryUpgradeToDirectStream(candidate)) {
              skipInBackground();
            }
          } else if (isStreamLookupRecentlyFailed(targetId)) {
            // On Android APK, keep playing in YouTube WebView; on web, skip cleanly
            skipInBackground();
          } else {
            // Backup stream wasn't cached yet — resolve it quickly on the fly, or skip cleanly
            const net = getNetworkQualityInfo();
            const resolveUrl = buildDirectStreamResolveUrl(activeTrack, {
              prefer: 'stream',
              quality: net.effectiveQuality,
              bitrate: net.recommendedBitrateKbps,
            });
            const controller = new AbortController();
            let settled = false;
            const failAndSkip = (markFailed: boolean) => {
              if (settled) return;
              settled = true;
              window.clearTimeout(timeoutId);
              if (markFailed) markStreamLookupFailed(targetId);
              skipInBackground();
            };
            const timeoutId = window.setTimeout(() => {
              controller.abort();
              failAndSkip(false);
            }, 9000);

            const resolveReq = fetch(resolveUrl, { signal: controller.signal })
              .then((res) => (res.ok ? res.json() : null))
              .catch(() => null);
            const ytAltIds = (activeTrack.altYtVideoIds ?? []).filter(
              (id): id is string => typeof id === 'string' && id.length > 0 && id !== activeTrack.ytVideoId,
            );
            // Only native ExoPlayer can send custom User-Agent headers for signed googlevideo.com URLs
            const ytStreamReq = isNativeApp && activeTrack.ytVideoId
              ? fetch(
                  `/api/music/yt-stream?${new URLSearchParams({
                    videoId: activeTrack.ytVideoId,
                    ...(ytAltIds.length > 0 ? { altVideoIds: ytAltIds.join(',') } : {}),
                    title: activeTrack.title,
                    artist: activeTrack.artist,
                    bitrate: String(getNetworkQualityInfo().recommendedBitrateKbps),
                  }).toString()}`,
                  { signal: controller.signal },
                )
                  .then((res) => (res.ok ? res.json() : null))
                  .catch(() => null)
              : Promise.resolve(null);

            const pickFirstStream = (
              requests: Array<
                Promise<{
                  streamUrl?: string;
                  streamUserAgent?: string;
                  streamProvider?: string;
                  loudnessDb?: number;
                  durationSec?: number;
                  formatLabel?: string;
                  sampleRateLabel?: string;
                } | null>
              >,
            ) =>
              new Promise<{
                streamUrl?: string;
                streamUserAgent?: string;
                streamProvider?: string;
                loudnessDb?: number;
                durationSec?: number;
                formatLabel?: string;
                sampleRateLabel?: string;
              } | null>((resolve) => {
                let remaining = requests.length;
                if (remaining === 0) {
                  resolve(null);
                  return;
                }
                let done = false;
                for (const req of requests) {
                  req
                    .then((data) => {
                      if (done) return;
                      if (data?.streamUrl) {
                        done = true;
                        resolve(data);
                        return;
                      }
                      remaining -= 1;
                      if (remaining === 0) {
                        done = true;
                        resolve(null);
                      }
                    })
                    .catch(() => {
                      if (done) return;
                      remaining -= 1;
                      if (remaining === 0) {
                        done = true;
                        resolve(null);
                      }
                    });
                }
              });

            void pickFirstStream([ytStreamReq, resolveReq])
              .then((resolved) => {
                if (settled) return;
                if (!resolved?.streamUrl) {
                  failAndSkip(true);
                  return;
                }
                settled = true;
                window.clearTimeout(timeoutId);
                controller.abort();
                streamLookupFailedRef.current.delete(targetId);
                const { patch, patched } = mergeResolvedStreamPatch(activeTrack, resolved);
                persistResolvedCacheEntryRef.current(targetId, patch);
                patchTrackEverywhereRef.current(patched);
                if (
                  document.visibilityState === 'hidden' &&
                  isPlayingRef.current &&
                  currentTrackIdRef.current === targetId &&
                  engineRef.current?.getActiveMode() === 'youtube'
                ) {
                  if (!engineRef.current.tryUpgradeToDirectStream(patched)) {
                    skipInBackground();
                  }
                }
              })
              .catch(() => {
                failAndSkip(false);
              });
          }
        }
      }
    };
    const periodicTimer = window.setInterval(() => {
      flushListeningSession(true);
      void flushDirtyDailyLogs('periodic');
    }, DAILY_SYNC_INTERVAL_MS);

    window.addEventListener('beforeunload', flushUnload);
    window.addEventListener('pagehide', flushUnload);
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      window.clearInterval(periodicTimer);
      window.removeEventListener('beforeunload', flushUnload);
      window.removeEventListener('pagehide', flushUnload);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [flushListeningSession, flushDirtyDailyLogs]);

  const rememberStreamTrack = useCallback((track: Track) => {
    if (track.sourceType !== 'stream') return;
    setSavedStreamTracks((prev) => (prev.some((t) => t.id === track.id) ? prev : [track, ...prev]));
  }, []);

  const handleToggleFavoriteTrack = useCallback(
    (track: Track) => {
      rememberStreamTrack(track);
      const willBeFav = !favoriteIds.includes(track.id);
      setFavoriteIds((prev) => toggleFavoriteId(prev, track.id));
      if (willBeFav) {
        setTrackAddedAtMap(recordTrackAddedTimestamps([track.id]));
      }
      const uid = currentUserRef.current?.uid;
      if (uid) {
        void syncSavedTrack(uid, track, willBeFav).catch((err) => {
          console.error('Error guardando favorito en Firestore:', err);
        });
      }
    },
    [favoriteIds, rememberStreamTrack],
  );

  const advanceRef = useRef<(direction: 'next' | 'prev', autoAdvance?: boolean) => void>(() => {});

  useEffect(() => {
    const engine = new SonataAudioEngine({
      onTimeUpdate: (sec) => {
        currentTimeSecRef.current = sec;
        const onLyrics = activeViewTypeRef.current === 'lyrics';
        if (onLyrics) {
          if (Math.abs(sec - lastUiTimeUpdateRef.current) >= 0.25 || sec < lastUiTimeUpdateRef.current) {
            lastUiTimeUpdateRef.current = sec;
            setPlaybackTimeSec(sec);
          }
          return;
        }
        const wholeSec = Math.floor(sec);
        if (wholeSec !== Math.floor(lastUiTimeUpdateRef.current)) {
          lastUiTimeUpdateRef.current = wholeSec;
          setPlaybackTimeSec(wholeSec);
        }
      },
      onTrackEnded: () => advanceRef.current('next', true),
      onDurationChange: (trackId, durationSec) => {
        setStreamSessionTracks((prev) => {
          const idx = prev.findIndex((t) => t.id === trackId);
          if (idx < 0 || prev[idx].durationSec === durationSec) return prev;
          const next = prev.slice();
          next[idx] = { ...prev[idx], durationSec };
          return next;
        });
        setSavedStreamTracks((prev) => {
          const idx = prev.findIndex((t) => t.id === trackId);
          if (idx < 0 || prev[idx].durationSec === durationSec) return prev;
          const next = prev.slice();
          next[idx] = { ...prev[idx], durationSec };
          return next;
        });
        setHomeFeed((prev) => {
          if (!prev) return prev;
          let changed = false;
          const patchArr = (arr: Track[]) => {
            const idx = arr.findIndex((t) => t.id === trackId);
            if (idx < 0 || arr[idx].durationSec === durationSec) return arr;
            changed = true;
            const next = arr.slice();
            next[idx] = { ...arr[idx], durationSec };
            return next;
          };
          const featured =
            prev.featured && prev.featured.id === trackId && prev.featured.durationSec !== durationSec
              ? ((changed = true), { ...prev.featured, durationSec })
              : prev.featured;
          const moreForYou = patchArr(prev.moreForYou);
          const mixes = patchArr(prev.mixes);
          const forgottenFavorites = patchArr(prev.forgottenFavorites);
          const charts = patchArr(prev.charts);
          const audius = patchArr(prev.audius);
          if (!changed) return prev;
          return {
            ...prev,
            featured,
            moreForYou,
            mixes,
            forgottenFavorites,
            charts,
            audius,
          };
        });
      },
      onNativeStreamError: (failedTrack) => {
        const isHiddenNow = typeof document !== 'undefined' && document.hidden;
        if (!isCapacitorNative() || currentTrackIdRef.current !== failedTrack.id) {
          engineRef.current?.fallbackNativeToWeb(failedTrack);
          return;
        }
        const failOrFallback = () => {
          if (currentTrackIdRef.current !== failedTrack.id) return;
          // On native Android APK, fall back to keep-alive YouTube WebView at the exact same second
          // instead of skipping the user's song when ExoPlayer fails.
          if (isCapacitorNative() && failedTrack.ytVideoId) {
            engineRef.current?.fallbackNativeToWeb(failedTrack);
            return;
          }
          if (isHiddenNow && isPlayingRef.current) {
            if (bgSkipStreakRef.current < MAX_BG_SKIPS) {
              bgSkipStreakRef.current += 1;
              advanceRef.current('next', true);
            } else {
              setIsAudioBuffering(false);
            }
            return;
          }
          engineRef.current?.fallbackNativeToWeb(failedTrack);
        };
        const retryCount = nativeRetryTriedRef.current.get(failedTrack.id) ?? 0;
        if (retryCount >= 2) {
          failOrFallback();
          return;
        }
        nativeRetryTriedRef.current.set(failedTrack.id, retryCount + 1);
        resolvedTrackCacheRef.current.delete(failedTrack.id);

        const failedUrl = failedTrack.streamUrl ?? '';
        const wasSaavn = failedUrl.includes('saavncdn');
        const wasOpus = (failedTrack.formatLabel || '').toLowerCase().includes('opus') || failedUrl.includes('mime=audio%2Fwebm');
        const net = getNetworkQualityInfo();
        const altIds = (failedTrack.altYtVideoIds ?? []).filter(
          (id): id is string => typeof id === 'string' && id.length > 0 && id !== failedTrack.ytVideoId,
        );
        const retryVideoId =
          retryCount === 1 && altIds.length > 0 ? altIds[0] : failedTrack.ytVideoId;
        const retryAlts = retryVideoId
          ? [failedTrack.ytVideoId, ...altIds].filter(
              (id): id is string => typeof id === 'string' && id.length > 0 && id !== retryVideoId,
            )
          : altIds;
        // Always keep the exact verified ytVideoId (or verified alternate) even when screen is off
        const retryUrl =
          retryVideoId && (retryCount === 0 || !wasSaavn)
            ? `/api/music/yt-stream?${new URLSearchParams({
                videoId: retryVideoId,
                ...(retryAlts.length > 0 ? { altVideoIds: retryAlts.join(',') } : {}),
                title: failedTrack.title,
                artist: failedTrack.artist,
                force: '1',
                bitrate: String(net.recommendedBitrateKbps),
                prefer: retryCount === 0 && wasSaavn ? 'yt' : retryCount === 1 ? 'yt' : 'saavn',
                ...(wasOpus || retryCount >= 1 ? { codec: 'aac' } : {}),
              }).toString()}`
            : `/api/music/resolve?${new URLSearchParams({
                title: failedTrack.title,
                artist: failedTrack.artist,
                prefer: 'stream',
                force: '1',
                quality: net.effectiveQuality,
                bitrate: String(net.recommendedBitrateKbps),
                codec: 'aac',
                ...(failedTrack.durationSec > 45 ? { duration: String(Math.round(failedTrack.durationSec)) } : {}),
              }).toString()}`;

        void fetch(retryUrl)
          .then((res) => (res.ok ? res.json() : null))
          .then(
            (
              alt: {
                streamUrl?: string;
                streamUserAgent?: string;
                ytVideoId?: string;
                durationSec?: number;
                loudnessDb?: number;
                formatLabel?: string;
                sampleRateLabel?: string;
              } | null,
            ) => {
              if (currentTrackIdRef.current !== failedTrack.id) return;
              if (alt?.streamUrl && alt.streamUrl !== failedTrack.streamUrl) {
                const patched: Track = {
                  ...failedTrack,
                  streamUrl: alt.streamUrl,
                  streamUserAgent: alt.streamUserAgent,
                  ytVideoId: alt.ytVideoId ?? failedTrack.ytVideoId,
                  durationSec:
                    alt.durationSec && alt.durationSec > 45
                      ? alt.durationSec
                      : failedTrack.durationSec,
                  ...(typeof alt.loudnessDb === 'number' && Number.isFinite(alt.loudnessDb)
                    ? { loudnessDb: alt.loudnessDb }
                    : {}),
                  formatLabel: alt.formatLabel ?? failedTrack.formatLabel,
                  sampleRateLabel: alt.sampleRateLabel ?? failedTrack.sampleRateLabel,
                };
                resolvedTrackCacheRef.current.set(failedTrack.id, {
                  streamUrl: patched.streamUrl,
                  streamUserAgent: patched.streamUserAgent,
                  ytVideoId: patched.ytVideoId,
                  durationSec: patched.durationSec,
                  ...(typeof patched.loudnessDb === 'number' ? { loudnessDb: patched.loudnessDb } : {}),
                  formatLabel: patched.formatLabel,
                  sampleRateLabel: patched.sampleRateLabel,
                });
                patchTrackEverywhere(patched);
                engineRef.current?.loadTrack(patched, true);
              } else {
                failOrFallback();
              }
            },
          )
          .catch(() => {
            failOrFallback();
          });
      },
      onBufferingChange: (buffering) => {
        setIsAudioBuffering(buffering);
      },
      onPlaybackStarted: (startedTrack) => {
        bgSkipStreakRef.current = 0;
        nativeRetryTriedRef.current.delete(startedTrack.id);
        setIsAudioBuffering(false);
        setBlockedTrackNotice((prev) => (prev && prev.trackId === startedTrack.id ? null : prev));
        if (startedTrack.ytVideoId && !startedTrack.streamUrl) {
          const prev = resolvedTrackCacheRef.current.get(startedTrack.id);
          if (prev?.ytVideoId !== startedTrack.ytVideoId) {
            persistResolvedCacheEntry(startedTrack.id, {
              ...prev,
              ytVideoId: startedTrack.ytVideoId,
              altYtVideoIds: startedTrack.altYtVideoIds ?? prev?.altYtVideoIds,
            });
          }
        }
        preloadQueueRef.current();
      },
      onRemoteStallFallback: (stalledTrack) => {
        if (currentTrackIdRef.current !== stalledTrack.id) return;
        const isHiddenNow = typeof document !== 'undefined' && document.hidden;
        if (remoteFallbackTriedRef.current.has(stalledTrack.id)) {
          if (isHiddenNow && isPlayingRef.current) {
            if (bgSkipStreakRef.current < MAX_BG_SKIPS) {
              bgSkipStreakRef.current += 1;
              advanceRef.current('next', true);
            } else {
              setIsAudioBuffering(false);
            }
          }
          return;
        }
        remoteFallbackTriedRef.current.add(stalledTrack.id);

        // While backgrounded on mobile/APK, never replace direct audio with a silent YouTube iframe;
        // try refreshing a direct stream URL quickly, and skip cleanly if this track still cannot play.
        if (isHiddenNow) {
          const resolveUrl = buildDirectStreamResolveUrl(stalledTrack, {
            prefer: 'stream',
            quality: 'data',
            bitrate: 96,
          });
          const controller = new AbortController();
          let settled = false;
          const failAndSkip = (markFailed: boolean) => {
            if (settled) return;
            settled = true;
            window.clearTimeout(timeoutId);
            if (markFailed) markStreamLookupFailed(stalledTrack.id);
            if (currentTrackIdRef.current !== stalledTrack.id) return;
            if (isCapacitorNative() && stalledTrack.ytVideoId) {
              engineRef.current?.fallbackNativeToWeb(stalledTrack);
              return;
            }
            if (isPlayingRef.current && bgSkipStreakRef.current < MAX_BG_SKIPS) {
              bgSkipStreakRef.current += 1;
              advanceRef.current('next', true);
            } else {
              setIsAudioBuffering(false);
            }
          };
          const timeoutId = window.setTimeout(() => {
            controller.abort();
            failAndSkip(false);
          }, 6500);

          void fetch(resolveUrl, { signal: controller.signal })
            .then((res) => (res.ok ? res.json() : null))
            .then((resolved: ResolvedStreamPayload | null) => {
              if (settled) return;
              if (currentTrackIdRef.current !== stalledTrack.id) {
                settled = true;
                window.clearTimeout(timeoutId);
                return;
              }
              const candidateUrl =
                resolved?.streamUrl && resolved.streamUrl !== stalledTrack.streamUrl
                  ? resolved.streamUrl
                  : stepDownStreamBitrate(stalledTrack.streamUrl ?? '') ?? null;
              if (candidateUrl) {
                settled = true;
                window.clearTimeout(timeoutId);
                streamLookupFailedRef.current.delete(stalledTrack.id);
                const { patch, patched } = mergeResolvedStreamPatch(
                  stalledTrack,
                  resolved ?? {},
                  candidateUrl,
                );
                persistResolvedCacheEntry(stalledTrack.id, patch);
                patchTrackEverywhere(patched);
                engineRef.current?.loadTrack(patched, isPlayingRef.current);
                return;
              }
              failAndSkip(true);
            })
            .catch(() => {
              failAndSkip(false);
            });
          return;
        }

        const failedSet = failedYtIdsRef.current.get(stalledTrack.id);
        const params = new URLSearchParams({
          title: stalledTrack.title,
          artist: stalledTrack.artist,
          prefer: failedSet && failedSet.size > 0 ? 'alt-yt' : 'yt',
        });
        if (stalledTrack.durationSec > 45) {
          params.set('duration', String(Math.round(stalledTrack.durationSec)));
        }
        if (failedSet && failedSet.size > 0) {
          params.set('exclude', Array.from(failedSet).join(','));
        }
        if (stalledTrack.collaborators && stalledTrack.collaborators.length > 0) {
          params.set('collab', stalledTrack.collaborators.join(','));
        }
        void fetch(`/api/music/resolve?${params.toString()}`)
          .then((res) => (res.ok ? res.json() : null))
          .then(
            (
              resolved: {
                ytVideoId?: string;
                altYtVideoIds?: string[];
                durationSec?: number;
                formatLabel?: string;
                sampleRateLabel?: string;
              } | null,
            ) => {
              if (currentTrackIdRef.current !== stalledTrack.id || !resolved?.ytVideoId) return;
              const patched: Track = {
                ...stalledTrack,
                ytVideoId: resolved.ytVideoId,
                altYtVideoIds: resolved.altYtVideoIds ?? stalledTrack.altYtVideoIds,
                streamUrl: undefined,
                durationSec:
                  resolved.durationSec && resolved.durationSec > 45
                    ? resolved.durationSec
                    : stalledTrack.durationSec,
                formatLabel: resolved.formatLabel ?? stalledTrack.formatLabel,
                sampleRateLabel: resolved.sampleRateLabel ?? stalledTrack.sampleRateLabel,
              };
              persistResolvedCacheEntry(stalledTrack.id, {
                ytVideoId: resolved.ytVideoId,
                altYtVideoIds: patched.altYtVideoIds,
                durationSec: patched.durationSec,
                formatLabel: patched.formatLabel,
                sampleRateLabel: patched.sampleRateLabel,
              });
              patchTrackEverywhere(patched);
              engineRef.current?.loadTrack(patched, isPlayingRef.current);
            },
          )
          .catch(() => {});
      },
      onYouTubeFallback: (failedYtTrack, failedVideoId) => {
        if (currentTrackIdRef.current !== failedYtTrack.id) return;

        let failedSet = failedYtIdsRef.current.get(failedYtTrack.id);
        if (!failedSet) {
          failedSet = new Set<string>();
          failedYtIdsRef.current.set(failedYtTrack.id, failedSet);
        }
        if (failedVideoId) failedSet.add(failedVideoId);
        if (!failedVideoId && failedYtTrack.ytVideoId) failedSet.add(failedYtTrack.ytVideoId);

        const markPlaybackBlocked = () => {
          if (currentTrackIdRef.current !== failedYtTrack.id) return;
          if (
            typeof document !== 'undefined' &&
            document.hidden &&
            isPlayingRef.current &&
            bgSkipStreakRef.current < MAX_BG_SKIPS
          ) {
            bgSkipStreakRef.current += 1;
            advanceRef.current('next', true);
            return;
          }
          const watchId = Array.from(failedSet!)[0] || failedYtTrack.ytVideoId || failedVideoId;
          engineRef.current?.pause();
          setIsPlaying(false);
          setBlockedTrackNotice({
            trackId: failedYtTrack.id,
            title: `${failedYtTrack.title} · ${failedYtTrack.artist}`,
            ytVideoId: watchId,
          });
        };

        const tryAlternateYouTube = () => {
          if (currentTrackIdRef.current !== failedYtTrack.id) return;
          const attempts = ytAltAttemptsRef.current.get(failedYtTrack.id) ?? 0;
          if (attempts >= 4) {
            markPlaybackBlocked();
            return;
          }
          ytAltAttemptsRef.current.set(failedYtTrack.id, attempts + 1);

          const cachedEntry = resolvedTrackCacheRef.current.get(failedYtTrack.id);
          const localCandidates = Array.from(
            new Set([
              ...(failedYtTrack.altYtVideoIds ?? []),
              ...(cachedEntry?.altYtVideoIds ?? []),
            ]),
          ).filter((id): id is string => typeof id === 'string' && id.length > 0 && !failedSet!.has(id));

          if (localCandidates.length > 0) {
            const nextVid = localCandidates[0];
            const remainingAlts = localCandidates.slice(1);
            const patched: Track = {
              ...failedYtTrack,
              streamUrl: undefined,
              ytVideoId: nextVid,
              altYtVideoIds: remainingAlts,
            };
            if (isCapacitorNative()) {
              const net = getNetworkQualityInfo();
              const ytParams = new URLSearchParams({
                videoId: nextVid,
                ...(remainingAlts.length > 0 ? { altVideoIds: remainingAlts.join(',') } : {}),
                title: failedYtTrack.title,
                artist: failedYtTrack.artist,
                bitrate: String(net.recommendedBitrateKbps),
                codec: 'aac',
              });
              void fetch(`/api/music/yt-stream?${ytParams.toString()}`)
                .then((res) => (res.ok ? res.json() : null))
                .then(
                  (
                    data: {
                      streamUrl?: string;
                      streamUserAgent?: string;
                      durationSec?: number;
                      loudnessDb?: number;
                      formatLabel?: string;
                      sampleRateLabel?: string;
                    } | null,
                  ) => {
                    if (currentTrackIdRef.current !== failedYtTrack.id) return;
                    if (data?.streamUrl) {
                      const directPatched: Track = {
                        ...patched,
                        streamUrl: data.streamUrl,
                        streamUserAgent: data.streamUserAgent,
                        durationSec:
                          data.durationSec && data.durationSec > 45
                            ? data.durationSec
                            : patched.durationSec,
                        ...(typeof data.loudnessDb === 'number' && Number.isFinite(data.loudnessDb)
                          ? { loudnessDb: data.loudnessDb }
                          : {}),
                        formatLabel: data.formatLabel ?? patched.formatLabel,
                        sampleRateLabel: data.sampleRateLabel ?? patched.sampleRateLabel,
                      };
                      resolvedTrackCacheRef.current.set(failedYtTrack.id, {
                        streamUrl: directPatched.streamUrl,
                        streamUserAgent: directPatched.streamUserAgent,
                        ytVideoId: nextVid,
                        altYtVideoIds: remainingAlts,
                        durationSec: directPatched.durationSec,
                        ...(typeof directPatched.loudnessDb === 'number'
                          ? { loudnessDb: directPatched.loudnessDb }
                          : {}),
                        formatLabel: directPatched.formatLabel,
                        sampleRateLabel: directPatched.sampleRateLabel,
                      });
                      patchTrackEverywhereRef.current(directPatched);
                      engineRef.current?.loadTrack(directPatched, isPlayingRef.current);
                    } else {
                      engineRef.current?.loadTrack(patched, isPlayingRef.current);
                    }
                  },
                )
                .catch(() => {
                  if (currentTrackIdRef.current !== failedYtTrack.id) return;
                  engineRef.current?.loadTrack(patched, isPlayingRef.current);
                });
              return;
            }
            engineRef.current?.loadTrack(patched, isPlayingRef.current);
            return;
          }

          const altParams = new URLSearchParams({
            title: failedYtTrack.title,
            artist: failedYtTrack.artist,
            prefer: 'alt-yt',
            exclude: Array.from(failedSet!).join(','),
          });
          if (failedYtTrack.durationSec > 45) {
            altParams.set('duration', String(Math.round(failedYtTrack.durationSec)));
          }
          if (failedYtTrack.collaborators && failedYtTrack.collaborators.length > 0) {
            altParams.set('collab', failedYtTrack.collaborators.join(','));
          }
          void fetch(`/api/music/resolve?${altParams.toString()}`)
            .then((res) => (res.ok ? res.json() : null))
            .then(
              (
                altResolved: {
                  ytVideoId?: string;
                  altYtVideoIds?: string[];
                  durationSec?: number;
                  formatLabel?: string;
                  sampleRateLabel?: string;
                } | null,
              ) => {
                if (currentTrackIdRef.current !== failedYtTrack.id) return;
                const nextVid = [
                  altResolved?.ytVideoId,
                  ...(altResolved?.altYtVideoIds ?? []),
                ].find((id): id is string => typeof id === 'string' && id.length > 0 && !failedSet!.has(id));
                if (!nextVid) {
                  markPlaybackBlocked();
                  return;
                }
                const remainingAlts = Array.from(
                  new Set(altResolved?.altYtVideoIds ?? []),
                ).filter((id) => id !== nextVid && !failedSet!.has(id));
                const patched: Track = {
                  ...failedYtTrack,
                  streamUrl: undefined,
                  ytVideoId: nextVid,
                  altYtVideoIds: remainingAlts,
                  durationSec:
                    altResolved?.durationSec && altResolved.durationSec > 45
                      ? altResolved.durationSec
                      : failedYtTrack.durationSec,
                  formatLabel: altResolved?.formatLabel ?? failedYtTrack.formatLabel,
                  sampleRateLabel: altResolved?.sampleRateLabel ?? failedYtTrack.sampleRateLabel,
                };
                engineRef.current?.loadTrack(patched, isPlayingRef.current);
              },
            )
            .catch(() => {
              markPlaybackBlocked();
            });
        };

        // Tier 1: Direct 320kbps MP4/AAC backup if already cached and not previously stalled
        const cached = resolvedTrackCacheRef.current.get(failedYtTrack.id);
        if (cached?.streamUrl && !remoteFallbackTriedRef.current.has(failedYtTrack.id)) {
          ytFallbackTriedRef.current.add(failedYtTrack.id);
          const patched: Track = { ...failedYtTrack, ...cached };
          patchTrackEverywhere(patched);
          engineRef.current?.loadTrack(patched, isPlayingRef.current);
          return;
        }

        // Tier 2: Try resolving direct MP4/AAC/SoundCloud/Audius stream once; if unavailable or already tried, jump straight to alternate YT upload
        if (!ytFallbackTriedRef.current.has(failedYtTrack.id) && !remoteFallbackTriedRef.current.has(failedYtTrack.id)) {
          ytFallbackTriedRef.current.add(failedYtTrack.id);
          const params = new URLSearchParams({
            title: failedYtTrack.title,
            artist: failedYtTrack.artist,
            prefer: 'stream',
          });
          if (failedYtTrack.durationSec > 45) {
            params.set('duration', String(Math.round(failedYtTrack.durationSec)));
          }
          if (failedYtTrack.collaborators && failedYtTrack.collaborators.length > 0) {
            params.set('collab', failedYtTrack.collaborators.join(','));
          }
          void fetch(`/api/music/resolve?${params.toString()}`)
            .then((res) => (res.ok ? res.json() : null))
            .then(
              (
                resolved: {
                  streamUrl?: string;
                  streamUserAgent?: string;
                  durationSec?: number;
                  formatLabel?: string;
                  sampleRateLabel?: string;
                } | null,
              ) => {
                if (currentTrackIdRef.current !== failedYtTrack.id) return;
                const durationMatches =
                  !(failedYtTrack.durationSec > 45) ||
                  !(resolved?.durationSec && resolved.durationSec > 45) ||
                  Math.abs(resolved.durationSec - failedYtTrack.durationSec) <= 28;
                if (resolved?.streamUrl && durationMatches && !remoteFallbackTriedRef.current.has(failedYtTrack.id)) {
                  const patch: Partial<Track> = {
                    streamUrl: resolved.streamUrl,
                    streamUserAgent: resolved.streamUserAgent,
                    durationSec:
                      resolved.durationSec && resolved.durationSec > 45
                        ? resolved.durationSec
                        : failedYtTrack.durationSec,
                    formatLabel: resolved.formatLabel ?? failedYtTrack.formatLabel,
                    sampleRateLabel: resolved.sampleRateLabel ?? failedYtTrack.sampleRateLabel,
                  };
                  const patched: Track = { ...failedYtTrack, ...patch };
                  persistResolvedCacheEntry(failedYtTrack.id, {
                    ...resolvedTrackCacheRef.current.get(failedYtTrack.id),
                    ...patch,
                  });
                  patchTrackEverywhere(patched);
                  engineRef.current?.loadTrack(patched, isPlayingRef.current);
                  return;
                }
                // Not available on direct providers with matching length — try alternate official video / lyrics upload
                tryAlternateYouTube();
              },
            )
            .catch(() => {
              tryAlternateYouTube();
            });
          return;
        }

        // Tier 3: Direct stream already checked — cycle through clean alternate YouTube uploads
        tryAlternateYouTube();
      },
    });
    engine.setVolume(volume);
    engine.setEq10Gains(audioProConfig.eq10Gains);
    engine.setCrossfadeSec(audioProConfig.crossfadeSec);
    engine.setNormalizeVolume(audioProConfig.normalizeVolume);
    engine.setDynamicProfile(audioProConfig.dynamicProfile);
    engine.setSkipSilence(audioProConfig.skipSilence);
    engine.setBassBoostDb(audioProConfig.bassBoostDb);
    engine.setVocalClarityDb(audioProConfig.vocalClarityDb);
    engine.setBalance(audioProConfig.balance);
    engine.setMonoMode(audioProConfig.monoMode);
    engine.setCrossfeed(audioProConfig.crossfeed);
    engine.setPlaybackRate(playbackRate);
    engineRef.current = engine;

    if (initialCueTrack && currentTrackIdRef.current === initialCueTrack.id) {
      engine.loadTrack(initialCueTrack, false);
    }

    // Pre-warm YouTube IFrame API (web/desktop) or native ExoPlayer cache + auth tokens (Android APK)
    const prewarmTimer = !isCapacitorNative()
      ? window.setTimeout(() => {
          engineRef.current?.prewarmYouTube();
        }, 300)
      : window.setTimeout(() => {
          warmupNativeAudioEngine();
          void import('./services/standaloneApi')
            .then((mod) => mod.warmupStandaloneAudio())
            .catch(() => {});
        }, 350);

    return () => {
      if (prewarmTimer !== null) {
        window.clearTimeout(prewarmTimer);
      }
      engine.dispose();
      engineRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const patchTrackEverywhere = useCallback((patched: Track) => {
    setStreamSessionTracks((prev) => {
      const idx = prev.findIndex((t) => t.id === patched.id);
      if (idx < 0 || prev[idx] === patched) return prev;
      const next = prev.slice();
      next[idx] = patched;
      return next;
    });
    setSavedStreamTracks((prev) => {
      const idx = prev.findIndex((t) => t.id === patched.id);
      if (idx < 0 || prev[idx] === patched) return prev;
      const next = prev.slice();
      next[idx] = patched;
      return next;
    });
    setHomeFeed((prev) => {
      if (!prev) return prev;
      let changed = false;
      const patchArr = (arr: Track[]) => {
        const idx = arr.findIndex((t) => t.id === patched.id);
        if (idx < 0 || arr[idx] === patched) return arr;
        changed = true;
        const next = arr.slice();
        next[idx] = patched;
        return next;
      };
      const featured =
        prev.featured && prev.featured.id === patched.id && prev.featured !== patched
          ? ((changed = true), patched)
          : prev.featured;
      const moreForYou = patchArr(prev.moreForYou);
      const mixes = patchArr(prev.mixes);
      const forgottenFavorites = patchArr(prev.forgottenFavorites);
      const charts = patchArr(prev.charts);
      const audius = patchArr(prev.audius);
      if (!changed) return prev;
      return {
        ...prev,
        featured,
        moreForYou,
        mixes,
        forgottenFavorites,
        charts,
        audius,
      };
    });
  }, []);

  const persistResolvedCacheEntry = useCallback((trackId: string, patch: Partial<Track>) => {
    resolvedTrackCacheRef.current.set(trackId, patch);
    if (resolvedTrackCacheRef.current.size > RESOLVED_CACHE_MAX_ENTRIES) {
      const oldestKey = resolvedTrackCacheRef.current.keys().next().value;
      if (oldestKey) resolvedTrackCacheRef.current.delete(oldestKey);
    }
    if (typeof window === 'undefined') return;
    if (resolvedCacheSaveTimerRef.current !== null) return;
    resolvedCacheSaveTimerRef.current = window.setTimeout(() => {
      resolvedCacheSaveTimerRef.current = null;
      try {
        const entries = serializeResolvedCache(resolvedTrackCacheRef.current);
        window.localStorage.setItem(RESOLVED_CACHE_STORAGE_KEY, JSON.stringify(entries));
      } catch {
        // Ignore quota errors
      }
    }, 1200);
  }, []);

  patchTrackEverywhereRef.current = patchTrackEverywhere;
  persistResolvedCacheEntryRef.current = persistResolvedCacheEntry;

  useEffect(() => {
    const native = isCapacitorNative();
    return registerBatchYtPrewarmer((incomingTracks) => {
      if (native) return;
      if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
      const missing = incomingTracks.filter((t) => {
        const cached = resolvedTrackCacheRef.current.get(t.id);
        if (cached?.ytVideoId || cached?.streamUrl) return false;
        const dir = getCachedTrackDirectoryIds(t.title, t.artist);
        if (dir?.ytVideoId) {
          persistResolvedCacheEntry(t.id, { ytVideoId: dir.ytVideoId });
          return false;
        }
        return true;
      });
      if (missing.length === 0) return;

      for (let offset = 0; offset < missing.length; offset += 20) {
        const chunk = missing.slice(offset, offset + 20);
        void fetch('/api/music/resolve-batch', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            prefer: 'yt',
            tracks: chunk.map((t) => ({
              id: t.id,
              title: t.title,
              artist: t.artist,
              durationSec: t.durationSec > 45 ? Math.round(t.durationSec) : undefined,
            })),
          }),
        })
          .then((res) => (res.ok ? res.json() : null))
          .then((data: { results?: Array<{ id?: string; ok?: boolean; resolved?: ResolvedStreamPayload }> } | null) => {
            if (!Array.isArray(data?.results)) return;
            const byId = new Map(chunk.map((t) => [t.id, t]));
            for (const item of data.results) {
              if (!item?.ok || !item.id || !item.resolved?.ytVideoId) continue;
              const base = byId.get(item.id);
              if (!base) continue;
              const { patch, patched } = mergeResolvedStreamPatch(base, item.resolved);
              persistResolvedCacheEntry(base.id, patch);
              patchTrackEverywhere(patched);
              void saveTrackDirectoryIds(patched, item.resolved);
            }
          })
          .catch(() => {
            // Silent best-effort pre-warm; clicking the track will still resolve on demand.
          });
      }
    });
  }, [patchTrackEverywhere, persistResolvedCacheEntry]);

  const fetchResolvedTrackPatch = useCallback(
    (track: Track): Promise<Track | null> => {
      if (track.sourceType !== 'stream') return Promise.resolve(track);
      const native = isCapacitorNative();
      if (track.streamUrl) return Promise.resolve(track);
      if (!native && track.ytVideoId) return Promise.resolve(track);

      const cachedPatch = resolvedTrackCacheRef.current.get(track.id);
      const dirCached = getCachedTrackDirectoryIds(track.title, track.artist);
      const baseWithIds = applyTrackDirectoryIds(
        cachedPatch ? { ...track, ...cachedPatch } : track,
        dirCached,
      );
      if (baseWithIds.streamUrl || (!native && baseWithIds.ytVideoId)) {
        return Promise.resolve(baseWithIds);
      }

      const existing = resolveInFlightRef.current.get(track.id);
      if (existing) return existing;

      let requestPromise: Promise<Track | null>;
      if (baseWithIds.ytVideoId && native) {
        const net = getNetworkQualityInfo();
        const altIds = (baseWithIds.altYtVideoIds ?? []).filter(
          (id): id is string => typeof id === 'string' && id.length > 0 && id !== baseWithIds.ytVideoId,
        );
        const ytParams = new URLSearchParams({
          videoId: baseWithIds.ytVideoId,
          ...(altIds.length > 0 ? { altVideoIds: altIds.join(',') } : {}),
          title: baseWithIds.title,
          artist: baseWithIds.artist,
          bitrate: String(net.recommendedBitrateKbps),
        });
        const applyDirectPatch = (data: ResolvedStreamPayload | null): Track | null => {
          if (!data?.streamUrl) return null;
          const { patch, patched } = mergeResolvedStreamPatch(baseWithIds, data);
          resolvedTrackCacheRef.current.set(track.id, patch);
          persistResolvedCacheEntry(track.id, patch);
          patchTrackEverywhere(patched);
          void saveTrackDirectoryIds(patched, data);
          return patched;
        };
        requestPromise = fetch(`/api/music/yt-stream?${ytParams.toString()}`)
          .then((res) => (res.ok ? res.json() : null))
          .then((data) => applyDirectPatch(data))
          .then(async (patched) => {
            if (patched) return patched;
            // On standalone Android APK, /api/music/yt-stream already raced primary YT, alt IDs, JioSaavn & SoundCloud in parallel.
            if (native) return null;
            const fbUrl = buildDirectStreamResolveUrl(baseWithIds, {
              prefer: 'stream',
              quality: net.effectiveQuality,
              bitrate: net.recommendedBitrateKbps,
              signal: net.isWeakSignal ? 'weak' : undefined,
            });
            const fbRes = await fetch(fbUrl).catch(() => null);
            const fbData = fbRes && fbRes.ok ? await fbRes.json().catch(() => null) : null;
            return applyDirectPatch(fbData);
          })
          .catch(() => null);
      } else {
        const net = getNetworkQualityInfo();
        requestPromise = (async () => {
          try {
            // Do not stall playback startup on a serial Firestore round-trip; warm it in background instead
            if (!dirCached) {
              void lookupTrackDirectoryIds(baseWithIds, 1500).catch(() => {});
            }
            const resolveUrl = buildDirectStreamResolveUrl(baseWithIds, {
              prefer: !native && isHiddenDocument() ? 'stream' : undefined,
              quality: net.effectiveQuality,
              bitrate: net.recommendedBitrateKbps,
              signal: net.isWeakSignal ? 'weak' : undefined,
            });
            const res = await fetch(resolveUrl);
            if (!res.ok) return null;
            const resolved = (await res.json()) as ResolvedStreamPayload | null;
            if (!resolved || (!resolved.ytVideoId && !resolved.streamUrl)) return null;
            const extractedIds = extractPermanentIdsFromResolved(resolved);
            const { patch, patched } = mergeResolvedStreamPatch(baseWithIds, {
              ...resolved,
              ...(extractedIds?.scTrackId ? { scTrackId: extractedIds.scTrackId } : {}),
              ...(extractedIds?.audiusId ? { audiusId: extractedIds.audiusId } : {}),
            });
            persistResolvedCacheEntry(track.id, patch);
            patchTrackEverywhere(patched);
            void saveTrackDirectoryIds(patched, resolved);
            return patched;
          } catch {
            return null;
          }
        })();
      }

      const wrapped = requestPromise.finally(() => {
        resolveInFlightRef.current.delete(track.id);
      });
      resolveInFlightRef.current.set(track.id, wrapped);
      return wrapped;
    },
    [patchTrackEverywhere, persistResolvedCacheEntry],
  );

  const primeStandbyNextTrack = useCallback((candidate: Track) => {
    if (nextQueuedTrackIdRef.current !== candidate.id) return;
    const safeCandidate = stripUnplayableSignedYtUrl(candidate, isCapacitorNative());
    if (!safeCandidate.streamUrl || !shouldAllowTempPreload()) return;
    const syncTempUrl = getTempCachedAudioUrlSync(safeCandidate.id);
    if (syncTempUrl) {
      engineRef.current?.preloadNextTrack({ ...safeCandidate, streamUrl: syncTempUrl });
      return;
    }
    const { effectiveQuality, recommendedBitrateKbps } = getNetworkQualityInfo();
    const adaptedUrl = pickStreamUrlForQuality(safeCandidate.streamUrl, effectiveQuality, recommendedBitrateKbps);
    engineRef.current?.preloadNextTrack(
      adaptedUrl !== safeCandidate.streamUrl ? { ...safeCandidate, streamUrl: adaptedUrl } : safeCandidate,
    );
  }, []);

  const prefetchTrack = useCallback(
    (track: Track, allowAudioBytes = true, allowFullTempCache = false) => {
      if (track.sourceType !== 'stream') return;
      const cachedPatch = resolvedTrackCacheRef.current.get(track.id);
      const rawEffectiveTrack: Track = cachedPatch ? { ...track, ...cachedPatch } : track;
      const effectiveTrack: Track = stripUnplayableSignedYtUrl(rawEffectiveTrack, isCapacitorNative());
      if (effectiveTrack.streamUrl) {
        if (allowAudioBytes) {
          const { effectiveQuality, recommendedBitrateKbps } = getNetworkQualityInfo();
          const adaptedUrl = pickStreamUrlForQuality(
            effectiveTrack.streamUrl,
            effectiveQuality,
            recommendedBitrateKbps,
          );
          const adaptedTrack: Track =
            adaptedUrl !== effectiveTrack.streamUrl
              ? { ...effectiveTrack, streamUrl: adaptedUrl }
              : effectiveTrack;
          engineRef.current?.preloadTrack(adaptedTrack);
          primeStandbyNextTrack(adaptedTrack);
          if (allowFullTempCache && currentTrackIdRef.current !== adaptedTrack.id) {
            void cacheTempAudioTrack(adaptedTrack);
          }
        }
        // If this track is currently playing in a YouTube iframe, seamlessly promote it to direct
        // <audio> while still in foreground so backgrounding/screen-lock never drops playback.
        if (
          !isCapacitorNative() &&
          isPlayingRef.current &&
          currentTrackIdRef.current === effectiveTrack.id &&
          engineRef.current?.getActiveMode() === 'youtube'
        ) {
          engineRef.current.tryUpgradeToDirectStream(effectiveTrack, {
            seamlessForeground: !isHiddenDocument(),
          });
        }
        return;
      }
      if (effectiveTrack.ytVideoId) {
        if (streamLookupTriedRef.current.has(effectiveTrack.id)) return;
        if (streamResolveInFlightRef.current.has(effectiveTrack.id)) return;
        streamLookupTriedRef.current.add(effectiveTrack.id);
        const net = getNetworkQualityInfo();
        const useFastYtRace = isCapacitorNative();
        const endpoint = useFastYtRace
          ? `/api/music/yt-stream?${new URLSearchParams({
              videoId: effectiveTrack.ytVideoId,
              ...(effectiveTrack.altYtVideoIds && effectiveTrack.altYtVideoIds.length > 0
                ? { altVideoIds: effectiveTrack.altYtVideoIds.join(',') }
                : {}),
              title: effectiveTrack.title,
              artist: effectiveTrack.artist,
              bitrate: String(net.recommendedBitrateKbps),
            }).toString()}`
          : buildDirectStreamResolveUrl(effectiveTrack, {
              prefer: 'stream',
              quality: net.effectiveQuality,
              bitrate: net.recommendedBitrateKbps,
              signal: net.isWeakSignal ? 'weak' : undefined,
            });
        const inflight = fetch(endpoint)
          .then((res) => (res.ok ? res.json() : null))
          .then((resolved: ResolvedStreamPayload | null) => {
            if (!resolved?.streamUrl) {
              markStreamLookupFailed(effectiveTrack.id);
              return null;
            }
            streamLookupFailedRef.current.delete(effectiveTrack.id);
            const { patch, patched } = mergeResolvedStreamPatch(effectiveTrack, resolved);
            persistResolvedCacheEntry(effectiveTrack.id, patch);
            patchTrackEverywhere(patched);
            if (allowAudioBytes && patched.streamUrl) {
              const { effectiveQuality, recommendedBitrateKbps } = getNetworkQualityInfo();
              const adaptedUrl = pickStreamUrlForQuality(
                patched.streamUrl,
                effectiveQuality,
                recommendedBitrateKbps,
              );
              const adaptedPatched: Track =
                adaptedUrl !== patched.streamUrl
                  ? { ...patched, streamUrl: adaptedUrl }
                  : patched;
              engineRef.current?.preloadTrack(adaptedPatched);
              primeStandbyNextTrack(adaptedPatched);
              if (allowFullTempCache && currentTrackIdRef.current !== adaptedPatched.id) {
                void cacheTempAudioTrack(adaptedPatched);
              }
            }
            // Proactively upgrade an active YouTube iframe track to direct HTML5 <audio>
            // (buffering silently until canplay when visible, or swapping right away if hidden)
            // so locking the screen or switching tabs never hits late autoplay blocks.
            if (
              !isCapacitorNative() &&
              isPlayingRef.current &&
              currentTrackIdRef.current === patched.id &&
              engineRef.current?.getActiveMode() === 'youtube'
            ) {
              const hiddenNow = isHiddenDocument();
              const isMobileBrowser =
                typeof navigator !== 'undefined' &&
                (/Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent) ||
                  (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1));
              if (!hiddenNow || isMobileBrowser) {
                const upgraded = engineRef.current.tryUpgradeToDirectStream(patched, {
                  seamlessForeground: !hiddenNow,
                });
                if (!upgraded && hiddenNow && isMobileBrowser && bgSkipStreakRef.current < MAX_BG_SKIPS) {
                  bgSkipStreakRef.current += 1;
                  advanceRef.current('next', true);
                }
              }
            }
            return resolved;
          })
          .catch(() => {
            markStreamLookupFailed(effectiveTrack.id);
            return null;
          })
          .finally(() => {
            streamResolveInFlightRef.current.delete(effectiveTrack.id);
          });
        streamResolveInFlightRef.current.set(effectiveTrack.id, inflight);
        return;
      }
      void fetchResolvedTrackPatch(effectiveTrack).then((patched) => {
        if (patched && allowAudioBytes && patched.streamUrl) {
          const { effectiveQuality, recommendedBitrateKbps } = getNetworkQualityInfo();
          const adaptedUrl = pickStreamUrlForQuality(
            patched.streamUrl,
            effectiveQuality,
            recommendedBitrateKbps,
          );
          const adaptedPatched: Track =
            adaptedUrl !== patched.streamUrl ? { ...patched, streamUrl: adaptedUrl } : patched;
          engineRef.current?.preloadTrack(adaptedPatched);
          primeStandbyNextTrack(adaptedPatched);
          if (allowFullTempCache && currentTrackIdRef.current !== adaptedPatched.id) {
            void cacheTempAudioTrack(adaptedPatched);
          }
        }
      });
    },
    [fetchResolvedTrackPatch, patchTrackEverywhere, persistResolvedCacheEntry, primeStandbyNextTrack],
  );

  const resolveAndLoadTrack = useCallback(
    (track: Track, autoPlay: boolean, skipOffline = false) => {
      const engine = engineRef.current;
      if (!engine) return;

      const native = isCapacitorNative();
      if (!skipOffline && hasOfflineTrack(track.id)) {
        void getOfflineTrackPlayback(track.id).then((offlineTrack) => {
          if (currentTrackIdRef.current !== track.id) return;
          if (offlineTrack) {
            engineRef.current?.loadTrack(offlineTrack, autoPlay);
            return;
          }
          // Corrupt or incomplete offline record: remove it and fall through to live stream resolution
          void removeOfflineTrack(track.id);
          resolveAndLoadTrack(track, autoPlay, true);
        });
        return;
      }

      const cachedPatch = resolvedTrackCacheRef.current.get(track.id);
      const dirCached = getCachedTrackDirectoryIds(track.title, track.artist);
      const rawEffectiveTrack: Track = applyTrackDirectoryIds(
        cachedPatch ? { ...track, ...cachedPatch } : track,
        dirCached,
      );
      const effectiveTrack: Track = stripUnplayableSignedYtUrl(rawEffectiveTrack, native);

      if (effectiveTrack.sourceType !== 'stream' || effectiveTrack.streamUrl) {
        if (effectiveTrack.sourceType === 'stream' && effectiveTrack.streamUrl) {
          const { effectiveQuality, recommendedBitrateKbps } = getNetworkQualityInfo();
          const adaptedUrl = pickStreamUrlForQuality(effectiveTrack.streamUrl, effectiveQuality, recommendedBitrateKbps);
          const adaptedTrack: Track =
            adaptedUrl !== effectiveTrack.streamUrl
              ? { ...effectiveTrack, streamUrl: adaptedUrl }
              : effectiveTrack;
          // Use synchronous in-memory blob lookup so mobile background `ended` -> `play()`
          // stays synchronous and is never blocked by an async CacheStorage promise!
          const syncTempUrl = getTempCachedAudioUrlSync(adaptedTrack.id);
          if (syncTempUrl) {
            engine.loadTrack(
              { ...adaptedTrack, streamUrl: syncTempUrl, formatLabel: `${adaptedTrack.formatLabel} · Caché` },
              autoPlay,
            );
            return;
          }
          engine.loadTrack(adaptedTrack, autoPlay);
          scheduleActiveTempCache(adaptedTrack);
          return;
        }
        engine.loadTrack(effectiveTrack, autoPlay);
        return;
      }

      const isHiddenNow = isHiddenDocument();

      if (effectiveTrack.ytVideoId && !native) {
        if (autoPlay && isHiddenNow) {
          // If we recently confirmed this track has no direct audio backup, skip immediately (0ms)
          if (isStreamLookupRecentlyFailed(effectiveTrack.id)) {
            if (isPlayingRef.current && bgSkipStreakRef.current < MAX_BG_SKIPS) {
              bgSkipStreakRef.current += 1;
              advanceRef.current('next', true);
            } else {
              setIsAudioBuffering(false);
            }
            return;
          }
          // While backgrounded (mobile or desktop tab), never start a throttled YouTube iframe —
          // resolve direct audio quickly or skip cleanly.
          setIsAudioBuffering(true);
          const bgNet = getNetworkQualityInfo();
          const resolveUrl = buildDirectStreamResolveUrl(effectiveTrack, {
            prefer: 'stream',
            quality: bgNet.effectiveQuality,
            bitrate: bgNet.recommendedBitrateKbps,
            signal: bgNet.isWeakSignal ? 'weak' : undefined,
          });
          const controller = new AbortController();
          let settled = false;
          const failAndSkip = (markFailed: boolean) => {
            if (settled) return;
            settled = true;
            window.clearTimeout(timeoutId);
            if (markFailed) markStreamLookupFailed(effectiveTrack.id);
            if (currentTrackIdRef.current !== track.id) return;
            if (isPlayingRef.current && bgSkipStreakRef.current < MAX_BG_SKIPS) {
              bgSkipStreakRef.current += 1;
              advanceRef.current('next', true);
            } else {
              setIsAudioBuffering(false);
            }
          };
          const timeoutId = window.setTimeout(() => {
            controller.abort();
            failAndSkip(false);
          }, 6500);

          void fetch(resolveUrl, { signal: controller.signal })
            .then((res) => (res.ok ? res.json() : null))
            .then((resolved: ResolvedStreamPayload | null) => {
              if (settled) return;
              if (currentTrackIdRef.current !== track.id) {
                settled = true;
                window.clearTimeout(timeoutId);
                return;
              }
              if (resolved?.streamUrl) {
                settled = true;
                window.clearTimeout(timeoutId);
                streamLookupFailedRef.current.delete(effectiveTrack.id);
                const extractedIds = extractPermanentIdsFromResolved(resolved);
                const { patch, patched } = mergeResolvedStreamPatch(effectiveTrack, {
                  ...resolved,
                  ...(extractedIds?.scTrackId ? { scTrackId: extractedIds.scTrackId } : {}),
                  ...(extractedIds?.audiusId ? { audiusId: extractedIds.audiusId } : {}),
                });
                persistResolvedCacheEntry(effectiveTrack.id, patch);
                patchTrackEverywhere(patched);
                void saveTrackDirectoryIds(patched, resolved);
                engineRef.current?.loadTrack(patched, autoPlay);
              } else {
                failAndSkip(true);
              }
            })
            .catch(() => {
              failAndSkip(false);
            });
          return;
        }
        // Foreground (desktop and mobile web): unlock <audio> during the tap gesture,
        // start YouTube immediately (0ms wait — never block on /api/music/resolve),
        // and defer heavy backup stream resolve briefly so YouTube gets 100% bandwidth on start.
        if (autoPlay) {
          engine.unlockRemoteAudio();
        }
        engine.loadTrack(effectiveTrack, autoPlay);
        if (fgBackupPrefetchTimerRef.current !== null) {
          window.clearTimeout(fgBackupPrefetchTimerRef.current);
          fgBackupPrefetchTimerRef.current = null;
        }
        if (autoPlay) {
          const targetId = effectiveTrack.id;
          fgBackupPrefetchTimerRef.current = window.setTimeout(() => {
            fgBackupPrefetchTimerRef.current = null;
            if (currentTrackIdRef.current !== targetId) return;
            prefetchTrack(effectiveTrack);
          }, 700);
        }
        return;
      }

      if (autoPlay && !native) {
        engine.unlockRemoteAudio();
      }

      // Keep native foreground service, WakeLock, and WifiLock alive while resolving the next track
      // so Android Doze mode cannot suspend the app before playback starts.
      if (native) {
        if (autoPlay) {
          engine.beginNativeTransition();
        } else {
          engine.pause();
        }
      }
      if (autoPlay) {
        setIsAudioBuffering(true);
      }

      void fetchResolvedTrackPatch(effectiveTrack).then((patched) => {
        if (currentTrackIdRef.current !== track.id) return;
        if (patched) {
          engineRef.current?.loadTrack(patched, autoPlay);
        } else if (effectiveTrack.ytVideoId && !isHiddenNow) {
          engineRef.current?.loadTrack(effectiveTrack, autoPlay);
        } else if (isHiddenNow && isPlayingRef.current && bgSkipStreakRef.current < MAX_BG_SKIPS) {
          bgSkipStreakRef.current += 1;
          advanceRef.current('next', true);
        } else {
          setIsAudioBuffering(false);
        }
      });
    },
    [fetchResolvedTrackPatch, patchTrackEverywhere, persistResolvedCacheEntry, prefetchTrack, scheduleActiveTempCache],
  );

  // Pre-warm URL metadata for top visible home tracks (tiny JSON) and audio bytes only on Wi-Fi/good signal
  useEffect(() => {
    if (!homeFeed) return;
    const net = getNetworkQualityInfo();
    const visibleStreams = [
      ...(homeFeed.featured ? [homeFeed.featured] : []),
      ...homeFeed.moreForYou.slice(0, 3),
      ...homeFeed.charts.slice(0, 4),
    ]
      .filter((t) => t.sourceType === 'stream')
      .slice(0, 6);
    if (visibleStreams.length === 0) return;

    const timer = window.setTimeout(() => {
      const canPreloadAudio = shouldAllowTempPreload() && !net.isSlowOrMetered;
      visibleStreams.forEach((t, idx) => {
        if (idx === 0 && canPreloadAudio) {
          if (t.streamUrl) {
            engineRef.current?.preloadTrack(t);
          } else {
            prefetchTrack(t, true);
          }
        } else if (!t.streamUrl) {
          // Lightweight URL-only pre-resolve so tapping any top song starts immediately
          prefetchTrack(t, false);
        }
      });
    }, 450);

    return () => window.clearTimeout(timer);
  }, [homeFeed, prefetchTrack]);

  const preloadedCoversRef = useRef<Set<string>>(new Set());

  const warmUpcomingQueue = useCallback(() => {
    const activeId = currentTrackIdRef.current;
    if (!activeId) return;
    const queue =
      playbackQueueRef.current.length > 0 &&
      playbackQueueRef.current.some((t) => t.id === activeId)
        ? playbackQueueRef.current
        : streamSessionTracks.length > 0
          ? streamSessionTracks
          : libraryTracks;
    const idx = queue.findIndex((t) => t.id === activeId);
    if (idx < 0 || queue.length === 0) return;

    const pickOffset = (offset: number): Track | undefined => {
      const raw = idx + offset;
      if (raw >= 0 && raw < queue.length) return queue[raw];
      if (repeatMode === 'all' && queue.length > 1) {
        const wrapped = ((raw % queue.length) + queue.length) % queue.length;
        return wrapped === idx ? undefined : queue[wrapped];
      }
      return undefined;
    };

    const prev1 = queue[idx - 1];
    const upcoming: Track[] = [];
    const seen = new Set<string>([activeId]);
    const metadataLookahead = getNetworkQualityInfo().isSlowOrMetered ? 3 : 5;
    for (let step = 1; step <= metadataLookahead; step += 1) {
      const candidate = pickOffset(step);
      if (candidate && !seen.has(candidate.id)) {
        seen.add(candidate.id);
        upcoming.push(candidate);
      }
    }

    const neighborTracks = [prev1, ...upcoming].filter((t): t is Track => Boolean(t));
    // Warm cover art image cache + adaptive dominant color for instant transitions on mobile
    if (typeof Image !== 'undefined') {
      for (const item of neighborTracks) {
        const url = item.coverUrl?.trim();
        if (!url || preloadedCoversRef.current.has(url)) continue;
        if (preloadedCoversRef.current.size > 120) {
          preloadedCoversRef.current.clear();
        }
        preloadedCoversRef.current.add(url);
        const img = new Image();
        img.decoding = 'async';
        img.referrerPolicy = 'no-referrer';
        img.src = url;
        void extractDominantColor(url);
      }
    }

    // Hydrate any previously cached blobs for upcoming tracks so background `ended` -> `play()`
    // can run synchronously from memory with 0ms delay.
    if (upcoming.length > 0) {
      void warmTempCacheBlobsFromDisk(upcoming.map((t) => t.id));
    }

    // Smart background queue preload:
    // - Always pre-resolve backup stream URLs for the next 3 tracks so background skips never wait.
    // - On Wi-Fi / fast signal, quietly cache audio bytes for the next 3 tracks (and lyrics for next 2).
    // - On cellular (without Data Saver), cache audio bytes for the next 1 track to protect data.
    const allowBytes = shouldAllowTempPreload();
    const net = getNetworkQualityInfo();
    // On cellular / weak highway signal (without Data Saver), preload 2 light tracks ahead (96/160 kbps)
    // so tunnels and tower handovers keep playing without silence.
    const bytePreloadCount = !allowBytes ? 0 : net.isSlowOrMetered ? 2 : 3;

    const gaplessNext = repeatMode === 'one' ? null : (upcoming[0] ?? null);
    nextQueuedTrackIdRef.current = gaplessNext?.id ?? null;
    if (!gaplessNext || !allowBytes) {
      engineRef.current?.preloadNextTrack(null);
    }

    if (upcoming.length > 0) {
      requestBatchYtPrewarm(upcoming);
    }
    const hiddenNow = isHiddenDocument();
    upcoming.forEach((item, i) => {
      const wantBytes = i < bytePreloadCount;
      // Foreground: keep heavy direct-stream lookup focused on the immediate next track while
      // the rest of the upcoming queue receives lightweight batch ytVideoIds above.
      if (hiddenNow || i === 0) {
        prefetchTrack(item, wantBytes, wantBytes);
      }
      if (allowBytes && i < (net.isSlowOrMetered ? 1 : 2)) {
        prefetchLyricsForTrack(item);
      }
    });
  }, [streamSessionTracks, libraryTracks, prefetchTrack, repeatMode]);

  useEffect(() => {
    preloadQueueRef.current = warmUpcomingQueue;
  }, [warmUpcomingQueue]);

  // Fallback timer to prefetch the next tracks in the active queue even if playing event fired before queue update
  useEffect(() => {
    if (!currentTrackId || !isPlaying) return;
    const timer = window.setTimeout(() => {
      warmUpcomingQueue();
    }, 550);
    return () => window.clearTimeout(timer);
  }, [currentTrackId, isPlaying, warmUpcomingQueue]);

  // Optional: gently auto-cache favorite tracks in background while on Wi-Fi so they play instantly
  // when leaving the app or locking the phone, without ever touching metered mobile data.
  const [autoCacheFavsEnabled, setAutoCacheFavsEnabled] = useState<boolean>(() =>
    loadAutoCacheFavoritesWifi(),
  );
  const [netTick, setNetTick] = useState(0);

  useEffect(() => {
    const onPrefChange = () => {
      setAutoCacheFavsEnabled(loadAutoCacheFavoritesWifi());
    };
    const onOnline = () => {
      streamLookupFailedRef.current.clear();
      streamLookupTriedRef.current.clear();
      setNetTick((n) => n + 1);
    };
    const onNetChange = () => {
      setNetTick((n) => n + 1);
    };
    const conn = getNetworkConnection();
    window.addEventListener(AUTO_CACHE_FAVS_EVENT, onPrefChange);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onNetChange);
    conn?.addEventListener?.('change', onNetChange);
    return () => {
      window.removeEventListener(AUTO_CACHE_FAVS_EVENT, onPrefChange);
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onNetChange);
      conn?.removeEventListener?.('change', onNetChange);
    };
  }, []);

  // Hydrate any favorite tracks already saved in temp cache into memory for instant 0ms background playback
  useEffect(() => {
    if (favoriteIds.length === 0) return;
    void warmTempCacheBlobsFromDisk(favoriteIds);
  }, [favoriteIds]);

  useEffect(() => {
    if (!autoCacheFavsEnabled || favoriteIds.length === 0) return;
    if (isCapacitorNative()) return;
    if (!isWifiForAutoCache()) return;
    if (typeof document !== 'undefined' && document.hidden) return;

    const favSet = new Set(favoriteIds);
    const candidates = allKnownTracks
      .filter(
        (t) =>
          favSet.has(t.id) &&
          t.sourceType === 'stream' &&
          !hasOfflineTrack(t.id) &&
          !hasTempCachedTrack(t.id) &&
          !isStreamLookupRecentlyFailed(t.id),
      )
      .slice(0, MAX_PINNED_FAV_TRACKS);

    if (candidates.length === 0) return;

    let cancelled = false;
    let timerId: number | null = null;

    const runNext = async (index: number) => {
      if (cancelled || index >= candidates.length) return;
      if (!loadAutoCacheFavoritesWifi() || !isWifiForAutoCache()) return;
      if (typeof document !== 'undefined' && document.hidden) return;

      const raw = candidates[index];
      const cachedPatch = resolvedTrackCacheRef.current.get(raw.id);
      let candidate: Track = cachedPatch ? { ...raw, ...cachedPatch } : raw;

      if (!candidate.streamUrl) {
        try {
          const params = new URLSearchParams({
            title: candidate.title,
            artist: candidate.artist,
            prefer: 'stream',
            quality: getNetworkQualityInfo().effectiveQuality,
          });
          if (candidate.durationSec > 45) {
            params.set('duration', String(Math.round(candidate.durationSec)));
          }
          if (candidate.collaborators && candidate.collaborators.length > 0) {
            params.set('collab', candidate.collaborators.join(','));
          }
          const controller = new AbortController();
          const abortTimer = window.setTimeout(() => controller.abort(), 4000);
          type ResolvedStreamInfo = {
            streamUrl?: string;
            durationSec?: number;
            formatLabel?: string;
            sampleRateLabel?: string;
          };
          const fetchResolved = async (): Promise<ResolvedStreamInfo | null> => {
            try {
              const res = await fetch(`/api/music/resolve?${params.toString()}`, {
                signal: controller.signal,
              });
              return res.ok ? ((await res.json()) as ResolvedStreamInfo) : null;
            } finally {
              window.clearTimeout(abortTimer);
            }
          };
          const resolved = await fetchResolved();

          if (cancelled) return;
          if (!resolved?.streamUrl) {
            markStreamLookupFailed(candidate.id);
          } else {
            streamLookupFailedRef.current.delete(candidate.id);
            const patch: Partial<Track> = {
              ytVideoId: candidate.ytVideoId,
              streamUrl: resolved.streamUrl,
              durationSec:
                resolved.durationSec && resolved.durationSec > 45
                  ? resolved.durationSec
                  : candidate.durationSec,
              formatLabel: resolved.formatLabel ?? candidate.formatLabel,
              sampleRateLabel: resolved.sampleRateLabel ?? candidate.sampleRateLabel,
            };
            persistResolvedCacheEntry(candidate.id, patch);
            candidate = { ...candidate, ...patch };
            patchTrackEverywhere(candidate);
          }
        } catch {
          // Leave unmarked so we can retry on a later Wi-Fi session
        }
      }

      if (cancelled) return;
      if (candidate.streamUrl && isWifiForAutoCache()) {
        await cacheTempAudioTrack(candidate, { pinned: true });
      }

      if (!cancelled && index + 1 < candidates.length) {
        timerId = window.setTimeout(() => {
          void runNext(index + 1);
        }, 2200);
      }
    };

    timerId = window.setTimeout(() => {
      void runNext(0);
    }, 3500);

    return () => {
      cancelled = true;
      if (timerId !== null) window.clearTimeout(timerId);
    };
  }, [
    autoCacheFavsEnabled,
    favoriteIds,
    allKnownTracks,
    netTick,
    patchTrackEverywhere,
    persistResolvedCacheEntry,
  ]);

  // Automatic Wi-Fi offline sync for playlists the user marked inside Descargas offline
  useEffect(() => {
    if (!isWifiForAutoCache()) return;
    if (typeof document !== 'undefined' && document.hidden) return;
    const syncedIds = new Set(getWifiSyncPlaylistIds());
    if (syncedIds.size === 0) return;

    const alreadyOffline = new Set(getOfflineTrackIds());
    const missingById = new Map<string, Track>();
    for (const pl of playlists) {
      if (!syncedIds.has(pl.id)) continue;
      for (const tid of pl.trackIds) {
        if (alreadyOffline.has(tid) || missingById.has(tid)) continue;
        const found = allKnownTracks.find((t) => t.id === tid);
        if (found && found.sourceType === 'stream') {
          missingById.set(tid, found);
        }
      }
    }
    const missing = Array.from(missingById.values()).slice(0, 25);
    if (missing.length === 0) return;

    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      if (!isWifiForAutoCache() || (typeof document !== 'undefined' && document.hidden)) return;
      void downloadAlbumOffline(missing, { signal: controller.signal });
    }, 4500);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [playlists, allKnownTracks, netTick, wifiSyncIdsKey]);

  const playSpecificTrack = useCallback(
    (track: Track, customQueue?: Track[], openLyrics = false) => {
      const engine = engineRef.current;
      if (!engine) return;

      const startCurrentTrack = () => {
        setBlockedTrackNotice(null);
        if (
          isCapacitorNative() &&
          track.sourceType === 'stream' &&
          !track.streamUrl &&
          !engine.hasPlayableTrackLoaded(track.id)
        ) {
          resolveAndLoadTrack(track, true);
        } else {
          engine.play();
        }
        isPlayingRef.current = true;
        setIsPlaying(true);
      };

      if (track.id === currentTrackId) {
        if (openLyrics) {
          if (!isPlaying) {
            startCurrentTrack();
          }
          if (autoOpenLyricsOnPlay) {
            navigateTo({ type: 'lyrics' });
          }
        } else if (isPlaying) {
          engine.pause();
          setIsPlaying(false);
        } else {
          startCurrentTrack();
        }
      } else {
        // Launch audio/resolve on the very first microtask before React state reconciles
        setBlockedTrackNotice(null);
        nativeRetryTriedRef.current.delete(track.id);
        remoteFallbackTriedRef.current.delete(track.id);
        ytFallbackTriedRef.current.delete(track.id);
        ytAltAttemptsRef.current.delete(track.id);
        failedYtIdsRef.current.delete(track.id);
        currentTrackIdRef.current = track.id;
        resolveAndLoadTrack(track, true);
        setCurrentTrackId(track.id);
        setCurrentTimeSec(0);
        setIsPlaying(true);

        if (openLyrics && autoOpenLyricsOnPlay) {
          navigateTo({ type: 'lyrics' });
        }
      }

      if (customQueue && customQueue.length > 0) {
        playbackQueueRef.current = customQueue;
        startTransition(() => setStreamSessionTracks(customQueue));
      } else {
        playbackQueueRef.current = playbackQueueRef.current.some((t) => t.id === track.id)
          ? playbackQueueRef.current
          : [track, ...playbackQueueRef.current];
        startTransition(() =>
          setStreamSessionTracks((prev) =>
            prev.some((t) => t.id === track.id) ? prev : [track, ...prev],
          ),
        );
      }
    },
    [currentTrackId, isPlaying, autoOpenLyricsOnPlay, navigateTo, resolveAndLoadTrack],
  );

  // Live synchronized playback subscription when inside an active MeloDix Together room
  useEffect(() => {
    if (!activeSyncedRoomId || !currentUser) {
      activeSyncedRoomRef.current = null;
      syncedRoomQueueRef.current = [];
      return;
    }

    const uid = currentUser.uid;
    const unsub = subscribeRoomLive(
      activeSyncedRoomId,
      {
        onRoom: (room) => {
        if (!room || !room.isActive || !room.memberUids.includes(uid)) {
          activeSyncedRoomRef.current = null;
          setActiveSyncedRoomId(null);
          syncedRoomQueueRef.current = [];
          return;
        }

        activeSyncedRoomRef.current = room;

        if (!room.currentTrack) return;
        const remoteTrack = room.currentTrack;

        setStreamSessionTracks((prev) =>
          prev.some((t) => t.id === remoteTrack.id) ? prev : [remoteTrack, ...prev],
        );

        const serverNowMs = getTogetherServerNowMs(room.id);
        const elapsedSec = room.isPlaying
          ? Math.max(0, (serverNowMs - room.syncTimestampMs) / 1000)
          : 0;
        const targetPos = Math.max(0, room.positionSec + elapsedSec);
        const isRecentSelfWrite =
          room.updatedByUid === uid && serverNowMs - room.syncTimestampMs < 1400;

        isApplyingRemoteSyncRef.current = true;
        window.setTimeout(() => {
          isApplyingRemoteSyncRef.current = false;
        }, 250);

        if (currentTrackIdRef.current !== remoteTrack.id) {
          currentTrackIdRef.current = remoteTrack.id;
          setCurrentTrackId(remoteTrack.id);
          setCurrentTimeSec(targetPos);
          resolveAndLoadTrack(remoteTrack, room.isPlaying);
          setIsPlaying(room.isPlaying);
          if (targetPos > 1) {
            window.setTimeout(() => {
              if (currentTrackIdRef.current === remoteTrack.id) {
                const liveElapsed = room.isPlaying
                  ? Math.max(0, (getTogetherServerNowMs(room.id) - room.syncTimestampMs) / 1000)
                  : 0;
                engineRef.current?.seek(Math.max(0, room.positionSec + liveElapsed));
              }
            }, 650);
          }
          return;
        }

        if (room.isPlaying !== isPlayingRef.current) {
          if (room.isPlaying) {
            engineRef.current?.play();
          } else {
            engineRef.current?.pause();
          }
          setIsPlaying(room.isPlaying);
        }

        if (!isRecentSelfWrite) {
          const drift = Math.abs(currentTimeSecRef.current - targetPos);
          if (drift > 1.1) {
            engineRef.current?.seek(targetPos);
            setCurrentTimeSec(targetPos);
          }
        }
      },
      onParticipants: () => {},
      onQueue: (items) => {
        const queued = items.filter((item) => item.status === 'queued');
        syncedRoomQueueRef.current = queued;
        if (queued.length > 0) {
          setStreamSessionTracks((prev) => {
            const seen = new Set(prev.map((t) => t.id));
            const additions = queued.map((q) => q.track).filter((t) => !seen.has(t.id));
            return additions.length > 0 ? [...prev, ...additions] : prev;
          });
        }
      },
      onReactions: () => {},
      },
      {
        user: currentUser,
        seedRoom: activeSyncedRoomRef.current,
      },
    );

    return () => {
      unsub();
    };
  }, [activeSyncedRoomId, currentUser, resolveAndLoadTrack]);

  const canControlSyncedRoom = useCallback(
    (room: TogetherRoomRecord | null = activeSyncedRoomRef.current): boolean => {
      const uid = currentUserRef.current?.uid;
      if (!room || !uid) return false;
      return room.ownerId === uid || room.playbackPermission === 'everyone';
    },
    [],
  );

  const handleActivateSyncedRoom = useCallback(
    (room: TogetherRoomRecord, queueTracks: Track[]) => {
      const combined = [
        ...(room.currentTrack ? [room.currentTrack] : []),
        ...queueTracks,
      ];
      if (combined.length > 0) {
        setStreamSessionTracks((prev) => {
          const seen = new Set(prev.map((t) => t.id));
          const additions = combined.filter((t) => !seen.has(t.id));
          return additions.length > 0 ? [...additions, ...prev] : prev;
        });
      }
      activeSyncedRoomRef.current = room;
      setActiveSyncedRoomId(room.id);
    },
    [],
  );

  const handleLeaveSyncedRoom = useCallback(() => {
    activeSyncedRoomRef.current = null;
    syncedRoomQueueRef.current = [];
    setActiveSyncedRoomId(null);
  }, []);

  const handleSyncedTogglePlay = useCallback(() => {
    const room = activeSyncedRoomRef.current;
    const uid = currentUserRef.current?.uid;
    const engine = engineRef.current;
    const track = currentTrackRef.current ?? room?.currentTrack ?? null;
    if (!room || !uid || !engine || !track || !canControlSyncedRoom(room)) return;

    const nextPlaying = !isPlayingRef.current;
    if (nextPlaying) {
      engine.play();
    } else {
      engine.pause();
    }
    setIsPlaying(nextPlaying);

    void updateRoomPlaybackState({
      roomId: room.id,
      uid,
      track,
      isPlaying: nextPlaying,
      positionSec: currentTimeSecRef.current,
    }).catch(() => {});
  }, [canControlSyncedRoom]);

  const handleSyncedSeek = useCallback(
    (sec: number) => {
      const room = activeSyncedRoomRef.current;
      const uid = currentUserRef.current?.uid;
      if (!room || !uid || !canControlSyncedRoom(room)) return;

      engineRef.current?.seek(sec);
      setCurrentTimeSec(sec);

      void updateRoomPlaybackState({
        roomId: room.id,
        uid,
        track: currentTrackRef.current ?? room.currentTrack ?? null,
        isPlaying: isPlayingRef.current,
        positionSec: sec,
      }).catch(() => {});
    },
    [canControlSyncedRoom],
  );

  const handleSyncedSelectTrack = useCallback(
    (track: Track) => {
      const room = activeSyncedRoomRef.current;
      const uid = currentUserRef.current?.uid;
      if (!room || !uid || !canControlSyncedRoom(room)) return;

      setStreamSessionTracks((prev) =>
        prev.some((t) => t.id === track.id) ? prev : [track, ...prev],
      );
      currentTrackIdRef.current = track.id;
      setCurrentTrackId(track.id);
      setCurrentTimeSec(0);
      resolveAndLoadTrack(track, true);
      setIsPlaying(true);

      void updateRoomPlaybackState({
        roomId: room.id,
        uid,
        track,
        isPlaying: true,
        positionSec: 0,
      }).catch(() => {});
    },
    [canControlSyncedRoom, resolveAndLoadTrack],
  );

  const handleSyncedStepTrack = useCallback(
    (direction: 'next' | 'prev', autoAdvance = false) => {
      const room = activeSyncedRoomRef.current;
      const uid = currentUserRef.current?.uid;
      if (!room || !uid) return;

      if (autoAdvance && repeatMode === 'one') {
        const repeatTrack = currentTrackRef.current ?? room.currentTrack ?? null;
        if (repeatTrack) {
          if (!canControlSyncedRoom(room)) return;
          setCurrentTimeSec(0);
          setIsPlaying(true);
          if (!engineRef.current?.replayCurrentTrack()) {
            resolveAndLoadTrack(repeatTrack, true);
          }
          void updateRoomPlaybackState({
            roomId: room.id,
            uid,
            track: repeatTrack,
            isPlaying: true,
            positionSec: 0,
          }).catch(() => {});
          return;
        }
      }

      const queueTracks = syncedRoomQueueRef.current.map((q) => q.track);
      if (queueTracks.length === 0) return;

      const currentIdx = queueTracks.findIndex((t) => t.id === currentTrackIdRef.current);
      const nextIndex = resolveNextTrackIndex({
        queueLength: queueTracks.length,
        currentIndex: currentIdx,
        direction,
        repeatMode,
        shuffle,
        autoAdvance,
      });

      if (nextIndex === null) {
        setIsPlaying(false);
        if (canControlSyncedRoom(room)) {
          void updateRoomPlaybackState({
            roomId: room.id,
            uid,
            track: currentTrackRef.current ?? room.currentTrack ?? null,
            isPlaying: false,
            positionSec: 0,
          }).catch(() => {});
        }
        return;
      }

      const nextTrack = queueTracks[nextIndex];
      if (!nextTrack) return;

      if (!canControlSyncedRoom(room)) {
        return;
      }

      const isSameTrackReplay = nextTrack.id === currentTrackIdRef.current;
      currentTrackIdRef.current = nextTrack.id;
      setCurrentTrackId(nextTrack.id);
      setCurrentTimeSec(0);
      if (!isSameTrackReplay || !engineRef.current?.replayCurrentTrack()) {
        resolveAndLoadTrack(nextTrack, true);
      }
      setIsPlaying(true);

      void updateRoomPlaybackState({
        roomId: room.id,
        uid,
        track: nextTrack,
        isPlaying: true,
        positionSec: 0,
      }).catch(() => {});
    },
    [canControlSyncedRoom, repeatMode, resolveAndLoadTrack, shuffle],
  );

  const handleApplySavedPlaylistLocal = useCallback(
    (savedPlaylist: Playlist, newTracks: Track[], isUpdate: boolean) => {
      if (newTracks.length > 0) {
        setSavedStreamTracks((prev) => {
          const existingIds = new Set(prev.map((t) => t.id));
          const additions = newTracks.filter(
            (t) => t.sourceType === 'stream' && !existingIds.has(t.id),
          );
          return additions.length > 0 ? [...additions, ...prev] : prev;
        });
      }
      setPlaylists((prev) => {
        const exists = prev.some((p) => p.id === savedPlaylist.id);
        if (exists || isUpdate) {
          return exists
            ? prev.map((p) => (p.id === savedPlaylist.id ? savedPlaylist : p))
            : [...prev, savedPlaylist];
        }
        return [...prev, savedPlaylist];
      });
    },
    [],
  );

  const extendRadioQueue = useCallback(
    async (seedTrack: Track, replaceAfterCurrent = false, autoPlayNext = false) => {
      if (radioExtendInFlightRef.current || !seedTrack?.artist) return false;
      radioExtendInFlightRef.current = true;
      infiniteRadioSeedRef.current = seedTrack;
      try {
        const existingQueue = playbackQueueRef.current;
        const excludeIds = [
          seedTrack.id,
          ...existingQueue.slice(-30).map((t) => t.id),
          ...discoveryFeedbackRef.current.dislikedTrackIds.slice(-30),
        ];
        const params = new URLSearchParams({
          artist: seedTrack.artist,
          title: seedTrack.title || '',
          limit: '20',
          exclude: excludeIds.join(','),
        });
        const mood = discoveryFeedbackRef.current.selectedMood;
        if (mood && mood !== 'auto') params.set('mood', mood);

        const res = await fetch(`/api/music/radio?${params.toString()}`);
        if (!res.ok) return false;
        const data = (await res.json()) as { tracks?: Track[] };
        const incoming = Array.isArray(data.tracks) ? data.tracks : [];
        if (incoming.length === 0) return false;

        const favSet = new Set(favoriteIds);
        const favTracks = allKnownTracks.filter((t) => favSet.has(t.id));
        const playedIds = new Set(existingQueue.map((t) => t.id));
        playedIds.add(seedTrack.id);
        const blended = applyQueueVarietyMode({
          candidates: incoming,
          favoriteTracks: favTracks,
          mode: discoveryFeedbackRef.current.queueVarietyMode,
          feedback: discoveryFeedbackRef.current,
          playedIds,
        });
        if (blended.length === 0) return false;

        const nextQueue = replaceAfterCurrent
          ? [seedTrack, ...blended]
          : [...playbackQueueRef.current, ...blended];
        playbackQueueRef.current = nextQueue;
        startTransition(() => setStreamSessionTracks(nextQueue));

        if (autoPlayNext && currentTrackIdRef.current === seedTrack.id) {
          const firstNext = blended[0];
          currentTrackIdRef.current = firstNext.id;
          setCurrentTrackId(firstNext.id);
          setCurrentTimeSec(0);
          resolveAndLoadTrack(firstNext, true);
          setIsPlaying(true);
        }
        return true;
      } catch {
        // Ignore silent radio extend error
        return false;
      } finally {
        radioExtendInFlightRef.current = false;
      }
    },
    [allKnownTracks, favoriteIds, resolveAndLoadTrack],
  );

  const handleStartRadio = useCallback(
    (seedTrack: Track) => {
      if (!seedTrack) return;
      infiniteRadioSeedRef.current = seedTrack;
      showDiscoveryToast(`Radio iniciada · similar a ${seedTrack.artist}`);
      playSpecificTrack(seedTrack, [seedTrack], false);
      void extendRadioQueue(seedTrack, true);
    },
    [extendRadioQueue, playSpecificTrack, showDiscoveryToast],
  );

  const handleStepTrack = useCallback(
    (direction: 'next' | 'prev', autoAdvance = false) => {
      if (activeSyncedRoomRef.current && canControlSyncedRoom(activeSyncedRoomRef.current)) {
        handleSyncedStepTrack(direction, autoAdvance);
        return;
      }

      // Skip learning: if the user manually skips between 1.2s and 15s, lower that song & artist's score locally
      if (direction === 'next' && !autoAdvance) {
        const prevTrack = currentTrackRef.current;
        const listenedSec = currentTimeSecRef.current;
        if (prevTrack && listenedSec >= 1.2 && listenedSec < 15) {
          setDiscoveryFeedback((prev) => recordTrackSkipInState(prev, prevTrack));
        }
      }

      const activeTrackId = currentTrackIdRef.current || currentTrackId;
      if (autoAdvance && repeatMode === 'one') {
        const repeatTrack = currentTrackRef.current;
        if (repeatTrack) {
          currentTrackIdRef.current = repeatTrack.id;
          setCurrentTrackId(repeatTrack.id);
          setCurrentTimeSec(0);
          setIsPlaying(true);
          if (!engineRef.current?.replayCurrentTrack()) {
            resolveAndLoadTrack(repeatTrack, true);
          }
          return;
        }
      }
      const isStreamView =
        activeView.type === 'explore' ||
        activeView.type === 'home' ||
        activeView.type === 'artist' ||
        activeView.type === 'album' ||
        activeView.type === 'lyrics';

      // Always keep playing from the exact queue/playlist that started playback, even in background or on Lyrics view
      let activeQueue =
        playbackQueueRef.current.length > 0 &&
        (!activeTrackId || playbackQueueRef.current.some((t) => t.id === activeTrackId))
          ? playbackQueueRef.current
          : isStreamView && streamSessionTracks.length > 0
            ? streamSessionTracks
            : filteredTracks.length > 0
              ? filteredTracks
              : streamSessionTracks.length > 0
                ? streamSessionTracks
                : libraryTracks;

      // Filter out disliked tracks during automatic progression
      if (discoveryFeedbackRef.current.dislikedTrackIds.length > 0) {
        const filtered = activeQueue.filter(
          (t) => t.id === activeTrackId || !isTrackDisliked(t, discoveryFeedbackRef.current),
        );
        if (filtered.length > 0) activeQueue = filtered;
      }

      // In shuffle mode, if the active queue only holds 1 track, expand to a random pool so it skips to another song
      if (shuffle && activeQueue.length <= 1) {
        const expandedPool =
          streamSessionTracks.length > 1
            ? streamSessionTracks
            : filteredTracks.length > 1
              ? filteredTracks
              : libraryTracks.length > 1
                ? libraryTracks
                : allKnownTracks;
        if (expandedPool.length > 1) {
          activeQueue = expandedPool;
        }
      }

      if (activeQueue.length === 0) return;

      const currentIndex = activeQueue.findIndex((t) => t.id === activeTrackId);
      const nextIndex = resolveNextTrackIndex({
        queueLength: activeQueue.length,
        currentIndex,
        direction,
        repeatMode,
        shuffle,
        autoAdvance,
      });

      if (nextIndex === null) {
        const seed = currentTrackRef.current ?? infiniteRadioSeedRef.current;
        if (autoAdvance && seed && seed.sourceType === 'stream') {
          void extendRadioQueue(seed, false, true).then((extended) => {
            if (!extended && currentTrackIdRef.current === seed.id) {
              setIsPlaying(false);
            }
          });
          return;
        }
        setIsPlaying(false);
        return;
      }

      const nextTrack = activeQueue[nextIndex];
      if (!nextTrack) return;

      const isSameTrackReplay = nextTrack.id === activeTrackId;
      currentTrackIdRef.current = nextTrack.id;
      setCurrentTrackId(nextTrack.id);
      setCurrentTimeSec(0);
      if (!isSameTrackReplay || !engineRef.current?.replayCurrentTrack()) {
        resolveAndLoadTrack(nextTrack, true);
      }
      setIsPlaying(true);

      // Infinite Radio auto-extend: when 2 or fewer songs remain ahead, silently queue similar tracks!
      const remaining = activeQueue.length - 1 - nextIndex;
      if (direction === 'next' && remaining <= 2 && nextTrack.sourceType === 'stream') {
        void extendRadioQueue(nextTrack, false);
      }
    },
    [
      activeView.type,
      streamSessionTracks,
      filteredTracks,
      libraryTracks,
      allKnownTracks,
      currentTrackId,
      repeatMode,
      shuffle,
      resolveAndLoadTrack,
      canControlSyncedRoom,
      handleSyncedStepTrack,
      extendRadioQueue,
    ],
  );

  const handleDislikeTrack = useCallback(
    (track: Track) => {
      if (!track) return;
      const { next, disliked } = toggleDislikeTrackInState(discoveryFeedbackRef.current, track);
      setDiscoveryFeedback(next);
      if (disliked) {
        showDiscoveryToast(`No te volveremos a recomendar «${track.title}»`, track);
        if (currentTrackIdRef.current === track.id) {
          handleStepTrack('next', false);
        }
      } else {
        showDiscoveryToast(`«${track.title}» vuelve a estar permitida`);
      }
    },
    [handleStepTrack, showDiscoveryToast],
  );

  useEffect(() => {
    advanceRef.current = (direction, autoAdvance) => {
      if (direction === 'next' && autoAdvance && sleepTimerModeRef.current.kind === 'end-of-track') {
        engineRef.current?.pause();
        setIsPlaying(false);
        engineRef.current?.setSleepFadeScale(1);
        setSleepTimerMode({ kind: 'off' });
        setSleepRemainingMs(0);
        return;
      }
      handleStepTrack(direction, autoAdvance);
    };
  }, [handleStepTrack]);

  const handleTogglePlay = () => {
    if (activeSyncedRoomRef.current && canControlSyncedRoom(activeSyncedRoomRef.current)) {
      handleSyncedTogglePlay();
      return;
    }
    const engine = engineRef.current;
    if (!engine || !currentTrack) return;
    if (isPlayingRef.current) {
      engine.pause();
      isPlayingRef.current = false;
      setIsPlaying(false);
      setIsAudioBuffering(false);
    } else {
      if (
        isCapacitorNative() &&
        currentTrack.sourceType === 'stream' &&
        !currentTrack.streamUrl &&
        !engine.hasPlayableTrackLoaded(currentTrack.id)
      ) {
        resolveAndLoadTrack(currentTrack, true);
      } else {
        engine.play();
      }
      isPlayingRef.current = true;
      setIsPlaying(true);
    }
  };

  const handleSeek = (sec: number) => {
    if (activeSyncedRoomRef.current && canControlSyncedRoom(activeSyncedRoomRef.current)) {
      handleSyncedSeek(sec);
      return;
    }
    engineRef.current?.seek(sec);
    setCurrentTimeSec(sec);
  };

  const handleChangeVolume = (nextVol: number) => {
    const clamped = Math.max(0, Math.min(1, nextVol));
    setVolume(clamped);
    if (clamped > 0 && muted) {
      setMuted(false);
      engineRef.current?.setMuted(false);
    }
    engineRef.current?.setVolume(clamped);
  };

  const handleToggleMute = () => {
    const nextMuted = !muted;
    setMuted(nextMuted);
    engineRef.current?.setMuted(nextMuted);
  };

  const handleCycleRepeat = useCallback(() => {
    setRepeatMode((prev) => (prev === 'off' ? 'all' : prev === 'all' ? 'one' : 'off'));
  }, []);

  const mediaControlsRef = useRef({
    play: () => {},
    pause: () => {},
    toggle: () => {},
    next: () => {},
    prev: () => {},
    seek: (_sec: number) => {},
    favorite: () => {},
    repeat: () => {},
    shuffle: () => {},
  });

  mediaControlsRef.current = {
    play: () => {
      if (activeSyncedRoomRef.current && canControlSyncedRoom(activeSyncedRoomRef.current)) {
        if (!isPlayingRef.current) handleSyncedTogglePlay();
        return;
      }
      const tr = currentTrackRef.current;
      const engine = engineRef.current;
      if (!tr || !engine) return;
      if (
        isCapacitorNative() &&
        tr.sourceType === 'stream' &&
        !tr.streamUrl &&
        !engine.hasPlayableTrackLoaded(tr.id)
      ) {
        resolveAndLoadTrack(tr, true);
      } else {
        engine.play();
      }
      isPlayingRef.current = true;
      setIsPlaying(true);
    },
    pause: () => {
      if (activeSyncedRoomRef.current && canControlSyncedRoom(activeSyncedRoomRef.current)) {
        if (isPlayingRef.current) handleSyncedTogglePlay();
        return;
      }
      engineRef.current?.pause();
      isPlayingRef.current = false;
      setIsPlaying(false);
    },
    toggle: () => {
      if (activeSyncedRoomRef.current && canControlSyncedRoom(activeSyncedRoomRef.current)) {
        handleSyncedTogglePlay();
        return;
      }
      const engine = engineRef.current;
      const tr = currentTrackRef.current;
      if (!engine || !tr) return;
      if (isPlayingRef.current) {
        engine.pause();
        isPlayingRef.current = false;
        setIsPlaying(false);
      } else {
        if (
          isCapacitorNative() &&
          tr.sourceType === 'stream' &&
          !tr.streamUrl &&
          !engine.hasPlayableTrackLoaded(tr.id)
        ) {
          resolveAndLoadTrack(tr, true);
        } else {
          engine.play();
        }
        isPlayingRef.current = true;
        setIsPlaying(true);
      }
    },
    next: () => advanceRef.current('next', false),
    prev: () => advanceRef.current('prev', false),
    seek: (sec: number) => {
      if (activeSyncedRoomRef.current && canControlSyncedRoom(activeSyncedRoomRef.current)) {
        handleSyncedSeek(sec);
        return;
      }
      engineRef.current?.seek(sec);
      setCurrentTimeSec(sec);
    },
    favorite: () => {
      if (currentTrackRef.current) {
        handleToggleFavoriteTrack(currentTrackRef.current);
      }
    },
    repeat: () => handleCycleRepeat(),
    shuffle: () => setShuffle((prev) => !prev),
  };

  useEffect(() => {
    return registerNativeMediaHandler(
      (action, value) => {
        const ctrl = mediaControlsRef.current;
        if (action === 'play') ctrl.play();
        else if (action === 'pause' || action === 'stop') ctrl.pause();
        else if (action === 'toggle') ctrl.toggle();
        else if (action === 'next') ctrl.next();
        else if (action === 'prev') ctrl.prev();
        else if (action === 'seek' && typeof value === 'number') ctrl.seek(value);
        else if (action === 'favorite') ctrl.favorite();
        else if (action === 'repeat') ctrl.repeat();
        else if (action === 'shuffle') ctrl.shuffle();
        else if (action === 'ended') engineRef.current?.handleNativeEnded();
        else if (action === 'nativeError') engineRef.current?.handleNativeError();
      },
      ({ positionSec, durationSec }) => {
        engineRef.current?.handleNativePlaybackState(positionSec, durationSec);
      },
    );
  }, []);

  useEffect(() => {
    const isFav = currentTrack ? favoriteIds.includes(currentTrack.id) : false;
    syncNativeMediaSession({
      track: currentTrack,
      isPlaying,
      currentTimeSec: currentTimeSecRef.current,
      isFavorite: isFav,
      repeatMode,
      shuffle,
      playbackRate,
    });
  }, [currentTrack, isPlaying, favoriteIds, repeatMode, shuffle, playbackRate]);

  useEffect(() => {
    if (!isElectronDesktop()) return;
    void applyDiscordRpcConfig(discordRpcConfig);
    if (!discordRpcConfig.enabled) {
      clearDiscordPresence();
      lastDiscordSyncRef.current = null;
    }
  }, [discordRpcConfig]);

  useEffect(() => {
    if (!isElectronDesktop()) return;
    const enabled = Boolean(discordRpcConfig.enabled);
    const trackId = currentTrack?.id ?? null;
    const durationSec = Math.max(0, Math.floor(currentTrack?.durationSec ?? 0));
    const positionSec = Math.max(0, Math.floor(currentTimeSecRef.current || 0));
    const nowMs = Date.now();
    const prev = lastDiscordSyncRef.current;

    const rate = playbackRate > 0 ? playbackRate : 1;
    let shouldPush = false;
    if (!prev) {
      shouldPush = enabled && Boolean(currentTrack);
    } else if (
      prev.enabled !== enabled ||
      prev.trackId !== trackId ||
      prev.isPlaying !== isPlaying ||
      prev.durationSec !== durationSec ||
      Math.abs(prev.playbackRate - rate) > 0.01
    ) {
      shouldPush = true;
    }

    if (!shouldPush) return;

    lastDiscordSyncRef.current = {
      enabled,
      trackId,
      isPlaying,
      durationSec,
      playbackRate: rate,
      positionSec,
      syncedAtMs: nowMs,
    };

    syncDiscordPresence({
      track: currentTrack,
      isPlaying,
      positionSec: Math.floor(positionSec / rate),
      durationSec: Math.floor(durationSec / rate),
      enabled,
    });
  }, [currentTrack, isPlaying, playbackRate, discordRpcConfig.enabled, discordRpcConfig.clientId]);

  const handleSelectEq10Preset = (presetId: string, gains: Eq10Gains) => {
    handleUpdateAudioProConfig({ eq10PresetId: presetId, eq10Gains: gains, autoEqId: null });
    if (presetId === 'flat') {
      const flat5 = getPresetGains('flat');
      setEqPreset('flat');
      setEqGains(flat5);
    }
  };

  const handleChangeEq10Band = (bandIndex: number, valueDb: number) => {
    const nextGains = [...audioProConfig.eq10Gains] as Eq10Gains;
    nextGains[bandIndex] = clampEqGain(valueDb);
    handleUpdateAudioProConfig({ eq10Gains: nextGains, eq10PresetId: 'custom', autoEqId: null });
  };

  const handleApplyDeviceProfile = useCallback(
    (profile: AudioDeviceProfile) => {
      handleUpdateAudioProConfig({
        ...profile.config,
        deviceProfileId: profile.id,
      });
    },
    [handleUpdateAudioProConfig],
  );

  const handleSelectAutoEq = (profile: AutoEqProfile | null) => {
    if (!profile) {
      handleUpdateAudioProConfig({
        autoEqId: null,
        eq10PresetId: 'flat',
        eq10Gains: [...DEFAULT_AUDIO_PRO_CONFIG.eq10Gains] as Eq10Gains,
        deviceProfileId: null,
      });
      return;
    }
    handleUpdateAudioProConfig({
      autoEqId: profile.id,
      eq10PresetId: 'custom',
      eq10Gains: [...profile.gains] as Eq10Gains,
      deviceProfileId: null,
    });
  };

  const refreshConnectedAudioOutputs = useCallback(async () => {
    if (hasNativeAudioOutputDetection()) {
      const devices = await getNativeConnectedAudioOutputs();
      setConnectedAudioOutputs(devices);
      return;
    }
    const browserDevices = await detectBrowserAudioOutputs();
    setConnectedAudioOutputs(browserDevices);
  }, []);

  useEffect(() => {
    let cancelled = false;
    const applyList = (devices: ConnectedAudioOutput[]) => {
      if (!cancelled) setConnectedAudioOutputs(devices);
    };

    if (hasNativeAudioOutputDetection()) {
      void getNativeConnectedAudioOutputs().then(applyList);
      const unsub = subscribeNativeAudioOutputs(applyList);
      return () => {
        cancelled = true;
        unsub();
      };
    }

    void detectBrowserAudioOutputs().then(applyList);
    const md = typeof navigator !== 'undefined' ? navigator.mediaDevices : undefined;
    if (!md?.addEventListener) {
      return () => {
        cancelled = true;
      };
    }
    const onDeviceChange = () => {
      void detectBrowserAudioOutputs().then(applyList);
    };
    md.addEventListener('devicechange', onDeviceChange);
    return () => {
      cancelled = true;
      md.removeEventListener('devicechange', onDeviceChange);
    };
  }, []);

  const detectedAutoEqMatch = useMemo(() => {
    if (connectedAudioOutputs.length === 0) return null;
    const priority = { bluetooth: 0, usb: 1, wired: 2 } as const;
    const ordered = [...connectedAudioOutputs].sort(
      (a, b) => priority[a.kind] - priority[b.kind],
    );
    for (const device of ordered) {
      const profile = matchAutoEqProfileByDeviceName(device.name);
      if (profile) return { device, profile };
    }
    return null;
  }, [connectedAudioOutputs]);

  useEffect(() => {
    if (!detectedAutoEqMatch) {
      lastAutoAppliedOutputKeyRef.current = '';
      return;
    }
    if (!audioProConfig.autoEqAutoApply) return;
    const key = `${detectedAutoEqMatch.device.id}|${detectedAutoEqMatch.device.name}`;
    if (lastAutoAppliedOutputKeyRef.current === key) return;
    lastAutoAppliedOutputKeyRef.current = key;
    if (audioProConfig.autoEqId !== detectedAutoEqMatch.profile.id) {
      handleUpdateAudioProConfig({
        autoEqId: detectedAutoEqMatch.profile.id,
        eq10PresetId: 'custom',
        eq10Gains: [...detectedAutoEqMatch.profile.gains] as Eq10Gains,
        deviceProfileId: null,
      });
    }
  }, [
    detectedAutoEqMatch,
    audioProConfig.autoEqAutoApply,
    audioProConfig.autoEqId,
    handleUpdateAudioProConfig,
  ]);

  const activeQualityBadge = useMemo(() => {
    if (!currentTrack) return { label: null as string | null, downgraded: false };
    const bufferLevel = getBufferPressureLevel();
    const fmt = (currentTrack.formatLabel || '').trim();
    const sample = (currentTrack.sampleRateLabel || '').trim();
    const url = (currentTrack.streamUrl || '').toLowerCase();
    const isSc = url.includes('/api/music/sc-stream') || /soundcloud/i.test(sample);
    const isSaavn = url.includes('saavncdn') || url.includes('jiosaavn') || /jiosaavn/i.test(sample);
    const isAudius = url.includes('audius') || /audius/i.test(sample);
    let label = fmt;
    if (isSc) {
      if (/aac|m4a/i.test(fmt)) label = /160/.test(fmt) ? 'AAC 160 · SC' : 'AAC · SC';
      else if (/opus/i.test(fmt)) label = 'Opus · SC';
      else label = 'MP3 · SC';
    } else if (isSaavn) {
      if (/_96\b/.test(url)) label = 'AAC 96';
      else if (/_160\b/.test(url)) label = 'AAC 160';
      else if (/_320\b/.test(url)) label = 'AAC 320';
      else label = fmt || 'AAC';
    } else if (isAudius) {
      label = fmt && !/youtube/i.test(fmt) ? `${fmt} · Audius` : 'MP3 · Audius';
    } else if (currentTrack.sourceType === 'stream' && !currentTrack.streamUrl && currentTrack.ytVideoId) {
      label = 'YT Audio';
    } else if (currentTrack.sourceType === 'local') {
      label = fmt || 'Local';
    }
    const downgraded =
      currentTrack.sourceType === 'stream' &&
      Boolean(currentTrack.streamUrl) &&
      (bufferLevel >= 1 || /_96\b/.test(url));
    return { label: label ? label.slice(0, 18) : null, downgraded };
  }, [currentTrack, isAudioBuffering]);

  const handleGetAudioEnergy = useCallback(() => engineRef.current?.getEnergyLevel() ?? 0, []);

  const handleChangePlaybackRate = (rate: number) => {
    setPlaybackRate(rate);
    engineRef.current?.setPlaybackRate(rate);
  };

  const handleCreatePlaylist = (name: string, description: string) => {
    const created = createPlaylistRecord(name, description);
    if (!created) return;
    setPlaylists((prev) => [...prev, created]);
    const uid = currentUserRef.current?.uid;
    if (uid) {
      void syncPlaylistUpsert(uid, created, true)
        .then(() => setCloudSyncError(''))
        .catch((err) => {
          console.error('Error guardando nueva playlist en Firestore:', err);
          setCloudSyncError('No se pudo guardar la nueva lista en Firestore.');
        });
    }
    navigateTo({ type: 'playlist', playlistId: created.id });
  };

  const handleImportPlaylist = useCallback(
    (name: string, description: string, tracks: Track[]) => {
      if (tracks.length === 0) return;
      const base = createPlaylistRecord(name, description);
      if (!base) return;
      const uniqueIds = Array.from(new Set(tracks.map((t) => t.id)));
      const created: Playlist = { ...base, trackIds: uniqueIds };

      setSavedStreamTracks((prev) => {
        const existingIds = new Set(prev.map((t) => t.id));
        const additions = tracks.filter(
          (t) => t.sourceType === 'stream' && !existingIds.has(t.id),
        );
        return additions.length > 0 ? [...additions, ...prev] : prev;
      });
      setTrackAddedAtMap(recordTrackAddedTimestamps(uniqueIds));
      setPlaylists((prev) => [...prev, created]);

      const uid = currentUserRef.current?.uid;
      if (uid) {
        const favSet = new Set(favoriteIdsRef.current);
        void Promise.all([
          syncPlaylistUpsert(uid, created, true),
          ...tracks.map((t) => syncSavedTrack(uid, t, favSet.has(t.id))),
        ])
          .then(() => setCloudSyncError(''))
          .catch((err) => {
            console.error('Error guardando lista importada en Firestore:', err);
            setCloudSyncError('No se pudo guardar la lista importada en Firestore.');
          });
      }

      navigateTo({ type: 'playlist', playlistId: created.id });
    },
    [navigateTo],
  );

  const handleTvAddToQueue = useCallback((track: Track) => {
    setSavedStreamTracks((prev) =>
      prev.some((t) => t.id === track.id) || track.sourceType !== 'stream' ? prev : [track, ...prev],
    );
    const base = playbackQueueRef.current.length > 0
      ? playbackQueueRef.current
      : currentTrackRef.current
        ? [currentTrackRef.current]
        : [];
    const nextQueue = [...base.filter((t) => t.id !== track.id), track];
    playbackQueueRef.current = nextQueue;
    setStreamSessionTracks(nextQueue);
  }, []);

  const handleTvPlayNext = useCallback((track: Track) => {
    setSavedStreamTracks((prev) =>
      prev.some((t) => t.id === track.id) || track.sourceType !== 'stream' ? prev : [track, ...prev],
    );
    const curId = currentTrackIdRef.current;
    const base = playbackQueueRef.current.filter((t) => t.id !== track.id);
    const curIdx = curId ? base.findIndex((t) => t.id === curId) : -1;
    const nextQueue =
      curIdx >= 0
        ? [...base.slice(0, curIdx + 1), track, ...base.slice(curIdx + 1)]
        : currentTrackRef.current
          ? [currentTrackRef.current, track, ...base.filter((t) => t.id !== currentTrackRef.current?.id)]
          : [track, ...base];
    playbackQueueRef.current = nextQueue;
    setStreamSessionTracks(nextQueue);
  }, []);

  const handleTvRemoveFromQueue = useCallback((trackId: string) => {
    const nextQueue = playbackQueueRef.current.filter((t) => t.id !== trackId);
    playbackQueueRef.current = nextQueue;
    setStreamSessionTracks(nextQueue);
  }, []);

  const handleTvClearQueue = useCallback(() => {
    const keep = currentTrackRef.current ? [currentTrackRef.current] : [];
    playbackQueueRef.current = keep;
    setStreamSessionTracks(keep);
  }, []);

  const handleTvSaveQueueAsPlaylist = useCallback(
    (tracks: Track[]) => {
      if (tracks.length === 0) return;
      const nowLabel = new Date().toLocaleDateString(
        preferences.language === 'en' ? 'en-US' : 'es-ES',
        { day: '2-digit', month: 'short' },
      );
      const name =
        preferences.language === 'en' ? `TV Session · ${nowLabel}` : `Sesión TV · ${nowLabel}`;
      const desc =
        preferences.language === 'en'
          ? 'Saved from MeloDix TV queue'
          : 'Guardada desde la cola de MeloDix TV';
      const base = createPlaylistRecord(name, desc);
      if (!base) return;
      const uniqueIds = Array.from(new Set(tracks.map((t) => t.id)));
      const created: Playlist = { ...base, trackIds: uniqueIds };

      setSavedStreamTracks((prev) => {
        const existingIds = new Set(prev.map((t) => t.id));
        const additions = tracks.filter(
          (t) => t.sourceType === 'stream' && !existingIds.has(t.id),
        );
        return additions.length > 0 ? [...additions, ...prev] : prev;
      });
      setTrackAddedAtMap(recordTrackAddedTimestamps(uniqueIds));
      setPlaylists((prev) => [...prev, created]);

      const uid = currentUserRef.current?.uid;
      if (uid) {
        const favSet = new Set(favoriteIdsRef.current);
        void Promise.all([
          syncPlaylistUpsert(uid, created, true),
          ...tracks.map((t) => syncSavedTrack(uid, t, favSet.has(t.id))),
        ]).catch((err) => {
          console.error('Error guardando sesión TV en Firestore:', err);
        });
      }
    },
    [preferences.language],
  );

  const handleTvExtendRadio = useCallback(
    (seedTrack: Track) => {
      void extendRadioQueue(seedTrack, false);
    },
    [extendRadioQueue],
  );

  const handleCreateWrappedPlaylist = useCallback(
    (year: number, tracks: Track[]) => {
      if (tracks.length === 0) return;
      const base = createPlaylistRecord(
        `Mi Top ${year} · Wrapped`,
        `Tus canciones más escuchadas en MeloDix durante ${year}.`,
      );
      if (!base) return;

      const uniqueIds = Array.from(new Set(tracks.map((t) => t.id)));
      const created: Playlist = { ...base, trackIds: uniqueIds };

      setSavedStreamTracks((prev) => {
        const existingIds = new Set(prev.map((t) => t.id));
        const additions = tracks.filter(
          (t) => t.sourceType === 'stream' && !existingIds.has(t.id),
        );
        return additions.length > 0 ? [...additions, ...prev] : prev;
      });
      setPlaylists((prev) => [...prev, created]);

      const uid = currentUserRef.current?.uid;
      if (uid) {
        const favSet = new Set(favoriteIdsRef.current);
        void Promise.all([
          syncPlaylistUpsert(uid, created, true),
          ...tracks.map((t) => syncSavedTrack(uid, t, favSet.has(t.id))),
        ])
          .then(() => setCloudSyncError(''))
          .catch((err) => {
            console.error('Error guardando playlist Wrapped en Firestore:', err);
            setCloudSyncError('No se pudo guardar la playlist de Wrapped en Firestore.');
          });
      }

      navigateTo({ type: 'playlist', playlistId: created.id });
    },
    [navigateTo],
  );

  const handleDeletePlaylist = (playlistId: string) => {
    clearLocalPlaylistCover(playlistId);
    setLocalPlaylistCovers((prev) => {
      if (!(playlistId in prev)) return prev;
      const next = { ...prev };
      delete next[playlistId];
      return next;
    });
    setPlaylists((prev) => prev.filter((p) => p.id !== playlistId));
    const uid = currentUserRef.current?.uid;
    if (uid) {
      void syncPlaylistDelete(uid, playlistId).catch((err) => {
        console.error('Error eliminando playlist en Firestore:', err);
      });
    }
    if (activeView.type === 'playlist' && activeView.playlistId === playlistId) {
      navigateTo({ type: 'library' });
    }
  };

  const handleSaveEditedPlaylist = useCallback(
    (payload: {
      playlistId: string;
      name: string;
      description: string;
      cover: PlaylistCoverChoice;
    }) => {
      const { playlistId, name, description, cover } = payload;
      let coverPatch: string | null = null;
      let syncCoverValue: string | undefined;

      if (cover.kind === 'local') {
        const ok = setLocalPlaylistCover(playlistId, cover.dataUrl);
        if (ok) {
          setLocalPlaylistCovers((prev) => ({ ...prev, [playlistId]: cover.dataUrl }));
        } else {
          showDiscoveryToast('La imagen es demasiado grande. Prueba con otra más ligera.');
        }
        coverPatch = null;
        syncCoverValue = '';
      } else if (cover.kind === 'remote') {
        clearLocalPlaylistCover(playlistId);
        setLocalPlaylistCovers((prev) => {
          if (!(playlistId in prev)) return prev;
          const next = { ...prev };
          delete next[playlistId];
          return next;
        });
        coverPatch = cover.url;
        syncCoverValue = cover.url;
      } else {
        clearLocalPlaylistCover(playlistId);
        setLocalPlaylistCovers((prev) => {
          if (!(playlistId in prev)) return prev;
          const next = { ...prev };
          delete next[playlistId];
          return next;
        });
        coverPatch = null;
        syncCoverValue = '';
      }

      const updatedPlaylists = updatePlaylistDetails(playlistsRef.current, playlistId, {
        name,
        description,
        coverUrl: coverPatch,
      });
      const changed = updatedPlaylists.find((p) => p.id === playlistId);
      setPlaylists((prev) =>
        updatePlaylistDetails(prev, playlistId, {
          name,
          description,
          coverUrl: coverPatch,
        }),
      );

      const uid = currentUserRef.current?.uid;
      if (uid && changed) {
        const cloudPayload: Playlist =
          syncCoverValue === '' ? { ...changed, coverUrl: '' } : changed;
        void syncPlaylistUpsert(uid, cloudPayload, false)
          .then(() => setCloudSyncError(''))
          .catch((err) => {
            console.error('Error actualizando playlist en Firestore:', err);
            setCloudSyncError('No se pudieron sincronizar los cambios de la lista en la nube.');
          });
      }
      showDiscoveryToast('Lista actualizada.');
    },
    [showDiscoveryToast],
  );

  const handleAddTrackToPlaylist = useCallback(
    (playlistId: string, trackId: string, targetTrack: Track | null) => {
      if (targetTrack) rememberStreamTrack(targetTrack);

      const updatedPlaylists = addTrackToPlaylist(playlistsRef.current, playlistId, trackId);
      const changed = updatedPlaylists.find((p) => p.id === playlistId);
      setPlaylists((prev) => addTrackToPlaylist(prev, playlistId, trackId));
      setTrackAddedAtMap(recordTrackAddedTimestamps([trackId]));

      const uid = currentUserRef.current?.uid;
      if (uid && changed) {
        const isFav = favoriteIdsRef.current.includes(trackId);
        void Promise.all([
          syncPlaylistUpsert(uid, changed, false),
          targetTrack ? syncSavedTrack(uid, targetTrack, isFav) : Promise.resolve(),
        ])
          .then(() => setCloudSyncError(''))
          .catch((err) => {
            console.error('Error guardando canción en playlist de Firestore:', err);
            setCloudSyncError(
              'No se pudo guardar la canción en la playlist de la nube. Comprueba tu conexión o las reglas de Firestore.',
            );
          });
      }
    },
    [rememberStreamTrack],
  );

  const handleRemoveTrackFromPlaylist = useCallback((playlistId: string, trackId: string) => {
    const updatedPlaylists = removeTrackFromPlaylist(playlistsRef.current, playlistId, trackId);
    const changed = updatedPlaylists.find((p) => p.id === playlistId);
    setPlaylists((prev) => removeTrackFromPlaylist(prev, playlistId, trackId));

    const uid = currentUserRef.current?.uid;
    if (uid && changed) {
      void syncPlaylistUpsert(uid, changed, false)
        .then(() => setCloudSyncError(''))
        .catch((err) => {
          console.error('Error actualizando playlist en Firestore:', err);
        });
    }
  }, []);

  const handleReorderPlaylistTrack = useCallback(
    (playlistId: string, fromTrackId: string, toTrackId: string) => {
      if (fromTrackId === toTrackId) return;
      const updatedPlaylists = reorderTrackInPlaylist(
        playlistsRef.current,
        playlistId,
        fromTrackId,
        toTrackId,
      );
      const changed = updatedPlaylists.find((p) => p.id === playlistId);
      setPlaylists((prev) => reorderTrackInPlaylist(prev, playlistId, fromTrackId, toTrackId));

      const uid = currentUserRef.current?.uid;
      if (uid && changed) {
        void syncPlaylistUpsert(uid, changed, false)
          .then(() => setCloudSyncError(''))
          .catch((err) => {
            console.error('Error reordenando playlist en Firestore:', err);
          });
      }
    },
    [],
  );

  const handlePlayShuffledList = useCallback(
    (tracks: Track[]) => {
      if (tracks.length === 0) return;
      const idx = Math.floor(Math.random() * tracks.length);
      setShuffle(true);
      playSpecificTrack(tracks[idx], tracks, false);
    },
    [playSpecificTrack],
  );

  const cancelLibCoverLongPress = useCallback(() => {
    if (libPressTimerRef.current !== null) {
      window.clearTimeout(libPressTimerRef.current);
      libPressTimerRef.current = null;
    }
    libPressStartRef.current = null;
  }, []);

  const startLibCoverLongPress = useCallback(
    (
      e: ReactPointerEvent<HTMLElement>,
      sheet: {
        title: string;
        subtitle: string;
        coverUrl?: string;
        isFavorites?: boolean;
        playlistId?: string;
        tracks: Track[];
      },
    ) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      cancelLibCoverLongPress();
      libPressStartRef.current = { x: e.clientX, y: e.clientY };
      libPressTimerRef.current = window.setTimeout(() => {
        libPressTimerRef.current = null;
        libPressStartRef.current = null;
        suppressLibClickUntilRef.current = Date.now() + 650;
        triggerHaptic(22);
        setLibraryActionSheet(sheet);
      }, 420);
    },
    [cancelLibCoverLongPress],
  );

  const moveLibCoverLongPress = useCallback(
    (e: ReactPointerEvent<HTMLElement>) => {
      const start = libPressStartRef.current;
      if (!start) return;
      if (Math.hypot(e.clientX - start.x, e.clientY - start.y) > 10) {
        cancelLibCoverLongPress();
      }
    },
    [cancelLibCoverLongPress],
  );

  const cancelBatchOfflineDownload = useCallback(() => {
    batchDownloadAbortRef.current?.abort();
    batchDownloadAbortRef.current = null;
    setBatchDownload(null);
  }, []);

  const startBatchOfflineDownload = useCallback(
    (title: string, tracks: Track[]) => {
      if (tracks.length === 0) {
        showDiscoveryToast('Esta lista no tiene canciones para descargar.');
        return;
      }
      const alreadyOffline = new Set(getOfflineTrackIds());
      const missing = tracks.filter((t) => !alreadyOffline.has(t.id));
      if (missing.length === 0) {
        showDiscoveryToast(`«${title}» ya está disponible sin conexión.`);
        return;
      }
      batchDownloadAbortRef.current?.abort();
      const controller = new AbortController();
      batchDownloadAbortRef.current = controller;
      setBatchDownload({
        title,
        progress: {
          active: true,
          done: 0,
          total: missing.length,
          currentTitle: missing[0].title,
          currentPercent: 0,
          succeeded: 0,
          failed: 0,
        },
      });
      void downloadAlbumOffline(missing, {
        signal: controller.signal,
        onProgress: (progress) => {
          if (batchDownloadAbortRef.current === controller) {
            setBatchDownload({ title, progress });
          }
        },
      }).then((result) => {
        if (batchDownloadAbortRef.current !== controller) return;
        batchDownloadAbortRef.current = null;
        setBatchDownload(null);
        if (result.aborted) {
          showDiscoveryToast(
            result.succeeded > 0
              ? `Descarga cancelada (${result.succeeded} guardadas sin conexión).`
              : 'Descarga sin conexión cancelada.',
          );
          return;
        }
        if (result.failed === 0) {
          showDiscoveryToast(
            `«${title}» guardada sin conexión (${result.succeeded} ${
              result.succeeded === 1 ? 'canción' : 'canciones'
            }).`,
          );
        } else {
          showDiscoveryToast(
            `«${title}»: ${result.succeeded} guardadas, ${result.failed} no disponibles.`,
          );
        }
      });
    },
    [showDiscoveryToast],
  );

  const handleExportBackup = useCallback(() => {
    const payload = {
      app: 'MeloDix',
      exportedAt: new Date().toISOString(),
      library: {
        favoriteIds,
        playlists,
        volume,
        eqPreset,
        eqGains,
        savedStreamTracks,
        followedArtists,
      },
      preferences,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `melodix-backup-${toLocalDateKey(Date.now())}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }, [favoriteIds, playlists, volume, eqPreset, eqGains, savedStreamTracks, followedArtists, preferences]);

  const handleToggleFollowArtist = useCallback(
    (artist: { name: string; browseId?: string; avatarUrl?: string; subtitle?: string }) => {
      if (!artist.name.trim()) return;
      const { next, added, record } = toggleFollowedArtistInList(followedArtistsRef.current, artist);
      followedArtistsRef.current = next;
      setFollowedArtists(next);
      const uid = currentUserRef.current?.uid;
      if (uid) {
        if (added) {
          void syncFollowedArtistUpsert(uid, record).catch((err) => {
            console.error('Error guardando artista seguido en Firestore:', err);
          });
        } else {
          void syncFollowedArtistDelete(uid, record.id).catch((err) => {
            console.error('Error eliminando artista seguido en Firestore:', err);
          });
        }
      }
    },
    [],
  );

  const handleImportBackup = useCallback(async (file: File) => {
    const text = await file.text();
    let parsedRaw: unknown;
    try {
      parsedRaw = JSON.parse(text);
    } catch {
      throw new Error('El archivo de respaldo no contiene JSON válido.');
    }
    if (!parsedRaw || typeof parsedRaw !== 'object' || Array.isArray(parsedRaw)) {
      throw new Error('El archivo de respaldo no tiene el formato esperado de MeloDix.');
    }
    const parsed = parsedRaw as {
      library?: unknown;
      preferences?: Partial<AppPreferences>;
    };
    const sanitized = sanitizePersistedState(parsed.library ?? parsed, DEFAULT_PERSISTED);
    setFavoriteIds(sanitized.favoriteIds);
    setPlaylists(sanitized.playlists);
    setVolume(sanitized.volume);
    setEqPreset(sanitized.eqPreset);
    setEqGains(sanitized.eqGains);
    setSavedStreamTracks(sanitized.savedStreamTracks ?? []);
    if (sanitized.followedArtists) {
      setFollowedArtists(sanitized.followedArtists);
    }
    engineRef.current?.setVolume(sanitized.volume);
    engineRef.current?.setEqGains(sanitized.eqGains);
    if (parsed.preferences && typeof parsed.preferences === 'object') {
      setPreferences((prev) => ({ ...prev, ...parsed.preferences }));
    }

    const uid = currentUserRef.current?.uid;
    if (uid) {
      const favSet = new Set(sanitized.favoriteIds);
      for (const pl of sanitized.playlists) {
        void syncPlaylistUpsert(uid, pl, false).catch(() => {});
      }
      for (const track of sanitized.savedStreamTracks ?? []) {
        void syncSavedTrack(uid, track, favSet.has(track.id)).catch(() => {});
      }
    }
  }, []);

  const handleClearListeningHistory = useCallback(() => {
    setListeningEvents([]);
    try {
      window.localStorage.removeItem(LISTENING_STORAGE_KEY);
    } catch {
      // Ignore storage errors
    }
  }, []);

  const handleClearSavedCache = useCallback(() => {
    const keepIds = new Set<string>(favoriteIds);
    for (const pl of playlists) {
      for (const tid of pl.trackIds) keepIds.add(tid);
    }
    setSavedStreamTracks((prev) => prev.filter((t) => keepIds.has(t.id)));
  }, [favoriteIds, playlists]);

  const handleSelectTopSuggestQuery = (value: string) => {
    setGlobalSearchInput(value);
    setTopSearchFocused(false);
    topSearchSuggest.resetSelection();
    topSearchInputRef.current?.blur();
    setExploreSearchRequest({ query: value, nonce: Date.now() });
    navigateTo({ type: 'explore' });
  };

  const handleSelectTopSuggestArtist = (artist: ArtistSummary) => {
    setTopSearchFocused(false);
    topSearchSuggest.resetSelection();
    topSearchInputRef.current?.blur();
    openArtist(artist.name, artist.browseId);
  };

  const handleSelectTopSuggestItem = (item: SearchSuggestionItem) => {
    setTopSearchFocused(false);
    topSearchSuggest.resetSelection();
    topSearchInputRef.current?.blur();
    if (item.kind === 'album' && item.albumId) {
      openAlbum(
        {
          browseId: item.albumId,
          title: item.title,
          year: item.year || String(new Date().getFullYear()),
          typeLabel: 'Álbum',
          coverUrl: item.coverUrl,
        },
        item.artist,
        item.artistBrowseId,
      );
      return;
    }
    if (item.track) {
      playSpecificTrack(item.track, [item.track], false);
      return;
    }
    setGlobalSearchInput(item.title);
    setExploreSearchRequest({ query: item.title, nonce: Date.now() });
    navigateTo({ type: 'explore' });
  };

  const handleTopSearchSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (topSearchFocused && !isLocalFilterView && topSearchSuggest.activeIndex >= 0) {
      const entry = topSearchSuggest.navEntries[topSearchSuggest.activeIndex];
      if (entry) {
        if (entry.kind === 'didYouMean' || entry.kind === 'query') handleSelectTopSuggestQuery(entry.value);
        else if (entry.kind === 'artist') handleSelectTopSuggestArtist(entry.artist);
        else handleSelectTopSuggestItem(entry.item);
        return;
      }
    }
    const trimmed = globalSearchInput.trim();
    if (!trimmed) return;
    setTopSearchFocused(false);
    topSearchSuggest.resetSelection();
    topSearchInputRef.current?.blur();
    setExploreSearchRequest({ query: trimmed, nonce: Date.now() });
    navigateTo({ type: 'explore' });
  };

  if (activeView.type !== 'lyrics' && activeView.type !== 'tv') {
    lastNonLyricsViewRef.current = activeView;
  }
  const renderedMainView: NavView =
    (isMobileViewport && activeView.type === 'lyrics') || activeView.type === 'tv'
      ? lastNonLyricsViewRef.current
      : activeView;

  const activePlaylist =
    renderedMainView.type === 'playlist'
      ? playlists.find((p) => p.id === renderedMainView.playlistId) ?? null
      : null;

  const isMobileNowPlayingFullscreen = activeView.type === 'lyrics' && Boolean(currentTrack);
  const activeSeason = resolveEffectiveSeason(preferences.seasonOverride, isAdmin);

  return (
    <div
      data-playback-state={isPlaying ? 'playing' : 'paused'}
      className={`relative isolate h-[100dvh] lg:h-screen w-full overflow-hidden bg-[#090611] text-[#F5F3FF] flex flex-col ${
        preferences.reducedMotion ? 'glass-reduced-motion' : ''
      }`}
    >
      {isGlassTheme && (
        <div
          aria-hidden="true"
          style={{ contain: 'layout style paint' }}
          className="pointer-events-none fixed inset-0 -z-10 overflow-hidden bg-[#070812]"
        >
          {currentTrack?.coverUrl && !glassArtError && (
            <img
              key={currentTrack.coverUrl}
              src={currentTrack.coverUrl}
              alt=""
              referrerPolicy="no-referrer"
              onError={() => setGlassArtError(true)}
              className="absolute -inset-12 h-[calc(100%+6rem)] w-[calc(100%+6rem)] object-cover opacity-55 blur-[28px] saturate-150 scale-110 transform-gpu will-change-transform transition-opacity duration-700"
            />
          )}
          <div
            className="glass-orb-a absolute -top-[18%] -left-[12%] h-[68vmax] w-[68vmax] rounded-full opacity-75 transform-gpu transition-[background] duration-700"
            style={{
              background: `radial-gradient(circle, rgba(${glassPalette.primary.r}, ${glassPalette.primary.g}, ${glassPalette.primary.b}, 0.58) 0%, transparent 68%)`,
            }}
          />
          <div
            className="glass-orb-b absolute -bottom-[20%] -right-[10%] h-[72vmax] w-[72vmax] rounded-full opacity-70 transform-gpu transition-[background] duration-700"
            style={{
              background: `radial-gradient(circle, rgba(${glassPalette.secondary.r}, ${glassPalette.secondary.g}, ${glassPalette.secondary.b}, 0.52) 0%, transparent 68%)`,
            }}
          />
          <div
            className="absolute inset-0"
            style={{
              background:
                'radial-gradient(circle at 50% 0%, rgba(10, 12, 22, 0.24) 0%, rgba(7, 8, 16, 0.62) 100%)',
            }}
          />
        </div>
      )}

      <SeasonalBackdrop
        season={activeSeason}
        reducedMotion={preferences.reducedMotion}
      />

      <DesktopStartupSplash reducedMotion={preferences.reducedMotion} isReady={!feedLoading} />

      {/* Background app shell that gently scales into depth as the single real mobile sheet slides up */}
      <div
        ref={mobileShellRef}
        className="flex-1 min-h-0 flex flex-col"
      >
      {/* Slim Top Header in MeloDix purple tones */}
      <header
        className="relative z-40 flex glass-chrome shrink-0 border-b border-[#241A3D] bg-[#0A0713] px-3 pt-[calc(0.5rem+var(--safe-top))] pb-2 lg:pt-0 lg:pb-0 lg:h-12 lg:px-4 items-center justify-between gap-3"
      >
        <div className="flex items-center gap-2 min-w-0 flex-1">
          <button
            type="button"
            onClick={() => {
              if (window.innerWidth >= 1024) {
                setDesktopSidebarExpanded((prev) => !prev);
              } else {
                setMobileSidebarOpen(true);
              }
            }}
            aria-label={i18n.header.toggleSidebar}
            className="p-2 rounded-lg text-[#B6A9D6] hover:text-[#F5F3FF] hover:bg-[#19112E] transition-colors shrink-0"
          >
            <Menu className="h-4 w-4" />
          </button>

          <div className="hidden sm:flex items-center gap-0.5 shrink-0">
            <button
              type="button"
              disabled={!canGoBack}
              onClick={goBack}
              aria-label={i18n.header.back}
              className="p-1.5 rounded-md text-[#9687BC] hover:text-[#F5F3FF] disabled:opacity-30 transition-colors"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <button
              type="button"
              disabled={!canGoForward}
              onClick={goForward}
              aria-label={i18n.header.forward}
              className="p-1.5 rounded-md text-[#9687BC] hover:text-[#F5F3FF] disabled:opacity-30 transition-colors"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>

          <form onSubmit={handleTopSearchSubmit} className="relative flex-1 max-w-md">
            <Search
              className="h-3.5 w-3.5 text-[#8B7FA8] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              ref={topSearchInputRef}
              type="search"
              value={globalSearchInput}
              onFocus={() => setTopSearchFocused(true)}
              onBlur={() => setTopSearchFocused(false)}
              onChange={(e) => {
                const nextValue = e.target.value;
                setGlobalSearchInput(nextValue);
                setTopSearchFocused(true);
                if (isLocalFilterView) {
                  startTransition(() => setLibrarySearchQuery(nextValue));
                }
              }}
              onKeyDown={(e) => {
                if (isLocalFilterView) return;
                if (e.key === 'ArrowDown') {
                  e.preventDefault();
                  setTopSearchFocused(true);
                  topSearchSuggest.moveSelection(1);
                } else if (e.key === 'ArrowUp') {
                  e.preventDefault();
                  setTopSearchFocused(true);
                  topSearchSuggest.moveSelection(-1);
                } else if (e.key === 'Escape') {
                  setTopSearchFocused(false);
                  topSearchSuggest.resetSelection();
                }
              }}
              placeholder={i18n.header.searchPlaceholder}
              aria-label={i18n.header.searchLabel}
              className="w-full rounded-lg border border-[#2C204A] bg-[#140E24] pl-8 pr-8 sm:pr-14 py-1.5 text-xs text-[#F5F3FF] placeholder:text-[#8B7FA8] focus:border-[#A855F7] focus:outline-none"
            />
            {globalSearchInput ? (
              <button
                type="button"
                onClick={() => {
                  setGlobalSearchInput('');
                  topSearchSuggest.resetSelection();
                  startTransition(() => setLibrarySearchQuery(''));
                }}
                aria-label={i18n.header.clearSearch}
                className="absolute right-2 top-1/2 -translate-y-1/2 p-0.5 text-[#8B7FA8] hover:text-[#F5F3FF]"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            ) : (
              <span className="hidden sm:inline-block absolute right-2.5 top-1/2 -translate-y-1/2 font-mono text-[10px] text-[#7D709E] pointer-events-none">
                Ctrl F
              </span>
            )}

            {topSearchFocused && !isLocalFilterView && globalSearchInput.trim().length >= 2 && (
              <SearchSuggestionsDropdown
                query={globalSearchInput}
                data={topSearchSuggest.data}
                loading={topSearchSuggest.loading}
                showDidYouMean={topSearchSuggest.showDidYouMean}
                activeIndex={topSearchSuggest.activeIndex}
                onHoverIndex={topSearchSuggest.setActiveIndex}
                followedArtists={followedArtists}
                onSelectQuery={handleSelectTopSuggestQuery}
                onSelectArtist={handleSelectTopSuggestArtist}
                onSelectItem={handleSelectTopSuggestItem}
                onToggleFollowArtist={handleToggleFollowArtist}
                className="max-sm:!fixed max-sm:!left-3 max-sm:!right-3 max-sm:!top-[calc(3.25rem+var(--safe-top))]"
              />
            )}
          </form>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {isAdmin && (
            <button
              type="button"
              onClick={() => navigateTo({ type: 'tv' })}
              title={preferences.language === 'en' ? 'Open TV Mode (Admin)' : 'Abrir Modo TV (Admin)'}
              aria-label={preferences.language === 'en' ? 'Open TV Mode' : 'Abrir Modo TV'}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-[#3B2A68] bg-[#19112E] hover:bg-[#241842] text-xs font-medium text-[#E9D5FF] transition-colors whitespace-nowrap shrink-0"
            >
              <Tv className="h-3.5 w-3.5 text-[#C084FC]" aria-hidden="true" />
              <span className="hidden sm:inline">TV</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setAuthModalOpen(true)}
            aria-label={currentUser ? i18n.header.manageAccount : i18n.header.signInOrCreate}
            className={`inline-flex items-center gap-2 px-2 sm:px-2.5 ${
              isAdmin ? 'py-1' : 'py-1.5'
            } rounded-lg border border-[#2F2352] bg-[#140E24] hover:bg-[#1E1538] text-xs font-medium text-[#E9D5FF] transition-colors whitespace-nowrap`}
          >
            {currentUser ? (
              <>
                {currentUser.photoURL && !avatarLoadError ? (
                  <img
                    src={currentUser.photoURL}
                    alt={currentUser.displayName || currentUser.email || 'Foto de cuenta'}
                    referrerPolicy="no-referrer"
                    onError={() => setAvatarLoadError(true)}
                    className="h-5 w-5 rounded-full object-cover border border-[#C084FC]/50 shrink-0"
                  />
                ) : (
                  <span className="h-5 w-5 rounded-full bg-[#9333EA] text-[10px] font-bold text-white flex items-center justify-center shrink-0">
                    {(currentUser.displayName || currentUser.email || 'M').slice(0, 1).toUpperCase()}
                  </span>
                )}
                <span className="hidden sm:flex flex-col items-start text-left leading-tight">
                  <span className="max-w-[125px] truncate">
                    {currentUser.displayName || currentUser.email?.split('@')[0] || i18n.header.myAccount}
                  </span>
                  {isAdmin && (
                    <span className="text-[10px] font-semibold text-[#FACC15] leading-none">
                      {i18n.header.admin}
                    </span>
                  )}
                </span>
                {isAdmin && (
                  <span className="sm:hidden text-[10px] font-semibold text-[#FACC15] leading-none">
                    {i18n.header.adminShort}
                  </span>
                )}
              </>
            ) : (
              <>
                <UserIcon className="h-3.5 w-3.5 text-[#C084FC]" aria-hidden="true" />
                <span className="hidden sm:inline">{i18n.header.account}</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={() => navigateTo({ type: 'about' })}
            aria-label={i18n.header.aboutAria}
            className="hidden lg:flex items-center gap-2 pl-1 pr-2 py-1 rounded-lg hover:bg-[#19112E] transition-colors"
          >
            <img
              src="/assets/aistudio/Imagen_de_ChatGPT_18_dic_2026__09_29_52_e61e2569.png"
              alt="Logo de MeloDix"
              className="h-7 w-7 rounded-md object-cover border border-[#3B2F63]"
            />
            <span className="font-display text-sm font-bold tracking-tight text-[#F5F3FF]">
              MeloDix
            </span>
          </button>
        </div>
      </header>

      <div className="flex-1 min-h-0 flex">
        <Sidebar
          activeView={activeView}
          onSelectView={navigateTo}
          playlists={playlists}
          favoriteCount={favoriteIds.length}
          totalCount={libraryTracks.length}
          togetherPendingCount={incomingInvites.length + incomingFriendRequests.length}
          isAdmin={isAdmin}
          expandedDesktop={desktopSidebarExpanded}
          onOpenNewPlaylist={() => setNewPlaylistOpen(true)}
          onEditPlaylist={(playlistId) => setEditingPlaylistId(playlistId)}
          onDeletePlaylist={handleDeletePlaylist}
          mobileOpen={mobileSidebarOpen}
          onOpenMobile={() => setMobileSidebarOpen(true)}
          onCloseMobile={() => setMobileSidebarOpen(false)}
          swipeEnabled={
            !isMobileNowPlayingFullscreen &&
            !newPlaylistOpen &&
            !editingPlaylistId &&
            !authModalOpen &&
            !licenseOpen &&
            !exitConfirmOpen &&
            !addToPlaylistTrack
          }
          language={preferences.language}
          onPrefetchView={handlePrefetchView}
        />

        <main
          ref={mainScrollRef}
          className={`flex-1 min-w-0 overflow-y-auto ${
            !isMobileViewport && activeView.type === 'lyrics'
              ? 'p-0 lg:px-7 lg:py-6'
              : 'px-3 py-3 sm:px-4 sm:py-5 lg:px-7 lg:py-6'
          }`}
        >
          <div
            key={getViewScrollKey(renderedMainView)}
            className={`mx-auto w-full max-w-[1920px] flex flex-col gap-3.5 sm:gap-6 ${
              !preferences.reducedMotion ? 'melodix-view-enter' : ''
            }`}
          >
            {renderedMainView.type === 'home' ? (
              <HomeView
                feed={homeFeed}
                loading={feedLoading}
                errorMsg={feedError}
                playlists={playlists}
                allTracks={allKnownTracks}
                discoveryPool={discoveryPool}
                followedReleases={followedReleases}
                currentTrackId={currentTrackId}
                isPlaying={isPlaying}
                favoriteIds={favoriteIds}
                userName={currentUser?.displayName ?? currentUser?.email?.split('@')[0] ?? null}
                isAdmin={isAdmin}
                language={preferences.language}
                listeningEvents={listeningEvents}
                followedArtists={followedArtists}
                feedback={discoveryFeedback}
                queueVarietyMode={discoveryFeedback.queueVarietyMode}
                selectedMood={discoveryFeedback.selectedMood}
                onChangeVarietyMode={handleChangeVarietyMode}
                onChangeMood={handleChangeMood}
                onRetry={loadFeed}
                onPlayTrack={playSpecificTrack}
                onStartRadio={handleStartRadio}
                onDislikeTrack={handleDislikeTrack}
                onPrefetchTrack={prefetchTrack}
                onToggleFavorite={handleToggleFavoriteTrack}
                onOpenArtist={openArtist}
                onOpenAlbum={openAlbum}
                onSelectView={(v) => {
                  if (v.type === 'explore') setExploreInitialTab('trending');
                  navigateTo(v);
                }}
                onOpenTop100={() => {
                  setExploreInitialTab('top100');
                  navigateTo({ type: 'explore' });
                }}
                onOpenWrapped={() => navigateTo({ type: 'wrapped' })}
                onOpenSpanishCatalog={() => {
                  setExploreInitialTab('trending');
                  navigateTo({ type: 'explore' });
                }}
              />
            ) : renderedMainView.type === 'explore' ? (
              <Suspense fallback={<div className="h-64 rounded-2xl border border-[#2C204A] bg-[#140E24] animate-pulse" />}>
              <ExploreView
                initialFeed={homeFeed}
                externalSearchRequest={exploreSearchRequest}
                defaultSource={preferences.preferredSource}
                initialBrowseTab={exploreInitialTab}
                selectedTopCountry={discoveryFeedback.selectedTopCountry}
                onChangeTopCountry={handleChangeTopCountry}
                currentTrackId={currentTrackId}
                isPlaying={isPlaying}
                favoriteIds={favoriteIds}
                dislikedTrackIds={discoveryFeedback.dislikedTrackIds}
                followedArtists={followedArtists}
                onPlayTrack={(track, queue, openLyrics) =>
                  playSpecificTrack(track, queue, openLyrics)
                }
                onStartRadio={handleStartRadio}
                onPrefetchTrack={prefetchTrack}
                onToggleFavorite={handleToggleFavoriteTrack}
                onDislikeTrack={handleDislikeTrack}
                onToggleFollowArtist={handleToggleFollowArtist}
                onOpenAddToPlaylist={(track) => {
                  rememberStreamTrack(track);
                  setAddToPlaylistTrack(track);
                }}
                onOpenArtist={openArtist}
                onOpenAlbum={openAlbum}
                onRefreshFeed={loadFeed}
              />
              </Suspense>
            ) : renderedMainView.type === 'artist' ? (
              <Suspense fallback={<div className="h-64 rounded-2xl border border-[#2C204A] bg-[#140E24] animate-pulse" />}>
              <ArtistView
                artistId={renderedMainView.artistId}
                artistName={renderedMainView.artistName}
                currentTrackId={currentTrackId}
                isPlaying={isPlaying}
                favoriteIds={favoriteIds}
                followedArtists={followedArtists}
                onPlayTrack={playSpecificTrack}
                onToggleFavorite={handleToggleFavoriteTrack}
                onToggleFollowArtist={handleToggleFollowArtist}
                onOpenAddToPlaylist={(track) => {
                  rememberStreamTrack(track);
                  setAddToPlaylistTrack(track);
                }}
                onOpenArtist={openArtist}
                onOpenAlbum={openAlbum}
              />
              </Suspense>
            ) : renderedMainView.type === 'album' ? (
              <Suspense fallback={<div className="h-64 rounded-2xl border border-[#2C204A] bg-[#140E24] animate-pulse" />}>
              <AlbumView
                albumId={renderedMainView.albumId}
                albumTitle={renderedMainView.albumTitle}
                artistName={renderedMainView.artistName}
                artistId={renderedMainView.artistId}
                coverUrl={renderedMainView.coverUrl}
                year={renderedMainView.year}
                typeLabel={renderedMainView.typeLabel}
                currentTrackId={currentTrackId}
                isPlaying={isPlaying}
                favoriteIds={favoriteIds}
                onBackToArtist={() => {
                  const prevIdx = historyIndexRef.current - 1;
                  const prevView = prevIdx >= 0 ? viewHistoryRef.current[prevIdx] : undefined;
                  const sameArtist =
                    prevView?.type === 'artist' &&
                    ((Boolean(prevView.artistId && renderedMainView.artistId) &&
                      prevView.artistId === renderedMainView.artistId) ||
                      prevView.artistName.trim().toLowerCase() ===
                        renderedMainView.artistName.trim().toLowerCase());
                  if (sameArtist) {
                    goBack();
                    return;
                  }
                  openArtist(renderedMainView.artistName, renderedMainView.artistId);
                }}
                onOpenArtist={openArtist}
                onPlayTrack={playSpecificTrack}
                onPlayShuffled={(albumTracks) => {
                  if (albumTracks.length === 0) return;
                  const copy = [...albumTracks];
                  for (let i = copy.length - 1; i > 0; i -= 1) {
                    const j = Math.floor(Math.random() * (i + 1));
                    [copy[i], copy[j]] = [copy[j], copy[i]];
                  }
                  setShuffle(true);
                  playSpecificTrack(copy[0], copy, false);
                }}
                onToggleFavorite={handleToggleFavoriteTrack}
                onOpenAddToPlaylist={(track) => {
                  rememberStreamTrack(track);
                  setAddToPlaylistTrack(track);
                }}
              />
              </Suspense>
            ) : renderedMainView.type === 'lyrics' ? (
              <Suspense
                fallback={
                  <div
                    className={`h-[100dvh] w-full ${
                      isGlassTheme ? 'bg-transparent' : 'bg-[#120726]'
                    } lg:h-[calc(100vh-116px)] lg:rounded-2xl lg:border lg:border-[#2C204A] lg:bg-[#140E24]`}
                  />
                }
              >
              <LyricsView
                track={currentTrack}
                isPlaying={isPlaying}
                isBuffering={isAudioBuffering}
                playbackRate={playbackRate}
                isFavorite={currentTrack ? favoriteIds.includes(currentTrack.id) : false}
                isInPlaylist={
                  currentTrack
                    ? playlists.some((p) => p.trackIds.includes(currentTrack.id))
                    : false
                }
                shuffle={shuffle}
                repeatMode={repeatMode}
                listeningEvents={listeningEvents}
                isSignedIn={Boolean(currentUser)}
                isAdmin={isAdmin}
                preferences={preferences}
                onUpdatePreferences={updatePreferences}
                onOpenAuth={() => setAuthModalOpen(true)}
                onTogglePlay={handleTogglePlay}
                onPrev={() => handleStepTrack('prev')}
                onNext={() => handleStepTrack('next')}
                onToggleShuffle={() => setShuffle((prev) => !prev)}
                onCycleRepeat={handleCycleRepeat}
                onToggleFavorite={() => {
                  if (currentTrack) {
                    handleToggleFavoriteTrack(currentTrack);
                  }
                }}
                onOpenAddToPlaylist={() => {
                  if (currentTrack) {
                    rememberStreamTrack(currentTrack);
                    setAddToPlaylistTrack(currentTrack);
                  }
                }}
                onSeek={handleSeek}
                onOpenArtist={openArtist}
                onSearchPlayTrack={(queryText) => {
                  setExploreSearchRequest({ query: queryText, nonce: Date.now() });
                  navigateTo({ type: 'explore' });
                }}
                onGoToExplore={() => navigateTo({ type: 'explore' })}
                onMinimize={leaveLyrics}
                onOpenEqualizer={() => navigateTo({ type: 'equalizer' })}
                canvasBackground={audioProConfig.canvasBackground}
                onToggleCanvasBackground={() =>
                  handleUpdateAudioProConfig({ canvasBackground: !audioProConfig.canvasBackground })
                }
                getAudioEnergy={handleGetAudioEnergy}
                onOpenSleepTimer={() => setSleepTimerModalOpen(true)}
                sleepTimerLabel={sleepTimerLabel}
                onShareTrack={(tr) => setShareCardTrack(tr)}
              />
              </Suspense>
            ) : renderedMainView.type === 'together' ? (
              <Suspense fallback={<div className="h-64 rounded-2xl border border-[#2C204A] bg-[#140E24] animate-pulse" />}>
              <TogetherView
                user={currentUser}
                allKnownTracks={allKnownTracks}
                personalPlaylists={playlists}
                favoriteIds={favoriteIds}
                currentTrack={currentTrack}
                activeSyncedRoomId={activeSyncedRoomId}
                incomingInvites={incomingInvites}
                incomingFriendRequests={incomingFriendRequests}
                rulesMissingExternal={togetherRulesMissing}
                initialTab={renderedMainView.initialTab}
                initialRoomId={renderedMainView.roomId}
                initialPlaylistId={renderedMainView.playlistId}
                onOpenAuth={() => setAuthModalOpen(true)}
                onActivateSyncedRoom={handleActivateSyncedRoom}
                onLeaveSyncedRoom={handleLeaveSyncedRoom}
                onSyncedTogglePlay={handleSyncedTogglePlay}
                onSyncedSeek={handleSyncedSeek}
                onSyncedStepTrack={(dir) => handleSyncedStepTrack(dir, false)}
                onSyncedSelectTrack={handleSyncedSelectTrack}
                onPlayLocalTrack={(track, queue) => playSpecificTrack(track, queue, false)}
                onApplySavedPlaylistLocal={handleApplySavedPlaylistLocal}
                onOpenArtist={openArtist}
              />
              </Suspense>
            ) : renderedMainView.type === 'stats' ? (
              <Suspense fallback={<div className="h-64 rounded-2xl border border-[#2C204A] bg-[#140E24] animate-pulse" />}>
              <StatsView
                events={listeningEvents}
                isSignedIn={Boolean(currentUser)}
                isAdmin={isAdmin}
                onOpenAuth={() => setAuthModalOpen(true)}
                onOpenArtist={(artistName) => openArtist(artistName)}
                onPlayTrackFromTitle={(queryText) => {
                  setExploreSearchRequest({ query: queryText, nonce: Date.now() });
                  navigateTo({ type: 'explore' });
                }}
                onOpenWrapped={() => navigateTo({ type: 'wrapped' })}
              />
              </Suspense>
            ) : renderedMainView.type === 'wrapped' ? (
              <Suspense fallback={<div className="h-64 rounded-2xl border border-[#2C204A] bg-[#140E24] animate-pulse" />}>
              <WrappedView
                events={listeningEvents}
                allTracks={allKnownTracks}
                currentTrack={currentTrack}
                isPlaying={isPlaying}
                muted={muted}
                isSignedIn={Boolean(currentUser)}
                isAdmin={isAdmin}
                userName={currentUser?.displayName ?? currentUser?.email?.split('@')[0] ?? null}
                userPhotoUrl={currentUser?.photoURL ?? null}
                reducedMotion={preferences.reducedMotion}
                onOpenAuth={() => setAuthModalOpen(true)}
                onPlayTrack={playSpecificTrack}
                onTogglePlay={handleTogglePlay}
                onToggleMute={handleToggleMute}
                onSearchPlayTrack={(queryText) => {
                  setExploreSearchRequest({ query: queryText, nonce: Date.now() });
                  navigateTo({ type: 'explore' });
                }}
                onOpenArtist={openArtist}
                onCreateWrappedPlaylist={handleCreateWrappedPlaylist}
                onNavigate={navigateTo}
              />
              </Suspense>
            ) : renderedMainView.type === 'equalizer' ? (
              <Suspense fallback={<div className="h-64 rounded-2xl border border-[#2C204A] bg-[#140E24] animate-pulse" />}>
              <EqualizerPanel
                eq10Gains={audioProConfig.eq10Gains}
                eq10PresetId={audioProConfig.eq10PresetId}
                autoEqId={audioProConfig.autoEqId}
                playbackRate={playbackRate}
                bassBoostDb={audioProConfig.bassBoostDb}
                vocalClarityDb={audioProConfig.vocalClarityDb}
                balance={audioProConfig.balance}
                monoMode={audioProConfig.monoMode}
                crossfeed={audioProConfig.crossfeed}
                deviceProfileId={audioProConfig.deviceProfileId}
                onSelectPreset={handleSelectEq10Preset}
                onChangeBand={handleChangeEq10Band}
                onSelectAutoEq={handleSelectAutoEq}
                onReset={() =>
                  handleUpdateAudioProConfig({
                    eq10PresetId: 'flat',
                    eq10Gains: [...DEFAULT_AUDIO_PRO_CONFIG.eq10Gains] as Eq10Gains,
                    autoEqId: null,
                    bassBoostDb: 0,
                    vocalClarityDb: 0,
                    balance: 0,
                    monoMode: false,
                    crossfeed: false,
                    deviceProfileId: null,
                  })
                }
                onChangePlaybackRate={handleChangePlaybackRate}
                onChangeBassBoost={(bassBoostDb) =>
                  handleUpdateAudioProConfig({ bassBoostDb, deviceProfileId: null })
                }
                onChangeVocalClarity={(vocalClarityDb) =>
                  handleUpdateAudioProConfig({ vocalClarityDb, deviceProfileId: null })
                }
                onChangeBalance={(balance) =>
                  handleUpdateAudioProConfig({ balance, deviceProfileId: null })
                }
                onToggleMono={(monoMode) =>
                  handleUpdateAudioProConfig({ monoMode, deviceProfileId: null })
                }
                onToggleCrossfeed={(crossfeed) =>
                  handleUpdateAudioProConfig({ crossfeed, deviceProfileId: null })
                }
                onApplyDeviceProfile={handleApplyDeviceProfile}
                autoEqAutoApply={audioProConfig.autoEqAutoApply}
                onToggleAutoEqAutoApply={(autoEqAutoApply) =>
                  handleUpdateAudioProConfig({ autoEqAutoApply })
                }
                connectedAudioOutputs={connectedAudioOutputs}
                detectedAutoEqMatch={detectedAutoEqMatch}
                onRefreshAudioOutputs={refreshConnectedAudioOutputs}
              />
              </Suspense>
            ) : renderedMainView.type === 'settings' ? (
              <Suspense fallback={<div className="h-64 rounded-2xl border border-[#2C204A] bg-[#140E24] animate-pulse" />}>
              <SettingsView
                currentTrack={currentTrack}
                volume={volume}
                muted={muted}
                playbackRate={playbackRate}
                repeatMode={repeatMode}
                shuffle={shuffle}
                expandedSidebar={desktopSidebarExpanded}
                eqPreset={eqPreset}
                preferences={preferences}
                favoriteCount={favoriteIds.length}
                playlistCount={playlists.length}
                savedCount={libraryTracks.length}
                listeningCount={listeningEvents.length}
                userEmail={currentUser?.email ?? null}
                userName={currentUser?.displayName ?? null}
                userPhotoUrl={currentUser?.photoURL ?? null}
                syncing={cloudSyncing}
                isAdmin={isAdmin}
                firestoreProjectId={FIREBASE_PROJECT_ID}
                firestoreDatabaseId={FIREBASE_DATABASE_ID}
                discordRpcConfig={discordRpcConfig}
                onUpdateDiscordRpcConfig={handleUpdateDiscordRpcConfig}
                audioProConfig={audioProConfig}
                onUpdateAudioProConfig={handleUpdateAudioProConfig}
                onUpdatePreferences={updatePreferences}
                onResetPreferences={resetPreferences}
                onExportBackup={handleExportBackup}
                onImportBackup={handleImportBackup}
                onClearListeningHistory={handleClearListeningHistory}
                onClearSavedCache={handleClearSavedCache}
                onOpenAuth={() => setAuthModalOpen(true)}
                onChangeVolume={handleChangeVolume}
                onToggleMute={handleToggleMute}
                onChangePlaybackRate={handleChangePlaybackRate}
                onCycleRepeat={handleCycleRepeat}
                onToggleShuffle={() => setShuffle((prev) => !prev)}
                onToggleExpandedSidebar={() => setDesktopSidebarExpanded((prev) => !prev)}
                onNavigate={navigateTo}
                onOpenFullLicense={() => setLicenseOpen(true)}
              />
              </Suspense>
            ) : renderedMainView.type === 'about' ? (
              <Suspense fallback={<div className="h-64 rounded-2xl border border-[#2C204A] bg-[#140E24] animate-pulse" />}>
              <AboutView
                isSignedIn={Boolean(currentUser)}
                onNavigate={navigateTo}
                onOpenFullLicense={() => setLicenseOpen(true)}
                onOpenAuth={() => setAuthModalOpen(true)}
              />
              </Suspense>
            ) : renderedMainView.type === 'portal' ? (
              <Suspense fallback={<div className="h-64 rounded-2xl border border-[#2C204A] bg-[#140E24] animate-pulse" />}>
              <DownloadsPortalView onNavigate={navigateTo} />
              </Suspense>
            ) : renderedMainView.type === 'downloads' ? (
              <Suspense fallback={<div className="h-64 rounded-2xl border border-[#2C204A] bg-[#140E24] animate-pulse" />}>
              <OfflineDownloadsView
                currentTrackId={currentTrackId}
                isPlaying={isPlaying}
                playlists={playlists}
                onBack={() => navigateTo({ type: 'library' })}
                onPlayTrack={(tr, q, openLyrics) => playSpecificTrack(tr, q, openLyrics)}
                onPlayShuffled={(q) => {
                  if (q.length === 0) return;
                  const idx = Math.floor(Math.random() * q.length);
                  setShuffle(true);
                  playSpecificTrack(q[idx], q, false);
                }}
                onOpenArtist={(artistName, artistId) =>
                  navigateTo({ type: 'artist', artistName, artistId })
                }
                onGoToExplore={() => navigateTo({ type: 'explore' })}
              />
              </Suspense>
            ) : (
              <>
                {currentTrack && (
                  <section
                    aria-label={i18n.libraryHero.sectionAria}
                    className="rounded-xl border border-[#2C204A] bg-[#140E24] p-3 sm:p-5 flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3 sm:gap-5 overflow-hidden"
                  >
                    <div className="w-full md:w-auto flex flex-row items-center gap-3.5 sm:gap-5 min-w-0">
                      <button
                        type="button"
                        onClick={() => navigateTo({ type: 'lyrics' })}
                        aria-label={`Ver portada y letra de ${currentTrack.title}`}
                        className="h-16 w-16 sm:h-24 sm:w-24 md:h-28 md:w-28 shrink-0 rounded-lg overflow-hidden border border-[#38275E] bg-[#0E0919] flex items-center justify-center hover:border-[#A855F7] transition-colors"
                      >
                        <img
                          src={currentTrack.coverUrl ?? FALLBACK_ART}
                          alt={
                            currentTrack.coverUrl
                              ? `Portada de ${currentTrack.album}`
                              : `Emblema de MeloDix para ${currentTrack.title}`
                          }
                          referrerPolicy="no-referrer"
                          onError={(e) => {
                            if (e.currentTarget.src !== window.location.origin + FALLBACK_ART) {
                              e.currentTarget.src = FALLBACK_ART;
                            }
                          }}
                          className="h-full w-full object-cover"
                        />
                      </button>

                      <div className="w-full min-w-0 flex flex-col gap-1 sm:gap-1.5">
                        <div className="flex items-center gap-x-1.5 text-[11px] sm:text-xs text-[#A79EC4] truncate">
                          {Array.from(
                            new Set(
                              [
                                currentTrack.genre,
                                ...(currentTrack.formatLabel || '').split('·'),
                                ...(currentTrack.sampleRateLabel || '').split('·'),
                              ]
                                .map((s) => s.trim())
                                .filter(Boolean),
                            ),
                          ).map((token, idx) => (
                            <span
                              key={`${token}-${idx}`}
                              className={idx > 0 ? 'font-mono truncate' : 'truncate'}
                            >
                              {idx > 0 ? `· ${token}` : token}
                            </span>
                          ))}
                        </div>
                        <button
                          type="button"
                          onClick={() => navigateTo({ type: 'lyrics' })}
                          className="text-left font-display text-base sm:text-2xl lg:text-3xl font-bold tracking-tight text-[#F5F3FF] hover:text-[#E9D5FF] leading-tight truncate sm:whitespace-normal sm:line-clamp-2 transition-colors"
                        >
                          {currentTrack.title}
                        </button>
                        <p className="text-xs sm:text-sm text-[#DDD6FE] truncate">
                          <button
                            type="button"
                            onClick={() =>
                              openArtist(currentTrack.artist, currentTrack.artistBrowseId)
                            }
                            className="hover:text-[#E9D5FF] hover:underline transition-colors"
                          >
                            {currentTrack.artist}
                          </button>
                          <span className="hidden sm:inline text-[#8B7FA8]"> · {currentTrack.album}</span>
                        </p>
                        <div className="pt-1 flex flex-wrap items-center gap-2 sm:gap-3">
                          <button
                            type="button"
                            onClick={handleTogglePlay}
                            className="inline-flex items-center gap-1.5 sm:gap-2 px-3 sm:px-4 py-1.5 sm:py-2 rounded-full bg-[#9333EA] hover:bg-[#A855F7] text-white text-xs font-semibold transition-colors whitespace-nowrap"
                          >
                            {isPlaying ? (
                              <>
                                <Pause className="h-3.5 w-3.5 fill-current" />
                                <span>{i18n.libraryHero.pause}</span>
                              </>
                            ) : (
                              <>
                                <Play className="h-3.5 w-3.5 fill-current" />
                                <span>{i18n.libraryHero.play}</span>
                              </>
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              rememberStreamTrack(currentTrack);
                              setAddToPlaylistTrack(currentTrack);
                            }}
                            className="inline-flex items-center gap-1.5 px-3 sm:px-3.5 py-1.5 sm:py-2 rounded-full border border-[#38275E] bg-[#1C1333] hover:bg-[#261947] text-xs font-medium text-[#DDD6FE] transition-colors whitespace-nowrap"
                          >
                            {playlists.some((p) => p.trackIds.includes(currentTrack.id)) ? (
                              <>
                                <Check className="h-3.5 w-3.5 text-[#C084FC]" aria-hidden="true" />
                                <span>{i18n.libraryHero.inPlaylist}</span>
                              </>
                            ) : (
                              <>
                                <ListPlus className="h-3.5 w-3.5 text-[#C084FC]" aria-hidden="true" />
                                <span>{i18n.libraryHero.addToPlaylist}</span>
                              </>
                            )}
                          </button>
                          <PlaybackTimeReadout durationSec={currentTrack.durationSec} />
                        </div>
                      </div>
                    </div>

                    {preferences.showSpectrumVisualizer && (
                      <div className="hidden md:flex w-auto items-center justify-end shrink-0">
                        <LiveSpectrumVisualizer
                          engine={engineRef.current}
                          isPlaying={isPlaying}
                          muted={muted}
                          volume={volume}
                          bpm={currentTrack.composition?.bpm}
                          trackId={currentTrack.id}
                          genre={currentTrack.genre}
                        />
                      </div>
                    )}
                  </section>
                )}

                {renderedMainView.type === 'library' ? (
                  <section aria-label="Tus álbumes y listas" className="flex flex-col gap-4">
                    {(() => {
                      const normLibQ = librarySearchQuery.trim().toLowerCase();
                      const showFavCard =
                        !normLibQ || 'mis favoritos favoritos'.includes(normLibQ);
                      const visiblePlaylists = normLibQ
                        ? playlists.filter((pl) => pl.name.toLowerCase().includes(normLibQ))
                        : playlists;
                      const favTracksResolved = favoriteIds
                        .map((id) => allKnownTracks.find((t) => t.id === id))
                        .filter((t): t is Track => Boolean(t));

                      const smartCards: Array<{
                        id: SmartPlaylistId;
                        title: string;
                        subtitle: string;
                        tracks: Track[];
                        gradient: string;
                        border: string;
                        iconColor: string;
                        playBg: string;
                      }> = [
                        {
                          id: 'most_played',
                          title: 'Más escuchadas',
                          subtitle: `Lista automática · ${i18n.home.tracksCount(mostPlayedSmart.tracks.length)}`,
                          tracks: mostPlayedSmart.tracks,
                          gradient: 'from-[#3B1764] via-[#241042] to-[#110A21]',
                          border: 'border-[#7E22CE]/35 hover:border-[#C084FC]/60',
                          iconColor: 'text-[#E9D5FF]',
                          playBg: 'bg-[#A855F7] hover:bg-[#C084FC]',
                        },
                        {
                          id: 'recently_added',
                          title: 'Añadidas recientemente',
                          subtitle: `Lista automática · ${i18n.home.tracksCount(recentlyAddedSmart.length)}`,
                          tracks: recentlyAddedSmart,
                          gradient: 'from-[#102A43] via-[#12203B] to-[#0D0A1A]',
                          border: 'border-sky-500/30 hover:border-sky-400/60',
                          iconColor: 'text-sky-200',
                          playBg: 'bg-sky-500 hover:bg-sky-400',
                        },
                      ];
                      const visibleSmartCards = normLibQ
                        ? smartCards.filter(
                            (sc) =>
                              sc.title.toLowerCase().includes(normLibQ) ||
                              'automatica inteligente top recientes'.includes(normLibQ),
                          )
                        : smartCards;

                      return (
                        <>
                          {visibleSmartCards.length > 0 && (
                            <div className="flex flex-col gap-2 pb-1">
                              <div className="flex items-baseline gap-2">
                                <h2 className="font-display text-sm font-bold tracking-tight text-[#F5F3FF]">
                                  Listas automáticas
                                </h2>
                              </div>
                              <div className="grid grid-cols-2 sm:flex sm:flex-wrap gap-2">
                                {visibleSmartCards.map((sc) => {
                                  const scOfflineCount = sc.tracks.filter((t) =>
                                    offlineIds.has(t.id),
                                  ).length;
                                  const scAllOffline =
                                    sc.tracks.length > 0 && scOfflineCount === sc.tracks.length;
                                  const scSheet = {
                                    title: sc.title,
                                    subtitle: sc.subtitle,
                                    coverUrl: sc.tracks.find((t) => t.coverUrl)?.coverUrl,
                                    tracks: sc.tracks,
                                  };
                                  return (
                                    <div
                                      key={sc.id}
                                      role="button"
                                      tabIndex={0}
                                      onClick={() => {
                                        if (Date.now() < suppressLibClickUntilRef.current) return;
                                        navigateTo({ type: 'smartPlaylist', smartId: sc.id });
                                      }}
                                      onPointerDown={(e) => startLibCoverLongPress(e, scSheet)}
                                      onPointerMove={moveLibCoverLongPress}
                                      onPointerUp={cancelLibCoverLongPress}
                                      onPointerCancel={cancelLibCoverLongPress}
                                      onPointerLeave={(e) => {
                                        if (e.pointerType === 'mouse') cancelLibCoverLongPress();
                                      }}
                                      onContextMenu={(e) => {
                                        e.preventDefault();
                                        cancelLibCoverLongPress();
                                        setLibraryActionSheet(scSheet);
                                      }}
                                      onKeyDown={(e) => {
                                        if (e.key === 'Enter' || e.key === ' ') {
                                          e.preventDefault();
                                          navigateTo({ type: 'smartPlaylist', smartId: sc.id });
                                        }
                                      }}
                                      className={`group flex items-center gap-2.5 rounded-xl border bg-gradient-to-r ${sc.gradient} ${sc.border} px-2.5 py-2 sm:px-3 sm:py-2 sm:min-w-[230px] sm:max-w-[275px] text-left transition-all cursor-pointer active:scale-[0.985] select-none [-webkit-touch-callout:none]`}
                                    >
                                      <div className="relative h-9 w-9 sm:h-10 sm:w-10 rounded-lg bg-black/30 border border-white/10 flex items-center justify-center shrink-0 overflow-hidden">
                                        {sc.id === 'most_played' ? (
                                          <Flame className={`h-4 w-4 sm:h-[18px] sm:w-[18px] ${sc.iconColor}`} aria-hidden="true" />
                                        ) : (
                                          <Clock3 className={`h-4 w-4 sm:h-[18px] sm:w-[18px] ${sc.iconColor}`} aria-hidden="true" />
                                        )}
                                        {scAllOffline && (
                                          <span
                                            title="Disponible sin conexión"
                                            className="absolute right-0.5 bottom-0.5 inline-flex items-center justify-center h-3.5 w-3.5 rounded-full bg-emerald-500 text-[#05120B] shadow"
                                          >
                                            <Check className="h-2 w-2 stroke-[3]" aria-hidden="true" />
                                          </span>
                                        )}
                                      </div>
                                      <div className="min-w-0 flex-1">
                                        <p className="font-display text-xs sm:text-[13px] font-bold text-[#F5F3FF] truncate leading-tight">
                                          {sc.title}
                                        </p>
                                        <p className="text-[11px] text-[#C7BFE0] truncate mt-0.5 font-mono tabular-nums">
                                          {i18n.home.tracksCount(sc.tracks.length)}
                                        </p>
                                      </div>
                                      {sc.tracks.length > 0 && (
                                        <button
                                          type="button"
                                          aria-label={`Reproducir ${sc.title}`}
                                          onPointerDown={(e) => e.stopPropagation()}
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            playSpecificTrack(sc.tracks[0], sc.tracks, false);
                                          }}
                                          className={`hidden sm:flex h-8 w-8 rounded-full ${sc.playBg} text-white shadow-md items-center justify-center shrink-0 transition-transform group-hover:scale-105`}
                                        >
                                          <Play className="h-3.5 w-3.5 fill-current ml-0.5" aria-hidden="true" />
                                        </button>
                                      )}
                                    </div>
                                  );
                                })}
                              </div>
                            </div>
                          )}

                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-baseline gap-2.5 min-w-0">
                              <h2 className="font-display text-lg sm:text-xl font-bold tracking-tight text-[#F5F3FF]">
                                Tu biblioteca
                              </h2>
                              <span className="font-mono text-xs tabular-nums text-[#A79EC4]">
                                {visiblePlaylists.length + (showFavCard ? 1 : 0)}{' '}
                                {visiblePlaylists.length + (showFavCard ? 1 : 0) === 1
                                  ? 'álbum'
                                  : 'álbumes'}
                              </span>
                            </div>
                            <button
                              type="button"
                              onClick={() => setNewPlaylistOpen(true)}
                              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-[#352759] bg-[#140E24] hover:bg-[#1E1538] text-xs font-semibold text-[#F5F3FF] transition-colors shrink-0"
                            >
                              <Plus className="h-3.5 w-3.5 text-[#C084FC]" aria-hidden="true" />
                              <span>Nueva lista</span>
                            </button>
                          </div>

                          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6 gap-4 sm:gap-5">
                            {showFavCard && (() => {
                              const favOfflineCount = favTracksResolved.filter((t) =>
                                offlineIds.has(t.id),
                              ).length;
                              const favAllOffline =
                                favTracksResolved.length > 0 &&
                                favOfflineCount === favTracksResolved.length;
                              const favSheet = {
                                title: 'Mis favoritos',
                                subtitle: `Favoritos · ${i18n.home.tracksCount(favTracksResolved.length)}`,
                                isFavorites: true,
                                tracks: favTracksResolved,
                              };
                              return (
                                <div
                                  role="button"
                                  tabIndex={0}
                                  onClick={() => {
                                    if (Date.now() < suppressLibClickUntilRef.current) return;
                                    navigateTo({ type: 'favorites' });
                                  }}
                                  onPointerDown={(e) => startLibCoverLongPress(e, favSheet)}
                                  onPointerMove={moveLibCoverLongPress}
                                  onPointerUp={cancelLibCoverLongPress}
                                  onPointerCancel={cancelLibCoverLongPress}
                                  onPointerLeave={(e) => {
                                    if (e.pointerType === 'mouse') cancelLibCoverLongPress();
                                  }}
                                  onContextMenu={(e) => {
                                    e.preventDefault();
                                    cancelLibCoverLongPress();
                                    setLibraryActionSheet(favSheet);
                                  }}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter' || e.key === ' ') {
                                      e.preventDefault();
                                      navigateTo({ type: 'favorites' });
                                    }
                                  }}
                                  className="group flex flex-col gap-3 rounded-2xl border border-[#2C204A] bg-[#140E24] hover:bg-[#1E1538] hover:border-[#A855F7]/60 active:scale-[0.98] p-3 sm:p-3.5 text-left transition-all cursor-pointer select-none [-webkit-touch-callout:none]"
                                >
                                  <div className="relative aspect-square w-full rounded-xl overflow-hidden bg-gradient-to-br from-[#251845] via-[#19112E] to-[#100B1C] border border-[#38275E] flex items-center justify-center shadow-lg shadow-black/35">
                                    <Heart
                                      className="h-14 w-14 sm:h-16 sm:w-16 text-[#C084FC] fill-current drop-shadow-[0_6px_24px_rgba(0,0,0,0.45)] group-hover:scale-105 transition-transform"
                                      aria-hidden="true"
                                    />
                                    {favAllOffline && (
                                      <span
                                        title="Disponible sin conexión"
                                        className="absolute left-2 bottom-2 inline-flex items-center justify-center h-6 w-6 rounded-full bg-emerald-500/90 text-[#05120B] shadow-md"
                                      >
                                        <Check className="h-3.5 w-3.5 stroke-[2.75]" aria-hidden="true" />
                                      </span>
                                    )}
                                    {favTracksResolved.length > 0 && (
                                      <button
                                        type="button"
                                        aria-label="Reproducir Mis favoritos"
                                        onPointerDown={(e) => e.stopPropagation()}
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          playSpecificTrack(favTracksResolved[0], favTracksResolved, false);
                                        }}
                                        className="absolute right-2.5 bottom-2.5 h-10 w-10 rounded-full bg-[#9333EA] hover:bg-[#A855F7] text-white shadow-xl flex items-center justify-center opacity-0 translate-y-1 group-hover:opacity-100 group-hover:translate-y-0 transition-all"
                                      >
                                        <Play className="h-4 w-4 fill-current ml-0.5" />
                                      </button>
                                    )}
                                  </div>
                                  <div className="min-w-0 px-0.5">
                                    <p className="font-display text-sm sm:text-base font-bold text-[#F5F3FF] truncate">
                                      Mis favoritos
                                    </p>
                                    <p className="text-xs text-[#A79EC4] truncate mt-0.5">
                                      Álbum · {i18n.home.tracksCount(favoriteIds.length)}
                                    </p>
                                  </div>
                                </div>
                              );
                            })()}

                            {(!normLibQ || 'descargadas offline sin conexion cache lrc'.includes(normLibQ)) && (
                              <div
                                role="button"
                                tabIndex={0}
                                onClick={() => navigateTo({ type: 'downloads' })}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter' || e.key === ' ') {
                                    e.preventDefault();
                                    navigateTo({ type: 'downloads' });
                                  }
                                }}
                                className="group flex flex-col gap-3 rounded-2xl border border-[#2C204A] bg-[#140E24] hover:bg-[#1E1538] hover:border-emerald-400/50 p-3 sm:p-3.5 text-left transition-all cursor-pointer"
                              >
                                <div className="relative aspect-square w-full rounded-xl overflow-hidden bg-gradient-to-br from-[#0F2A24] via-[#131F29] to-[#0D0A1A] border border-emerald-500/25 flex items-center justify-center shadow-lg shadow-black/35">
                                  <WifiOff
                                    className="h-14 w-14 sm:h-16 sm:w-16 text-emerald-300 drop-shadow-[0_6px_24px_rgba(0,0,0,0.45)] group-hover:scale-105 transition-transform"
                                    aria-hidden="true"
                                  />
                                  {offlineSummary.count > 0 && (
                                    <button
                                      type="button"
                                      aria-label="Reproducir descargas offline"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        const offlineTracks = getOfflineTracksList().map((m) => m.track);
                                        if (offlineTracks.length > 0) {
                                          playSpecificTrack(offlineTracks[0], offlineTracks, false);
                                        }
                                      }}
                                      className="absolute right-2.5 bottom-2.5 h-10 w-10 rounded-full bg-emerald-500 hover:bg-emerald-400 text-[#07130D] shadow-xl flex items-center justify-center opacity-0 translate-y-1 group-hover:opacity-100 group-hover:translate-y-0 transition-all"
                                    >
                                      <Play className="h-4 w-4 fill-current ml-0.5" />
                                    </button>
                                  )}
                                </div>
                                <div className="min-w-0 px-0.5">
                                  <p className="font-display text-sm sm:text-base font-bold text-[#F5F3FF] truncate">
                                    Descargadas offline
                                  </p>
                                  <p className="text-xs text-[#A79EC4] truncate mt-0.5 font-mono tabular-nums">
                                    {offlineSummary.count}{' '}
                                    {offlineSummary.count === 1 ? 'pista' : 'pistas'} ·{' '}
                                    {formatBytes(offlineSummary.totalBytes)}
                                  </p>
                                </div>
                              </div>
                            )}

                            {visiblePlaylists.map((pl) => {
                              const resolvedTracks = pl.trackIds
                                .map((id) => allKnownTracks.find((t) => t.id === id))
                                .filter((t): t is Track => Boolean(t));
                              const { customCover, mosaic: covers } = getPlaylistMosaicCovers(
                                pl,
                                resolvedTracks,
                                localPlaylistCovers,
                              );
                              const offlineCount = resolvedTracks.filter((t) =>
                                offlineIds.has(t.id),
                              ).length;
                              const allOffline =
                                resolvedTracks.length > 0 && offlineCount === resolvedTracks.length;
                              const plSheet = {
                                title: pl.name,
                                subtitle: `Lista · ${i18n.home.tracksCount(resolvedTracks.length)}`,
                                coverUrl: customCover ?? covers[0],
                                playlistId: pl.id,
                                tracks: resolvedTracks,
                              };
                              return (
                                <div
                                  key={pl.id}
                                  role="button"
                                  tabIndex={0}
                                  onClick={() => {
                                    if (Date.now() < suppressLibClickUntilRef.current) return;
                                    navigateTo({ type: 'playlist', playlistId: pl.id });
                                  }}
                                  onPointerDown={(e) => startLibCoverLongPress(e, plSheet)}
                                  onPointerMove={moveLibCoverLongPress}
                                  onPointerUp={cancelLibCoverLongPress}
                                  onPointerCancel={cancelLibCoverLongPress}
                                  onPointerLeave={(e) => {
                                    if (e.pointerType === 'mouse') cancelLibCoverLongPress();
                                  }}
                                  onContextMenu={(e) => {
                                    e.preventDefault();
                                    cancelLibCoverLongPress();
                                    setLibraryActionSheet(plSheet);
                                  }}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter' || e.key === ' ') {
                                      e.preventDefault();
                                      navigateTo({ type: 'playlist', playlistId: pl.id });
                                    }
                                  }}
                                  className="group flex flex-col gap-3 rounded-2xl border border-[#2C204A] bg-[#140E24] hover:bg-[#1E1538] hover:border-[#A855F7]/60 active:scale-[0.98] p-3 sm:p-3.5 text-left transition-all cursor-pointer select-none [-webkit-touch-callout:none]"
                                >
                                  <div className="relative aspect-square w-full rounded-xl overflow-hidden bg-[#1D1433] border border-[#352759] flex items-center justify-center shadow-lg shadow-black/35">
                                    {covers.length >= 4 ? (
                                      <div className="grid grid-cols-2 grid-rows-2 h-full w-full">
                                        {covers.slice(0, 4).map((src, idx) => (
                                          <img
                                            key={idx}
                                            src={src}
                                            alt=""
                                            draggable={false}
                                            referrerPolicy="no-referrer"
                                            className="h-full w-full object-cover pointer-events-none"
                                          />
                                        ))}
                                      </div>
                                    ) : covers.length > 0 ? (
                                      <img
                                        src={covers[0]}
                                        alt={pl.name}
                                        draggable={false}
                                        referrerPolicy="no-referrer"
                                        className="h-full w-full object-cover group-hover:scale-105 transition-transform duration-300 pointer-events-none"
                                      />
                                    ) : (
                                      <ListMusic
                                        className="h-12 w-12 text-[#C084FC]/80 group-hover:scale-105 transition-transform"
                                        aria-hidden="true"
                                      />
                                    )}
                                    {allOffline && (
                                      <span
                                        title="Disponible sin conexión"
                                        className="absolute left-2 bottom-2 inline-flex items-center justify-center h-6 w-6 rounded-full bg-emerald-500/90 text-[#05120B] shadow-md"
                                      >
                                        <Check className="h-3.5 w-3.5 stroke-[2.75]" aria-hidden="true" />
                                      </span>
                                    )}
                                    {resolvedTracks.length > 0 && (
                                      <button
                                        type="button"
                                        aria-label={`Reproducir ${pl.name}`}
                                        onPointerDown={(e) => e.stopPropagation()}
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          playSpecificTrack(resolvedTracks[0], resolvedTracks, false);
                                        }}
                                        className="absolute right-2.5 bottom-2.5 h-10 w-10 rounded-full bg-[#9333EA] hover:bg-[#A855F7] text-white shadow-xl flex items-center justify-center opacity-0 translate-y-1 group-hover:opacity-100 group-hover:translate-y-0 transition-all"
                                      >
                                        <Play className="h-4 w-4 fill-current ml-0.5" />
                                      </button>
                                    )}
                                  </div>
                                  <div className="min-w-0 px-0.5">
                                    <p className="font-display text-sm sm:text-base font-bold text-[#F5F3FF] truncate">
                                      {pl.name}
                                    </p>
                                    <p className="text-xs text-[#A79EC4] truncate mt-0.5">
                                      Lista · {i18n.home.tracksCount(pl.trackIds.length)}
                                    </p>
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                          <p className="text-[11px] text-[#8F84B0] sm:hidden pt-1 text-center">
                            Mantén pulsada la portada de una lista para descargarla sin conexión
                          </p>
                        </>
                      );
                    })()}
                  </section>
                ) : (
                  <>
                    {(activePlaylist ||
                      renderedMainView.type === 'favorites' ||
                      renderedMainView.type === 'smartPlaylist') && (() => {
                      const isSmartView = renderedMainView.type === 'smartPlaylist';
                      const smartId = isSmartView ? renderedMainView.smartId : null;
                      const listTitle = activePlaylist
                        ? activePlaylist.name
                        : smartId === 'most_played'
                          ? 'Más escuchadas'
                          : smartId === 'recently_added'
                            ? 'Añadidas recientemente'
                            : 'Mis favoritos';
                      const listDescription = activePlaylist
                        ? activePlaylist.description
                        : smartId === 'most_played'
                          ? 'Tus canciones con más reproducciones, ordenadas automáticamente según tu historial.'
                          : smartId === 'recently_added'
                            ? 'Las canciones que añadiste últimamente a favoritos, playlists o tu biblioteca.'
                            : '';
                      const playlistCoverData = activePlaylist
                        ? getPlaylistMosaicCovers(
                            activePlaylist,
                            filteredTracks,
                            localPlaylistCovers,
                          )
                        : null;
                      const offlineInList = filteredTracks.filter((t) =>
                        offlineIds.has(t.id),
                      ).length;
                      const allListOffline =
                        filteredTracks.length > 0 && offlineInList === filteredTracks.length;
                      const canReorder =
                        Boolean(activePlaylist) &&
                        filteredTracks.length > 1 &&
                        selectedGenre === 'Todos' &&
                        !librarySearchQuery.trim();
                      const isThisBatchDownloading =
                        batchDownload?.title === listTitle && batchDownload.progress.active;
                      return (
                        <div className="flex flex-col gap-3.5">
                          <div className="flex items-start gap-3.5 sm:gap-4">
                            <button
                              type="button"
                              onClick={() => navigateTo({ type: 'library' })}
                              aria-label="Volver a Biblioteca"
                              className="mt-1 h-9 w-9 rounded-full border border-[#352759] bg-[#140E24] hover:bg-[#1E1538] text-[#E9D5FF] flex items-center justify-center shrink-0 transition-colors"
                            >
                              <ArrowLeft className="h-4 w-4 text-[#C084FC]" aria-hidden="true" />
                            </button>

                            {activePlaylist && playlistCoverData ? (
                              <button
                                type="button"
                                onClick={() => setEditingPlaylistId(activePlaylist.id)}
                                title="Cambiar portada"
                                className="relative h-16 w-16 sm:h-20 sm:w-20 rounded-xl overflow-hidden border border-[#3C2B66] bg-[#1D1433] flex items-center justify-center shrink-0 shadow-lg group"
                              >
                                {playlistCoverData.mosaic.length >= 4 ? (
                                  <div className="grid grid-cols-2 grid-rows-2 h-full w-full">
                                    {playlistCoverData.mosaic.slice(0, 4).map((src, idx) => (
                                      <img
                                        key={idx}
                                        src={src}
                                        alt=""
                                        referrerPolicy="no-referrer"
                                        className="h-full w-full object-cover"
                                      />
                                    ))}
                                  </div>
                                ) : playlistCoverData.mosaic.length > 0 ? (
                                  <img
                                    src={playlistCoverData.mosaic[0]}
                                    alt={activePlaylist.name}
                                    referrerPolicy="no-referrer"
                                    className="h-full w-full object-cover"
                                  />
                                ) : (
                                  <ListMusic className="h-8 w-8 text-[#C084FC]/80" aria-hidden="true" />
                                )}
                                <span className="absolute inset-0 bg-black/45 opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity">
                                  <Pencil className="h-4 w-4 text-white" aria-hidden="true" />
                                </span>
                              </button>
                            ) : isSmartView ? (
                              <div
                                className={`h-16 w-16 sm:h-20 sm:w-20 rounded-xl border border-white/10 flex items-center justify-center shrink-0 shadow-lg bg-gradient-to-br ${
                                  smartId === 'most_played'
                                    ? 'from-[#3B1764] via-[#241042] to-[#110A21]'
                                    : 'from-[#102A43] via-[#12203B] to-[#0D0A1A]'
                                }`}
                              >
                                {smartId === 'most_played' ? (
                                  <Flame className="h-8 w-8 text-[#E9D5FF]" aria-hidden="true" />
                                ) : (
                                  <Clock3 className="h-8 w-8 text-sky-200" aria-hidden="true" />
                                )}
                              </div>
                            ) : (
                              <div className="h-16 w-16 sm:h-20 sm:w-20 rounded-xl border border-[#38275E] bg-gradient-to-br from-[#251845] via-[#19112E] to-[#100B1C] flex items-center justify-center shrink-0 shadow-lg">
                                <Heart className="h-8 w-8 text-[#C084FC] fill-current" aria-hidden="true" />
                              </div>
                            )}

                            <div className="min-w-0 flex-1 flex flex-col justify-center gap-0.5">
                              <p className="text-[11px] font-medium text-[#C084FC]">
                                {activePlaylist
                                  ? 'Lista personal'
                                  : isSmartView
                                    ? 'Lista automática'
                                    : 'Colección'}
                              </p>
                              <h2 className="font-display text-xl sm:text-2xl font-bold tracking-tight text-[#F5F3FF] truncate">
                                {listTitle}
                              </h2>
                              {listDescription && (
                                <p className="text-xs sm:text-sm text-[#A79EC4] line-clamp-2">
                                  {listDescription}
                                </p>
                              )}
                              <p className="text-[11px] font-mono tabular-nums text-[#8F84B0] mt-0.5">
                                {i18n.home.tracksCount(filteredTracks.length)}
                              </p>
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              disabled={filteredTracks.length === 0}
                              onClick={() => {
                                if (filteredTracks.length > 0) {
                                  playSpecificTrack(filteredTracks[0], filteredTracks, false);
                                }
                              }}
                              className="inline-flex items-center gap-2 rounded-full bg-[#9333EA] hover:bg-[#A855F7] disabled:opacity-45 disabled:pointer-events-none px-4 py-2 text-xs sm:text-sm font-semibold text-white shadow-lg shadow-[#9333EA]/25 transition-colors"
                            >
                              <Play className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                              <span>Reproducir</span>
                            </button>

                            <button
                              type="button"
                              disabled={filteredTracks.length === 0}
                              onClick={() => handlePlayShuffledList(filteredTracks)}
                              className="inline-flex items-center gap-2 rounded-full border border-[#49327D] bg-[#1A1130] hover:bg-[#251845] disabled:opacity-45 disabled:pointer-events-none px-4 py-2 text-xs sm:text-sm font-semibold text-[#F5F3FF] transition-colors"
                            >
                              <Shuffle className="h-3.5 w-3.5 text-[#C084FC]" aria-hidden="true" />
                              <span>Reproducir aleatoria</span>
                            </button>

                            {activePlaylist && (
                              <>
                                <button
                                  type="button"
                                  disabled={filteredTracks.length === 0}
                                  onClick={() =>
                                    openWhatsAppShare(
                                      buildPlaylistWhatsAppText(activePlaylist.name, filteredTracks),
                                    )
                                  }
                                  className="inline-flex items-center gap-2 rounded-full border border-emerald-500/35 bg-emerald-500/12 hover:bg-emerald-500/22 disabled:opacity-45 px-3.5 py-2 text-xs sm:text-sm font-semibold text-emerald-200 transition-colors"
                                >
                                  <MessageCircle className="h-3.5 w-3.5 text-emerald-300" aria-hidden="true" />
                                  <span>Compartir</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setEditingPlaylistId(activePlaylist.id)}
                                  className="inline-flex items-center gap-2 rounded-full border border-[#352759] bg-[#140E24] hover:bg-[#1E1538] px-3.5 py-2 text-xs sm:text-sm font-semibold text-[#E6E0F8] transition-colors"
                                >
                                  <Pencil className="h-3.5 w-3.5 text-[#C084FC]" aria-hidden="true" />
                                  <span>Editar</span>
                                </button>
                              </>
                            )}

                            <button
                              type="button"
                              disabled={filteredTracks.length === 0 || isThisBatchDownloading}
                              onClick={() => startBatchOfflineDownload(listTitle, filteredTracks)}
                              className={`inline-flex items-center gap-2 rounded-full border px-3.5 py-2 text-xs sm:text-sm font-semibold transition-colors disabled:opacity-55 ${
                                allListOffline
                                  ? 'border-emerald-500/40 bg-emerald-500/12 text-emerald-300'
                                  : 'border-[#352759] bg-[#140E24] hover:bg-[#1E1538] text-[#E6E0F8]'
                              }`}
                            >
                              {isThisBatchDownloading ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin text-[#C084FC]" aria-hidden="true" />
                              ) : allListOffline ? (
                                <Check className="h-3.5 w-3.5 text-emerald-300" aria-hidden="true" />
                              ) : (
                                <Download className="h-3.5 w-3.5 text-[#C084FC]" aria-hidden="true" />
                              )}
                              <span>
                                {isThisBatchDownloading
                                  ? `Descargando ${batchDownload.progress.done}/${batchDownload.progress.total}`
                                  : allListOffline
                                    ? 'Disponible offline'
                                    : offlineInList > 0
                                      ? `Descargar (${offlineInList}/${filteredTracks.length})`
                                      : 'Descargar offline'}
                              </span>
                            </button>

                            {canReorder && (
                              <span className="text-[11px] text-[#9A8FBC] w-full sm:w-auto sm:ml-auto">
                                Mantén pulsada una canción para moverla
                              </span>
                            )}
                          </div>
                        </div>
                      );
                    })()}

                    <TrackList
                      tracks={filteredTracks}
                      currentTrackId={currentTrackId}
                      isPlaying={isPlaying}
                      favoriteIds={favoriteIds}
                      activeView={activeView}
                      searchQuery={librarySearchQuery}
                      onPlayTrack={(track, openLyrics) =>
                        playSpecificTrack(track, filteredTracks, openLyrics)
                      }
                      onPrefetchTrack={prefetchTrack}
                      onToggleFavorite={(id) => {
                        const target = allKnownTracks.find((t) => t.id === id);
                        if (target) {
                          handleToggleFavoriteTrack(target);
                        } else {
                          setFavoriteIds((prev) => toggleFavoriteId(prev, id));
                        }
                      }}
                      onOpenAddToPlaylist={(track) => {
                        rememberStreamTrack(track);
                        setAddToPlaylistTrack(track);
                      }}
                      onRemoveFromPlaylist={
                        activePlaylist
                          ? (trackId) => handleRemoveTrackFromPlaylist(activePlaylist.id, trackId)
                          : undefined
                      }
                      onReorderTrack={
                        activePlaylist &&
                        selectedGenre === 'Todos' &&
                        !librarySearchQuery.trim()
                          ? (fromId, toId) =>
                              handleReorderPlaylistTrack(activePlaylist.id, fromId, toId)
                          : undefined
                      }
                      onResetFilters={() => {
                        setLibrarySearchQuery('');
                        setSelectedGenre('Todos');
                      }}
                      onGoToExplore={() => navigateTo({ type: 'explore' })}
                      onOpenArtist={openArtist}
                    />
                  </>
                )}
              </>
            )}
          </div>
        </main>
      </div>

      {blockedTrackNotice && blockedTrackNotice.trackId === currentTrackId && (
        <div
          role="status"
          aria-live="polite"
          className="px-3 sm:px-4 py-2 bg-[#161026]/90 backdrop-blur-md border-t border-white/15 flex flex-wrap items-center justify-between gap-2 text-xs text-[#F5F3FF]"
        >
          <span className="truncate min-w-0">
            <span className="font-semibold">{blockedTrackNotice.title}:</span>{' '}
            YouTube bloqueó esta pista aquí (en la app APK suena directa).
          </span>
          <div className="flex items-center gap-2 shrink-0">
            {blockedTrackNotice.ytVideoId && (
              <a
                href={`https://www.youtube.com/watch?v=${encodeURIComponent(blockedTrackNotice.ytVideoId)}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-white/10 hover:bg-white/20 border border-white/15 font-medium text-[#F5F3FF] transition-colors"
              >
                <span>Abrir en YouTube</span>
                <ExternalLink className="h-3 w-3" aria-hidden="true" />
              </a>
            )}
            <button
              type="button"
              onClick={() => setBlockedTrackNotice(null)}
              aria-label="Cerrar aviso"
              className="p-1 rounded-md text-[#C4B5FD] hover:text-[#F5F3FF] hover:bg-white/10 transition-colors"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>
      )}

      <TransportBar
        currentTrack={currentTrack}
        isPlaying={isPlaying}
        isBuffering={isAudioBuffering}
        volume={volume}
        muted={muted}
        shuffle={shuffle}
        repeatMode={repeatMode}
        isFavorite={currentTrack ? favoriteIds.includes(currentTrack.id) : false}
        isInPlaylist={
          currentTrack
            ? playlists.some((p) => p.trackIds.includes(currentTrack.id))
            : false
        }
        isEqualizerOpen={activeView.type === 'equalizer'}
        isLyricsOpen={activeView.type === 'lyrics'}
        onTogglePlay={handleTogglePlay}
        onPrev={() => handleStepTrack('prev')}
        onNext={() => handleStepTrack('next')}
        onSeek={handleSeek}
        onChangeVolume={handleChangeVolume}
        onToggleMute={handleToggleMute}
        onToggleShuffle={() => setShuffle((prev) => !prev)}
        onCycleRepeat={handleCycleRepeat}
        onToggleFavorite={() => {
          if (currentTrack) {
            handleToggleFavoriteTrack(currentTrack);
          }
        }}
        onOpenAddToPlaylist={
          currentTrack
            ? () => {
                rememberStreamTrack(currentTrack);
                setAddToPlaylistTrack(currentTrack);
              }
            : undefined
        }
        onToggleEqualizer={() =>
          navigateTo(
            activeView.type === 'equalizer' ? { type: 'home' } : { type: 'equalizer' },
          )
        }
        onToggleLyrics={() => {
          if (activeView.type === 'lyrics') {
            leaveLyrics();
          } else {
            navigateTo({ type: 'lyrics' });
          }
        }}
        onOpenNowPlaying={handleOpenMobileLyricsInstant}
        onPrefetchNowPlaying={prefetchLyricsView}
        onOpenArtist={openArtist}
        queueVarietyMode={discoveryFeedback.queueVarietyMode}
        onCycleVarietyMode={handleCycleVarietyMode}
        onStartRadio={() => {
          if (currentTrack) handleStartRadio(currentTrack);
        }}
        onDislikeCurrent={() => {
          if (currentTrack) handleDislikeTrack(currentTrack);
        }}
        hideOnMobile={false}
        language={preferences.language}
        onFooterElChange={handleFooterElChange}
        onSheetDragBegin={handleMobileSheetDragBegin}
        onSheetDragMove={handleMobileSheetDragMove}
        onSheetDragEnd={handleMobileSheetDragEnd}
        onOpenSleepTimer={() => setSleepTimerModalOpen(true)}
        sleepTimerLabel={sleepTimerLabel}
        onOpenSourceSwitcher={() => setSourceSwitcherOpen(true)}
        qualityBadgeLabel={activeQualityBadge.label}
        qualityDowngraded={activeQualityBadge.downgraded}
      />
      </div>

      {/* Single shared dimmed backdrop behind the persistent real mobile player sheet (works identically up AND down) */}
      {isMobileViewport && currentTrack && (
        <>
          <div
            ref={mobileSheetBackdropRef}
            aria-hidden="true"
            className="lg:hidden pointer-events-none fixed inset-0 z-[45] bg-[#040208] will-change-[opacity]"
            style={{ opacity: 0, backfaceVisibility: 'hidden', contain: 'strict' }}
          />
          <div
            ref={mobileSheetRef}
            className="lg:hidden fixed inset-0 z-[50] overflow-hidden will-change-transform"
            style={{
              opacity: 0,
              visibility: 'hidden',
              pointerEvents: 'none',
              transform: 'translate3d(0, 100%, 0)',
              transformOrigin: '50% 0%',
              backfaceVisibility: 'hidden',
              contain: 'layout style paint',
            }}
          >
            {/* Subtle top drag handle highlight & edge sheen shown while sliding */}
            <div
              ref={mobileSheetHandleRef}
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 top-0 z-30 h-px bg-gradient-to-r from-transparent via-white/30 to-transparent"
              style={{ opacity: 0 }}
            />
            <Suspense
              fallback={
                <div
                  className={`h-[100dvh] w-full ${
                    isGlassTheme ? 'bg-[#070812]' : 'bg-[#120726]'
                  }`}
                />
              }
            >
              <LyricsView
                track={currentTrack}
                isPlaying={isPlaying}
                isBuffering={isAudioBuffering}
                playbackRate={playbackRate}
                isFavorite={favoriteIds.includes(currentTrack.id)}
                isInPlaylist={playlists.some((p) => p.trackIds.includes(currentTrack.id))}
                shuffle={shuffle}
                repeatMode={repeatMode}
                listeningEvents={listeningEvents}
                isSignedIn={Boolean(currentUser)}
                isAdmin={isAdmin}
                preferences={preferences}
                onUpdatePreferences={updatePreferences}
                onOpenAuth={() => setAuthModalOpen(true)}
                onTogglePlay={handleTogglePlay}
                onPrev={() => handleStepTrack('prev')}
                onNext={() => handleStepTrack('next')}
                onToggleShuffle={() => setShuffle((prev) => !prev)}
                onCycleRepeat={handleCycleRepeat}
                onToggleFavorite={() => handleToggleFavoriteTrack(currentTrack)}
                onOpenAddToPlaylist={() => {
                  rememberStreamTrack(currentTrack);
                  setAddToPlaylistTrack(currentTrack);
                }}
                onSeek={handleSeek}
                onOpenArtist={openArtist}
                onSearchPlayTrack={(queryText) => {
                  setExploreSearchRequest({ query: queryText, nonce: Date.now() });
                  navigateTo({ type: 'explore' });
                }}
                onGoToExplore={() => navigateTo({ type: 'explore' })}
                onMinimize={handleMinimizeMobileLyrics}
                onOpenEqualizer={() => navigateTo({ type: 'equalizer' })}
                canvasBackground={audioProConfig.canvasBackground}
                onToggleCanvasBackground={() =>
                  handleUpdateAudioProConfig({ canvasBackground: !audioProConfig.canvasBackground })
                }
                getAudioEnergy={handleGetAudioEnergy}
                externalMobileSheet={true}
                sheetEngaged={mobileSheetEngaged || isMobileNowPlayingFullscreen}
                onSheetDragBegin={handleMobileSheetDragBegin}
                onSheetDragMove={handleMobileSheetDragMove}
                onSheetDragEnd={handleMobileSheetDragEnd}
                onOpenSleepTimer={() => setSleepTimerModalOpen(true)}
                sleepTimerLabel={sleepTimerLabel}
                onShareTrack={(tr) => setShareCardTrack(tr)}
              />
            </Suspense>
          </div>
        </>
      )}

      <NewPlaylistModal
        open={newPlaylistOpen}
        onClose={() => setNewPlaylistOpen(false)}
        onCreate={handleCreatePlaylist}
        onImport={handleImportPlaylist}
      />

      <EditPlaylistModal
        playlist={
          editingPlaylistId
            ? playlists.find((p) => p.id === editingPlaylistId) ?? null
            : null
        }
        tracks={
          editingPlaylistId
            ? (playlists.find((p) => p.id === editingPlaylistId)?.trackIds ?? [])
                .map((id) => allKnownTracks.find((t) => t.id === id))
                .filter((t): t is Track => Boolean(t))
            : []
        }
        onClose={() => setEditingPlaylistId(null)}
        onSave={handleSaveEditedPlaylist}
      />

      <AddToPlaylistModal
        track={addToPlaylistTrack}
        playlists={playlists}
        isFavorite={addToPlaylistTrack ? favoriteIds.includes(addToPlaylistTrack.id) : false}
        onToggleFavorite={() => {
          if (addToPlaylistTrack) {
            handleToggleFavoriteTrack(addToPlaylistTrack);
          }
        }}
        onClose={() => setAddToPlaylistTrack(null)}
        onAddTrack={(playlistId, trackId) => {
          handleAddTrackToPlaylist(playlistId, trackId, addToPlaylistTrack);
        }}
      />

      {authModalOpen && (
        <Suspense fallback={null}>
          <AuthModal
            open={authModalOpen}
            user={currentUser}
            syncing={cloudSyncing}
            syncError={cloudSyncError}
            onClose={() => setAuthModalOpen(false)}
            language={preferences.language}
          />
        </Suspense>
      )}

      <LicenseModal open={licenseOpen} onClose={() => setLicenseOpen(false)} />
      <ExitAppModal
        open={exitConfirmOpen}
        onClose={() => {
          setExitConfirmOpen(false);
          setExitBrowserHint(false);
        }}
        onConfirm={handleConfirmExitApp}
        browserCloseHint={exitBrowserHint}
        language={preferences.language}
      />
      {activeView.type !== 'tv' && (
        <Suspense fallback={null}>
          <AppUpdateModal
            reducedMotion={preferences.reducedMotion}
            onOpenDownloads={() => navigateTo({ type: 'portal' })}
          />
        </Suspense>
      )}
      {sleepTimerModalOpen && (
        <Suspense fallback={null}>
          <SleepTimerModal
            open={sleepTimerModalOpen}
            mode={sleepTimerMode}
            remainingMs={sleepRemainingMs}
            hasTrack={Boolean(currentTrack)}
            onSelectMinutes={handleSetSleepMinutes}
            onSelectEndOfTrack={handleSetSleepEndOfTrack}
            onClear={clearSleepTimer}
            onClose={() => setSleepTimerModalOpen(false)}
          />
        </Suspense>
      )}
      {sourceSwitcherOpen && currentTrack && (
        <Suspense fallback={null}>
          <SourceSwitcherModal
            track={currentTrack}
            onClose={() => setSourceSwitcherOpen(false)}
            onSelectSource={(option: MusicSourceOption) => {
              const resumeSec = Math.max(0, engineRef.current?.getCurrentTimeSec() ?? 0);
              const patch: Partial<Track> = option.streamUrl
                ? {
                    streamUrl: option.streamUrl,
                    ytVideoId: currentTrack.ytVideoId,
                    durationSec:
                      option.durationSec && option.durationSec > 45
                        ? option.durationSec
                        : currentTrack.durationSec,
                    formatLabel: option.formatLabel || currentTrack.formatLabel,
                    sampleRateLabel: `${option.provider} · Completa`,
                  }
                : {
                    streamUrl: undefined,
                    ytVideoId: option.ytVideoId ?? currentTrack.ytVideoId,
                    durationSec:
                      option.durationSec && option.durationSec > 45
                        ? option.durationSec
                        : currentTrack.durationSec,
                    formatLabel: option.formatLabel || currentTrack.formatLabel,
                    sampleRateLabel: `${option.provider} · ${option.badge}`,
                  };
              const patched: Track = { ...currentTrack, ...patch };
              setBlockedTrackNotice(null);
              persistResolvedCacheEntry(currentTrack.id, patch);
              patchTrackEverywhere(patched);
              engineRef.current?.loadTrack(patched, true);
              if (resumeSec > 2) {
                window.setTimeout(() => {
                  if (currentTrackIdRef.current === patched.id) {
                    engineRef.current?.seek(resumeSec);
                  }
                }, 450);
              }
            }}
          />
        </Suspense>
      )}
      {shareCardTrack && (
        <Suspense fallback={null}>
          <ShareCardModal
            open={Boolean(shareCardTrack)}
            initialKind="track"
            userName={currentUser?.displayName ?? currentUser?.email?.split('@')[0] ?? null}
            track={shareCardTrack}
            onClose={() => setShareCardTrack(null)}
          />
        </Suspense>
      )}
      <QuickWebInstallModal />
      <OfflineIndicator />
      {(friendInviteBanner || sharedTrackBanner || sharedPlaylistBanner) && (
        <Suspense fallback={null}>
          <SharedLinkBanner
            friendInvite={friendInviteBanner}
            sharedTrack={sharedTrackBanner}
            sharedPlaylist={sharedPlaylistBanner}
            onSignInForFriend={() => setAuthModalOpen(true)}
            onOpenTogether={() => {
              setFriendInviteBanner(null);
              navigateTo({ type: 'together' });
            }}
            onDismissFriend={() => {
              setFriendInviteBanner(null);
              try {
                localStorage.removeItem(PENDING_FRIEND_INVITE_KEY);
              } catch {
                // ignore
              }
            }}
            onPlaySharedTrack={(track) => {
              setSavedStreamTracks((prev) =>
                prev.some((t) => t.id === track.id) ? prev : [track, ...prev],
              );
              playSpecificTrack(track, [track], true);
              setSharedTrackBanner(null);
            }}
            onShareTrackWhatsApp={(track) => openWhatsAppShare(buildTrackWhatsAppText(track))}
            onDismissTrack={() => setSharedTrackBanner(null)}
            onPlaySharedPlaylist={(payload) => {
              if (payload.tracks.length > 0) {
                playSpecificTrack(payload.tracks[0], payload.tracks, false);
              }
              setSharedPlaylistBanner(null);
            }}
            onSaveSharedPlaylist={(payload) => {
              handleImportPlaylist(
                payload.name,
                'Playlist compartida desde enlace de MeloDix',
                payload.tracks,
              );
              setSharedPlaylistBanner(null);
            }}
            onDismissPlaylist={() => setSharedPlaylistBanner(null)}
          />
        </Suspense>
      )}

      {libraryActionSheet && (() => {
        const sheetOfflineCount = libraryActionSheet.tracks.filter((t) =>
          offlineIds.has(t.id),
        ).length;
        const sheetMissingCount = libraryActionSheet.tracks.length - sheetOfflineCount;
        const sheetAllOffline =
          libraryActionSheet.tracks.length > 0 && sheetMissingCount === 0;
        return (
          <div
            role="dialog"
            aria-modal="true"
            aria-label={`Opciones de ${libraryActionSheet.title}`}
            className="fixed inset-0 z-[130] flex items-end sm:items-center justify-center bg-black/65 backdrop-blur-sm p-0 sm:p-4"
            onClick={() => setLibraryActionSheet(null)}
          >
            <div
              className="w-full sm:max-w-sm rounded-t-3xl sm:rounded-2xl border border-[#3B2A63] bg-[#140E24] p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] shadow-2xl shadow-black/70 flex flex-col gap-4"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="mx-auto h-1 w-10 rounded-full bg-[#4B397A] sm:hidden -mt-1" />
              <div className="flex items-center gap-3.5 min-w-0">
                <div className="h-14 w-14 rounded-xl overflow-hidden bg-[#1F1638] border border-[#3A2961] flex items-center justify-center shrink-0">
                  {libraryActionSheet.coverUrl ? (
                    <img
                      src={libraryActionSheet.coverUrl}
                      alt={libraryActionSheet.title}
                      referrerPolicy="no-referrer"
                      className="h-full w-full object-cover"
                    />
                  ) : libraryActionSheet.isFavorites ? (
                    <Heart className="h-7 w-7 text-[#C084FC] fill-current" aria-hidden="true" />
                  ) : (
                    <ListMusic className="h-7 w-7 text-[#C084FC]" aria-hidden="true" />
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="font-display text-base font-bold text-[#F5F3FF] truncate">
                    {libraryActionSheet.title}
                  </p>
                  <p className="text-xs text-[#A79EC4] truncate mt-0.5">
                    {libraryActionSheet.subtitle}
                  </p>
                  {libraryActionSheet.tracks.length > 0 && (
                    <p className="text-[11px] font-mono tabular-nums text-emerald-300/90 mt-0.5">
                      {sheetOfflineCount}/{libraryActionSheet.tracks.length} sin conexión
                    </p>
                  )}
                </div>
                <button
                  type="button"
                  aria-label="Cerrar"
                  onClick={() => setLibraryActionSheet(null)}
                  className="h-8 w-8 rounded-full bg-[#1E1538] text-[#B9AED6] hover:text-white flex items-center justify-center shrink-0"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>

              <div className="flex flex-col gap-2">
                <button
                  type="button"
                  disabled={libraryActionSheet.tracks.length === 0 || sheetAllOffline}
                  onClick={() => {
                    const target = libraryActionSheet;
                    setLibraryActionSheet(null);
                    startBatchOfflineDownload(target.title, target.tracks);
                  }}
                  className={`flex items-center gap-3 w-full rounded-xl px-4 py-3 text-sm font-semibold transition-colors disabled:opacity-60 ${
                    sheetAllOffline
                      ? 'bg-emerald-500/15 border border-emerald-500/35 text-emerald-300'
                      : 'bg-[#9333EA] hover:bg-[#A855F7] text-white shadow-lg shadow-[#9333EA]/20'
                  }`}
                >
                  {sheetAllOffline ? (
                    <Check className="h-4 w-4 shrink-0" aria-hidden="true" />
                  ) : (
                    <Download className="h-4 w-4 shrink-0" aria-hidden="true" />
                  )}
                  <span>
                    {libraryActionSheet.tracks.length === 0
                      ? 'Sin canciones para descargar'
                      : sheetAllOffline
                        ? 'Ya disponible sin conexión'
                        : sheetOfflineCount > 0
                          ? `Descargar ${sheetMissingCount} que faltan`
                          : 'Descargar lista sin conexión'}
                  </span>
                </button>

                <button
                  type="button"
                  disabled={libraryActionSheet.tracks.length === 0}
                  onClick={() => {
                    const tracks = libraryActionSheet.tracks;
                    setLibraryActionSheet(null);
                    handlePlayShuffledList(tracks);
                  }}
                  className="flex items-center gap-3 w-full rounded-xl border border-[#352759] bg-[#1A1130] hover:bg-[#241842] disabled:opacity-45 px-4 py-3 text-sm font-semibold text-[#F5F3FF] transition-colors"
                >
                  <Shuffle className="h-4 w-4 text-[#C084FC] shrink-0" aria-hidden="true" />
                  <span>Reproducir aleatoria</span>
                </button>

                {libraryActionSheet.playlistId && (
                  <button
                    type="button"
                    onClick={() => {
                      const pid = libraryActionSheet.playlistId!;
                      setLibraryActionSheet(null);
                      setEditingPlaylistId(pid);
                    }}
                    className="flex items-center gap-3 w-full rounded-xl border border-[#352759] bg-[#1A1130] hover:bg-[#241842] px-4 py-3 text-sm font-semibold text-[#F5F3FF] transition-colors"
                  >
                    <Pencil className="h-4 w-4 text-[#C084FC] shrink-0" aria-hidden="true" />
                    <span>Editar nombre, descripción y portada</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => {
                    setLibraryActionSheet(null);
                    navigateTo({ type: 'downloads' });
                  }}
                  className="flex items-center gap-3 w-full rounded-xl border border-[#2C204A] bg-[#140E24] hover:bg-[#1E1538] px-4 py-2.5 text-xs font-semibold text-[#C9C1E0] transition-colors"
                >
                  <WifiOff className="h-4 w-4 text-emerald-300 shrink-0" aria-hidden="true" />
                  <span>Ver canciones descargadas</span>
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {batchDownload && batchDownload.progress.active && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-24 sm:bottom-28 left-1/2 -translate-x-1/2 z-[125] w-[92vw] max-w-sm rounded-2xl border border-[#4D3682] bg-[#160F2A]/95 backdrop-blur-md px-4 py-3 shadow-2xl shadow-black/60 flex flex-col gap-2"
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <Loader2 className="h-4 w-4 animate-spin text-[#C084FC] shrink-0" aria-hidden="true" />
            <div className="min-w-0 flex-1">
              <p className="text-xs font-semibold text-[#F5F3FF] truncate">
                Descargando «{batchDownload.title}»
              </p>
              <p className="text-[11px] text-[#A79EC4] truncate">
                {batchDownload.progress.done}/{batchDownload.progress.total} ·{' '}
                {batchDownload.progress.currentTitle}
              </p>
            </div>
            <button
              type="button"
              onClick={cancelBatchOfflineDownload}
              className="shrink-0 rounded-lg border border-[#432D75] bg-[#21153D] hover:bg-[#2C1C52] px-2.5 py-1 text-[11px] font-semibold text-[#E6E0F8]"
            >
              Cancelar
            </button>
          </div>
          <div className="h-1.5 w-full rounded-full bg-[#2A1D49] overflow-hidden">
            <div
              className="h-full rounded-full bg-gradient-to-r from-[#9333EA] to-emerald-400 transition-all duration-200"
              style={{
                width: `${Math.min(
                  100,
                  Math.round(
                    ((batchDownload.progress.done + batchDownload.progress.currentPercent / 100) /
                      Math.max(1, batchDownload.progress.total)) *
                      100,
                  ),
                )}%`,
              }}
            />
          </div>
        </div>
      )}

      {discoveryToast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-24 sm:bottom-28 left-1/2 -translate-x-1/2 z-[120] flex items-center gap-3 rounded-xl border border-[#4D3682] bg-[#160F2A]/95 backdrop-blur-md px-4 py-2.5 shadow-2xl shadow-black/60 text-xs font-medium text-[#F5F3FF] max-w-[92vw]"
        >
          <span className="truncate">{discoveryToast.message}</span>
          {discoveryToast.undoTrack && (
            <button
              type="button"
              onClick={() => {
                const target = discoveryToast.undoTrack;
                setDiscoveryToast(null);
                if (target) {
                  setDiscoveryFeedback((prev) => toggleDislikeTrackInState(prev, target).next);
                }
              }}
              className="text-[#C084FC] hover:text-white font-semibold shrink-0 underline underline-offset-2"
            >
              Deshacer
            </button>
          )}
        </div>
      )}
      {activeView.type === 'tv' && (
        <Suspense
          fallback={
            <div className="fixed inset-0 z-[150] bg-[#090611] flex items-center justify-center">
              <Loader2 className="h-10 w-10 animate-spin text-[#C084FC]" aria-hidden="true" />
            </div>
          }
        >
          <TvModeView
            feed={homeFeed}
            feedLoading={feedLoading}
            allTracks={allKnownTracks}
            queue={streamSessionTracks}
            playlists={playlists}
            favoriteIds={favoriteIds}
            currentTrack={currentTrack}
            isPlaying={isPlaying}
            muted={muted}
            volume={volume}
            shuffle={shuffle}
            repeatMode={repeatMode}
            playbackRate={playbackRate}
            engine={engineRef.current}
            preferences={preferences}
            onPlayTrack={playSpecificTrack}
            onTogglePlay={handleTogglePlay}
            onPrev={() => handleStepTrack('prev')}
            onNext={() => handleStepTrack('next')}
            onSeek={handleSeek}
            onChangeVolume={handleChangeVolume}
            onToggleMute={handleToggleMute}
            onToggleShuffle={() => setShuffle((prev) => !prev)}
            onCycleRepeat={handleCycleRepeat}
            onToggleFavorite={handleToggleFavoriteTrack}
            onUpdatePreferences={updatePreferences}
            canExitTvMode={!isTvLocked}
            onOpenFullSettings={() => {
              if (isTvLocked) return;
              if (typeof document !== 'undefined' && document.fullscreenElement) {
                void document.exitFullscreen().catch(() => {});
              }
              navigateTo({ type: 'settings' });
            }}
            currentUser={currentUser}
            authReady={authReady}
            onLogout={() => {
              void logoutAccount();
            }}
            onExitTvMode={() => {
              if (isTvLocked) return;
              if (typeof document !== 'undefined' && document.fullscreenElement) {
                void document.exitFullscreen().catch(() => {});
              }
              navigateTo({ type: 'home' });
            }}
            onRetryFeed={loadFeed}
            onAddToQueue={handleTvAddToQueue}
            onPlayNext={handleTvPlayNext}
            onRemoveFromQueue={handleTvRemoveFromQueue}
            onClearQueue={handleTvClearQueue}
            onSaveQueueAsPlaylist={handleTvSaveQueueAsPlaylist}
            onStartRadio={handleTvExtendRadio}
          />
        </Suspense>
      )}
      {tvPairRequest && (
        <Suspense
          fallback={
            <div className="fixed inset-0 z-[220] bg-[#07050C] flex items-center justify-center">
              <Loader2 className="h-9 w-9 animate-spin text-white" aria-hidden="true" />
            </div>
          }
        >
          <TvPairMobileModal
            sessionId={tvPairRequest.sessionId}
            shortCode={tvPairRequest.shortCode}
            language={preferences.language}
            onDone={() => {
              setTvPairRequest(null);
              if (typeof window !== 'undefined') {
                const url = new URL(window.location.href);
                url.searchParams.delete('tvpair');
                url.searchParams.delete('c');
                window.history.replaceState({}, '', `${url.pathname}${url.search}${url.hash}`);
              }
            }}
          />
        </Suspense>
      )}
    </div>
  );
}
