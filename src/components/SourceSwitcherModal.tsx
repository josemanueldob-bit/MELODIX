/*
 * SPDX-License-Identifier: GPL-3.0-or-later
 * Copyright (C) 2026 Colaboradores de MeloDix
 */

import { useEffect, useState } from 'react';
import { Check, Disc3, Film, FileText, Loader2, Radio, RefreshCw, X } from 'lucide-react';
import type { Track } from '../types/music';
import { formatDuration } from '../utils/playerLogic';

export interface MusicSourceOption {
  id: string;
  provider: 'YouTube Music' | 'YouTube' | 'JioSaavn' | 'SoundCloud' | 'Audius';
  kind: 'studio' | 'video' | 'lyrics' | 'stream';
  badge: string;
  title: string;
  artist: string;
  durationSec: number;
  formatLabel: string;
  ytVideoId?: string;
  streamUrl?: string;
}

interface SourceSwitcherModalProps {
  track: Track | null;
  onClose: () => void;
  onSelectSource: (source: MusicSourceOption) => void;
}

function getKindIcon(kind: MusicSourceOption['kind']) {
  if (kind === 'studio') return Disc3;
  if (kind === 'video') return Film;
  if (kind === 'lyrics') return FileText;
  return Radio;
}

function getBadgeClasses(kind: MusicSourceOption['kind']): string {
  if (kind === 'studio') return 'bg-[#2E1065] text-[#D8B4FE] border-[#6B21A8]';
  if (kind === 'stream') return 'bg-[#052E16]/80 text-[#86EFAC] border-[#166534]';
  if (kind === 'video') return 'bg-[#1E1B4B] text-[#93C5FD] border-[#3730A3]';
  return 'bg-[#241842] text-[#B6A9D6] border-[#38275E]';
}

export function SourceSwitcherModal({
  track,
  onClose,
  onSelectSource,
}: SourceSwitcherModalProps) {
  const [sources, setSources] = useState<MusicSourceOption[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reloadTick, setReloadTick] = useState(0);

  useEffect(() => {
    if (!track) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    const params = new URLSearchParams({
      title: track.title,
      artist: track.artist,
    });
    if (track.durationSec > 45) {
      params.set('duration', String(Math.round(track.durationSec)));
    }
    if (track.collaborators && track.collaborators.length > 0) {
      params.set('collab', track.collaborators.join(','));
    }

    fetch(`/api/music/sources?${params.toString()}`)
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error(`HTTP ${res.status}`))))
      .then((data: { sources?: MusicSourceOption[] }) => {
        if (cancelled) return;
        setSources(Array.isArray(data.sources) ? data.sources : []);
      })
      .catch(() => {
        if (cancelled) return;
        setError('No se pudieron cargar otras versiones ahora mismo.');
        setSources([]);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [track, reloadTick]);

  if (!track) return null;

  const isSourceActive = (option: MusicSourceOption): boolean => {
    if (option.streamUrl && track.streamUrl && option.streamUrl === track.streamUrl) return true;
    if (option.ytVideoId && !track.streamUrl && track.ytVideoId === option.ytVideoId) return true;
    return false;
  };

  return (
    <div
      className="fixed inset-0 z-[120] flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="Cambiar versión o fuente de audio"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg rounded-2xl border border-[#2C204A] bg-[#140E24] p-5 shadow-2xl shadow-black/60"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3 border-b border-[#241A3D] pb-3.5">
          <div className="min-w-0">
            <h2 className="font-display text-lg font-semibold text-[#F5F3FF]">
              Cambiar versión o fuente
            </h2>
            <p className="mt-0.5 truncate text-xs text-[#A79EC4]">
              {track.title} · {track.artist}
            </p>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setReloadTick((n) => n + 1)}
              disabled={loading}
              aria-label="Volver a buscar versiones"
              className="rounded-lg border border-[#2D204D] bg-[#19112E] p-2 text-[#B6A9D6] transition-colors hover:text-white disabled:opacity-50"
            >
              <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Cerrar"
              className="rounded-lg border border-[#2D204D] bg-[#19112E] p-2 text-[#B6A9D6] transition-colors hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="mt-4 max-h-[55vh] space-y-2 overflow-y-auto pr-1">
          {loading ? (
            <div className="flex flex-col items-center justify-center gap-2.5 py-10 text-sm text-[#B6A9D6]">
              <Loader2 className="h-6 w-6 animate-spin text-[#C084FC]" />
              <span>Buscando versiones en YouTube, JioSaavn, SoundCloud y Audius...</span>
            </div>
          ) : error ? (
            <div className="rounded-xl border border-[#4C1D95]/50 bg-[#19112E] px-4 py-6 text-center text-sm text-[#E9D5FF]">
              {error}
            </div>
          ) : sources.length === 0 ? (
            <div className="rounded-xl border border-[#2C204A] bg-[#19112E] px-4 py-6 text-center text-sm text-[#A79EC4]">
              No encontramos otras versiones verificadas para esta canción.
            </div>
          ) : (
            sources.map((option) => {
              const Icon = getKindIcon(option.kind);
              const active = isSourceActive(option);
              return (
                <button
                  key={option.id}
                  type="button"
                  onClick={() => {
                    onSelectSource(option);
                    onClose();
                  }}
                  className={`flex w-full items-center gap-3 rounded-xl border px-3.5 py-2.5 text-left transition-colors ${
                    active
                      ? 'border-[#9333EA] bg-[#21153D] text-white'
                      : 'border-[#241A3D] bg-[#19112E]/85 text-[#F5F3FF] hover:border-[#463178] hover:bg-[#241842]'
                  }`}
                >
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#251845] text-[#C084FC]">
                    <Icon className="h-4 w-4" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="truncate text-sm font-medium">{option.title}</span>
                      <span
                        className={`shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-medium ${getBadgeClasses(option.kind)}`}
                      >
                        {option.badge}
                      </span>
                    </div>
                    <div className="mt-0.5 flex items-center gap-2 text-[11px] text-[#A79EC4]">
                      <span className="truncate">{option.provider} · {option.artist}</span>
                      <span>·</span>
                      <span className="shrink-0 font-mono tabular-nums">
                        {option.durationSec > 0 ? formatDuration(option.durationSec) : '--:--'}
                      </span>
                    </div>
                  </div>
                  {active && (
                    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#9333EA] text-white">
                      <Check className="h-3.5 w-3.5" />
                    </span>
                  )}
                </button>
              );
            })
          )}
        </div>

        <p className="mt-3 text-[11px] text-[#8E82AD]">
          El cambio mantiene el segundo exacto de reproducción y prioriza pistas de estudio sobre videoclips.
        </p>
      </div>
    </div>
  );
}
