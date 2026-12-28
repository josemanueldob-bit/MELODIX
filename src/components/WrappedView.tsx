/*
 * SPDX-License-Identifier: GPL-3.0-or-later
 * Copyright (C) 2026 Colaboradores de MeloDix
 */

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type MouseEvent,
  type TouchEvent,
} from 'react';
import {
  BarChart2,
  Calendar,
  Check,
  ChevronLeft,
  ChevronRight,
  Compass,
  Copy,
  Crown,
  Disc3,
  Download,
  Headphones,
  Heart,
  LayoutGrid,
  ListMusic,
  Maximize2,
  Music2,
  Pause,
  Play,
  Share2,
  SkipBack,
  SkipForward,
  Sparkles,
  Star,
  User,
  UserCheck,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { isCapacitorNative } from '../services/platform';
import { ShareCardModal } from './ShareCardModal';
import type { ListeningEvent, NavView, Track } from '../types/music';
import { normalizeMusicGenre } from '../utils/genre';
import { formatHumanTimeSpan } from '../utils/listeningStats';
import {
  computeWrappedSummary,
  getActiveWrappedYear,
  getDaysUntilWrapped,
  isWrappedSeasonActive,
  type WrappedSummary,
} from '../utils/wrappedStats';

const FALLBACK_ART = '/pwa-512x512.png';
const SLIDE_DURATION_MS = 9000;

const GENRE_BAR_PALETTE: Array<{ c1: string; c2: string }> = [
  { c1: '#C878FF', c2: '#FF7A59' },
  { c1: '#FFD98A', c2: '#FF7A59' },
  { c1: '#8E9DFF', c2: '#C878FF' },
  { c1: '#34D399', c2: '#6366F1' },
  { c1: '#F472B6', c2: '#A855F7' },
];

const GENRE_COLORS = ['#EC4899', '#A855F7', '#6366F1', '#F59E0B', '#10B981'];

interface WrappedViewProps {
  events: ListeningEvent[];
  allTracks: Track[];
  currentTrack?: Track | null;
  isPlaying?: boolean;
  muted?: boolean;
  isSignedIn: boolean;
  isAdmin?: boolean;
  userName?: string | null;
  userPhotoUrl?: string | null;
  reducedMotion?: boolean;
  onOpenAuth: () => void;
  onPlayTrack: (track: Track, queue?: Track[], openLyrics?: boolean) => void;
  onTogglePlay?: () => void;
  onToggleMute?: () => void;
  onSearchPlayTrack: (query: string) => void;
  onOpenArtist: (artistName: string, artistId?: string) => void;
  onCreateWrappedPlaylist: (year: number, tracks: Track[]) => void;
  onNavigate: (view: NavView) => void;
}

interface SlideTheme {
  id: string;
  label: string;
  surface: string;
  ambient: string;
  accentColor: string;
}

const SLIDE_THEMES: SlideTheme[] = [
  {
    id: 'intro',
    label: 'Portada',
    surface:
      'radial-gradient(circle at 15% 15%, rgba(200, 120, 255, 0.40), transparent 45%), radial-gradient(circle at 90% 88%, rgba(255, 122, 89, 0.42), transparent 55%), linear-gradient(160deg, #170B33 0%, #050308 100%)',
    ambient: 'radial-gradient(circle at 50% 40%, #2E1148, #050308 72%)',
    accentColor: '#FFD98A',
  },
  {
    id: 'artist',
    label: 'Artista',
    surface:
      'radial-gradient(circle at 38% 50%, rgba(192, 132, 252, 0.36), transparent 58%), radial-gradient(circle at 90% 15%, rgba(255, 122, 89, 0.34), transparent 45%), linear-gradient(180deg, #1A0A2E 0%, #050308 100%)',
    ambient: 'radial-gradient(circle at 50% 50%, #3A1A5A, #050308 72%)',
    accentColor: '#E9D5FF',
  },
  {
    id: 'minutes',
    label: 'Minutos',
    surface:
      'radial-gradient(circle at 50% 28%, rgba(255, 217, 138, 0.38), transparent 55%), radial-gradient(circle at 15% 90%, rgba(255, 122, 89, 0.48), transparent 55%), linear-gradient(160deg, #A82E64 0%, #5B1958 48%, #210B38 100%)',
    ambient: 'radial-gradient(circle at 50% 40%, #6A2A5A, #160714 72%)',
    accentColor: '#FFD98A',
  },
  {
    id: 'track',
    label: 'Canción',
    surface:
      'radial-gradient(circle at 28% 50%, rgba(255, 122, 89, 0.36), transparent 55%), radial-gradient(circle at 86% 24%, rgba(168, 85, 247, 0.32), transparent 45%), linear-gradient(180deg, #1C0A2C 0%, #050308 100%)',
    ambient: 'radial-gradient(circle at 50% 40%, #4A1030, #050308 72%)',
    accentColor: '#FF9E80',
  },
  {
    id: 'rhythm',
    label: 'Ritmo',
    surface:
      'radial-gradient(circle at 50% 48%, rgba(168, 85, 247, 0.30), transparent 60%), radial-gradient(circle at 85% 82%, rgba(245, 158, 11, 0.25), transparent 50%), linear-gradient(180deg, #150A2E 0%, #050308 100%)',
    ambient: 'radial-gradient(circle at 50% 50%, #2A1850, #050308 72%)',
    accentColor: '#FCD34D',
  },
  {
    id: 'mood',
    label: 'ADN',
    surface:
      'radial-gradient(circle at 80% 20%, rgba(200, 120, 255, 0.32), transparent 55%), radial-gradient(circle at 15% 90%, rgba(255, 122, 89, 0.34), transparent 55%), linear-gradient(180deg, #1A0A2E 0%, #050308 100%)',
    ambient: 'radial-gradient(circle at 50% 40%, #3A1848, #050308 72%)',
    accentColor: '#F9A8D4',
  },
  {
    id: 'poster',
    label: 'Tarjeta',
    surface:
      'radial-gradient(circle at 50% 10%, rgba(168, 85, 247, 0.40), rgba(17, 10, 34, 0.97) 58%, #07040F 100%)',
    ambient: 'radial-gradient(circle at 50% 35%, #2D154E, #050308 72%)',
    accentColor: '#E9D5FF',
  },
];

function animStyle(order: number, reducedMotion: boolean): CSSProperties | undefined {
  if (reducedMotion) return undefined;
  return { '--wi': order } as CSSProperties;
}

function loadCanvasImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  ctx.closePath();
}

async function generateWrappedPosterBlob(params: {
  summary: WrappedSummary;
  userName?: string | null;
}): Promise<Blob | null> {
  const { summary, userName } = params;
  const canvas = document.createElement('canvas');
  canvas.width = 1080;
  canvas.height = 1350;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const bg = ctx.createLinearGradient(0, 0, 1080, 1350);
  bg.addColorStop(0, '#231047');
  bg.addColorStop(0.5, '#120A24');
  bg.addColorStop(1, '#07040F');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 1080, 1350);

  const glowA = ctx.createRadialGradient(240, 220, 30, 240, 220, 520);
  glowA.addColorStop(0, 'rgba(168, 85, 247, 0.34)');
  glowA.addColorStop(1, 'rgba(168, 85, 247, 0)');
  ctx.fillStyle = glowA;
  ctx.fillRect(0, 0, 1080, 900);

  const glowB = ctx.createRadialGradient(880, 980, 20, 880, 980, 480);
  glowB.addColorStop(0, 'rgba(255, 122, 89, 0.24)');
  glowB.addColorStop(1, 'rgba(255, 122, 89, 0)');
  ctx.fillStyle = glowB;
  ctx.fillRect(0, 450, 1080, 900);

  ctx.strokeStyle = 'rgba(216, 180, 254, 0.28)';
  ctx.lineWidth = 2;
  drawRoundedRect(ctx, 44, 44, 992, 1262, 36);
  ctx.stroke();

  ctx.fillStyle = '#E9D5FF';
  ctx.font = '700 24px "Outfit", sans-serif';
  ctx.fillText(`MELODIX WRAPPED · ${summary.year}`, 92, 118);

  if (userName) {
    ctx.fillStyle = '#FFD98A';
    ctx.textAlign = 'right';
    ctx.font = '600 22px "Plus Jakarta Sans", sans-serif';
    ctx.fillText(userName.slice(0, 26), 988, 118);
    ctx.textAlign = 'left';
  }

  const rawCover = summary.topTracks[0]?.coverUrl;
  const proxiedCover = rawCover
    ? rawCover.startsWith('/') || isCapacitorNative()
      ? rawCover
      : `/api/music/cover?url=${encodeURIComponent(rawCover)}`
    : FALLBACK_ART;
  const coverImg = (await loadCanvasImage(proxiedCover)) ?? (await loadCanvasImage(FALLBACK_ART));

  ctx.save();
  drawRoundedRect(ctx, 92, 162, 340, 340, 28);
  ctx.clip();
  if (coverImg) {
    ctx.drawImage(coverImg, 92, 162, 340, 340);
  } else {
    ctx.fillStyle = '#241744';
    ctx.fillRect(92, 162, 340, 340);
  }
  ctx.restore();

  ctx.strokeStyle = 'rgba(233, 213, 255, 0.30)';
  ctx.lineWidth = 2;
  drawRoundedRect(ctx, 92, 162, 340, 340, 28);
  ctx.stroke();

  ctx.fillStyle = '#C084FC';
  ctx.font = '600 21px "Plus Jakarta Sans", sans-serif';
  ctx.fillText('Canción #1 del año', 472, 214);

  ctx.fillStyle = '#FFFFFF';
  ctx.font = '700 46px "Outfit", sans-serif';
  ctx.fillText((summary.topTracks[0]?.title || 'Tu música').slice(0, 23), 472, 274);

  ctx.fillStyle = '#E9D5FF';
  ctx.font = '600 28px "Plus Jakarta Sans", sans-serif';
  ctx.fillText(
    (summary.topTracks[0]?.artist || summary.topArtists[0]?.name || 'MeloDix').slice(0, 30),
    472,
    324,
  );

  ctx.fillStyle = '#A79EC4';
  ctx.font = '500 22px "JetBrains Mono", monospace';
  ctx.fillText(`${summary.totalMinutes} min · ${summary.totalPlays} reproducciones`, 472, 398);
  ctx.fillStyle = '#FFD98A';
  ctx.fillText(`Perfil: ${summary.archetype.title}`, 472, 438);

  if (summary.topGenres.length > 0) {
    const barX = 92;
    const barY = 540;
    const barW = 896;
    const barH = 14;
    let cursor = barX;
    ctx.save();
    drawRoundedRect(ctx, barX, barY, barW, barH, 7);
    ctx.clip();
    const sumPct = summary.topGenres.reduce((s, g) => s + g.sharePct, 0) || 100;
    summary.topGenres.forEach((g, idx) => {
      const segW = (g.sharePct / sumPct) * barW;
      ctx.fillStyle = GENRE_COLORS[idx % GENRE_COLORS.length];
      ctx.fillRect(cursor, barY, Math.ceil(segW) + 1, barH);
      cursor += segW;
    });
    ctx.restore();
  }

  ctx.fillStyle = '#C084FC';
  ctx.font = '700 22px "Plus Jakarta Sans", sans-serif';
  ctx.fillText('TOP ARTISTAS', 92, 614);

  summary.topArtists.slice(0, 5).forEach((artist, i) => {
    const y = 674 + i * 74;
    ctx.fillStyle = i === 0 ? '#FFD98A' : '#8B7FA8';
    ctx.font = '600 24px "JetBrains Mono", monospace';
    ctx.fillText(`${i + 1}`, 92, y);

    ctx.fillStyle = '#F5F3FF';
    ctx.font = '600 28px "Outfit", sans-serif';
    ctx.fillText(artist.name.slice(0, 22), 140, y);
  });

  ctx.fillStyle = '#F472B6';
  ctx.font = '700 22px "Plus Jakarta Sans", sans-serif';
  ctx.fillText('TOP CANCIONES', 562, 614);

  summary.topTracks.slice(0, 5).forEach((track, i) => {
    const y = 674 + i * 74;
    ctx.fillStyle = i === 0 ? '#FFD98A' : '#8B7FA8';
    ctx.font = '600 24px "JetBrains Mono", monospace';
    ctx.fillText(`${i + 1}`, 562, y);

    ctx.fillStyle = '#F5F3FF';
    ctx.font = '600 28px "Outfit", sans-serif';
    ctx.fillText(track.title.slice(0, 22), 610, y);
  });

  ctx.strokeStyle = 'rgba(255, 255, 255, 0.12)';
  ctx.beginPath();
  ctx.moveTo(92, 1086);
  ctx.lineTo(988, 1086);
  ctx.stroke();

  const bottomStats = [
    { label: 'Minutos escuchados', value: `${summary.totalMinutes}` },
    { label: 'Género #1', value: (summary.topGenres[0]?.name || 'Música').slice(0, 16) },
    { label: 'Hora pico', value: summary.peakHourLabel },
  ];

  bottomStats.forEach((item, idx) => {
    const x = 92 + idx * 310;
    ctx.fillStyle = '#A79EC4';
    ctx.font = '500 20px "Plus Jakarta Sans", sans-serif';
    ctx.fillText(item.label, x, 1144);

    ctx.fillStyle = '#FFFFFF';
    ctx.font = '700 42px "Outfit", sans-serif';
    ctx.fillText(item.value, x, 1204);
  });

  ctx.fillStyle = '#8B7FA8';
  ctx.font = '500 18px "JetBrains Mono", monospace';
  ctx.fillText('MeloDix · Tu música libre cada diciembre', 92, 1270);

  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), 'image/png');
  });
}

function WrappedEqualizerBars({
  playing,
  reducedMotion = false,
  colorClass = 'bg-[#FFD98A]',
}: {
  playing: boolean;
  reducedMotion?: boolean;
  colorClass?: string;
}) {
  return (
    <span className="inline-flex items-end gap-[2.5px] h-3.5 shrink-0" aria-hidden="true">
      {[0, 1, 2].map((bar) => (
        <span
          key={bar}
          className={`w-[2.5px] h-full rounded-full ${colorClass} ${
            playing && !reducedMotion ? 'wrapped-eq-bar' : ''
          }`}
          style={{
            animationDelay: playing && !reducedMotion ? `${bar * 0.16}s` : undefined,
            transform: playing ? undefined : 'scaleY(0.32)',
          }}
        />
      ))}
    </span>
  );
}

function MinutesCounter({
  value,
  animate,
  className,
  style,
}: {
  value: number;
  animate: boolean;
  className?: string;
  style?: CSSProperties;
}) {
  const spanRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const el = spanRef.current;
    if (!el) return;
    if (!animate || value <= 0) {
      el.textContent = value.toLocaleString('es-ES');
      return;
    }
    let rafId = 0;
    const duration = 760;
    const startTs = performance.now();
    const tick = (nowTs: number) => {
      const t = Math.min(1, (nowTs - startTs) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      el.textContent = Math.round(value * eased).toLocaleString('es-ES');
      if (t < 1) {
        rafId = requestAnimationFrame(tick);
      }
    };
    el.textContent = '0';
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [value, animate]);

  return (
    <div ref={spanRef} className={className} style={style}>
      {value.toLocaleString('es-ES')}
    </div>
  );
}

function RadialClockDial({
  hourTotals,
  peakHour,
  peakHourLabel,
}: {
  hourTotals: number[];
  peakHour: number;
  peakHourLabel: string;
}) {
  const maxVal = Math.max(1, ...hourTotals);
  const cx = 120;
  const cy = 120;
  const innerR = 54;
  const maxBar = 40;
  const cardinals = [
    { label: '00', x: cx, y: 12 },
    { label: '06', x: 229, y: cy + 4 },
    { label: '12', x: cx, y: 234 },
    { label: '18', x: 11, y: cy + 4 },
  ];

  return (
    <div className="relative flex flex-col items-center justify-center">
      <svg viewBox="0 0 240 240" className="h-44 w-44 sm:h-56 sm:w-56 lg:h-64 lg:w-64" aria-hidden="true">
        <circle
          cx={cx}
          cy={cy}
          r={innerR + maxBar + 4}
          fill="none"
          stroke="rgba(255, 255, 255, 0.06)"
          strokeDasharray="2 5"
        />
        <circle
          cx={cx}
          cy={cy}
          r={innerR - 4}
          fill="rgba(8, 4, 16, 0.7)"
          stroke="rgba(255, 217, 138, 0.22)"
          strokeWidth="1.2"
        />
        {hourTotals.map((sec, hr) => {
          const angle = (hr / 24) * Math.PI * 2 - Math.PI / 2;
          const len = sec > 0 ? Math.max(7, (sec / maxVal) * maxBar) : 4;
          const x1 = cx + Math.cos(angle) * innerR;
          const y1 = cy + Math.sin(angle) * innerR;
          const x2 = cx + Math.cos(angle) * (innerR + len);
          const y2 = cy + Math.sin(angle) * (innerR + len);
          const isPeak = hr === peakHour && sec > 0;
          return (
            <g key={hr}>
              {isPeak && (
                <line
                  x1={x1}
                  y1={y1}
                  x2={x2}
                  y2={y2}
                  stroke="rgba(255, 217, 138, 0.35)"
                  strokeWidth={11}
                  strokeLinecap="round"
                />
              )}
              <line
                x1={x1}
                y1={y1}
                x2={x2}
                y2={y2}
                stroke={isPeak ? '#FFD98A' : sec > 0 ? '#FF7A59' : 'rgba(255,255,255,0.14)'}
                strokeWidth={isPeak ? 6 : 4.2}
                strokeLinecap="round"
              />
            </g>
          );
        })}
        {cardinals.map((c) => (
          <text
            key={c.label}
            x={c.x}
            y={c.y}
            textAnchor="middle"
            fill="rgba(255,255,255,0.45)"
            fontSize="9"
            fontWeight="600"
            fontFamily="JetBrains Mono, monospace"
          >
            {c.label}
          </text>
        ))}
        <text
          x={cx}
          y={cy - 4}
          textAnchor="middle"
          fill="#FFFFFF"
          fontSize="26"
          fontWeight="700"
          fontFamily="JetBrains Mono, monospace"
        >
          {peakHourLabel}
        </text>
        <text
          x={cx}
          y={cy + 16}
          textAnchor="middle"
          fill="#FFD98A"
          fontSize="9.5"
          fontWeight="700"
          letterSpacing="1.8"
          fontFamily="Plus Jakarta Sans, sans-serif"
        >
          HORA PICO
        </text>
      </svg>
    </div>
  );
}

function buildAdminPreviewEvents(allTracks: Track[], year: number): ListeningEvent[] {
  const pool = allTracks.filter((t) => t.coverUrl).slice(0, 8);
  const fallback: Array<
    Pick<Track, 'id' | 'title' | 'artist' | 'album' | 'genre' | 'durationSec' | 'coverUrl'>
  > =
    pool.length > 0
      ? pool
      : [
          {
            id: 'preview-1',
            title: 'Filipenses',
            artist: 'La Pantera',
            album: 'FILIPENSES',
            genre: 'Urbano y Rap',
            durationSec: 210,
            coverUrl: '/src/assets/images/album_bruma_nocturna_1797581887662.jpg',
          },
          {
            id: 'preview-2',
            title: 'Horizonte Análogo',
            artist: 'MeloDix Sessions',
            album: 'Horizonte Análogo',
            genre: 'Electrónica',
            durationSec: 224,
            coverUrl: '/src/assets/images/album_horizonte_analogo_1797581882199.jpg',
          },
          {
            id: 'preview-3',
            title: 'Pulso Modular',
            artist: 'Norte Sintético',
            album: 'Pulso Modular',
            genre: 'Synthwave',
            durationSec: 198,
            coverUrl: '/src/assets/images/album_pulso_modular_1797581883531.jpg',
          },
          {
            id: 'preview-4',
            title: 'Cuerdas Australes',
            artist: 'Viento Sur',
            album: 'Cuerdas Australes',
            genre: 'Indie',
            durationSec: 242,
            coverUrl: '/src/assets/images/album_cuerdas_australes_1797581882856.jpg',
          },
        ];

  const out: ListeningEvent[] = [];
  const sampleMonths = [0, 2, 4, 6, 8, 9, 10, 11];
  fallback.forEach((tr, idx) => {
    const repeats = Math.max(2, 7 - idx);
    for (let r = 0; r < repeats; r += 1) {
      const m = sampleMonths[(idx + r) % sampleMonths.length];
      const d = new Date(year, m, Math.min(25, 4 + r * 3), (20 + idx) % 24, 15, 0);
      out.push({
        id: `admin_preview_${idx}_${r}`,
        trackId: tr.id,
        title: tr.title,
        artist: tr.artist,
        album: tr.album,
        genre: tr.genre || 'Urbano y Rap',
        coverUrl: tr.coverUrl,
        durationSec: tr.durationSec || 200,
        listenedSec: 165 + idx * 14,
        dateKey: `${year}-${String(m + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`,
        hour: d.getHours(),
        playedAtMs: d.getTime(),
      });
    }
  });
  return out;
}

export function WrappedView({
  events,
  allTracks,
  currentTrack = null,
  isPlaying = false,
  muted = false,
  isSignedIn,
  isAdmin = false,
  userName,
  userPhotoUrl,
  reducedMotion = false,
  onOpenAuth,
  onPlayTrack,
  onTogglePlay,
  onToggleMute,
  onSearchPlayTrack,
  onOpenArtist,
  onCreateWrappedPlaylist,
  onNavigate,
}: WrappedViewProps) {
  const now = useMemo(() => new Date(), []);
  const seasonActive = isWrappedSeasonActive(now, isAdmin);
  const activeWrappedYear = getActiveWrappedYear(now);
  const daysLeft = getDaysUntilWrapped(now);

  const [selectedYear, setSelectedYear] = useState<number>(() => activeWrappedYear);
  const [viewMode, setViewMode] = useState<'story' | 'overview'>('story');
  const [slideIndex, setSlideIndex] = useState(0);
  const [autoPlaying, setAutoPlaying] = useState(!reducedMotion);
  const [hintFaded, setHintFaded] = useState(false);
  const [ambToggle, setAmbToggle] = useState(false);
  const [ambLayers, setAmbLayers] = useState<[string, string]>([
    SLIDE_THEMES[0].surface,
    SLIDE_THEMES[0].surface,
  ]);
  const [musicEnabled, setMusicEnabled] = useState(true);
  const [adminDemoMode, setAdminDemoMode] = useState(false);
  const [copiedNotice, setCopiedNotice] = useState(false);
  const [playlistCreatedNotice, setPlaylistCreatedNotice] = useState(false);
  const [downloadingPoster, setDownloadingPoster] = useState(false);
  const [shareModalOpen, setShareModalOpen] = useState(false);
  const [avatarError, setAvatarError] = useState(false);

  const stageRef = useRef<HTMLElement | null>(null);
  const touchStartXRef = useRef<number | null>(null);
  const touchStartYRef = useRef<number | null>(null);
  const progressRef = useRef(0);
  const progressBarRefs = useRef<Array<HTMLSpanElement | null>>([]);
  const userPausedRef = useRef(false);
  const lastRequestedTrackIdRef = useRef<string | null>(null);
  const preloadedUrlsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    setAvatarError(false);
  }, [userPhotoUrl]);

  useEffect(() => {
    if (reducedMotion) {
      setAutoPlaying(false);
    }
  }, [reducedMotion]);

  const [resolvedGenreMap, setResolvedGenreMap] = useState<Record<string, string>>({});
  const requestedGenreKeysRef = useRef<Set<string>>(new Set());

  const effectiveEvents = useMemo(() => {
    const base =
      events.length > 0 || !isAdmin || !adminDemoMode
        ? events
        : buildAdminPreviewEvents(allTracks, activeWrappedYear);
    if (Object.keys(resolvedGenreMap).length === 0) return base;
    return base.map((ev) => {
      const k = `${ev.artist.toLowerCase()}::${ev.title.toLowerCase()}`;
      const resolved = resolvedGenreMap[k];
      if (!resolved) return ev;
      return { ...ev, genre: resolved };
    });
  }, [events, isAdmin, adminDemoMode, allTracks, activeWrappedYear, resolvedGenreMap]);

  useEffect(() => {
    const pending: Array<{ key: string; title: string; artist: string; album?: string }> = [];
    for (const ev of effectiveEvents) {
      const current = normalizeMusicGenre(ev.genre, {
        title: ev.title,
        artist: ev.artist,
        album: ev.album,
      });
      if (current === 'Música') {
        const key = `${ev.artist.toLowerCase()}::${ev.title.toLowerCase()}`;
        if (!requestedGenreKeysRef.current.has(key)) {
          requestedGenreKeysRef.current.add(key);
          pending.push({ key, title: ev.title, artist: ev.artist, album: ev.album });
          if (pending.length >= 25) break;
        }
      }
    }
    if (pending.length === 0) return;
    let cancelled = false;
    void fetch('/api/music/genres/resolve', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ tracks: pending }),
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { resolved?: Record<string, string> } | null) => {
        if (!cancelled && data?.resolved && Object.keys(data.resolved).length > 0) {
          setResolvedGenreMap((prev) => ({ ...prev, ...data.resolved }));
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [effectiveEvents]);

  const summary = useMemo(
    () => computeWrappedSummary(effectiveEvents, selectedYear),
    [effectiveEvents, selectedYear],
  );

  useEffect(() => {
    if (summary.year !== selectedYear) {
      setSelectedYear(summary.year);
    }
  }, [summary.year, selectedYear]);

  const totalSlides = SLIDE_THEMES.length;

  const syncProgressBars = useCallback((activeIdx: number, currentProgress: number) => {
    for (let i = 0; i < totalSlides; i += 1) {
      const bar = progressBarRefs.current[i];
      if (!bar) continue;
      const sx = i < activeIdx ? 1 : i === activeIdx ? Math.min(1, Math.max(0.02, currentProgress)) : 0;
      bar.style.transform = `scaleX(${sx})`;
    }
  }, [totalSlides]);

  const goToSlide = useCallback(
    (targetIdx: number) => {
      const clamped = Math.max(0, Math.min(totalSlides - 1, targetIdx));
      progressRef.current = 0;
      syncProgressBars(clamped, 0);
      setSlideIndex((prev) => {
        if (prev === clamped) return prev;
        const nextSurface = SLIDE_THEMES[clamped]?.surface ?? SLIDE_THEMES[0].surface;
        setAmbToggle((cur) => {
          const nextToggle = !cur;
          setAmbLayers((layers) =>
            nextToggle ? [layers[0], nextSurface] : [nextSurface, layers[1]],
          );
          return nextToggle;
        });
        return clamped;
      });
    },
    [totalSlides, syncProgressBars],
  );

  // Keep progress bar DOM synced whenever slideIndex or viewMode updates
  useEffect(() => {
    if (viewMode === 'story') {
      syncProgressBars(slideIndex, progressRef.current);
    }
  }, [slideIndex, viewMode, syncProgressBars]);

  const toggleFullscreen = useCallback(() => {
    const el = stageRef.current ?? document.documentElement;
    if (!document.fullscreenElement) {
      el.requestFullscreen?.().catch(() => {});
    } else {
      document.exitFullscreen?.().catch(() => {});
    }
  }, []);

  // Auto-fade keyboard hint after 5.5s
  useEffect(() => {
    if (viewMode !== 'story' || hintFaded) return;
    const t = window.setTimeout(() => setHintFaded(true), 5500);
    return () => window.clearTimeout(t);
  }, [viewMode, hintFaded]);

  // Zero-re-render RAF auto-advance progress bar (direct DOM transform updates)
  useEffect(() => {
    if (!seasonActive || viewMode !== 'story' || summary.totalPlays === 0 || !autoPlaying) {
      return;
    }
    let rafId = 0;
    let lastTs = 0;

    const tick = (ts: number) => {
      if (!lastTs) {
        lastTs = ts;
      } else {
        const dt = Math.min(120, ts - lastTs);
        lastTs = ts;
        const next = progressRef.current + dt / SLIDE_DURATION_MS;
        if (next >= 1) {
          progressRef.current = 0;
          syncProgressBars(slideIndex, 1);
          goToSlide(slideIndex >= totalSlides - 1 ? 0 : slideIndex + 1);
          return;
        }
        progressRef.current = next;
        const activeBar = progressBarRefs.current[slideIndex];
        if (activeBar) {
          activeBar.style.transform = `scaleX(${Math.min(1, Math.max(0.02, next))})`;
        }
      }
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [seasonActive, viewMode, summary.totalPlays, autoPlaying, slideIndex, totalSlides, goToSlide, syncProgressBars]);

  // Keyboard shortcuts matching desktop Wrapped experience
  useEffect(() => {
    if (!seasonActive || viewMode !== 'story' || summary.totalPlays === 0) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;
      if (e.key === 'ArrowRight') {
        e.preventDefault();
        goToSlide(slideIndex + 1);
        setHintFaded(true);
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        goToSlide(slideIndex - 1);
        setHintFaded(true);
      } else if (e.key === ' ') {
        e.preventDefault();
        setAutoPlaying((p) => !p);
        setHintFaded(true);
      } else if (e.key === 'Home') {
        e.preventDefault();
        goToSlide(0);
        setHintFaded(true);
      } else if (e.key === 'End') {
        e.preventDefault();
        goToSlide(totalSlides - 1);
        setHintFaded(true);
      } else if (e.key === 'f' || e.key === 'F') {
        e.preventDefault();
        toggleFullscreen();
        setHintFaded(true);
      } else if (e.key === 'Escape') {
        if (document.fullscreenElement) {
          document.exitFullscreen?.().catch(() => {});
        } else {
          setAutoPlaying(false);
          setViewMode('overview');
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [seasonActive, viewMode, summary.totalPlays, slideIndex, totalSlides, goToSlide, toggleFullscreen]);

  const trackLookup = useMemo(() => {
    const byId = new Map<string, Track>();
    const byKey = new Map<string, Track>();
    for (const t of allTracks) {
      byId.set(t.id, t);
      byKey.set(`${t.title.toLowerCase()}::${t.artist.toLowerCase()}`, t);
    }
    return { byId, byKey };
  }, [allTracks]);

  const matchedTopTracks = useMemo(() => {
    const list: Track[] = [];
    for (const ranked of summary.topTracks) {
      const found =
        trackLookup.byId.get(ranked.trackId) ??
        trackLookup.byKey.get(`${ranked.title.toLowerCase()}::${ranked.artist.toLowerCase()}`);
      if (found) list.push(found);
    }
    return list;
  }, [summary.topTracks, trackLookup]);

  // Build reliable playable soundtrack pool so every Wrapped tab/slide plays real music
  const soundtrackPool = useMemo(() => {
    const seen = new Set<string>();
    const out: Track[] = [];
    const pushUnique = (t: Track | undefined) => {
      if (!t || seen.has(t.id)) return;
      seen.add(t.id);
      out.push(t);
    };
    for (const t of matchedTopTracks) pushUnique(t);
    const topArtistName = summary.topArtists[0]?.name.toLowerCase();
    if (topArtistName) {
      for (const t of allTracks) {
        if (t.artist.toLowerCase() === topArtistName) {
          pushUnique(t);
          if (out.length >= 8) break;
        }
      }
    }
    if (out.length < 5) {
      for (const t of allTracks) {
        if (t.coverUrl || t.sourceType === 'stream' || t.streamUrl) {
          pushUnique(t);
          if (out.length >= 8) break;
        }
      }
    }
    return out;
  }, [matchedTopTracks, summary.topArtists, allTracks]);

  const slideSoundtracks = useMemo<Array<Track | null>>(() => {
    if (soundtrackPool.length === 0) return SLIDE_THEMES.map(() => null);
    const pick = (i: number) => soundtrackPool[i % soundtrackPool.length] ?? soundtrackPool[0];
    const topArtistName = summary.topArtists[0]?.name.toLowerCase();
    const artistTrack =
      (topArtistName
        ? soundtrackPool.find((t) => t.artist.toLowerCase() === topArtistName)
        : undefined) ?? pick(1);
    return [
      pick(0), // 0: Portada
      artistTrack, // 1: Artista #1
      pick(1), // 2: Minutos
      pick(0), // 3: Canción del año (#1)
      pick(2), // 4: Ritmo / Perfil sonoro
      pick(3), // 5: ADN musical
      pick(4), // 6: Tarjeta final
    ];
  }, [soundtrackPool, summary.topArtists]);

  const soundtrackQueue = useMemo(
    () => (soundtrackPool.length > 0 ? soundtrackPool : matchedTopTracks),
    [soundtrackPool, matchedTopTracks],
  );

  const activeSlideTrack = slideSoundtracks[slideIndex] ?? soundtrackPool[0] ?? null;
  const activeSoundtrackTrack = currentTrack ?? activeSlideTrack;

  // Keep ref in sync once App updates currentTrack
  useEffect(() => {
    if (currentTrack?.id) {
      lastRequestedTrackIdRef.current = currentTrack.id;
    }
  }, [currentTrack?.id]);

  // Preload all Wrapped cover images once so slide transitions never flash blank
  useEffect(() => {
    const urls = new Set<string>();
    summary.topArtists.forEach((a) => {
      if (a.coverUrl) urls.add(a.coverUrl);
    });
    summary.topTracks.forEach((t) => {
      if (t.coverUrl) urls.add(t.coverUrl);
    });
    soundtrackPool.forEach((t) => {
      if (t.coverUrl) urls.add(t.coverUrl);
    });
    urls.forEach((u) => {
      if (preloadedUrlsRef.current.has(u)) return;
      preloadedUrlsRef.current.add(u);
      const img = new Image();
      img.referrerPolicy = 'no-referrer';
      img.src = u;
    });
  }, [summary.topArtists, summary.topTracks, soundtrackPool]);

  const playTrackSafe = useCallback(
    (track: Track | null, forceSwitch = false) => {
      if (!track) return;
      const queue = soundtrackQueue.length > 0 ? soundtrackQueue : [track];
      if (currentTrack?.id === track.id) {
        if (!isPlaying && forceSwitch) {
          onTogglePlay?.();
        } else if (!isPlaying && !userPausedRef.current) {
          onTogglePlay?.();
        }
        return;
      }
      if (!forceSwitch && lastRequestedTrackIdRef.current === track.id) {
        return;
      }
      lastRequestedTrackIdRef.current = track.id;
      onPlayTrack(track, queue, false);
    },
    [currentTrack?.id, isPlaying, onPlayTrack, onTogglePlay, soundtrackQueue],
  );

  // Automatically play the corresponding track on ALL Wrapped tabs/slides
  useEffect(() => {
    if (
      !seasonActive ||
      summary.totalPlays === 0 ||
      !musicEnabled ||
      userPausedRef.current ||
      !activeSlideTrack
    ) {
      return;
    }
    const delayMs = slideIndex === 0 && !currentTrack ? 120 : 280;
    const timer = window.setTimeout(() => {
      playTrackSafe(activeSlideTrack, false);
    }, delayMs);
    return () => window.clearTimeout(timer);
    // Intentionally scoped to slide/tab/enable transitions so pause/play doesn't fight the user
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seasonActive, summary.totalPlays, slideIndex, viewMode, musicEnabled, activeSlideTrack?.id]);

  // Mobile autoplay fallback: unlock soundtrack cleanly on first touch/click inside Wrapped
  const handleUserGestureUnlock = useCallback(() => {
    if (
      !seasonActive ||
      summary.totalPlays === 0 ||
      !musicEnabled ||
      userPausedRef.current ||
      !activeSlideTrack
    ) {
      return;
    }
    if (!isPlaying) {
      playTrackSafe(activeSlideTrack, true);
    }
  }, [seasonActive, summary.totalPlays, musicEnabled, activeSlideTrack, isPlaying, playTrackSafe]);

  const handleToggleMusicPlayback = useCallback(() => {
    if (!activeSoundtrackTrack) return;
    if (currentTrack) {
      if (isPlaying) {
        userPausedRef.current = true;
      } else {
        userPausedRef.current = false;
        setMusicEnabled(true);
      }
      onTogglePlay?.();
    } else {
      userPausedRef.current = false;
      setMusicEnabled(true);
      playTrackSafe(activeSoundtrackTrack, true);
    }
  }, [activeSoundtrackTrack, currentTrack, isPlaying, onTogglePlay, playTrackSafe]);

  const handleToggleSoundButton = useCallback(() => {
    if (!musicEnabled || !isPlaying) {
      userPausedRef.current = false;
      setMusicEnabled(true);
      if (muted) onToggleMute?.();
      if (activeSoundtrackTrack) {
        playTrackSafe(activeSoundtrackTrack, true);
      }
      return;
    }
    onToggleMute?.();
  }, [musicEnabled, isPlaying, muted, onToggleMute, activeSoundtrackTrack, playTrackSafe]);

  const handlePlayRankedTrack = (trackId: string, title: string, artist: string) => {
    const found =
      trackLookup.byId.get(trackId) ??
      trackLookup.byKey.get(`${title.toLowerCase()}::${artist.toLowerCase()}`);
    if (found) {
      userPausedRef.current = false;
      setMusicEnabled(true);
      if (currentTrack?.id === found.id) {
        if (!isPlaying) {
          onTogglePlay?.();
        } else {
          userPausedRef.current = true;
          onTogglePlay?.();
        }
        return;
      }
      lastRequestedTrackIdRef.current = found.id;
      onPlayTrack(found, soundtrackQueue.length > 0 ? soundtrackQueue : [found], false);
    } else {
      onSearchPlayTrack(`${title} ${artist}`.trim());
    }
  };

  const handleCopySummary = async () => {
    const lines = [
      `MeloDix Wrapped ${summary.year}`,
      `${summary.totalMinutes} minutos escuchados (${summary.totalPlays} reproducciones)`,
      summary.topArtists[0] ? `Artista #1: ${summary.topArtists[0].name}` : '',
      summary.topTracks[0]
        ? `Canción #1: ${summary.topTracks[0].title} — ${summary.topTracks[0].artist}`
        : '',
      summary.topGenres[0] ? `Género #1: ${summary.topGenres[0].name}` : '',
      `Perfil: ${summary.archetype.title} (${summary.peakHourLabel})`,
    ].filter(Boolean);
    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      setCopiedNotice(true);
      window.setTimeout(() => setCopiedNotice(false), 2600);
    } catch {
      // Clipboard blocked in restricted context
    }
  };

  const handleDownloadPoster = async () => {
    if (downloadingPoster) return;
    setDownloadingPoster(true);
    try {
      const blob = await generateWrappedPosterBlob({ summary, userName });
      if (!blob) return;
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `melodix-wrapped-${summary.year}.png`;
      link.click();
      URL.revokeObjectURL(url);
    } finally {
      setDownloadingPoster(false);
    }
  };

  const handleCreatePlaylist = () => {
    if (matchedTopTracks.length === 0) {
      onNavigate({ type: 'explore' });
      return;
    }
    onCreateWrappedPlaylist(summary.year, matchedTopTracks);
    setPlaylistCreatedNotice(true);
    window.setTimeout(() => setPlaylistCreatedNotice(false), 2800);
  };

  const handleTouchStart = (e: TouchEvent<HTMLElement>) => {
    touchStartXRef.current = e.changedTouches[0]?.clientX ?? null;
    touchStartYRef.current = e.changedTouches[0]?.clientY ?? null;
    handleUserGestureUnlock();
  };

  const handleTouchEnd = (e: TouchEvent<HTMLElement>) => {
    if (touchStartXRef.current === null || touchStartYRef.current === null) return;
    const endX = e.changedTouches[0]?.clientX ?? touchStartXRef.current;
    const endY = e.changedTouches[0]?.clientY ?? touchStartYRef.current;
    const deltaX = endX - touchStartXRef.current;
    const deltaY = endY - touchStartYRef.current;
    touchStartXRef.current = null;
    touchStartYRef.current = null;
    if (Math.abs(deltaX) < 48 || Math.abs(deltaX) < Math.abs(deltaY)) return;
    if (deltaX < 0) {
      goToSlide(slideIndex + 1);
    } else {
      goToSlide(slideIndex - 1);
    }
  };

  const handleStorySurfaceClick = (e: MouseEvent<HTMLElement>) => {
    const target = e.target as HTMLElement | null;
    if (target?.closest('button, a, input, select, header, footer, [role="button"], [role="tab"]')) {
      return;
    }
    handleUserGestureUnlock();
    const rect = e.currentTarget.getBoundingClientRect();
    const relativeX = (e.clientX - rect.left) / Math.max(1, rect.width);
    if (relativeX < 0.25) {
      goToSlide(slideIndex - 1);
    } else if (relativeX > 0.75) {
      goToSlide(slideIndex + 1);
    } else {
      setAutoPlaying((p) => !p);
    }
  };

  if (!seasonActive) {
    return (
      <section aria-label={`Wrapped ${activeWrappedYear}`} className="flex flex-col gap-6 pb-8">
        <div className="rounded-2xl border border-[#342659] bg-gradient-to-br from-[#20123D] via-[#130C22] to-[#090611] px-6 py-16 text-center flex flex-col items-center gap-4">
          <div className="h-14 w-14 rounded-2xl border border-[#453175] bg-[#1A1032] flex items-center justify-center text-[#C084FC]">
            <Calendar className="h-7 w-7" aria-hidden="true" />
          </div>
          <h2 className="font-display text-2xl sm:text-3xl font-bold text-white text-balance">
            Tu Wrapped {activeWrappedYear} vuelve a principios de diciembre
          </h2>
          <p className="text-sm text-[#B6A9D6] max-w-md leading-relaxed">
            Mientras tanto, cada canción que escuches se sigue guardando en tu historial. Faltan{' '}
            <span className="font-mono font-semibold text-[#E9D5FF] tabular-nums">{daysLeft}</span>{' '}
            {daysLeft === 1 ? 'día' : 'días'} para el 1 de diciembre de {activeWrappedYear}.
          </p>
          <div className="pt-2 flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => onNavigate({ type: 'stats' })}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-[#9333EA] hover:bg-[#A855F7] text-white text-xs sm:text-sm font-semibold transition-colors"
            >
              <BarChart2 className="h-4 w-4" aria-hidden="true" />
              <span>Ver estadísticas</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate({ type: 'explore' })}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full border border-[#3E2B6B] bg-[#160F28] hover:bg-[#231742] text-xs sm:text-sm font-medium text-[#E9D5FF] transition-colors"
            >
              <Compass className="h-4 w-4" aria-hidden="true" />
              <span>Explorar música</span>
            </button>
          </div>
        </div>
      </section>
    );
  }

  const maxMonthVal = Math.max(1, ...summary.monthlyTotals.map((m) => m.totalSec));
  const stageBackdropArt =
    slideIndex === 1
      ? summary.topArtists[0]?.coverUrl || summary.topTracks[0]?.coverUrl
      : summary.topTracks[slideIndex % Math.max(1, Math.min(3, summary.topTracks.length))]
          ?.coverUrl ||
        summary.topTracks[0]?.coverUrl ||
        summary.topArtists[0]?.coverUrl;

  if (summary.totalPlays === 0) {
    return (
      <section aria-label={`MeloDix Wrapped ${summary.year}`} className="flex flex-col gap-6 pb-8">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-xs font-medium text-[#C084FC]">Edición de diciembre · MeloDix</p>
            <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-[#F5F3FF]">
              Tu Wrapped {summary.year}
            </h2>
          </div>

          {summary.availableYears.length > 1 && (
            <div className="inline-flex items-center gap-1 rounded-full border border-[#2C204A] bg-[#130C21] p-1">
              {summary.availableYears.map((yr) => (
                <button
                  key={yr}
                  type="button"
                  onClick={() => setSelectedYear(yr)}
                  className={`px-3.5 py-1.5 rounded-full font-mono text-xs font-semibold transition-colors whitespace-nowrap ${
                    yr === summary.year
                      ? 'bg-[#9333EA] text-white'
                      : 'text-[#A79EC4] hover:text-[#F5F3FF]'
                  }`}
                >
                  {yr}
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="rounded-2xl border border-[#2E214F] bg-gradient-to-br from-[#231344] via-[#130C22] to-[#0A0713] px-5 py-14 sm:px-10 sm:py-20 text-center flex flex-col items-center gap-4">
          <div className="h-14 w-14 rounded-2xl border border-[#49327E] bg-[#1C1136] flex items-center justify-center text-[#D8B4FE]">
            <Sparkles className="h-7 w-7" aria-hidden="true" />
          </div>
          <h3 className="font-display text-xl sm:text-3xl font-bold text-white text-balance max-w-xl">
            Tu resumen de diciembre {summary.year} empieza con tu primera canción
          </h3>
          <p className="text-sm text-[#B6A9D6] max-w-lg leading-relaxed">
            Reproduce tus artistas y álbumes favoritos en MeloDix para desbloquear tu experiencia Wrapped {summary.year}.
          </p>
          <div className="pt-2 flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => onNavigate({ type: 'explore' })}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-[#9333EA] hover:bg-[#A855F7] text-white text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap"
            >
              <Compass className="h-4 w-4" aria-hidden="true" />
              <span>Explorar música</span>
            </button>
            {isAdmin && (
              <button
                type="button"
                onClick={() => {
                  setAdminDemoMode(true);
                  goToSlide(0);
                  setViewMode('story');
                }}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full border border-[#A855F7]/60 bg-[#26144D] hover:bg-[#331B66] text-xs sm:text-sm font-semibold text-[#F3E8FF] transition-colors whitespace-nowrap"
              >
                <Sparkles className="h-4 w-4 text-[#FFD98A]" aria-hidden="true" />
                <span>Probar vista Wrapped (Admin)</span>
              </button>
            )}
            {!isSignedIn && (
              <button
                type="button"
                onClick={onOpenAuth}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full border border-[#3E2B6B] bg-[#160F28] hover:bg-[#231742] text-xs sm:text-sm font-medium text-[#E9D5FF] transition-colors whitespace-nowrap"
              >
                <span>Conectar cuenta sincronizada</span>
              </button>
            )}
          </div>
        </div>
      </section>
    );
  }

  const renderSlideContent = (idx: number, isStory: boolean) => {
    const staggerClass = isStory && !reducedMotion ? 'wrapped-stagger' : '';

    switch (idx) {
      case 0: {
        const topArtistCover = summary.topArtists[0]?.coverUrl ?? null;
        const uniqueCovers = Array.from(
          new Set(
            [
              topArtistCover,
              ...summary.topTracks.map((t) => t.coverUrl),
            ].filter((u): u is string => Boolean(u)),
          ),
        );
        const featuredCover = uniqueCovers[0] || FALLBACK_ART;
        const backLeftCover = uniqueCovers[1] || featuredCover;
        const backRightCover = uniqueCovers[2] || uniqueCovers[1] || featuredCover;

        return (
          <div className="flex flex-col justify-center h-full gap-5 sm:gap-7">
            <div className="grid grid-cols-1 lg:grid-cols-[1.28fr_0.92fr] gap-6 sm:gap-10 lg:gap-12 items-center my-auto">
              {/* Left Hero Stack */}
              <div className="flex flex-col gap-3 sm:gap-4.5 text-center lg:text-left items-center lg:items-start">
                <div
                  className={`${staggerClass} inline-flex items-center gap-2 rounded-full border border-[#FFD98A]/40 bg-[#180D2B]/78 px-3.5 py-1.5 shadow-[0_6px_24px_rgba(0,0,0,0.34)]`}
                  style={animStyle(0, reducedMotion)}
                >
                  <Sparkles className="h-3.5 w-3.5 text-[#FFD98A] shrink-0" aria-hidden="true" />
                  <span className="text-[10.5px] sm:text-xs font-extrabold tracking-[0.2em] uppercase text-white/92 whitespace-nowrap">
                    MELODIX WRAPPED · {summary.year}
                  </span>
                </div>

                {/* Year with crisp dual-stroke glowing orbit ring & sparkles (no SVG blur filter flicker) */}
                <div
                  className={`${staggerClass} relative inline-flex items-center justify-center px-4 sm:px-6 py-2 sm:py-3`}
                  style={animStyle(1, reducedMotion)}
                >
                  <svg
                    viewBox="0 0 420 175"
                    className="pointer-events-none absolute inset-[-18%_-14%] h-[136%] w-[128%] overflow-visible"
                    aria-hidden="true"
                  >
                    <defs>
                      <linearGradient id="mxIntroOrbitGrad" x1="0%" y1="100%" x2="100%" y2="0%">
                        <stop offset="0%" stopColor="#FF7A59" stopOpacity="0.18" />
                        <stop offset="28%" stopColor="#FF7A59" stopOpacity="0.95" />
                        <stop offset="68%" stopColor="#FFD98A" stopOpacity="0.98" />
                        <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0.6" />
                      </linearGradient>
                    </defs>
                    <ellipse
                      cx="210"
                      cy="90"
                      rx="186"
                      ry="52"
                      fill="none"
                      stroke="url(#mxIntroOrbitGrad)"
                      strokeOpacity="0.28"
                      strokeWidth="8"
                      transform="rotate(-14 210 90)"
                      strokeLinecap="round"
                    />
                    <ellipse
                      cx="210"
                      cy="90"
                      rx="186"
                      ry="52"
                      fill="none"
                      stroke="url(#mxIntroOrbitGrad)"
                      strokeWidth="2.4"
                      transform="rotate(-14 210 90)"
                      strokeLinecap="round"
                    />
                    <path
                      d="M366 36 L370 46 L380 50 L370 54 L366 64 L362 54 L352 50 L362 46 Z"
                      fill="#FFF6E0"
                      className={reducedMotion ? '' : 'wrapped-sparkle'}
                      style={{ transformOrigin: '366px 50px' }}
                    />
                    <path
                      d="M46 112 L49 120 L57 123 L49 126 L46 134 L43 126 L35 123 L43 120 Z"
                      fill="#FFD98A"
                      className={reducedMotion ? '' : 'wrapped-sparkle'}
                      style={{ transformOrigin: '46px 123px', animationDelay: '1.1s' }}
                    />
                  </svg>

                  <div
                    className="relative z-10 font-display font-black tracking-[-0.055em] leading-[0.86] text-transparent bg-clip-text bg-gradient-to-br from-white via-[#FFD98A] to-[#FF7A59] select-none tabular-nums"
                    style={{
                      fontSize: isStory
                        ? 'clamp(3.9rem, 15dvh, 10.6rem)'
                        : 'clamp(4rem, 12vw, 8.2rem)',
                    }}
                  >
                    {summary.year}
                  </div>
                </div>

                <h3
                  className={`${staggerClass} font-display font-black tracking-[-0.03em] leading-[0.98] text-white text-balance`}
                  style={{
                    fontSize: isStory ? 'clamp(1.8rem, 4.9dvh, 3.65rem)' : 'clamp(2rem, 4vw, 3.1rem)',
                    ...animStyle(2, reducedMotion),
                  }}
                >
                  Tu año en{' '}
                  <span className="text-transparent bg-clip-text bg-gradient-to-r from-[#FFD98A] via-[#FFAE7A] to-[#FF7A59]">
                    música
                  </span>
                </h3>

                {/* Sleek single horizontal summary bar */}
                <div
                  className={`${staggerClass} w-full max-w-[600px] rounded-2xl border border-white/15 bg-[#0F0820]/72 px-3.5 py-2.5 sm:px-5 sm:py-3 shadow-[0_12px_36px_rgba(0,0,0,0.4)] flex flex-wrap items-center justify-center lg:justify-start gap-x-3.5 gap-y-2 text-xs sm:text-[13.5px] text-white/85 font-medium`}
                  style={animStyle(3, reducedMotion)}
                >
                  {userName && (
                    <span className="inline-flex items-center gap-1.5 text-white font-semibold whitespace-nowrap">
                      <User className="h-3.5 w-3.5 text-[#FFD98A]" aria-hidden="true" />
                      <span>{userName}</span>
                    </span>
                  )}
                  <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                    <Music2 className="h-3.5 w-3.5 text-[#FF9E80]" aria-hidden="true" />
                    <span className="font-mono tabular-nums font-bold text-white">
                      {summary.uniqueArtists}
                    </span>{' '}
                    artistas
                  </span>
                  <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                    <Disc3 className="h-3.5 w-3.5 text-[#FFD98A]" aria-hidden="true" />
                    <span className="font-mono tabular-nums font-bold text-white">
                      {summary.uniqueAlbums}
                    </span>{' '}
                    álbumes
                  </span>
                  <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                    <Headphones className="h-3.5 w-3.5 text-[#FF9E80]" aria-hidden="true" />
                    <span className="font-mono tabular-nums font-bold text-white">
                      {summary.totalPlays}
                    </span>{' '}
                    reproducciones
                  </span>
                </div>

                {/* Tagline capsule */}
                <div
                  className={`${staggerClass} pt-1 sm:pt-2`}
                  style={animStyle(4, reducedMotion)}
                >
                  <div className="inline-flex items-center gap-2 rounded-full border border-[#FFD98A]/35 bg-[#160C28]/72 px-4 py-2 shadow-[0_8px_28px_rgba(0,0,0,0.3)]">
                    <Sparkles className="h-3.5 w-3.5 text-[#FFD98A]" aria-hidden="true" />
                    <span className="text-xs sm:text-sm font-medium text-white/92 whitespace-nowrap">
                      Un año lleno de buena música
                    </span>
                    <Heart className="h-3.5 w-3.5 text-[#FF7A59] fill-current" aria-hidden="true" />
                  </div>
                </div>
              </div>

              {/* Right Stacked Glowing Cards + Vinyl Pedestal */}
              <div
                className={`${staggerClass} flex items-center justify-center`}
                style={animStyle(3, reducedMotion)}
              >
                <div
                  className={`relative flex flex-col items-center justify-end ${
                    isStory
                      ? 'w-[min(78vw,36dvh)] h-[min(76vw,37dvh)] sm:w-[340px] sm:h-[340px] lg:w-[400px] lg:h-[395px]'
                      : 'w-[280px] h-[280px] sm:w-[340px] sm:h-[340px] lg:w-[390px] lg:h-[380px]'
                  }`}
                >
                  {/* Smooth Ambient Radial Halo (no blur filter = zero mobile flicker) */}
                  <div
                    className={`pointer-events-none absolute inset-0 rounded-full wrapped-gpu-layer ${
                      reducedMotion ? '' : 'wrapped-blob-spin'
                    }`}
                    style={{
                      background:
                        'radial-gradient(circle at 46% 42%, rgba(255, 217, 138, 0.30) 0%, rgba(255, 122, 89, 0.24) 36%, transparent 68%)',
                    }}
                    aria-hidden="true"
                  />

                  {/* Diagonal orbit arc behind pedestal stack */}
                  <svg
                    viewBox="0 0 400 220"
                    className="pointer-events-none absolute inset-x-[-8%] bottom-[16%] h-[58%] w-[116%] z-0 overflow-visible"
                    aria-hidden="true"
                  >
                    <ellipse
                      cx="200"
                      cy="120"
                      rx="182"
                      ry="54"
                      fill="none"
                      stroke="rgba(255, 217, 138, 0.52)"
                      strokeWidth="1.8"
                      transform="rotate(-12 200 120)"
                    />
                  </svg>

                  {/* Fanned Stack of 3 Cards */}
                  <div className="relative z-10 flex items-center justify-center mb-[14%]">
                    {/* Back-left angled card */}
                    <div
                      className={`absolute -translate-x-[24%] translate-y-[4%] -rotate-[12deg] rounded-2xl overflow-hidden border border-[#FFD98A]/35 bg-white/5 shadow-[0_20px_50px_rgba(0,0,0,0.65)] opacity-60 ${
                        isStory
                          ? 'w-[min(42vw,22dvh)] h-[min(42vw,22dvh)] sm:w-48 sm:h-48 lg:w-[228px] lg:h-[228px]'
                          : 'w-40 h-40 sm:w-48 sm:h-48 lg:w-[220px] lg:h-[220px]'
                      }`}
                    >
                      <img
                        src={backLeftCover}
                        alt=""
                        referrerPolicy="no-referrer"
                        className="h-full w-full object-cover opacity-70"
                      />
                    </div>

                    {/* Back-right angled card */}
                    <div
                      className={`absolute translate-x-[24%] translate-y-[4%] rotate-[12deg] rounded-2xl overflow-hidden border border-[#FF7A59]/35 bg-white/5 shadow-[0_20px_50px_rgba(0,0,0,0.65)] opacity-60 ${
                        isStory
                          ? 'w-[min(42vw,22dvh)] h-[min(42vw,22dvh)] sm:w-48 sm:h-48 lg:w-[228px] lg:h-[228px]'
                          : 'w-40 h-40 sm:w-48 sm:h-48 lg:w-[220px] lg:h-[220px]'
                      }`}
                    >
                      <img
                        src={backRightCover}
                        alt=""
                        referrerPolicy="no-referrer"
                        className="h-full w-full object-cover opacity-70"
                      />
                    </div>

                    {/* Foreground Hero Card */}
                    <div
                      className={`relative z-20 rounded-3xl overflow-hidden border border-[#FFD98A]/65 bg-[#120C14] shadow-[0_28px_72px_rgba(0,0,0,0.82),0_0_40px_rgba(255,122,89,0.28)] ${
                        isStory
                          ? 'w-[min(50vw,26.5dvh)] h-[min(50vw,26.5dvh)] sm:w-56 sm:h-56 lg:w-[264px] lg:h-[264px]'
                          : 'w-44 h-44 sm:w-56 sm:h-56 lg:w-[252px] lg:h-[252px]'
                      }`}
                    >
                      <img
                        src={featuredCover}
                        alt={summary.topArtists[0]?.name || 'Portada destacada'}
                        referrerPolicy="no-referrer"
                        onError={(e) => {
                          if (e.currentTarget.src !== window.location.origin + FALLBACK_ART) {
                            e.currentTarget.src = FALLBACK_ART;
                          }
                        }}
                        className="h-full w-full object-cover"
                      />
                      <span
                        className="absolute top-3 right-3 h-8 w-8 sm:h-9 sm:w-9 rounded-full bg-gradient-to-br from-[#FFF3D1] to-[#FFD98A] text-[#2A1412] flex items-center justify-center shadow-[0_6px_18px_rgba(0,0,0,0.45)]"
                        aria-hidden="true"
                      >
                        <Star className="h-4 w-4 sm:h-[18px] sm:w-[18px] fill-current" />
                      </span>
                    </div>
                  </div>

                  {/* Glowing Vinyl Pedestal / Plinth */}
                  <div
                    className="pointer-events-none absolute bottom-[4%] w-[92%] h-[22%] z-0 flex items-center justify-center"
                    aria-hidden="true"
                  >
                    <div
                      className="w-full h-full rounded-[50%] border border-[#FFD98A]/45"
                      style={{
                        background:
                          'radial-gradient(ellipse at center, rgba(255,122,89,0.48) 0%, rgba(255,217,138,0.22) 34%, rgba(20,12,24,0.92) 72%, rgba(8,5,12,0.98) 100%)',
                        boxShadow:
                          '0 22px 46px rgba(0,0,0,0.82), 0 0 32px rgba(255,122,89,0.25), inset 0 1px 0 rgba(255,255,255,0.28)',
                      }}
                    />
                    <div className="absolute inset-[14%] rounded-[50%] border border-white/15" />
                    <div className="absolute inset-[28%] rounded-[50%] border border-[#FFD98A]/35" />
                  </div>
                </div>
              </div>
            </div>
          </div>
        );
      }

      case 1: {
        const topArtist = summary.topArtists[0];
        const artistMinutes = topArtist ? Math.max(1, Math.round(topArtist.totalSec / 60)) : 0;
        const artistTopTrack =
          summary.topTracks.find(
            (t) => t.artist.toLowerCase() === (topArtist?.name || '').toLowerCase(),
          ) ?? summary.topTracks[0];

        return (
          <div className="flex flex-col justify-center gap-6 sm:gap-8 h-full">
            <div className="grid grid-cols-1 lg:grid-cols-[0.94fr_1.16fr] gap-6 sm:gap-10 lg:gap-14 items-center">
              {/* Left Orbital Vinyl Disc with Floating Crown & Music Notes */}
              <div
                className={`${staggerClass} flex items-center justify-center`}
                style={animStyle(1, reducedMotion)}
              >
                <div
                  className={`relative flex items-center justify-center ${
                    isStory
                      ? 'w-[min(68vw,35dvh)] h-[min(68vw,35dvh)] sm:w-[320px] sm:h-[320px] lg:w-[400px] lg:h-[400px]'
                      : 'w-64 h-64 sm:w-80 sm:h-80 lg:w-[390px] lg:h-[390px]'
                  }`}
                >
                  {/* Warm Ambient Glow behind vinyl (no blur filter = zero flicker) */}
                  <div
                    className="pointer-events-none absolute inset-[-2%] rounded-full wrapped-gpu-layer"
                    style={{
                      background:
                        'radial-gradient(circle, rgba(255, 217, 138, 0.24) 0%, rgba(255, 122, 89, 0.18) 42%, transparent 70%)',
                    }}
                    aria-hidden="true"
                  />

                  {/* Diagonal Glowing Orbital Ring */}
                  <svg
                    viewBox="0 0 420 420"
                    className="pointer-events-none absolute inset-[-12%] h-[124%] w-[124%] z-20 overflow-visible"
                    aria-hidden="true"
                  >
                    <defs>
                      <linearGradient id="mxArtistOrbitGrad" x1="0%" y1="100%" x2="100%" y2="0%">
                        <stop offset="0%" stopColor="#FF7A59" stopOpacity="0.18" />
                        <stop offset="30%" stopColor="#FF7A59" stopOpacity="0.92" />
                        <stop offset="72%" stopColor="#FFD98A" stopOpacity="0.95" />
                        <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0.4" />
                      </linearGradient>
                    </defs>
                    <ellipse
                      cx="210"
                      cy="210"
                      rx="192"
                      ry="68"
                      fill="none"
                      stroke="url(#mxArtistOrbitGrad)"
                      strokeWidth="2.4"
                      transform="rotate(-18 210 210)"
                    />
                    <path
                      d="M58 258 L62 270 L74 274 L62 278 L58 290 L54 278 L42 274 L54 270 Z"
                      fill="#FFF3D1"
                      className={reducedMotion ? '' : 'wrapped-sparkle'}
                      style={{ transformOrigin: '58px 274px' }}
                    />
                    <path
                      d="M364 128 L367 136 L375 139 L367 142 L364 150 L361 142 L353 139 L361 136 Z"
                      fill="#FFD98A"
                      className={reducedMotion ? '' : 'wrapped-sparkle'}
                      style={{ transformOrigin: '364px 139px', animationDelay: '0.9s' }}
                    />
                  </svg>

                  {/* Floating Glowing Crown above vinyl */}
                  <div
                    className={`pointer-events-none absolute -top-[4%] left-[22%] z-30 -rotate-[12deg] text-[#FFD98A] drop-shadow-[0_0_16px_rgba(255,217,138,0.8)] ${
                      reducedMotion ? '' : 'wrapped-float'
                    }`}
                    aria-hidden="true"
                  >
                    <Crown className="h-9 w-9 sm:h-12 sm:w-12 stroke-[1.8]" />
                  </div>

                  {/* Floating Music Notes */}
                  <div
                    className={`pointer-events-none absolute top-[6%] right-[4%] z-30 rotate-[12deg] text-[#FF9E80] drop-shadow-[0_0_14px_rgba(255,122,89,0.75)] ${
                      reducedMotion ? '' : 'wrapped-float'
                    }`}
                    style={reducedMotion ? undefined : { animationDelay: '1.1s' }}
                    aria-hidden="true"
                  >
                    <Music2 className="h-7 w-7 sm:h-9 sm:w-9" />
                  </div>
                  <div
                    className={`pointer-events-none absolute bottom-[4%] left-[6%] z-30 -rotate-[10deg] text-[#FFD98A]/90 drop-shadow-[0_0_12px_rgba(255,217,138,0.6)] ${
                      reducedMotion ? '' : 'wrapped-float'
                    }`}
                    style={reducedMotion ? undefined : { animationDelay: '1.8s' }}
                    aria-hidden="true"
                  >
                    <Music2 className="h-6 w-6 sm:h-7 sm:w-7" />
                  </div>

                  {/* Spinning Vinyl Record synced with real playback */}
                  <div
                    className={`relative z-10 h-[84%] w-[84%] rounded-full flex items-center justify-center shadow-[0_32px_80px_rgba(0,0,0,0.85)] ${
                      reducedMotion ? '' : 'wrapped-vinyl-spin'
                    } ${!isPlaying && !reducedMotion ? 'wrapped-vinyl-paused' : ''}`}
                    style={{
                      background:
                        'conic-gradient(from 0deg, rgba(255,255,255,0.09) 0deg, rgba(12,8,14,0.95) 38deg, rgba(255,217,138,0.14) 95deg, rgba(10,6,12,0.98) 145deg, rgba(255,122,89,0.18) 215deg, rgba(12,8,14,0.96) 280deg, rgba(255,255,255,0.09) 360deg), repeating-radial-gradient(circle at center, #140E16 0 4px, #241922 4px 5.5px)',
                      boxShadow:
                        '0 36px 76px rgba(0,0,0,0.82), inset 0 0 60px rgba(255, 165, 102, 0.22), 0 0 0 1px rgba(255,217,138,0.32)',
                    }}
                  >
                    <div className="relative h-[44%] w-[44%] rounded-full overflow-hidden border-[3px] border-[#FFD98A]/80 shadow-2xl">
                      <img
                        src={topArtist?.coverUrl || FALLBACK_ART}
                        alt={topArtist?.name || 'Artista #1'}
                        referrerPolicy="no-referrer"
                        onError={(e) => {
                          if (e.currentTarget.src !== window.location.origin + FALLBACK_ART) {
                            e.currentTarget.src = FALLBACK_ART;
                          }
                        }}
                        className="h-full w-full object-cover"
                      />
                      <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                        <span className="h-3.5 w-3.5 sm:h-4 sm:w-4 rounded-full bg-[#09050B] border border-white/45" />
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              {/* Right Details Column */}
              <div className="flex flex-col gap-3 sm:gap-4.5 items-center lg:items-start text-center lg:text-left min-w-0">
                <div
                  className={`${staggerClass} flex flex-col items-center lg:items-start gap-1.5`}
                  style={animStyle(0, reducedMotion)}
                >
                  <p className="text-[11px] sm:text-xs font-extrabold tracking-[0.22em] uppercase text-white/88">
                    TU ARTISTA DEL AÑO
                  </p>
                  <span className="h-[2.5px] w-20 rounded-full bg-gradient-to-r from-[#FF7A59] via-[#FFD98A] to-transparent" />
                </div>

                {/* Bold Name + Sparkle + Curved Brush Underline */}
                <div
                  className={`${staggerClass} relative max-w-full flex flex-col items-center lg:items-start`}
                  style={animStyle(2, reducedMotion)}
                >
                  <div className="inline-flex items-center gap-2 sm:gap-3 max-w-full">
                    <h3
                      className="font-display font-black tracking-[-0.04em] leading-[0.95] text-white text-balance break-words max-w-full drop-shadow-[0_10px_30px_rgba(0,0,0,0.45)]"
                      style={{
                        fontSize: isStory
                          ? 'clamp(2.1rem, 6.8dvh, 5.1rem)'
                          : 'clamp(2.2rem, 5vw, 3.9rem)',
                      }}
                    >
                      {topArtist?.name || 'Tu artista favorito'}
                    </h3>
                    <Sparkles
                      className={`hidden sm:block h-7 w-7 text-[#FFD98A] shrink-0 drop-shadow-[0_0_12px_rgba(255,217,138,0.8)] ${
                        reducedMotion ? '' : 'wrapped-sparkle'
                      }`}
                      aria-hidden="true"
                    />
                  </div>
                  <svg
                    viewBox="0 0 360 18"
                    className="mt-1 w-[min(92%,340px)] h-3.5 sm:h-4 overflow-visible"
                    preserveAspectRatio="none"
                    aria-hidden="true"
                  >
                    <defs>
                      <linearGradient id="mxArtistUnderlineGrad" x1="0%" y1="0%" x2="100%" y2="0%">
                        <stop offset="0%" stopColor="#FF7A59" />
                        <stop offset="55%" stopColor="#FFD98A" />
                        <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0.25" />
                      </linearGradient>
                    </defs>
                    <path
                      d="M4 13 Q 160 2, 356 8"
                      fill="none"
                      stroke="url(#mxArtistUnderlineGrad)"
                      strokeWidth="3.2"
                      strokeLinecap="round"
                    />
                    <path
                      d="M36 16 Q 170 8, 312 12"
                      fill="none"
                      stroke="#FF7A59"
                      strokeOpacity="0.45"
                      strokeWidth="1.4"
                      strokeLinecap="round"
                    />
                  </svg>
                </div>

                <p
                  className={`${staggerClass} text-sm sm:text-xl font-semibold text-white/78`}
                  style={animStyle(3, reducedMotion)}
                >
                  <span className="font-mono tabular-nums font-bold text-[#FFD98A]">
                    {artistMinutes}
                  </span>{' '}
                  minutos ·{' '}
                  <span className="font-mono tabular-nums font-bold text-[#FF9E80]">
                    {summary.loyaltyPct}%
                  </span>{' '}
                  de tus escuchas
                </p>

                <div
                  className={`${staggerClass} flex flex-wrap items-center justify-center lg:justify-start gap-3 pt-1`}
                  style={animStyle(4, reducedMotion)}
                >
                  {artistTopTrack && (() => {
                    const isArtistTrackActive =
                      isPlaying &&
                      currentTrack?.artist.toLowerCase() === (topArtist?.name || '').toLowerCase();
                    return (
                      <button
                        type="button"
                        onClick={() =>
                          handlePlayRankedTrack(
                            artistTopTrack.trackId,
                            artistTopTrack.title,
                            artistTopTrack.artist,
                          )
                        }
                        className={`inline-flex items-center gap-3 bg-white hover:bg-[#FFF5DF] text-[#1C1110] px-5 py-3 rounded-full text-sm font-extrabold shadow-[0_14px_36px_rgba(0,0,0,0.45)] transition-transform active:scale-95 ${
                          reducedMotion ? '' : 'wrapped-sticker-pulse'
                        }`}
                      >
                        <span className="h-7 w-7 rounded-full bg-[#1C1110] text-white grid place-items-center shrink-0">
                          {isArtistTrackActive ? (
                            <WrappedEqualizerBars playing reducedMotion={reducedMotion} />
                          ) : (
                            <Play className="h-3.5 w-3.5 fill-current ml-0.5" aria-hidden="true" />
                          )}
                        </span>
                        <span className="truncate max-w-[235px]">
                          {isArtistTrackActive
                            ? `Sonando · ${topArtist?.name || artistTopTrack.title}`
                            : `Escuchar · ${topArtist?.name || artistTopTrack.title}`}
                        </span>
                      </button>
                    );
                  })()}

                  {topArtist && (
                    <button
                      type="button"
                      onClick={() => onOpenArtist(topArtist.name)}
                      className="inline-flex items-center gap-2 px-5 py-3 rounded-full border border-white/22 bg-[#160C28]/78 hover:bg-white/[0.15] text-xs sm:text-sm font-semibold text-white transition-colors whitespace-nowrap"
                    >
                      <UserCheck className="h-4 w-4 text-[#FFD98A]" aria-hidden="true" />
                      <span>Ver perfil</span>
                    </button>
                  )}
                </div>

                {/* Sleek bordered runner-up bar */}
                {summary.topArtists.length > 1 && (
                  <div
                    className={`${staggerClass} mt-1 w-full max-w-[640px] rounded-2xl border border-white/15 bg-[#0F0820]/74 px-3.5 py-2.5 sm:px-5 sm:py-3 flex flex-wrap items-center justify-center lg:justify-start gap-x-4 gap-y-2 text-xs sm:text-sm text-white/85 shadow-[0_12px_32px_rgba(0,0,0,0.35)]`}
                    style={animStyle(5, reducedMotion)}
                  >
                    {summary.topArtists.slice(1, 5).map((art, i) => (
                      <button
                        key={art.key}
                        type="button"
                        onClick={() => onOpenArtist(art.name)}
                        className={`inline-flex items-center gap-1.5 hover:text-[#FFD98A] transition-colors ${
                          i > 0 ? 'sm:border-l sm:border-white/12 sm:pl-4' : ''
                        }`}
                      >
                        <span className="font-mono text-[#FFD98A]/85 font-semibold tabular-nums">
                          #{i + 2}
                        </span>
                        <span className="font-semibold truncate max-w-[138px] text-white/92">
                          {art.name}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        );
      }

      case 2:
        return (
          <div className="flex flex-col justify-center items-center text-center gap-2.5 sm:gap-4 h-full max-w-4xl mx-auto">
            <p
              className={`${staggerClass} text-[11px] sm:text-xs font-extrabold tracking-[0.2em] uppercase text-white/85`}
              style={animStyle(0, reducedMotion)}
            >
              MINUTOS ESCUCHADOS
            </p>

            <MinutesCounter
              value={summary.totalMinutes}
              animate={isStory && !reducedMotion}
              className={`${staggerClass} font-display font-black tracking-[-0.05em] leading-[0.86] text-transparent bg-clip-text bg-gradient-to-b from-white via-[#FFD98A] to-[#FF7A59] tabular-nums`}
              style={{
                fontSize: isStory ? 'clamp(3.6rem, 15dvh, 12.2rem)' : 'clamp(4rem, 13vw, 8.5rem)',
                ...animStyle(1, reducedMotion),
              }}
            />

            <p
              className={`${staggerClass} font-display text-2xl sm:text-4xl lg:text-5xl font-black tracking-[-0.02em] text-white/95`}
              style={animStyle(2, reducedMotion)}
            >
              minutos
            </p>

            <div
              className={`${staggerClass} flex flex-wrap items-center justify-center gap-2 sm:gap-3 pt-1`}
              style={animStyle(3, reducedMotion)}
            >
              <span className="rounded-xl border border-white/15 bg-[#120822]/72 px-3 py-1.5 text-xs sm:text-sm font-semibold text-white/90 tabular-nums">
                {formatHumanTimeSpan(summary.totalSec)}
              </span>
              <span className="rounded-xl border border-white/15 bg-[#120822]/72 px-3 py-1.5 text-xs sm:text-sm font-semibold text-white/90 tabular-nums">
                <span className="text-[#FFD98A] font-bold">{summary.activeDays}</span>{' '}
                {summary.activeDays === 1 ? 'día activo' : 'días activos'}
              </span>
              <span className="rounded-xl border border-[#FFD98A]/30 bg-[#1A0D2E]/78 px-3 py-1.5 text-xs sm:text-sm font-semibold text-white/90 tabular-nums">
                Racha <span className="text-[#FFD98A] font-bold">{summary.bestStreakDays}</span>{' '}
                {summary.bestStreakDays === 1 ? 'día' : 'días'}
              </span>
            </div>

            <p
              className={`${staggerClass} text-xs sm:text-base font-medium text-white/75`}
              style={animStyle(4, reducedMotion)}
            >
              <span className="text-[#FFD98A] font-bold font-mono tabular-nums">
                {summary.uniqueTracks.toLocaleString('es-ES')}
              </span>{' '}
              canciones distintas ·{' '}
              <span className="text-white font-bold font-mono tabular-nums">
                {summary.uniqueGenres}
              </span>{' '}
              géneros · mes pico{' '}
              <span className="text-[#FFD98A] font-bold">{summary.topMonthLabel}</span>
            </p>

            <div
              className={`${staggerClass} w-full max-w-xl pt-2 sm:pt-3`}
              style={animStyle(5, reducedMotion)}
            >
              <div className="rounded-2xl border border-white/12 bg-[#0E071B]/68 px-3 pt-3 pb-2 sm:px-4 sm:pt-4 sm:pb-2.5">
                <div className="h-16 sm:h-20 flex items-end gap-1.5 border-b border-white/12 pb-1.5">
                  {summary.monthlyTotals.map((m) => {
                    const mPct =
                      m.totalSec > 0
                        ? Math.max(12, Math.round((m.totalSec / maxMonthVal) * 100))
                        : 6;
                    const isPeak = m.fullLabel === summary.topMonthLabel && m.totalSec > 0;
                    return (
                      <div
                        key={m.monthIndex}
                        className="flex-1 h-full flex flex-col justify-end items-center gap-1"
                        title={`${m.fullLabel}: ${formatHumanTimeSpan(m.totalSec)}`}
                      >
                        <div className="w-full flex-1 flex items-end">
                          <div
                            className={`w-full rounded-t-md ${
                              isPeak
                                ? 'bg-gradient-to-t from-[#FF7A59] to-[#FFD98A] shadow-[0_0_14px_rgba(255,217,138,0.45)]'
                                : m.totalSec > 0
                                  ? 'bg-white/38'
                                  : 'bg-white/10'
                            }`}
                            style={{ height: `${mPct}%` }}
                          />
                        </div>
                        <span
                          className={`font-mono text-[10px] ${
                            isPeak ? 'text-[#FFD98A] font-bold' : 'text-white/60'
                          }`}
                        >
                          {m.shortLabel[0]}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>
        );

      case 3: {
        const topSong = summary.topTracks[0];
        return (
          <div className="grid grid-cols-1 lg:grid-cols-[0.88fr_1.18fr] gap-4 sm:gap-7 lg:gap-12 items-center h-full">
            <div
              className={`${staggerClass} flex flex-col items-center justify-center`}
              style={animStyle(1, reducedMotion)}
            >
              {topSong && (
                <button
                  type="button"
                  onClick={() =>
                    handlePlayRankedTrack(topSong.trackId, topSong.title, topSong.artist)
                  }
                  className={`group relative rounded-[24px] sm:rounded-[28px] overflow-hidden shadow-[0_36px_90px_rgba(0,0,0,0.75)] ring-4 ring-white/10 focus:outline-none focus-visible:ring-white/60 ${
                    isStory
                      ? 'w-[min(42vw,22dvh)] h-[min(42vw,22dvh)] sm:w-56 sm:h-56 lg:w-[340px] lg:h-[340px]'
                      : 'w-52 h-52 sm:w-68 sm:h-68 lg:w-[360px] lg:h-[360px]'
                  }`}
                >
                  <img
                    src={topSong.coverUrl || FALLBACK_ART}
                    alt={`Portada de ${topSong.title}`}
                    referrerPolicy="no-referrer"
                    onError={(e) => {
                      if (e.currentTarget.src !== window.location.origin + FALLBACK_ART) {
                        e.currentTarget.src = FALLBACK_ART;
                      }
                    }}
                    className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-transparent to-transparent flex items-end justify-between p-3 sm:p-5">
                    {currentTrack &&
                    currentTrack.title.toLowerCase() === topSong.title.toLowerCase() &&
                    isPlaying ? (
                      <span className="inline-flex items-center gap-1.5 text-[11px] sm:text-xs font-bold text-[#FFD98A]">
                        <WrappedEqualizerBars playing reducedMotion={reducedMotion} />
                        <span className="hidden sm:inline">Sonando</span>
                      </span>
                    ) : (
                      <span className="hidden sm:inline text-xs font-semibold text-white/90">
                        Pulsa para escuchar
                      </span>
                    )}
                    <span className="h-9 w-9 sm:h-11 sm:w-11 ml-auto sm:ml-0 rounded-full bg-white text-[#1A0A2E] flex items-center justify-center shadow-xl transition-transform group-hover:scale-110">
                      {currentTrack &&
                      currentTrack.title.toLowerCase() === topSong.title.toLowerCase() &&
                      isPlaying ? (
                        <Pause className="h-4 w-4 sm:h-5 sm:w-5 fill-current" aria-hidden="true" />
                      ) : (
                        <Play className="h-4 w-4 sm:h-5 sm:w-5 fill-current ml-0.5" aria-hidden="true" />
                      )}
                    </span>
                  </div>
                </button>
              )}
            </div>

            <div className="flex flex-col gap-2.5 sm:gap-4 min-w-0">
              <div className="text-center lg:text-left">
                <p
                  className={`${staggerClass} text-[11px] sm:text-xs font-extrabold tracking-[0.2em] uppercase text-[#FF9E80]`}
                  style={animStyle(0, reducedMotion)}
                >
                  CANCIÓN DEL AÑO
                </p>
                {topSong && (
                  <>
                    <h3
                      className={`${staggerClass} font-display font-black tracking-[-0.03em] leading-[0.98] text-white mt-1 sm:mt-2 text-balance`}
                      style={{
                        fontSize: isStory
                          ? 'clamp(1.5rem, 4.4dvh, 4rem)'
                          : 'clamp(1.85rem, 4vw, 3rem)',
                        ...animStyle(2, reducedMotion),
                      }}
                    >
                      {topSong.title}
                    </h3>
                    <p
                      className={`${staggerClass} text-xs sm:text-lg font-semibold text-white/75 mt-1 sm:mt-2`}
                      style={animStyle(3, reducedMotion)}
                    >
                      {topSong.artist} ·{' '}
                      <span className="text-[#FFD98A] font-mono tabular-nums font-bold">
                        {topSong.plays}
                      </span>{' '}
                      {topSong.plays === 1 ? 'vez' : 'veces'} ·{' '}
                      <span className="font-mono tabular-nums">
                        {formatHumanTimeSpan(topSong.totalSec)}
                      </span>
                    </p>
                  </>
                )}
              </div>

              <div
                className={`${staggerClass} flex flex-col gap-1.5 sm:gap-2 pt-1`}
                style={animStyle(4, reducedMotion)}
              >
                {summary.topTracks.map((track, i) => {
                  const isRowCurrent =
                    Boolean(currentTrack) &&
                    (currentTrack?.id === track.trackId ||
                      (currentTrack?.title.toLowerCase() === track.title.toLowerCase() &&
                        currentTrack?.artist.toLowerCase() === track.artist.toLowerCase()));
                  return (
                    <button
                      key={track.trackId}
                      type="button"
                      onClick={() => handlePlayRankedTrack(track.trackId, track.title, track.artist)}
                      className={`w-full rounded-xl sm:rounded-2xl border px-3 py-2 sm:px-3.5 sm:py-2.5 flex items-center gap-2.5 sm:gap-3 text-left transition-colors group ${
                        isRowCurrent
                          ? 'border-[#FFD98A]/55 bg-[#2A1546]/88 shadow-[0_6px_24px_rgba(255,217,138,0.12)]'
                          : 'border-white/12 bg-[#0F0820]/74 hover:bg-white/12'
                      }`}
                    >
                      <span
                        className={`font-mono text-[11px] sm:text-xs font-bold tabular-nums w-6 h-6 rounded-full flex items-center justify-center shrink-0 ${
                          isRowCurrent
                            ? 'bg-[#FFD98A]/20 text-[#FFD98A]'
                            : i === 0
                              ? 'bg-[#FFD98A] text-[#1A0A2E]'
                              : 'bg-white/10 text-white/80'
                        }`}
                      >
                        {isRowCurrent && isPlaying ? (
                          <WrappedEqualizerBars playing reducedMotion={reducedMotion} />
                        ) : (
                          i + 1
                        )}
                      </span>
                      <img
                        src={track.coverUrl || FALLBACK_ART}
                        alt={track.title}
                        referrerPolicy="no-referrer"
                        onError={(e) => {
                          if (e.currentTarget.src !== window.location.origin + FALLBACK_ART) {
                            e.currentTarget.src = FALLBACK_ART;
                          }
                        }}
                        className="h-9 w-9 sm:h-10 sm:w-10 rounded-lg object-cover border border-white/15 shrink-0"
                      />
                      <div className="min-w-0 flex-1">
                        <p
                          className={`text-xs sm:text-sm font-semibold truncate ${
                            isRowCurrent
                              ? 'text-[#FFD98A]'
                              : 'text-white group-hover:text-[#FFD98A]'
                          }`}
                        >
                          {track.title}
                        </p>
                        <p className="text-[11px] sm:text-xs text-white/62 truncate">
                          {track.artist}
                        </p>
                      </div>
                      <span className="font-mono text-[11px] sm:text-xs tabular-nums text-white/75 shrink-0">
                        {formatHumanTimeSpan(track.totalSec)}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        );
      }

      case 4:
        return (
          <div className="grid grid-cols-1 lg:grid-cols-[1.15fr_0.85fr] gap-4 sm:gap-7 lg:gap-12 items-center h-full">
            <div className="flex flex-col gap-3 sm:gap-5 items-center lg:items-start text-center lg:text-left">
              <p
                className={`${staggerClass} text-[11px] sm:text-xs font-extrabold tracking-[0.2em] uppercase text-[#FCD34D]`}
                style={animStyle(0, reducedMotion)}
              >
                TU PERFIL SONORO
              </p>

              <h3
                className={`${staggerClass} font-display font-black tracking-[-0.03em] leading-[0.98] text-transparent bg-clip-text bg-gradient-to-r from-white via-[#FFD98A] to-[#FF7A59] text-balance`}
                style={{
                  fontSize: isStory ? 'clamp(1.75rem, 5.2dvh, 4.5rem)' : 'clamp(2rem, 4.5vw, 3.4rem)',
                  ...animStyle(1, reducedMotion),
                }}
              >
                {summary.archetype.title}
              </h3>

              <p
                className={`${staggerClass} text-xs sm:text-lg text-white/80 leading-relaxed max-w-xl`}
                style={animStyle(2, reducedMotion)}
              >
                {summary.archetype.subtitle}
              </p>

              <div
                className={`${staggerClass} w-full grid grid-cols-2 gap-2.5 sm:gap-3.5 pt-1`}
                style={animStyle(3, reducedMotion)}
              >
                <div className="rounded-2xl border border-white/14 bg-[#0F0820]/76 p-3 sm:p-4 text-left">
                  <p className="text-[11px] sm:text-xs text-white/62">Horario favorito</p>
                  <p className="font-mono text-lg sm:text-2xl font-bold text-[#FFD98A] tabular-nums mt-0.5 sm:mt-1">
                    {summary.peakHourLabel}
                  </p>
                  <p className="text-[11px] sm:text-xs text-white/82 mt-0.5 truncate">{summary.peakPeriodLabel}</p>
                </div>

                <div className="rounded-2xl border border-white/14 bg-[#0F0820]/76 p-3 sm:p-4 text-left">
                  <p className="text-[11px] sm:text-xs text-white/62">Canción en bucle</p>
                  <p className="font-display text-sm sm:text-lg font-bold text-white truncate mt-0.5 sm:mt-1">
                    {summary.repeatTrackTitle}
                  </p>
                  <p className="font-mono text-[11px] sm:text-xs text-[#FF9E80] tabular-nums mt-0.5">
                    {summary.repeatStreakCount}× seguidas
                  </p>
                </div>
              </div>
            </div>

            <div
              className={`${staggerClass} flex flex-col items-center justify-center rounded-3xl border border-white/14 bg-[#0F0820]/76 p-4 sm:p-7 shadow-[0_24px_64px_rgba(0,0,0,0.45)]`}
              style={animStyle(2, reducedMotion)}
            >
              <RadialClockDial
                hourTotals={summary.hourTotals}
                peakHour={summary.peakHour}
                peakHourLabel={summary.peakHourLabel}
              />
              <p className="text-[11px] sm:text-xs text-white/65 mt-2 sm:mt-3 text-center">
                Distribución de escucha en las 24 horas del día
              </p>
            </div>
          </div>
        );

      case 5: {
        const dominantGenre = summary.topGenres[0];
        return (
          <div className="grid grid-cols-1 lg:grid-cols-[0.9fr_1.35fr] gap-5 sm:gap-8 lg:gap-14 items-center h-full">
            <div className="flex flex-col gap-2.5 sm:gap-4 items-center lg:items-start text-center lg:text-left">
              <p
                className={`${staggerClass} text-[11px] sm:text-xs font-extrabold tracking-[0.2em] uppercase text-[#F9A8D4]`}
                style={animStyle(0, reducedMotion)}
              >
                TU ADN MUSICAL
              </p>

              <h3
                className={`${staggerClass} font-display font-black tracking-[-0.03em] leading-[0.96] text-white text-balance`}
                style={{
                  fontSize: isStory ? 'clamp(2rem, 6.2dvh, 5rem)' : 'clamp(2.2rem, 4.5vw, 3.6rem)',
                  ...animStyle(1, reducedMotion),
                }}
              >
                {dominantGenre?.name && dominantGenre.name !== 'Música'
                  ? dominantGenre.name
                  : 'Urbano / Pop'}
                <span className="block text-base sm:text-2xl lg:text-3xl font-bold text-white/60 mt-1.5 sm:mt-3 tracking-[-0.01em]">
                  {dominantGenre
                    ? `${dominantGenre.sharePct}% de tus sesiones`
                    : `${summary.uniqueGenres} estilos`}
                </span>
              </h3>

              <p
                className={`${staggerClass} text-xs sm:text-base text-white/75 max-w-md leading-relaxed`}
                style={animStyle(2, reducedMotion)}
              >
                Exploraste{' '}
                <span className="font-mono font-bold text-[#FFD98A] tabular-nums">
                  {summary.uniqueGenres}
                </span>{' '}
                {summary.uniqueGenres === 1 ? 'género distinto' : 'géneros distintos'} durante el{' '}
                {summary.year}.
              </p>
            </div>

            <div className="flex flex-col gap-3.5 sm:gap-5">
              {summary.topGenres.map((genre, i) => {
                const pal = GENRE_BAR_PALETTE[i % GENRE_BAR_PALETTE.length];
                const barWidth = Math.max(8, genre.sharePct);
                const label = genre.name === 'Música' ? 'Fusión / Libre' : genre.name;
                return (
                  <div
                    key={genre.name}
                    className={`${staggerClass} flex flex-col gap-1.5 sm:gap-2`}
                    style={animStyle(i + 2, reducedMotion)}
                  >
                    <div className="flex items-baseline justify-between gap-3 text-sm sm:text-xl font-bold text-white/95">
                      <span className="inline-flex items-baseline gap-2 min-w-0">
                        <span className="font-mono text-[11px] sm:text-xs font-bold text-[#FFD98A]/80 tabular-nums shrink-0">
                          0{i + 1}
                        </span>
                        <span className="truncate">{label}</span>
                      </span>
                      <span className="font-mono tabular-nums text-white shrink-0">
                        {genre.sharePct}%{' '}
                        <span className="text-[11px] sm:text-sm font-medium text-white/55">
                          · {formatHumanTimeSpan(genre.totalSec)}
                        </span>
                      </span>
                    </div>
                    <div className="h-3.5 sm:h-5 rounded-full bg-white/10 overflow-hidden">
                      <div
                        className={`h-full rounded-full ${
                          isStory && !reducedMotion ? 'wrapped-bar-fill' : ''
                        }`}
                        style={{
                          width: `${barWidth}%`,
                          background: `linear-gradient(90deg, ${pal.c1}, ${pal.c2})`,
                          boxShadow: `0 0 18px ${pal.c2}66`,
                          ...(isStory && !reducedMotion ? ({ '--wi': i + 2 } as CSSProperties) : {}),
                        }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        );
      }

      case 6:
      default: {
        const mosaicCovers = Array.from(
          new Set(
            summary.topTracks.map((t) => t.coverUrl).filter((c): c is string => Boolean(c)),
          ),
        ).slice(0, 4);

        return (
          <div className="flex flex-col gap-3 sm:gap-4 max-w-4xl mx-auto w-full">
            <div
              className={`${staggerClass} relative overflow-hidden rounded-2xl sm:rounded-3xl border border-white/18 bg-gradient-to-br from-[#1C0F36] via-[#100920] to-[#080412] p-4 sm:p-6 flex flex-col gap-3 sm:gap-4 shadow-[0_28px_80px_rgba(0,0,0,0.72)]`}
              style={animStyle(0, reducedMotion)}
            >
              <div className="pointer-events-none absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-[#9333EA] via-[#FF7A59] to-[#FFD98A]" />

              <div className="flex flex-wrap items-center justify-between gap-2.5 sm:gap-4">
                <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
                  {userPhotoUrl && !avatarError ? (
                    <img
                      src={userPhotoUrl}
                      alt={userName || 'Perfil'}
                      referrerPolicy="no-referrer"
                      onError={() => setAvatarError(true)}
                      className="h-10 w-10 sm:h-12 sm:w-12 rounded-full object-cover border-2 border-[#C084FC]/70 shrink-0 shadow-lg"
                    />
                  ) : (
                    <img
                      src="/assets/aistudio/Imagen_de_ChatGPT_18_dic_2026__09_29_52_e61e2569.png"
                      alt="MeloDix"
                      className="h-10 w-10 sm:h-12 sm:w-12 rounded-xl object-cover border border-[#C084FC]/50 shrink-0 shadow-lg"
                    />
                  )}
                  <div className="min-w-0">
                    <p className="text-[11px] sm:text-xs font-medium text-[#D8B4FE]">
                      MeloDix Wrapped · {summary.year}
                    </p>
                    <p className="font-display text-base sm:text-lg font-bold text-white truncate">
                      {userName || 'Tu resumen del año'}
                    </p>
                  </div>
                </div>

                <div className="text-left sm:text-right">
                  <p className="text-[10px] sm:text-xs text-[#C4B5FD]">Perfil sonoro</p>
                  <p className="font-display text-sm sm:text-base font-bold text-[#FFD98A]">
                    {summary.archetype.title}
                  </p>
                </div>
              </div>

              {mosaicCovers.length > 0 && (
                <div className="grid grid-cols-4 gap-2 sm:gap-3">
                  {mosaicCovers.map((url, cIdx) => (
                    <div
                      key={cIdx}
                      className="aspect-square rounded-xl sm:rounded-2xl overflow-hidden border border-white/18 bg-[#150E26] shadow-xl"
                    >
                      <img
                        src={url}
                        alt=""
                        referrerPolicy="no-referrer"
                        onError={(e) => {
                          if (e.currentTarget.src !== window.location.origin + FALLBACK_ART) {
                            e.currentTarget.src = FALLBACK_ART;
                          }
                        }}
                        className="h-full w-full object-cover"
                      />
                    </div>
                  ))}
                </div>
              )}

              <div className="grid grid-cols-2 gap-3.5 sm:gap-6 pt-2.5 sm:pt-3 border-t border-white/12">
                <div className="min-w-0">
                  <p className="text-[11px] sm:text-xs font-semibold text-[#C084FC] mb-1.5 sm:mb-2">Top Artistas</p>
                  <ol className="flex flex-col gap-1 sm:gap-1.5">
                    {summary.topArtists.map((artist, i) => (
                      <li key={artist.key} className="flex items-center gap-2 sm:gap-3 text-xs sm:text-sm min-w-0">
                        <span className="font-mono text-[11px] sm:text-xs tabular-nums text-[#FFD98A] w-3.5 sm:w-4 shrink-0">
                          {i + 1}
                        </span>
                        <button
                          type="button"
                          onClick={() => onOpenArtist(artist.name)}
                          className="font-medium text-white hover:text-[#E9D5FF] truncate text-left"
                        >
                          {artist.name}
                        </button>
                      </li>
                    ))}
                  </ol>
                </div>

                <div className="min-w-0">
                  <p className="text-[11px] sm:text-xs font-semibold text-[#FF9E80] mb-1.5 sm:mb-2">Top Canciones</p>
                  <ol className="flex flex-col gap-1 sm:gap-1.5">
                    {summary.topTracks.map((track, i) => (
                      <li key={track.trackId} className="flex items-center gap-2 sm:gap-3 text-xs sm:text-sm min-w-0">
                        <span className="font-mono text-[11px] sm:text-xs tabular-nums text-[#FF9E80] w-3.5 sm:w-4 shrink-0">
                          {i + 1}
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            handlePlayRankedTrack(track.trackId, track.title, track.artist)
                          }
                          className="font-medium text-white hover:text-[#FFD98A] truncate text-left"
                        >
                          {track.title}
                        </button>
                      </li>
                    ))}
                  </ol>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2 sm:gap-3 pt-2.5 sm:pt-3.5 border-t border-white/12">
                <div>
                  <p className="text-[10px] sm:text-xs text-[#C4B5FD]">Minutos</p>
                  <p className="font-display text-lg sm:text-3xl font-bold text-white tabular-nums mt-0.5">
                    {summary.totalMinutes}
                  </p>
                </div>
                <div>
                  <p className="text-[10px] sm:text-xs text-[#C4B5FD]">Género #1</p>
                  <p className="font-display text-lg sm:text-3xl font-bold text-white truncate mt-0.5">
                    {summary.topGenres[0]?.name || 'Música'}
                  </p>
                </div>
                <div>
                  <p className="text-[10px] sm:text-xs text-[#C4B5FD]">Hora pico</p>
                  <p className="font-mono text-lg sm:text-3xl font-bold text-white tabular-nums mt-0.5">
                    {summary.peakHourLabel}
                  </p>
                </div>
              </div>
            </div>

            <div
              className={`${staggerClass} flex flex-wrap items-center justify-center sm:justify-start gap-2`}
              style={animStyle(2, reducedMotion)}
            >
              <button
                type="button"
                onClick={() => setShareModalOpen(true)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-[#9333EA] hover:bg-[#A855F7] text-white text-xs font-semibold transition-colors whitespace-nowrap"
              >
                <Share2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Compartir tarjeta</span>
              </button>

              <button
                type="button"
                disabled={downloadingPoster}
                onClick={() => void handleDownloadPoster()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full border border-white/18 bg-white/10 hover:bg-white/18 disabled:opacity-60 text-white text-xs font-medium transition-colors whitespace-nowrap"
              >
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{downloadingPoster ? 'Generando...' : 'PNG'}</span>
              </button>

              <button
                type="button"
                onClick={() => void handleCopySummary()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full border border-white/18 bg-white/10 hover:bg-white/18 text-xs font-medium text-white transition-colors whitespace-nowrap"
              >
                {copiedNotice ? (
                  <Check className="h-3.5 w-3.5 text-[#6EE7B7]" aria-hidden="true" />
                ) : (
                  <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                <span>{copiedNotice ? 'Copiado' : 'Copiar resumen'}</span>
              </button>

              <button
                type="button"
                onClick={handleCreatePlaylist}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full border border-[#463178] bg-[#1E1336] hover:bg-[#2A1B4D] text-xs font-medium text-[#E9D5FF] transition-colors whitespace-nowrap"
              >
                <ListMusic className="h-3.5 w-3.5 text-[#C084FC]" aria-hidden="true" />
                <span>
                  {playlistCreatedNotice
                    ? `Playlist Top ${summary.year} creada`
                    : `Guardar Top ${summary.year}`}
                </span>
              </button>
            </div>
          </div>
        );
      }
    }
  };

  if (viewMode === 'story') {
    const activeTheme = SLIDE_THEMES[slideIndex] ?? SLIDE_THEMES[0];
    const soundActive = musicEnabled && isPlaying && !muted;

    return (
      <section
        ref={stageRef}
        aria-label={`MeloDix Wrapped ${summary.year}`}
        onTouchStart={handleTouchStart}
        onTouchEnd={handleTouchEnd}
        onClick={handleStorySurfaceClick}
        className="fixed inset-0 z-50 h-[100dvh] w-screen overflow-hidden bg-[#050308] text-white flex flex-col justify-between select-none"
        style={{ isolation: 'isolate' }}
      >
        {/* Pure GPU Crossfading Slide Surface Layers (only opacity animates = zero mobile flicker) */}
        <div
          className={`pointer-events-none fixed inset-0 wrapped-gpu-layer transition-opacity duration-500 ${
            ambToggle ? 'opacity-0' : 'opacity-100'
          }`}
          style={{ background: ambLayers[0], willChange: 'opacity' }}
          aria-hidden="true"
        />
        <div
          className={`pointer-events-none fixed inset-0 wrapped-gpu-layer transition-opacity duration-500 ${
            ambToggle ? 'opacity-100' : 'opacity-0'
          }`}
          style={{ background: ambLayers[1], willChange: 'opacity' }}
          aria-hidden="true"
        />

        {/* Subtle GPU-promoted Backdrop Art (removed heavy feTurbulence noise + mix-blend-overlay flicker) */}
        {stageBackdropArt && (
          <img
            src={stageBackdropArt}
            alt=""
            referrerPolicy="no-referrer"
            decoding="async"
            className="pointer-events-none fixed inset-0 h-full w-full object-cover opacity-[0.14] blur-2xl wrapped-gpu-layer"
            style={{ transform: 'translate3d(0,0,0) scale(1.18)' }}
          />
        )}
        <div
          className="pointer-events-none fixed inset-0"
          style={{
            background:
              'radial-gradient(ellipse at 50% 10%, rgba(255,255,255,0.06), transparent 55%), linear-gradient(180deg, rgba(5,3,8,0.32) 0%, transparent 24%, transparent 74%, rgba(5,3,8,0.62) 100%)',
          }}
          aria-hidden="true"
        />

        {/* Flowing Silk Wave Ribbons (gentle GPU transform drift) */}
        <svg
          viewBox="0 0 1440 900"
          preserveAspectRatio="xMidYMid slice"
          className={`pointer-events-none fixed inset-0 h-full w-full z-[1] opacity-65 ${
            reducedMotion ? '' : 'wrapped-wave-drift'
          }`}
          aria-hidden="true"
        >
          <defs>
            <linearGradient id="mxWrappedSilkA" x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0%" stopColor={activeTheme.accentColor} stopOpacity="0" />
              <stop offset="40%" stopColor={activeTheme.accentColor} stopOpacity="0.26" />
              <stop offset="78%" stopColor="#FF7A59" stopOpacity="0.20" />
              <stop offset="100%" stopColor="#FF7A59" stopOpacity="0" />
            </linearGradient>
            <linearGradient id="mxWrappedSilkB" x1="0%" y1="100%" x2="100%" y2="0%">
              <stop offset="0%" stopColor="#FF7A59" stopOpacity="0" />
              <stop offset="45%" stopColor="#FF7A59" stopOpacity="0.22" />
              <stop offset="85%" stopColor={activeTheme.accentColor} stopOpacity="0.14" />
              <stop offset="100%" stopColor={activeTheme.accentColor} stopOpacity="0" />
            </linearGradient>
          </defs>
          <path
            d="M-60,760 C240,650 510,870 860,750 C1120,660 1280,760 1500,670 L1500,920 L-60,920 Z"
            fill="url(#mxWrappedSilkB)"
          />
          <path
            d="M-80,820 C220,700 540,910 910,775 C1155,686 1315,810 1520,715"
            fill="none"
            stroke="url(#mxWrappedSilkA)"
            strokeWidth="2.4"
          />
          <path
            d="M-40,170 C240,70 460,240 760,120 C1040,10 1250,150 1500,65"
            fill="none"
            stroke="url(#mxWrappedSilkA)"
            strokeWidth="1.6"
            opacity="0.55"
          />
          <g fill={activeTheme.accentColor} opacity="0.6">
            <path d="M188 188 L191 196 L199 199 L191 202 L188 210 L185 202 L177 199 L185 196 Z" />
            <path d="M1260 175 L1263 182 L1270 185 L1263 188 L1260 195 L1257 188 L1250 185 L1257 182 Z" />
            <path d="M1110 740 L1113 748 L1121 751 L1113 754 L1110 762 L1107 754 L1099 751 L1107 748 Z" />
          </g>
        </svg>

        {/* Top Chrome: Ref-Driven Segmented Progress Bar + Brand + Sound & Actions */}
        <header className="relative z-30 w-full px-3.5 pt-[calc(0.45rem+var(--safe-top))] sm:px-8 sm:pt-[calc(0.75rem+var(--safe-top))] flex flex-col gap-1.5 sm:gap-2.5 shrink-0">
          <div
            className="w-full max-w-[920px] mx-auto flex items-center gap-1.5 sm:gap-2"
            role="tablist"
            aria-label="Capítulos del Wrapped"
          >
            {SLIDE_THEMES.map((theme, idx) => {
              const isCurrent = idx === slideIndex;
              return (
                <button
                  key={theme.id}
                  type="button"
                  role="tab"
                  aria-selected={isCurrent}
                  aria-label={`Capítulo ${idx + 1}: ${theme.label}`}
                  onClick={() => goToSlide(idx)}
                  className="flex-1 py-2 cursor-pointer group"
                >
                  <span className="block h-[3px] w-full rounded-full bg-white/18 overflow-hidden">
                    <span
                      ref={(el) => {
                        progressBarRefs.current[idx] = el;
                      }}
                      className="block h-full w-full origin-left rounded-full bg-gradient-to-r from-white to-[#FFE9C4] will-change-transform"
                      style={{
                        transform: `scaleX(${idx < slideIndex ? 1 : 0})`,
                      }}
                    />
                  </span>
                </button>
              );
            })}
          </div>

          <div className="w-full max-w-[1440px] mx-auto flex items-center justify-between gap-2 sm:gap-3">
            <div className="flex items-center gap-2 sm:gap-2.5 min-w-0">
              {userPhotoUrl && !avatarError ? (
                <img
                  src={userPhotoUrl}
                  alt={userName || 'Perfil'}
                  referrerPolicy="no-referrer"
                  onError={() => setAvatarError(true)}
                  className="h-7 w-7 sm:h-8 sm:w-8 rounded-full object-cover border border-white/25 shrink-0"
                />
              ) : (
                <img
                  src={FALLBACK_ART}
                  alt="MeloDix"
                  className="h-7 w-7 sm:h-8 sm:w-8 rounded-full object-cover border border-white/20 shrink-0"
                />
              )}
              <div className="min-w-0">
                <p className="text-[11px] sm:text-xs font-extrabold tracking-[0.1em] sm:tracking-[0.18em] uppercase text-white/88 whitespace-nowrap">
                  MeloDix <span className="text-[#FFD98A]">Wrapped</span> · {summary.year}
                </p>
                <p className="text-[10px] sm:text-[11px] text-white/58 truncate">
                  {activeTheme.label} · {slideIndex + 1}/{totalSlides}
                  {isAdmin && adminDemoMode ? ' · Vista previa Admin' : ''}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
              <div
                className={`hidden xl:flex items-center gap-2 text-[11px] font-medium text-white/48 px-3 py-1.5 rounded-full bg-black/35 border border-white/10 transition-opacity duration-500 ${
                  hintFaded ? 'opacity-0 pointer-events-none' : 'opacity-100'
                }`}
              >
                <kbd className="bg-white/10 px-1.5 py-0.5 rounded font-mono text-[10px]">←</kbd>
                <kbd className="bg-white/10 px-1.5 py-0.5 rounded font-mono text-[10px]">→</kbd>
                <span>navegar ·</span>
                <kbd className="bg-white/10 px-1.5 py-0.5 rounded font-mono text-[10px]">espacio</kbd>
                <span>pausa</span>
              </div>

              {isAdmin && adminDemoMode && (
                <button
                  type="button"
                  onClick={() => setAdminDemoMode(false)}
                  className="px-3 py-1.5 rounded-full border border-[#C084FC]/45 bg-[#2A1552]/85 hover:bg-[#3A1E6F] text-xs font-semibold text-[#F3E8FF] transition-colors whitespace-nowrap"
                >
                  Salir preview
                </button>
              )}

              {summary.availableYears.length > 1 && (
                <div className="hidden sm:inline-flex items-center gap-1 rounded-full border border-white/12 bg-black/40 p-0.5">
                  {summary.availableYears.map((yr) => (
                    <button
                      key={yr}
                      type="button"
                      onClick={() => {
                        setSelectedYear(yr);
                        goToSlide(0);
                      }}
                      className={`px-2.5 py-1 rounded-full font-mono text-[11px] font-semibold transition-colors whitespace-nowrap ${
                        yr === summary.year
                          ? 'bg-[#9333EA] text-white'
                          : 'text-white/70 hover:text-white'
                      }`}
                    >
                      {yr}
                    </button>
                  ))}
                </div>
              )}

              <button
                type="button"
                onClick={handleToggleSoundButton}
                aria-label={soundActive ? 'Silenciar música del Wrapped' : 'Activar música del Wrapped'}
                className={`h-9 w-9 sm:w-auto sm:px-3 rounded-full border inline-flex items-center justify-center gap-1.5 text-xs font-medium transition-colors shrink-0 ${
                  soundActive
                    ? 'border-[#FFD98A]/45 bg-[#22123A]/85 text-[#FFD98A] hover:bg-[#2E1A4E]'
                    : 'border-white/15 bg-black/45 text-white/80 hover:bg-white/15'
                }`}
              >
                {soundActive ? (
                  <Volume2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                ) : (
                  <VolumeX className="h-4 w-4 shrink-0" aria-hidden="true" />
                )}
                <span className="hidden sm:inline whitespace-nowrap">
                  {soundActive ? 'Sonido' : 'Sin sonido'}
                </span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setAutoPlaying(false);
                  setViewMode('overview');
                }}
                aria-label="Ver todas las tarjetas"
                className="h-9 inline-flex items-center gap-1.5 px-2.5 sm:px-3 rounded-full border border-white/15 bg-black/45 hover:bg-white/15 text-xs font-medium text-white transition-colors whitespace-nowrap"
              >
                <LayoutGrid className="h-3.5 w-3.5" aria-hidden="true" />
                <span className="hidden sm:inline">Ver todo</span>
              </button>

              <button
                type="button"
                onClick={() => onNavigate({ type: 'home' })}
                aria-label="Cerrar historia Wrapped"
                className="h-9 w-9 rounded-full border border-white/15 bg-black/45 hover:bg-white/20 text-white flex items-center justify-center transition-colors shrink-0"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          </div>
        </header>

        {/* Main Center Stage + Lateral Chevrons */}
        <div
          className="relative z-20 flex-1 min-h-0 flex items-center justify-center w-full"
          style={{ contain: 'layout paint' }}
        >
          <button
            type="button"
            disabled={slideIndex === 0}
            onClick={() => goToSlide(slideIndex - 1)}
            aria-label="Diapositiva anterior"
            className="hidden md:grid place-items-center absolute left-6 lg:left-8 z-30 h-12 w-12 rounded-full border border-white/16 bg-[#0F0820]/70 hover:bg-white/16 disabled:opacity-20 disabled:pointer-events-none text-white transition-all active:scale-95"
          >
            <ChevronLeft className="h-6 w-6" aria-hidden="true" />
          </button>

          <div className="w-full max-w-[1320px] max-h-full overflow-y-auto overflow-x-hidden no-scrollbar px-4 sm:px-14 lg:px-24 py-2 sm:py-3 my-auto">
            <div key={slideIndex} className={reducedMotion ? '' : 'animate-wrapped-reveal'}>
              {renderSlideContent(slideIndex, true)}
            </div>
          </div>

          <button
            type="button"
            disabled={slideIndex === totalSlides - 1}
            onClick={() => goToSlide(slideIndex + 1)}
            aria-label="Siguiente diapositiva"
            className="hidden md:grid place-items-center absolute right-6 lg:right-8 z-30 h-12 w-12 rounded-full border border-white/16 bg-[#0F0820]/70 hover:bg-white/16 disabled:opacity-20 disabled:pointer-events-none text-white transition-all active:scale-95"
          >
            <ChevronRight className="h-6 w-6" aria-hidden="true" />
          </button>
        </div>

        {/* Sleek Floating Music & Slide Dock (thumb-friendly on mobile, active across ALL tabs) */}
        <footer className="relative z-30 w-full px-3.5 pb-[calc(0.65rem+var(--safe-bottom))] pt-1.5 sm:px-8 sm:pb-[calc(0.9rem+var(--safe-bottom))] shrink-0">
          <div className="w-full max-w-[680px] mx-auto rounded-2xl border border-white/16 bg-[#0E071B]/86 shadow-[0_14px_40px_rgba(0,0,0,0.62)] px-2.5 py-2 sm:px-3.5 sm:py-2 flex items-center gap-2.5 sm:gap-3">
            {activeSoundtrackTrack ? (
              <div className="flex items-center gap-2.5 min-w-0 flex-1">
                <div className="relative h-9 w-9 sm:h-10 sm:w-10 rounded-xl overflow-hidden border border-white/18 bg-[#180F2C] shrink-0">
                  <img
                    src={activeSoundtrackTrack.coverUrl || FALLBACK_ART}
                    alt={activeSoundtrackTrack.title}
                    referrerPolicy="no-referrer"
                    onError={(e) => {
                      if (e.currentTarget.src !== window.location.origin + FALLBACK_ART) {
                        e.currentTarget.src = FALLBACK_ART;
                      }
                    }}
                    className="h-full w-full object-cover"
                  />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <WrappedEqualizerBars
                      playing={isPlaying && !muted}
                      reducedMotion={reducedMotion}
                    />
                    <p className="text-xs sm:text-[13px] font-semibold text-white truncate">
                      {activeSoundtrackTrack.title}
                    </p>
                  </div>
                  <p className="text-[10.5px] sm:text-[11px] text-white/58 truncate">
                    {activeSoundtrackTrack.artist} · {activeTheme.label}
                  </p>
                </div>
              </div>
            ) : (
              <div className="flex items-center gap-2 min-w-0 flex-1 px-1">
                <Music2 className="h-4 w-4 text-[#FFD98A] shrink-0" aria-hidden="true" />
                <p className="text-xs text-white/70 truncate">
                  Capítulo {slideIndex + 1}/{totalSlides} · {activeTheme.label}
                </p>
              </div>
            )}

            <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
              <button
                type="button"
                disabled={slideIndex === 0}
                onClick={() => goToSlide(slideIndex - 1)}
                aria-label="Pestaña anterior"
                className="h-9 w-9 rounded-full border border-white/12 bg-white/[0.06] hover:bg-white/[0.14] disabled:opacity-25 disabled:pointer-events-none text-white flex items-center justify-center transition-colors active:scale-95"
              >
                <SkipBack className="h-4 w-4" aria-hidden="true" />
              </button>

              {activeSoundtrackTrack && (
                <button
                  type="button"
                  onClick={handleToggleMusicPlayback}
                  aria-label={isPlaying ? 'Pausar música' : 'Reproducir música'}
                  className="h-9 w-9 sm:h-10 sm:w-10 rounded-full bg-white hover:bg-[#FFF3D1] text-[#140A24] flex items-center justify-center shadow-lg transition-transform active:scale-95"
                >
                  {isPlaying ? (
                    <Pause className="h-4 w-4 fill-current" aria-hidden="true" />
                  ) : (
                    <Play className="h-4 w-4 fill-current ml-0.5" aria-hidden="true" />
                  )}
                </button>
              )}

              <button
                type="button"
                disabled={slideIndex === totalSlides - 1}
                onClick={() => goToSlide(slideIndex + 1)}
                aria-label="Siguiente pestaña"
                className="h-9 w-9 rounded-full border border-white/12 bg-white/[0.06] hover:bg-white/[0.14] disabled:opacity-25 disabled:pointer-events-none text-white flex items-center justify-center transition-colors active:scale-95"
              >
                <SkipForward className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          </div>
        </footer>
      </section>
    );
  }

  return (
    <section
      aria-label={`MeloDix Wrapped ${summary.year}`}
      onClick={handleUserGestureUnlock}
      className="flex flex-col gap-5 pb-8"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-xs font-medium text-[#C084FC]">
            Edición de diciembre · {summary.totalPlays}{' '}
            {summary.totalPlays === 1 ? 'reproducción' : 'reproducciones'}
          </p>
          <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-[#F5F3FF]">
            MeloDix Wrapped {summary.year}
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {summary.availableYears.length > 1 && (
            <div className="inline-flex items-center gap-1 rounded-full border border-[#2C204A] bg-[#130C21] p-1">
              {summary.availableYears.map((yr) => (
                <button
                  key={yr}
                  type="button"
                  onClick={() => {
                    setSelectedYear(yr);
                    goToSlide(0);
                  }}
                  className={`px-3 py-1.5 rounded-full font-mono text-xs font-semibold transition-colors whitespace-nowrap ${
                    yr === summary.year
                      ? 'bg-[#9333EA] text-white'
                      : 'text-[#A79EC4] hover:text-[#F5F3FF]'
                  }`}
                >
                  {yr}
                </button>
              ))}
            </div>
          )}

          {activeSoundtrackTrack && (
            <button
              type="button"
              onClick={handleToggleMusicPlayback}
              className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full border border-[#FFD98A]/35 bg-[#1B0F30] hover:bg-[#271645] text-xs font-semibold text-[#FFD98A] transition-colors whitespace-nowrap"
            >
              <WrappedEqualizerBars playing={isPlaying && !muted} reducedMotion={reducedMotion} />
              <span>{isPlaying ? 'Pausar música' : 'Escuchar Wrapped'}</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              goToSlide(0);
              setAutoPlaying(!reducedMotion);
              setViewMode('story');
            }}
            className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full bg-[#9333EA] hover:bg-[#A855F7] text-xs font-semibold text-white transition-colors whitespace-nowrap"
          >
            <Maximize2 className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Abrir presentación</span>
          </button>

          <button
            type="button"
            onClick={() => onNavigate({ type: 'stats' })}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full border border-[#2C204A] bg-[#130C21] hover:bg-[#1E1535] text-xs font-medium text-[#DDD6FE] transition-colors whitespace-nowrap"
          >
            <BarChart2 className="h-3.5 w-3.5 text-[#C084FC]" aria-hidden="true" />
            <span>Estadísticas</span>
          </button>
        </div>
      </div>

      <div className="flex flex-col gap-5">
        {SLIDE_THEMES.map((theme, idx) => {
          const cardTrack = slideSoundtracks[idx] ?? null;
          const isCardPlaying =
            Boolean(cardTrack && currentTrack && currentTrack.id === cardTrack.id && isPlaying);
          return (
            <div
              key={theme.id}
              style={{ background: theme.surface }}
              className="rounded-2xl border border-white/12 p-5 sm:p-9 flex flex-col gap-4"
            >
              <div className="flex items-center justify-between gap-2 pb-2 border-b border-white/10">
                <span className="text-[11px] font-extrabold tracking-[0.18em] uppercase text-white/75">
                  0{idx + 1} · {theme.label}
                </span>
                {cardTrack && (
                  <button
                    type="button"
                    onClick={() => {
                      userPausedRef.current = false;
                      setMusicEnabled(true);
                      if (currentTrack?.id === cardTrack.id) {
                        onTogglePlay?.();
                      } else {
                        lastRequestedTrackIdRef.current = cardTrack.id;
                        onPlayTrack(
                          cardTrack,
                          soundtrackQueue.length > 0 ? soundtrackQueue : [cardTrack],
                          false,
                        );
                      }
                    }}
                    className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full border text-[11px] font-semibold transition-colors max-w-[65%] ${
                      isCardPlaying
                        ? 'border-[#FFD98A]/55 bg-[#FFD98A]/18 text-[#FFD98A]'
                        : 'border-white/18 bg-black/35 text-white/85 hover:bg-white/15'
                    }`}
                  >
                    {isCardPlaying ? (
                      <WrappedEqualizerBars playing reducedMotion={reducedMotion} />
                    ) : (
                      <Play className="h-3 w-3 fill-current shrink-0" aria-hidden="true" />
                    )}
                    <span className="truncate">{cardTrack.title}</span>
                  </button>
                )}
              </div>
              {renderSlideContent(idx, false)}
            </div>
          );
        })}
      </div>

      <ShareCardModal
        open={shareModalOpen}
        initialKind="wrapped"
        userName={userName}
        track={currentTrack ?? matchedTopTracks[0] ?? null}
        summary={summary}
        onClose={() => setShareModalOpen(false)}
      />
    </section>
  );
}
