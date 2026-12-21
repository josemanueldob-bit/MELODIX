/*
 * SPDX-License-Identifier: GPL-3.0-or-later
 * Copyright (C) 2026 Colaboradores de MeloDix
 */

import { BookmarkPlus, Check, Loader2, MessageCircle, Play, UserPlus, Users, X } from 'lucide-react';
import type { Track } from '../types/music';
import type { SharedPlaylistPayload } from '../utils/shareLinks';

export interface FriendInviteBannerState {
  code: string;
  fromName?: string | null;
  status: 'needs_auth' | 'adding' | 'sent' | 'accepted_mutual' | 'already_friends' | 'already_pending' | 'error';
  message?: string;
}

interface SharedLinkBannerProps {
  friendInvite: FriendInviteBannerState | null;
  sharedTrack: Track | null;
  sharedPlaylist: SharedPlaylistPayload | null;
  onSignInForFriend: () => void;
  onOpenTogether: () => void;
  onDismissFriend: () => void;
  onPlaySharedTrack: (track: Track) => void;
  onShareTrackWhatsApp: (track: Track) => void;
  onDismissTrack: () => void;
  onPlaySharedPlaylist: (payload: SharedPlaylistPayload) => void;
  onSaveSharedPlaylist: (payload: SharedPlaylistPayload) => void;
  onDismissPlaylist: () => void;
}

export function SharedLinkBanner({
  friendInvite,
  sharedTrack,
  sharedPlaylist,
  onSignInForFriend,
  onOpenTogether,
  onDismissFriend,
  onPlaySharedTrack,
  onShareTrackWhatsApp,
  onDismissTrack,
  onPlaySharedPlaylist,
  onSaveSharedPlaylist,
  onDismissPlaylist,
}: SharedLinkBannerProps) {
  if (!friendInvite && !sharedTrack && !sharedPlaylist) return null;

  return (
    <div className="fixed inset-x-3 top-[max(0.75rem,var(--safe-top))] sm:inset-x-auto sm:left-1/2 sm:-translate-x-1/2 sm:w-full sm:max-w-lg z-[95] flex flex-col gap-2.5 pointer-events-none">
      {friendInvite && (
        <div
          role="dialog"
          aria-label="Invitación de amistad de MeloDix"
          className="pointer-events-auto rounded-2xl border border-emerald-500/40 bg-[#101322]/96 backdrop-blur-md p-4 shadow-2xl shadow-black/75 flex flex-col gap-3"
        >
          <div className="flex items-start gap-3">
            <div className="h-10 w-10 rounded-xl bg-emerald-500/20 border border-emerald-400/35 flex items-center justify-center shrink-0 text-emerald-300">
              {friendInvite.status === 'adding' ? (
                <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />
              ) : friendInvite.status === 'accepted_mutual' || friendInvite.status === 'already_friends' ? (
                <Check className="h-5 w-5" aria-hidden="true" />
              ) : (
                <UserPlus className="h-5 w-5" aria-hidden="true" />
              )}
            </div>
            <div className="flex-1 min-w-0">
              <p className="font-display text-sm font-bold text-white leading-snug">
                {friendInvite.status === 'needs_auth'
                  ? `${friendInvite.fromName || 'Un amigo'} te invitó a MeloDix`
                  : friendInvite.status === 'adding'
                    ? 'Añadiendo amigo...'
                    : friendInvite.status === 'accepted_mutual' || friendInvite.status === 'already_friends'
                      ? '¡Ya sois amigos!'
                      : friendInvite.status === 'sent' || friendInvite.status === 'already_pending'
                        ? 'Solicitud enviada'
                        : 'No se pudo completar la invitación'}
              </p>
              <p className="text-xs text-[#C7BDE4] mt-0.5 leading-relaxed">
                {friendInvite.message ||
                  (friendInvite.status === 'needs_auth'
                    ? `Inicia sesión para añadir a ${friendInvite.fromName || friendInvite.code} automáticamente y escuchar música juntos.`
                    : friendInvite.status === 'adding'
                      ? `Conectando con el código ${friendInvite.code}...`
                      : `Código: ${friendInvite.code}`)}
              </p>
            </div>
            <button
              type="button"
              onClick={onDismissFriend}
              aria-label="Cerrar invitación"
              className="p-1.5 rounded-full text-[#A79EC4] hover:text-white hover:bg-white/10 transition-colors shrink-0"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2 justify-end">
            {friendInvite.status === 'needs_auth' ? (
              <button
                type="button"
                onClick={onSignInForFriend}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#16A34A] hover:bg-[#22C55E] text-xs font-semibold text-white transition-colors"
              >
                <UserPlus className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Iniciar sesión y añadir</span>
              </button>
            ) : friendInvite.status !== 'adding' ? (
              <button
                type="button"
                onClick={onOpenTogether}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#9333EA] hover:bg-[#A855F7] text-xs font-semibold text-white transition-colors"
              >
                <Users className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Ir a Together</span>
              </button>
            ) : null}
          </div>
        </div>
      )}

      {sharedTrack && (
        <div
          role="dialog"
          aria-label="Canción compartida en MeloDix"
          className="pointer-events-auto rounded-2xl border border-[#4D3480] bg-[#140D26]/96 backdrop-blur-md p-3.5 shadow-2xl shadow-black/75 flex items-center gap-3"
        >
          <img
            src={sharedTrack.coverUrl || '/pwa-512x512.png'}
            alt={sharedTrack.title}
            referrerPolicy="no-referrer"
            className="h-14 w-14 rounded-xl object-cover border border-white/15 shrink-0"
          />
          <div className="flex-1 min-w-0">
            <p className="text-[10px] font-mono uppercase tracking-wider text-[#C084FC]">
              Canción compartida
            </p>
            <p className="font-display text-sm font-bold text-white truncate">
              {sharedTrack.title}
            </p>
            <p className="text-xs text-[#B9AED8] truncate">{sharedTrack.artist}</p>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => onPlaySharedTrack(sharedTrack)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#9333EA] hover:bg-[#A855F7] text-xs font-semibold text-white transition-colors whitespace-nowrap"
            >
              <Play className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
              <span>Escuchar</span>
            </button>
            <button
              type="button"
              onClick={() => onShareTrackWhatsApp(sharedTrack)}
              aria-label="Reenviar por WhatsApp"
              className="p-2 rounded-xl border border-emerald-500/35 bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 transition-colors"
            >
              <MessageCircle className="h-4 w-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={onDismissTrack}
              aria-label="Cerrar canción compartida"
              className="p-1.5 rounded-full text-[#A79EC4] hover:text-white hover:bg-white/10 transition-colors"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>
      )}

      {sharedPlaylist && (
        <div
          role="dialog"
          aria-label="Playlist compartida en MeloDix"
          className="pointer-events-auto rounded-2xl border border-[#4D3480] bg-[#140D26]/96 backdrop-blur-md p-4 shadow-2xl shadow-black/75 flex flex-col gap-3"
        >
          <div className="flex items-start gap-3">
            <img
              src={sharedPlaylist.tracks[0]?.coverUrl || '/pwa-512x512.png'}
              alt={sharedPlaylist.name}
              referrerPolicy="no-referrer"
              className="h-14 w-14 rounded-xl object-cover border border-white/15 shrink-0"
            />
            <div className="flex-1 min-w-0">
              <p className="text-[10px] font-mono uppercase tracking-wider text-[#C084FC]">
                Playlist compartida · {sharedPlaylist.tracks.length}{' '}
                {sharedPlaylist.tracks.length === 1 ? 'canción' : 'canciones'}
              </p>
              <p className="font-display text-base font-bold text-white truncate">
                {sharedPlaylist.name}
              </p>
              <p className="text-xs text-[#A79EC4] truncate">
                {sharedPlaylist.tracks
                  .slice(0, 3)
                  .map((t) => t.title)
                  .join(' · ')}
              </p>
            </div>
            <button
              type="button"
              onClick={onDismissPlaylist}
              aria-label="Cerrar playlist compartida"
              className="p-1.5 rounded-full text-[#A79EC4] hover:text-white hover:bg-white/10 transition-colors shrink-0"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
          <div className="flex flex-wrap items-center gap-2 justify-end">
            <button
              type="button"
              onClick={() => onSaveSharedPlaylist(sharedPlaylist)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-white/15 bg-white/[0.06] hover:bg-white/12 text-xs font-semibold text-[#F5F3FF] transition-colors whitespace-nowrap"
            >
              <BookmarkPlus className="h-3.5 w-3.5 text-[#C084FC]" aria-hidden="true" />
              <span>Guardar lista</span>
            </button>
            <button
              type="button"
              onClick={() => onPlaySharedPlaylist(sharedPlaylist)}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#9333EA] hover:bg-[#A855F7] text-xs font-semibold text-white transition-colors whitespace-nowrap"
            >
              <Play className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
              <span>Reproducir ahora</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
