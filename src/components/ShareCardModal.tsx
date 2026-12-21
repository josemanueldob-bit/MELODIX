/*
 * SPDX-License-Identifier: GPL-3.0-or-later
 * Copyright (C) 2026 Colaboradores de MeloDix
 */

import { useEffect, useState } from 'react';
import { Check, Download, Link2, Loader2, MessageCircle, Share2, X } from 'lucide-react';
import type { Track } from '../types/music';
import type { WrappedSummary } from '../utils/wrappedStats';
import {
  buildTrackShareUrl,
  buildTrackWhatsAppText,
  copyTextToClipboard,
  openWhatsAppShare,
} from '../utils/shareLinks';
import {
  generateShareCardBlob,
  shareOrDownloadCard,
  triggerBlobDownload,
  type ShareCardFormat,
  type ShareCardKind,
} from '../utils/shareCards';

interface ShareCardModalProps {
  open: boolean;
  initialKind?: ShareCardKind;
  userName?: string | null;
  track?: Track | null;
  summary?: WrappedSummary | null;
  onClose: () => void;
}

export function ShareCardModal({
  open,
  initialKind = 'wrapped',
  userName,
  track,
  summary,
  onClose,
}: ShareCardModalProps) {
  const availableKinds: Array<{ id: ShareCardKind; label: string }> = [];
  if (summary) availableKinds.push({ id: 'wrapped', label: 'Resumen' });
  if (summary?.topArtists?.[0]) availableKinds.push({ id: 'artist', label: 'Artista #1' });
  if (track) availableKinds.push({ id: 'track', label: 'Canción' });

  const resolvedInitial = availableKinds.some((k) => k.id === initialKind)
    ? initialKind
    : availableKinds[0]?.id ?? 'track';

  const [kind, setKind] = useState<ShareCardKind>(resolvedInitial);
  const [format, setFormat] = useState<ShareCardFormat>('story');
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [blob, setBlob] = useState<Blob | null>(null);
  const [generating, setGenerating] = useState(false);
  const [status, setStatus] = useState<string>('');

  useEffect(() => {
    if (open) {
      setKind(resolvedInitial);
      setStatus('');
    }
  }, [open, resolvedInitial]);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    let createdUrl: string | null = null;
    setGenerating(true);
    setStatus('');

    void generateShareCardBlob({
      kind,
      format,
      userName,
      track,
      summary,
    })
      .then((nextBlob) => {
        if (cancelled) return;
        setBlob(nextBlob);
        if (nextBlob) {
          createdUrl = URL.createObjectURL(nextBlob);
          setPreviewUrl(createdUrl);
        } else {
          setPreviewUrl(null);
        }
      })
      .finally(() => {
        if (!cancelled) setGenerating(false);
      });

    return () => {
      cancelled = true;
      if (createdUrl) URL.revokeObjectURL(createdUrl);
    };
  }, [open, kind, format, userName, track, summary]);

  if (!open || availableKinds.length === 0) return null;

  const year = summary?.year ?? new Date().getFullYear();
  const filename =
    kind === 'track' && track
      ? `MeloDix-${track.title.replace(/[^a-zA-Z0-9_-]+/g, '-').slice(0, 32)}-${format}.png`
      : kind === 'artist'
        ? `MeloDix-Artista-Top-${year}-${format}.png`
        : `MeloDix-Wrapped-${year}-${format}.png`;

  const shareTitle =
    kind === 'track' && track
      ? `${track.title} — ${track.artist} en MeloDix`
      : kind === 'artist' && summary?.topArtists?.[0]
        ? `Mi artista #1: ${summary.topArtists[0].name}`
        : `Mi MeloDix Wrapped ${year}`;

  const handleShare = async () => {
    if (!blob) return;
    const outcome = await shareOrDownloadCard(blob, filename, shareTitle, shareTitle);
    setStatus(outcome === 'shared' ? '¡Listo para compartir!' : 'Imagen guardada en Descargas');
  };

  const handleDownload = () => {
    if (!blob) return;
    triggerBlobDownload(blob, filename);
    setStatus('Imagen guardada en Descargas');
  };

  return (
    <div
      className="fixed inset-0 z-[92] flex items-end sm:items-center justify-center bg-black/80 p-0 sm:p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="share-card-title"
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-md max-h-[92dvh] overflow-y-auto rounded-t-3xl sm:rounded-2xl border border-[#432F73] bg-gradient-to-b from-[#170F2C] to-[#090612] p-5 pb-[calc(1.25rem+var(--safe-bottom))] sm:pb-5 flex flex-col gap-4 shadow-2xl shadow-black/85"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-3">
          <div>
            <h2 id="share-card-title" className="font-display text-base font-bold text-white">
              Compartir tarjeta
            </h2>
            <p className="text-[11px] text-[#A79EC4]">
              Lista para historias de Instagram, WhatsApp o guardar en PNG
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar compartir tarjeta"
            className="p-1.5 rounded-full text-[#A79EC4] hover:text-white hover:bg-white/10 transition-colors"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {/* Kind & Format toggles */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          {availableKinds.length > 1 && (
            <div className="flex items-center gap-1 rounded-xl bg-white/[0.04] p-1 border border-white/10">
              {availableKinds.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setKind(opt.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                    kind === opt.id
                      ? 'bg-[#7E22CE] text-white'
                      : 'text-[#C7BDE4] hover:text-white'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          )}

          <div className="flex items-center gap-1 rounded-xl bg-white/[0.04] p-1 border border-white/10 ml-auto">
            <button
              type="button"
              onClick={() => setFormat('story')}
              className={`px-2.5 py-1.5 rounded-lg text-[11px] font-semibold transition-colors ${
                format === 'story' ? 'bg-white/18 text-white' : 'text-[#A79EC4] hover:text-white'
              }`}
            >
              Historia 9:16
            </button>
            <button
              type="button"
              onClick={() => setFormat('post')}
              className={`px-2.5 py-1.5 rounded-lg text-[11px] font-semibold transition-colors ${
                format === 'post' ? 'bg-white/18 text-white' : 'text-[#A79EC4] hover:text-white'
              }`}
            >
              Post 4:5
            </button>
          </div>
        </div>

        {/* Live Preview */}
        <div className="flex items-center justify-center rounded-2xl border border-white/10 bg-black/35 p-3 min-h-[260px]">
          {generating ? (
            <div className="flex flex-col items-center gap-2 text-[#C7BDE4] text-xs">
              <Loader2 className="h-6 w-6 animate-spin text-[#C084FC]" aria-hidden="true" />
              <span>Generando tarjeta...</span>
            </div>
          ) : previewUrl ? (
            <img
              src={previewUrl}
              alt="Vista previa de tarjeta para compartir"
              className={`rounded-xl shadow-2xl shadow-black/70 object-contain ${
                format === 'story' ? 'max-h-[46dvh]' : 'max-h-[42dvh]'
              }`}
            />
          ) : (
            <p className="text-xs text-[#A79EC4]">No se pudo generar la vista previa.</p>
          )}
        </div>

        {status && (
          <p className="flex items-center justify-center gap-1.5 text-xs font-medium text-emerald-300">
            <Check className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{status}</span>
          </p>
        )}

        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={!blob || generating}
            onClick={() => void handleShare()}
            className="flex-1 py-2.5 px-4 rounded-xl bg-[#9333EA] hover:bg-[#A855F7] disabled:opacity-50 text-white text-sm font-semibold transition-colors flex items-center justify-center gap-2"
          >
            <Share2 className="h-4 w-4" aria-hidden="true" />
            <span>Compartir</span>
          </button>
          <button
            type="button"
            disabled={!blob || generating}
            onClick={handleDownload}
            className="py-2.5 px-4 rounded-xl border border-[#463178] bg-[#1E1336] hover:bg-[#2A1B4D] disabled:opacity-50 text-[#E9D5FF] text-xs font-semibold transition-colors flex items-center justify-center gap-1.5"
          >
            <Download className="h-3.5 w-3.5 text-[#C084FC]" aria-hidden="true" />
            <span>Guardar</span>
          </button>
        </div>

        {kind === 'track' && track && (
          <div className="flex items-center gap-2 pt-1 border-t border-white/10">
            <button
              type="button"
              onClick={() => {
                openWhatsAppShare(buildTrackWhatsAppText(track));
                setStatus('Abriendo WhatsApp con enlace directo...');
              }}
              className="flex-1 py-2 px-3 rounded-xl border border-emerald-500/35 bg-emerald-500/15 hover:bg-emerald-500/25 text-xs font-semibold text-emerald-200 transition-colors flex items-center justify-center gap-1.5 whitespace-nowrap"
            >
              <MessageCircle className="h-3.5 w-3.5 text-emerald-300" aria-hidden="true" />
              <span>Enviar por WhatsApp</span>
            </button>
            <button
              type="button"
              onClick={() => {
                void copyTextToClipboard(buildTrackShareUrl(track)).then((ok) => {
                  setStatus(ok ? 'Enlace de la canción copiado' : 'No se pudo copiar el enlace');
                });
              }}
              className="py-2 px-3 rounded-xl border border-white/15 bg-white/[0.05] hover:bg-white/10 text-xs font-semibold text-[#E9D5FF] transition-colors flex items-center justify-center gap-1.5 whitespace-nowrap"
            >
              <Link2 className="h-3.5 w-3.5 text-[#C084FC]" aria-hidden="true" />
              <span>Copiar enlace</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
