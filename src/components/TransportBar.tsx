/*
 * SPDX-License-Identifier: GPL-3.0-or-later
 * Copyright (C) 2026 Colaboradores de MeloDix
 */

import type { CSSProperties } from 'react';
import {
  Heart,
  ListPlus,
  MicVocal,
  Pause,
  Play,
  Repeat,
  Repeat1,
  Shuffle,
  SkipBack,
  SkipForward,
  SlidersHorizontal,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { RepeatMode, Track } from '../types/music';
import { formatDuration } from '../utils/playerLogic';

const FALLBACK_ART = '/pwa-512x512.png';

interface TransportBarProps {
  currentTrack: Track | null;
  isPlaying: boolean;
  currentTimeSec: number;
  volume: number;
  muted: boolean;
  shuffle: boolean;
  repeatMode: RepeatMode;
  isFavorite: boolean;
  isEqualizerOpen: boolean;
  isLyricsOpen: boolean;
  onTogglePlay: () => void;
  onPrev: () => void;
  onNext: () => void;
  onSeek: (seconds: number) => void;
  onChangeVolume: (volume: number) => void;
  onToggleMute: () => void;
  onToggleShuffle: () => void;
  onCycleRepeat: () => void;
  onToggleFavorite: () => void;
  onOpenAddToPlaylist?: () => void;
  onToggleEqualizer: () => void;
  onToggleLyrics: () => void;
  onOpenNowPlaying?: () => void;
  onOpenArtist?: (artistName: string, artistId?: string) => void;
  hideOnMobile?: boolean;
}

export function TransportBar({
  currentTrack,
  isPlaying,
  currentTimeSec,
  volume,
  muted,
  shuffle,
  repeatMode,
  isFavorite,
  isEqualizerOpen,
  isLyricsOpen,
  onTogglePlay,
  onPrev,
  onNext,
  onSeek,
  onChangeVolume,
  onToggleMute,
  onToggleShuffle,
  onCycleRepeat,
  onToggleFavorite,
  onOpenAddToPlaylist,
  onToggleEqualizer,
  onToggleLyrics,
  onOpenNowPlaying,
  onOpenArtist,
  hideOnMobile = false,
}: TransportBarProps) {
  const duration = currentTrack?.durationSec ?? 0;
  const clampedTime = Math.min(currentTimeSec, duration || 1);
  const seekPercent = duration > 0 ? Math.min(100, Math.max(0, (clampedTime / duration) * 100)) : 0;
  const effectiveVolume = muted ? 0 : volume;
  const volumePercent = Math.min(100, Math.max(0, effectiveVolume * 100));

  return (
    <footer
      aria-label="Controles de reproducción"
      className={`${
        hideOnMobile ? 'hidden lg:block ' : ''
      }relative shrink-0 border-t border-[#2D204D] bg-gradient-to-r from-[#1A0E33] via-[#10091E] to-[#1A0E33] px-3 pt-2.5 pb-[calc(3.25rem+var(--safe-bottom))] sm:px-5 sm:pt-2.5 sm:pb-[calc(2.75rem+var(--safe-bottom))] lg:px-6 lg:py-2.5`}
    >
      {/* Slim mobile progress hairline at top of mini-player */}
      <div
        aria-hidden="true"
        className="sm:hidden pointer-events-none absolute inset-x-0 top-0 h-[2px] bg-white/10"
      >
        <div
          className="h-full bg-[#C084FC] transition-[width] duration-200"
          style={{ width: `${seekPercent}%` }}
        />
      </div>

      <div className="mx-auto max-w-[1600px] flex items-center justify-between gap-2.5 sm:gap-4">
        {/* Left: Track Info (on mobile, tapping expands Spotify-style Now Playing) */}
        <div className="flex items-center gap-2.5 sm:gap-3 min-w-0 flex-1 sm:flex-none sm:w-72 shrink-0">
          <button
            type="button"
            disabled={!currentTrack}
            onClick={() => currentTrack && onOpenNowPlaying?.()}
            aria-label={currentTrack ? `Abrir portada y letra de ${currentTrack.title}` : 'Sin pista seleccionada'}
            className="h-10 w-10 sm:h-11 sm:w-11 shrink-0 rounded-md overflow-hidden bg-[#1D1433] border border-[#38275E] flex items-center justify-center hover:border-[#A855F7] transition-colors disabled:pointer-events-none"
          >
            <img
              src={currentTrack?.coverUrl || FALLBACK_ART}
              alt={currentTrack ? `Portada de ${currentTrack.album}` : 'Emblema de MeloDix'}
              referrerPolicy="no-referrer"
              onError={(e) => {
                if (e.currentTarget.src !== window.location.origin + FALLBACK_ART) {
                  e.currentTarget.src = FALLBACK_ART;
                }
              }}
              className="h-full w-full object-cover"
            />
          </button>
          <div className="min-w-0 flex-1">
            <button
              type="button"
              disabled={!currentTrack}
              onClick={() => currentTrack && onOpenNowPlaying?.()}
              className="block w-full text-left text-sm font-medium text-[#F5F3FF] hover:text-[#C084FC] truncate transition-colors disabled:pointer-events-none"
              data-testid="now-playing-title"
            >
              {currentTrack ? currentTrack.title : 'Sin pista seleccionada'}
            </button>
            {currentTrack && onOpenArtist ? (
              <button
                type="button"
                onClick={() => {
                  if (window.innerWidth < 640) {
                    onOpenNowPlaying?.();
                  } else {
                    onOpenArtist(currentTrack.artist, currentTrack.artistBrowseId);
                  }
                }}
                className="block max-w-full text-left text-xs text-[#B6A9D6] hover:text-white hover:underline truncate transition-colors"
              >
                {currentTrack.artist}
              </button>
            ) : (
              <p className="text-xs text-[#B6A9D6] truncate">
                {currentTrack ? currentTrack.artist : 'Busca o elige una canción'}
              </p>
            )}
          </div>
          {currentTrack && (
            <div className="hidden sm:flex items-center gap-0.5 shrink-0">
              <button
                type="button"
                onClick={onToggleFavorite}
                aria-label={
                  isFavorite
                    ? `Quitar "${currentTrack.title}" de favoritos`
                    : `Marcar "${currentTrack.title}" como favorita`
                }
                aria-pressed={isFavorite}
                className={`p-1.5 rounded-md transition-colors ${
                  isFavorite ? 'text-[#C084FC]' : 'text-[#9687BC] hover:text-[#F5F3FF]'
                }`}
              >
                <Heart className={`h-4 w-4 ${isFavorite ? 'fill-current' : ''}`} />
              </button>
              {onOpenAddToPlaylist && (
                <button
                  type="button"
                  onClick={onOpenAddToPlaylist}
                  aria-label={`Añadir "${currentTrack.title}" a una lista`}
                  className="p-1.5 rounded-md text-[#9687BC] hover:text-[#F5F3FF] transition-colors"
                >
                  <ListPlus className="h-4 w-4" />
                </button>
              )}
            </div>
          )}
        </div>

        {/* Center: Main Transport + Seek */}
        <div className="shrink-0 sm:flex-1 sm:max-w-xl flex flex-col items-center gap-1.5">
          <div className="flex items-center gap-1.5 sm:gap-3">
            {currentTrack && (
              <button
                type="button"
                onClick={onToggleFavorite}
                aria-label={
                  isFavorite
                    ? `Quitar "${currentTrack.title}" de favoritos`
                    : `Marcar "${currentTrack.title}" como favorita`
                }
                aria-pressed={isFavorite}
                className={`sm:hidden p-2 rounded-md transition-colors ${
                  isFavorite ? 'text-[#1ED760]' : 'text-[#9687BC] hover:text-[#F5F3FF]'
                }`}
              >
                <Heart className={`h-4 w-4 ${isFavorite ? 'fill-current' : ''}`} />
              </button>
            )}

            <button
              type="button"
              onClick={onToggleShuffle}
              aria-label={shuffle ? 'Desactivar reproducción aleatoria' : 'Activar reproducción aleatoria'}
              aria-pressed={shuffle}
              className={`hidden sm:inline-flex p-2 rounded-md transition-colors ${
                shuffle ? 'text-[#C084FC] bg-[#241842]' : 'text-[#A79EC4] hover:text-[#F5F3FF]'
              }`}
            >
              <Shuffle className="h-4 w-4" />
            </button>

            <button
              type="button"
              onClick={onPrev}
              disabled={!currentTrack}
              aria-label="Pista anterior"
              className="hidden sm:inline-flex p-2 rounded-md text-[#E9D5FF] hover:text-white disabled:opacity-40 transition-colors"
            >
              <SkipBack className="h-4 w-4 fill-current" />
            </button>

            <button
              type="button"
              onClick={onTogglePlay}
              disabled={!currentTrack}
              aria-label={isPlaying ? 'Pausar reproducción' : 'Iniciar reproducción'}
              data-testid="transport-play-pause"
              className="h-9 w-9 sm:h-10 sm:w-10 rounded-full bg-[#9333EA] hover:bg-[#A855F7] text-white flex items-center justify-center disabled:opacity-40 transition-colors"
            >
              {isPlaying ? (
                <Pause className="h-4 w-4 fill-current" />
              ) : (
                <Play className="h-4 w-4 fill-current ml-0.5" />
              )}
            </button>

            <button
              type="button"
              onClick={onNext}
              disabled={!currentTrack}
              aria-label="Siguiente pista"
              className="hidden sm:inline-flex p-2 rounded-md text-[#E9D5FF] hover:text-white disabled:opacity-40 transition-colors"
            >
              <SkipForward className="h-4 w-4 fill-current" />
            </button>

            <button
              type="button"
              onClick={onCycleRepeat}
              aria-label={`Modo repetición: ${
                repeatMode === 'off' ? 'desactivado' : repeatMode === 'all' ? 'todas' : 'una pista'
              }`}
              className={`hidden sm:inline-flex p-2 rounded-md transition-colors ${
                repeatMode !== 'off' ? 'text-[#C084FC] bg-[#241842]' : 'text-[#A79EC4] hover:text-[#F5F3FF]'
              }`}
            >
              {repeatMode === 'one' ? (
                <Repeat1 className="h-4 w-4" />
              ) : (
                <Repeat className="h-4 w-4" />
              )}
            </button>
          </div>

          <div className="hidden sm:flex w-full items-center gap-2.5">
            <span
              className="font-mono text-[11px] tabular-nums text-[#B6A9D6] w-10 text-right"
              data-testid="current-time-display"
            >
              {formatDuration(currentTimeSec)}
            </span>
            <input
              type="range"
              min={0}
              max={duration || 1}
              step={1}
              value={clampedTime}
              disabled={!currentTrack}
              onChange={(e) => onSeek(Number(e.target.value))}
              aria-label="Posición de reproducción"
              style={{ '--slider-progress': `${seekPercent}%` } as CSSProperties}
              className="studio-slider flex-1"
            />
            <span className="font-mono text-[11px] tabular-nums text-[#B6A9D6] w-10">
              {formatDuration(duration)}
            </span>
          </div>
        </div>

        {/* Right: Lyrics, EQ & Volume (Desktop) */}
        <div className="hidden md:flex items-center justify-end gap-2 w-72 shrink-0">
          <button
            type="button"
            onClick={onToggleLyrics}
            aria-label="Abrir letras sincronizadas"
            aria-pressed={isLyricsOpen}
            className={`p-2 rounded-md transition-colors ${
              isLyricsOpen
                ? 'text-[#C084FC] bg-[#241842]'
                : 'text-[#B6A9D6] hover:text-[#F5F3FF]'
            }`}
          >
            <MicVocal className="h-4 w-4" />
          </button>

          <button
            type="button"
            onClick={onToggleEqualizer}
            aria-label="Abrir ecualizador"
            aria-pressed={isEqualizerOpen}
            className={`p-2 rounded-md transition-colors ${
              isEqualizerOpen
                ? 'text-[#C084FC] bg-[#241842]'
                : 'text-[#B6A9D6] hover:text-[#F5F3FF]'
            }`}
          >
            <SlidersHorizontal className="h-4 w-4" />
          </button>

          <div className="flex items-center gap-2.5 pl-1">
            <button
              type="button"
              onClick={onToggleMute}
              aria-label={muted || volume === 0 ? 'Activar sonido' : 'Silenciar audio'}
              className="p-1.5 rounded-md text-[#B6A9D6] hover:text-[#F5F3FF] transition-colors"
            >
              {muted || volume === 0 ? (
                <VolumeX className="h-4 w-4" />
              ) : (
                <Volume2 className="h-4 w-4" />
              )}
            </button>

            <input
              type="range"
              min={0}
              max={1}
              step={0.01}
              value={effectiveVolume}
              onChange={(e) => onChangeVolume(Number(e.target.value))}
              aria-label="Volumen maestro"
              style={{ '--slider-progress': `${volumePercent}%` } as CSSProperties}
              className="studio-slider w-24 lg:w-28"
            />
          </div>
        </div>
      </div>
    </footer>
  );
}
