/*
 * SPDX-License-Identifier: GPL-3.0-or-later
 * Copyright (C) 2026 Colaboradores de MeloDix
 */

import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  Check,
  ClipboardPaste,
  ExternalLink,
  FileText,
  Heart,
  Link2,
  ListMusic,
  Loader2,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type { Playlist, Track } from '../types/music';
import { nativeReadClipboardText } from '../services/nativeMedia';
import {
  detectExternalPlaylistUrl,
  extractYouTubePlaylistId,
  parsePlaylistImportText,
  resolveImportEntries,
  type ParsedImportEntry,
} from '../utils/playlistImport';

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
  onImport?: (name: string, description: string, tracks: Track[]) => void;
}

export function NewPlaylistModal({ open, onClose, onCreate, onImport }: NewPlaylistModalProps) {
  const [mode, setMode] = useState<'create' | 'import'>('create');
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [error, setError] = useState('');

  // Import state
  const [importMethod, setImportMethod] = useState<'url' | 'text'>('url');
  const [urlInput, setUrlInput] = useState('');
  const [textInput, setTextInput] = useState('');
  const [importName, setImportName] = useState('');
  const [importLoading, setImportLoading] = useState(false);
  const [importProgress, setImportProgress] = useState<{ done: number; total: number } | null>(null);
  const [importTracks, setImportTracks] = useState<Track[]>([]);
  const [unmatchedEntries, setUnmatchedEntries] = useState<ParsedImportEntry[]>([]);
  const [importError, setImportError] = useState('');
  const abortRef = useRef<AbortController | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const urlInputRef = useRef<HTMLInputElement | null>(null);
  const textInputRef = useRef<HTMLTextAreaElement | null>(null);

  useModalEscape(open, () => {
    abortRef.current?.abort();
    onClose();
  });

  useEffect(() => {
    if (!open) {
      abortRef.current?.abort();
      abortRef.current = null;
      setImportLoading(false);
      setImportProgress(null);
      setImportError('');
      setError('');
    }
  }, [open]);

  if (!open) return null;

  const resetAll = () => {
    abortRef.current?.abort();
    abortRef.current = null;
    setName('');
    setDescription('');
    setError('');
    setUrlInput('');
    setTextInput('');
    setImportName('');
    setImportLoading(false);
    setImportProgress(null);
    setImportTracks([]);
    setUnmatchedEntries([]);
    setImportError('');
  };

  const handleClose = () => {
    abortRef.current?.abort();
    abortRef.current = null;
    setImportLoading(false);
    onClose();
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setError('Escribe un nombre para la lista de reproducción.');
      return;
    }
    onCreate(name, description);
    resetAll();
    onClose();
  };

  const handleAnalyzeUrl = async () => {
    const raw = urlInput.trim();
    const externalProvider = detectExternalPlaylistUrl(raw);
    const playlistId = extractYouTubePlaylistId(raw);
    if (!externalProvider && !playlistId) {
      setImportError(
        'Pega un enlace válido de playlist o álbum público de YouTube Music, Spotify o Apple Music.',
      );
      return;
    }
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setImportLoading(true);
    setImportError('');
    setImportProgress(null);
    setUnmatchedEntries([]);
    setImportTracks([]);

    try {
      if (externalProvider) {
        const res = await fetch(
          `/api/music/import-external-playlist?url=${encodeURIComponent(raw)}`,
          { signal: controller.signal },
        );
        const data = (await res.json()) as {
          provider?: 'spotify' | 'apple_music';
          title?: string;
          entries?: Array<{ title: string; artist: string; durationSec?: number }>;
          error?: string;
        };
        if (!res.ok || !Array.isArray(data.entries) || data.entries.length === 0) {
          setImportError(
            data.error ||
              'No se pudieron leer las canciones de ese enlace. Verifica que sea público o usa la pestaña Texto/archivo.',
          );
          return;
        }
        if (!importName.trim() && data.title) {
          setImportName(data.title);
        }
        const entries: ParsedImportEntry[] = data.entries.map((item, idx) => ({
          id: `ext-${idx}-${item.title.slice(0, 10).toLowerCase()}`,
          query: item.artist ? `${item.title} ${item.artist}` : item.title,
          titleHint: item.title,
          artistHint: item.artist,
        }));
        setImportProgress({ done: 0, total: entries.length });
        const { matched, unmatched } = await resolveImportEntries(
          entries,
          (done, total) => {
            if (!controller.signal.aborted) {
              setImportProgress({ done, total });
            }
          },
          controller.signal,
        );
        if (controller.signal.aborted) return;
        setImportTracks(matched);
        setUnmatchedEntries(unmatched);
        if (matched.length === 0) {
          setImportError('No encontramos coincidencias reproducibles para esas canciones.');
        }
        return;
      }

      const res = await fetch(`/api/music/import-playlist?id=${encodeURIComponent(playlistId!)}`, {
        signal: controller.signal,
      });
      const data = (await res.json()) as {
        title?: string;
        tracks?: Track[];
        error?: string;
      };
      if (!res.ok || !Array.isArray(data.tracks) || data.tracks.length === 0) {
        setImportError(
          data.error ||
            'No se pudieron cargar canciones de ese enlace. Verifica que sea pública o pega las canciones en texto.',
        );
        return;
      }
      setImportTracks(data.tracks);
      if (!importName.trim() && data.title) {
        setImportName(data.title);
      }
    } catch {
      if (!controller.signal.aborted) {
        setImportError('No se pudo conectar para leer el enlace. Prueba pegando las canciones en texto.');
      }
    } finally {
      if (!controller.signal.aborted) {
        setImportLoading(false);
        setImportProgress(null);
      }
    }
  };

  const handleAnalyzeText = async (overrideText?: string, fileName = '') => {
    const source = overrideText ?? textInput;
    const { entries, suggestedName } = parsePlaylistImportText(source, fileName);
    if (entries.length === 0) {
      setImportError(
        'No se detectaron canciones. Escribe una por línea (ej. "Canción - Artista") o sube un archivo .txt, .csv, .m3u o .json.',
      );
      return;
    }
    if (!importName.trim() && suggestedName) {
      setImportName(suggestedName);
    }

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setImportLoading(true);
    setImportError('');
    setImportTracks([]);
    setUnmatchedEntries([]);
    setImportProgress({ done: 0, total: entries.length });

    try {
      const { matched, unmatched } = await resolveImportEntries(
        entries,
        (done, total) => {
          if (!controller.signal.aborted) {
            setImportProgress({ done, total });
          }
        },
        controller.signal,
      );
      if (controller.signal.aborted) return;
      setImportTracks(matched);
      setUnmatchedEntries(unmatched);
      if (matched.length === 0) {
        setImportError('No encontramos coincidencias reproducibles para esas canciones.');
      }
    } catch {
      if (!controller.signal.aborted) {
        setImportError('Hubo un problema al buscar las canciones. Inténtalo de nuevo.');
      }
    } finally {
      if (!controller.signal.aborted) {
        setImportLoading(false);
        setImportProgress(null);
      }
    }
  };

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) {
      setImportError('El archivo es demasiado grande (máximo 2 MB).');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const content = typeof reader.result === 'string' ? reader.result : '';
      setImportMethod('text');
      setTextInput(content.slice(0, 60000));
      void handleAnalyzeText(content, file.name);
    };
    reader.onerror = () => {
      setImportError('No se pudo leer el archivo seleccionado.');
    };
    reader.readAsText(file);
  };

  const handlePasteFromClipboard = async (target: 'url' | 'text') => {
    const targetEl = target === 'url' ? urlInputRef.current : textInputRef.current;
    const focusTarget = () => {
      targetEl?.focus();
    };
    const applyPastedText = (rawText: string) => {
      setImportError('');
      if (target === 'url') {
        setUrlInput(rawText.trim());
      } else {
        setTextInput((prev) => (prev.trim() ? `${prev.replace(/\s+$/, '')}\n${rawText}` : rawText));
      }
    };

    // 1. Native Android ClipboardManager bridge (bypasses WebView permission limits in APK)
    const nativeText = await nativeReadClipboardText();
    if (nativeText !== null) {
      if (!nativeText.trim()) {
        focusTarget();
        setImportError('El portapapeles está vacío.');
        return;
      }
      applyPastedText(nativeText);
      return;
    }

    // 2. Standard Web Clipboard API
    try {
      if (navigator.clipboard?.readText) {
        const clipText = await navigator.clipboard.readText();
        if (!clipText.trim()) {
          focusTarget();
          setImportError('El portapapeles está vacío.');
          return;
        }
        applyPastedText(clipText);
        return;
      }
    } catch {
      // Fall through to execCommand fallback below
    }

    // 3. Legacy execCommand('paste') fallback (works in some WebViews / Electron)
    try {
      focusTarget();
      if (typeof document.execCommand === 'function' && document.execCommand('paste')) {
        setImportError('');
        return;
      }
    } catch {
      // Fall through to manual hint below
    }

    focusTarget();
    setImportError(
      'No se pudo leer el portapapeles automáticamente. Mantén pulsado el cuadro o usa Ctrl+V.',
    );
  };

  const handleConfirmImport = () => {
    if (importTracks.length === 0) return;
    const finalName = importName.trim() || 'Lista importada';
    const detectedProvider = detectExternalPlaylistUrl(urlInput);
    const finalDesc =
      importMethod === 'url' && urlInput.trim()
        ? detectedProvider === 'spotify'
          ? 'Importada desde enlace de Spotify'
          : detectedProvider === 'apple_music'
            ? 'Importada desde enlace de Apple Music'
            : 'Importada desde enlace de YouTube / YouTube Music'
        : `Lista importada (${importTracks.length} ${importTracks.length === 1 ? 'canción' : 'canciones'})`;
    if (onImport) {
      onImport(finalName, finalDesc, importTracks);
    }
    resetAll();
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-[2px]">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="new-playlist-title"
        className="w-full max-w-lg max-h-[90dvh] overflow-y-auto rounded-xl border border-[#3B2E60] bg-[#130F21] p-5 sm:p-6 flex flex-col gap-4 shadow-[0_24px_64px_rgba(0,0,0,0.72)]"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <h2 id="new-playlist-title" className="sr-only">
              {mode === 'create' ? 'Crear nueva lista de reproducción' : 'Importar lista de reproducción'}
            </h2>
            <div className="inline-flex rounded-lg border border-[#322952] bg-[#0A0812] p-0.5">
              <button
                type="button"
                onClick={() => {
                  setMode('create');
                  setImportError('');
                }}
                className={`px-3 py-1.5 rounded-md text-xs sm:text-sm font-semibold transition-colors ${
                  mode === 'create'
                    ? 'bg-[#9333EA] text-white'
                    : 'text-[#BDB3DA] hover:text-[#F5F3FF]'
                }`}
              >
                Crear nueva lista
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('import');
                  setError('');
                }}
                className={`px-3 py-1.5 rounded-md text-xs sm:text-sm font-semibold transition-colors ${
                  mode === 'import'
                    ? 'bg-[#9333EA] text-white'
                    : 'text-[#BDB3DA] hover:text-[#F5F3FF]'
                }`}
              >
                Importar lista
              </button>
            </div>
          </div>

          <button
            type="button"
            onClick={handleClose}
            aria-label="Cerrar diálogo"
            className="p-1.5 rounded-md text-[#A79EC4] hover:text-[#F5F3FF] hover:bg-[#1D1733] shrink-0"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {mode === 'create' ? (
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
                onClick={handleClose}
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
        ) : (
          <div className="flex flex-col gap-4">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setImportMethod('url');
                  setImportError('');
                }}
                className={`flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg border text-xs font-medium transition-colors ${
                  importMethod === 'url'
                    ? 'border-[#A855F7] bg-[#241842] text-[#F5F3FF]'
                    : 'border-[#2E254B] bg-[#0E0A19] text-[#B8AED6] hover:text-[#F5F3FF]'
                }`}
              >
                <Link2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Enlace (YT / Spotify / Apple)</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setImportMethod('text');
                  setImportError('');
                }}
                className={`flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg border text-xs font-medium transition-colors ${
                  importMethod === 'text'
                    ? 'border-[#A855F7] bg-[#241842] text-[#F5F3FF]'
                    : 'border-[#2E254B] bg-[#0E0A19] text-[#B8AED6] hover:text-[#F5F3FF]'
                }`}
              >
                <FileText className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Texto o archivo</span>
              </button>
            </div>

            {importMethod === 'url' ? (
              <div className="flex flex-col gap-2">
                <div className="flex items-center justify-between gap-2">
                  <label htmlFor="import-url-input" className="text-xs font-medium text-[#DDD6FE]">
                    Enlace de YouTube Music, Spotify o Apple Music
                  </label>
                  <button
                    type="button"
                    onClick={() => void handlePasteFromClipboard('url')}
                    disabled={importLoading}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border border-[#3A2E5E] bg-[#1A132F] hover:bg-[#241A42] disabled:opacity-50 text-[11px] font-medium text-[#E9D5FF] transition-colors shrink-0"
                  >
                    <ClipboardPaste className="h-3 w-3" aria-hidden="true" />
                    <span>Pegar</span>
                  </button>
                </div>
                <div className="flex gap-2">
                  <input
                    ref={urlInputRef}
                    id="import-url-input"
                    type="text"
                    inputMode="url"
                    autoComplete="off"
                    autoCorrect="off"
                    autoCapitalize="off"
                    spellCheck={false}
                    value={urlInput}
                    onChange={(e) => {
                      setUrlInput(e.target.value);
                      if (importError) setImportError('');
                    }}
                    onPaste={() => {
                      if (importError) setImportError('');
                    }}
                    placeholder="https://open.spotify.com/playlist/... o music.apple.com/..."
                    className="flex-1 min-w-0 select-text rounded-lg border border-[#322952] bg-[#0A0812] px-3 py-2.5 text-sm text-[#F5F3FF] placeholder:text-[#7D709E] focus:border-[#A855F7] focus:outline-none"
                  />
                  <button
                    type="button"
                    disabled={importLoading || !urlInput.trim()}
                    onClick={() => void handleAnalyzeUrl()}
                    className="px-3.5 py-2.5 rounded-lg bg-[#9333EA] hover:bg-[#7E22CE] disabled:opacity-50 text-xs font-semibold text-white transition-colors shrink-0 inline-flex items-center gap-1.5"
                  >
                    {importLoading ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                    ) : null}
                    <span>Leer</span>
                  </button>
                </div>
                <p className="text-[11px] text-[#9E93BC]">
                  Acepta playlists y álbumes públicos de YouTube Music, Spotify y Apple Music (hasta 100 canciones).
                </p>
              </div>
            ) : (
              <div className="flex flex-col gap-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label htmlFor="import-text-input" className="text-xs font-medium text-[#DDD6FE]">
                    Pega una canción por línea
                  </label>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => void handlePasteFromClipboard('text')}
                      disabled={importLoading}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border border-[#3A2E5E] bg-[#1A132F] hover:bg-[#241A42] disabled:opacity-50 text-[11px] font-medium text-[#E9D5FF] transition-colors"
                    >
                      <ClipboardPaste className="h-3 w-3" aria-hidden="true" />
                      <span>Pegar</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      disabled={importLoading}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border border-[#3A2E5E] bg-[#1A132F] hover:bg-[#241A42] disabled:opacity-50 text-[11px] font-medium text-[#E9D5FF] transition-colors"
                    >
                      <Upload className="h-3 w-3" aria-hidden="true" />
                      <span>Subir archivo</span>
                    </button>
                  </div>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".txt,.csv,.m3u,.m3u8,.json"
                    onChange={handleFileChange}
                    className="hidden"
                  />
                </div>
                <textarea
                  ref={textInputRef}
                  id="import-text-input"
                  rows={4}
                  autoComplete="off"
                  autoCorrect="off"
                  spellCheck={false}
                  value={textInput}
                  onChange={(e) => {
                    setTextInput(e.target.value);
                    if (importError) setImportError('');
                  }}
                  onPaste={() => {
                    if (importError) setImportError('');
                  }}
                  placeholder={'Ej.\nBANE - Lucho RK\nLuna - Feid\nDebí Tirar Más Fotos - Bad Bunny'}
                  className="w-full select-text rounded-lg border border-[#322952] bg-[#0A0812] px-3 py-2 text-xs text-[#F5F3FF] placeholder:text-[#7D709E] focus:border-[#A855F7] focus:outline-none resize-y"
                />
                <div className="flex items-center justify-between gap-2">
                  <p className="text-[11px] text-[#9E93BC]">
                    Acepta .txt, .csv, .m3u y .json (ej. listas de otras apps).
                  </p>
                  <button
                    type="button"
                    disabled={importLoading || !textInput.trim()}
                    onClick={() => void handleAnalyzeText()}
                    className="px-3.5 py-2 rounded-lg bg-[#9333EA] hover:bg-[#7E22CE] disabled:opacity-50 text-xs font-semibold text-white transition-colors shrink-0 inline-flex items-center gap-1.5"
                  >
                    {importLoading ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                    ) : null}
                    <span>Buscar canciones</span>
                  </button>
                </div>
              </div>
            )}

            {importProgress && (
              <div className="flex flex-col gap-1.5 rounded-lg border border-[#302652] bg-[#0C0916] px-3 py-2.5">
                <div className="flex items-center justify-between text-xs text-[#DDD6FE]">
                  <span>Buscando coincidencias…</span>
                  <span className="font-mono tabular-nums text-[#C084FC]">
                    {importProgress.done} / {importProgress.total}
                  </span>
                </div>
                <div className="h-1.5 w-full rounded-full bg-[#241B3E] overflow-hidden">
                  <div
                    className="h-full bg-gradient-to-r from-[#9333EA] to-[#38BDF8] transition-all"
                    style={{
                      width: `${Math.round((importProgress.done / Math.max(1, importProgress.total)) * 100)}%`,
                    }}
                  />
                </div>
              </div>
            )}

            {importError && (
              <p className="text-xs text-[#F87171]" role="alert">
                {importError}
              </p>
            )}

            {importTracks.length > 0 && (
              <div className="flex flex-col gap-2.5">
                <div className="flex flex-col gap-1">
                  <label htmlFor="import-playlist-name" className="text-xs font-medium text-[#DDD6FE]">
                    Nombre de la nueva lista
                  </label>
                  <input
                    id="import-playlist-name"
                    type="text"
                    value={importName}
                    onChange={(e) => setImportName(e.target.value)}
                    placeholder="Ej. Mi lista importada"
                    className="w-full rounded-lg border border-[#322952] bg-[#0A0812] px-3 py-2 text-sm text-[#F5F3FF] placeholder:text-[#7D709E] focus:border-[#A855F7] focus:outline-none"
                  />
                </div>

                <div className="flex items-center justify-between text-xs">
                  <span className="text-[#C4B5FD] font-medium">
                    {importTracks.length}{' '}
                    {importTracks.length === 1 ? 'canción lista' : 'canciones listas'}
                  </span>
                  {unmatchedEntries.length > 0 && (
                    <span className="text-[#FBBF24]">
                      {unmatchedEntries.length} sin coincidencia
                    </span>
                  )}
                </div>

                <div className="max-h-44 overflow-y-auto rounded-lg border border-[#2C224B] bg-[#0B0815] divide-y divide-[#1F1736]">
                  {importTracks.map((tr) => (
                    <div
                      key={tr.id}
                      className="flex items-center gap-2.5 px-2.5 py-2 text-left"
                    >
                      {tr.coverUrl ? (
                        <img
                          src={tr.coverUrl}
                          alt=""
                          className="h-8 w-8 rounded object-cover shrink-0 bg-[#1B1431]"
                        />
                      ) : (
                        <div className="h-8 w-8 rounded bg-[#1B1431] flex items-center justify-center shrink-0">
                          <ListMusic className="h-3.5 w-3.5 text-[#A855F7]" aria-hidden="true" />
                        </div>
                      )}
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-medium text-[#F5F3FF] truncate">{tr.title}</p>
                        <p className="text-[11px] text-[#A79EC4] truncate">{tr.artist}</p>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          setImportTracks((prev) => prev.filter((item) => item.id !== tr.id))
                        }
                        aria-label={`Quitar ${tr.title}`}
                        className="p-1 rounded text-[#9E93BC] hover:text-[#F87171] hover:bg-[#1E1636]"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="flex items-center justify-end gap-3 pt-1">
              <button
                type="button"
                onClick={handleClose}
                className="px-4 py-2 rounded-lg border border-[#322952] text-sm font-medium text-[#DDD6FE] hover:bg-[#1D1733] transition-colors"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={importLoading || importTracks.length === 0}
                onClick={handleConfirmImport}
                className="px-4 py-2 rounded-lg bg-[#9333EA] hover:bg-[#7E22CE] disabled:opacity-45 text-sm font-semibold text-white transition-colors"
              >
                {importTracks.length > 0
                  ? `Crear lista (${importTracks.length})`
                  : 'Crear lista'}
              </button>
            </div>
          </div>
        )}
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
