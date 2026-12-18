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
  Download,
  LayoutGrid,
  ListMusic,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  Sparkles,
  UserCheck,
  X,
} from 'lucide-react';
import { isCapacitorNative } from '../services/standaloneApi';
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

const FALLBACK_ART = '/assets/aistudio/Emblema_M_met_lico_ultravioleta_b5347fda.png';
const SLIDE_DURATION_MS = 6500;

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
  isSignedIn: boolean;
  isAdmin?: boolean;
  userName?: string | null;
  userPhotoUrl?: string | null;
  reducedMotion?: boolean;
  onOpenAuth: () => void;
  onPlayTrack: (track: Track, queue?: Track[], openLyrics?: boolean) => void;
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
  const innerR = 58;
  const maxBar = 42;

  return (
    <div className="relative flex flex-col items-center justify-center">
      <svg viewBox="0 0 240 240" className="h-52 w-52 sm:h-64 sm:w-64" aria-hidden="true">
        <circle
          cx={cx}
          cy={cy}
          r={innerR - 4}
          fill="rgba(5, 3, 8, 0.45)"
          stroke="rgba(255, 255, 255, 0.12)"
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
            <line
              key={hr}
              x1={x1}
              y1={y1}
              x2={x2}
              y2={y2}
              stroke={isPeak ? '#FFD98A' : sec > 0 ? '#FF7A59' : 'rgba(255,255,255,0.14)'}
              strokeWidth={isPeak ? 6.5 : 4.5}
              strokeLinecap="round"
            />
          );
        })}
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
          y={cy + 18}
          textAnchor="middle"
          fill="#FFD98A"
          fontSize="10"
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
            coverUrl: '/assets/images/album_bruma_nocturna_1797581887662.jpg',
          },
          {
            id: 'preview-2',
            title: 'Horizonte Análogo',
            artist: 'MeloDix Sessions',
            album: 'Horizonte Análogo',
            genre: 'Electrónica',
            durationSec: 224,
            coverUrl: '/assets/images/album_horizonte_analogo_1797581882199.jpg',
          },
          {
            id: 'preview-3',
            title: 'Pulso Modular',
            artist: 'Norte Sintético',
            album: 'Pulso Modular',
            genre: 'Synthwave',
            durationSec: 198,
            coverUrl: '/assets/images/album_pulso_modular_1797581883531.jpg',
          },
          {
            id: 'preview-4',
            title: 'Cuerdas Australes',
            artist: 'Viento Sur',
            album: 'Cuerdas Australes',
            genre: 'Indie',
            durationSec: 242,
            coverUrl: '/assets/images/album_cuerdas_australes_1797581882856.jpg',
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
  isSignedIn,
  isAdmin = false,
  userName,
  userPhotoUrl,
  reducedMotion = false,
  onOpenAuth,
  onPlayTrack,
  onSearchPlayTrack,
  onOpenArtist,
  onCreateWrappedPlaylist,
  onNavigate,
}: WrappedViewProps) {
  const now = new Date();
  const seasonActive = isWrappedSeasonActive(now, isAdmin);
  const activeWrappedYear = getActiveWrappedYear(now);
  const daysLeft = getDaysUntilWrapped(now);

  const [selectedYear, setSelectedYear] = useState<number>(() => activeWrappedYear);
  const [viewMode, setViewMode] = useState<'story' | 'overview'>('story');
  const [slideIndex, setSlideIndex] = useState(0);
  const [autoPlaying, setAutoPlaying] = useState(!reducedMotion);
  const [slideProgress, setSlideProgress] = useState(0);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [hintFaded, setHintFaded] = useState(false);
  const [ambToggle, setAmbToggle] = useState(false);
  const [ambLayers, setAmbLayers] = useState<[string, string]>([
    SLIDE_THEMES[0].ambient,
    SLIDE_THEMES[0].ambient,
  ]);
  const [adminDemoMode, setAdminDemoMode] = useState(false);
  const [copiedNotice, setCopiedNotice] = useState(false);
  const [playlistCreatedNotice, setPlaylistCreatedNotice] = useState(false);
  const [downloadingPoster, setDownloadingPoster] = useState(false);
  const [avatarError, setAvatarError] = useState(false);

  const stageRef = useRef<HTMLElement | null>(null);
  const touchStartXRef = useRef<number | null>(null);
  const touchStartYRef = useRef<number | null>(null);
  const progressRef = useRef(0);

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

  const goToSlide = useCallback(
    (targetIdx: number) => {
      const clamped = Math.max(0, Math.min(totalSlides - 1, targetIdx));
      setSlideIndex((prev) => {
        if (prev === clamped) return prev;
        const nextAmb = SLIDE_THEMES[clamped]?.ambient ?? SLIDE_THEMES[0].ambient;
        setAmbToggle((cur) => {
          const nextToggle = !cur;
          setAmbLayers((layers) =>
            nextToggle ? [layers[0], nextAmb] : [nextAmb, layers[1]],
          );
          return nextToggle;
        });
        return clamped;
      });
      progressRef.current = 0;
      setSlideProgress(0);
    },
    [totalSlides],
  );

  const toggleFullscreen = useCallback(() => {
    const el = stageRef.current ?? document.documentElement;
    if (!document.fullscreenElement) {
      el.requestFullscreen?.().catch(() => {});
    } else {
      document.exitFullscreen?.().catch(() => {});
    }
  }, []);

  useEffect(() => {
    const onFsChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  // Auto-fade keyboard hint after 5.5s
  useEffect(() => {
    if (viewMode !== 'story' || hintFaded) return;
    const t = window.setTimeout(() => setHintFaded(true), 5500);
    return () => window.clearTimeout(t);
  }, [viewMode, hintFaded]);

  // Smooth RAF auto-advance progress bar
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
        const dt = ts - lastTs;
        lastTs = ts;
        const next = progressRef.current + dt / SLIDE_DURATION_MS;
        if (next >= 1) {
          progressRef.current = 0;
          setSlideProgress(0);
          goToSlide(slideIndex >= totalSlides - 1 ? 0 : slideIndex + 1);
          return;
        }
        progressRef.current = next;
        setSlideProgress(next);
      }
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [seasonActive, viewMode, summary.totalPlays, autoPlaying, slideIndex, totalSlides, goToSlide]);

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

  const handlePlayRankedTrack = (trackId: string, title: string, artist: string) => {
    const found =
      trackLookup.byId.get(trackId) ??
      trackLookup.byKey.get(`${title.toLowerCase()}::${artist.toLowerCase()}`);
    if (found) {
      onPlayTrack(found, matchedTopTracks.length > 0 ? matchedTopTracks : [found], false);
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
    if (target?.closest('button, a, input, select, [role="button"], [role="tab"]')) {
      return;
    }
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
        const fanCovers = Array.from(
          new Set(summary.topTracks.map((t) => t.coverUrl).filter((u): u is string => Boolean(u))),
        ).slice(0, 3);

        return (
          <div className="flex flex-col justify-between gap-8 h-full">
            <div className="grid grid-cols-1 lg:grid-cols-[1.25fr_0.95fr] gap-10 lg:gap-14 items-center my-auto">
              <div className="flex flex-col gap-5 text-center lg:text-left items-center lg:items-start">
                <p
                  className={`${staggerClass} text-xs font-extrabold tracking-[0.22em] uppercase text-[#E9D5FF]/90`}
                  style={animStyle(0, reducedMotion)}
                >
                  MELODIX WRAPPED · {summary.year}
                </p>

                <div
                  className={`${staggerClass} font-display font-black tracking-[-0.05em] leading-[0.84] text-transparent bg-clip-text bg-gradient-to-br from-white via-[#FFD98A] to-[#FF7A59] select-none tabular-nums drop-shadow-[0_12px_40px_rgba(255,122,89,0.35)]`}
                  style={{
                    fontSize: isStory
                      ? 'clamp(5.2rem, 19vh, 13.5rem)'
                      : 'clamp(4.2rem, 12vw, 8.5rem)',
                    ...animStyle(1, reducedMotion),
                  }}
                >
                  {summary.year}
                </div>

                <h3
                  className={`${staggerClass} font-display font-black tracking-[-0.03em] leading-[0.95] text-white text-balance`}
                  style={{
                    fontSize: isStory ? 'clamp(2.2rem, 5.8vh, 4.25rem)' : 'clamp(2rem, 4vw, 3.2rem)',
                    ...animStyle(2, reducedMotion),
                  }}
                >
                  Tu año en música
                </h3>

                <p
                  className={`${staggerClass} text-sm sm:text-base text-white/75 font-medium`}
                  style={animStyle(3, reducedMotion)}
                >
                  {userName ? `— ${userName} · ` : ''}
                  <span className="text-[#FFD98A] font-semibold">{summary.uniqueArtists}</span>{' '}
                  artistas ·{' '}
                  <span className="text-[#FFD98A] font-semibold">{summary.uniqueAlbums}</span>{' '}
                  álbumes ·{' '}
                  <span className="font-mono tabular-nums text-white/90">
                    {summary.totalPlays}
                  </span>{' '}
                  reproducciones
                </p>
              </div>

              <div
                className={`${staggerClass} flex items-center justify-center`}
                style={animStyle(3, reducedMotion)}
              >
                <div className="relative flex items-center justify-center w-64 h-64 sm:w-80 sm:h-80 lg:w-[380px] lg:h-[380px]">
                  <div
                    className={`absolute inset-0 rounded-full ${
                      reducedMotion ? '' : 'wrapped-blob-spin'
                    }`}
                    style={{
                      background:
                        'radial-gradient(circle at 40% 40%, rgba(255, 217, 138, 0.72) 0 12%, transparent 32%), radial-gradient(circle at 38% 42%, rgba(255, 122, 89, 0.70) 0 28%, transparent 52%), radial-gradient(circle at 62% 58%, rgba(200, 120, 255, 0.58) 0 36%, transparent 66%)',
                      filter: 'blur(12px)',
                    }}
                    aria-hidden="true"
                  />

                  {fanCovers.length > 0 ? (
                    <div className="relative z-10 flex items-center justify-center">
                      {fanCovers.map((url, cIdx) => {
                        const offsetClass =
                          fanCovers.length === 1
                            ? 'scale-105'
                            : cIdx === 0
                              ? '-translate-x-10 -rotate-8 scale-90 opacity-90'
                              : cIdx === 1
                                ? 'z-20 scale-105 shadow-[0_28px_70px_rgba(0,0,0,0.75)]'
                                : 'translate-x-10 rotate-8 scale-90 opacity-90';
                        return (
                          <img
                            key={cIdx}
                            src={url}
                            alt=""
                            referrerPolicy="no-referrer"
                            onError={(e) => {
                              if (e.currentTarget.src !== window.location.origin + FALLBACK_ART) {
                                e.currentTarget.src = FALLBACK_ART;
                              }
                            }}
                            className={`h-36 w-36 sm:h-44 sm:w-44 lg:h-48 lg:w-48 rounded-2xl object-cover border border-white/25 shadow-2xl transition-transform ${offsetClass} ${
                              cIdx !== 1 && fanCovers.length > 1 ? 'absolute' : 'relative'
                            }`}
                          />
                        );
                      })}
                    </div>
                  ) : (
                    <img
                      src={FALLBACK_ART}
                      alt="MeloDix"
                      className="relative z-10 h-44 w-44 rounded-3xl object-cover border border-white/25 shadow-2xl"
                    />
                  )}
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
          <div className="grid grid-cols-1 lg:grid-cols-[0.95fr_1.15fr] gap-8 lg:gap-16 items-center h-full">
            <div
              className={`${staggerClass} flex items-center justify-center`}
              style={animStyle(1, reducedMotion)}
            >
              <div
                className={`relative w-56 h-56 sm:w-72 sm:h-72 lg:w-[390px] lg:h-[390px] rounded-full flex items-center justify-center shadow-[0_36px_90px_rgba(0,0,0,0.8)] ${
                  reducedMotion ? '' : 'animate-[spin_18s_linear_infinite]'
                }`}
                style={{
                  background:
                    'radial-gradient(circle at center, #140A24 0 34%, #1A0A2E 35% 43%, #2C1B4E 44% 45%, #160A28 46% 56%, #2C1B4E 57% 58%, #160A28 59% 70%, #2C1B4E 71% 72%, #140A24 73% 84%, #2C1B4E 85% 86%, #11081F 87% 100%)',
                  boxShadow:
                    '0 40px 80px rgba(0,0,0,0.8), inset 0 0 90px rgba(200, 120, 255, 0.38)',
                }}
              >
                <div className="relative h-24 w-24 sm:h-32 sm:w-32 lg:h-40 lg:w-40 rounded-full overflow-hidden border-4 border-[#FF7A59]/80 shadow-2xl">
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
                    <span className="h-4 w-4 rounded-full bg-[#090512] border border-white/40" />
                  </div>
                </div>
              </div>
            </div>

            <div className="flex flex-col gap-5 items-center lg:items-start text-center lg:text-left min-w-0">
              <p
                className={`${staggerClass} text-xs font-extrabold tracking-[0.22em] uppercase text-[#E9D5FF]/85`}
                style={animStyle(0, reducedMotion)}
              >
                TU ARTISTA DEL AÑO
              </p>

              <h3
                className={`${staggerClass} font-display font-black tracking-[-0.04em] leading-[0.94] text-white text-balance break-words max-w-full`}
                style={{
                  fontSize: isStory ? 'clamp(2.6rem, 8.5vh, 6rem)' : 'clamp(2.2rem, 5vw, 4rem)',
                  ...animStyle(2, reducedMotion),
                }}
              >
                {topArtist?.name || 'Tu artista favorito'}
              </h3>

              <p
                className={`${staggerClass} text-base sm:text-xl font-semibold text-white/75`}
                style={animStyle(3, reducedMotion)}
              >
                <span className="font-mono tabular-nums font-bold text-[#FFD98A]">
                  {artistMinutes}
                </span>{' '}
                minutos ·{' '}
                <span className="font-mono tabular-nums font-bold text-[#E9D5FF]">
                  {summary.loyaltyPct}%
                </span>{' '}
                de tus escuchas
              </p>

              <div
                className={`${staggerClass} flex flex-wrap items-center justify-center lg:justify-start gap-3 pt-1`}
                style={animStyle(4, reducedMotion)}
              >
                {artistTopTrack && (
                  <button
                    type="button"
                    onClick={() =>
                      handlePlayRankedTrack(
                        artistTopTrack.trackId,
                        artistTopTrack.title,
                        artistTopTrack.artist,
                      )
                    }
                    className={`inline-flex items-center gap-3 bg-white/95 hover:bg-white text-[#1A0A2E] px-5 py-3 rounded-full text-sm font-extrabold shadow-[0_16px_40px_rgba(0,0,0,0.45)] transition-transform active:scale-95 ${
                      reducedMotion ? '' : 'wrapped-sticker-pulse'
                    }`}
                  >
                    <span className="h-7 w-7 rounded-full bg-[#1A0A2E] text-white grid place-items-center shrink-0">
                      <Play className="h-3.5 w-3.5 fill-current ml-0.5" aria-hidden="true" />
                    </span>
                    <span className="truncate max-w-[240px]">
                      {artistTopTrack.title} · {topArtist?.name}
                    </span>
                  </button>
                )}

                {topArtist && (
                  <button
                    type="button"
                    onClick={() => onOpenArtist(topArtist.name)}
                    className="inline-flex items-center gap-2 px-4 py-3 rounded-full border border-white/20 bg-white/10 hover:bg-white/18 text-xs sm:text-sm font-semibold text-white backdrop-blur-md transition-colors whitespace-nowrap"
                  >
                    <UserCheck className="h-4 w-4 text-[#FFD98A]" aria-hidden="true" />
                    <span>Ver perfil</span>
                  </button>
                )}
              </div>

              {summary.topArtists.length > 1 && (
                <div
                  className={`${staggerClass} w-full pt-3 border-t border-white/12 flex flex-wrap items-center justify-center lg:justify-start gap-x-5 gap-y-2 text-xs sm:text-sm text-white/75`}
                  style={animStyle(5, reducedMotion)}
                >
                  {summary.topArtists.slice(1, 5).map((art, i) => (
                    <button
                      key={art.key}
                      type="button"
                      onClick={() => onOpenArtist(art.name)}
                      className="inline-flex items-center gap-1.5 hover:text-[#FFD98A] transition-colors"
                    >
                      <span className="font-mono text-white/45 tabular-nums">#{i + 2}</span>
                      <span className="font-semibold truncate max-w-[140px]">{art.name}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        );
      }

      case 2:
        return (
          <div className="flex flex-col justify-center items-center text-center gap-4 h-full max-w-4xl mx-auto">
            <p
              className={`${staggerClass} text-xs font-extrabold tracking-[0.22em] uppercase text-white/85`}
              style={animStyle(0, reducedMotion)}
            >
              MINUTOS ESCUCHADOS
            </p>

            <div
              className={`${staggerClass} font-display font-black tracking-[-0.05em] leading-[0.86] text-transparent bg-clip-text bg-gradient-to-b from-white via-[#FFD98A] to-[#FF7A59] tabular-nums drop-shadow-[0_12px_40px_rgba(0,0,0,0.45)]`}
              style={{
                fontSize: isStory ? 'clamp(5rem, 20vh, 13.5rem)' : 'clamp(4rem, 13vw, 8.5rem)',
                ...animStyle(1, reducedMotion),
              }}
            >
              {summary.totalMinutes.toLocaleString('es-ES')}
            </div>

            <p
              className={`${staggerClass} font-display text-3xl sm:text-5xl font-black tracking-[-0.02em] text-white/95`}
              style={animStyle(2, reducedMotion)}
            >
              minutos
            </p>

            <p
              className={`${staggerClass} text-base sm:text-2xl font-semibold text-white/75`}
              style={animStyle(3, reducedMotion)}
            >
              {formatHumanTimeSpan(summary.totalSec)} ·{' '}
              <span className="text-white font-bold tabular-nums">{summary.activeDays}</span>{' '}
              {summary.activeDays === 1 ? 'día activo' : 'días activos'} · racha de{' '}
              <span className="text-[#FFD98A] font-bold tabular-nums">
                {summary.bestStreakDays}
              </span>{' '}
              {summary.bestStreakDays === 1 ? 'día' : 'días'}
            </p>

            <p
              className={`${staggerClass} text-sm sm:text-lg font-medium text-white/70`}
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
              className={`${staggerClass} w-full max-w-xl pt-4`}
              style={animStyle(5, reducedMotion)}
            >
              <div className="h-20 flex items-end gap-1.5 border-b border-white/15 pb-1.5">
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
                              ? 'bg-gradient-to-t from-[#FF7A59] to-[#FFD98A] shadow-[0_0_16px_rgba(255,217,138,0.5)]'
                              : m.totalSec > 0
                                ? 'bg-white/35'
                                : 'bg-white/10'
                          }`}
                          style={{ height: `${mPct}%` }}
                        />
                      </div>
                      <span className="font-mono text-[10px] text-white/60">
                        {m.shortLabel[0]}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        );

      case 3: {
        const topSong = summary.topTracks[0];
        return (
          <div className="grid grid-cols-1 lg:grid-cols-[0.88fr_1.18fr] gap-8 lg:gap-14 items-center h-full">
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
                  className="group relative w-52 h-52 sm:w-68 sm:h-68 lg:w-[360px] lg:h-[360px] rounded-[28px] overflow-hidden shadow-[0_36px_90px_rgba(0,0,0,0.75)] ring-4 ring-white/10 focus:outline-none focus-visible:ring-white/60"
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
                  <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-transparent to-transparent flex items-end justify-between p-5">
                    <span className="text-xs font-semibold text-white/90">
                      Pulsa para escuchar
                    </span>
                    <span className="h-11 w-11 rounded-full bg-white text-[#1A0A2E] flex items-center justify-center shadow-xl transition-transform group-hover:scale-110">
                      <Play className="h-5 w-5 fill-current ml-0.5" aria-hidden="true" />
                    </span>
                  </div>
                </button>
              )}
            </div>

            <div className="flex flex-col gap-5 min-w-0">
              <div className="text-center lg:text-left">
                <p
                  className={`${staggerClass} text-xs font-extrabold tracking-[0.22em] uppercase text-[#FF9E80]`}
                  style={animStyle(0, reducedMotion)}
                >
                  CANCIÓN DEL AÑO
                </p>
                {topSong && (
                  <>
                    <h3
                      className={`${staggerClass} font-display font-black tracking-[-0.03em] leading-[0.95] text-white mt-2 text-balance`}
                      style={{
                        fontSize: isStory
                          ? 'clamp(2.1rem, 6.4vh, 4.4rem)'
                          : 'clamp(1.85rem, 4vw, 3rem)',
                        ...animStyle(2, reducedMotion),
                      }}
                    >
                      {topSong.title}
                    </h3>
                    <p
                      className={`${staggerClass} text-base sm:text-xl font-semibold text-white/75 mt-2`}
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
                className={`${staggerClass} flex flex-col gap-2 pt-2`}
                style={animStyle(4, reducedMotion)}
              >
                {summary.topTracks.map((track, i) => (
                  <button
                    key={track.trackId}
                    type="button"
                    onClick={() => handlePlayRankedTrack(track.trackId, track.title, track.artist)}
                    className="w-full rounded-2xl border border-white/12 bg-black/35 hover:bg-white/12 backdrop-blur-md px-3.5 py-2.5 flex items-center gap-3 text-left transition-colors group"
                  >
                    <span
                      className={`font-mono text-xs font-bold tabular-nums w-6 h-6 rounded-full flex items-center justify-center shrink-0 ${
                        i === 0 ? 'bg-[#FFD98A] text-[#1A0A2E]' : 'bg-white/10 text-white/80'
                      }`}
                    >
                      {i + 1}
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
                      className="h-10 w-10 rounded-lg object-cover border border-white/15 shrink-0"
                    />
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-semibold text-white group-hover:text-[#FFD98A] truncate">
                        {track.title}
                      </p>
                      <p className="text-xs text-white/60 truncate">{track.artist}</p>
                    </div>
                    <span className="font-mono text-xs tabular-nums text-white/75 shrink-0">
                      {formatHumanTimeSpan(track.totalSec)}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          </div>
        );
      }

      case 4:
        return (
          <div className="grid grid-cols-1 lg:grid-cols-[1.15fr_0.85fr] gap-8 lg:gap-14 items-center h-full">
            <div className="flex flex-col gap-5 items-center lg:items-start text-center lg:text-left">
              <p
                className={`${staggerClass} text-xs font-extrabold tracking-[0.22em] uppercase text-[#FCD34D]`}
                style={animStyle(0, reducedMotion)}
              >
                TU PERFIL SONORO
              </p>

              <h3
                className={`${staggerClass} font-display font-black tracking-[-0.03em] leading-[0.98] text-transparent bg-clip-text bg-gradient-to-r from-white via-[#FFD98A] to-[#FF7A59] text-balance`}
                style={{
                  fontSize: isStory ? 'clamp(2.4rem, 7vh, 5rem)' : 'clamp(2rem, 4.5vw, 3.4rem)',
                  ...animStyle(1, reducedMotion),
                }}
              >
                {summary.archetype.title}
              </h3>

              <p
                className={`${staggerClass} text-base sm:text-xl text-white/80 leading-relaxed max-w-xl`}
                style={animStyle(2, reducedMotion)}
              >
                {summary.archetype.subtitle}
              </p>

              <div
                className={`${staggerClass} w-full grid grid-cols-1 sm:grid-cols-2 gap-3.5 pt-2`}
                style={animStyle(3, reducedMotion)}
              >
                <div className="rounded-2xl border border-white/12 bg-black/35 backdrop-blur-md p-4 text-left">
                  <p className="text-xs text-white/60">Horario favorito</p>
                  <p className="font-mono text-2xl font-bold text-[#FFD98A] tabular-nums mt-1">
                    {summary.peakHourLabel}
                  </p>
                  <p className="text-xs text-white/80 mt-0.5">{summary.peakPeriodLabel}</p>
                </div>

                <div className="rounded-2xl border border-white/12 bg-black/35 backdrop-blur-md p-4 text-left">
                  <p className="text-xs text-white/60">Canción en bucle</p>
                  <p className="font-display text-lg font-bold text-white truncate mt-1">
                    {summary.repeatTrackTitle}
                  </p>
                  <p className="font-mono text-xs text-[#FF9E80] tabular-nums mt-0.5">
                    {summary.repeatStreakCount}× seguidas
                  </p>
                </div>
              </div>
            </div>

            <div
              className={`${staggerClass} flex flex-col items-center justify-center rounded-3xl border border-white/12 bg-black/35 backdrop-blur-xl p-6 sm:p-8 shadow-2xl`}
              style={animStyle(2, reducedMotion)}
            >
              <RadialClockDial
                hourTotals={summary.hourTotals}
                peakHour={summary.peakHour}
                peakHourLabel={summary.peakHourLabel}
              />
              <p className="text-xs text-white/65 mt-3 text-center">
                Distribución de escucha en las 24 horas del día
              </p>
            </div>
          </div>
        );

      case 5: {
        const dominantGenre = summary.topGenres[0];
        return (
          <div className="grid grid-cols-1 lg:grid-cols-[0.9fr_1.35fr] gap-8 lg:gap-16 items-center h-full">
            <div className="flex flex-col gap-4 items-center lg:items-start text-center lg:text-left">
              <p
                className={`${staggerClass} text-xs font-extrabold tracking-[0.22em] uppercase text-[#F9A8D4]`}
                style={animStyle(0, reducedMotion)}
              >
                TU ADN MUSICAL
              </p>

              <h3
                className={`${staggerClass} font-display font-black tracking-[-0.03em] leading-[0.95] text-white text-balance`}
                style={{
                  fontSize: isStory ? 'clamp(2.6rem, 8vh, 5.5rem)' : 'clamp(2.2rem, 4.5vw, 3.6rem)',
                  ...animStyle(1, reducedMotion),
                }}
              >
                {dominantGenre?.name && dominantGenre.name !== 'Música'
                  ? dominantGenre.name
                  : 'Urbano / Pop'}
                <span className="block text-xl sm:text-3xl font-bold text-white/60 mt-3 tracking-[-0.01em]">
                  {dominantGenre
                    ? `${dominantGenre.sharePct}% de tus sesiones`
                    : `${summary.uniqueGenres} estilos`}
                </span>
              </h3>

              <p
                className={`${staggerClass} text-sm sm:text-base text-white/75 max-w-md leading-relaxed`}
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

            <div className="flex flex-col gap-6">
              {summary.topGenres.map((genre, i) => {
                const pal = GENRE_BAR_PALETTE[i % GENRE_BAR_PALETTE.length];
                const barWidth = Math.max(8, genre.sharePct);
                const label = genre.name === 'Música' ? 'Fusión / Libre' : genre.name;
                return (
                  <div
                    key={genre.name}
                    className={`${staggerClass} flex flex-col gap-2.5`}
                    style={animStyle(i + 2, reducedMotion)}
                  >
                    <div className="flex items-baseline justify-between gap-3 text-base sm:text-xl font-bold text-white/95">
                      <span className="truncate">{label}</span>
                      <span className="font-mono tabular-nums text-white shrink-0">
                        {genre.sharePct}%{' '}
                        <span className="text-xs sm:text-sm font-medium text-white/55">
                          · {formatHumanTimeSpan(genre.totalSec)}
                        </span>
                      </span>
                    </div>
                    <div className="h-4 sm:h-5 rounded-full bg-white/10 overflow-hidden">
                      <div
                        className={`h-full rounded-full ${
                          isStory && !reducedMotion ? 'wrapped-bar-fill' : ''
                        }`}
                        style={{
                          width: `${barWidth}%`,
                          background: `linear-gradient(90deg, ${pal.c1}, ${pal.c2})`,
                          boxShadow: `0 0 24px ${pal.c2}80`,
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
          <div className="flex flex-col gap-5 max-w-4xl mx-auto w-full">
            <div
              className={`${staggerClass} relative overflow-hidden rounded-3xl border border-white/18 bg-gradient-to-br from-[#1C0F36]/92 via-[#100920]/96 to-[#080412]/96 backdrop-blur-xl p-5 sm:p-7 flex flex-col gap-5 shadow-[0_28px_80px_rgba(0,0,0,0.72)]`}
              style={animStyle(0, reducedMotion)}
            >
              <div className="pointer-events-none absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-[#9333EA] via-[#FF7A59] to-[#FFD98A]" />

              <div className="flex flex-wrap items-center justify-between gap-4">
                <div className="flex items-center gap-3 min-w-0">
                  {userPhotoUrl && !avatarError ? (
                    <img
                      src={userPhotoUrl}
                      alt={userName || 'Perfil'}
                      referrerPolicy="no-referrer"
                      onError={() => setAvatarError(true)}
                      className="h-12 w-12 rounded-full object-cover border-2 border-[#C084FC]/70 shrink-0 shadow-lg"
                    />
                  ) : (
                    <img
                      src="/assets/aistudio/Imagen_de_ChatGPT_18_dic_2026__09_29_52_e61e2569.png"
                      alt="MeloDix"
                      className="h-12 w-12 rounded-xl object-cover border border-[#C084FC]/50 shrink-0 shadow-lg"
                    />
                  )}
                  <div className="min-w-0">
                    <p className="text-xs font-medium text-[#D8B4FE]">
                      MeloDix Wrapped · {summary.year}
                    </p>
                    <p className="font-display text-lg font-bold text-white truncate">
                      {userName || 'Tu resumen del año'}
                    </p>
                  </div>
                </div>

                <div className="text-left sm:text-right">
                  <p className="text-xs text-[#C4B5FD]">Perfil sonoro</p>
                  <p className="font-display text-base font-bold text-[#FFD98A]">
                    {summary.archetype.title}
                  </p>
                </div>
              </div>

              {mosaicCovers.length > 0 && (
                <div className="grid grid-cols-4 gap-2.5 sm:gap-3.5">
                  {mosaicCovers.map((url, cIdx) => (
                    <div
                      key={cIdx}
                      className="aspect-square rounded-2xl overflow-hidden border border-white/18 bg-[#150E26] shadow-xl"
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

              <div className="grid grid-cols-1 md:grid-cols-2 gap-6 pt-3 border-t border-white/12">
                <div>
                  <p className="text-xs font-semibold text-[#C084FC] mb-2.5">Top Artistas</p>
                  <ol className="flex flex-col gap-1.5">
                    {summary.topArtists.map((artist, i) => (
                      <li key={artist.key} className="flex items-center gap-3 text-sm">
                        <span className="font-mono text-xs tabular-nums text-[#FFD98A] w-4">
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

                <div>
                  <p className="text-xs font-semibold text-[#FF9E80] mb-2.5">Top Canciones</p>
                  <ol className="flex flex-col gap-1.5">
                    {summary.topTracks.map((track, i) => (
                      <li key={track.trackId} className="flex items-center gap-3 text-sm">
                        <span className="font-mono text-xs tabular-nums text-[#FF9E80] w-4">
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

              <div className="grid grid-cols-3 gap-3 pt-3.5 border-t border-white/12">
                <div>
                  <p className="text-xs text-[#C4B5FD]">Minutos</p>
                  <p className="font-display text-xl sm:text-3xl font-bold text-white tabular-nums mt-0.5">
                    {summary.totalMinutes}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-[#C4B5FD]">Género #1</p>
                  <p className="font-display text-xl sm:text-3xl font-bold text-white truncate mt-0.5">
                    {summary.topGenres[0]?.name || 'Música'}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-[#C4B5FD]">Hora pico</p>
                  <p className="font-mono text-xl sm:text-3xl font-bold text-white tabular-nums mt-0.5">
                    {summary.peakHourLabel}
                  </p>
                </div>
              </div>
            </div>

            <div
              className={`${staggerClass} flex flex-wrap items-center justify-center sm:justify-start gap-2.5`}
              style={animStyle(2, reducedMotion)}
            >
              <button
                type="button"
                disabled={downloadingPoster}
                onClick={() => void handleDownloadPoster()}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-full bg-[#9333EA] hover:bg-[#A855F7] disabled:opacity-60 text-white text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap"
              >
                <Download className="h-4 w-4" aria-hidden="true" />
                <span>{downloadingPoster ? 'Generando PNG...' : 'Descargar tarjeta PNG'}</span>
              </button>

              <button
                type="button"
                onClick={() => void handleCopySummary()}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-full border border-white/18 bg-white/10 hover:bg-white/18 text-xs sm:text-sm font-medium text-white transition-colors whitespace-nowrap"
              >
                {copiedNotice ? (
                  <Check className="h-4 w-4 text-[#6EE7B7]" aria-hidden="true" />
                ) : (
                  <Copy className="h-4 w-4" aria-hidden="true" />
                )}
                <span>{copiedNotice ? 'Resumen copiado' : 'Copiar resumen'}</span>
              </button>

              <button
                type="button"
                onClick={handleCreatePlaylist}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-full border border-[#463178] bg-[#1E1336] hover:bg-[#2A1B4D] text-xs sm:text-sm font-medium text-[#E9D5FF] transition-colors whitespace-nowrap"
              >
                <ListMusic className="h-4 w-4 text-[#C084FC]" aria-hidden="true" />
                <span>
                  {playlistCreatedNotice
                    ? `Playlist Top ${summary.year} creada`
                    : `Guardar lista Top ${summary.year}`}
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

    return (
      <section
        ref={stageRef}
        aria-label={`MeloDix Wrapped ${summary.year}`}
        onTouchStart={handleTouchStart}
        onTouchEnd={handleTouchEnd}
        onClick={handleStorySurfaceClick}
        className="fixed inset-0 z-50 h-[100dvh] w-screen overflow-hidden bg-[#050308] text-white flex flex-col justify-between select-none"
      >
        {/* Crossfading Ambient Layers */}
        <div
          className={`pointer-events-none fixed inset-0 transition-opacity duration-1000 ${
            ambToggle ? 'opacity-0' : 'opacity-100'
          }`}
          style={{ background: ambLayers[0] }}
          aria-hidden="true"
        />
        <div
          className={`pointer-events-none fixed inset-0 transition-opacity duration-1000 ${
            ambToggle ? 'opacity-100' : 'opacity-0'
          }`}
          style={{ background: ambLayers[1] }}
          aria-hidden="true"
        />

        {/* Active Slide Surface + Soft Backdrop Art */}
        <div
          className="pointer-events-none fixed inset-0 transition-all duration-700"
          style={{ background: activeTheme.surface }}
          aria-hidden="true"
        />
        {stageBackdropArt && (
          <img
            src={stageBackdropArt}
            alt=""
            referrerPolicy="no-referrer"
            className="pointer-events-none fixed inset-0 h-full w-full object-cover opacity-20 blur-3xl scale-125 transition-opacity duration-700"
          />
        )}
        <div
          className="pointer-events-none fixed inset-0 opacity-[0.07] mix-blend-overlay"
          style={{
            backgroundImage:
              "url(\"data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='200' height='200'><filter id='n'><feTurbulence type='fractalNoise' baseFrequency='0.85' numOctaves='2' stitchTiles='stitch'/></filter><rect width='200' height='200' filter='url(%23n)' opacity='0.55'/></svg>\")",
          }}
          aria-hidden="true"
        />

        {/* Top Desktop Chrome: Brand + Segmented Progress Bar + Keyboard Hint & Actions */}
        <header className="relative z-30 w-full px-4 pt-4 sm:px-8 sm:pt-6 flex flex-col gap-3 shrink-0">
          {/* Segmented Progress Bar (like desktop Wrapped story) */}
          <div
            className="w-full max-w-[900px] mx-auto flex items-center gap-2"
            role="tablist"
            aria-label="Capítulos del Wrapped"
          >
            {SLIDE_THEMES.map((theme, idx) => {
              const isDone = idx < slideIndex;
              const isCurrent = idx === slideIndex;
              const scaleX = isDone ? 1 : isCurrent ? Math.min(1, Math.max(0.02, slideProgress)) : 0;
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
                      className="block h-full w-full origin-left rounded-full bg-gradient-to-r from-white to-[#FFE9C4] shadow-[0_0_10px_rgba(255,255,255,0.6)]"
                      style={{
                        transform: `scaleX(${scaleX})`,
                      }}
                    />
                  </span>
                </button>
              );
            })}
          </div>

          <div className="w-full max-w-[1440px] mx-auto flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              {userPhotoUrl && !avatarError ? (
                <img
                  src={userPhotoUrl}
                  alt={userName || 'Perfil'}
                  referrerPolicy="no-referrer"
                  onError={() => setAvatarError(true)}
                  className="h-8 w-8 rounded-full object-cover border border-white/25 shrink-0"
                />
              ) : (
                <img
                  src={FALLBACK_ART}
                  alt="MeloDix"
                  className="h-8 w-8 rounded-full object-cover border border-white/20 shrink-0"
                />
              )}
              <div className="min-w-0">
                <p className="text-xs font-extrabold tracking-[0.2em] uppercase text-white/75 truncate">
                  MeloDix <span className="text-[#FFD98A]">Wrapped</span> · {summary.year}
                </p>
                <p className="text-[11px] text-white/55 truncate">
                  {activeTheme.label} · {slideIndex + 1}/{totalSlides}
                  {isAdmin && adminDemoMode ? ' · Vista previa Admin' : ''}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <div
                className={`hidden xl:flex items-center gap-2 text-[11px] font-medium text-white/45 px-3 py-1.5 rounded-full bg-black/30 border border-white/10 backdrop-blur-md transition-opacity duration-500 ${
                  hintFaded ? 'opacity-0 pointer-events-none' : 'opacity-100'
                }`}
              >
                <kbd className="bg-white/10 px-1.5 py-0.5 rounded font-mono text-[10px]">←</kbd>
                <kbd className="bg-white/10 px-1.5 py-0.5 rounded font-mono text-[10px]">→</kbd>
                <span>navegar ·</span>
                <kbd className="bg-white/10 px-1.5 py-0.5 rounded font-mono text-[10px]">espacio</kbd>
                <span>pausa ·</span>
                <kbd className="bg-white/10 px-1.5 py-0.5 rounded font-mono text-[10px]">F</kbd>
                <span>fullscreen</span>
              </div>

              {isAdmin && adminDemoMode && (
                <button
                  type="button"
                  onClick={() => setAdminDemoMode(false)}
                  className="px-3 py-1.5 rounded-full border border-[#C084FC]/45 bg-[#2A1552]/80 hover:bg-[#3A1E6F] text-xs font-semibold text-[#F3E8FF] transition-colors whitespace-nowrap"
                >
                  Salir preview
                </button>
              )}

              {summary.availableYears.length > 1 && (
                <div className="hidden sm:inline-flex items-center gap-1 rounded-full border border-white/12 bg-black/35 p-0.5 backdrop-blur-md">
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
                onClick={() => {
                  setAutoPlaying(false);
                  setViewMode('overview');
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-white/15 bg-black/40 hover:bg-white/15 text-xs font-medium text-white backdrop-blur-md transition-colors whitespace-nowrap"
              >
                <LayoutGrid className="h-3.5 w-3.5" aria-hidden="true" />
                <span className="hidden sm:inline">Ver todo</span>
              </button>

              <button
                type="button"
                onClick={() => onNavigate({ type: 'home' })}
                aria-label="Cerrar historia Wrapped"
                className="h-9 w-9 rounded-full border border-white/15 bg-black/40 hover:bg-white/20 text-white flex items-center justify-center backdrop-blur-md transition-colors"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          </div>
        </header>

        {/* Main Center Stage + Lateral Chevrons */}
        <div className="relative z-20 flex-1 min-h-0 flex items-center justify-center w-full">
          <button
            type="button"
            disabled={slideIndex === 0}
            onClick={() => goToSlide(slideIndex - 1)}
            aria-label="Diapositiva anterior"
            className="hidden md:grid place-items-center absolute left-6 lg:left-8 z-30 h-13 w-13 rounded-full border border-white/15 bg-white/8 hover:bg-white/18 disabled:opacity-20 disabled:pointer-events-none text-white backdrop-blur-xl transition-all active:scale-95"
          >
            <ChevronLeft className="h-6 w-6" aria-hidden="true" />
          </button>

          <div className="w-full max-w-[1320px] max-h-full overflow-y-auto melodix-scroll px-5 sm:px-14 lg:px-24 py-4 sm:py-6 my-auto">
            <div key={slideIndex} className={reducedMotion ? '' : 'animate-wrapped-reveal'}>
              {renderSlideContent(slideIndex, true)}
            </div>
          </div>

          <button
            type="button"
            disabled={slideIndex === totalSlides - 1}
            onClick={() => goToSlide(slideIndex + 1)}
            aria-label="Siguiente diapositiva"
            className="hidden md:grid place-items-center absolute right-6 lg:right-8 z-30 h-13 w-13 rounded-full border border-white/15 bg-white/8 hover:bg-white/18 disabled:opacity-20 disabled:pointer-events-none text-white backdrop-blur-xl transition-all active:scale-95"
          >
            <ChevronRight className="h-6 w-6" aria-hidden="true" />
          </button>
        </div>

        {/* Floating Bottom Pill Dock (Play/Pause + Morphing Dots + Fullscreen) */}
        <footer className="relative z-30 w-full pb-5 pt-2 flex items-center justify-center px-4 shrink-0">
          <div className="inline-flex items-center gap-3.5 px-4 py-2.5 rounded-full bg-black/50 border border-white/10 backdrop-blur-2xl shadow-[0_20px_40px_-10px_rgba(0,0,0,0.85)]">
            <button
              type="button"
              onClick={() => setAutoPlaying((p) => !p)}
              aria-label={autoPlaying ? 'Pausar presentación' : 'Reanudar presentación'}
              className="h-9 w-9 rounded-full bg-white/10 hover:bg-white/20 text-white grid place-items-center transition-colors active:scale-90"
            >
              {autoPlaying ? (
                <Pause className="h-4 w-4 fill-current" aria-hidden="true" />
              ) : (
                <Play className="h-4 w-4 fill-current ml-0.5" aria-hidden="true" />
              )}
            </button>

            <div className="flex items-center gap-2 px-1.5" role="tablist" aria-label="Navegar slides">
              {SLIDE_THEMES.map((theme, idx) => {
                const isActive = idx === slideIndex;
                return (
                  <button
                    key={theme.id}
                    type="button"
                    aria-label={`Ir a ${theme.label}`}
                    onClick={() => goToSlide(idx)}
                    className={`h-2 rounded-full transition-all duration-300 ${
                      isActive
                        ? 'w-6 bg-white shadow-[0_0_10px_rgba(255,255,255,0.65)]'
                        : 'w-2 bg-white/30 hover:bg-white/55'
                    }`}
                  />
                );
              })}
            </div>

            <button
              type="button"
              onClick={toggleFullscreen}
              aria-label={isFullscreen ? 'Salir de pantalla completa' : 'Pantalla completa'}
              className="h-9 w-9 rounded-full bg-white/10 hover:bg-white/20 text-white grid place-items-center transition-colors active:scale-90"
            >
              {isFullscreen ? (
                <Minimize2 className="h-4 w-4" aria-hidden="true" />
              ) : (
                <Maximize2 className="h-4 w-4" aria-hidden="true" />
              )}
            </button>
          </div>
        </footer>
      </section>
    );
  }

  return (
    <section aria-label={`MeloDix Wrapped ${summary.year}`} className="flex flex-col gap-5 pb-6">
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
        {SLIDE_THEMES.map((theme, idx) => (
          <div
            key={theme.id}
            style={{ background: theme.surface }}
            className="rounded-2xl border border-white/12 p-5 sm:p-9"
          >
            {renderSlideContent(idx, false)}
          </div>
        ))}
      </div>
    </section>
  );
}
