/*
 * SPDX-License-Identifier: GPL-3.0-or-later
 * Copyright (C) 2026 Colaboradores de MeloDix
 */

import { useCallback, useEffect, useMemo, useRef, useState, memo, type FormEvent, type ReactNode } from 'react';
import type { User } from 'firebase/auth';
import {
  ArrowLeft,
  ArrowUpToLine,
  Compass,
  Delete,
  Disc3,
  Film,
  Heart,
  Home,
  Image as ImageIcon,
  ListMusic,
  ListPlus,
  Loader2,
  LogOut,
  Maximize2,
  Mic,
  MicOff,
  MicVocal,
  Minimize2,
  Monitor,
  Moon,
  Music,
  Pause,
  Play,
  QrCode,
  Radio,
  Repeat,
  Repeat1,
  RotateCcw,
  RotateCw,
  Search,
  Settings,
  Shuffle,
  SkipBack,
  SkipForward,
  Sparkles,
  UserRound,
  Volume2,
  VolumeX,
  WifiOff,
  X,
  Zap,
} from 'lucide-react';
import type { SonataAudioEngine } from '../audio/engine';
import type { HomeFeedData } from './HomeView';
import {
  SLEEP_TIMER_OPTIONS,
  TvEqualizerBars,
  TvMiniProgressBar,
  TvNowPlayingLyricsStage,
  TvNowPlayingProgressRow,
  TvQueueDrawer,
  TvRemoteOsd,
  formatSleepTimerRemaining,
  getCurrentSeekTarget,
  isTvBackKey,
  isTvFastForwardKey,
  isTvNextKey,
  isTvPauseKey,
  isTvPlayKey,
  isTvPlayPauseKey,
  isTvPrevKey,
  isTvRewindKey,
  registerTizenRemoteKeys,
  type SleepTimerMinutes,
} from './TvModeStageParts';
import { TvQrLoginScreen } from './TvQrLoginScreen';
import { TvScreensaverOverlay } from './TvScreensaverOverlay';
import { TvAlbumView, TvArtistView } from './TvEntityViews';
import {
  TvUpdateModal,
  TvUpdateSettingsCard,
  useTvUpdateChecker,
} from './TvUpdateModal';
import { getPlaybackTimeSec } from '../utils/playbackClock';
import {
  formatBytes,
  getOfflineTracksList,
  subscribeOfflineCache,
} from '../services/offlineCache';
import {
  fetchGlobalLyricOffset,
  getCachedGlobalLyricOffset,
} from '../services/lyricOffsets';
import type {
  AppLanguage,
  AppPreferences,
  ArtistAlbum,
  ArtistSummary,
  LyricsPayload,
  Playlist,
  RepeatMode,
  Track,
} from '../types/music';
import {
  DEFAULT_LYRICS_RGB,
  extractDominantColor,
  getCachedDominantColor,
  type AdaptiveRgb,
} from '../utils/coverColor';
import {
  fetchLyricsCached,
  getCachedLyrics,
  parseLrc,
} from '../utils/lyrics';
import { formatDuration } from '../utils/playerLogic';
import {
  getPlaylistMosaicCovers,
  loadAllLocalPlaylistCovers,
} from '../utils/playlistCovers';

const TV_PREFS_STORAGE_KEY = 'melodix_tv_prefs_v1';
const TV_RESUME_STORAGE_KEY = 'melodix_tv_resume_v1';

type TvPerformanceMode = 'balanced' | 'performance';
type ScreensaverMinutes = 0 | 2 | 5 | 10;
const SCREENSAVER_OPTIONS: ScreensaverMinutes[] = [0, 2, 5, 10];

interface TvLocalPrefs {
  videoClipsEnabled: boolean;
  performanceMode: TvPerformanceMode;
  infiniteRadio: boolean;
  screensaverMinutes: ScreensaverMinutes;
  recentSearches: string[];
}

interface TvResumeSnapshot {
  track: Track;
  positionSec: number;
  savedAtMs: number;
  queue?: Track[];
  collectionTitle?: string;
}

function loadTvResumeSnapshot(): TvResumeSnapshot | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(TV_RESUME_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<TvResumeSnapshot>;
    if (!parsed.track || typeof parsed.track.id !== 'string' || typeof parsed.track.title !== 'string') {
      return null;
    }
    return {
      track: parsed.track,
      positionSec: Math.max(0, Number(parsed.positionSec) || 0),
      savedAtMs: Number(parsed.savedAtMs) || Date.now(),
      queue: Array.isArray(parsed.queue) ? parsed.queue.slice(0, 40) : undefined,
      collectionTitle: typeof parsed.collectionTitle === 'string' ? parsed.collectionTitle : undefined,
    };
  } catch {
    return null;
  }
}

function saveTvResumeSnapshot(snapshot: TvResumeSnapshot): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(TV_RESUME_STORAGE_KEY, JSON.stringify(snapshot));
  } catch {
    // ignore storage quota errors
  }
}

function detectLowEndTvHardware(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  const nav = navigator as Navigator & { deviceMemory?: number };
  const isTvDevice = /\b(AFT|AFTT|AFTS|AFTMM|AFTKM|AFTB|SmartTV|SMART-TV|Android TV|GoogleTV|CrKey|Tizen|Web0S|webOS|BRAVIA|MiBox|MIBOX|SHIELD|Roku|Viera|NetCast|MeloDixTV)\b/i.test(ua);
  const cores = typeof navigator.hardwareConcurrency === 'number' ? navigator.hardwareConcurrency : 8;
  const mem = typeof nav.deviceMemory === 'number' ? nav.deviceMemory : 8;
  return (isTvDevice && (cores <= 4 || mem <= 3)) || mem <= 2 || cores <= 2;
}

function loadTvLocalPrefs(): TvLocalPrefs {
  const defaultPerfMode: TvPerformanceMode = detectLowEndTvHardware() ? 'performance' : 'balanced';
  if (typeof window === 'undefined') {
    return {
      videoClipsEnabled: true,
      performanceMode: defaultPerfMode,
      infiniteRadio: true,
      screensaverMinutes: 5,
      recentSearches: [],
    };
  }
  try {
    const raw = window.localStorage.getItem(TV_PREFS_STORAGE_KEY);
    if (!raw) {
      return {
        videoClipsEnabled: true,
        performanceMode: defaultPerfMode,
        infiniteRadio: true,
        screensaverMinutes: 5,
        recentSearches: [],
      };
    }
    const parsed = JSON.parse(raw) as Partial<TvLocalPrefs>;
    const ss = parsed.screensaverMinutes;
    const screensaverMinutes: ScreensaverMinutes =
      ss === 0 || ss === 2 || ss === 5 || ss === 10 ? ss : 5;
    return {
      videoClipsEnabled: parsed.videoClipsEnabled !== false,
      performanceMode:
        parsed.performanceMode === 'performance'
          ? 'performance'
          : parsed.performanceMode === 'balanced'
            ? 'balanced'
            : defaultPerfMode,
      infiniteRadio: parsed.infiniteRadio !== false,
      screensaverMinutes,
      recentSearches: Array.isArray(parsed.recentSearches)
        ? parsed.recentSearches.filter((s): s is string => typeof s === 'string' && s.trim().length > 0).slice(0, 6)
        : [],
    };
  } catch {
    return {
      videoClipsEnabled: true,
      performanceMode: 'balanced',
      infiniteRadio: true,
      screensaverMinutes: 5,
      recentSearches: [],
    };
  }
}

function saveTvLocalPrefs(prefs: TvLocalPrefs): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(TV_PREFS_STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore storage quota errors on constrained TVs
  }
}

type TvTab = 'home' | 'search' | 'library' | 'nowplaying';

const KEYBOARD_ROWS = [
  ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0'],
  ['Q', 'W', 'E', 'R', 'T', 'Y', 'U', 'I', 'O', 'P'],
  ['A', 'S', 'D', 'F', 'G', 'H', 'J', 'K', 'L', 'Ñ'],
  ['Z', 'X', 'C', 'V', 'B', 'N', 'M'],
];

const QUICK_SEARCH_TERMS_ES = ['Bad Bunny', 'Quevedo', 'Rosalía', 'Feid', 'Karol G', 'Bizarrap', 'Daft Punk', 'Lo-fi'];
const QUICK_SEARCH_TERMS_EN = ['Daft Punk', 'The Weeknd', 'Billie Eilish', 'SZA', 'Fred again..', 'Lo-fi', 'Jazz', 'Indie'];

interface TvModeViewProps {
  feed: HomeFeedData | null;
  feedLoading: boolean;
  allTracks: Track[];
  queue?: Track[];
  playlists: Playlist[];
  favoriteIds: string[];
  currentTrack: Track | null;
  isPlaying: boolean;
  muted: boolean;
  volume: number;
  shuffle: boolean;
  repeatMode: RepeatMode;
  playbackRate: number;
  engine: SonataAudioEngine | null;
  preferences: AppPreferences;
  onPlayTrack: (track: Track, queue?: Track[], openLyrics?: boolean) => void;
  onTogglePlay: () => void;
  onPrev: () => void;
  onNext: () => void;
  onSeek: (sec: number) => void;
  onChangeVolume: (vol: number) => void;
  onToggleMute: () => void;
  onToggleShuffle: () => void;
  onCycleRepeat: () => void;
  onToggleFavorite: (track: Track) => void;
  onUpdatePreferences: (patch: Partial<AppPreferences>) => void;
  onOpenFullSettings: () => void;
  currentUser: User | null;
  authReady: boolean;
  onLogout: () => void;
  onExitTvMode: () => void;
  onRetryFeed: () => void;
  canExitTvMode?: boolean;
  onAddToQueue?: (track: Track) => void;
  onPlayNext?: (track: Track) => void;
  onRemoveFromQueue?: (trackId: string) => void;
  onClearQueue?: () => void;
  onSaveQueueAsPlaylist?: (tracks: Track[]) => void;
  onStartRadio?: (seedTrack: Track) => void;
}

function getTvCopy(lang: 'es' | 'en') {
  if (lang === 'en') {
    return {
      home: 'Home',
      search: 'Search',
      library: 'Library',
      nowPlaying: 'Now Playing',
      exit: 'Exit TV',
      fullscreen: 'Fullscreen',
      exitFullscreen: 'Exit fullscreen',
      play: 'Play',
      pause: 'Pause',
      openStage: 'Open stage',
      recommended: 'Recommended for you',
      mixes: 'Mixes & discoveries',
      trending: 'Trending now',
      favorites: 'Liked songs',
      offline: 'Offline downloads',
      yourPlaylists: 'Your playlists',
      yourLibrary: 'Your library',
      collections: 'collections',
      recent: 'Recently available',
      searchPlaceholder: 'Search songs, artists or albums...',
      searchAction: 'Search',
      space: 'Space',
      backspace: 'Delete',
      clear: 'Clear',
      searching: 'Searching catalog...',
      noResults: 'No tracks found for this search.',
      quickSuggestions: 'Quick picks',
      exploreNow: 'Discover right now',
      topArtist: 'Artist',
      songs: 'tracks',
      playlistLabel: 'Playlist',
      albumLabel: 'Collection',
      playAll: 'Play all',
      shufflePlay: 'Shuffle',
      backToLibrary: 'Back to library',
      emptyLibrary: 'No songs in this collection yet.',
      lyrics: 'Lyrics',
      hideLyrics: 'Hide lyrics',
      loadingLyrics: 'Loading synced lyrics...',
      instrumental: 'Instrumental track',
      noLyrics: 'No lyrics available for this track.',
      nothingPlaying: 'Pick a song from Home or Search to start playing.',
      loadingFeed: 'Loading your TV catalog...',
      retry: 'Retry',
      resume: 'Resume',
      upNext: 'Now playing',
      settings: 'Settings',
      tvSettingsTitle: 'TV Settings',
      close: 'Close',
      language: 'Language',
      adaptiveColor: 'Adaptive lyrics color',
      reducedMotion: 'Reduced motion',
      lyricsSize: 'Lyrics size',
      sizeSm: 'Normal',
      sizeMd: 'Large',
      sizeLg: 'Cinema',
      allSettings: 'Open full settings',
      videoClips: 'Background music videos',
      recentSearches: 'Recent searches',
      queue: 'Queue',
      queueTitle: 'Up next',
      queueEmpty: 'No upcoming songs in the queue.',
      nextLabel: 'Next',
      sleepTimer: 'Sleep timer',
      sleepExpired: 'Sleep timer ended · Playback paused',
      sleepSet: 'Sleep timer set',
      performanceMode: 'TV performance mode',
      perfBalanced: 'Balanced',
      perfHigh: 'High speed',
      favAdded: 'Added to Liked songs',
      favRemoved: 'Removed from Liked songs',
      clipsOn: 'Music videos enabled',
      clipsOff: 'HD cover art mode',
      greetingMorning: 'Good morning',
      greetingAfternoon: 'Good afternoon',
      greetingEvening: 'Good evening',
      screensaver: 'OLED screensaver',
      infiniteRadio: 'Infinite radio',
      playNext: 'Play next',
      addToQueue: 'Add to queue',
      removeFromQueue: 'Remove',
      clearQueue: 'Clear',
      saveAsPlaylist: 'Save as playlist',
      savedPlaylist: 'Session saved as playlist',
      addedQueue: 'Added to queue',
      queuedNext: 'Playing next',
      clearedQueue: 'Queue cleared',
      radioOn: 'Infinite radio on',
      radioOff: 'Infinite radio off',
      voiceSearch: 'Voice search',
      voiceListening: 'Listening...',
      voiceUnsupported: 'Voice search unavailable on this TV',
      suggestions: 'Suggestions',
      resumeSession: 'Continue listening',
      viewArtist: 'Open artist',
      on: 'On',
      off: 'Off',
    };
  }
  return {
    home: 'Inicio',
    search: 'Buscar',
    library: 'Biblioteca',
    nowPlaying: 'Reproduciendo',
    exit: 'Salir TV',
    fullscreen: 'Pantalla completa',
    exitFullscreen: 'Salir pantalla completa',
    play: 'Reproducir',
    pause: 'Pausar',
    openStage: 'Pantalla completa',
    recommended: 'Recomendado para ti',
    mixes: 'Mixes y descubrimientos',
    trending: 'Tendencias del momento',
    favorites: 'Mis favoritos',
    offline: 'Descargadas offline',
    yourPlaylists: 'Tus playlists',
    yourLibrary: 'Tu biblioteca',
    collections: 'colecciones',
    recent: 'Recientes',
    searchPlaceholder: 'Busca canciones, artistas o álbumes...',
    searchAction: 'Buscar',
    space: 'Espacio',
    backspace: 'Borrar',
    clear: 'Limpiar',
    searching: 'Buscando en el catálogo...',
    noResults: 'No encontramos canciones para esta búsqueda.',
    quickSuggestions: 'Búsquedas rápidas',
    exploreNow: 'Para descubrir ahora',
    topArtist: 'Artista',
    songs: 'pistas',
    playlistLabel: 'Lista',
    albumLabel: 'Colección',
    playAll: 'Reproducir todo',
    shufflePlay: 'Aleatorio',
    backToLibrary: 'Volver a biblioteca',
    emptyLibrary: 'Aún no hay canciones en esta colección.',
    lyrics: 'Letra',
    hideLyrics: 'Ocultar letra',
    loadingLyrics: 'Cargando letra sincronizada...',
    instrumental: 'Pista instrumental',
    noLyrics: 'No hay letra disponible para esta canción.',
    nothingPlaying: 'Elige una canción desde Inicio o Buscar para empezar.',
    loadingFeed: 'Cargando tu catálogo para TV...',
    retry: 'Reintentar',
    resume: 'Continuar',
    upNext: 'Sonando ahora',
    settings: 'Ajustes',
    tvSettingsTitle: 'Ajustes de TV',
    close: 'Cerrar',
    language: 'Idioma',
    adaptiveColor: 'Color adaptativo de letra',
    reducedMotion: 'Movimiento reducido',
    lyricsSize: 'Tamaño de letra',
    sizeSm: 'Normal',
    sizeMd: 'Grande',
    sizeLg: 'Cine',
    allSettings: 'Abrir ajustes completos',
    videoClips: 'Videoclips de fondo',
    recentSearches: 'Búsquedas recientes',
    queue: 'Cola',
    queueTitle: 'A continuación',
    queueEmpty: 'No hay más canciones en la cola.',
    nextLabel: 'Siguiente',
    sleepTimer: 'Temporizador de sueño',
    sleepExpired: 'Temporizador finalizado · Música en pausa',
    sleepSet: 'Temporizador activado',
    performanceMode: 'Rendimiento de TV',
    perfBalanced: 'Equilibrado',
    perfHigh: 'Máxima fluidez',
    favAdded: 'Añadido a Favoritos',
    favRemoved: 'Quitado de Favoritos',
    clipsOn: 'Videoclips activados',
    clipsOff: 'Modo portada HD',
    greetingMorning: 'Buenos días',
    greetingAfternoon: 'Buenas tardes',
    greetingEvening: 'Buenas noches',
    screensaver: 'Protector OLED',
    infiniteRadio: 'Radio infinita',
    playNext: 'Poner siguiente',
    addToQueue: 'Añadir a la cola',
    removeFromQueue: 'Quitar',
    clearQueue: 'Vaciar',
    saveAsPlaylist: 'Guardar playlist',
    savedPlaylist: 'Sesión guardada como playlist',
    addedQueue: 'Añadida a la cola',
    queuedNext: 'Sonará a continuación',
    clearedQueue: 'Cola vaciada',
    radioOn: 'Radio infinita activada',
    radioOff: 'Radio infinita desactivada',
    voiceSearch: 'Buscar por voz',
    voiceListening: 'Escuchando...',
    voiceUnsupported: 'Búsqueda por voz no disponible en este TV',
    suggestions: 'Sugerencias',
    resumeSession: 'Continuar donde lo dejaste',
    viewArtist: 'Ver artista',
    on: 'Sí',
    off: 'No',
  };
}

function upgradeTvCoverUrl(src?: string): string | undefined {
  if (!src) return undefined;
  try {
    // YouTube Music / Googleusercontent thumbnails -> crisp 1200px HD
    if (src.includes('googleusercontent.com') || src.includes('ggpht.com')) {
      return src
        .replace(/=w\d+-h\d+[^&?]*/i, '=w1200-h1200-l90-rj')
        .replace(/=s\d+[^&?]*/i, '=s1200');
    }
    // YouTube video thumbnails -> maxresdefault HD
    if (src.includes('i.ytimg.com/vi/')) {
      return src.replace(/\/(default|mqdefault|hqdefault|sddefault)\.jpg/i, '/maxresdefault.jpg');
    }
    // Deezer album covers -> 1000x1000 HD
    if (src.includes('cdn-images.dzcdn.net')) {
      return src.replace(/\/\d+x\d+-\d+-\d+-\d+-\d+\./, '/1000x1000-000000-80-0-0.');
    }
    // Apple / iTunes artwork -> 1200x1200 HD
    if (src.includes('mzstatic.com')) {
      return src.replace(/\/\d+x\d+bb\./i, '/1200x1200bb.');
    }
    // JioSaavn -> 500x500 HD
    if (src.includes('saavncdn.com')) {
      return src.replace(/_(50|150|250)x\1\./i, '_500x500.');
    }
    return src;
  } catch {
    return src;
  }
}

const TvCoverArt = memo(function TvCoverArt({
  src,
  alt,
  className = '',
  hd = false,
  eager = false,
  priority = false,
}: {
  src?: string;
  alt: string;
  className?: string;
  hd?: boolean;
  eager?: boolean;
  priority?: boolean;
}) {
  const hdSrc = useMemo(() => (hd ? upgradeTvCoverUrl(src) : src), [hd, src]);
  const [useFallbackSrc, setUseFallbackSrc] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setUseFallbackSrc(false);
    setFailed(false);
  }, [src]);

  const activeSrc = useFallbackSrc ? src : hdSrc;

  if (!activeSrc || failed) {
    return (
      <div
        className={`flex items-center justify-center bg-gradient-to-br from-[#231936] via-[#140E21] to-[#0B0812] text-white/40 ${className}`}
        aria-label={alt}
      >
        <Music className="h-1/3 w-1/3 opacity-75" aria-hidden="true" />
      </div>
    );
  }

  return (
    <img
      src={activeSrc}
      alt={alt}
      loading={eager ? 'eager' : 'lazy'}
      decoding="async"
      fetchPriority={priority ? 'high' : undefined}
      referrerPolicy="no-referrer"
      onError={() => {
        if (!useFallbackSrc && hdSrc !== src && src) {
          setUseFallbackSrc(true);
        } else {
          setFailed(true);
        }
      }}
      className={`object-cover ${className}`}
    />
  );
});

const TvTrackCard = memo(function TvTrackCard({
  track,
  isActive,
  isPlaying,
  reducedMotion = false,
  onSelect,
  fluid = false,
}: {
  track: Track;
  isActive: boolean;
  isPlaying: boolean;
  reducedMotion?: boolean;
  onSelect: () => void;
  fluid?: boolean;
}) {
  return (
    <button
      type="button"
      data-tv-focusable="true"
      onClick={onSelect}
      className={`tv-focus group ${
        fluid ? 'w-full' : 'w-[196px] sm:w-[216px] xl:w-[240px] shrink-0'
      } text-left rounded-2xl p-3 transition-[transform,background-color] duration-150 ${
        isActive
          ? 'bg-white/[0.13] ring-1 ring-white/40'
          : 'bg-white/[0.045] hover:bg-white/[0.1]'
      }`}
    >
      <div className="relative aspect-square w-full overflow-hidden rounded-xl bg-[#0D0914]">
        <TvCoverArt src={track.coverUrl} alt={track.title} className="h-full w-full" />
        <div
          className={`absolute inset-0 bg-gradient-to-t from-black/65 via-transparent to-transparent flex items-end justify-end p-3 transition-opacity duration-150 ${
            isActive ? 'opacity-100' : 'opacity-0 group-hover:opacity-100 group-focus:opacity-100'
          }`}
        >
          <span className="flex h-11 w-11 items-center justify-center rounded-full bg-white text-[#090611] shadow-xl shadow-black/50">
            {isActive && isPlaying ? (
              <TvEqualizerBars playing reducedMotion={reducedMotion} className="text-[#090611]" />
            ) : (
              <Play className="h-5 w-5 fill-current ml-0.5" aria-hidden="true" />
            )}
          </span>
        </div>
      </div>
      <div className="mt-3 min-w-0">
        <p className="truncate text-base font-semibold text-white leading-snug">
          {track.title}
        </p>
        <p className="truncate text-sm text-white/60 mt-0.5">
          {track.artist}
        </p>
      </div>
    </button>
  );
});

const TvPlaylistMosaic = memo(function TvPlaylistMosaic({
  mosaic,
  alt,
}: {
  mosaic: string[];
  alt: string;
}) {
  if (mosaic.length === 0) {
    return (
      <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-[#271C3F] via-[#150F24] to-[#0B0812] text-white/55">
        <ListMusic className="h-14 w-14" aria-hidden="true" />
      </div>
    );
  }
  if (mosaic.length < 4) {
    return <TvCoverArt src={mosaic[0]} alt={alt} className="h-full w-full" />;
  }
  return (
    <div className="grid h-full w-full grid-cols-2 grid-rows-2">
      {mosaic.slice(0, 4).map((url, idx) => (
        <TvCoverArt key={`${url}-${idx}`} src={url} alt="" className="h-full w-full" />
      ))}
    </div>
  );
});

const TvHeaderClock = memo(function TvHeaderClock({ language }: { language: AppLanguage }) {
  const [text, setText] = useState(() =>
    new Date().toLocaleTimeString(language === 'en' ? 'en-US' : 'es-ES', {
      hour: '2-digit',
      minute: '2-digit',
    }),
  );
  useEffect(() => {
    const update = () => {
      const next = new Date().toLocaleTimeString(language === 'en' ? 'en-US' : 'es-ES', {
        hour: '2-digit',
        minute: '2-digit',
      });
      setText((prev) => (prev === next ? prev : next));
    };
    update();
    const id = window.setInterval(update, 30_000);
    return () => window.clearInterval(id);
  }, [language]);
  return (
    <span className="hidden xl:inline font-mono text-base tabular-nums text-white/75 pr-2">
      {text}
    </span>
  );
});

/** Spatial D-Pad navigation helper: prefers staying inside horizontal carousels on Left/Right for crisp TV feel. */
function pickBestSpatialCandidate(
  candidates: HTMLElement[],
  current: HTMLElement,
  direction: 'ArrowUp' | 'ArrowDown' | 'ArrowLeft' | 'ArrowRight',
): HTMLElement | null {
  const from = current.getBoundingClientRect();
  const fromCx = from.left + from.width / 2;
  const fromCy = from.top + from.height / 2;
  const vh = typeof window !== 'undefined' ? window.innerHeight : 1080;
  const vw = typeof window !== 'undefined' ? window.innerWidth : 1920;

  // Read all bounding boxes in a single batched pass to prevent layout thrashing
  const rects: Array<{ el: HTMLElement; rect: DOMRect }> = new Array(candidates.length);
  for (let i = 0; i < candidates.length; i += 1) {
    rects[i] = { el: candidates[i], rect: candidates[i].getBoundingClientRect() };
  }

  let best: HTMLElement | null = null;
  let bestScore = Infinity;

  for (let i = 0; i < rects.length; i += 1) {
    const { el, rect } = rects[i];
    if (rect.width === 0 || rect.height === 0) continue;
    // Skip elements very far outside the active viewport band on vertical jumps
    if (
      (direction === 'ArrowUp' || direction === 'ArrowDown') &&
      (rect.bottom < -vh * 0.75 || rect.top > vh * 1.75)
    ) {
      continue;
    }
    if (
      (direction === 'ArrowLeft' || direction === 'ArrowRight') &&
      (rect.right < -vw * 0.75 || rect.left > vw * 1.75)
    ) {
      continue;
    }
    const toCx = rect.left + rect.width / 2;
    const toCy = rect.top + rect.height / 2;
    const dx = toCx - fromCx;
    const dy = toCy - fromCy;

    let isInDirection = false;
    let primaryDist = 0;
    let orthoDist = 0;

    if (direction === 'ArrowRight') {
      isInDirection = dx > 12;
      primaryDist = dx;
      orthoDist = Math.abs(dy);
    } else if (direction === 'ArrowLeft') {
      isInDirection = dx < -12;
      primaryDist = -dx;
      orthoDist = Math.abs(dy);
    } else if (direction === 'ArrowDown') {
      isInDirection = dy > 12;
      primaryDist = dy;
      orthoDist = Math.abs(dx);
    } else if (direction === 'ArrowUp') {
      isInDirection = dy < -12;
      primaryDist = -dy;
      orthoDist = Math.abs(dx);
    }

    if (!isInDirection) continue;

    const overlapPenalty =
      direction === 'ArrowLeft' || direction === 'ArrowRight'
        ? Math.max(0, Math.abs(dy) - Math.max(from.height, rect.height) * 0.45) * 2.4
        : Math.max(0, Math.abs(dx) - Math.max(from.width, rect.width) * 0.35) * 1.4;

    const score = primaryDist + orthoDist * 1.85 + overlapPenalty;
    if (score < bestScore) {
      bestScore = score;
      best = el;
    }
  }

  return best;
}

function findNextSpatialElement(
  container: HTMLElement,
  current: HTMLElement,
  direction: 'ArrowUp' | 'ArrowDown' | 'ArrowLeft' | 'ArrowRight',
): HTMLElement | null {
  // Fast row-locked horizontal navigation inside carousels / quick-access rows
  if (direction === 'ArrowLeft' || direction === 'ArrowRight') {
    const row = current.closest<HTMLElement>('[data-tv-row="true"]');
    if (row && container.contains(row)) {
      const rowCandidates = Array.from(
        row.querySelectorAll<HTMLElement>('[data-tv-focusable="true"]:not([disabled])'),
      ).filter((el) => el !== current && el.offsetParent !== null);
      if (rowCandidates.length > 0) {
        const rowHit = pickBestSpatialCandidate(rowCandidates, current, direction);
        if (rowHit) return rowHit;
        // Stop cleanly at horizontal carousel edges instead of jumping diagonally to another section
        return null;
      }
    }
  }

  const candidates = Array.from(
    container.querySelectorAll<HTMLElement>('[data-tv-focusable="true"]:not([disabled])'),
  ).filter((el) => el !== current && el.offsetParent !== null);

  if (candidates.length === 0) return null;
  return pickBestSpatialCandidate(candidates, current, direction);
}

export function TvModeView({
  feed,
  feedLoading,
  allTracks,
  queue = [],
  playlists,
  favoriteIds,
  currentTrack,
  isPlaying,
  muted,
  volume,
  shuffle,
  repeatMode,
  playbackRate,
  engine: _engine,
  preferences,
  onPlayTrack,
  onTogglePlay,
  onPrev,
  onNext,
  onSeek,
  onChangeVolume,
  onToggleMute,
  onToggleShuffle,
  onCycleRepeat,
  onToggleFavorite,
  onUpdatePreferences,
  onOpenFullSettings,
  currentUser,
  authReady,
  onLogout,
  onExitTvMode,
  onRetryFeed,
  canExitTvMode = true,
  onAddToQueue,
  onPlayNext,
  onRemoveFromQueue,
  onClearQueue,
  onSaveQueueAsPlaylist,
  onStartRadio,
}: TvModeViewProps) {
  const copy = getTvCopy(preferences.language);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const settingsDialogRef = useRef<HTMLDivElement | null>(null);
  const settingsButtonRef = useRef<HTMLButtonElement | null>(null);
  const queueDrawerRef = useRef<HTMLDivElement | null>(null);
  const queueButtonRef = useRef<HTMLButtonElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const idleTimerRef = useRef<number | null>(null);
  const screensaverTimerRef = useRef<number | null>(null);
  const osdTimerRef = useRef<number | null>(null);
  const searchAbortRef = useRef<AbortController | null>(null);
  const suggestAbortRef = useRef<AbortController | null>(null);
  const radioAutoSeedRef = useRef<string | null>(null);
  const speechRecRef = useRef<{ stop?: () => void } | null>(null);
  const lastFocusedCollectionIdRef = useRef<string | null>(null);
  const lastTabBeforeStageRef = useRef<Exclude<TvTab, 'nowplaying'>>('home');
  const lastFocusByTabRef = useRef<Partial<Record<TvTab, HTMLElement | null>>>({});

  const initialTvLocalPrefs = useMemo(() => loadTvLocalPrefs(), []);
  const [tab, setTab] = useState<TvTab>('home');
  // null = big cards grid ("Tu biblioteca"), string = open collection detail
  const [openCollectionId, setOpenCollectionId] = useState<string | null>(null);
  const [entityStack, setEntityStack] = useState<
    Array<
      | { kind: 'artist'; artistName: string; artistId?: string }
      | { kind: 'album'; albumId: string; albumTitle: string; artistName: string; coverUrl?: string }
    >
  >([]);
  const activeEntity = entityStack[entityStack.length - 1] ?? null;
  const [isFullscreen, setIsFullscreen] = useState(
    () => typeof document !== 'undefined' && Boolean(document.fullscreenElement),
  );
  // Controls auto-hide on Now Playing after inactivity so it settles into pure full-bleed stage
  const [controlsVisible, setControlsVisible] = useState(true);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [queueOpen, setQueueOpen] = useState(false);
  const [screensaverActive, setScreensaverActive] = useState(false);
  const [performanceMode, setPerformanceMode] = useState<TvPerformanceMode>(
    initialTvLocalPrefs.performanceMode,
  );
  const [infiniteRadio, setInfiniteRadio] = useState<boolean>(initialTvLocalPrefs.infiniteRadio);
  const [screensaverMinutes, setScreensaverMinutes] = useState<ScreensaverMinutes>(
    initialTvLocalPrefs.screensaverMinutes,
  );
  const [resumeSnapshot, setResumeSnapshot] = useState<TvResumeSnapshot | null>(() =>
    loadTvResumeSnapshot(),
  );
  const [voiceListening, setVoiceListening] = useState(false);
  const [searchSuggestions, setSearchSuggestions] = useState<string[]>([]);
  const [sleepMinutes, setSleepMinutes] = useState<SleepTimerMinutes>(0);
  const [sleepEndMs, setSleepEndMs] = useState<number | null>(null);
  const [sleepRemainingMs, setSleepRemainingMs] = useState<number>(0);
  const [qrDismissed, setQrDismissed] = useState(false);
  const [forceQrOpen, setForceQrOpen] = useState(false);
  const [showLyricsOnStage, setShowLyricsOnStage] = useState(false);
  const [osd, setOsd] = useState<{ message: string; icon?: ReactNode } | null>(null);
  const [burnInOffset, setBurnInOffset] = useState({ x: 0, y: 0 });
  const [recentSearches, setRecentSearches] = useState<string[]>(initialTvLocalPrefs.recentSearches);
  const isLowPower = performanceMode === 'performance';

  const showOsd = useCallback((message: string, icon?: ReactNode) => {
    setOsd({ message, icon });
    if (osdTimerRef.current !== null) {
      window.clearTimeout(osdTimerRef.current);
    }
    osdTimerRef.current = window.setTimeout(() => {
      osdTimerRef.current = null;
      setOsd(null);
    }, 1500);
  }, []);

  useEffect(() => {
    registerTizenRemoteKeys();
    return () => {
      if (osdTimerRef.current !== null) window.clearTimeout(osdTimerRef.current);
      searchAbortRef.current?.abort();
    };
  }, []);

  // Reset QR dismissal once authenticated so signing out shows QR login again
  useEffect(() => {
    if (currentUser) {
      setQrDismissed(false);
      setForceQrOpen(false);
    }
  }, [currentUser]);

  const showQrGate = (!currentUser && authReady && !qrDismissed) || (!currentUser && forceQrOpen);
  const tvUpdate = useTvUpdateChecker(true);
  const [tvUpdateModalOpen, setTvUpdateModalOpen] = useState(false);
  const [tvUpdateDismissed, setTvUpdateDismissed] = useState(false);

  // Auto-open the TV update modal once when a newer release is found (never over the QR login screen)
  useEffect(() => {
    if (tvUpdate.hasUpdate && !tvUpdateDismissed && !showQrGate && !settingsOpen && !screensaverActive) {
      setTvUpdateModalOpen(true);
    }
  }, [tvUpdate.hasUpdate, tvUpdateDismissed, showQrGate, settingsOpen, screensaverActive]);

  const [backdropError, setBackdropError] = useState(false);
  const [backdropUseOriginal, setBackdropUseOriginal] = useState(false);
  const [videoClipId, setVideoClipId] = useState<string | null>(null);
  const [videoClipDurationSec, setVideoClipDurationSec] = useState<number>(0);
  const [autoClipOffsetSec, setAutoClipOffsetSec] = useState<number>(0);
  const [clipSyncSource, setClipSyncSource] = useState<'captions' | 'manual' | 'none'>('none');
  const [manualClipOffsets, setManualClipOffsets] = useState<Record<string, number>>(() => {
    try {
      const raw = localStorage.getItem('melodix_tv_clip_offsets_v1');
      if (!raw) return {};
      const parsed = JSON.parse(raw) as unknown;
      return parsed && typeof parsed === 'object' ? (parsed as Record<string, number>) : {};
    } catch {
      return {};
    }
  });
  const [videoClipEnabled, setVideoClipEnabled] = useState<boolean>(
    initialTvLocalPrefs.videoClipsEnabled,
  );
  const [clipFrameVisible, setClipFrameVisible] = useState(false);
  const videoIframeRef = useRef<HTMLIFrameElement | null>(null);
  const clipReadyTimerRef = useRef<number | null>(null);
  const clipPlayerStateRef = useRef<number>(-1);
  const clipHasPlayedRef = useRef(false);
  const clipLoadedRef = useRef(false);
  const clipCurrentTimeRef = useRef<number>(0);
  const clipDurationRef = useRef<number>(0);
  const lastClipSeekMsRef = useRef<number>(0);
  const clipSyncKeyRef = useRef<string>('');
  const clipIsPlayingRef = useRef(isPlaying);
  clipIsPlayingRef.current = isPlaying;

  const hasManualClipOffset = Boolean(videoClipId && Object.prototype.hasOwnProperty.call(manualClipOffsets, videoClipId));
  const effectiveClipOffsetSec = videoClipId && hasManualClipOffset
    ? manualClipOffsets[videoClipId]
    : autoClipOffsetSec;
  const clipOffsetRef = useRef(effectiveClipOffsetSec);
  clipOffsetRef.current = effectiveClipOffsetSec;

  const updateManualClipOffset = useCallback((videoId: string, nextOffset: number | null) => {
    setManualClipOffsets((prev) => {
      const copyMap = { ...prev };
      if (nextOffset === null) {
        delete copyMap[videoId];
      } else {
        copyMap[videoId] = Math.max(-60, Math.min(180, Math.round(nextOffset * 2) / 2));
      }
      try {
        localStorage.setItem('melodix_tv_clip_offsets_v1', JSON.stringify(copyMap));
      } catch {
        // Ignore storage quota errors
      }
      return copyMap;
    });
    setClipSyncSource(nextOffset === null ? 'none' : 'manual');
  }, []);

  useEffect(() => {
    saveTvLocalPrefs({
      videoClipsEnabled: videoClipEnabled,
      performanceMode,
      infiniteRadio,
      screensaverMinutes,
      recentSearches,
    });
  }, [videoClipEnabled, performanceMode, infiniteRadio, screensaverMinutes, recentSearches]);

  useEffect(() => {
    return () => {
      suggestAbortRef.current?.abort();
      if (screensaverTimerRef.current !== null) window.clearTimeout(screensaverTimerRef.current);
      speechRecRef.current?.stop?.();
    };
  }, []);

  const shouldMountClip = Boolean(
    tab === 'nowplaying' &&
      videoClipId &&
      videoClipEnabled &&
      !isLowPower,
  );
  const shouldShowClip = Boolean(shouldMountClip && isPlaying);
  const isClipActiveOnStage = Boolean(shouldShowClip && clipFrameVisible);

  const stageHdCoverUrl = useMemo(
    () => (backdropUseOriginal ? currentTrack?.coverUrl : upgradeTvCoverUrl(currentTrack?.coverUrl)),
    [backdropUseOriginal, currentTrack?.coverUrl],
  );

  // Reset HD cover fallback on track change
  useEffect(() => {
    setBackdropUseOriginal(false);
    setBackdropError(false);
  }, [currentTrack?.coverUrl]);

  // Lookup official music video clip when on TV Now Playing (cached on server, 0 Firestore usage)
  useEffect(() => {
    if (tab !== 'nowplaying' || !currentTrack?.title || !currentTrack?.artist) {
      return;
    }
    let cancelled = false;
    setVideoClipId(null);
    setVideoClipDurationSec(0);
    setAutoClipOffsetSec(0);
    setClipSyncSource('none');
    setClipFrameVisible(false);
    clipPlayerStateRef.current = -1;
    clipHasPlayedRef.current = false;
    clipLoadedRef.current = false;
    clipCurrentTimeRef.current = 0;
    clipDurationRef.current = 0;
    lastClipSeekMsRef.current = 0;
    clipSyncKeyRef.current = '';
    if (clipReadyTimerRef.current !== null) {
      window.clearTimeout(clipReadyTimerRef.current);
      clipReadyTimerRef.current = null;
    }
    const params = new URLSearchParams({
      title: currentTrack.title,
      artist: currentTrack.artist,
      durationSec: String(Math.round(currentTrack.durationSec || 0)),
    });
    fetch(`/api/music/video-clip?${params.toString()}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { found?: boolean; ytVideoId?: string | null; durationSec?: number } | null) => {
        if (cancelled) return;
        if (data?.found && data.ytVideoId) {
          setVideoClipId(data.ytVideoId);
          setVideoClipDurationSec(typeof data.durationSec === 'number' && data.durationSec > 0 ? data.durationSec : 0);
        }
      })
      .catch(() => {
        // Silent fallback to sharp HD cover art
      });
    return () => {
      cancelled = true;
    };
  }, [tab, currentTrack?.id, currentTrack?.title, currentTrack?.artist, currentTrack?.durationSec]);

  const sendClipCommand = useCallback((func: string, args: unknown[] = []) => {
    const iframeWin = videoIframeRef.current?.contentWindow;
    if (!iframeWin || !clipLoadedRef.current) return;
    try {
      iframeWin.postMessage(
        JSON.stringify({ event: 'command', func, args }),
        'https://www.youtube-nocookie.com',
      );
    } catch {
      // Ignore cross-origin postMessage hiccups
    }
  }, []);

  // Keep the clip aligned with the song timeline whenever audio time jumps or drifts
  const syncClipToAudio = useCallback(
    (force = false) => {
      if (!clipLoadedRef.current) return;
      const now = Date.now();
      if (!force && now - lastClipSeekMsRef.current < 4500) return;

      const audioSec = Math.max(0, getPlaybackTimeSec());
      const expectedSec = Math.max(0, audioSec + clipOffsetRef.current);
      const knownDur = clipDurationRef.current || videoClipDurationSec;
      if (knownDur > 10 && expectedSec >= knownDur - 2.5) {
        if (clipReadyTimerRef.current !== null) {
          window.clearTimeout(clipReadyTimerRef.current);
          clipReadyTimerRef.current = null;
        }
        setClipFrameVisible(false);
        return;
      }

      const drift = Math.abs(clipCurrentTimeRef.current - expectedSec);
      const threshold = force ? 2.0 : 4.0;
      if (drift > threshold) {
        lastClipSeekMsRef.current = now;
        clipCurrentTimeRef.current = expectedSec;
        if (clipReadyTimerRef.current !== null) {
          window.clearTimeout(clipReadyTimerRef.current);
          clipReadyTimerRef.current = null;
        }
        setClipFrameVisible(false);
        sendClipCommand('seekTo', [expectedSec, true]);
      }
    },
    [sendClipCommand, videoClipDurationSec],
  );

  // Pause/resume the SAME mounted iframe cleanly so pausing never restarts the video clip from 0:00
  useEffect(() => {
    if (!shouldMountClip) {
      if (clipReadyTimerRef.current !== null) {
        window.clearTimeout(clipReadyTimerRef.current);
        clipReadyTimerRef.current = null;
      }
      clipPlayerStateRef.current = -1;
      clipHasPlayedRef.current = false;
      clipLoadedRef.current = false;
      setClipFrameVisible(false);
      return;
    }

    if (!isPlaying) {
      if (clipReadyTimerRef.current !== null) {
        window.clearTimeout(clipReadyTimerRef.current);
        clipReadyTimerRef.current = null;
      }
      setClipFrameVisible(false);
      sendClipCommand('pauseVideo');
    } else {
      syncClipToAudio(true);
      sendClipCommand('playVideo');
    }
  }, [shouldMountClip, isPlaying, videoClipId, sendClipCommand, syncClipToAudio]);

  // Immediately re-seek clip when manual/auto offset updates
  useEffect(() => {
    if (!shouldMountClip || !clipLoadedRef.current) return;
    syncClipToAudio(true);
  }, [effectiveClipOffsetSec, shouldMountClip, syncClipToAudio]);

  // Listen strictly to YouTube iframe postMessage state so startup/buffering/loop/pause controls never appear
  useEffect(() => {
    if (!shouldMountClip || !videoClipId) return;

    const clearRevealTimer = () => {
      if (clipReadyTimerRef.current !== null) {
        window.clearTimeout(clipReadyTimerRef.current);
        clipReadyTimerRef.current = null;
      }
    };

    const disableCaptionsOnly = () => {
      const iframeWin = videoIframeRef.current?.contentWindow;
      if (!iframeWin) return;
      const cmds = [
        { event: 'command', func: 'unloadModule', args: ['captions'] },
        { event: 'command', func: 'unloadModule', args: ['cc'] },
        { event: 'command', func: 'setOption', args: ['captions', 'track', {}] },
        { event: 'command', func: 'setOption', args: ['cc', 'track', {}] },
      ];
      for (const cmd of cmds) {
        try {
          iframeWin.postMessage(JSON.stringify(cmd), 'https://www.youtube-nocookie.com');
        } catch {
          // Ignore cross-origin postMessage hiccups
        }
      }
    };

    const scheduleReveal = () => {
      if (!clipIsPlayingRef.current) return;
      if (clipReadyTimerRef.current !== null) return;
      // Wait long enough for YouTube's center play/pause/prev/next overlay & title card to fully fade out.
      // Never switch quality here, because setPlaybackQuality triggers a re-buffer flash.
      const delayMs = clipHasPlayedRef.current ? 2200 : 4500;
      clipReadyTimerRef.current = window.setTimeout(() => {
        clipReadyTimerRef.current = null;
        if (clipIsPlayingRef.current && clipPlayerStateRef.current === 1) {
          disableCaptionsOnly();
          clipHasPlayedRef.current = true;
          setClipFrameVisible(true);
        }
      }, delayMs);
    };

    const handleMessage = (event: MessageEvent) => {
      if (
        event.origin !== 'https://www.youtube-nocookie.com' &&
        event.origin !== 'https://www.youtube.com'
      ) {
        return;
      }
      const iframeWin = videoIframeRef.current?.contentWindow;
      if (!iframeWin || event.source !== iframeWin) return;

      let payload: {
        event?: string;
        info?: number | { playerState?: number; currentTime?: number; duration?: number };
      } | null = null;

      if (typeof event.data === 'string') {
        try {
          payload = JSON.parse(event.data);
        } catch {
          return;
        }
      } else if (event.data && typeof event.data === 'object') {
        payload = event.data as typeof payload;
      }
      if (!payload) return;

      if (payload.event === 'onError') {
        clearRevealTimer();
        setClipFrameVisible(false);
        return;
      }

      // Hide just before loop restart so YouTube never flashes controls at the loop seam
      if (
        payload.event === 'infoDelivery' &&
        payload.info &&
        typeof payload.info === 'object'
      ) {
        const { playerState, currentTime, duration } = payload.info;
        if (typeof duration === 'number' && duration > 10) {
          clipDurationRef.current = duration;
        }
        if (typeof currentTime === 'number' && Number.isFinite(currentTime)) {
          clipCurrentTimeRef.current = currentTime;
          const knownDur = clipDurationRef.current || videoClipDurationSec;
          if (knownDur > 10 && currentTime >= knownDur - 2.0) {
            clearRevealTimer();
            setClipFrameVisible(false);
            return;
          }
          if (clipIsPlayingRef.current) {
            const expectedSec = Math.max(0, getPlaybackTimeSec() + clipOffsetRef.current);
            if (knownDur <= 10 || expectedSec < knownDur - 2.5) {
              const drift = Math.abs(currentTime - expectedSec);
              if (drift > 4.0 && Date.now() - lastClipSeekMsRef.current >= 4500) {
                clearRevealTimer();
                setClipFrameVisible(false);
                syncClipToAudio(true);
                return;
              }
            }
          }
        }
        if (typeof playerState === 'number') {
          clipPlayerStateRef.current = playerState;
          if (playerState === 1 && clipIsPlayingRef.current) {
            scheduleReveal();
          } else {
            clearRevealTimer();
            setClipFrameVisible(false);
          }
        }
      } else if (payload.event === 'onStateChange' && typeof payload.info === 'number') {
        clipPlayerStateRef.current = payload.info;
        if (payload.info === 1 && clipIsPlayingRef.current) {
          scheduleReveal();
        } else {
          clearRevealTimer();
          setClipFrameVisible(false);
        }
      }
    };

    window.addEventListener('message', handleMessage);
    return () => {
      window.removeEventListener('message', handleMessage);
      clearRevealTimer();
    };
  }, [shouldMountClip, videoClipId, videoClipDurationSec, syncClipToAudio]);

  const [greetingHour, setGreetingHour] = useState(() => new Date().getHours());

  // Offline tracks snapshot for Biblioteca card
  const [offlineTracks, setOfflineTracks] = useState(() => getOfflineTracksList());
  useEffect(() => {
    const sync = () => setOfflineTracks(getOfflineTracksList());
    sync();
    return subscribeOfflineCache(sync);
  }, []);

  const localCovers = useMemo(() => loadAllLocalPlaylistCovers(), [playlists]);

  // Search state
  const [searchQuery, setSearchQuery] = useState('');
  const [searchLoading, setSearchLoading] = useState(false);
  const [searchResults, setSearchResults] = useState<Track[]>([]);
  const [searchArtist, setSearchArtist] = useState<ArtistSummary | null>(null);
  const [searchAttempted, setSearchAttempted] = useState(false);

  // Lyrics state
  const [lyricsPayload, setLyricsPayload] = useState<LyricsPayload | null>(() =>
    currentTrack ? getCachedLyrics(currentTrack.title, currentTrack.artist, currentTrack.album) : null,
  );
  const [lyricsLoading, setLyricsLoading] = useState(false);
  const [dominantRgb, setDominantRgb] = useState<AdaptiveRgb>(() => {
    if (!currentTrack?.coverUrl) return DEFAULT_LYRICS_RGB;
    return getCachedDominantColor(currentTrack.coverUrl) ?? DEFAULT_LYRICS_RGB;
  });

  const durationSec = Math.max(1, currentTrack?.durationSec || 1);
  const isFavorite = currentTrack ? favoriteIds.includes(currentTrack.id) : false;

  // Keep Smart TV screen awake while playing music (Screen Wake Lock API)
  useEffect(() => {
    if (!isPlaying || typeof navigator === 'undefined') return;
    const nav = navigator as Navigator & {
      wakeLock?: { request: (type: 'screen') => Promise<{ release: () => Promise<void> }> };
    };
    if (!nav.wakeLock?.request) return;
    let sentinel: { release: () => Promise<void> } | null = null;
    let cancelled = false;
    const requestLock = () => {
      if (cancelled || document.visibilityState !== 'visible') return;
      void nav.wakeLock
        ?.request('screen')
        .then((s) => {
          if (cancelled) {
            void s.release().catch(() => {});
          } else {
            sentinel = s;
          }
        })
        .catch(() => {});
    };
    requestLock();
    const onVis = () => {
      if (document.visibilityState === 'visible') requestLock();
    };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', onVis);
      if (sentinel) void sentinel.release().catch(() => {});
    };
  }, [isPlaying]);

  useEffect(() => {
    setBackdropError(false);
  }, [currentTrack?.coverUrl]);

  // Update greeting hour only once every 5 minutes (clock itself lives inside isolated TvHeaderClock)
  useEffect(() => {
    const id = window.setInterval(() => {
      const h = new Date().getHours();
      setGreetingHour((prev) => (prev === h ? prev : h));
    }, 300_000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    const onFsChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  const toggleFullscreen = useCallback(() => {
    if (document.fullscreenElement) {
      void document.exitFullscreen().catch(() => {});
    } else {
      void document.documentElement.requestFullscreen?.().catch(() => {});
    }
  }, []);

  // Adaptive dominant color
  useEffect(() => {
    const url = currentTrack?.coverUrl;
    if (!url) {
      setDominantRgb(DEFAULT_LYRICS_RGB);
      return;
    }
    const cached = getCachedDominantColor(url);
    if (cached) {
      setDominantRgb(cached);
      return;
    }
    let cancelled = false;
    void extractDominantColor(url).then((rgb) => {
      if (!cancelled) setDominantRgb(rgb);
    });
    return () => {
      cancelled = true;
    };
  }, [currentTrack?.coverUrl]);

  // Sleep timer countdown & automatic pause when expired
  const isPlayingRef = useRef(isPlaying);
  isPlayingRef.current = isPlaying;
  const onTogglePlayRef = useRef(onTogglePlay);
  onTogglePlayRef.current = onTogglePlay;

  const setSleepTimer = useCallback(
    (mins: SleepTimerMinutes) => {
      setSleepMinutes(mins);
      if (mins === 0) {
        setSleepEndMs(null);
        setSleepRemainingMs(0);
        return;
      }
      const end = Date.now() + mins * 60_000;
      setSleepEndMs(end);
      setSleepRemainingMs(mins * 60_000);
      showOsd(`${copy.sleepSet} · ${mins} min`, <Moon className="h-5 w-5" aria-hidden="true" />);
    },
    [copy.sleepSet, showOsd],
  );

  useEffect(() => {
    if (!sleepEndMs) return;
    const tick = () => {
      const rem = sleepEndMs - Date.now();
      if (rem <= 0) {
        setSleepEndMs(null);
        setSleepMinutes(0);
        setSleepRemainingMs(0);
        if (isPlayingRef.current) onTogglePlayRef.current();
        showOsd(copy.sleepExpired, <Moon className="h-5 w-5" aria-hidden="true" />);
        return;
      }
      setSleepRemainingMs(rem);
    };
    tick();
    const id = window.setInterval(tick, 10_000);
    return () => window.clearInterval(id);
  }, [sleepEndMs, copy.sleepExpired, showOsd]);

  // Fetch synced lyrics lazily: read cache immediately, only hit network when lyrics stage is visible
  useEffect(() => {
    if (!currentTrack) {
      setLyricsPayload(null);
      setLyricsLoading(false);
      return;
    }
    const cached = getCachedLyrics(currentTrack.title, currentTrack.artist, currentTrack.album);
    if (cached) {
      setLyricsPayload(cached);
      setLyricsLoading(false);
      return;
    }
    setLyricsPayload(null);
    const needLyricsForClipSync = Boolean(videoClipId && videoClipEnabled && !isLowPower);
    if (tab !== 'nowplaying' || (!showLyricsOnStage && !needLyricsForClipSync)) {
      setLyricsLoading(false);
      return;
    }
    setLyricsLoading(true);
    let cancelled = false;
    void fetchLyricsCached(
      currentTrack.title,
      currentTrack.artist,
      currentTrack.album,
      currentTrack.durationSec,
    )
      .then((res) => {
        if (!cancelled) {
          setLyricsPayload(res);
          setLyricsLoading(false);
        }
      })
      .catch(() => {
        if (!cancelled) setLyricsLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [
    tab,
    showLyricsOnStage,
    videoClipId,
    videoClipEnabled,
    isLowPower,
    currentTrack?.id,
    currentTrack?.title,
    currentTrack?.artist,
    currentTrack?.album,
    currentTrack?.durationSec,
  ]);

  const parsedLines = useMemo(() => {
    if (!lyricsPayload?.syncedLyrics) return [];
    return parseLrc(lyricsPayload.syncedLyrics);
  }, [lyricsPayload?.syncedLyrics]);

  // Automatically align the music video clip against the song's synced lyrics via YouTube captions
  useEffect(() => {
    if (!videoClipId || !videoClipEnabled || isLowPower || parsedLines.length < 3) {
      return;
    }
    if (hasManualClipOffset) {
      setClipSyncSource('manual');
      return;
    }
    const syncKey = `${videoClipId}::${parsedLines.length}`;
    if (clipSyncKeyRef.current === syncKey) return;
    clipSyncKeyRef.current = syncKey;

    let cancelled = false;
    fetch('/api/music/video-clip-sync', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ytVideoId: videoClipId,
        lyrics: parsedLines.slice(0, 140).map((line) => ({
          timeSec: line.timeSec,
          text: line.text,
        })),
      }),
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { matched?: boolean; offsetSec?: number; source?: 'captions' | 'none' } | null) => {
        if (cancelled || !data) return;
        if (data.matched && typeof data.offsetSec === 'number' && Number.isFinite(data.offsetSec)) {
          setAutoClipOffsetSec(data.offsetSec);
          setClipSyncSource('captions');
        }
      })
      .catch(() => {
        // Silent fallback to 0s offset
      });

    return () => {
      cancelled = true;
    };
  }, [videoClipId, videoClipEnabled, isLowPower, parsedLines, hasManualClipOffset]);

  const plainLines = useMemo(() => {
    if (!lyricsPayload?.plainLyrics || parsedLines.length > 0) return [];
    return lyricsPayload.plainLyrics
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean);
  }, [lyricsPayload?.plainLyrics, parsedLines.length]);

  const [globalLyricOffsetSec, setGlobalLyricOffsetSec] = useState<number>(() =>
    currentTrack ? getCachedGlobalLyricOffset(currentTrack.title, currentTrack.artist) ?? 0 : 0,
  );

  useEffect(() => {
    if (!currentTrack?.title || !currentTrack?.artist) {
      setGlobalLyricOffsetSec(0);
      return;
    }
    const cached = getCachedGlobalLyricOffset(currentTrack.title, currentTrack.artist);
    setGlobalLyricOffsetSec(cached ?? 0);
    if (tab !== 'nowplaying' || !showLyricsOnStage) return;
    let cancelled = false;
    void fetchGlobalLyricOffset(currentTrack.title, currentTrack.artist).then((val) => {
      if (!cancelled) setGlobalLyricOffsetSec(val);
    });
    return () => {
      cancelled = true;
    };
  }, [tab, showLyricsOnStage, currentTrack?.id, currentTrack?.title, currentTrack?.artist]);

  const saveRecentSearch = useCallback((term: string) => {
    const clean = term.trim();
    if (clean.length < 2) return;
    setRecentSearches((prev) => {
      const lower = clean.toLowerCase();
      return [clean, ...prev.filter((item) => item.toLowerCase() !== lower)].slice(0, 6);
    });
  }, []);

  // Real search against /api/music/search with AbortController so stale responses never win
  const runSearch = useCallback(
    async (raw: string, persistHistory = false) => {
      const q = raw.trim();
      searchAbortRef.current?.abort();
      if (!q) {
        setSearchResults([]);
        setSearchArtist(null);
        setSearchAttempted(false);
        setSearchLoading(false);
        return;
      }
      if (persistHistory) saveRecentSearch(q);
      const controller = new AbortController();
      searchAbortRef.current = controller;
      setSearchLoading(true);
      setSearchAttempted(true);
      try {
        const params = new URLSearchParams({ q, source: 'all' });
        const res = await fetch(`/api/music/search?${params.toString()}`, {
          signal: controller.signal,
        });
        if (!res.ok) throw new Error('search failed');
        const data = (await res.json()) as {
          artist?: ArtistSummary | null;
          tracks?: Track[];
        };
        if (controller.signal.aborted) return;
        setSearchArtist(data.artist ?? null);
        setSearchResults(Array.isArray(data.tracks) ? data.tracks : []);
        if (persistHistory && Array.isArray(data.tracks) && data.tracks.length > 0) {
          saveRecentSearch(q);
        }
      } catch {
        if (controller.signal.aborted) return;
        setSearchResults([]);
        setSearchArtist(null);
      } finally {
        if (!controller.signal.aborted) setSearchLoading(false);
      }
    },
    [saveRecentSearch],
  );

  useEffect(() => {
    if (tab !== 'search') return;
    const q = searchQuery.trim();
    if (!q) {
      searchAbortRef.current?.abort();
      setSearchResults([]);
      setSearchArtist(null);
      setSearchAttempted(false);
      return;
    }
    const timer = window.setTimeout(() => {
      void runSearch(q, false);
    }, 360);
    return () => window.clearTimeout(timer);
  }, [searchQuery, tab, runSearch]);

  // Auto-hide controls on Now Playing after 4.5s of no movement while playing
  const wakeControls = useCallback(() => {
    setControlsVisible(true);
    if (idleTimerRef.current !== null) {
      window.clearTimeout(idleTimerRef.current);
      idleTimerRef.current = null;
    }
    if (tab === 'nowplaying' && currentTrack && isPlaying && !settingsOpen && !queueOpen) {
      idleTimerRef.current = window.setTimeout(() => {
        setControlsVisible(false);
      }, 4500);
    }
  }, [tab, currentTrack, isPlaying, settingsOpen, queueOpen]);

  useEffect(() => {
    if (tab !== 'nowplaying' || !currentTrack || !isPlaying || settingsOpen || queueOpen) {
      setControlsVisible(true);
      if (idleTimerRef.current !== null) {
        window.clearTimeout(idleTimerRef.current);
        idleTimerRef.current = null;
      }
      return;
    }
    wakeControls();
    return () => {
      if (idleTimerRef.current !== null) {
        window.clearTimeout(idleTimerRef.current);
        idleTimerRef.current = null;
      }
    };
  }, [tab, currentTrack, isPlaying, settingsOpen, queueOpen, wakeControls]);

  // Library collections
  const trackMap = useMemo(() => new Map(allTracks.map((t) => [t.id, t])), [allTracks]);

  const favoriteTracks = useMemo(
    () => favoriteIds.map((id) => trackMap.get(id)).filter((t): t is Track => Boolean(t)),
    [favoriteIds, trackMap],
  );

  const offlineTrackItems = useMemo(
    () => offlineTracks.map((m) => m.track).filter((t): t is Track => Boolean(t)),
    [offlineTracks],
  );

  const offlineTotalBytes = useMemo(
    () =>
      offlineTracks.reduce(
        (sum, item) => sum + (item.audioSizeBytes || 0) + (item.coverSizeBytes || 0),
        0,
      ),
    [offlineTracks],
  );

  const discoverTracks = useMemo(() => {
    const raw = [...(feed?.charts ?? []), ...(feed?.moreForYou ?? []), ...(feed?.mixes ?? [])];
    const seen = new Set<string>();
    const out: Track[] = [];
    for (const tr of raw) {
      if (seen.has(tr.id)) continue;
      seen.add(tr.id);
      out.push(tr);
      if (out.length >= 12) break;
    }
    return out;
  }, [feed]);

  const activeCollection = useMemo(() => {
    if (!openCollectionId) return null;
    if (openCollectionId === 'favorites') {
      return {
        id: 'favorites',
        title: copy.favorites,
        subtitle: `${copy.albumLabel} · ${favoriteTracks.length} ${copy.songs}`,
        tracks: favoriteTracks,
        kind: 'favorites' as const,
        mosaic: [] as string[],
      };
    }
    if (openCollectionId === 'offline') {
      return {
        id: 'offline',
        title: copy.offline,
        subtitle: `${offlineTrackItems.length} ${copy.songs} · ${formatBytes(offlineTotalBytes)}`,
        tracks: offlineTrackItems,
        kind: 'offline' as const,
        mosaic: [] as string[],
      };
    }
    if (openCollectionId === 'recent') {
      const rec = allTracks.slice(0, 40);
      return {
        id: 'recent',
        title: copy.recent,
        subtitle: `${copy.albumLabel} · ${rec.length} ${copy.songs}`,
        tracks: rec,
        kind: 'recent' as const,
        mosaic: [] as string[],
      };
    }
    const pl = playlists.find((p) => p.id === openCollectionId);
    if (!pl) return null;
    const tracks = pl.trackIds.map((id) => trackMap.get(id)).filter((t): t is Track => Boolean(t));
    const { mosaic } = getPlaylistMosaicCovers(pl, tracks, localCovers);
    return {
      id: pl.id,
      title: pl.name,
      subtitle: `${copy.playlistLabel} · ${tracks.length} ${copy.songs}`,
      tracks,
      kind: 'playlist' as const,
      mosaic,
    };
  }, [
    openCollectionId,
    favoriteTracks,
    offlineTrackItems,
    offlineTotalBytes,
    allTracks,
    playlists,
    trackMap,
    localCovers,
    copy,
  ]);

  const heroTrack = currentTrack ?? feed?.featured ?? feed?.moreForYou?.[0] ?? allTracks[0] ?? null;

  // Live queue derivations for Spotify-style Up Next drawer & peek chip
  const effectiveQueue = useMemo(() => {
    if (queue.length > 0) return queue;
    if (feed?.moreForYou && feed.moreForYou.length > 0) return feed.moreForYou;
    return allTracks;
  }, [queue, feed?.moreForYou, allTracks]);

  const upcomingQueueTracks = useMemo(() => {
    if (effectiveQueue.length === 0) return [];
    if (!currentTrack) return effectiveQueue.slice(0, 40);
    const idx = effectiveQueue.findIndex((t) => t.id === currentTrack.id);
    if (idx >= 0) {
      return effectiveQueue.slice(idx + 1, idx + 41);
    }
    return effectiveQueue.filter((t) => t.id !== currentTrack.id).slice(0, 40);
  }, [effectiveQueue, currentTrack]);

  const nextUpTrack = upcomingQueueTracks[0] ?? null;

  const greetingText = useMemo(() => {
    if (greetingHour >= 5 && greetingHour < 12) return copy.greetingMorning;
    if (greetingHour >= 12 && greetingHour < 20) return copy.greetingAfternoon;
    return copy.greetingEvening;
  }, [greetingHour, copy.greetingMorning, copy.greetingAfternoon, copy.greetingEvening]);

  const quickAccessItems = useMemo(() => {
    const items: Array<{
      id: string;
      title: string;
      subtitle: string;
      kind: 'favorites' | 'offline' | 'recent' | 'playlist';
      coverUrl?: string;
      mosaic?: string[];
      isActive?: boolean;
    }> = [
      {
        id: 'favorites',
        title: copy.favorites,
        subtitle: `${favoriteTracks.length} ${copy.songs}`,
        kind: 'favorites',
      },
      {
        id: 'offline',
        title: copy.offline,
        subtitle: `${offlineTrackItems.length} ${copy.songs}`,
        kind: 'offline',
      },
      {
        id: 'recent',
        title: copy.recent,
        subtitle: `${Math.min(40, allTracks.length)} ${copy.songs}`,
        kind: 'recent',
      },
    ];
    for (const pl of playlists.slice(0, 3)) {
      const plTracks = pl.trackIds
        .map((id) => trackMap.get(id))
        .filter((t): t is Track => Boolean(t));
      const { mosaic } = getPlaylistMosaicCovers(pl, plTracks, localCovers);
      items.push({
        id: pl.id,
        title: pl.name,
        subtitle: `${plTracks.length} ${copy.songs}`,
        kind: 'playlist',
        mosaic,
        isActive: Boolean(currentTrack && pl.trackIds.includes(currentTrack.id)),
      });
    }
    return items;
  }, [
    copy.favorites,
    copy.offline,
    copy.recent,
    copy.songs,
    favoriteTracks.length,
    offlineTrackItems.length,
    allTracks.length,
    playlists,
    trackMap,
    localCovers,
    currentTrack,
  ]);

  const openNowPlayingStage = useCallback(() => {
    if (tab !== 'nowplaying') {
      lastTabBeforeStageRef.current = tab;
      lastFocusByTabRef.current[tab] = (document.activeElement as HTMLElement | null) ?? null;
    }
    setTab('nowplaying');
  }, [tab]);

  const leaveNowPlayingStage = useCallback(() => {
    setTab(lastTabBeforeStageRef.current || 'home');
  }, []);

  const switchTvTab = useCallback(
    (nextTab: TvTab) => {
      if (tab !== nextTab && tab !== 'nowplaying') {
        lastFocusByTabRef.current[tab] = (document.activeElement as HTMLElement | null) ?? null;
      }
      if (nextTab === 'library') setOpenCollectionId(null);
      setEntityStack([]);
      setTab(nextTab);
    },
    [tab],
  );

  // Subtle OLED burn-in protection: gently shift idle corner badge every 45s (GPU transform only)
  const isStageIdle =
    tab === 'nowplaying' && Boolean(currentTrack) && !controlsVisible && !settingsOpen && !queueOpen;

  useEffect(() => {
    if (!isStageIdle || preferences.reducedMotion || isLowPower) {
      setBurnInOffset((prev) => (prev.x === 0 && prev.y === 0 ? prev : { x: 0, y: 0 }));
      return;
    }
    const points = [
      { x: 0, y: 0 },
      { x: 4, y: -2 },
      { x: 2, y: -5 },
      { x: -2, y: -3 },
      { x: 3, y: 0 },
    ];
    let step = 0;
    const id = window.setInterval(() => {
      step = (step + 1) % points.length;
      setBurnInOffset(points[step]);
    }, 60_000);
    return () => window.clearInterval(id);
  }, [isStageIdle, preferences.reducedMotion, isLowPower]);

  // Persist "Continue where you left off" snapshot quietly (avoid re-rendering TV root every 15s while playing!)
  useEffect(() => {
    if (!currentTrack) return;
    const persist = (updateState: boolean) => {
      const snap: TvResumeSnapshot = {
        track: currentTrack,
        positionSec: Math.floor(getPlaybackTimeSec()),
        savedAtMs: Date.now(),
        queue: effectiveQueue.slice(0, 30),
        collectionTitle: activeCollection?.title,
      };
      saveTvResumeSnapshot(snap);
      if (updateState) setResumeSnapshot(snap);
    };
    persist(!isPlaying);
    if (!isPlaying) return;
    const id = window.setInterval(() => persist(false), 30_000);
    return () => window.clearInterval(id);
  }, [currentTrack?.id, isPlaying, effectiveQueue, activeCollection?.title]);

  // Infinite Radio auto-extend when 2 or fewer upcoming tracks remain (resets when queue grows back)
  useEffect(() => {
    if (upcomingQueueTracks.length > 3) {
      radioAutoSeedRef.current = null;
      return;
    }
    if (!infiniteRadio || !currentTrack || currentTrack.sourceType !== 'stream' || !onStartRadio) return;
    if (upcomingQueueTracks.length <= 2 && radioAutoSeedRef.current !== currentTrack.id) {
      radioAutoSeedRef.current = currentTrack.id;
      onStartRadio(currentTrack);
    }
  }, [infiniteRadio, currentTrack?.id, upcomingQueueTracks.length, onStartRadio]);

  // Live smart search suggestions (debounced /api/music/suggest)
  useEffect(() => {
    if (tab !== 'search') return;
    const q = searchQuery.trim();
    suggestAbortRef.current?.abort();
    if (q.length < 2) {
      setSearchSuggestions([]);
      return;
    }
    const ctrl = new AbortController();
    suggestAbortRef.current = ctrl;
    const timer = window.setTimeout(() => {
      fetch(`/api/music/suggest?q=${encodeURIComponent(q)}`, { signal: ctrl.signal })
        .then((res) => (res.ok ? res.json() : null))
        .then((data: { queries?: string[] } | null) => {
          if (!ctrl.signal.aborted && Array.isArray(data?.queries)) {
            setSearchSuggestions(data.queries.slice(0, 5));
          }
        })
        .catch(() => {
          // ignore abort/offline
        });
    }, 220);
    return () => {
      window.clearTimeout(timer);
      ctrl.abort();
    };
  }, [searchQuery, tab]);

  const startVoiceSearch = useCallback(() => {
    if (voiceListening) {
      speechRecRef.current?.stop?.();
      setVoiceListening(false);
      return;
    }
    const win = window as unknown as {
      SpeechRecognition?: new () => {
        lang: string;
        interimResults: boolean;
        maxAlternatives: number;
        onresult: ((ev: { results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal?: boolean }> }) => void) | null;
        onerror: (() => void) | null;
        onend: (() => void) | null;
        start: () => void;
        stop: () => void;
      };
      webkitSpeechRecognition?: new () => {
        lang: string;
        interimResults: boolean;
        maxAlternatives: number;
        onresult: ((ev: { results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal?: boolean }> }) => void) | null;
        onerror: (() => void) | null;
        onend: (() => void) | null;
        start: () => void;
        stop: () => void;
      };
    };
    const Rec = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!Rec) {
      showOsd(copy.voiceUnsupported, <MicOff className="h-5 w-5" aria-hidden="true" />);
      return;
    }
    try {
      const rec = new Rec();
      rec.lang = preferences.language === 'en' ? 'en-US' : 'es-ES';
      rec.interimResults = true;
      rec.maxAlternatives = 1;
      speechRecRef.current = rec;
      setVoiceListening(true);
      showOsd(copy.voiceListening, <Mic className="h-5 w-5" aria-hidden="true" />);
      rec.onresult = (ev) => {
        const lastIdx = (ev.results?.length ?? 1) - 1;
        const resultItem = ev.results?.[lastIdx];
        const raw = resultItem?.[0]?.transcript?.trim() || '';
        if (!raw) return;
        const playMatch = /^(?:pon|reproduce|play|escucha)\s+(.+)$/i.exec(raw);
        const query = playMatch ? playMatch[1].trim() : raw;
        setSearchQuery(query);
        if (resultItem?.isFinal === false) return;
        void runSearch(query, true).then(() => {
          if (playMatch) {
            fetch(`/api/music/search?q=${encodeURIComponent(query)}&source=all`)
              .then((r) => (r.ok ? r.json() : null))
              .then((data: { tracks?: Track[] } | null) => {
                if (data?.tracks && data.tracks.length > 0) {
                  handlePlayFromTv(data.tracks[0], data.tracks, false);
                }
              })
              .catch(() => {});
          }
        });
      };
      rec.onerror = () => setVoiceListening(false);
      rec.onend = () => setVoiceListening(false);
      rec.start();
    } catch {
      setVoiceListening(false);
      showOsd(copy.voiceUnsupported, <MicOff className="h-5 w-5" aria-hidden="true" />);
    }
  }, [voiceListening, preferences.language, copy.voiceUnsupported, copy.voiceListening, showOsd, runSearch]);

  const handleOpenArtistView = useCallback((artistName: string, artistId?: string) => {
    setEntityStack((prev) => [...prev, { kind: 'artist', artistName, artistId }]);
    setTab('home');
  }, []);

  const handleOpenAlbumView = useCallback((album: ArtistAlbum, artistName: string) => {
    setEntityStack((prev) => [
      ...prev,
      {
        kind: 'album',
        albumId: album.browseId,
        albumTitle: album.title,
        artistName,
        coverUrl: album.coverUrl,
      },
    ]);
  }, []);

  const handleAddQueueWithOsd = useCallback(
    (track: Track) => {
      onAddToQueue?.(track);
      showOsd(copy.addedQueue, <ListPlus className="h-5 w-5" aria-hidden="true" />);
    },
    [onAddToQueue, copy.addedQueue, showOsd],
  );

  const handlePlayNextWithOsd = useCallback(
    (track: Track) => {
      onPlayNext?.(track);
      showOsd(copy.queuedNext, <ArrowUpToLine className="h-5 w-5" aria-hidden="true" />);
    },
    [onPlayNext, copy.queuedNext, showOsd],
  );

  // OLED Ambient Screensaver auto-activation timer (triggers when paused or idle in background, not mid-clip)
  const resetScreensaverTimer = useCallback(() => {
    if (screensaverTimerRef.current !== null) {
      window.clearTimeout(screensaverTimerRef.current);
      screensaverTimerRef.current = null;
    }
    const activelyWatchingStage = tab === 'nowplaying' && isPlaying && (shouldShowClip || showLyricsOnStage);
    if (
      screensaverMinutes <= 0 ||
      activelyWatchingStage ||
      settingsOpen ||
      queueOpen ||
      showQrGate ||
      screensaverActive
    ) {
      return;
    }
    screensaverTimerRef.current = window.setTimeout(() => {
      setScreensaverActive(true);
    }, screensaverMinutes * 60_000);
  }, [
    screensaverMinutes,
    tab,
    isPlaying,
    shouldShowClip,
    showLyricsOnStage,
    settingsOpen,
    queueOpen,
    showQrGate,
    screensaverActive,
  ]);

  useEffect(() => {
    resetScreensaverTimer();
    return () => {
      if (screensaverTimerRef.current !== null) window.clearTimeout(screensaverTimerRef.current);
    };
  }, [resetScreensaverTimer]);

  // Modal focus trap: focus first control when opening TV Settings and restore focus when closing
  useEffect(() => {
    if (settingsOpen) {
      const timer = window.setTimeout(() => {
        settingsDialogRef.current?.querySelector<HTMLElement>('[data-tv-focusable="true"]')?.focus();
      }, 40);
      return () => window.clearTimeout(timer);
    }
    if (!showQrGate && !queueOpen) {
      const prevBtn = settingsButtonRef.current;
      if (prevBtn && prevBtn.offsetParent !== null) {
        const active = document.activeElement as HTMLElement | null;
        if (!active || !rootRef.current?.contains(active)) {
          prevBtn.focus();
        }
      }
    }
  }, [settingsOpen, showQrGate, queueOpen]);

  // Focus trap for Up Next queue drawer
  useEffect(() => {
    if (queueOpen) {
      const timer = window.setTimeout(() => {
        queueDrawerRef.current?.querySelector<HTMLElement>('[data-tv-focusable="true"]')?.focus();
      }, 40);
      return () => window.clearTimeout(timer);
    }
    if (tab === 'nowplaying' && !settingsOpen && !showQrGate) {
      const qBtn = queueButtonRef.current;
      if (qBtn && qBtn.offsetParent !== null) {
        const active = document.activeElement as HTMLElement | null;
        if (!active || !rootRef.current?.contains(active)) {
          qBtn.focus();
        }
      }
    }
  }, [queueOpen, tab, settingsOpen, showQrGate]);

  // Focus memory & cold-start focus when switching tabs / returning from playlists / feed loaded
  useEffect(() => {
    const root = rootRef.current;
    if (!root || showQrGate || settingsOpen || queueOpen || (tab === 'nowplaying' && !controlsVisible)) return;
    const timer = window.setTimeout(() => {
      if (tab === 'library' && !openCollectionId && lastFocusedCollectionIdRef.current) {
        const savedCard = root.querySelector<HTMLElement>(
          `[data-tv-collection-id="${CSS.escape(lastFocusedCollectionIdRef.current)}"]`,
        );
        if (savedCard) {
          savedCard.focus();
          return;
        }
      }
      const savedTabEl = lastFocusByTabRef.current[tab];
      if (savedTabEl && root.contains(savedTabEl) && savedTabEl.offsetParent !== null && !openCollectionId) {
        savedTabEl.focus();
        return;
      }
      const target =
        root.querySelector<HTMLElement>(`[data-tv-initial="${tab}"]`) ??
        root.querySelector<HTMLElement>(`[data-tv-tab="${tab}"]`);
      if (target) {
        const active = document.activeElement as HTMLElement | null;
        if (!active || !root.contains(active) || active === document.body) {
          target.focus();
        } else if (tab === 'nowplaying' || openCollectionId) {
          target.focus();
        }
      }
    }, 60);
    return () => window.clearTimeout(timer);
  }, [tab, openCollectionId, showQrGate, settingsOpen, Boolean(heroTrack)]);

  // Global D-pad & Smart TV remote handler (Web, Android TV, Samsung Tizen, LG webOS)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const activeScope =
        settingsOpen && settingsDialogRef.current
          ? settingsDialogRef.current
          : queueOpen && queueDrawerRef.current
            ? queueDrawerRef.current
            : rootRef.current;

      if (screensaverActive) {
        e.preventDefault();
        setScreensaverActive(false);
        resetScreensaverTimer();
        return;
      }

      if (showQrGate) {
        if (
          e.key === 'ArrowUp' ||
          e.key === 'ArrowDown' ||
          e.key === 'ArrowLeft' ||
          e.key === 'ArrowRight'
        ) {
          const target = e.target as HTMLElement | null;
          const isInput =
            target &&
            (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable);
          if (isInput && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) return;
          const root = rootRef.current;
          if (!root) return;
          const active = (document.activeElement as HTMLElement | null) ?? null;
          if (active && root.contains(active)) {
            const next = findNextSpatialElement(root, active, e.key);
            if (next) {
              e.preventDefault();
              next.focus();
            }
          }
        }
        return;
      }

      const target = e.target as HTMLElement | null;
      const isTextInput = Boolean(
        target &&
          (target.tagName === 'TEXTAREA' ||
            target.isContentEditable ||
            (target.tagName === 'INPUT' && (target as HTMLInputElement).type !== 'range')),
      );
      const isRangeInput = Boolean(
        target && target.tagName === 'INPUT' && (target as HTMLInputElement).type === 'range',
      );

      // Hardware media playback keys work everywhere (even when Now Playing controls are dimmed)
      if (isTvPlayPauseKey(e) || (!isTextInput && e.code === 'Space')) {
        e.preventDefault();
        onTogglePlay();
        showOsd(
          isPlaying ? copy.pause : copy.play,
          isPlaying ? <Pause className="h-5 w-5 fill-current" aria-hidden="true" /> : <Play className="h-5 w-5 fill-current" aria-hidden="true" />,
        );
        wakeControls();
        return;
      }
      if (isTvPlayKey(e)) {
        e.preventDefault();
        if (!isPlaying) onTogglePlay();
        showOsd(copy.play, <Play className="h-5 w-5 fill-current" aria-hidden="true" />);
        wakeControls();
        return;
      }
      if (isTvPauseKey(e)) {
        e.preventDefault();
        if (isPlaying) onTogglePlay();
        showOsd(copy.pause, <Pause className="h-5 w-5 fill-current" aria-hidden="true" />);
        wakeControls();
        return;
      }
      if (isTvNextKey(e)) {
        e.preventDefault();
        onNext();
        showOsd(preferences.language === 'en' ? 'Next track' : 'Siguiente canción', <SkipForward className="h-5 w-5 fill-current" aria-hidden="true" />);
        wakeControls();
        return;
      }
      if (isTvPrevKey(e)) {
        e.preventDefault();
        onPrev();
        showOsd(preferences.language === 'en' ? 'Previous track' : 'Canción anterior', <SkipBack className="h-5 w-5 fill-current" aria-hidden="true" />);
        wakeControls();
        return;
      }
      if (isTvFastForwardKey(e) && currentTrack) {
        e.preventDefault();
        onSeek(getCurrentSeekTarget(10, durationSec));
        showOsd('+10s', <RotateCw className="h-5 w-5" aria-hidden="true" />);
        wakeControls();
        return;
      }
      if (isTvRewindKey(e) && currentTrack) {
        e.preventDefault();
        onSeek(getCurrentSeekTarget(-10, durationSec));
        showOsd('-10s', <RotateCcw className="h-5 w-5" aria-hidden="true" />);
        wakeControls();
        return;
      }

      // On quiet Now Playing stage, any directional/confirm key gently wakes controls first
      if (tab === 'nowplaying' && !controlsVisible && currentTrack && !settingsOpen && !queueOpen) {
        if (e.key.toLowerCase() === 'l') {
          e.preventDefault();
          setShowLyricsOnStage((prev) => !prev);
          wakeControls();
          return;
        }
        if (e.key.toLowerCase() === 'q') {
          e.preventDefault();
          setQueueOpen(true);
          wakeControls();
          return;
        }
        e.preventDefault();
        wakeControls();
        return;
      }

      wakeControls();

      if (!isTextInput && e.key.toLowerCase() === 'f') {
        e.preventDefault();
        toggleFullscreen();
        return;
      }
      if (!isTextInput && e.key.toLowerCase() === 'l' && tab === 'nowplaying') {
        e.preventDefault();
        setShowLyricsOnStage((prev) => !prev);
        return;
      }
      if (!isTextInput && e.key.toLowerCase() === 'q' && tab === 'nowplaying' && currentTrack && !settingsOpen) {
        e.preventDefault();
        setQueueOpen((prev) => !prev);
        return;
      }
      if (!isTextInput && e.key.toLowerCase() === 'm') {
        e.preventDefault();
        onToggleMute();
        showOsd(
          muted ? (preferences.language === 'en' ? 'Unmuted' : 'Sonido activado') : (preferences.language === 'en' ? 'Muted' : 'Silenciado'),
          muted ? <Volume2 className="h-5 w-5" aria-hidden="true" /> : <VolumeX className="h-5 w-5" aria-hidden="true" />,
        );
        return;
      }

      if (isTvBackKey(e, isTextInput)) {
        e.preventDefault();
        if (settingsOpen) {
          setSettingsOpen(false);
        } else if (queueOpen) {
          setQueueOpen(false);
        } else if (entityStack.length > 0 && tab !== 'nowplaying') {
          setEntityStack((prev) => prev.slice(0, -1));
        } else if (tab === 'nowplaying' && showLyricsOnStage) {
          setShowLyricsOnStage(false);
        } else if (tab === 'nowplaying') {
          leaveNowPlayingStage();
        } else if (tab === 'library' && openCollectionId) {
          setOpenCollectionId(null);
        } else if (tab === 'search' || tab === 'library') {
          switchTvTab('home');
        } else if (canExitTvMode) {
          onExitTvMode();
        }
        return;
      }

      resetScreensaverTimer();

      if (
        e.key === 'ArrowUp' ||
        e.key === 'ArrowDown' ||
        e.key === 'ArrowLeft' ||
        e.key === 'ArrowRight'
      ) {
        // Keep native Left/Right behavior inside text inputs and range sliders (seek / volume)
        if ((isTextInput || isRangeInput) && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
          return;
        }
        if (!activeScope) return;
        const active = (document.activeElement as HTMLElement | null) ?? null;
        if (!active || !activeScope.contains(active)) {
          e.preventDefault();
          activeScope.querySelector<HTMLElement>('[data-tv-focusable="true"]')?.focus();
          return;
        }
        const next = findNextSpatialElement(activeScope, active, e.key);
        if (next) {
          e.preventDefault();
          next.focus();
          const inRow = Boolean(next.closest('[data-tv-row="true"]'));
          next.scrollIntoView({
            behavior: e.repeat || preferences.reducedMotion || isLowPower ? 'auto' : 'smooth',
            block: 'nearest',
            inline: inRow ? 'center' : 'nearest',
          });
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    tab,
    controlsVisible,
    settingsOpen,
    queueOpen,
    screensaverActive,
    entityStack.length,
    isLowPower,
    showQrGate,
    showLyricsOnStage,
    currentTrack,
    durationSec,
    isPlaying,
    muted,
    openCollectionId,
    onTogglePlay,
    onToggleMute,
    onNext,
    onPrev,
    onSeek,
    onExitTvMode,
    canExitTvMode,
    toggleFullscreen,
    wakeControls,
    resetScreensaverTimer,
    showOsd,
    leaveNowPlayingStage,
    switchTvTab,
    copy.pause,
    copy.play,
    preferences.language,
    preferences.reducedMotion,
  ]);

  const handlePlayFromTv = useCallback(
    (track: Track, queue?: Track[], openStage = false) => {
      onPlayTrack(track, queue, false);
      if (openStage) openNowPlayingStage();
    },
    [onPlayTrack, openNowPlayingStage],
  );

  const handleKeyPress = (char: string) => {
    setSearchQuery((prev) => `${prev}${char.toLowerCase()}`);
  };

  const handleSearchSubmit = (e: FormEvent) => {
    e.preventDefault();
    void runSearch(searchQuery, true);
  };

  const quickTerms = preferences.language === 'en' ? QUICK_SEARCH_TERMS_EN : QUICK_SEARCH_TERMS_ES;

  const ambientBgStyle = {
    background: `
      radial-gradient(circle at 18% 20%, rgba(${dominantRgb.r}, ${dominantRgb.g}, ${dominantRgb.b}, 0.36) 0%, transparent 56%),
      radial-gradient(circle at 82% 80%, rgba(${dominantRgb.r}, ${dominantRgb.g}, ${dominantRgb.b}, 0.22) 0%, transparent 58%),
      #08060D
    `,
  };

  // Extra overscan-safe horizontal margin on real Smart TVs so edges never clip
  const tvPadX = !canExitTvMode ? 'px-10 lg:px-16' : 'px-8 lg:px-14';

  return (
    <div
      ref={rootRef}
      style={ambientBgStyle}
      onPointerMove={() => {
        wakeControls();
        resetScreensaverTimer();
      }}
      onPointerDown={() => {
        wakeControls();
        resetScreensaverTimer();
      }}
      className={`fixed inset-0 z-[150] flex flex-col text-white overflow-hidden select-none ${
        isStageIdle ? 'cursor-none' : ''
      }`}
    >
      {/* Crisp universal 10-foot TV focus ring with GPU-composited scale */}
      <style>{`
        [data-tv-focusable="true"]:focus {
          outline: 3px solid rgba(255, 255, 255, 0.96);
          outline-offset: 3px;
          ${isLowPower ? '' : 'box-shadow: 0 10px 24px rgba(0, 0, 0, 0.5);'}
          z-index: 10;
        }
        ${
          preferences.reducedMotion || isLowPower
            ? ''
            : `.tv-focus:focus { transform: scale(1.035); will-change: transform; }`
        }
        [data-tv-focusable="true"][type="text"]:focus,
        [data-tv-focusable="true"][type="search"]:focus,
        [data-tv-focusable="true"][type="range"]:focus {
          outline: 2.5px solid rgba(255, 255, 255, 0.92);
          outline-offset: 2px;
        }
        .tv-no-scrollbar {
          scrollbar-width: none;
          -ms-overflow-style: none;
        }
        .tv-no-scrollbar::-webkit-scrollbar {
          display: none;
        }
        .tv-lyrics-mask {
          -webkit-mask-image: linear-gradient(to bottom, transparent 0%, black 18%, black 80%, transparent 100%);
          mask-image: linear-gradient(to bottom, transparent 0%, black 18%, black 80%, transparent 100%);
        }
        .tv-cv-section {
          content-visibility: auto;
          contain: layout style paint;
          contain-intrinsic-size: auto 340px;
        }
        .tv-cv-row {
          content-visibility: auto;
          contain: layout style paint;
          contain-intrinsic-size: auto 76px;
        }
        @keyframes tvEqPulse {
          0%, 100% { transform: scaleY(0.28); }
          50% { transform: scaleY(1); }
        }
        .tv-eq-bar-1 { animation: tvEqPulse 0.72s ease-in-out infinite; }
        .tv-eq-bar-2 { animation: tvEqPulse 0.56s ease-in-out 0.16s infinite; }
        .tv-eq-bar-3 { animation: tvEqPulse 0.68s ease-in-out 0.32s infinite; }
      `}</style>

      {/* Cinematic Now Playing backdrop: silky HD ambient glow + muted official video clip OR crisp unstretched HD artwork */}
      {tab === 'nowplaying' && currentTrack && (
        <div aria-hidden="true" className="pointer-events-none fixed inset-0 z-0 overflow-hidden bg-[#060409]">
          {/* Layer 1: zero-blur ambient glow on low-power TVs; lightweight GPU-cheap wash otherwise */}
          {isLowPower ? (
            <div
              className="h-full w-full"
              style={{
                background: `radial-gradient(circle at 68% 36%, rgba(${dominantRgb.r}, ${dominantRgb.g}, ${dominantRgb.b}, 0.42) 0%, transparent 58%), radial-gradient(circle at 20% 78%, rgba(${dominantRgb.r}, ${dominantRgb.g}, ${dominantRgb.b}, 0.24) 0%, transparent 60%), #060409`,
              }}
            />
          ) : (
            stageHdCoverUrl && !backdropError && (
              <img
                key={`ambient-${stageHdCoverUrl}`}
                src={stageHdCoverUrl}
                alt=""
                loading="eager"
                decoding="async"
                referrerPolicy="no-referrer"
                onError={() => {
                  if (!backdropUseOriginal && currentTrack.coverUrl && stageHdCoverUrl !== currentTrack.coverUrl) {
                    setBackdropUseOriginal(true);
                  } else {
                    setBackdropError(true);
                  }
                }}
                className="h-full w-full object-cover object-center scale-110 transition-opacity duration-500 brightness-[0.34] saturate-[1.2] blur-[14px]"
              />
            )
          )}

          {/* Layer 2A: Muted looping official music video clip (stays mounted on pause so it never restarts; fades in after YouTube controls clear) */}
          {shouldMountClip && videoClipId && (
            <div
              className={`absolute inset-0 overflow-hidden transition-opacity ${
                isClipActiveOnStage ? 'opacity-100 duration-700' : 'opacity-0 duration-150 pointer-events-none'
              }`}
            >
              <iframe
                ref={videoIframeRef}
                key={`clip-${videoClipId}`}
                onLoad={() => {
                  clipLoadedRef.current = true;
                  const win = videoIframeRef.current?.contentWindow;
                  if (!win) return;
                  const initialTargetSec = Math.max(0, getPlaybackTimeSec() + clipOffsetRef.current);
                  const initCmds = [
                    { event: 'listening', id: 'tvclip', channel: 'widget' },
                    { event: 'command', func: 'addEventListener', args: ['onStateChange'] },
                    { event: 'command', func: 'addEventListener', args: ['onError'] },
                    { event: 'command', func: 'unloadModule', args: ['captions'] },
                    { event: 'command', func: 'unloadModule', args: ['cc'] },
                    { event: 'command', func: 'setOption', args: ['captions', 'track', {}] },
                    { event: 'command', func: 'setOption', args: ['cc', 'track', {}] },
                    { event: 'command', func: 'setPlaybackQuality', args: ['hd1080'] },
                    { event: 'command', func: 'setPlaybackQualityRange', args: ['hd1080', 'highres'] },
                    ...(initialTargetSec > 2.0
                      ? [{ event: 'command', func: 'seekTo', args: [initialTargetSec, true] }]
                      : []),
                    ...(!clipIsPlayingRef.current
                      ? [{ event: 'command', func: 'pauseVideo', args: [] }]
                      : []),
                  ];
                  if (initialTargetSec > 2.0) {
                    clipCurrentTimeRef.current = initialTargetSec;
                    lastClipSeekMsRef.current = Date.now();
                  }
                  for (const cmd of initCmds) {
                    try {
                      win.postMessage(JSON.stringify(cmd), 'https://www.youtube-nocookie.com');
                    } catch {
                      // Ignore cross-origin postMessage hiccups
                    }
                  }
                }}
                src={`https://www.youtube-nocookie.com/embed/${videoClipId}?autoplay=1&mute=1&controls=0&loop=1&playlist=${videoClipId}&playsinline=1&rel=0&modestbranding=1&iv_load_policy=3&cc_load_policy=0&cc_lang_pref=none&hl=und&fs=0&vq=hd1080&disablekb=1&enablejsapi=1&widgetid=1${
                  typeof window !== 'undefined' && /^https?:\/\//i.test(window.location.origin)
                    ? `&origin=${encodeURIComponent(window.location.origin)}`
                    : ''
                }`}
                title="Video clip"
                allow="autoplay; encrypted-media; picture-in-picture"
                tabIndex={-1}
                className="pointer-events-none absolute top-[55%] left-1/2 -translate-x-1/2 -translate-y-1/2 w-[122vw] h-[122vh] min-w-[216.89vh] min-h-[68.625vw] border-0"
              />
            </div>
          )}

          {/* Layer 2B: Razor-sharp unstretched HD cover floating cleanly on the right (shown when no clip, clip disabled, loading, or paused) */}
          {(!shouldShowClip || !clipFrameVisible) && !showLyricsOnStage && stageHdCoverUrl && !backdropError && (
            <div className="absolute inset-y-0 right-[6vw] lg:right-[8vw] flex items-center justify-end py-16 transition-opacity duration-300">
              <div
                className={`relative h-[52vh] w-[52vh] lg:h-[62vh] lg:w-[62vh] max-w-[44vw] max-h-[44vw] rounded-[28px] overflow-hidden ring-1 ring-white/15 ${
                  isLowPower ? '' : 'shadow-[0_14px_34px_rgba(0,0,0,0.58)]'
                }`}
              >
                <img
                  key={`hero-hd-${stageHdCoverUrl}`}
                  src={stageHdCoverUrl}
                  alt=""
                  fetchPriority="high"
                  decoding="async"
                  referrerPolicy="no-referrer"
                  className="h-full w-full object-cover"
                />
              </div>
            </div>
          )}

          {/* Legibility vignette scrims (clean bottom gradient also masks any burned-in original clip subtitles) */}
          <div
            className="absolute inset-0 transition-opacity duration-300"
            style={{
              background: showLyricsOnStage && isClipActiveOnStage
                ? 'linear-gradient(180deg, rgba(6,4,10,0.22) 0%, rgba(6,4,10,0.02) 38%, rgba(6,4,10,0.68) 72%, rgba(6,4,10,0.96) 100%)'
                : showLyricsOnStage
                  ? 'linear-gradient(180deg, rgba(6,4,10,0.52) 0%, rgba(6,4,10,0.28) 45%, rgba(6,4,10,0.88) 100%)'
                  : isClipActiveOnStage
                    ? 'linear-gradient(180deg, rgba(6,4,10,0.24) 0%, rgba(6,4,10,0) 40%, rgba(6,4,10,0.34) 74%, rgba(6,4,10,0.92) 100%)'
                    : 'linear-gradient(180deg, rgba(6,4,10,0.34) 0%, rgba(6,4,10,0.08) 42%, rgba(6,4,10,0.78) 82%, rgba(6,4,10,0.95) 100%)',
            }}
          />
          <div
            className="absolute inset-0"
            style={{
              background:
                'radial-gradient(ellipse at 18% 88%, rgba(0,0,0,0.68) 0%, transparent 58%)',
            }}
          />
        </div>
      )}

      {/* Clean 3-Zone Top TV Navigation Rail (fades out completely when Now Playing is idle) */}
      <header
        className={`relative z-30 shrink-0 flex items-center justify-between gap-8 ${tvPadX} ${
          !canExitTvMode ? 'pt-8 pb-4' : 'pt-6 pb-4'
        } transition-opacity duration-500 ${
          isStageIdle ? 'opacity-0 pointer-events-none' : 'opacity-100'
        }`}
      >
        <div className="flex items-center gap-3 shrink-0">
          <img
            src="/icon.svg"
            alt="Logo de MeloDix"
            className="h-9 w-9 rounded-xl object-cover border border-white/20 shadow-md shadow-black/40"
          />
          <span className="font-display text-xl lg:text-2xl font-bold tracking-tight text-white whitespace-nowrap shrink-0">
            MeloDix TV
          </span>
        </div>

        <nav className="flex items-center gap-2 lg:gap-3" aria-label="Navegación TV">
          {(
            [
              { id: 'home', label: copy.home, icon: Home },
              { id: 'search', label: copy.search, icon: Search },
              { id: 'library', label: copy.library, icon: Disc3 },
            ] as const
          ).map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                data-tv-focusable="true"
                data-tv-tab={item.id}
                aria-current={active ? 'page' : undefined}
                onClick={() => switchTvTab(item.id)}
                className={`flex items-center gap-2.5 px-5 py-2.5 rounded-xl text-base font-medium whitespace-nowrap shrink-0 transition-colors duration-150 ${
                  active
                    ? 'bg-white text-[#090611]'
                    : 'text-white/75 hover:text-white hover:bg-white/12'
                }`}
              >
                <Icon className="h-4 w-4 lg:h-5 lg:w-5 shrink-0" aria-hidden="true" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="flex items-center gap-2.5 shrink-0">
          {sleepEndMs && (
            <button
              type="button"
              data-tv-focusable="true"
              onClick={() => setSettingsOpen(true)}
              aria-label={copy.sleepTimer}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/12 hover:bg-white/22 text-xs lg:text-sm font-mono tabular-nums text-white/90 shrink-0 transition-colors"
            >
              <Moon className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{formatSleepTimerRemaining(sleepRemainingMs)}</span>
            </button>
          )}
          <TvHeaderClock language={preferences.language} />
          {tab === 'nowplaying' ? (
            <button
              type="button"
              data-tv-focusable="true"
              onClick={leaveNowPlayingStage}
              title={preferences.language === 'en' ? 'Close' : 'Cerrar'}
              aria-label={preferences.language === 'en' ? 'Close Now Playing' : 'Cerrar reproducción'}
              className="flex h-11 w-11 items-center justify-center rounded-full bg-black/55 hover:bg-black/75 border border-white/15 text-white transition-colors shrink-0"
            >
              <X className="h-5 w-5" aria-hidden="true" />
            </button>
          ) : (
            <>
              <button
                type="button"
                data-tv-focusable="true"
                onClick={() => setScreensaverActive(true)}
                title={copy.screensaver}
                aria-label={copy.screensaver}
                className="flex h-10 w-10 items-center justify-center rounded-xl bg-white/10 hover:bg-white/20 text-white transition-colors shrink-0"
              >
                <Sparkles className="h-4 w-4 lg:h-5 lg:w-5" aria-hidden="true" />
              </button>
              <button
                ref={settingsButtonRef}
                type="button"
                data-tv-focusable="true"
                onClick={() => setSettingsOpen(true)}
                title={copy.settings}
                aria-label={copy.settings}
                aria-expanded={settingsOpen}
                className="relative flex h-10 w-10 items-center justify-center rounded-xl bg-white/10 hover:bg-white/20 text-white transition-colors shrink-0"
              >
                <Settings className="h-4 w-4 lg:h-5 lg:w-5" aria-hidden="true" />
                {tvUpdate.hasUpdate && (
                  <span
                    aria-hidden="true"
                    className="absolute top-1.5 right-1.5 h-2.5 w-2.5 rounded-full bg-[#C084FC] ring-2 ring-[#090611]"
                  />
                )}
              </button>
              <button
                type="button"
                data-tv-focusable="true"
                onClick={toggleFullscreen}
                title={isFullscreen ? copy.exitFullscreen : copy.fullscreen}
                aria-label={isFullscreen ? copy.exitFullscreen : copy.fullscreen}
                className="flex h-10 w-10 items-center justify-center rounded-xl bg-white/10 hover:bg-white/20 text-white transition-colors shrink-0"
              >
                {isFullscreen ? (
                  <Minimize2 className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <Maximize2 className="h-4 w-4" aria-hidden="true" />
                )}
              </button>
              {canExitTvMode && (
                <button
                  type="button"
                  data-tv-focusable="true"
                  onClick={onExitTvMode}
                  className="flex items-center gap-2 px-4 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-sm lg:text-base font-medium text-white whitespace-nowrap shrink-0 transition-colors"
                >
                  <Monitor className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>{copy.exit}</span>
                </button>
              )}
            </>
          )}
        </div>
      </header>

      {/* Transient 10-foot OSD toast for remote key actions */}
      <TvRemoteOsd message={osd?.message ?? null} icon={osd?.icon} lowPower={isLowPower} />

      {/* Main TV Viewport */}
      <main
        className={`relative z-20 flex-1 min-h-0 transition-[padding] duration-500 ${
          tab === 'nowplaying'
            ? isStageIdle
              ? `${!canExitTvMode ? 'px-8 lg:px-14 pb-8 lg:pb-10' : 'px-6 lg:px-10 pb-6 lg:pb-8'} overflow-hidden`
              : `${tvPadX} ${!canExitTvMode ? 'pb-11 lg:pb-14' : 'pb-9 lg:pb-12'} overflow-hidden`
            : `${tvPadX} pb-28 overflow-y-auto tv-no-scrollbar`
        }`}
      >
        {/* HOME TAB (also hosts nested Artist & Album detail views) */}
        {tab === 'home' && activeEntity?.kind === 'artist' && (
          <TvArtistView
            artistId={activeEntity.artistId}
            artistName={activeEntity.artistName}
            currentTrackId={currentTrack?.id ?? null}
            isPlaying={isPlaying}
            reducedMotion={preferences.reducedMotion || isLowPower}
            language={preferences.language}
            onBack={() => setEntityStack((prev) => prev.slice(0, -1))}
            onPlayTrack={(track, queue) => handlePlayFromTv(track, queue, false)}
            onPlayShuffle={(tracks) => {
              if (!tracks.length) return;
              const pick = tracks[Math.floor(Math.random() * tracks.length)];
              if (!shuffle) onToggleShuffle();
              handlePlayFromTv(pick, tracks, false);
            }}
            onAddToQueue={handleAddQueueWithOsd}
            onPlayNext={handlePlayNextWithOsd}
            onStartRadio={(seed) => {
              setInfiniteRadio(true);
              onStartRadio?.(seed);
              showOsd(copy.radioOn, <Radio className="h-5 w-5" aria-hidden="true" />);
            }}
            onOpenAlbum={(album, name) => handleOpenAlbumView(album, name)}
            onOpenArtist={(name, id) => handleOpenArtistView(name, id)}
          />
        )}

        {tab === 'home' && activeEntity?.kind === 'album' && (
          <TvAlbumView
            albumId={activeEntity.albumId}
            albumTitle={activeEntity.albumTitle}
            artistName={activeEntity.artistName}
            coverUrl={activeEntity.coverUrl}
            currentTrackId={currentTrack?.id ?? null}
            isPlaying={isPlaying}
            reducedMotion={preferences.reducedMotion || isLowPower}
            language={preferences.language}
            onBack={() => setEntityStack((prev) => prev.slice(0, -1))}
            onPlayTrack={(track, queue) => handlePlayFromTv(track, queue, false)}
            onPlayShuffle={(tracks) => {
              if (!tracks.length) return;
              const pick = tracks[Math.floor(Math.random() * tracks.length)];
              if (!shuffle) onToggleShuffle();
              handlePlayFromTv(pick, tracks, false);
            }}
            onAddToQueue={handleAddQueueWithOsd}
            onPlayNext={handlePlayNextWithOsd}
            onOpenArtist={(name) => handleOpenArtistView(name)}
          />
        )}

        {tab === 'home' && !activeEntity && (
          <div className="flex flex-col gap-9 max-w-[1800px] mx-auto pt-2">
            {/* Continue where you left off banner when nothing is actively playing */}
            {!currentTrack && resumeSnapshot && (
              <section className="flex flex-col gap-3">
                <button
                  type="button"
                  data-tv-focusable="true"
                  onClick={() => {
                    const resumeQueue =
                      resumeSnapshot.queue && resumeSnapshot.queue.length > 0
                        ? resumeSnapshot.queue
                        : [resumeSnapshot.track];
                    onPlayTrack(resumeSnapshot.track, resumeQueue, false);
                    if (resumeSnapshot.positionSec > 5) {
                      window.setTimeout(() => onSeek(resumeSnapshot.positionSec), 850);
                    }
                    openNowPlayingStage();
                  }}
                  className="tv-focus group flex flex-col sm:flex-row items-start sm:items-center gap-5 rounded-3xl bg-white/[0.08] hover:bg-white/[0.13] border border-white/15 p-4 pr-7 text-left transition-[transform,background-color] duration-150"
                >
                  <TvCoverArt
                    src={resumeSnapshot.track.coverUrl}
                    alt={resumeSnapshot.track.title}
                    className="h-24 w-24 sm:h-28 sm:w-28 rounded-2xl shrink-0 shadow-xl"
                    hd
                  />
                  <div className="min-w-0 flex-1">
                    <p className="text-xs lg:text-sm font-semibold uppercase tracking-[0.14em] text-emerald-300/90">
                      {copy.resumeSession}
                      {resumeSnapshot.collectionTitle ? ` · ${resumeSnapshot.collectionTitle}` : ''}
                    </p>
                    <h3 className="mt-1 font-display text-2xl lg:text-3xl font-bold text-white truncate">
                      {resumeSnapshot.track.title}
                    </h3>
                    <p className="text-base text-white/65 truncate">
                      {resumeSnapshot.track.artist}
                      {resumeSnapshot.positionSec > 0
                        ? ` · ${formatDuration(resumeSnapshot.positionSec)}`
                        : ''}
                      {resumeSnapshot.queue && resumeSnapshot.queue.length > 1
                        ? ` · ${resumeSnapshot.queue.length} ${copy.songs}`
                        : ''}
                    </p>
                  </div>
                  <span className="flex items-center gap-2 rounded-full bg-white px-6 py-3 text-base font-bold text-[#090611] shrink-0">
                    <Play className="h-4 w-4 fill-current" aria-hidden="true" />
                    <span>{copy.resume}</span>
                  </span>
                </button>
              </section>
            )}

            {/* Spotify-TV style greeting + 6-tile quick access grid */}
            <section className="flex flex-col gap-4">
              <div className="flex items-baseline justify-between gap-4">
                <h2 className="font-display text-2xl lg:text-3xl font-bold tracking-tight text-white">
                  {greetingText}
                  {currentUser?.displayName ? `, ${currentUser.displayName.split(' ')[0]}` : ''}
                </h2>
              </div>
              <div
                data-tv-row="true"
                className="grid grid-cols-2 lg:grid-cols-3 gap-3.5"
              >
                {quickAccessItems.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    data-tv-focusable="true"
                    onClick={() => {
                      lastFocusedCollectionIdRef.current = item.id;
                      setOpenCollectionId(item.id);
                      setTab('library');
                    }}
                    className="tv-focus group flex items-center gap-4 rounded-2xl bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 overflow-hidden pr-4 text-left transition-[transform,background-color] duration-150 min-h-[72px]"
                  >
                    <div className="h-[72px] w-[72px] shrink-0 overflow-hidden bg-[#151023] flex items-center justify-center">
                      {item.kind === 'favorites' ? (
                        <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-[#3B2666] to-[#1A122E]">
                          <Heart className="h-7 w-7 text-[#FB7185] fill-current" aria-hidden="true" />
                        </div>
                      ) : item.kind === 'offline' ? (
                        <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-[#123A35] to-[#0B1D1D]">
                          <WifiOff className="h-7 w-7 text-[#34D399]" aria-hidden="true" />
                        </div>
                      ) : item.kind === 'recent' ? (
                        <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-[#2B2752] to-[#131126]">
                          <Disc3 className="h-7 w-7 text-[#C4B5FD]" aria-hidden="true" />
                        </div>
                      ) : (
                        <TvPlaylistMosaic mosaic={item.mosaic ?? []} alt={item.title} />
                      )}
                    </div>
                    <div className="min-w-0 flex-1 py-2">
                      <p className="truncate text-base lg:text-lg font-semibold text-white">{item.title}</p>
                      <p className="truncate text-xs lg:text-sm text-white/55 font-mono tabular-nums">
                        {item.subtitle}
                      </p>
                    </div>
                    {item.isActive && isPlaying ? (
                      <TvEqualizerBars playing reducedMotion={preferences.reducedMotion || isLowPower} className="text-white shrink-0" />
                    ) : (
                      <span className="flex h-9 w-9 items-center justify-center rounded-full bg-white text-[#090611] opacity-0 group-hover:opacity-100 group-focus:opacity-100 transition-opacity shrink-0">
                        <Play className="h-4 w-4 fill-current ml-0.5" aria-hidden="true" />
                      </span>
                    )}
                  </button>
                ))}
              </div>
            </section>

            {heroTrack && (
              <section className="relative overflow-hidden rounded-3xl bg-white/[0.05] border border-white/10 p-6 lg:p-10 flex flex-col md:flex-row items-center gap-8 lg:gap-12">
                <div className="w-[180px] h-[180px] lg:w-[232px] lg:h-[232px] shrink-0 overflow-hidden rounded-2xl shadow-2xl shadow-black/60">
                  <TvCoverArt src={heroTrack.coverUrl} alt={heroTrack.title} className="h-full w-full" eager priority />
                </div>
                <div className="min-w-0 flex-1 text-center md:text-left">
                  <p className="text-sm font-medium text-white/65">
                    {currentTrack ? copy.upNext : copy.recommended}
                  </p>
                  <h1 className="mt-2 font-display text-3xl lg:text-5xl font-bold tracking-tight text-white leading-tight text-balance">
                    {heroTrack.title}
                  </h1>
                  <p className="mt-2 text-lg lg:text-2xl text-white/70 truncate">
                    {heroTrack.artist}
                    {heroTrack.album ? ` · ${heroTrack.album}` : ''}
                    {heroTrack.year ? ` · ${heroTrack.year}` : ''}
                  </p>
                  <div className="mt-6 flex flex-wrap items-center justify-center md:justify-start gap-3">
                    <button
                      type="button"
                      data-tv-focusable="true"
                      data-tv-initial="home"
                      onClick={() => {
                        if (currentTrack?.id === heroTrack.id) {
                          onTogglePlay();
                        } else {
                          handlePlayFromTv(heroTrack, [heroTrack, ...(feed?.moreForYou ?? [])], false);
                        }
                      }}
                      className="flex items-center gap-2.5 px-7 py-3 rounded-xl bg-white hover:bg-white/90 text-[#090611] text-base lg:text-lg font-semibold transition-colors whitespace-nowrap"
                    >
                      {currentTrack?.id === heroTrack.id && isPlaying ? (
                        <>
                          <Pause className="h-5 w-5 fill-current" aria-hidden="true" />
                          <span>{copy.pause}</span>
                        </>
                      ) : (
                        <>
                          <Play className="h-5 w-5 fill-current" aria-hidden="true" />
                          <span>{currentTrack?.id === heroTrack.id ? copy.resume : copy.play}</span>
                        </>
                      )}
                    </button>
                    <button
                      type="button"
                      data-tv-focusable="true"
                      onClick={() => {
                        if (!currentTrack) {
                          handlePlayFromTv(heroTrack, [heroTrack, ...(feed?.moreForYou ?? [])], true);
                        } else {
                          openNowPlayingStage();
                        }
                      }}
                      className="flex items-center gap-2.5 px-6 py-3 rounded-xl bg-white/12 hover:bg-white/20 text-white text-base lg:text-lg font-medium transition-colors whitespace-nowrap"
                    >
                      <Maximize2 className="h-4 w-4" aria-hidden="true" />
                      <span>{copy.openStage}</span>
                    </button>
                  </div>
                </div>
              </section>
            )}

            {feedLoading && !feed && (
              <div className="flex items-center gap-4 py-12 text-white/75 text-xl">
                <Loader2 className="h-7 w-7 animate-spin text-white" aria-hidden="true" />
                <span>{copy.loadingFeed}</span>
              </div>
            )}

            {!feedLoading && !feed && allTracks.length === 0 && (
              <div className="py-10">
                <button
                  type="button"
                  data-tv-focusable="true"
                  onClick={onRetryFeed}
                  className="px-6 py-3 rounded-xl bg-white text-[#090611] text-base font-semibold"
                >
                  {copy.retry}
                </button>
              </div>
            )}

            {feed?.moreForYou && feed.moreForYou.length > 0 && (
              <section className="space-y-4 tv-cv-section">
                <h2 className="font-display text-2xl lg:text-3xl font-semibold text-white">
                  {copy.recommended}
                </h2>
                <div
                  data-tv-row="true"
                  className="flex gap-5 overflow-x-auto pb-4 pt-1 -mx-2 px-2 tv-no-scrollbar"
                >
                  {feed.moreForYou.slice(0, 14).map((track) => (
                    <TvTrackCard
                      key={track.id}
                      track={track}
                      isActive={currentTrack?.id === track.id}
                      isPlaying={isPlaying}
                      reducedMotion={preferences.reducedMotion || isLowPower}
                      onSelect={() => handlePlayFromTv(track, feed.moreForYou)}
                    />
                  ))}
                </div>
              </section>
            )}

            {feed?.mixes && feed.mixes.length > 0 && (
              <section className="space-y-4 tv-cv-section">
                <h2 className="font-display text-2xl lg:text-3xl font-semibold text-white">
                  {copy.mixes}
                </h2>
                <div
                  data-tv-row="true"
                  className="flex gap-5 overflow-x-auto pb-4 pt-1 -mx-2 px-2 tv-no-scrollbar"
                >
                  {feed.mixes.slice(0, 14).map((track) => (
                    <TvTrackCard
                      key={track.id}
                      track={track}
                      isActive={currentTrack?.id === track.id}
                      isPlaying={isPlaying}
                      reducedMotion={preferences.reducedMotion || isLowPower}
                      onSelect={() => handlePlayFromTv(track, feed.mixes)}
                    />
                  ))}
                </div>
              </section>
            )}

            {feed?.charts && feed.charts.length > 0 && (
              <section className="space-y-4 tv-cv-section">
                <h2 className="font-display text-2xl lg:text-3xl font-semibold text-white">
                  {copy.trending}
                </h2>
                <div
                  data-tv-row="true"
                  className="flex gap-5 overflow-x-auto pb-4 pt-1 -mx-2 px-2 tv-no-scrollbar"
                >
                  {feed.charts.slice(0, 14).map((track) => (
                    <TvTrackCard
                      key={track.id}
                      track={track}
                      isActive={currentTrack?.id === track.id}
                      isPlaying={isPlaying}
                      reducedMotion={preferences.reducedMotion || isLowPower}
                      onSelect={() => handlePlayFromTv(track, feed.charts)}
                    />
                  ))}
                </div>
              </section>
            )}
          </div>
        )}

        {/* SEARCH TAB — Balanced, spacious Smart TV search with live discovery grid */}
        {tab === 'search' && (
          <div className="max-w-[1800px] mx-auto pt-3 flex flex-col gap-7">
            <div className="flex flex-col gap-3 max-w-4xl">
              <form onSubmit={handleSearchSubmit} className="flex items-center gap-3">
                <div className="relative flex-1 min-w-0">
                  <Search
                    className="h-6 w-6 text-white/55 absolute left-5 top-1/2 -translate-y-1/2 pointer-events-none"
                    aria-hidden="true"
                  />
                  <input
                    ref={searchInputRef}
                    data-tv-focusable="true"
                    data-tv-initial="search"
                    type="search"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder={voiceListening ? copy.voiceListening : copy.searchPlaceholder}
                    className="w-full rounded-2xl bg-white/[0.08] border border-white/15 pl-14 pr-14 py-4 text-xl lg:text-2xl text-white placeholder:text-white/45 transition-colors"
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      data-tv-focusable="true"
                      onClick={() => setSearchQuery('')}
                      aria-label={copy.clear}
                      className="absolute right-3 top-1/2 -translate-y-1/2 p-2.5 rounded-xl text-white/65 hover:text-white hover:bg-white/10"
                    >
                      <X className="h-5 w-5" aria-hidden="true" />
                    </button>
                  )}
                </div>
                <button
                  type="button"
                  data-tv-focusable="true"
                  onClick={startVoiceSearch}
                  title={copy.voiceSearch}
                  aria-label={copy.voiceSearch}
                  aria-pressed={voiceListening}
                  className={`flex h-[62px] w-[62px] shrink-0 items-center justify-center rounded-2xl border transition-colors ${
                    voiceListening
                      ? 'bg-rose-500 border-rose-300 text-white animate-pulse'
                      : 'bg-white/[0.08] hover:bg-white/[0.16] border-white/15 text-white'
                  }`}
                >
                  <Mic className="h-6 w-6" aria-hidden="true" />
                </button>
              </form>

              {searchSuggestions.length > 0 && (
                <div className="flex flex-wrap items-center gap-2 pl-1">
                  <span className="text-xs font-medium text-white/45 pr-1">{copy.suggestions}:</span>
                  {searchSuggestions.map((s) => (
                    <button
                      key={`sug-${s}`}
                      type="button"
                      data-tv-focusable="true"
                      onClick={() => {
                        setSearchQuery(s);
                        setSearchSuggestions([]);
                        void runSearch(s, true);
                      }}
                      className="px-3.5 py-1.5 rounded-full bg-white/[0.08] hover:bg-white/[0.18] text-sm font-medium text-white/90 transition-colors"
                    >
                      {s}
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-[430px_1fr] gap-8 lg:gap-12 items-start">
              {/* Left: Clean uniform on-screen TV remote keyboard */}
              <section className="flex flex-col gap-5">
                <div className="rounded-2xl bg-white/[0.045] border border-white/10 p-4 flex flex-col gap-2">
                  {KEYBOARD_ROWS.map((row, rowIdx) => (
                    <div key={`row-${rowIdx}`} className="flex justify-center gap-1.5">
                      {row.map((key) => (
                        <button
                          key={key}
                          type="button"
                          data-tv-focusable="true"
                          onClick={() => handleKeyPress(key)}
                          className="h-11 flex-1 min-w-[32px] rounded-xl bg-white/[0.08] hover:bg-white/[0.18] text-base font-medium text-white transition-colors"
                        >
                          {key}
                        </button>
                      ))}
                    </div>
                  ))}
                  <div className="grid grid-cols-[1.2fr_1fr_1fr] gap-2 pt-1.5">
                    <button
                      type="button"
                      data-tv-focusable="true"
                      onClick={() => setSearchQuery((prev) => `${prev} `)}
                      className="h-11 rounded-xl bg-white/[0.08] hover:bg-white/[0.18] text-sm font-medium text-white/90"
                    >
                      {copy.space}
                    </button>
                    <button
                      type="button"
                      data-tv-focusable="true"
                      onClick={() => setSearchQuery((prev) => prev.slice(0, -1))}
                      className="h-11 rounded-xl bg-white/[0.08] hover:bg-white/[0.18] text-sm font-medium text-white/90 flex items-center justify-center gap-1.5"
                    >
                      <Delete className="h-4 w-4" aria-hidden="true" />
                      <span>{copy.backspace}</span>
                    </button>
                    <button
                      type="button"
                      data-tv-focusable="true"
                      onClick={() => void runSearch(searchQuery, true)}
                      className="h-11 rounded-xl bg-white hover:bg-white/90 text-sm font-semibold text-[#090611]"
                    >
                      {copy.searchAction}
                    </button>
                  </div>
                </div>

                {/* Recent TV searches */}
                {recentSearches.length > 0 && (
                  <div className="space-y-3">
                    <p className="text-sm font-medium text-white/55">{copy.recentSearches}</p>
                    <div className="flex flex-wrap gap-2">
                      {recentSearches.map((term) => (
                        <button
                          key={`recent-${term}`}
                          type="button"
                          data-tv-focusable="true"
                          onClick={() => {
                            setSearchQuery(term);
                            void runSearch(term, true);
                          }}
                          className="px-4 py-2 rounded-xl bg-white/[0.11] hover:bg-white/[0.2] text-sm font-medium text-white transition-colors"
                        >
                          {term}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {/* Quick search terms */}
                <div className="space-y-3">
                  <p className="text-sm font-medium text-white/55">{copy.quickSuggestions}</p>
                  <div className="flex flex-wrap gap-2">
                    {quickTerms.map((term) => (
                      <button
                        key={term}
                        type="button"
                        data-tv-focusable="true"
                        onClick={() => {
                          setSearchQuery(term);
                          void runSearch(term, true);
                        }}
                        className="px-4 py-2 rounded-xl bg-white/[0.08] hover:bg-white/[0.18] text-sm font-medium text-white/90 transition-colors"
                      >
                        {term}
                      </button>
                    ))}
                  </div>
                </div>
              </section>

              {/* Right: Live results OR rich Discovery grid so there is NEVER a dead empty void */}
              <section className="min-w-0 flex flex-col gap-6 pb-8">
                {searchLoading && (
                  <div className="flex items-center gap-3 text-lg text-white/75 py-10">
                    <Loader2 className="h-6 w-6 animate-spin text-white" aria-hidden="true" />
                    <span>{copy.searching}</span>
                  </div>
                )}

                {!searchLoading && !searchAttempted && discoverTracks.length > 0 && (
                  <>
                    <h2 className="font-display text-2xl font-semibold text-white">
                      {copy.exploreNow}
                    </h2>
                    <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 gap-4">
                      {discoverTracks.slice(0, 8).map((track) => (
                        <TvTrackCard
                          key={`disc-${track.id}`}
                          track={track}
                          isActive={currentTrack?.id === track.id}
                          isPlaying={isPlaying}
                          fluid
                          onSelect={() => handlePlayFromTv(track, discoverTracks, false)}
                        />
                      ))}
                    </div>
                  </>
                )}

                {!searchLoading && searchArtist && (
                  <button
                    type="button"
                    data-tv-focusable="true"
                    onClick={() => handleOpenArtistView(searchArtist.name, searchArtist.browseId)}
                    className="tv-focus flex items-center justify-between gap-5 rounded-2xl bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 p-5 text-left transition-[transform,background-color] duration-150"
                  >
                    <div className="flex items-center gap-5 min-w-0">
                      <TvCoverArt
                        src={searchArtist.avatarUrl}
                        alt={searchArtist.name}
                        className="h-20 w-20 rounded-full shrink-0"
                      />
                      <div className="min-w-0">
                        <p className="text-xs font-medium text-white/55">{copy.topArtist}</p>
                        <h2 className="font-display text-2xl font-bold text-white truncate">
                          {searchArtist.name}
                        </h2>
                        <p className="text-sm text-white/60 truncate">{searchArtist.subtitle}</p>
                      </div>
                    </div>
                    <span className="hidden sm:inline-flex px-4 py-2 rounded-xl bg-white/10 text-sm font-medium text-white shrink-0">
                      {copy.viewArtist}
                    </span>
                  </button>
                )}

                {!searchLoading && searchResults.length > 0 && (
                  <div className="grid grid-cols-1 xl:grid-cols-2 gap-3">
                    {searchResults.slice(0, 16).map((track) => {
                      const active = currentTrack?.id === track.id;
                      return (
                        <div
                          key={track.id}
                          className={`flex items-center gap-2 rounded-2xl p-2 transition-colors ${
                            active
                              ? 'bg-white/[0.14] ring-1 ring-white/40'
                              : 'bg-white/[0.045] hover:bg-white/[0.09]'
                          }`}
                        >
                          <button
                            type="button"
                            data-tv-focusable="true"
                            onClick={() => handlePlayFromTv(track, searchResults, false)}
                            className="flex flex-1 min-w-0 items-center gap-4 rounded-xl p-1.5 text-left"
                          >
                            <TvCoverArt
                              src={track.coverUrl}
                              alt={track.title}
                              className="h-16 w-16 rounded-xl shrink-0"
                            />
                            <div className="min-w-0 flex-1">
                              <p className="truncate text-lg font-semibold text-white">{track.title}</p>
                              <p className="truncate text-sm text-white/60">
                                {track.artist}
                                {track.album ? ` · ${track.album}` : ''}
                              </p>
                            </div>
                            <span className="font-mono text-sm tabular-nums text-white/50 shrink-0 pr-1">
                              {formatDuration(track.durationSec)}
                            </span>
                          </button>
                          <div className="flex items-center gap-1 shrink-0 pr-1">
                            <button
                              type="button"
                              data-tv-focusable="true"
                              onClick={() => handleOpenArtistView(track.artist, track.artistBrowseId)}
                              title={copy.viewArtist}
                              aria-label={copy.viewArtist}
                              className="flex h-10 w-10 items-center justify-center rounded-xl bg-white/[0.06] hover:bg-white/[0.18] text-white/80 hover:text-white transition-colors"
                            >
                              <UserRound className="h-4 w-4" aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              data-tv-focusable="true"
                              onClick={() => handlePlayNextWithOsd(track)}
                              title={copy.playNext}
                              aria-label={copy.playNext}
                              className="flex h-10 w-10 items-center justify-center rounded-xl bg-white/[0.06] hover:bg-white/[0.18] text-white/80 hover:text-white transition-colors"
                            >
                              <ArrowUpToLine className="h-4 w-4" aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              data-tv-focusable="true"
                              onClick={() => handleAddQueueWithOsd(track)}
                              title={copy.addToQueue}
                              aria-label={copy.addToQueue}
                              className="flex h-10 w-10 items-center justify-center rounded-xl bg-white/[0.06] hover:bg-white/[0.18] text-white/80 hover:text-white transition-colors"
                            >
                              <ListPlus className="h-4 w-4" aria-hidden="true" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                {!searchLoading && searchAttempted && searchResults.length === 0 && (
                  <div className="flex flex-col items-start gap-3 py-12 text-white/60">
                    <Compass className="h-10 w-10 text-white/40" aria-hidden="true" />
                    <p className="text-xl">{copy.noResults}</p>
                  </div>
                )}
              </section>
            </div>
          </div>
        )}

        {/* LIBRARY TAB — Big collection cards grid (like reference photo 3) + detail view */}
        {tab === 'library' && (
          <div className="max-w-[1800px] mx-auto pt-3 flex flex-col gap-7">
            {!activeCollection ? (
              <>
                <div className="flex items-baseline gap-4">
                  <h1 className="font-display text-3xl lg:text-4xl font-bold text-white">
                    {copy.yourLibrary}
                  </h1>
                  <span className="font-mono text-sm tabular-nums text-white/55">
                    {playlists.length + 3} {copy.collections}
                  </span>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-6">
                  {/* Mis favoritos big card */}
                  <button
                    type="button"
                    data-tv-focusable="true"
                    data-tv-initial="library"
                    data-tv-collection-id="favorites"
                    onClick={() => {
                      lastFocusedCollectionIdRef.current = 'favorites';
                      setOpenCollectionId('favorites');
                    }}
                    className="tv-focus group text-left rounded-3xl bg-white/[0.045] hover:bg-white/[0.09] border border-white/10 p-4 transition-[transform,background-color] duration-150"
                  >
                    <div className="relative aspect-square w-full overflow-hidden rounded-2xl bg-gradient-to-br from-[#2B1F4C] via-[#1C1433] to-[#120D22] flex items-center justify-center">
                      <Heart
                        className="h-1/3 w-1/3 text-[#FB7185] fill-current drop-shadow-xl"
                        aria-hidden="true"
                      />
                      <span className="absolute bottom-3.5 right-3.5 flex h-12 w-12 items-center justify-center rounded-full bg-white text-[#090611] shadow-xl shadow-black/50 opacity-0 group-hover:opacity-100 group-focus:opacity-100 transition-opacity">
                        <Play className="h-5 w-5 fill-current ml-0.5" aria-hidden="true" />
                      </span>
                    </div>
                    <p className="mt-4 text-xl font-bold text-white truncate">{copy.favorites}</p>
                    <p className="mt-0.5 text-sm text-white/60 font-mono tabular-nums">
                      {copy.albumLabel} · {favoriteTracks.length} {copy.songs}
                    </p>
                  </button>

                  {/* Descargadas offline big card */}
                  <button
                    type="button"
                    data-tv-focusable="true"
                    data-tv-collection-id="offline"
                    onClick={() => {
                      lastFocusedCollectionIdRef.current = 'offline';
                      setOpenCollectionId('offline');
                    }}
                    className="tv-focus group text-left rounded-3xl bg-white/[0.045] hover:bg-white/[0.09] border border-white/10 p-4 transition-[transform,background-color] duration-150"
                  >
                    <div className="relative aspect-square w-full overflow-hidden rounded-2xl bg-gradient-to-br from-[#0F2B28] via-[#0B1E1D] to-[#081314] flex items-center justify-center">
                      <WifiOff className="h-1/3 w-1/3 text-[#34D399]" aria-hidden="true" />
                      <span className="absolute bottom-3.5 right-3.5 flex h-12 w-12 items-center justify-center rounded-full bg-white text-[#090611] shadow-xl shadow-black/50 opacity-0 group-hover:opacity-100 group-focus:opacity-100 transition-opacity">
                        <Play className="h-5 w-5 fill-current ml-0.5" aria-hidden="true" />
                      </span>
                    </div>
                    <p className="mt-4 text-xl font-bold text-white truncate">{copy.offline}</p>
                    <p className="mt-0.5 text-sm text-white/60 font-mono tabular-nums">
                      {offlineTrackItems.length} {copy.songs} · {formatBytes(offlineTotalBytes)}
                    </p>
                  </button>

                  {/* User Playlists big cards with 2x2 album mosaic */}
                  {playlists.map((pl) => {
                    const plTracks = pl.trackIds
                      .map((id) => trackMap.get(id))
                      .filter((t): t is Track => Boolean(t));
                    const { mosaic } = getPlaylistMosaicCovers(pl, plTracks, localCovers);
                    return (
                      <button
                        key={pl.id}
                        type="button"
                        data-tv-focusable="true"
                        data-tv-collection-id={pl.id}
                        onClick={() => {
                          lastFocusedCollectionIdRef.current = pl.id;
                          setOpenCollectionId(pl.id);
                        }}
                        className="tv-focus group text-left rounded-3xl bg-white/[0.045] hover:bg-white/[0.09] border border-white/10 p-4 transition-[transform,background-color] duration-150"
                      >
                        <div className="relative aspect-square w-full overflow-hidden rounded-2xl bg-[#130E1F]">
                          <TvPlaylistMosaic mosaic={mosaic} alt={pl.name} />
                          <span className="absolute bottom-3.5 right-3.5 flex h-12 w-12 items-center justify-center rounded-full bg-white text-[#090611] shadow-xl shadow-black/50 opacity-0 group-hover:opacity-100 group-focus:opacity-100 transition-opacity">
                            <Play className="h-5 w-5 fill-current ml-0.5" aria-hidden="true" />
                          </span>
                        </div>
                        <p className="mt-4 text-xl font-bold text-white truncate">{pl.name}</p>
                        <p className="mt-0.5 text-sm text-white/60 font-mono tabular-nums">
                          {copy.playlistLabel} · {pl.trackIds.length} {copy.songs}
                        </p>
                      </button>
                    );
                  })}

                  {/* Recientes del catálogo card */}
                  <button
                    type="button"
                    data-tv-focusable="true"
                    data-tv-collection-id="recent"
                    onClick={() => {
                      lastFocusedCollectionIdRef.current = 'recent';
                      setOpenCollectionId('recent');
                    }}
                    className="tv-focus group text-left rounded-3xl bg-white/[0.045] hover:bg-white/[0.09] border border-white/10 p-4 transition-[transform,background-color] duration-150"
                  >
                    <div className="relative aspect-square w-full overflow-hidden rounded-2xl bg-gradient-to-br from-[#232042] via-[#16142B] to-[#0D0C1A] flex items-center justify-center">
                      <Disc3 className="h-1/3 w-1/3 text-[#C4B5FD]" aria-hidden="true" />
                      <span className="absolute bottom-3.5 right-3.5 flex h-12 w-12 items-center justify-center rounded-full bg-white text-[#090611] shadow-xl shadow-black/50 opacity-0 group-hover:opacity-100 group-focus:opacity-100 transition-opacity">
                        <Play className="h-5 w-5 fill-current ml-0.5" aria-hidden="true" />
                      </span>
                    </div>
                    <p className="mt-4 text-xl font-bold text-white truncate">{copy.recent}</p>
                    <p className="mt-0.5 text-sm text-white/60 font-mono tabular-nums">
                      {copy.albumLabel} · {Math.min(40, allTracks.length)} {copy.songs}
                    </p>
                  </button>
                </div>
              </>
            ) : (
              /* Opened Collection Detail View */
              <div className="flex flex-col gap-7">
                <button
                  type="button"
                  data-tv-focusable="true"
                  data-tv-initial="library"
                  onClick={() => setOpenCollectionId(null)}
                  className="self-start flex items-center gap-2.5 px-4 py-2.5 rounded-xl bg-white/10 hover:bg-white/20 text-base font-medium text-white transition-colors"
                >
                  <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                  <span>{copy.backToLibrary}</span>
                </button>

                <div className="flex flex-col sm:flex-row items-center sm:items-end gap-7">
                  <div className="h-40 w-40 lg:h-48 lg:w-48 shrink-0 overflow-hidden rounded-2xl shadow-2xl shadow-black/60 border border-white/10">
                    {activeCollection.kind === 'favorites' ? (
                      <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-[#2B1F4C] via-[#1C1433] to-[#120D22]">
                        <Heart className="h-16 w-16 text-[#FB7185] fill-current" aria-hidden="true" />
                      </div>
                    ) : activeCollection.kind === 'offline' ? (
                      <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-[#0F2B28] via-[#0B1E1D] to-[#081314]">
                        <WifiOff className="h-16 w-16 text-[#34D399]" aria-hidden="true" />
                      </div>
                    ) : activeCollection.kind === 'recent' ? (
                      <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-[#232042] via-[#16142B] to-[#0D0C1A]">
                        <Disc3 className="h-16 w-16 text-[#C4B5FD]" aria-hidden="true" />
                      </div>
                    ) : (
                      <TvPlaylistMosaic mosaic={activeCollection.mosaic} alt={activeCollection.title} />
                    )}
                  </div>
                  <div className="min-w-0 flex-1 text-center sm:text-left">
                    <h1 className="font-display text-3xl lg:text-5xl font-bold text-white truncate">
                      {activeCollection.title}
                    </h1>
                    <p className="mt-2 text-base text-white/65 font-mono tabular-nums">
                      {activeCollection.subtitle}
                    </p>
                    {activeCollection.tracks.length > 0 && (
                      <div className="mt-5 flex flex-wrap items-center justify-center sm:justify-start gap-3">
                        <button
                          type="button"
                          data-tv-focusable="true"
                          onClick={() =>
                            handlePlayFromTv(activeCollection.tracks[0], activeCollection.tracks, false)
                          }
                          className="flex items-center gap-2 px-6 py-2.5 rounded-xl bg-white hover:bg-white/90 text-[#090611] text-base font-semibold whitespace-nowrap"
                        >
                          <Play className="h-4 w-4 fill-current" aria-hidden="true" />
                          <span>{copy.playAll}</span>
                        </button>
                        <button
                          type="button"
                          data-tv-focusable="true"
                          onClick={() => {
                            const pick =
                              activeCollection.tracks[
                                Math.floor(Math.random() * activeCollection.tracks.length)
                              ];
                            if (!shuffle) onToggleShuffle();
                            handlePlayFromTv(pick, activeCollection.tracks, false);
                          }}
                          className="flex items-center gap-2 px-5 py-2.5 rounded-xl bg-white/12 hover:bg-white/20 text-white text-base font-medium whitespace-nowrap"
                        >
                          <Shuffle className="h-4 w-4" aria-hidden="true" />
                          <span>{copy.shufflePlay}</span>
                        </button>
                      </div>
                    )}
                  </div>
                </div>

                {activeCollection.tracks.length === 0 ? (
                  <p className="py-12 text-xl text-white/55">{copy.emptyLibrary}</p>
                ) : (
                  <div className="flex flex-col gap-2">
                    {activeCollection.tracks.map((track, idx) => {
                      const active = currentTrack?.id === track.id;
                      return (
                        <div
                          key={`${activeCollection.id}-${track.id}-${idx}`}
                          className={`tv-cv-row flex items-center gap-2 rounded-2xl px-3 py-2 transition-colors min-h-[76px] ${
                            active
                              ? 'bg-white/[0.14] ring-1 ring-white/40'
                              : 'bg-white/[0.04] hover:bg-white/[0.09]'
                          }`}
                        >
                          <button
                            type="button"
                            data-tv-focusable="true"
                            onClick={() =>
                              handlePlayFromTv(track, activeCollection.tracks, false)
                            }
                            className="flex flex-1 min-w-0 items-center gap-5 rounded-xl px-2 py-1 text-left"
                          >
                            <span className="w-8 flex items-center justify-center font-mono text-base tabular-nums text-white/50 shrink-0">
                              {active && isPlaying ? (
                                <TvEqualizerBars playing reducedMotion={preferences.reducedMotion || isLowPower} className="text-white" />
                              ) : (
                                idx + 1
                              )}
                            </span>
                            <TvCoverArt
                              src={track.coverUrl}
                              alt={track.title}
                              className="h-14 w-14 rounded-xl shrink-0"
                            />
                            <div className="min-w-0 flex-1">
                              <p className="truncate text-lg font-semibold text-white">{track.title}</p>
                              <p className="truncate text-sm text-white/60">
                                {track.artist}
                                {track.album ? ` · ${track.album}` : ''}
                              </p>
                            </div>
                            <span className="font-mono text-base tabular-nums text-white/55 shrink-0 pr-1">
                              {formatDuration(track.durationSec)}
                            </span>
                          </button>
                          <div className="flex items-center gap-1 shrink-0 pr-1">
                            <button
                              type="button"
                              data-tv-focusable="true"
                              onClick={() => handleOpenArtistView(track.artist, track.artistBrowseId)}
                              title={copy.viewArtist}
                              aria-label={copy.viewArtist}
                              className="flex h-10 w-10 items-center justify-center rounded-xl bg-white/[0.06] hover:bg-white/[0.18] text-white/80 hover:text-white transition-colors"
                            >
                              <UserRound className="h-4 w-4" aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              data-tv-focusable="true"
                              onClick={() => handlePlayNextWithOsd(track)}
                              title={copy.playNext}
                              aria-label={copy.playNext}
                              className="flex h-10 w-10 items-center justify-center rounded-xl bg-white/[0.06] hover:bg-white/[0.18] text-white/80 hover:text-white transition-colors"
                            >
                              <ArrowUpToLine className="h-4 w-4" aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              data-tv-focusable="true"
                              onClick={() => handleAddQueueWithOsd(track)}
                              title={copy.addToQueue}
                              aria-label={copy.addToQueue}
                              className="flex h-10 w-10 items-center justify-center rounded-xl bg-white/[0.06] hover:bg-white/[0.18] text-white/80 hover:text-white transition-colors"
                            >
                              <ListPlus className="h-4 w-4" aria-hidden="true" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* NOW PLAYING STAGE — Cinematic full-bleed (quiet = pure Reference Photo 5; moving = controls + optional boxless karaoke) */}
        {tab === 'nowplaying' && (
          <div className="max-w-[1800px] mx-auto h-full min-h-0 flex flex-col justify-end relative">
            {!currentTrack ? (
              <div className="my-auto w-full text-center flex flex-col items-center gap-6">
                <Music className="h-16 w-16 text-white/40" aria-hidden="true" />
                <p className="text-2xl text-white/75">{copy.nothingPlaying}</p>
                <button
                  type="button"
                  data-tv-focusable="true"
                  data-tv-initial="nowplaying"
                  onClick={() => setTab('home')}
                  className="px-7 py-3.5 rounded-xl bg-white text-[#090611] text-lg font-semibold"
                >
                  {copy.home}
                </button>
              </div>
            ) : (
              <>
                {/* Isolated lyrics renderer so exact playback ticks don't re-render the rest of TV Mode */}
                {showLyricsOnStage && (
                  <TvNowPlayingLyricsStage
                    isClipActiveOnStage={isClipActiveOnStage}
                    lyricsLoading={lyricsLoading}
                    lyricsPayload={lyricsPayload}
                    parsedLines={parsedLines}
                    plainLines={plainLines}
                    durationSec={durationSec}
                    globalLyricOffsetSec={globalLyricOffsetSec}
                    isPlaying={isPlaying}
                    playbackRate={playbackRate}
                    preferences={preferences}
                    dominantRgb={dominantRgb}
                    loadingLabel={copy.loadingLyrics}
                    instrumentalLabel={copy.instrumental}
                    noLyricsLabel={copy.noLyrics}
                    onSeek={onSeek}
                  />
                )}

                {/* Bottom-Left Cinematic Track Identity Anchor with subtle OLED burn-in shift when idle */}
                <div
                  className="flex flex-col pt-4 transition-transform duration-1000"
                  style={
                    isStageIdle && (burnInOffset.x !== 0 || burnInOffset.y !== 0)
                      ? { transform: `translate3d(${burnInOffset.x}px, ${burnInOffset.y}px, 0)` }
                      : undefined
                  }
                >
                  <div
                    className={`flex items-end transition-[gap] duration-500 ${
                      isStageIdle ? 'gap-4 lg:gap-5' : 'gap-6 lg:gap-8'
                    }`}
                  >
                    <div
                      className={`shrink-0 overflow-hidden shadow-2xl shadow-black/75 border border-white/15 transition-[width,height,border-radius] duration-500 ${
                        isStageIdle
                          ? 'h-14 w-14 sm:h-16 sm:w-16 lg:h-[72px] lg:w-[72px] rounded-xl'
                          : 'h-24 w-24 sm:h-28 sm:w-28 lg:h-32 lg:w-32 rounded-2xl'
                      }`}
                    >
                      <TvCoverArt
                        src={currentTrack.coverUrl}
                        alt={currentTrack.title}
                        className="h-full w-full"
                        hd
                        eager
                      />
                    </div>
                    <div className="min-w-0 pb-0.5">
                      <h1
                        className={`font-display font-bold tracking-tight text-white leading-[1.06] drop-shadow-[0_4px_24px_rgba(0,0,0,0.75)] truncate transition-[font-size] duration-500 ${
                          isStageIdle
                            ? 'text-xl sm:text-2xl lg:text-3xl'
                            : 'text-3xl sm:text-5xl lg:text-6xl'
                        }`}
                      >
                        {currentTrack.title}
                      </h1>
                      <button
                        type="button"
                        data-tv-focusable="true"
                        onClick={() =>
                          handleOpenArtistView(currentTrack.artist, currentTrack.artistBrowseId)
                        }
                        className={`block max-w-full text-left font-medium text-white/75 hover:text-white drop-shadow-[0_2px_12px_rgba(0,0,0,0.75)] truncate rounded-lg px-1 -ml-1 transition-[font-size,margin,color] duration-500 ${
                          isStageIdle
                            ? 'mt-0.5 text-sm lg:text-base'
                            : 'mt-1.5 text-lg sm:text-xl lg:text-2xl'
                        }`}
                      >
                        {currentTrack.artist}
                      </button>
                    </div>
                  </div>

                  {/* Interactive Playback Controls — collapse height when idle so the badge hugs the bottom corner */}
                  <div
                    className={`flex flex-col gap-4 transition-[max-height,opacity,transform,margin] duration-500 overflow-hidden ${
                      controlsVisible
                        ? 'max-h-[220px] mt-6 opacity-100 translate-y-0 pointer-events-auto'
                        : 'max-h-0 mt-0 opacity-0 translate-y-3 pointer-events-none'
                    }`}
                  >
                    <TvNowPlayingProgressRow
                      durationSec={durationSec}
                      controlsVisible={controlsVisible}
                      onSeek={onSeek}
                      seekLabel={preferences.language === 'en' ? 'Playback progress' : 'Progreso de reproducción'}
                    />

                    <div className="flex flex-wrap items-center justify-between gap-4">
                      <div className="flex items-center gap-2.5">
                        <button
                          type="button"
                          data-tv-focusable="true"
                          onClick={onToggleShuffle}
                          aria-label="Aleatorio"
                          aria-pressed={shuffle}
                          className={`h-11 w-11 rounded-full flex items-center justify-center transition-colors ${
                            shuffle
                              ? 'bg-white text-[#090611]'
                              : 'bg-white/12 text-white/85 hover:bg-white/22'
                          }`}
                        >
                          <Shuffle className="h-4 w-4" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          data-tv-focusable="true"
                          onClick={onPrev}
                          aria-label="Anterior"
                          className="h-12 w-12 rounded-full bg-white/12 hover:bg-white/22 text-white flex items-center justify-center transition-colors"
                        >
                          <SkipBack className="h-5 w-5 fill-current" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          data-tv-focusable="true"
                          data-tv-initial="nowplaying"
                          onClick={onTogglePlay}
                          aria-label={isPlaying ? copy.pause : copy.play}
                          className="h-14 w-14 rounded-full bg-white text-[#090611] hover:bg-white/90 flex items-center justify-center shadow-xl shadow-black/50 transition-colors"
                        >
                          {isPlaying ? (
                            <Pause className="h-6 w-6 fill-current" aria-hidden="true" />
                          ) : (
                            <Play className="h-6 w-6 fill-current ml-0.5" aria-hidden="true" />
                          )}
                        </button>
                        <button
                          type="button"
                          data-tv-focusable="true"
                          onClick={onNext}
                          aria-label="Siguiente"
                          className="h-12 w-12 rounded-full bg-white/12 hover:bg-white/22 text-white flex items-center justify-center transition-colors"
                        >
                          <SkipForward className="h-5 w-5 fill-current" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          data-tv-focusable="true"
                          onClick={onCycleRepeat}
                          aria-label="Repetir"
                          className={`h-11 w-11 rounded-full flex items-center justify-center transition-colors ${
                            repeatMode !== 'off'
                              ? 'bg-white text-[#090611]'
                              : 'bg-white/12 text-white/85 hover:bg-white/22'
                          }`}
                        >
                          {repeatMode === 'one' ? (
                            <Repeat1 className="h-4 w-4" aria-hidden="true" />
                          ) : (
                            <Repeat className="h-4 w-4" aria-hidden="true" />
                          )}
                        </button>
                      </div>

                      <div className="flex items-center gap-2.5">
                        <button
                          type="button"
                          data-tv-focusable="true"
                          onClick={() => {
                            const wasFav = isFavorite;
                            onToggleFavorite(currentTrack);
                            showOsd(
                              wasFav ? copy.favRemoved : copy.favAdded,
                              <Heart className={`h-5 w-5 ${wasFav ? '' : 'fill-current text-rose-300'}`} aria-hidden="true" />,
                            );
                          }}
                          aria-label="Favorito"
                          aria-pressed={isFavorite}
                          className={`h-11 w-11 rounded-full flex items-center justify-center transition-colors ${
                            isFavorite
                              ? 'bg-rose-500/35 text-rose-200'
                              : 'bg-white/12 text-white/85 hover:bg-white/22'
                          }`}
                        >
                          <Heart
                            className={`h-4 w-4 ${isFavorite ? 'fill-current' : ''}`}
                            aria-hidden="true"
                          />
                        </button>
                        {videoClipId && !isLowPower && (
                          <button
                            type="button"
                            data-tv-focusable="true"
                            onClick={() => {
                              setVideoClipEnabled((prev) => {
                                const next = !prev;
                                showOsd(
                                  next ? copy.clipsOn : copy.clipsOff,
                                  next ? <Film className="h-5 w-5" aria-hidden="true" /> : <ImageIcon className="h-5 w-5" aria-hidden="true" />,
                                );
                                return next;
                              });
                            }}
                            aria-pressed={videoClipEnabled}
                            className={`px-4 h-11 rounded-full text-sm font-medium flex items-center gap-2 transition-colors whitespace-nowrap ${
                              videoClipEnabled
                                ? 'bg-white text-[#090611]'
                                : 'bg-white/12 text-white hover:bg-white/22'
                            }`}
                          >
                            {videoClipEnabled ? (
                              <Film className="h-4 w-4" aria-hidden="true" />
                            ) : (
                              <ImageIcon className="h-4 w-4" aria-hidden="true" />
                            )}
                            <span>
                              {videoClipEnabled
                                ? 'Clip'
                                : preferences.language === 'en'
                                  ? 'Cover'
                                  : 'Portada'}
                            </span>
                          </button>
                        )}
                        <button
                          ref={queueButtonRef}
                          type="button"
                          data-tv-focusable="true"
                          onClick={() => setQueueOpen(true)}
                          aria-expanded={queueOpen}
                          className={`px-4 h-11 rounded-full text-sm font-medium flex items-center gap-2 transition-colors whitespace-nowrap ${
                            queueOpen
                              ? 'bg-white text-[#090611]'
                              : 'bg-white/12 text-white hover:bg-white/22'
                          }`}
                        >
                          <ListMusic className="h-4 w-4" aria-hidden="true" />
                          <span>{copy.queue}</span>
                        </button>
                        <button
                          type="button"
                          data-tv-focusable="true"
                          onClick={() => setScreensaverActive(true)}
                          title={copy.screensaver}
                          aria-label={copy.screensaver}
                          className="h-11 w-11 rounded-full bg-white/12 hover:bg-white/22 text-white flex items-center justify-center transition-colors"
                        >
                          <Sparkles className="h-4 w-4" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          data-tv-focusable="true"
                          onClick={() => setShowLyricsOnStage((prev) => !prev)}
                          aria-pressed={showLyricsOnStage}
                          className={`px-4 h-11 rounded-full text-sm font-medium flex items-center gap-2 transition-colors whitespace-nowrap ${
                            showLyricsOnStage
                              ? 'bg-white text-[#090611]'
                              : 'bg-white/12 text-white hover:bg-white/22'
                          }`}
                        >
                          <MicVocal className="h-4 w-4" aria-hidden="true" />
                          <span>{showLyricsOnStage ? copy.hideLyrics : copy.lyrics}</span>
                        </button>
                        <button
                          type="button"
                          data-tv-focusable="true"
                          onClick={onToggleMute}
                          aria-label={muted ? 'Activar sonido' : 'Silenciar'}
                          className="h-11 w-11 rounded-full bg-white/12 hover:bg-white/22 text-white flex items-center justify-center transition-colors"
                        >
                          {muted || volume <= 0.01 ? (
                            <VolumeX className="h-4 w-4" aria-hidden="true" />
                          ) : (
                            <Volume2 className="h-4 w-4" aria-hidden="true" />
                          )}
                        </button>
                        <input
                          type="range"
                          data-tv-focusable="true"
                          min={0}
                          max={1}
                          step={0.05}
                          value={muted ? 0 : volume}
                          onChange={(e) => onChangeVolume(Number(e.target.value))}
                          aria-label="Volumen"
                          className="hidden sm:block w-24 h-1.5 accent-white cursor-pointer"
                        />
                      </div>
                    </div>
                    {nextUpTrack && (
                      <div className="flex items-center justify-end">
                        <p className="truncate text-xs lg:text-sm text-white/55 max-w-md">
                          <span className="font-semibold text-white/75">{copy.nextLabel}:</span>{' '}
                          {nextUpTrack.title} · {nextUpTrack.artist}
                        </p>
                      </div>
                    )}
                  </div>
                </div>
              </>
            )}
          </div>
        )}
      </main>

      {/* Bottom Mini Transport Strip (only outside Now Playing) */}
      {tab !== 'nowplaying' && currentTrack && (
        <footer className={`fixed bottom-0 inset-x-0 z-30 border-t border-white/10 ${tvPadX} py-3.5 ${
          isLowPower ? 'bg-[#08060D]/98' : 'bg-[#08060D]/94 backdrop-blur-sm'
        }`}>
          <TvMiniProgressBar durationSec={durationSec} />
          <div className="max-w-[1800px] mx-auto flex items-center justify-between gap-6">
            <button
              type="button"
              data-tv-focusable="true"
              onClick={openNowPlayingStage}
              className="flex items-center gap-4 min-w-0 rounded-xl p-1.5 -ml-1.5 hover:bg-white/10 transition-colors text-left"
            >
              <TvCoverArt
                src={currentTrack.coverUrl}
                alt={currentTrack.title}
                className="h-12 w-12 rounded-lg shrink-0"
              />
              <div className="min-w-0">
                <p className="truncate text-base font-semibold text-white max-w-[340px]">
                  {currentTrack.title}
                </p>
                <p className="truncate text-sm text-white/60 max-w-[340px]">
                  {currentTrack.artist}
                </p>
              </div>
            </button>

            <div className="flex items-center gap-2.5 shrink-0">
              <button
                type="button"
                data-tv-focusable="true"
                onClick={onPrev}
                aria-label="Anterior"
                className="h-10 w-10 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center"
              >
                <SkipBack className="h-4 w-4 fill-current" aria-hidden="true" />
              </button>
              <button
                type="button"
                data-tv-focusable="true"
                onClick={onTogglePlay}
                aria-label={isPlaying ? copy.pause : copy.play}
                className="h-11 w-11 rounded-full bg-white text-[#090611] hover:bg-white/90 flex items-center justify-center"
              >
                {isPlaying ? (
                  <Pause className="h-5 w-5 fill-current" aria-hidden="true" />
                ) : (
                  <Play className="h-5 w-5 fill-current ml-0.5" aria-hidden="true" />
                )}
              </button>
              <button
                type="button"
                data-tv-focusable="true"
                onClick={onNext}
                aria-label="Siguiente"
                className="h-10 w-10 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center"
              >
                <SkipForward className="h-4 w-4 fill-current" aria-hidden="true" />
              </button>
              <button
                type="button"
                data-tv-focusable="true"
                onClick={openNowPlayingStage}
                className="px-4 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-sm font-medium text-white whitespace-nowrap"
              >
                {copy.openStage}
              </button>
            </div>
          </div>
        </footer>
      )}

      {/* TV Settings Overlay (top-right gear button) */}
      {settingsOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={copy.tvSettingsTitle}
          className={`fixed inset-0 z-[170] flex items-center justify-center p-6 ${
            isLowPower ? 'bg-black/84' : 'bg-black/74 backdrop-blur-sm'
          }`}
          onClick={() => setSettingsOpen(false)}
        >
          <div
            ref={settingsDialogRef}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-xl max-h-[90vh] overflow-y-auto tv-no-scrollbar rounded-3xl bg-[#110D1B]/97 border border-white/15 shadow-2xl shadow-black/70 p-7 flex flex-col gap-5"
          >
            <div className="flex items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                <Settings className="h-6 w-6 text-white/85" aria-hidden="true" />
                <h2 className="font-display text-2xl font-bold text-white">
                  {copy.tvSettingsTitle}
                </h2>
              </div>
              <button
                type="button"
                data-tv-focusable="true"
                onClick={() => setSettingsOpen(false)}
                aria-label={copy.close}
                className="flex h-10 w-10 items-center justify-center rounded-xl bg-white/10 hover:bg-white/20 text-white transition-colors"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>

            {/* Account Card */}
            <div className="flex items-center justify-between gap-4 rounded-2xl bg-white/[0.06] border border-white/10 px-5 py-4">
              {currentUser ? (
                <>
                  <div className="flex items-center gap-3 min-w-0">
                    {currentUser.photoURL ? (
                      <img
                        src={currentUser.photoURL}
                        alt=""
                        referrerPolicy="no-referrer"
                        className="h-10 w-10 rounded-full object-cover shrink-0 border border-white/15"
                      />
                    ) : (
                      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white/15 text-sm font-bold text-white">
                        {(currentUser.displayName || currentUser.email || 'M').slice(0, 1).toUpperCase()}
                      </div>
                    )}
                    <div className="min-w-0">
                      <p className="truncate text-base font-semibold text-white">
                        {currentUser.displayName || currentUser.email}
                      </p>
                      {currentUser.email && currentUser.displayName && (
                        <p className="truncate text-xs text-white/55">{currentUser.email}</p>
                      )}
                    </div>
                  </div>
                  <button
                    type="button"
                    data-tv-focusable="true"
                    onClick={() => {
                      setSettingsOpen(false);
                      onLogout();
                    }}
                    className="flex items-center gap-2 px-4 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-sm font-medium text-white shrink-0 transition-colors"
                  >
                    <LogOut className="h-4 w-4" aria-hidden="true" />
                    <span>{preferences.language === 'en' ? 'Sign out' : 'Cerrar sesión'}</span>
                  </button>
                </>
              ) : (
                <>
                  <div className="min-w-0">
                    <p className="text-base font-semibold text-white">
                      {preferences.language === 'en' ? 'No account linked' : 'Sin cuenta conectada'}
                    </p>
                    <p className="text-xs text-white/55">
                      {preferences.language === 'en'
                        ? 'Scan a QR code with your phone'
                        : 'Escanea un código QR con tu móvil'}
                    </p>
                  </div>
                  <button
                    type="button"
                    data-tv-focusable="true"
                    onClick={() => {
                      setSettingsOpen(false);
                      setForceQrOpen(true);
                    }}
                    className="flex items-center gap-2 px-4 py-2 rounded-xl bg-white hover:bg-white/90 text-sm font-semibold text-[#090611] shrink-0 transition-colors"
                  >
                    <QrCode className="h-4 w-4" aria-hidden="true" />
                    <span>{preferences.language === 'en' ? 'Sign in with QR' : 'Entrar con QR'}</span>
                  </button>
                </>
              )}
            </div>

            <div className="flex flex-col gap-3">
              {/* Language */}
              <div className="flex items-center justify-between gap-4 rounded-2xl bg-white/[0.05] px-5 py-4">
                <span className="text-base font-medium text-white">{copy.language}</span>
                <div className="flex items-center gap-2">
                  {(['es', 'en'] as const).map((lang) => (
                    <button
                      key={lang}
                      type="button"
                      data-tv-focusable="true"
                      onClick={() => onUpdatePreferences({ language: lang })}
                      className={`px-4 py-2 rounded-xl text-sm font-semibold transition-colors ${
                        preferences.language === lang
                          ? 'bg-white text-[#090611]'
                          : 'bg-white/10 text-white/80 hover:bg-white/20'
                      }`}
                    >
                      {lang === 'es' ? 'Español' : 'English'}
                    </button>
                  ))}
                </div>
              </div>

              {/* Lyrics Size */}
              <div className="flex items-center justify-between gap-4 rounded-2xl bg-white/[0.05] px-5 py-4">
                <span className="text-base font-medium text-white">{copy.lyricsSize}</span>
                <div className="flex items-center gap-2">
                  {(
                    [
                      { id: 'normal', label: copy.sizeSm },
                      { id: 'large', label: copy.sizeMd },
                      { id: 'cinema', label: copy.sizeLg },
                    ] as const
                  ).map((sz) => (
                    <button
                      key={sz.id}
                      type="button"
                      data-tv-focusable="true"
                      onClick={() => onUpdatePreferences({ lyricsFontSize: sz.id })}
                      className={`px-3.5 py-2 rounded-xl text-sm font-semibold transition-colors ${
                        preferences.lyricsFontSize === sz.id
                          ? 'bg-white text-[#090611]'
                          : 'bg-white/10 text-white/80 hover:bg-white/20'
                      }`}
                    >
                      {sz.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Adaptive Lyrics Color */}
              <button
                type="button"
                data-tv-focusable="true"
                onClick={() =>
                  onUpdatePreferences({ lyricsAdaptiveColor: !preferences.lyricsAdaptiveColor })
                }
                className="flex items-center justify-between gap-4 rounded-2xl bg-white/[0.05] hover:bg-white/[0.09] px-5 py-4 text-left transition-colors"
              >
                <span className="text-base font-medium text-white">{copy.adaptiveColor}</span>
                <span
                  className={`px-3.5 py-1.5 rounded-xl text-sm font-semibold ${
                    preferences.lyricsAdaptiveColor
                      ? 'bg-white text-[#090611]'
                      : 'bg-white/10 text-white/70'
                  }`}
                >
                  {preferences.lyricsAdaptiveColor ? copy.on : copy.off}
                </span>
              </button>

              {/* Background music videos toggle (helps low-RAM Smart TVs save CPU) */}
              <button
                type="button"
                data-tv-focusable="true"
                onClick={() => setVideoClipEnabled((prev) => !prev)}
                className="flex items-center justify-between gap-4 rounded-2xl bg-white/[0.05] hover:bg-white/[0.09] px-5 py-4 text-left transition-colors"
              >
                <span className="text-base font-medium text-white">{copy.videoClips}</span>
                <span
                  className={`px-3.5 py-1.5 rounded-xl text-sm font-semibold ${
                    videoClipEnabled
                      ? 'bg-white text-[#090611]'
                      : 'bg-white/10 text-white/70'
                  }`}
                >
                  {videoClipEnabled ? copy.on : copy.off}
                </span>
              </button>

              {/* Clip sync fine-tuner (auto-aligned with YouTube captions when available) */}
              {videoClipId && videoClipEnabled && !isLowPower && (
                <div className="flex flex-col gap-3 rounded-2xl bg-white/[0.05] px-5 py-4">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-medium text-white">
                      {preferences.language === 'en' ? 'Video clip sync' : 'Ajuste del videoclip'}
                    </span>
                    <span className="font-mono text-xs tabular-nums text-white/75">
                      {effectiveClipOffsetSec > 0 ? `+${effectiveClipOffsetSec}s` : `${effectiveClipOffsetSec}s`}
                      {clipSyncSource === 'captions'
                        ? preferences.language === 'en'
                          ? ' · auto'
                          : ' · auto'
                        : clipSyncSource === 'manual'
                          ? preferences.language === 'en'
                            ? ' · manual'
                            : ' · manual'
                          : ''}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {([-2, -0.5, 0.5, 2] as const).map((delta) => (
                      <button
                        key={delta}
                        type="button"
                        data-tv-focusable="true"
                        onClick={() => updateManualClipOffset(videoClipId, effectiveClipOffsetSec + delta)}
                        className="px-3 py-1.5 rounded-xl text-xs font-semibold bg-white/10 text-white/85 hover:bg-white/20 transition-colors tabular-nums"
                      >
                        {delta > 0 ? `+${delta}s` : `${delta}s`}
                      </button>
                    ))}
                    <button
                      type="button"
                      data-tv-focusable="true"
                      onClick={() => updateManualClipOffset(videoClipId, null)}
                      className="px-3 py-1.5 rounded-xl text-xs font-semibold bg-white/10 text-white/75 hover:bg-white/20 transition-colors"
                    >
                      Auto
                    </button>
                  </div>
                </div>
              )}

              {/* Sleep Timer */}
              <div className="flex flex-col gap-3 rounded-2xl bg-white/[0.05] px-5 py-4">
                <div className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-2 text-base font-medium text-white">
                    <Moon className="h-4 w-4 text-white/75" aria-hidden="true" />
                    <span>{copy.sleepTimer}</span>
                  </span>
                  {sleepEndMs && (
                    <span className="font-mono text-xs tabular-nums text-white/70">
                      {formatSleepTimerRemaining(sleepRemainingMs)}
                    </span>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {SLEEP_TIMER_OPTIONS.map((mins) => (
                    <button
                      key={mins}
                      type="button"
                      data-tv-focusable="true"
                      onClick={() => setSleepTimer(mins)}
                      className={`px-3.5 py-2 rounded-xl text-sm font-semibold transition-colors ${
                        sleepMinutes === mins
                          ? 'bg-white text-[#090611]'
                          : 'bg-white/10 text-white/80 hover:bg-white/20'
                      }`}
                    >
                      {mins === 0 ? copy.off : `${mins} min`}
                    </button>
                  ))}
                </div>
              </div>

              {/* TV Performance Mode (for low-RAM Smart TVs / Fire TV sticks) */}
              <div className="flex items-center justify-between gap-4 rounded-2xl bg-white/[0.05] px-5 py-4">
                <span className="flex items-center gap-2 text-base font-medium text-white">
                  <Zap className="h-4 w-4 text-white/75" aria-hidden="true" />
                  <span>{copy.performanceMode}</span>
                </span>
                <div className="flex items-center gap-2">
                  {(
                    [
                      { id: 'balanced', label: copy.perfBalanced },
                      { id: 'performance', label: copy.perfHigh },
                    ] as const
                  ).map((mode) => (
                    <button
                      key={mode.id}
                      type="button"
                      data-tv-focusable="true"
                      onClick={() => setPerformanceMode(mode.id)}
                      className={`px-3.5 py-2 rounded-xl text-sm font-semibold transition-colors whitespace-nowrap ${
                        performanceMode === mode.id
                          ? 'bg-white text-[#090611]'
                          : 'bg-white/10 text-white/80 hover:bg-white/20'
                      }`}
                    >
                      {mode.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Infinite Radio */}
              <button
                type="button"
                data-tv-focusable="true"
                onClick={() => {
                  setInfiniteRadio((prev) => {
                    const next = !prev;
                    showOsd(
                      next ? copy.radioOn : copy.radioOff,
                      <Radio className="h-5 w-5" aria-hidden="true" />,
                    );
                    return next;
                  });
                }}
                className="flex items-center justify-between gap-4 rounded-2xl bg-white/[0.05] hover:bg-white/[0.09] px-5 py-4 text-left transition-colors"
              >
                <span className="flex items-center gap-3 text-base font-medium text-white">
                  <Radio className="h-4 w-4 text-white/75" aria-hidden="true" />
                  <span>{copy.infiniteRadio}</span>
                </span>
                <span
                  className={`px-3.5 py-1.5 rounded-xl text-sm font-semibold ${
                    infiniteRadio
                      ? 'bg-white text-[#090611]'
                      : 'bg-white/10 text-white/70'
                  }`}
                >
                  {infiniteRadio ? copy.on : copy.off}
                </span>
              </button>

              {/* OLED Screensaver Timer */}
              <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl bg-white/[0.05] px-5 py-4">
                <span className="flex items-center gap-3 text-base font-medium text-white">
                  <Sparkles className="h-4 w-4 text-white/75" aria-hidden="true" />
                  <span>{copy.screensaver}</span>
                </span>
                <div className="flex items-center gap-2">
                  {SCREENSAVER_OPTIONS.map((mins) => (
                    <button
                      key={`ss-${mins}`}
                      type="button"
                      data-tv-focusable="true"
                      onClick={() => setScreensaverMinutes(mins)}
                      className={`px-3.5 py-2 rounded-xl text-sm font-semibold transition-colors whitespace-nowrap ${
                        screensaverMinutes === mins
                          ? 'bg-white text-[#090611]'
                          : 'bg-white/10 text-white/80 hover:bg-white/20'
                      }`}
                    >
                      {mins === 0 ? copy.off : `${mins}m`}
                    </button>
                  ))}
                </div>
              </div>

              {/* Reduced Motion */}
              <button
                type="button"
                data-tv-focusable="true"
                onClick={() => onUpdatePreferences({ reducedMotion: !preferences.reducedMotion })}
                className="flex items-center justify-between gap-4 rounded-2xl bg-white/[0.05] hover:bg-white/[0.09] px-5 py-4 text-left transition-colors"
              >
                <span className="text-base font-medium text-white">{copy.reducedMotion}</span>
                <span
                  className={`px-3.5 py-1.5 rounded-xl text-sm font-semibold ${
                    preferences.reducedMotion
                      ? 'bg-white text-[#090611]'
                      : 'bg-white/10 text-white/70'
                  }`}
                >
                  {preferences.reducedMotion ? copy.on : copy.off}
                </span>
              </button>

              {/* In-app TV APK Updates (no need to re-enter Downloader code) */}
              <TvUpdateSettingsCard
                language={preferences.language}
                update={tvUpdate}
                onOpenUpdateModal={() => {
                  setSettingsOpen(false);
                  setTvUpdateModalOpen(true);
                }}
              />
            </div>

            <div className={`flex flex-wrap items-center gap-3 pt-1 border-t border-white/10 ${canExitTvMode ? 'justify-between' : 'justify-end'}`}>
              {canExitTvMode && (
                <button
                  type="button"
                  data-tv-focusable="true"
                  onClick={() => {
                    setSettingsOpen(false);
                    onOpenFullSettings();
                  }}
                  className="px-5 py-2.5 rounded-xl bg-white/10 hover:bg-white/20 text-sm lg:text-base font-medium text-white transition-colors"
                >
                  {copy.allSettings}
                </button>
              )}
              <button
                type="button"
                data-tv-focusable="true"
                onClick={() => setSettingsOpen(false)}
                className="px-6 py-2.5 rounded-xl bg-white hover:bg-white/90 text-sm lg:text-base font-semibold text-[#090611] transition-colors"
              >
                {copy.close}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Spotify-TV Up Next Queue Drawer */}
      <TvQueueDrawer
        open={queueOpen && tab === 'nowplaying'}
        drawerRef={queueDrawerRef}
        currentTrack={currentTrack}
        upcomingTracks={upcomingQueueTracks}
        fullQueue={effectiveQueue}
        isPlaying={isPlaying}
        reducedMotion={preferences.reducedMotion || isLowPower}
        lowPower={isLowPower}
        infiniteRadio={infiniteRadio}
        title={copy.queueTitle}
        nowPlayingLabel={copy.upNext}
        upNextLabel={copy.queue}
        emptyLabel={copy.queueEmpty}
        closeLabel={copy.close}
        playNextLabel={copy.playNext}
        removeLabel={copy.removeFromQueue}
        clearLabel={copy.clearQueue}
        savePlaylistLabel={copy.saveAsPlaylist}
        radioLabel={copy.infiniteRadio}
        artistLabel={copy.viewArtist}
        onClose={() => setQueueOpen(false)}
        onSelectTrack={(track, q) => {
          handlePlayFromTv(track, q, true);
          setQueueOpen(false);
        }}
        onMoveToNext={handlePlayNextWithOsd}
        onRemoveTrack={(trackId) => onRemoveFromQueue?.(trackId)}
        onClearQueue={() => {
          onClearQueue?.();
          showOsd(copy.clearedQueue, <ListMusic className="h-5 w-5" aria-hidden="true" />);
        }}
        onSaveAsPlaylist={() => {
          if (effectiveQueue.length > 0) {
            onSaveQueueAsPlaylist?.(effectiveQueue);
            showOsd(copy.savedPlaylist, <ListPlus className="h-5 w-5" aria-hidden="true" />);
          }
        }}
        onToggleInfiniteRadio={() => {
          setInfiniteRadio((prev) => {
            const next = !prev;
            showOsd(next ? copy.radioOn : copy.radioOff, <Radio className="h-5 w-5" aria-hidden="true" />);
            return next;
          });
        }}
        onOpenArtist={handleOpenArtistView}
      />

      {/* Pure OLED Ambient Screensaver Overlay */}
      <TvScreensaverOverlay
        active={screensaverActive}
        track={currentTrack}
        isPlaying={isPlaying}
        parsedLines={parsedLines}
        globalLyricOffsetSec={globalLyricOffsetSec}
        language={preferences.language}
        reducedMotion={preferences.reducedMotion || isLowPower}
        onDismiss={() => {
          setScreensaverActive(false);
          resetScreensaverTimer();
        }}
      />

      {/* Spotify-style QR Sign-In Screen when opening MeloDix TV signed out */}
      {showQrGate && (
        <TvQrLoginScreen
          language={preferences.language}
          onSkip={() => {
            setQrDismissed(true);
            setForceQrOpen(false);
          }}
          onAuthenticated={() => {
            setQrDismissed(false);
            setForceQrOpen(false);
          }}
          onExitTvMode={onExitTvMode}
          canExitTvMode={canExitTvMode}
        />
      )}

      {/* Remote-friendly TV APK Update Modal */}
      <TvUpdateModal
        open={tvUpdateModalOpen && !showQrGate}
        language={preferences.language}
        update={tvUpdate}
        onClose={() => {
          setTvUpdateModalOpen(false);
          setTvUpdateDismissed(true);
        }}
      />
    </div>
  );
}
