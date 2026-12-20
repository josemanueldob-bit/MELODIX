/*
 * SPDX-License-Identifier: GPL-3.0-or-later
 * Copyright (C) 2026 Colaboradores de MeloDix
 */

import { useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { createPortal } from 'react-dom';
import { Check, ImagePlus, Link2, ListMusic, Sparkles, Trash2, X } from 'lucide-react';
import type { Playlist, Track } from '../types/music';
import { triggerHaptic } from '../utils/haptics';
import {
  compressImageFileToDataUrl,
  getLocalPlaylistCover,
  validateCoverImageUrl,
} from '../utils/playlistCovers';

export type PlaylistCoverChoice =
  | { kind: 'auto' }
  | { kind: 'remote'; url: string }
  | { kind: 'local'; dataUrl: string };

interface EditPlaylistModalProps {
  playlist: Playlist | null;
  tracks: Track[];
  onClose: () => void;
  onSave: (payload: {
    playlistId: string;
    name: string;
    description: string;
    cover: PlaylistCoverChoice;
  }) => void;
}

type CoverTab = 'auto' | 'tracks' | 'upload' | 'url';

export function EditPlaylistModal({ playlist, tracks, onClose, onSave }: EditPlaylistModalProps) {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [coverTab, setCoverTab] = useState<CoverTab>('tracks');
  const [selectedCover, setSelectedCover] = useState<PlaylistCoverChoice>({ kind: 'auto' });
  const [urlInput, setUrlInput] = useState('');
  const [error, setError] = useState('');
  const [urlError, setUrlError] = useState('');
  const [uploadError, setUploadError] = useState('');
  const [uploading, setUploading] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const trackCovers = useMemo(() => {
    const unique: string[] = [];
    for (const t of tracks) {
      if (t.coverUrl && !unique.includes(t.coverUrl)) {
        unique.push(t.coverUrl);
        if (unique.length >= 16) break;
      }
    }
    return unique;
  }, [tracks]);

  useEffect(() => {
    if (!playlist) return;
    setName(playlist.name);
    setDescription(playlist.description || '');
    setError('');
    setUrlError('');
    setUploadError('');

    const localData = getLocalPlaylistCover(playlist.id);
    if (localData) {
      setSelectedCover({ kind: 'local', dataUrl: localData });
      setCoverTab('upload');
      setUrlInput('');
    } else if (playlist.coverUrl) {
      setSelectedCover({ kind: 'remote', url: playlist.coverUrl });
      const matchesTrack = trackCovers.includes(playlist.coverUrl);
      setCoverTab(matchesTrack ? 'tracks' : 'url');
      setUrlInput(matchesTrack ? '' : playlist.coverUrl);
    } else {
      setSelectedCover({ kind: 'auto' });
      setCoverTab(trackCovers.length > 0 ? 'tracks' : 'upload');
      setUrlInput('');
    }
  }, [playlist, trackCovers]);

  useEffect(() => {
    if (!playlist) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [playlist, onClose]);

  if (!playlist || typeof document === 'undefined') return null;

  const previewUrl =
    selectedCover.kind === 'local'
      ? selectedCover.dataUrl
      : selectedCover.kind === 'remote'
        ? selectedCover.url
        : undefined;

  const handleApplyUrl = () => {
    const check = validateCoverImageUrl(urlInput);
    if (!check.valid || !check.normalized) {
      setUrlError(check.error || 'Enlace no válido.');
      return;
    }
    setUrlError('');
    setSelectedCover({ kind: 'remote', url: check.normalized });
    triggerHaptic(10);
  };

  const handleFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploading(true);
    setUploadError('');
    try {
      const dataUrl = await compressImageFileToDataUrl(file);
      setSelectedCover({ kind: 'local', dataUrl });
      triggerHaptic(12);
    } catch (err) {
      setUploadError(
        err instanceof Error ? err.message : 'No se pudo procesar la imagen seleccionada.',
      );
    } finally {
      setUploading(false);
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const cleanName = name.trim();
    if (!cleanName) {
      setError('Escribe un nombre para la lista.');
      return;
    }
    let finalCover = selectedCover;
    if (coverTab === 'url' && urlInput.trim()) {
      const check = validateCoverImageUrl(urlInput);
      if (!check.valid || !check.normalized) {
        setUrlError(check.error || 'Enlace no válido.');
        return;
      }
      finalCover = { kind: 'remote', url: check.normalized };
    }
    triggerHaptic(14);
    onSave({
      playlistId: playlist.id,
      name: cleanName.slice(0, 100),
      description: description.trim().slice(0, 240),
      cover: finalCover,
    });
    onClose();
  };

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Editar ${playlist.name}`}
      className="fixed inset-0 z-[140] flex items-end sm:items-center justify-center bg-black/75 backdrop-blur-sm p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-lg max-h-[92dvh] overflow-y-auto rounded-t-3xl sm:rounded-2xl border border-[#3B2A63] bg-[#120C22] p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] shadow-2xl shadow-black/75 flex flex-col gap-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mx-auto h-1 w-10 rounded-full bg-[#4B397A] sm:hidden -mt-1" />

        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h2 className="font-display text-lg font-bold text-[#F5F3FF] truncate">
              Editar lista
            </h2>
            <p className="text-xs text-[#A79EC4] truncate">
              Cambia el nombre, la descripción y la portada
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar"
            className="h-8 w-8 rounded-full bg-[#1E1538] text-[#B9AED6] hover:text-white flex items-center justify-center shrink-0"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex flex-col gap-4" noValidate>
          {/* Preview + fields */}
          <div className="flex flex-col sm:flex-row gap-4 items-center sm:items-start">
            <div className="flex flex-col items-center gap-2 shrink-0">
              <div className="relative h-28 w-28 sm:h-32 sm:w-32 rounded-2xl overflow-hidden border border-[#3D2C66] bg-[#1B1233] flex items-center justify-center shadow-lg">
                {previewUrl ? (
                  <img
                    src={previewUrl}
                    alt="Vista previa de portada"
                    referrerPolicy="no-referrer"
                    className="h-full w-full object-cover"
                  />
                ) : trackCovers.length >= 4 ? (
                  <div className="grid grid-cols-2 grid-rows-2 h-full w-full">
                    {trackCovers.slice(0, 4).map((src, idx) => (
                      <img
                        key={idx}
                        src={src}
                        alt=""
                        referrerPolicy="no-referrer"
                        className="h-full w-full object-cover"
                      />
                    ))}
                  </div>
                ) : trackCovers.length > 0 ? (
                  <img
                    src={trackCovers[0]}
                    alt="Portada automática"
                    referrerPolicy="no-referrer"
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <ListMusic className="h-10 w-10 text-[#C084FC]/80" aria-hidden="true" />
                )}
              </div>
              {selectedCover.kind !== 'auto' && (
                <button
                  type="button"
                  onClick={() => {
                    setSelectedCover({ kind: 'auto' });
                    setUrlInput('');
                    setUrlError('');
                    setUploadError('');
                  }}
                  className="inline-flex items-center gap-1 text-[11px] font-medium text-[#B8A9DC] hover:text-[#F87171] transition-colors"
                >
                  <Trash2 className="h-3 w-3" aria-hidden="true" />
                  <span>Quitar portada</span>
                </button>
              )}
            </div>

            <div className="w-full flex-1 flex flex-col gap-3 min-w-0">
              <div className="flex flex-col gap-1">
                <div className="flex items-center justify-between gap-2">
                  <label htmlFor="edit-playlist-name" className="text-xs font-medium text-[#DDD6FE]">
                    Nombre
                  </label>
                  <span className="font-mono text-[10px] text-[#8B7FA8]">
                    {name.length}/100
                  </span>
                </div>
                <input
                  id="edit-playlist-name"
                  type="text"
                  maxLength={100}
                  value={name}
                  onChange={(e) => {
                    setName(e.target.value);
                    if (error) setError('');
                  }}
                  placeholder="Ej. Noche electrónica"
                  className="w-full rounded-xl border border-[#352759] bg-[#0B0714] px-3 py-2.5 text-sm text-[#F5F3FF] placeholder:text-[#7D709E] focus:border-[#A855F7] focus:outline-none"
                />
                {error && (
                  <p className="text-xs text-[#F87171]" role="alert">
                    {error}
                  </p>
                )}
              </div>

              <div className="flex flex-col gap-1">
                <div className="flex items-center justify-between gap-2">
                  <label htmlFor="edit-playlist-desc" className="text-xs font-medium text-[#DDD6FE]">
                    Descripción
                  </label>
                  <span className="font-mono text-[10px] text-[#8B7FA8]">
                    {description.length}/240
                  </span>
                </div>
                <textarea
                  id="edit-playlist-desc"
                  rows={2}
                  maxLength={240}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Añade una breve nota sobre esta lista"
                  className="w-full resize-none rounded-xl border border-[#352759] bg-[#0B0714] px-3 py-2 text-sm text-[#F5F3FF] placeholder:text-[#7D709E] focus:border-[#A855F7] focus:outline-none"
                />
              </div>
            </div>
          </div>

          {/* Cover chooser */}
          <div className="flex flex-col gap-2.5 pt-1 border-t border-[#271C42]">
            <p className="text-xs font-semibold text-[#DDD6FE]">Portada</p>
            <div className="grid grid-cols-4 gap-1.5 rounded-xl bg-[#0B0714] border border-[#271C42] p-1">
              {(
                [
                  { id: 'auto', label: 'Auto', icon: Sparkles },
                  { id: 'tracks', label: 'Temas', icon: ListMusic },
                  { id: 'upload', label: 'Subir', icon: ImagePlus },
                  { id: 'url', label: 'Enlace', icon: Link2 },
                ] as const
              ).map((tab) => {
                const Icon = tab.icon;
                const active = coverTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => {
                      setCoverTab(tab.id);
                      if (tab.id === 'auto') {
                        setSelectedCover({ kind: 'auto' });
                      }
                    }}
                    className={`inline-flex items-center justify-center gap-1 rounded-lg px-2 py-2 text-[11px] font-semibold transition-colors ${
                      active
                        ? 'bg-[#9333EA] text-white shadow-sm'
                        : 'text-[#B9AED6] hover:text-white hover:bg-[#19112E]'
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span>{tab.label}</span>
                  </button>
                );
              })}
            </div>

            {coverTab === 'auto' && (
              <p className="text-xs text-[#A79EC4] rounded-xl border border-[#2B1F4A] bg-[#160F29] px-3 py-2.5">
                Se genera automáticamente un mosaico con las portadas de las canciones de tu lista.
              </p>
            )}

            {coverTab === 'tracks' && (
              trackCovers.length > 0 ? (
                <div className="grid grid-cols-4 sm:grid-cols-6 gap-2 max-h-40 overflow-y-auto pr-1">
                  {trackCovers.map((src) => {
                    const isSelected = selectedCover.kind === 'remote' && selectedCover.url === src;
                    return (
                      <button
                        key={src}
                        type="button"
                        onClick={() => {
                          setSelectedCover({ kind: 'remote', url: src });
                          triggerHaptic(8);
                        }}
                        aria-label="Usar portada de canción"
                        className={`relative aspect-square rounded-lg overflow-hidden border transition-all ${
                          isSelected
                            ? 'border-[#C084FC] ring-2 ring-[#A855F7]/60 scale-[0.97]'
                            : 'border-[#2E214F] hover:border-[#7E57C2]'
                        }`}
                      >
                        <img
                          src={src}
                          alt=""
                          referrerPolicy="no-referrer"
                          className="h-full w-full object-cover"
                        />
                        {isSelected && (
                          <span className="absolute right-1 bottom-1 h-5 w-5 rounded-full bg-[#9333EA] text-white flex items-center justify-center shadow">
                            <Check className="h-3 w-3 stroke-[3]" aria-hidden="true" />
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              ) : (
                <p className="text-xs text-[#A79EC4] rounded-xl border border-[#2B1F4A] bg-[#160F29] px-3 py-2.5">
                  Añade canciones a esta lista para elegir una de sus portadas, o sube una imagen propia.
                </p>
              )
            )}

            {coverTab === 'upload' && (
              <div className="flex flex-col gap-2">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  onChange={handleFileChange}
                  className="hidden"
                />
                <button
                  type="button"
                  disabled={uploading}
                  onClick={() => fileInputRef.current?.click()}
                  className="flex items-center justify-center gap-2 w-full rounded-xl border border-dashed border-[#4E3885] bg-[#17102B] hover:bg-[#20163B] px-4 py-4 text-xs font-semibold text-[#E9D5FF] transition-colors disabled:opacity-60"
                >
                  <ImagePlus className="h-4 w-4 text-[#C084FC]" aria-hidden="true" />
                  <span>{uploading ? 'Procesando imagen…' : 'Elegir imagen desde tu dispositivo'}</span>
                </button>
                <p className="text-[11px] text-[#8F84B0]">
                  Se recorta a formato cuadrado y se guarda en este dispositivo.
                </p>
                {uploadError && (
                  <p className="text-xs text-[#F87171]" role="alert">
                    {uploadError}
                  </p>
                )}
              </div>
            )}

            {coverTab === 'url' && (
              <div className="flex flex-col gap-2">
                <div className="flex items-center gap-2">
                  <input
                    type="url"
                    value={urlInput}
                    onChange={(e) => {
                      setUrlInput(e.target.value);
                      if (urlError) setUrlError('');
                    }}
                    placeholder="https://ejemplo.com/portada.jpg"
                    className="flex-1 min-w-0 rounded-xl border border-[#352759] bg-[#0B0714] px-3 py-2 text-xs text-[#F5F3FF] placeholder:text-[#7D709E] focus:border-[#A855F7] focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={handleApplyUrl}
                    className="px-3 py-2 rounded-xl border border-[#4D3682] bg-[#1E1438] hover:bg-[#291B4D] text-xs font-semibold text-[#F5F3FF] shrink-0"
                  >
                    Aplicar
                  </button>
                </div>
                <p className="text-[11px] text-[#8F84B0]">
                  Las portadas por enlace o canción se sincronizan con tu cuenta.
                </p>
                {urlError && (
                  <p className="text-xs text-[#F87171]" role="alert">
                    {urlError}
                  </p>
                )}
              </div>
            )}
          </div>

          <div className="flex items-center justify-end gap-2.5 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2.5 rounded-xl border border-[#352759] bg-[#160F29] hover:bg-[#20163B] text-xs font-semibold text-[#DDD6FE] transition-colors"
            >
              Cancelar
            </button>
            <button
              type="submit"
              className="px-5 py-2.5 rounded-xl bg-[#9333EA] hover:bg-[#A855F7] text-xs font-semibold text-white shadow-lg shadow-[#9333EA]/25 transition-colors"
            >
              Guardar cambios
            </button>
          </div>
        </form>
      </div>
    </div>,
    document.body,
  );
}
