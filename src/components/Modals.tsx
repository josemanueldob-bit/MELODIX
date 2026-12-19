/*
 * SPDX-License-Identifier: GPL-3.0-or-later
 * Copyright (C) 2026 Colaboradores de MeloDix
 */

import { useEffect, useState, type FormEvent } from 'react';
import { Check, ExternalLink, Heart, ListMusic, X } from 'lucide-react';
import type { Playlist, Track } from '../types/music';

function useModalEscape(isOpen: boolean, onClose: () => void) {
  useEffect(() => {
    if (!isOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [isOpen, onClose]);
}

interface NewPlaylistModalProps {
  open: boolean;
  onClose: () => void;
  onCreate: (name: string, description: string) => void;
}

export function NewPlaylistModal({ open, onClose, onCreate }: NewPlaylistModalProps) {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [error, setError] = useState('');

  useModalEscape(open, onClose);

  if (!open) return null;

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setError('Escribe un nombre para la lista de reproducción.');
      return;
    }
    onCreate(name, description);
    setName('');
    setDescription('');
    setError('');
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="new-playlist-title"
        className="w-full max-w-md rounded-xl border border-[#322952] bg-[#130F21] p-6 flex flex-col gap-5"
      >
        <div className="flex items-center justify-between">
          <h2 id="new-playlist-title" className="font-display text-lg font-semibold text-[#F5F3FF]">
            Nueva lista de reproducción
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar diálogo"
            className="p-1.5 rounded-md text-[#A79EC4] hover:text-[#F5F3FF] hover:bg-[#1D1733]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex flex-col gap-4" noValidate>
          <div className="flex flex-col gap-1.5">
            <label htmlFor="playlist-name-input" className="text-xs font-medium text-[#DDD6FE]">
              Nombre de la lista
            </label>
            <input
              id="playlist-name-input"
              type="text"
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                if (error) setError('');
              }}
              placeholder="Ej. Noche Electrónica"
              className="w-full rounded-lg border border-[#322952] bg-[#0A0812] px-3 py-2.5 text-sm text-[#F5F3FF] placeholder:text-[#7D709E] focus:border-[#A855F7] focus:outline-none"
            />
            {error && (
              <p className="text-xs text-[#F87171]" role="alert">
                {error}
              </p>
            )}
          </div>

          <div className="flex flex-col gap-1.5">
            <label htmlFor="playlist-desc-input" className="text-xs font-medium text-[#DDD6FE]">
              Descripción (opcional)
            </label>
            <input
              id="playlist-desc-input"
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Breve nota sobre el estilo o momento"
              className="w-full rounded-lg border border-[#322952] bg-[#0A0812] px-3 py-2.5 text-sm text-[#F5F3FF] placeholder:text-[#7D709E] focus:border-[#A855F7] focus:outline-none"
            />
          </div>

          <div className="flex items-center justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-lg border border-[#322952] text-sm font-medium text-[#DDD6FE] hover:bg-[#1D1733] transition-colors"
            >
              Cancelar
            </button>
            <button
              type="submit"
              className="px-4 py-2 rounded-lg bg-[#9333EA] hover:bg-[#7E22CE] text-sm font-semibold text-white transition-colors"
            >
              Crear lista
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

interface AddToPlaylistModalProps {
  track: Track | null;
  playlists: Playlist[];
  isFavorite?: boolean;
  onToggleFavorite?: () => void;
  onClose: () => void;
  onAddTrack: (playlistId: string, trackId: string) => void;
}

export function AddToPlaylistModal({
  track,
  playlists,
  isFavorite = false,
  onToggleFavorite,
  onClose,
  onAddTrack,
}: AddToPlaylistModalProps) {
  useModalEscape(Boolean(track), onClose);

  if (!track) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="add-playlist-title"
        className="w-full max-w-md rounded-xl border border-[#322952] bg-[#130F21] p-6 flex flex-col gap-4"
      >
        <div className="flex items-center justify-between">
          <div className="min-w-0 pr-4">
            <h2 id="add-playlist-title" className="font-display text-lg font-semibold text-[#F5F3FF]">
              Guardar canción
            </h2>
            <p className="text-xs text-[#A79EC4] truncate mt-0.5">{track.title}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar selector de listas"
            className="p-1.5 rounded-md text-[#A79EC4] hover:text-[#F5F3FF] hover:bg-[#1D1733]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex flex-col gap-2 max-h-64 overflow-y-auto">
          {onToggleFavorite && (
            <button
              type="button"
              onClick={() => {
                onToggleFavorite();
                onClose();
              }}
              className={`flex items-center justify-between px-3.5 py-2.5 rounded-lg border text-left transition-colors ${
                isFavorite
                  ? 'border-[#A855F7]/70 bg-[#251447] hover:bg-[#2F1A59]'
                  : 'border-[#282142] bg-[#0F0C1B] hover:border-[#A855F7]'
              }`}
            >
              <span className="flex items-center gap-2.5 min-w-0">
                <Heart
                  className={`h-4 w-4 shrink-0 ${
                    isFavorite ? 'text-[#C084FC] fill-current' : 'text-[#C084FC]'
                  }`}
                  aria-hidden="true"
                />
                <span className="text-sm font-semibold text-[#F5F3FF] truncate">Favoritos</span>
              </span>
              {isFavorite ? (
                <span className="inline-flex items-center gap-1 text-xs text-[#C084FC] shrink-0">
                  <Check className="h-3.5 w-3.5" />
                  <span>En favoritos</span>
                </span>
              ) : (
                <span className="text-xs text-[#A79EC4] shrink-0">Añadir</span>
              )}
            </button>
          )}
          {playlists.length === 0 ? (
            <p className="text-sm text-[#A79EC4] py-4 text-center">
              No hay listas creadas todavía.
            </p>
          ) : (
            playlists.map((pl) => {
              const alreadyIn = pl.trackIds.includes(track.id);
              return (
                <button
                  key={pl.id}
                  type="button"
                  disabled={alreadyIn}
                  onClick={() => {
                    onAddTrack(pl.id, track.id);
                    onClose();
                  }}
                  className="flex items-center justify-between px-3.5 py-2.5 rounded-lg border border-[#282142] bg-[#0F0C1B] hover:border-[#A855F7] disabled:opacity-60 text-left transition-colors"
                >
                  <span className="flex items-center gap-2.5 min-w-0">
                    <ListMusic className="h-4 w-4 text-[#C084FC] shrink-0" aria-hidden="true" />
                    <span className="text-sm font-medium text-[#F5F3FF] truncate">{pl.name}</span>
                  </span>
                  {alreadyIn ? (
                    <span className="inline-flex items-center gap-1 text-xs text-[#C084FC] shrink-0">
                      <Check className="h-3.5 w-3.5" />
                      <span>Añadida</span>
                    </span>
                  ) : (
                    <span className="font-mono text-xs text-[#A79EC4] tabular-nums shrink-0">
                      {pl.trackIds.length} pistas
                    </span>
                  )}
                </button>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}

interface LicenseModalProps {
  open: boolean;
  onClose: () => void;
}

export function LicenseModal({ open, onClose }: LicenseModalProps) {
  useModalEscape(open, onClose);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="gpl-license-title"
        className="w-full max-w-2xl rounded-xl border border-[#322952] bg-[#130F21] p-6 flex flex-col gap-5 max-h-[88vh] overflow-y-auto"
      >
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-3">
            <img
              src="/pwa-512x512.png"
              alt="Emblema de MeloDix"
              className="h-11 w-11 rounded-lg object-cover border border-white/15 shrink-0"
            />
            <div>
              <h2 id="gpl-license-title" className="font-display text-xl font-semibold text-[#F5F3FF]">
                MeloDix · Licencia Pública General GNU v3.0
              </h2>
              <p className="font-mono text-xs text-[#A79EC4] mt-0.5">
                SPDX-License-Identifier: GPL-3.0-or-later · Archivo /LICENSE
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar información de licencia"
            className="p-1.5 rounded-md text-[#A79EC4] hover:text-[#F5F3FF] hover:bg-[#1D1733]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="text-sm text-[#E9E4F5] leading-relaxed flex flex-col gap-3">
          <p>
            <strong>MeloDix</strong> es software libre distribuido bajo los términos de la Licencia
            Pública General de GNU versión 3 (GPL-3.0-or-later), publicada por la Free Software
            Foundation. Esto garantiza tus cuatro libertades esenciales:
          </p>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
            <div className="rounded-lg border border-[#282142] bg-[#0F0C1B] p-3.5">
              <h3 className="text-xs font-semibold text-[#C084FC]">01. Libertad de uso</h3>
              <p className="text-xs text-[#A79EC4] mt-1">
                Ejecutar el programa con cualquier propósito, personal, educativo o comercial.
              </p>
            </div>
            <div className="rounded-lg border border-[#282142] bg-[#0F0C1B] p-3.5">
              <h3 className="text-xs font-semibold text-[#C084FC]">02. Libertad de estudio</h3>
              <p className="text-xs text-[#A79EC4] mt-1">
                Inspeccionar el código fuente completo y adaptarlo a tus propias necesidades.
              </p>
            </div>
            <div className="rounded-lg border border-[#282142] bg-[#0F0C1B] p-3.5">
              <h3 className="text-xs font-semibold text-[#C084FC]">03. Libertad de redistribución</h3>
              <p className="text-xs text-[#A79EC4] mt-1">
                Compartir copias exactas del programa con cualquier persona sin restricciones.
              </p>
            </div>
            <div className="rounded-lg border border-[#282142] bg-[#0F0C1B] p-3.5">
              <h3 className="text-xs font-semibold text-[#C084FC]">04. Copyleft fuerte</h3>
              <p className="text-xs text-[#A79EC4] mt-1">
                Distribuir versiones modificadas manteniendo la misma licencia GPL-3.0 y código accesible.
              </p>
            </div>
          </div>

          <div className="rounded-lg border border-[#282142] bg-[#0A0812] p-4 font-mono text-xs text-[#A79EC4] leading-relaxed">
            Copyright (C) 2026 Colaboradores de MeloDix. Este programa se distribuye sin ninguna
            garantía; ni siquiera la garantía implícita de comercialización o idoneidad para un
            propósito particular. Todo el código fuente de MeloDix permanece bajo licencia GNU
            GPL-3.0-or-later.
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[#282142]">
          <a
            href="https://www.gnu.org/licenses/gpl-3.0.html"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-[#C084FC] hover:underline"
          >
            <span>Texto oficial en gnu.org</span>
            <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
          </a>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-lg bg-[#9333EA] hover:bg-[#7E22CE] text-sm font-semibold text-white transition-colors"
          >
            Entendido
          </button>
        </div>
      </div>
    </div>
  );
}

interface ExitAppModalProps {
  open: boolean;
  onClose: () => void;
  onConfirm: () => void;
  browserCloseHint?: boolean;
  language?: 'es' | 'en';
}

export function ExitAppModal({
  open,
  onClose,
  onConfirm,
  browserCloseHint = false,
  language = 'es',
}: ExitAppModalProps) {
  useModalEscape(open, onClose);

  if (!open) return null;

  const isEn = language === 'en';

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-black/75 p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="exit-app-title"
        className="w-full max-w-sm rounded-xl border border-[#322952] bg-[#130F21] p-6 flex flex-col gap-5 shadow-2xl"
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 id="exit-app-title" className="font-display text-lg font-semibold text-[#F5F3FF]">
              {isEn ? 'Do you want to exit the app?' : '¿Quieres salir de la aplicación?'}
            </h2>
            <p className="text-xs text-[#A79EC4] mt-1.5 leading-relaxed">
              {browserCloseHint
                ? isEn
                  ? 'Your browser does not allow closing this tab automatically. Press Ctrl+W (or Cmd+W) to close it.'
                  : 'Tu navegador no permite cerrar esta pestaña automáticamente. Puedes cerrarla con Ctrl+W.'
                : isEn
                  ? 'Your playback will stop and MeloDix will close.'
                  : 'Se detendrá la reproducción actual y se cerrará MeloDix.'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={isEn ? 'Close dialog' : 'Cerrar diálogo'}
            className="p-1.5 rounded-md text-[#A79EC4] hover:text-[#F5F3FF] hover:bg-[#1D1733] shrink-0"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="flex items-center justify-end gap-2.5 pt-1">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-lg border border-[#322952] bg-[#1A132D] hover:bg-[#241A3F] text-sm font-medium text-[#E5E0F7] transition-colors"
          >
            {browserCloseHint ? (isEn ? 'Stay here' : 'Seguir aquí') : isEn ? 'Cancel' : 'Cancelar'}
          </button>
          {!browserCloseHint && (
            <button
              type="button"
              onClick={onConfirm}
              autoFocus
              className="px-4 py-2 rounded-lg bg-[#9333EA] hover:bg-[#7E22CE] text-sm font-semibold text-white transition-colors"
            >
              {isEn ? 'Exit' : 'Salir'}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
