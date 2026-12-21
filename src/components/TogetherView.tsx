/*
 * SPDX-License-Identifier: GPL-3.0-or-later
 * Copyright (C) 2026 Colaboradores de MeloDix
 */

import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Bell,
  BookmarkCheck,
  BookmarkPlus,
  Check,
  Copy,
  Crown,
  Headphones,
  ListMusic,
  Link2,
  LogOut,
  MessageCircle,
  Pause,
  Play,
  Plus,
  Radio,
  Search,
  Settings2,
  Shield,
  SkipBack,
  SkipForward,
  Sparkles,
  Trash2,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import type { User } from 'firebase/auth';
import { usePlaybackTimeSec } from '../utils/playbackClock';
import type {
  FriendRequestRecord,
  FriendshipRecord,
  Playlist,
  RoomPlaybackPermission,
  RoomQueuePermission,
  SharedPlaylistMember,
  SharedPlaylistRecord,
  SharedPlaylistRole,
  SharedPlaylistTrack,
  TogetherInviteRecord,
  TogetherParticipant,
  TogetherQueueItem,
  TogetherReaction,
  TogetherRoomRecord,
  Track,
} from '../types/music';
import {
  ALLOWED_ROOM_REACTIONS,
  acceptFriendRequest,
  acceptTogetherInvite,
  addTrackToRoomQueue,
  addTrackToSharedPlaylist,
  approveRoomSuggestion,
  createSharedPlaylist,
  createTogetherRoom,
  declineFriendRequest,
  declineTogetherInvite,
  deleteSharedPlaylist,
  deleteTogetherRoom,
  getUserFriendCode,
  leaveTogetherRoom,
  lookupUserForFriend,
  removeFriendship,
  removeRoomQueueItem,
  removeSharedPlaylistMember,
  removeTrackFromSharedPlaylist,
  reorderSharedPlaylistTracks,
  saveSharedPlaylistToPersonalLibrary,
  sendFriendRequest,
  sendRoomReaction,
  sendTogetherInvite,
  subscribeFriendships,
  subscribeOutgoingFriendRequests,
  subscribeRoomLive,
  subscribeSharedPlaylistDetails,
  subscribeSharedPlaylists,
  subscribeTogetherRooms,
  updateRoomPermissions,
  updateRoomPlaybackState,
  updateRoomPresence,
  updateSharedPlaylistMemberRole,
  updateSharedPlaylistSettings,
} from '../services/togetherSync';
import { useVisibilityPause } from '../hooks/useVisibilityPause';
import { formatDuration } from '../utils/playerLogic';
import {
  buildFriendInviteUrl,
  buildFriendInviteWhatsAppText,
  copyTextToClipboard,
  openWhatsAppShare,
} from '../utils/shareLinks';

const FALLBACK_ART = '/pwa-512x512.png';

interface TogetherViewProps {
  user: User | null;
  allKnownTracks: Track[];
  personalPlaylists: Playlist[];
  favoriteIds: string[];
  currentTrack: Track | null;
  isPlaying: boolean;
  currentTimeSec?: number;
  activeSyncedRoomId: string | null;
  incomingInvites: TogetherInviteRecord[];
  incomingFriendRequests: FriendRequestRecord[];
  rulesMissingExternal?: boolean;
  initialTab?: 'listen' | 'playlists';
  initialRoomId?: string;
  initialPlaylistId?: string;
  onOpenAuth: () => void;
  onActivateSyncedRoom: (room: TogetherRoomRecord, queueTracks: Track[]) => void;
  onLeaveSyncedRoom: () => void;
  onSyncedTogglePlay: () => void;
  onSyncedSeek: (sec: number) => void;
  onSyncedStepTrack: (dir: 'next' | 'prev') => void;
  onSyncedSelectTrack: (track: Track) => void;
  onPlayLocalTrack: (track: Track, queue?: Track[]) => void;
  onApplySavedPlaylistLocal: (playlist: Playlist, newTracks: Track[], isUpdate: boolean) => void;
  onOpenArtist: (artistName: string, artistId?: string) => void;
}

function AvatarCircle({
  name,
  photoUrl,
  size = 'md',
}: {
  name: string;
  photoUrl?: string;
  size?: 'xs' | 'sm' | 'md' | 'lg';
}) {
  const [imgErr, setImgErr] = useState(false);
  const sizeClass =
    size === 'xs'
      ? 'h-5 w-5 text-[10px]'
      : size === 'sm'
        ? 'h-7 w-7 text-xs'
        : size === 'lg'
          ? 'h-11 w-11 text-sm'
          : 'h-9 w-9 text-xs';

  if (photoUrl && !imgErr) {
    return (
      <img
        src={photoUrl}
        alt={name}
        referrerPolicy="no-referrer"
        onError={() => setImgErr(true)}
        className={`${sizeClass} rounded-full object-cover border border-[#A855F7]/45 shrink-0 bg-[#1B1233]`}
      />
    );
  }

  return (
    <span
      className={`${sizeClass} rounded-full bg-gradient-to-br from-[#7E22CE] to-[#4C1D95] border border-[#C084FC]/40 text-white font-semibold flex items-center justify-center shrink-0`}
      aria-hidden="true"
    >
      {(name || 'M').trim().slice(0, 1).toUpperCase()}
    </span>
  );
}

export function TogetherView({
  user,
  allKnownTracks,
  personalPlaylists,
  favoriteIds,
  currentTrack,
  isPlaying,
  currentTimeSec: currentTimeSecProp,
  activeSyncedRoomId,
  incomingInvites,
  incomingFriendRequests,
  rulesMissingExternal = false,
  initialTab,
  initialRoomId,
  initialPlaylistId,
  onOpenAuth,
  onActivateSyncedRoom,
  onLeaveSyncedRoom,
  onSyncedTogglePlay,
  onSyncedSeek,
  onSyncedStepTrack,
  onSyncedSelectTrack,
  onPlayLocalTrack,
  onApplySavedPlaylistLocal,
  onOpenArtist,
}: TogetherViewProps) {
  const liveClockSec = usePlaybackTimeSec('whole', currentTimeSecProp === undefined);
  const currentTimeSec = currentTimeSecProp ?? liveClockSec;
  const [activeTab, setActiveTab] = useState<'listen' | 'playlists'>(initialTab ?? 'listen');
  const [friendsDrawerOpen, setFriendsDrawerOpen] = useState(false);
  const [myFriendCode, setMyFriendCode] = useState('');
  const [copiedCode, setCopiedCode] = useState(false);

  // Social state
  const [friendships, setFriendships] = useState<FriendshipRecord[]>([]);
  const incomingFriendReqs = incomingFriendRequests;
  const [outgoingFriendReqs, setOutgoingFriendReqs] = useState<FriendRequestRecord[]>([]);
  const [friendQuery, setFriendQuery] = useState('');
  const [friendSearchBusy, setFriendSearchBusy] = useState(false);
  const [friendFeedback, setFriendFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Rooms state
  const [rooms, setRooms] = useState<TogetherRoomRecord[]>([]);
  const [selectedRoomId, setSelectedRoomId] = useState<string | null>(initialRoomId ?? null);
  const [liveRoom, setLiveRoom] = useState<TogetherRoomRecord | null>(null);
  const [roomParticipants, setRoomParticipants] = useState<TogetherParticipant[]>([]);
  const [roomQueue, setRoomQueue] = useState<TogetherQueueItem[]>([]);
  const [roomReactions, setRoomReactions] = useState<TogetherReaction[]>([]);
  const [createRoomOpen, setCreateRoomOpen] = useState(false);
  const [newRoomName, setNewRoomName] = useState('');
  const [newRoomPlaybackPerm, setNewRoomPlaybackPerm] = useState<RoomPlaybackPermission>('host_only');
  const [newRoomQueuePerm, setNewRoomQueuePerm] = useState<RoomQueuePermission>('everyone');
  const [newRoomSourcePlId, setNewRoomSourcePlId] = useState<string>('');
  const [creatingRoom, setCreatingRoom] = useState(false);
  const [roomSettingsOpen, setRoomSettingsOpen] = useState(false);

  // Shared Playlists state
  const [sharedPlaylists, setSharedPlaylists] = useState<SharedPlaylistRecord[]>([]);
  const [selectedPlaylistId, setSelectedPlaylistId] = useState<string | null>(initialPlaylistId ?? null);
  const [playlistMembers, setPlaylistMembers] = useState<SharedPlaylistMember[]>([]);
  const [playlistTracks, setPlaylistTracks] = useState<SharedPlaylistTrack[]>([]);
  const [createPlaylistOpen, setCreatePlaylistOpen] = useState(false);
  const [newPlName, setNewPlName] = useState('');
  const [newPlDesc, setNewPlDesc] = useState('');
  const [newPlAllowReorder, setNewPlAllowReorder] = useState(true);
  const [newPlAllowDelete, setNewPlAllowDelete] = useState(false);
  const [newPlAllowInvite, setNewPlAllowInvite] = useState(true);
  const [newPlSeedPersonalId, setNewPlSeedPersonalId] = useState('');
  const [creatingPlaylist, setCreatingPlaylist] = useState(false);
  const [playlistSettingsOpen, setPlaylistSettingsOpen] = useState(false);

  // Track picker search (used inside room & playlist)
  const [trackSearchQuery, setTrackSearchQuery] = useState('');
  const [trackSearchResults, setTrackSearchResults] = useState<Track[]>([]);
  const [searchingTracks, setSearchingTracks] = useState(false);

  // Invite friend modal
  const [inviteModalTarget, setInviteModalTarget] = useState<{
    kind: 'room' | 'playlist';
    id: string;
    title: string;
    existingUids: string[];
  } | null>(null);
  const [inviteRole, setInviteRole] = useState<'editor' | 'viewer'>('editor');
  const [inviteStatusMap, setInviteStatusMap] = useState<Record<string, string>>({});

  // Toast notice
  const [toast, setToast] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [rulesPermissionMissing, setRulesPermissionMissing] = useState(false);
  const toastTimerRef = useRef<number | null>(null);

  const showToast = (text: string, type: 'ok' | 'err' = 'ok') => {
    setToast({ type, text });
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 3200);
  };

  useEffect(() => {
    if (initialTab) setActiveTab(initialTab);
  }, [initialTab]);

  useEffect(() => {
    if (initialRoomId) {
      setSelectedRoomId(initialRoomId);
      setActiveTab('listen');
    }
  }, [initialRoomId]);

  useEffect(() => {
    if (initialPlaylistId) {
      setSelectedPlaylistId(initialPlaylistId);
      setActiveTab('playlists');
    }
  }, [initialPlaylistId]);

  const isBgPaused = useVisibilityPause(90_000);

  // Compute user's friend code & subscribe to social collections (paused after 90s in background)
  useEffect(() => {
    if (!user) {
      setFriendships([]);
      setOutgoingFriendReqs([]);
      setSharedPlaylists([]);
      setRooms([]);
      return;
    }
    if (isBgPaused) return;

    let cancelled = false;
    void getUserFriendCode(user.uid).then((code) => {
      if (!cancelled) setMyFriendCode(code);
    });

    setRulesPermissionMissing(false);
    const onPermError = (err: Error) => {
      if (err.message.toLowerCase().includes('permission')) {
        setRulesPermissionMissing(true);
      }
    };

    const unsubFriends = subscribeFriendships(user.uid, setFriendships, onPermError);
    const unsubOutReqs = subscribeOutgoingFriendRequests(user.uid, setOutgoingFriendReqs, onPermError);
    const unsubPlaylists = subscribeSharedPlaylists(user.uid, setSharedPlaylists, onPermError);
    const unsubRooms = subscribeTogetherRooms(user.uid, setRooms, onPermError);

    return () => {
      cancelled = true;
      unsubFriends();
      unsubOutReqs();
      unsubPlaylists();
      unsubRooms();
    };
  }, [user, isBgPaused]);

  const roomsRef = useRef(rooms);
  useEffect(() => {
    roomsRef.current = rooms;
  }, [rooms]);

  // Subscribe to selected room live details + presence heartbeat
  useEffect(() => {
    if (!user || !selectedRoomId) {
      setLiveRoom(null);
      setRoomParticipants([]);
      setRoomQueue([]);
      setRoomReactions([]);
      return;
    }
    if (isBgPaused) return;

    const resolveRole = (): 'host' | 'guest' => {
      const currentRoomMeta = roomsRef.current.find((r) => r.id === selectedRoomId);
      return currentRoomMeta?.ownerId === user.uid ? 'host' : 'guest';
    };

    let wsConnected = false;
    let wroteFirestorePresence = false;
    let initialPresenceTimer: number | null = null;

    const clearInitialTimer = () => {
      if (initialPresenceTimer !== null) {
        window.clearTimeout(initialPresenceTimer);
        initialPresenceTimer = null;
      }
    };

    const seedRoom = roomsRef.current.find((r) => r.id === selectedRoomId) ?? null;
    const unsub = subscribeRoomLive(
      selectedRoomId,
      {
        onRoom: (r) => setLiveRoom(r),
        onParticipants: setRoomParticipants,
        onQueue: setRoomQueue,
        onReactions: setRoomReactions,
        onConnectionChange: (connected) => {
          wsConnected = connected;
          if (connected) {
            clearInitialTimer();
          }
        },
      },
      { user, seedRoom },
    );

    // Give WebSocket ~1.2s to finish its ~18ms handshake before falling back to Firestore presence writes
    initialPresenceTimer = window.setTimeout(() => {
      initialPresenceTimer = null;
      if (wsConnected) return;
      wroteFirestorePresence = true;
      void updateRoomPresence(selectedRoomId, user, resolveRole(), true);
    }, 1200);

    const hb = window.setInterval(() => {
      if (wsConnected) return;
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      wroteFirestorePresence = true;
      void updateRoomPresence(selectedRoomId, user, resolveRole(), true);
    }, 60_000);

    return () => {
      clearInitialTimer();
      window.clearInterval(hb);
      if (wroteFirestorePresence && !wsConnected) {
        void updateRoomPresence(selectedRoomId, user, resolveRole(), false);
      }
      unsub();
    };
  }, [user, selectedRoomId, isBgPaused]);

  // Subscribe to selected shared playlist details (paused after 90s in background)
  useEffect(() => {
    if (!user || !selectedPlaylistId) {
      setPlaylistMembers([]);
      setPlaylistTracks([]);
      return;
    }
    if (isBgPaused) return;
    const unsub = subscribeSharedPlaylistDetails(selectedPlaylistId, {
      onMembers: setPlaylistMembers,
      onTracks: setPlaylistTracks,
    });
    return () => unsub();
  }, [user, selectedPlaylistId, isBgPaused]);

  // Track search inside room or playlist
  useEffect(() => {
    const q = trackSearchQuery.trim();
    if (q.length < 2) {
      setTrackSearchResults([]);
      setSearchingTracks(false);
      return;
    }

    let cancelled = false;
    setSearchingTracks(true);
    const timer = window.setTimeout(() => {
      fetch(`/api/music/search?q=${encodeURIComponent(q)}&source=all`)
        .then((res) => (res.ok ? res.json() : null))
        .then((data: { tracks?: Track[] } | null) => {
          if (cancelled) return;
          const remote = Array.isArray(data?.tracks) ? data.tracks : [];
          const lower = q.toLowerCase();
          const localMatches = allKnownTracks.filter(
            (t) =>
              t.title.toLowerCase().includes(lower) ||
              t.artist.toLowerCase().includes(lower) ||
              t.album.toLowerCase().includes(lower),
          );
          const merged = new Map<string, Track>();
          for (const t of [...remote, ...localMatches]) {
            if (!merged.has(t.id)) merged.set(t.id, t);
          }
          setTrackSearchResults(Array.from(merged.values()).slice(0, 14));
        })
        .catch(() => {
          if (!cancelled) setTrackSearchResults([]);
        })
        .finally(() => {
          if (!cancelled) setSearchingTracks(false);
        });
    }, 320);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [trackSearchQuery, allKnownTracks]);

  const totalBadgeCount = incomingInvites.length + incomingFriendReqs.length;

  const selectedPlaylist = useMemo(
    () => sharedPlaylists.find((p) => p.id === selectedPlaylistId) ?? null,
    [sharedPlaylists, selectedPlaylistId],
  );

  const myPlaylistRole: SharedPlaylistRole = useMemo(() => {
    if (!user || !selectedPlaylist) return 'viewer';
    if (selectedPlaylist.ownerId === user.uid) return 'owner';
    return playlistMembers.find((m) => m.uid === user.uid)?.role ?? 'editor';
  }, [user, selectedPlaylist, playlistMembers]);

  const activeRoom = liveRoom ?? rooms.find((r) => r.id === selectedRoomId) ?? null;
  const isRoomHost = Boolean(user && activeRoom && activeRoom.ownerId === user.uid);
  const canControlPlayback = Boolean(
    activeRoom && (isRoomHost || activeRoom.playbackPermission === 'everyone'),
  );
  const canAddQueueDirect = Boolean(
    activeRoom && (isRoomHost || activeRoom.queuePermission === 'everyone'),
  );
  const canProposeQueue = Boolean(
    activeRoom && (canAddQueueDirect || activeRoom.queuePermission === 'suggest_only'),
  );

  const queuedItems = useMemo(
    () => roomQueue.filter((item) => item.status === 'queued'),
    [roomQueue],
  );
  const suggestedItems = useMemo(
    () => roomQueue.filter((item) => item.status === 'suggested'),
    [roomQueue],
  );

  const recentReactions = useMemo(() => {
    const cutoff = Date.now() - 18_000;
    return roomReactions.filter((r) => r.createdAtMs >= cutoff).slice(0, 8);
  }, [roomReactions]);

  const handleCopyFriendCode = async () => {
    if (!myFriendCode) return;
    const ok = await copyTextToClipboard(myFriendCode);
    if (ok) {
      setCopiedCode(true);
      window.setTimeout(() => setCopiedCode(false), 2000);
    }
  };

  const handleCopyFriendInviteLink = async () => {
    if (!myFriendCode || !user) return;
    const link = buildFriendInviteUrl(myFriendCode, user.displayName || user.email?.split('@')[0]);
    const ok = await copyTextToClipboard(link);
    if (ok) {
      showToast('Enlace de amistad copiado. Envíalo por donde quieras.');
    }
  };

  const handleShareFriendWhatsApp = () => {
    if (!myFriendCode || !user) return;
    const text = buildFriendInviteWhatsAppText(
      myFriendCode,
      user.displayName || user.email?.split('@')[0],
    );
    openWhatsAppShare(text);
    showToast('Abriendo WhatsApp con tu enlace para añadirte como amigo.');
  };

  const handleSendFriendRequest = async (e: FormEvent) => {
    e.preventDefault();
    if (!user || !friendQuery.trim()) return;
    setFriendSearchBusy(true);
    setFriendFeedback(null);
    try {
      const target = await lookupUserForFriend(friendQuery);
      if (!target) {
        setFriendFeedback({
          type: 'err',
          text: 'No encontramos ninguna cuenta con ese código o correo. Pídele que inicie sesión en MeloDix primero.',
        });
        return;
      }
      const res = await sendFriendRequest(user, target);
      if (res === 'already_friends') {
        setFriendFeedback({ type: 'ok', text: `${target.displayName} ya es tu amigo/a.` });
      } else if (res === 'already_pending') {
        setFriendFeedback({
          type: 'ok',
          text: `Ya enviaste una solicitud pendiente a ${target.displayName}.`,
        });
      } else if (res === 'accepted_mutual') {
        setFriendFeedback({
          type: 'ok',
          text: `¡Conectados! ${target.displayName} también te había enviado solicitud.`,
        });
        setFriendQuery('');
      } else {
        setFriendFeedback({
          type: 'ok',
          text: `Solicitud enviada a ${target.displayName}.`,
        });
        setFriendQuery('');
      }
    } catch (err) {
      setFriendFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'No se pudo enviar la solicitud.',
      });
    } finally {
      setFriendSearchBusy(false);
    }
  };

  const handleAcceptInvite = async (invite: TogetherInviteRecord) => {
    if (!user) return;
    try {
      await acceptTogetherInvite(user, invite);
      showToast(
        invite.kind === 'room'
          ? `Te uniste a la sala "${invite.targetTitle}"`
          : `Te uniste a la playlist "${invite.targetTitle}"`,
      );
      if (invite.kind === 'room') {
        setSelectedRoomId(invite.targetId);
        setActiveTab('listen');
      } else {
        setSelectedPlaylistId(invite.targetId);
        setActiveTab('playlists');
      }
    } catch {
      showToast('No se pudo aceptar la invitación. Puede que ya no esté disponible.', 'err');
    }
  };

  const handleCreateRoomSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!user || creatingRoom) return;
    setCreatingRoom(true);
    try {
      let preloadTracks: Track[] = [];
      let sourcePl: SharedPlaylistRecord | null = null;
      if (newRoomSourcePlId) {
        const sp = sharedPlaylists.find((p) => p.id === newRoomSourcePlId) ?? null;
        if (sp) {
          sourcePl = sp;
          if (selectedPlaylistId === sp.id && playlistTracks.length > 0) {
            preloadTracks = playlistTracks.map((t) => t.track);
          }
        }
      }
      if (preloadTracks.length === 0 && currentTrack) {
        preloadTracks = [currentTrack];
      }

      const roomId = await createTogetherRoom({
        user,
        name: newRoomName.trim() || 'Sala de música',
        playbackPermission: newRoomPlaybackPerm,
        queuePermission: newRoomQueuePerm,
        initialTrack: preloadTracks[0] ?? currentTrack ?? null,
        queueTracks: preloadTracks,
        sourcePlaylist: sourcePl,
      });

      setCreateRoomOpen(false);
      setNewRoomName('');
      setNewRoomSourcePlId('');
      setSelectedRoomId(roomId);
      setActiveTab('listen');
      showToast('Sala creada. ¡Invita a tus amigos para escuchar juntos!');

      // Activate local synced playback immediately
      const createdTrack = preloadTracks[0] ?? currentTrack ?? null;
      onActivateSyncedRoom(
        {
          id: roomId,
          name: newRoomName.trim() || 'Sala de música',
          ownerId: user.uid,
          ownerName: user.displayName || 'Anfitrión',
          memberUids: [user.uid],
          playbackPermission: newRoomPlaybackPerm,
          queuePermission: newRoomQueuePerm,
          isActive: true,
          currentTrack: createdTrack,
          isPlaying: Boolean(createdTrack),
          positionSec: 0,
          syncTimestampMs: Date.now(),
          createdAtMs: Date.now(),
          updatedAtMs: Date.now(),
        },
        preloadTracks,
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message.toLowerCase() : '';
      if (msg.includes('permission')) {
        setRulesPermissionMissing(true);
        showToast('Faltan publicar las reglas de Firestore para crear salas Together.', 'err');
      } else {
        showToast('No se pudo crear la sala privada.', 'err');
      }
    } finally {
      setCreatingRoom(false);
    }
  };

  const handleStartRoomFromSharedPlaylist = async (
    playlist: SharedPlaylistRecord,
    tracks: SharedPlaylistTrack[],
  ) => {
    if (!user) return;
    try {
      const ordered = tracks.map((t) => t.track);
      const roomId = await createTogetherRoom({
        user,
        name: `${playlist.name} · En vivo`,
        playbackPermission: 'host_only',
        queuePermission: 'everyone',
        initialTrack: ordered[0] ?? null,
        queueTracks: ordered,
        sourcePlaylist: playlist,
      });

      setSelectedRoomId(roomId);
      setActiveTab('listen');
      onActivateSyncedRoom(
        {
          id: roomId,
          name: `${playlist.name} · En vivo`,
          ownerId: user.uid,
          ownerName: user.displayName || 'Anfitrión',
          memberUids: [user.uid],
          sourcePlaylistId: playlist.id,
          sourcePlaylistName: playlist.name,
          playbackPermission: 'host_only',
          queuePermission: 'everyone',
          isActive: true,
          currentTrack: ordered[0] ?? null,
          isPlaying: Boolean(ordered[0]),
          positionSec: 0,
          syncTimestampMs: Date.now(),
          createdAtMs: Date.now(),
          updatedAtMs: Date.now(),
        },
        ordered,
      );
      showToast(`Sala iniciada desde "${playlist.name}"`);
    } catch {
      showToast('No se pudo iniciar la sala desde esta playlist.', 'err');
    }
  };

  const handleCreatePlaylistSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!user || creatingPlaylist || !newPlName.trim()) return;
    setCreatingPlaylist(true);
    try {
      let initialTracks: Track[] = [];
      if (newPlSeedPersonalId) {
        const personal = personalPlaylists.find((p) => p.id === newPlSeedPersonalId);
        if (personal) {
          const map = new Map(allKnownTracks.map((t) => [t.id, t]));
          initialTracks = personal.trackIds
            .map((id) => map.get(id))
            .filter((t): t is Track => Boolean(t));
        }
      }

      const pid = await createSharedPlaylist({
        user,
        name: newPlName.trim(),
        description: newPlDesc.trim(),
        allowMemberReorder: newPlAllowReorder,
        allowMemberDelete: newPlAllowDelete,
        allowMemberInvite: newPlAllowInvite,
        initialTracks,
      });

      setCreatePlaylistOpen(false);
      setNewPlName('');
      setNewPlDesc('');
      setNewPlSeedPersonalId('');
      setSelectedPlaylistId(pid);
      setActiveTab('playlists');
      showToast('Playlist compartida creada.');
    } catch (err) {
      const msg = err instanceof Error ? err.message.toLowerCase() : '';
      if (msg.includes('permission')) {
        setRulesPermissionMissing(true);
        showToast('Faltan publicar las reglas de Firestore para playlists compartidas.', 'err');
      } else {
        showToast('No se pudo crear la playlist compartida.', 'err');
      }
    } finally {
      setCreatingPlaylist(false);
    }
  };

  const handleSendInviteToFriend = async (friend: FriendshipRecord) => {
    if (!user || !inviteModalTarget) return;
    setInviteStatusMap((prev) => ({ ...prev, [friend.friendUid]: 'sending' }));
    try {
      const res = await sendTogetherInvite({
        user,
        friend,
        kind: inviteModalTarget.kind,
        targetId: inviteModalTarget.id,
        targetTitle: inviteModalTarget.title,
        role: inviteModalTarget.kind === 'room' ? 'participant' : inviteRole,
      });
      setInviteStatusMap((prev) => ({
        ...prev,
        [friend.friendUid]: res === 'already_pending' ? 'pending' : 'sent',
      }));
    } catch {
      setInviteStatusMap((prev) => ({ ...prev, [friend.friendUid]: 'err' }));
    }
  };

  const handleSaveSharedPlaylistToLibrary = async () => {
    if (!selectedPlaylist) return;
    try {
      const result = await saveSharedPlaylistToPersonalLibrary({
        user,
        sharedPlaylist: selectedPlaylist,
        sharedTracks: playlistTracks,
        existingPlaylists: personalPlaylists,
        existingSavedTracks: allKnownTracks,
        favoriteIds,
        onApplyLocal: onApplySavedPlaylistLocal,
      });
      showToast(
        result.addedTracksCount > 0
          ? `"${result.savedPlaylist.name}" guardada en tu biblioteca (+${result.addedTracksCount} canciones nuevas, sin duplicados)`
          : `"${result.savedPlaylist.name}" actualizada en tu biblioteca (${result.totalUniqueCount} canciones sin duplicar)`,
      );
    } catch {
      showToast('No se pudo guardar en tu biblioteca personal.', 'err');
    }
  };

  if (!user) {
    return (
      <section aria-label="MeloDix Together" className="flex flex-col gap-6 pb-8">
        <div className="relative overflow-hidden rounded-3xl border border-[#342659] bg-gradient-to-br from-[#231245] via-[#130C22] to-[#090611] px-6 py-12 sm:px-10 sm:py-16">
          <div className="pointer-events-none absolute -top-24 -right-16 h-64 w-64 rounded-full bg-[#9333EA]/25 blur-3xl" />
          <div className="max-w-2xl flex flex-col gap-4">
            <div className="inline-flex items-center gap-2 text-xs font-semibold text-[#C084FC]">
              <Users className="h-4 w-4" aria-hidden="true" />
              <span>MeloDix Together</span>
            </div>
            <h1 className="font-display text-3xl sm:text-4xl font-bold text-white text-balance">
              Escucha música en sincronía y crea playlists con tus amigos
            </h1>
            <p className="text-sm sm:text-base text-[#C4B5FD] leading-relaxed">
              Crea salas privadas para escuchar la misma canción al mismo tiempo con reacciones en vivo, o arma playlists colaborativas donde cada participante suma sus temas favoritos.
            </p>
            <div className="pt-2 flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={onOpenAuth}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-[#9333EA] hover:bg-[#A855F7] text-white text-sm font-semibold shadow-lg shadow-[#9333EA]/30 transition-colors"
              >
                <Sparkles className="h-4 w-4" aria-hidden="true" />
                <span>Iniciar sesión para usar Together</span>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mt-8 pt-6 border-t border-white/10">
            <div className="rounded-2xl border border-white/10 bg-black/25 p-5 flex flex-col gap-2">
              <div className="flex items-center gap-2 text-[#E9D5FF] font-display font-semibold">
                <Radio className="h-4 w-4 text-[#C084FC]" aria-hidden="true" />
                <span>Escuchar juntos</span>
              </div>
              <p className="text-xs text-[#A79EC4] leading-relaxed">
                Salas privadas con cola compartida, propuestas de canciones, permisos para el anfitrión y reacciones con emojis.
              </p>
            </div>
            <div className="rounded-2xl border border-white/10 bg-black/25 p-5 flex flex-col gap-2">
              <div className="flex items-center gap-2 text-[#E9D5FF] font-display font-semibold">
                <ListMusic className="h-4 w-4 text-[#F472B6]" aria-hidden="true" />
                <span>Playlists compartidas</span>
              </div>
              <p className="text-xs text-[#A79EC4] leading-relaxed">
                Listas colaborativas con créditos por canción, reordenación en vivo e inicio directo de salas sincronizadas.
              </p>
            </div>
          </div>
        </div>
      </section>
    );
  }

  return (
    <section aria-label="MeloDix Together" className="flex flex-col gap-5 pb-8">
      {(rulesPermissionMissing || rulesMissingExternal) && (
        <div
          role="alert"
          className="rounded-2xl border border-[#F59E0B]/40 bg-[#F59E0B]/10 px-4 py-3 text-xs text-[#FDE68A] leading-relaxed"
        >
          <p className="font-semibold text-[#FEF3C7]">
            Falta publicar las nuevas reglas de Firestore en tu proyecto Firebase
          </p>
          <p className="mt-1 text-[#FDE68A]/90">
            Copia y publica el archivo <span className="font-mono">firestore.rules</span> en Firebase Console (Firestore Database → Reglas → Publicar) para activar salas en vivo, amistades y playlists compartidas.
          </p>
        </div>
      )}
      {/* Header + Section Switcher + Friends & Notifications Bar */}
      <div className="rounded-2xl border border-[#2C204A] bg-gradient-to-br from-[#1B1136] via-[#120B21] to-[#0A0713] p-4 sm:p-5 flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="h-10 w-10 rounded-xl bg-gradient-to-br from-[#9333EA] to-[#6B21A8] flex items-center justify-center text-white shadow-lg shadow-[#9333EA]/25 shrink-0">
              <Users className="h-5 w-5" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <h1 className="font-display text-xl sm:text-2xl font-bold tracking-tight text-white truncate">
                MeloDix Together
              </h1>
              <p className="text-xs text-[#B6A9D6] truncate">
                Escucha sincronizada en salas privadas y playlists colaborativas
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {myFriendCode && (
              <>
                <button
                  type="button"
                  onClick={handleShareFriendWhatsApp}
                  title="Enviar tu enlace de amigo por WhatsApp"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-emerald-500/40 bg-emerald-500/15 hover:bg-emerald-500/25 text-xs font-semibold text-emerald-200 transition-colors whitespace-nowrap"
                >
                  <MessageCircle className="h-3.5 w-3.5 text-emerald-300" aria-hidden="true" />
                  <span>Invitar por WhatsApp</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleCopyFriendCode()}
                  title="Copiar tu código de amigo para compartir"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-[#3B2A63] bg-[#160F29] hover:bg-[#22173E] text-xs font-mono text-[#E9D5FF] transition-colors"
                >
                  {copiedCode ? (
                    <Check className="h-3.5 w-3.5 text-[#34D399]" aria-hidden="true" />
                  ) : (
                    <Copy className="h-3.5 w-3.5 text-[#C084FC]" aria-hidden="true" />
                  )}
                  <span>{copiedCode ? 'Copiado' : myFriendCode}</span>
                </button>
              </>
            )}

            <button
              type="button"
              onClick={() => setFriendsDrawerOpen((prev) => !prev)}
              className={`inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full border text-xs font-semibold transition-colors ${
                friendsDrawerOpen || totalBadgeCount > 0
                  ? 'border-[#A855F7]/70 bg-[#2A1852] text-white'
                  : 'border-[#3B2A63] bg-[#160F29] hover:bg-[#22173E] text-[#DDD6FE]'
              }`}
            >
              {totalBadgeCount > 0 ? (
                <Bell className="h-3.5 w-3.5 text-[#F472B6]" aria-hidden="true" />
              ) : (
                <UserPlus className="h-3.5 w-3.5 text-[#C084FC]" aria-hidden="true" />
              )}
              <span>Amigos ({friendships.length})</span>
              {totalBadgeCount > 0 && (
                <span className="px-1.5 py-0.5 rounded-full bg-[#EC4899] text-[10px] font-bold text-white tabular-nums">
                  {totalBadgeCount}
                </span>
              )}
            </button>
          </div>
        </div>

        {/* Two Main Sub-Sections */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-white/10">
          <div className="inline-flex rounded-xl border border-[#2C204A] bg-[#0B0815] p-1" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'listen'}
              onClick={() => setActiveTab('listen')}
              className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs sm:text-sm font-semibold transition-colors ${
                activeTab === 'listen'
                  ? 'bg-[#9333EA] text-white shadow-md shadow-[#9333EA]/25'
                  : 'text-[#A79EC4] hover:text-white'
              }`}
            >
              <Radio className="h-4 w-4" aria-hidden="true" />
              <span>Escuchar juntos</span>
              {rooms.length > 0 && (
                <span className="font-mono text-[11px] opacity-80">({rooms.length})</span>
              )}
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'playlists'}
              onClick={() => setActiveTab('playlists')}
              className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs sm:text-sm font-semibold transition-colors ${
                activeTab === 'playlists'
                  ? 'bg-[#9333EA] text-white shadow-md shadow-[#9333EA]/25'
                  : 'text-[#A79EC4] hover:text-white'
              }`}
            >
              <ListMusic className="h-4 w-4" aria-hidden="true" />
              <span>Playlists compartidas</span>
              {sharedPlaylists.length > 0 && (
                <span className="font-mono text-[11px] opacity-80">({sharedPlaylists.length})</span>
              )}
            </button>
          </div>

          <div className="flex items-center gap-2">
            {activeTab === 'listen' ? (
              <button
                type="button"
                onClick={() => setCreateRoomOpen(true)}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#9333EA] hover:bg-[#A855F7] text-xs font-semibold text-white transition-colors"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Crear sala privada</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setCreatePlaylistOpen(true)}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#9333EA] hover:bg-[#A855F7] text-xs font-semibold text-white transition-colors"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Crear playlist compartida</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Inline Toast Feedback */}
      {toast && (
        <div
          role="status"
          className={`rounded-xl border px-4 py-2.5 text-xs font-medium flex items-center justify-between gap-3 ${
            toast.type === 'err'
              ? 'border-[#F87171]/40 bg-[#F87171]/15 text-[#FCA5A5]'
              : 'border-[#34D399]/35 bg-[#10B981]/15 text-[#A7F3D0]'
          }`}
        >
          <span>{toast.text}</span>
          <button
            type="button"
            onClick={() => setToast(null)}
            aria-label="Cerrar aviso"
            className="opacity-75 hover:opacity-100"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Pending Room & Playlist Invitations Banner (visible whenever invites exist) */}
      {incomingInvites.length > 0 && (
        <div className="rounded-2xl border border-[#A855F7]/40 bg-[#1B1038]/90 p-4 flex flex-col gap-3">
          <div className="flex items-center gap-2 text-xs font-semibold text-[#E9D5FF]">
            <Bell className="h-4 w-4 text-[#F472B6]" aria-hidden="true" />
            <span>Invitaciones pendientes ({incomingInvites.length})</span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
            {incomingInvites.map((inv) => (
              <div
                key={inv.id}
                className="rounded-xl border border-white/12 bg-black/35 p-3 flex items-center justify-between gap-3"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <AvatarCircle name={inv.fromName} photoUrl={inv.fromPhotoUrl} size="sm" />
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-white truncate">{inv.targetTitle}</p>
                    <p className="text-[11px] text-[#C4B5FD] truncate">
                      {inv.fromName} te invitó a{' '}
                      {inv.kind === 'room' ? 'una sala en vivo' : `playlist (${inv.role === 'viewer' ? 'oyente' : 'editor'})`}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => void handleAcceptInvite(inv)}
                    className="px-3 py-1.5 rounded-full bg-[#9333EA] hover:bg-[#A855F7] text-[11px] font-semibold text-white transition-colors"
                  >
                    Unirme
                  </button>
                  <button
                    type="button"
                    onClick={() => void declineTogetherInvite(inv.id)}
                    className="px-2.5 py-1.5 rounded-full border border-white/15 bg-white/5 hover:bg-white/15 text-[11px] text-[#C4B5FD]"
                  >
                    Rechazar
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Friends & Friend Requests Drawer/Panel */}
      {friendsDrawerOpen && (
        <div className="rounded-2xl border border-[#342659] bg-[#120C23] p-4 sm:p-5 flex flex-col gap-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-base font-bold text-white">
                Sistema de amistades MeloDix
              </h2>
              <p className="text-xs text-[#A79EC4]">
                Comparte tu enlace por WhatsApp para que al tocarlo os añadáis al instante, o usa tu código{' '}
                <span className="font-mono text-[#E9D5FF]">{myFriendCode}</span>.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setFriendsDrawerOpen(false)}
              className="p-1.5 rounded-lg text-[#A79EC4] hover:text-white hover:bg-white/10"
              aria-label="Cerrar panel de amigos"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {myFriendCode && (
            <div className="flex flex-wrap items-center gap-2 rounded-xl border border-emerald-500/25 bg-emerald-950/20 px-3.5 py-2.5">
              <span className="text-xs text-emerald-100 flex-1 min-w-[180px]">
                Tu enlace directo para añadirte como amigo:
              </span>
              <button
                type="button"
                onClick={handleShareFriendWhatsApp}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#16A34A] hover:bg-[#22C55E] text-xs font-semibold text-white transition-colors whitespace-nowrap"
              >
                <MessageCircle className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Enviar por WhatsApp</span>
              </button>
              <button
                type="button"
                onClick={() => void handleCopyFriendInviteLink()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-white/15 bg-white/[0.05] hover:bg-white/10 text-xs font-semibold text-[#E9D5FF] transition-colors whitespace-nowrap"
              >
                <Link2 className="h-3.5 w-3.5 text-[#C084FC]" aria-hidden="true" />
                <span>Copiar enlace</span>
              </button>
            </div>
          )}

          <form onSubmit={handleSendFriendRequest} className="flex flex-wrap gap-2">
            <input
              type="text"
              value={friendQuery}
              onChange={(e) => setFriendQuery(e.target.value)}
              placeholder="Código de amigo (MDX-...) o correo exacto"
              className="flex-1 min-w-[220px] rounded-xl border border-[#322952] bg-[#0A0812] px-3.5 py-2 text-xs sm:text-sm text-white placeholder:text-[#7D709E] focus:border-[#A855F7] focus:outline-none"
            />
            <button
              type="submit"
              disabled={friendSearchBusy || !friendQuery.trim()}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#9333EA] hover:bg-[#A855F7] disabled:opacity-50 text-xs sm:text-sm font-semibold text-white transition-colors"
            >
              <UserPlus className="h-4 w-4" aria-hidden="true" />
              <span>{friendSearchBusy ? 'Buscando...' : 'Enviar solicitud'}</span>
            </button>
          </form>

          {friendFeedback && (
            <p
              className={`text-xs rounded-lg px-3 py-2 border ${
                friendFeedback.type === 'err'
                  ? 'border-[#F87171]/35 bg-[#F87171]/10 text-[#FCA5A5]'
                  : 'border-[#34D399]/35 bg-[#10B981]/10 text-[#A7F3D0]'
              }`}
            >
              {friendFeedback.text}
            </p>
          )}

          {incomingFriendReqs.length > 0 && (
            <div className="flex flex-col gap-2">
              <p className="text-xs font-semibold text-[#F472B6]">
                Solicitudes recibidas ({incomingFriendReqs.length})
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {incomingFriendReqs.map((req) => (
                  <div
                    key={req.id}
                    className="rounded-xl border border-white/10 bg-black/30 p-3 flex items-center justify-between gap-2.5"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <AvatarCircle name={req.fromName} photoUrl={req.fromPhotoUrl} size="sm" />
                      <span className="text-xs font-semibold text-white truncate">{req.fromName}</span>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => void acceptFriendRequest(user, req)}
                        className="px-3 py-1 rounded-full bg-[#10B981] hover:bg-[#34D399] text-[11px] font-semibold text-[#052E1F]"
                      >
                        Aceptar
                      </button>
                      <button
                        type="button"
                        onClick={() => void declineFriendRequest(req.id)}
                        className="px-2.5 py-1 rounded-full border border-white/15 text-[11px] text-[#B6A9D6] hover:text-white"
                      >
                        Ignorar
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="flex flex-col gap-2">
              <p className="text-xs font-semibold text-[#C084FC]">
                Tus amigos ({friendships.length})
              </p>
              {friendships.length === 0 ? (
                <p className="text-xs text-[#8B7FA8] py-2">
                  Todavía no agregas amigos. Comparte tu código {myFriendCode} para conectar.
                </p>
              ) : (
                <div className="flex flex-col gap-1.5 max-h-52 overflow-y-auto">
                  {friendships.map((f) => (
                    <div
                      key={f.id}
                      className="rounded-xl border border-white/8 bg-black/25 px-3 py-2 flex items-center justify-between gap-2"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <AvatarCircle name={f.friendName} photoUrl={f.friendPhotoUrl} size="sm" />
                        <span className="text-xs font-medium text-white truncate">{f.friendName}</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => void removeFriendship(f.id)}
                        aria-label={`Eliminar amistad con ${f.friendName}`}
                        className="p-1.5 rounded-md text-[#8B7FA8] hover:text-[#F87171]"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {outgoingFriendReqs.length > 0 && (
              <div className="flex flex-col gap-2">
                <p className="text-xs font-semibold text-[#A79EC4]">
                  Solicitudes enviadas ({outgoingFriendReqs.length})
                </p>
                <div className="flex flex-col gap-1.5 max-h-52 overflow-y-auto">
                  {outgoingFriendReqs.map((req) => (
                    <div
                      key={req.id}
                      className="rounded-xl border border-white/8 bg-black/25 px-3 py-2 flex items-center justify-between gap-2"
                    >
                      <span className="text-xs text-[#DDD6FE] truncate">{req.toName}</span>
                      <span className="text-[11px] font-mono text-[#A79EC4]">Pendiente</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* TAB A: ESCUCHAR JUNTOS                                                */}
      {/* ===================================================================== */}
      {activeTab === 'listen' && (
        <div className="flex flex-col gap-5">
          {!activeRoom ? (
            rooms.length === 0 ? (
              <div className="rounded-2xl border border-[#2C204A] bg-[#130C22] px-6 py-14 text-center flex flex-col items-center gap-3">
                <div className="h-12 w-12 rounded-2xl bg-[#221542] flex items-center justify-center text-[#C084FC]">
                  <Headphones className="h-6 w-6" aria-hidden="true" />
                </div>
                <h2 className="font-display text-lg sm:text-xl font-bold text-white">
                  Aún no estás en ninguna sala privada
                </h2>
                <p className="text-xs sm:text-sm text-[#A79EC4] max-w-md">
                  Crea una sala para escuchar música sincronizada con tus amigos o inicia una directamente desde cualquiera de tus playlists compartidas.
                </p>
                <button
                  type="button"
                  onClick={() => setCreateRoomOpen(true)}
                  className="mt-1 inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-[#9333EA] hover:bg-[#A855F7] text-xs sm:text-sm font-semibold text-white transition-colors"
                >
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  <span>Crear mi primera sala</span>
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {rooms.map((rm) => (
                  <button
                    key={rm.id}
                    type="button"
                    onClick={() => setSelectedRoomId(rm.id)}
                    className="rounded-2xl border border-[#2C204A] hover:border-[#A855F7]/65 bg-[#130C22] hover:bg-[#19102E] p-4 text-left transition-all flex flex-col gap-3.5 group"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <img
                          src={rm.currentTrack?.coverUrl || FALLBACK_ART}
                          alt=""
                          referrerPolicy="no-referrer"
                          className="h-14 w-14 rounded-xl object-cover border border-white/15 shrink-0"
                        />
                        <div className="min-w-0">
                          <p className="font-display text-base font-bold text-white group-hover:text-[#E9D5FF] truncate">
                            {rm.name}
                          </p>
                          <p className="text-xs text-[#A79EC4] truncate">
                            Anfitrión: {rm.ownerName}
                          </p>
                        </div>
                      </div>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-semibold shrink-0 ${
                          rm.isPlaying
                            ? 'bg-[#10B981]/20 text-[#6EE7B7]'
                            : 'bg-white/10 text-[#C4B5FD]'
                        }`}
                      >
                        {rm.isPlaying ? 'Sonando' : 'En pausa'}
                      </span>
                    </div>

                    <div className="rounded-xl bg-black/30 px-3 py-2 text-xs">
                      {rm.currentTrack ? (
                        <p className="text-[#E9D5FF] truncate">
                          <span className="font-semibold text-white">{rm.currentTrack.title}</span> ·{' '}
                          {rm.currentTrack.artist}
                        </p>
                      ) : (
                        <p className="text-[#8B7FA8]">Sin canción activa todavía</p>
                      )}
                    </div>

                    <div className="flex items-center justify-between text-[11px] text-[#B6A9D6]">
                      <span>{rm.memberUids.length} participantes</span>
                      {rm.sourcePlaylistName && (
                        <span className="text-[#C084FC] truncate max-w-[160px]">
                          Desde: {rm.sourcePlaylistName}
                        </span>
                      )}
                    </div>
                  </button>
                ))}
              </div>
            )
          ) : (
            /* ACTIVE ROOM STAGE */
            <div className="flex flex-col gap-5">
              {/* Top Room Navigation & Actions */}
              <div className="flex flex-wrap items-center justify-between gap-3">
                <button
                  type="button"
                  onClick={() => setSelectedRoomId(null)}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-[#C4B5FD] hover:text-white transition-colors"
                >
                  <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                  <span>Todas las salas</span>
                </button>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setInviteStatusMap({});
                      setInviteModalTarget({
                        kind: 'room',
                        id: activeRoom.id,
                        title: activeRoom.name,
                        existingUids: activeRoom.memberUids,
                      });
                    }}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full border border-[#453175] bg-[#21153D] hover:bg-[#2C1C52] text-xs font-semibold text-white transition-colors"
                  >
                    <UserPlus className="h-3.5 w-3.5 text-[#C084FC]" aria-hidden="true" />
                    <span>Invitar amigos</span>
                  </button>

                  {isRoomHost && (
                    <button
                      type="button"
                      onClick={() => setRoomSettingsOpen((prev) => !prev)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full border border-[#322952] bg-[#160F29] hover:bg-[#22173E] text-xs font-medium text-[#DDD6FE] transition-colors"
                    >
                      <Settings2 className="h-3.5 w-3.5 text-[#C084FC]" aria-hidden="true" />
                      <span>Permisos</span>
                    </button>
                  )}

                  {isRoomHost ? (
                    <button
                      type="button"
                      onClick={() => {
                        const rid = activeRoom.id;
                        if (activeSyncedRoomId === rid) onLeaveSyncedRoom();
                        setSelectedRoomId(null);
                        void deleteTogetherRoom(rid);
                        showToast('Sala cerrada.');
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-[#F87171]/35 bg-[#F87171]/10 hover:bg-[#F87171]/20 text-xs font-medium text-[#FCA5A5]"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Cerrar sala</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        const rid = activeRoom.id;
                        if (activeSyncedRoomId === rid) onLeaveSyncedRoom();
                        setSelectedRoomId(null);
                        void leaveTogetherRoom(rid, user.uid);
                        showToast('Has salido de la sala.');
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-white/15 bg-white/5 hover:bg-white/15 text-xs font-medium text-[#DDD6FE]"
                    >
                      <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Salir</span>
                    </button>
                  )}
                </div>
              </div>

              {/* Host Permissions Panel */}
              {isRoomHost && roomSettingsOpen && (
                <div className="rounded-2xl border border-[#432D75] bg-[#170F2B] p-4 grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="flex flex-col gap-1.5">
                    <label className="text-xs font-semibold text-[#E9D5FF]">
                      Control de reproducción (Play / Pausa / Cambiar)
                    </label>
                    <select
                      value={activeRoom.playbackPermission}
                      onChange={(e) =>
                        void updateRoomPermissions({
                          roomId: activeRoom.id,
                          uid: user.uid,
                          playbackPermission: e.target.value as RoomPlaybackPermission,
                        })
                      }
                      className="rounded-xl border border-[#322952] bg-[#0B0815] px-3 py-2 text-xs text-white focus:border-[#A855F7] focus:outline-none"
                    >
                      <option value="host_only">Solo yo (Anfitrión)</option>
                      <option value="everyone">Todos los participantes</option>
                    </select>
                  </div>

                  <div className="flex flex-col gap-1.5">
                    <label className="text-xs font-semibold text-[#E9D5FF]">
                      Cola de reproducción y canciones
                    </label>
                    <select
                      value={activeRoom.queuePermission}
                      onChange={(e) =>
                        void updateRoomPermissions({
                          roomId: activeRoom.id,
                          uid: user.uid,
                          queuePermission: e.target.value as RoomQueuePermission,
                        })
                      }
                      className="rounded-xl border border-[#322952] bg-[#0B0815] px-3 py-2 text-xs text-white focus:border-[#A855F7] focus:outline-none"
                    >
                      <option value="everyone">Todos pueden añadir canciones directo</option>
                      <option value="suggest_only">Participantes proponen, yo apruebo</option>
                      <option value="host_only">Solo anfitrión añade a la cola</option>
                    </select>
                  </div>
                </div>
              )}

              {/* Room Hero Stage + Participants + Reactions */}
              <div className="grid grid-cols-1 lg:grid-cols-[1.2fr_0.8fr] gap-5">
                {/* Synchronized Player Card */}
                <div className="relative overflow-hidden rounded-3xl border border-white/15 bg-gradient-to-br from-[#231246] via-[#120A24] to-[#080412] p-5 sm:p-6 flex flex-col gap-5">
                  {activeRoom.currentTrack?.coverUrl && (
                    <img
                      src={activeRoom.currentTrack.coverUrl}
                      alt=""
                      referrerPolicy="no-referrer"
                      className="pointer-events-none absolute inset-0 h-full w-full object-cover opacity-20 blur-3xl scale-125"
                    />
                  )}
                  <div className="relative z-10 flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 text-xs font-semibold text-[#C084FC]">
                        <Radio className="h-3.5 w-3.5 animate-pulse" aria-hidden="true" />
                        <span>{activeRoom.name}</span>
                        {activeRoom.sourcePlaylistName && (
                          <span className="text-[#F472B6] truncate">
                            · {activeRoom.sourcePlaylistName}
                          </span>
                        )}
                      </div>
                    </div>

                    {activeSyncedRoomId !== activeRoom.id ? (
                      <button
                        type="button"
                        onClick={() =>
                          onActivateSyncedRoom(
                            activeRoom,
                            queuedItems.map((q) => q.track),
                          )
                        }
                        className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[#10B981] hover:bg-[#34D399] text-[#052E1F] text-xs font-bold shadow-lg transition-colors"
                      >
                        <Headphones className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Escuchar sincronizado</span>
                      </button>
                    ) : (
                      <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#10B981]/20 border border-[#34D399]/35 text-[11px] font-semibold text-[#6EE7B7]">
                        <span className="h-2 w-2 rounded-full bg-[#34D399] animate-pulse" />
                        <span>Sincronizado en vivo</span>
                      </span>
                    )}
                  </div>

                  {/* Now Playing Artwork + Info */}
                  <div className="relative z-10 flex flex-col sm:flex-row items-center gap-5">
                    <img
                      src={activeRoom.currentTrack?.coverUrl || FALLBACK_ART}
                      alt={activeRoom.currentTrack?.title || 'Sala MeloDix'}
                      referrerPolicy="no-referrer"
                      className="h-36 w-36 sm:h-40 sm:w-40 rounded-2xl object-cover border border-white/25 shadow-2xl shrink-0"
                    />

                    <div className="flex-1 min-w-0 w-full text-center sm:text-left flex flex-col gap-2">
                      <h2 className="font-display text-2xl sm:text-3xl font-bold text-white truncate">
                        {activeRoom.currentTrack?.title || 'Elige o añade una canción'}
                      </h2>
                      {activeRoom.currentTrack ? (
                        <button
                          type="button"
                          onClick={() =>
                            onOpenArtist(
                              activeRoom.currentTrack!.artist,
                              activeRoom.currentTrack!.artistBrowseId,
                            )
                          }
                          className="text-sm text-[#DDD6FE] hover:underline truncate"
                        >
                          {activeRoom.currentTrack.artist} · {activeRoom.currentTrack.album}
                        </button>
                      ) : (
                        <p className="text-sm text-[#A79EC4]">
                          La reproducción se sincronizará al instante para todos en la sala.
                        </p>
                      )}

                      {/* Progress / Seek */}
                      {activeRoom.currentTrack && (
                        <div className="flex items-center gap-2.5 pt-1">
                          <span className="font-mono text-[11px] text-[#C4B5FD] tabular-nums w-9 text-right">
                            {formatDuration(
                              activeSyncedRoomId === activeRoom.id
                                ? currentTimeSec
                                : activeRoom.positionSec,
                            )}
                          </span>
                          <input
                            type="range"
                            min={0}
                            max={Math.max(1, activeRoom.currentTrack.durationSec)}
                            value={Math.min(
                              Math.max(1, activeRoom.currentTrack.durationSec),
                              activeSyncedRoomId === activeRoom.id
                                ? currentTimeSec
                                : activeRoom.positionSec,
                            )}
                            disabled={!canControlPlayback || activeSyncedRoomId !== activeRoom.id}
                            onChange={(e) => onSyncedSeek(Number(e.target.value))}
                            aria-label="Posición de la canción sincronizada"
                            className="flex-1 accent-[#A855F7] cursor-pointer disabled:opacity-60"
                          />
                          <span className="font-mono text-[11px] text-[#C4B5FD] tabular-nums w-9">
                            {formatDuration(activeRoom.currentTrack.durationSec)}
                          </span>
                        </div>
                      )}

                      {/* Playback Transport */}
                      <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2.5 pt-2">
                        <button
                          type="button"
                          disabled={!canControlPlayback || queuedItems.length === 0}
                          onClick={() => {
                            if (activeSyncedRoomId !== activeRoom.id) {
                              onActivateSyncedRoom(
                                activeRoom,
                                queuedItems.map((q) => q.track),
                              );
                            }
                            onSyncedStepTrack('prev');
                          }}
                          aria-label="Canción anterior en sala"
                          className="p-2.5 rounded-full border border-white/15 bg-black/35 hover:bg-white/15 disabled:opacity-35 text-white transition-colors"
                        >
                          <SkipBack className="h-4 w-4" />
                        </button>

                        <button
                          type="button"
                          disabled={!canControlPlayback || !activeRoom.currentTrack}
                          onClick={() => {
                            if (activeSyncedRoomId !== activeRoom.id) {
                              onActivateSyncedRoom(
                                activeRoom,
                                queuedItems.map((q) => q.track),
                              );
                            } else {
                              onSyncedTogglePlay();
                            }
                          }}
                          className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-[#9333EA] hover:bg-[#A855F7] disabled:opacity-40 text-white text-xs sm:text-sm font-semibold shadow-lg transition-colors"
                        >
                          {activeRoom.isPlaying && activeSyncedRoomId === activeRoom.id ? (
                            <>
                              <Pause className="h-4 w-4 fill-current" />
                              <span>Pausar todos</span>
                            </>
                          ) : (
                            <>
                              <Play className="h-4 w-4 fill-current" />
                              <span>Reproducir todos</span>
                            </>
                          )}
                        </button>

                        <button
                          type="button"
                          disabled={!canControlPlayback || queuedItems.length === 0}
                          onClick={() => {
                            if (activeSyncedRoomId !== activeRoom.id) {
                              onActivateSyncedRoom(
                                activeRoom,
                                queuedItems.map((q) => q.track),
                              );
                            }
                            onSyncedStepTrack('next');
                          }}
                          aria-label="Siguiente canción en sala"
                          className="p-2.5 rounded-full border border-white/15 bg-black/35 hover:bg-white/15 disabled:opacity-35 text-white transition-colors"
                        >
                          <SkipForward className="h-4 w-4" />
                        </button>
                      </div>

                      {!canControlPlayback && (
                        <p className="text-[11px] text-[#C4B5FD]/80 flex items-center justify-center sm:justify-start gap-1.5 pt-1">
                          <Shield className="h-3 w-3 text-[#C084FC]" aria-hidden="true" />
                          <span>Solo el anfitrión ({activeRoom.ownerName}) controla la reproducción</span>
                        </p>
                      )}
                    </div>
                  </div>

                  {/* Emoji Reactions Bar */}
                  <div className="relative z-10 pt-3 border-t border-white/12 flex flex-col gap-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[11px] font-semibold text-[#DDD6FE]">
                        Reacciones en vivo
                      </span>
                      <div className="flex flex-wrap items-center gap-1.5">
                        {ALLOWED_ROOM_REACTIONS.map((emoji) => (
                          <button
                            key={emoji}
                            type="button"
                            onClick={() => void sendRoomReaction(activeRoom.id, user, emoji)}
                            aria-label={`Reaccionar con ${emoji}`}
                            className="h-8 w-8 rounded-full border border-white/15 bg-black/35 hover:bg-white/15 hover:scale-110 active:scale-95 transition-transform flex items-center justify-center text-base"
                          >
                            {emoji}
                          </button>
                        ))}
                      </div>
                    </div>

                    {recentReactions.length > 0 && (
                      <div className="flex flex-wrap items-center gap-1.5">
                        {recentReactions.map((rx) => (
                          <span
                            key={rx.id}
                            className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-white/10 text-[11px] text-white"
                          >
                            <span>{rx.emoji}</span>
                            <span className="text-[#DDD6FE] max-w-[90px] truncate">
                              {rx.displayName}
                            </span>
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                </div>

                {/* Connected Participants Card */}
                <div className="rounded-3xl border border-[#2C204A] bg-[#130C22] p-5 flex flex-col gap-4">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="font-display text-sm font-bold text-white">
                      Participantes ({roomParticipants.length || activeRoom.memberUids.length})
                    </h3>
                    <span className="font-mono text-[11px] text-[#6EE7B7]">
                      {roomParticipants.filter((p) => p.isOnline).length} conectados
                    </span>
                  </div>

                  <div className="flex flex-col gap-2 max-h-64 overflow-y-auto">
                    {roomParticipants.map((p) => (
                      <div
                        key={p.uid}
                        className="rounded-xl border border-white/8 bg-black/25 px-3 py-2 flex items-center justify-between gap-2"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div className="relative">
                            <AvatarCircle name={p.displayName} photoUrl={p.photoUrl} size="sm" />
                            <span
                              className={`absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full border-2 border-[#130C22] ${
                                p.isOnline ? 'bg-[#34D399]' : 'bg-[#6B7280]'
                              }`}
                            />
                          </div>
                          <div className="min-w-0">
                            <p className="text-xs font-semibold text-white truncate">
                              {p.displayName}
                              {p.uid === user.uid ? ' (Tú)' : ''}
                            </p>
                            <p className="text-[10px] text-[#A79EC4]">
                              {p.isOnline ? 'Conectado ahora' : 'Desconectado'}
                            </p>
                          </div>
                        </div>

                        {p.role === 'host' && (
                          <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-[#FDE68A]">
                            <Crown className="h-3 w-3" aria-hidden="true" />
                            <span>Anfitrión</span>
                          </span>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              {/* Room Search & Shared Queue / Suggestions */}
              <div className="grid grid-cols-1 lg:grid-cols-[0.95fr_1.05fr] gap-5">
                {/* Add / Propose Songs to Room */}
                <div className="rounded-2xl border border-[#2C204A] bg-[#130C22] p-4 sm:p-5 flex flex-col gap-3.5">
                  <div>
                    <h3 className="font-display text-sm font-bold text-white">
                      {canAddQueueDirect
                        ? 'Añadir canciones a la cola'
                        : canProposeQueue
                          ? 'Proponer canción al anfitrión'
                          : 'Cola controlada por el anfitrión'}
                    </h3>
                    <p className="text-xs text-[#A79EC4]">
                      Busca cualquier canción o artista para ponerla en la sala.
                    </p>
                  </div>

                  {canProposeQueue && (
                    <>
                      <div className="relative">
                        <Search
                          className="h-4 w-4 text-[#8B7FA8] absolute left-3 top-1/2 -translate-y-1/2"
                          aria-hidden="true"
                        />
                        <input
                          type="search"
                          value={trackSearchQuery}
                          onChange={(e) => setTrackSearchQuery(e.target.value)}
                          placeholder="Buscar canción o artista..."
                          className="w-full rounded-xl border border-[#322952] bg-[#0B0815] pl-9 pr-3 py-2 text-xs sm:text-sm text-white placeholder:text-[#7D709E] focus:border-[#A855F7] focus:outline-none"
                        />
                      </div>

                      <div className="flex flex-col gap-2 max-h-80 overflow-y-auto">
                        {searchingTracks ? (
                          <p className="text-xs text-[#A79EC4] py-4 text-center">Buscando...</p>
                        ) : (trackSearchQuery.trim().length >= 2
                            ? trackSearchResults
                            : allKnownTracks.slice(0, 8)
                          ).map((tr) => (
                          <div
                            key={tr.id}
                            className="rounded-xl border border-white/8 bg-black/25 px-3 py-2 flex items-center justify-between gap-2.5"
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              <img
                                src={tr.coverUrl || FALLBACK_ART}
                                alt=""
                                referrerPolicy="no-referrer"
                                className="h-9 w-9 rounded-md object-cover shrink-0"
                              />
                              <div className="min-w-0">
                                <p className="text-xs font-semibold text-white truncate">{tr.title}</p>
                                <p className="text-[11px] text-[#A79EC4] truncate">{tr.artist}</p>
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() =>
                                void addTrackToRoomQueue({
                                  room: activeRoom,
                                  track: tr,
                                  user,
                                  currentQueue: roomQueue,
                                }).then((status) => {
                                  showToast(
                                    status === 'suggested'
                                      ? `"${tr.title}" propuesta al anfitrión`
                                      : `"${tr.title}" añadida a la cola`,
                                  );
                                })
                              }
                              className="px-3 py-1.5 rounded-full bg-[#241645] hover:bg-[#9333EA] text-[11px] font-semibold text-white transition-colors shrink-0"
                            >
                              {canAddQueueDirect ? '+ Cola' : 'Proponer'}
                            </button>
                          </div>
                        ))}
                      </div>
                    </>
                  )}
                </div>

                {/* Shared Queue + Suggestions Approval */}
                <div className="rounded-2xl border border-[#2C204A] bg-[#130C22] p-4 sm:p-5 flex flex-col gap-4">
                  {suggestedItems.length > 0 && (
                    <div className="flex flex-col gap-2 pb-3 border-b border-white/10">
                      <p className="text-xs font-semibold text-[#F472B6]">
                        Propuestas pendientes ({suggestedItems.length})
                      </p>
                      <div className="flex flex-col gap-2 max-h-44 overflow-y-auto">
                        {suggestedItems.map((item) => (
                          <div
                            key={item.id}
                            className="rounded-xl border border-[#F472B6]/25 bg-[#241133]/70 px-3 py-2 flex items-center justify-between gap-2"
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              <img
                                src={item.track.coverUrl || FALLBACK_ART}
                                alt=""
                                referrerPolicy="no-referrer"
                                className="h-9 w-9 rounded-md object-cover shrink-0"
                              />
                              <div className="min-w-0">
                                <p className="text-xs font-semibold text-white truncate">
                                  {item.track.title}
                                </p>
                                <p className="text-[10px] text-[#E9D5FF] truncate">
                                  Propuesta por {item.addedByName}
                                </p>
                              </div>
                            </div>
                            <div className="flex items-center gap-1.5 shrink-0">
                              {(isRoomHost || activeRoom.queuePermission === 'everyone') && (
                                <button
                                  type="button"
                                  onClick={() => void approveRoomSuggestion(activeRoom.id, item.id)}
                                  className="px-2.5 py-1 rounded-full bg-[#10B981] text-[#052E1F] text-[11px] font-semibold"
                                >
                                  Aceptar
                                </button>
                              )}
                              {(isRoomHost || item.addedByUid === user.uid) && (
                                <button
                                  type="button"
                                  onClick={() => void removeRoomQueueItem(activeRoom.id, item.id)}
                                  aria-label="Descartar propuesta"
                                  className="p-1.5 rounded-full text-[#A79EC4] hover:text-[#F87171]"
                                >
                                  <X className="h-3.5 w-3.5" />
                                </button>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  <div className="flex items-center justify-between">
                    <h3 className="font-display text-sm font-bold text-white">
                      Cola compartida ({queuedItems.length})
                    </h3>
                  </div>

                  {queuedItems.length === 0 ? (
                    <p className="text-xs text-[#8B7FA8] py-6 text-center">
                      No hay canciones en cola todavía. Añade una desde el buscador.
                    </p>
                  ) : (
                    <div className="flex flex-col gap-2 max-h-80 overflow-y-auto">
                      {queuedItems.map((item, idx) => {
                        const isActiveSong = activeRoom.currentTrack?.id === item.track.id;
                        const canDeleteItem =
                          isRoomHost ||
                          item.addedByUid === user.uid ||
                          activeRoom.queuePermission === 'everyone';
                        return (
                          <div
                            key={item.id}
                            className={`rounded-xl border px-3 py-2 flex items-center justify-between gap-2.5 ${
                              isActiveSong
                                ? 'border-[#A855F7]/65 bg-[#231447]'
                                : 'border-white/8 bg-black/25'
                            }`}
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              <span className="font-mono text-[11px] text-[#8B7FA8] w-4 shrink-0">
                                {idx + 1}
                              </span>
                              <img
                                src={item.track.coverUrl || FALLBACK_ART}
                                alt=""
                                referrerPolicy="no-referrer"
                                className="h-9 w-9 rounded-md object-cover shrink-0"
                              />
                              <div className="min-w-0">
                                <p className="text-xs font-semibold text-white truncate">
                                  {item.track.title}
                                </p>
                                <p className="text-[11px] text-[#A79EC4] truncate">
                                  {item.track.artist} · añadida por {item.addedByName}
                                </p>
                              </div>
                            </div>

                            <div className="flex items-center gap-1 shrink-0">
                              {canControlPlayback && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    if (activeSyncedRoomId !== activeRoom.id) {
                                      onActivateSyncedRoom(
                                        activeRoom,
                                        queuedItems.map((q) => q.track),
                                      );
                                    }
                                    onSyncedSelectTrack(item.track);
                                  }}
                                  aria-label={`Reproducir ${item.track.title} en sala`}
                                  className="p-1.5 rounded-full bg-[#9333EA]/80 hover:bg-[#A855F7] text-white"
                                >
                                  <Play className="h-3 w-3 fill-current" />
                                </button>
                              )}
                              {canDeleteItem && (
                                <button
                                  type="button"
                                  onClick={() => void removeRoomQueueItem(activeRoom.id, item.id)}
                                  aria-label={`Quitar ${item.track.title}`}
                                  className="p-1.5 rounded-full text-[#8B7FA8] hover:text-[#F87171]"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ===================================================================== */}
      {/* TAB B: PLAYLISTS COMPARTIDAS                                          */}
      {/* ===================================================================== */}
      {activeTab === 'playlists' && (
        <div className="flex flex-col gap-5">
          {!selectedPlaylist ? (
            sharedPlaylists.length === 0 ? (
              <div className="rounded-2xl border border-[#2C204A] bg-[#130C22] px-6 py-14 text-center flex flex-col items-center gap-3">
                <div className="h-12 w-12 rounded-2xl bg-[#221542] flex items-center justify-center text-[#F472B6]">
                  <ListMusic className="h-6 w-6" aria-hidden="true" />
                </div>
                <h2 className="font-display text-lg sm:text-xl font-bold text-white">
                  Todavía no tienes playlists compartidas
                </h2>
                <p className="text-xs sm:text-sm text-[#A79EC4] max-w-md">
                  Crea una playlist colaborativa, invita a tus amigos y arma la selección perfecta para luego escucharla juntos en sincronía.
                </p>
                <button
                  type="button"
                  onClick={() => setCreatePlaylistOpen(true)}
                  className="mt-1 inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-[#9333EA] hover:bg-[#A855F7] text-xs sm:text-sm font-semibold text-white transition-colors"
                >
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  <span>Crear playlist compartida</span>
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {sharedPlaylists.map((pl) => (
                  <button
                    key={pl.id}
                    type="button"
                    onClick={() => setSelectedPlaylistId(pl.id)}
                    className="rounded-2xl border border-[#2C204A] hover:border-[#A855F7]/65 bg-[#130C22] hover:bg-[#19102E] p-4 text-left transition-all flex items-center gap-3.5 group"
                  >
                    <img
                      src={pl.coverUrl || FALLBACK_ART}
                      alt=""
                      referrerPolicy="no-referrer"
                      className="h-16 w-16 rounded-xl object-cover border border-white/15 shrink-0"
                    />
                    <div className="min-w-0 flex-1">
                      <p className="font-display text-base font-bold text-white group-hover:text-[#E9D5FF] truncate">
                        {pl.name}
                      </p>
                      <p className="text-xs text-[#A79EC4] truncate">
                        Creada por {pl.ownerName}
                      </p>
                      <div className="flex items-center gap-2 mt-1.5 font-mono text-[11px] text-[#C084FC]">
                        <span>{pl.trackCount} canciones</span>
                        <span>·</span>
                        <span>{pl.memberUids.length} participantes</span>
                      </div>
                    </div>
                  </button>
                ))}
              </div>
            )
          ) : (
            /* SHARED PLAYLIST DETAIL VIEW */
            <div className="flex flex-col gap-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <button
                  type="button"
                  onClick={() => setSelectedPlaylistId(null)}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-[#C4B5FD] hover:text-white transition-colors"
                >
                  <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                  <span>Todas las playlists compartidas</span>
                </button>

                <div className="flex flex-wrap items-center gap-2">
                  {/* C. INTEGRACIÓN DIRECTA: Iniciar sala desde playlist compartida */}
                  <button
                    type="button"
                    onClick={() =>
                      void handleStartRoomFromSharedPlaylist(selectedPlaylist, playlistTracks)
                    }
                    className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full bg-gradient-to-r from-[#9333EA] to-[#EC4899] hover:opacity-95 text-xs font-semibold text-white shadow-lg transition-opacity"
                  >
                    <Radio className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Escuchar juntos esta playlist</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => void handleSaveSharedPlaylistToLibrary()}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full border border-[#453175] bg-[#1E1338] hover:bg-[#2A1B4D] text-xs font-semibold text-[#E9D5FF] transition-colors"
                  >
                    {personalPlaylists.some(
                      (p) =>
                        p.id === `sp_${selectedPlaylist.id}` ||
                        p.name.toLowerCase() === selectedPlaylist.name.toLowerCase(),
                    ) ? (
                      <BookmarkCheck className="h-3.5 w-3.5 text-[#34D399]" aria-hidden="true" />
                    ) : (
                      <BookmarkPlus className="h-3.5 w-3.5 text-[#C084FC]" aria-hidden="true" />
                    )}
                    <span>Guardar en mi biblioteca</span>
                  </button>

                  {(myPlaylistRole === 'owner' || selectedPlaylist.allowMemberInvite) && (
                    <button
                      type="button"
                      onClick={() => {
                        setInviteStatusMap({});
                        setInviteRole('editor');
                        setInviteModalTarget({
                          kind: 'playlist',
                          id: selectedPlaylist.id,
                          title: selectedPlaylist.name,
                          existingUids: selectedPlaylist.memberUids,
                        });
                      }}
                      className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full border border-[#322952] bg-[#160F29] hover:bg-[#22173E] text-xs font-medium text-white transition-colors"
                    >
                      <UserPlus className="h-3.5 w-3.5 text-[#C084FC]" aria-hidden="true" />
                      <span>Invitar amigo</span>
                    </button>
                  )}

                  {myPlaylistRole === 'owner' && (
                    <button
                      type="button"
                      onClick={() => setPlaylistSettingsOpen((prev) => !prev)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-[#322952] bg-[#160F29] hover:bg-[#22173E] text-xs font-medium text-[#DDD6FE]"
                    >
                      <Settings2 className="h-3.5 w-3.5 text-[#C084FC]" aria-hidden="true" />
                      <span>Permisos</span>
                    </button>
                  )}
                </div>
              </div>

              {/* Playlist Hero Header */}
              <div className="rounded-3xl border border-white/12 bg-gradient-to-br from-[#231246] via-[#120B22] to-[#0A0713] p-5 sm:p-6 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-5">
                <div className="flex items-center gap-4 min-w-0">
                  <img
                    src={
                      playlistTracks[0]?.track.coverUrl ||
                      selectedPlaylist.coverUrl ||
                      FALLBACK_ART
                    }
                    alt={selectedPlaylist.name}
                    referrerPolicy="no-referrer"
                    className="h-24 w-24 sm:h-28 sm:w-28 rounded-2xl object-cover border border-white/20 shadow-xl shrink-0"
                  />
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-[#F472B6]">Playlist colaborativa</p>
                    <h2 className="font-display text-2xl sm:text-3xl font-bold text-white truncate">
                      {selectedPlaylist.name}
                    </h2>
                    {selectedPlaylist.description && (
                      <p className="text-xs sm:text-sm text-[#C4B5FD] mt-0.5 line-clamp-2">
                        {selectedPlaylist.description}
                      </p>
                    )}
                    <p className="font-mono text-xs text-[#A79EC4] mt-2">
                      {playlistTracks.length} canciones · {playlistMembers.length || selectedPlaylist.memberUids.length} participantes
                    </p>
                  </div>
                </div>

                {playlistTracks.length > 0 && (
                  <button
                    type="button"
                    onClick={() =>
                      onPlayLocalTrack(
                        playlistTracks[0].track,
                        playlistTracks.map((t) => t.track),
                      )
                    }
                    className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-[#9333EA] hover:bg-[#A855F7] text-xs sm:text-sm font-semibold text-white shrink-0"
                  >
                    <Play className="h-4 w-4 fill-current" aria-hidden="true" />
                    <span>Reproducir aquí</span>
                  </button>
                )}
              </div>

              {/* Owner Playlist Permissions Editor */}
              {myPlaylistRole === 'owner' && playlistSettingsOpen && (
                <div className="rounded-2xl border border-[#432D75] bg-[#170F2B] p-4 flex flex-col gap-3">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <p className="text-xs font-semibold text-white">Permisos de colaboradores</p>
                    <button
                      type="button"
                      onClick={() => {
                        const pid = selectedPlaylist.id;
                        setSelectedPlaylistId(null);
                        void deleteSharedPlaylist(pid);
                        showToast('Playlist compartida eliminada.');
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full border border-[#F87171]/35 bg-[#F87171]/10 text-[11px] font-semibold text-[#FCA5A5]"
                    >
                      <Trash2 className="h-3 w-3" />
                      <span>Eliminar playlist</span>
                    </button>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                    <label className="flex items-center gap-2 text-[#DDD6FE] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={selectedPlaylist.allowMemberReorder}
                        onChange={(e) =>
                          void updateSharedPlaylistSettings(selectedPlaylist.id, {
                            allowMemberReorder: e.target.checked,
                          })
                        }
                        className="accent-[#9333EA]"
                      />
                      <span>Editores pueden reordenar</span>
                    </label>
                    <label className="flex items-center gap-2 text-[#DDD6FE] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={selectedPlaylist.allowMemberDelete}
                        onChange={(e) =>
                          void updateSharedPlaylistSettings(selectedPlaylist.id, {
                            allowMemberDelete: e.target.checked,
                          })
                        }
                        className="accent-[#9333EA]"
                      />
                      <span>Editores pueden borrar cualquier tema</span>
                    </label>
                    <label className="flex items-center gap-2 text-[#DDD6FE] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={selectedPlaylist.allowMemberInvite}
                        onChange={(e) =>
                          void updateSharedPlaylistSettings(selectedPlaylist.id, {
                            allowMemberInvite: e.target.checked,
                          })
                        }
                        className="accent-[#9333EA]"
                      />
                      <span>Miembros pueden invitar amigos</span>
                    </label>
                  </div>
                </div>
              )}

              {/* Participants List + Role Management */}
              <div className="rounded-2xl border border-[#2C204A] bg-[#130C22] p-4 flex flex-col gap-3">
                <p className="text-xs font-semibold text-[#E9D5FF]">
                  Participantes ({playlistMembers.length || selectedPlaylist.memberUids.length})
                </p>
                <div className="flex flex-wrap gap-2">
                  {playlistMembers.map((m) => (
                    <div
                      key={m.uid}
                      className="rounded-full border border-white/12 bg-black/30 pl-1.5 pr-3 py-1 flex items-center gap-2 text-xs"
                    >
                      <AvatarCircle name={m.displayName} photoUrl={m.photoUrl} size="xs" />
                      <span className="font-medium text-white">{m.displayName}</span>
                      {m.role === 'owner' ? (
                        <span className="text-[10px] font-semibold text-[#FDE68A]">Creador</span>
                      ) : myPlaylistRole === 'owner' ? (
                        <div className="flex items-center gap-1">
                          <select
                            value={m.role}
                            onChange={(e) =>
                              void updateSharedPlaylistMemberRole(
                                selectedPlaylist.id,
                                m.uid,
                                e.target.value as 'editor' | 'viewer',
                              )
                            }
                            aria-label={`Rol de ${m.displayName}`}
                            className="bg-transparent text-[10px] text-[#C084FC] focus:outline-none cursor-pointer"
                          >
                            <option value="editor" className="bg-[#120C23]">
                              Editor
                            </option>
                            <option value="viewer" className="bg-[#120C23]">
                              Oyente
                            </option>
                          </select>
                          <button
                            type="button"
                            onClick={() => void removeSharedPlaylistMember(selectedPlaylist.id, m.uid)}
                            aria-label={`Quitar a ${m.displayName}`}
                            className="text-[#8B7FA8] hover:text-[#F87171]"
                          >
                            <X className="h-3 w-3" />
                          </button>
                        </div>
                      ) : (
                        <span className="text-[10px] text-[#C084FC]">
                          {m.role === 'editor' ? 'Editor' : 'Oyente'}
                        </span>
                      )}
                    </div>
                  ))}
                </div>
              </div>

              {/* Collaborative Tracks + Search to Add Songs */}
              <div className="grid grid-cols-1 lg:grid-cols-[1.2fr_0.8fr] gap-5">
                {/* Track List showing WHO added each song + reorder + delete */}
                <div className="rounded-2xl border border-[#2C204A] bg-[#130C22] p-4 sm:p-5 flex flex-col gap-3">
                  <div className="flex items-center justify-between">
                    <h3 className="font-display text-sm font-bold text-white">
                      Canciones de la playlist ({playlistTracks.length})
                    </h3>
                  </div>

                  {playlistTracks.length === 0 ? (
                    <p className="text-xs text-[#8B7FA8] py-8 text-center">
                      Esta playlist está vacía. Añade la primera canción desde el buscador.
                    </p>
                  ) : (
                    <div className="flex flex-col gap-2">
                      {playlistTracks.map((item, idx) => {
                        const canReorder =
                          myPlaylistRole === 'owner' ||
                          (myPlaylistRole === 'editor' && selectedPlaylist.allowMemberReorder);
                        const canDelete =
                          myPlaylistRole === 'owner' ||
                          (myPlaylistRole === 'editor' &&
                            (item.addedByUid === user.uid || selectedPlaylist.allowMemberDelete));

                        return (
                          <div
                            key={item.id}
                            className="rounded-xl border border-white/8 bg-black/25 hover:bg-black/40 px-3 py-2.5 flex items-center justify-between gap-2.5 transition-colors"
                          >
                            <div className="flex items-center gap-3 min-w-0 flex-1">
                              <span className="font-mono text-[11px] text-[#8B7FA8] w-4 shrink-0">
                                {idx + 1}
                              </span>
                              <button
                                type="button"
                                onClick={() =>
                                  onPlayLocalTrack(
                                    item.track,
                                    playlistTracks.map((t) => t.track),
                                  )
                                }
                                className="relative h-10 w-10 rounded-lg overflow-hidden border border-white/15 shrink-0 group"
                              >
                                <img
                                  src={item.track.coverUrl || FALLBACK_ART}
                                  alt=""
                                  referrerPolicy="no-referrer"
                                  className="h-full w-full object-cover"
                                />
                              </button>
                              <div className="min-w-0 flex-1">
                                <p className="text-xs sm:text-sm font-semibold text-white truncate">
                                  {item.track.title}
                                </p>
                                <p className="text-[11px] text-[#A79EC4] truncate">
                                  {item.track.artist}
                                </p>
                                <div className="flex items-center gap-1.5 mt-0.5">
                                  <AvatarCircle
                                    name={item.addedByName}
                                    photoUrl={item.addedByPhotoUrl}
                                    size="xs"
                                  />
                                  <span className="text-[10px] text-[#C084FC] truncate">
                                    Añadida por {item.addedByName}
                                  </span>
                                </div>
                              </div>
                            </div>

                            <div className="flex items-center gap-1 shrink-0">
                              {canReorder && (
                                <>
                                  <button
                                    type="button"
                                    disabled={idx === 0}
                                    onClick={() =>
                                      void reorderSharedPlaylistTracks(
                                        selectedPlaylist.id,
                                        playlistTracks[idx - 1],
                                        item,
                                      )
                                    }
                                    aria-label="Subir canción"
                                    className="p-1.5 rounded-md text-[#A79EC4] hover:text-white disabled:opacity-25"
                                  >
                                    <ArrowUp className="h-3.5 w-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    disabled={idx === playlistTracks.length - 1}
                                    onClick={() =>
                                      void reorderSharedPlaylistTracks(
                                        selectedPlaylist.id,
                                        item,
                                        playlistTracks[idx + 1],
                                      )
                                    }
                                    aria-label="Bajar canción"
                                    className="p-1.5 rounded-md text-[#A79EC4] hover:text-white disabled:opacity-25"
                                  >
                                    <ArrowDown className="h-3.5 w-3.5" />
                                  </button>
                                </>
                              )}
                              {canDelete && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    void removeTrackFromSharedPlaylist(selectedPlaylist, item.id)
                                  }
                                  aria-label={`Eliminar ${item.track.title}`}
                                  className="p-1.5 rounded-md text-[#8B7FA8] hover:text-[#F87171]"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Add Songs Picker */}
                <div className="rounded-2xl border border-[#2C204A] bg-[#130C22] p-4 sm:p-5 flex flex-col gap-3.5">
                  <div>
                    <h3 className="font-display text-sm font-bold text-white">
                      {myPlaylistRole === 'viewer'
                        ? 'Modo solo lectura (Oyente)'
                        : 'Añadir canciones a la playlist'}
                    </h3>
                    <p className="text-xs text-[#A79EC4]">
                      Se evita automáticamente añadir canciones duplicadas.
                    </p>
                  </div>

                  {myPlaylistRole !== 'viewer' && (
                    <>
                      <div className="relative">
                        <Search
                          className="h-4 w-4 text-[#8B7FA8] absolute left-3 top-1/2 -translate-y-1/2"
                          aria-hidden="true"
                        />
                        <input
                          type="search"
                          value={trackSearchQuery}
                          onChange={(e) => setTrackSearchQuery(e.target.value)}
                          placeholder="Buscar canción para añadir..."
                          className="w-full rounded-xl border border-[#322952] bg-[#0B0815] pl-9 pr-3 py-2 text-xs sm:text-sm text-white placeholder:text-[#7D709E] focus:border-[#A855F7] focus:outline-none"
                        />
                      </div>

                      <div className="flex flex-col gap-2 max-h-96 overflow-y-auto">
                        {searchingTracks ? (
                          <p className="text-xs text-[#A79EC4] py-4 text-center">Buscando...</p>
                        ) : (trackSearchQuery.trim().length >= 2
                            ? trackSearchResults
                            : allKnownTracks.slice(0, 10)
                          ).map((tr) => {
                          const alreadyAdded = playlistTracks.some(
                            (item) => item.track.id === tr.id || item.trackId === tr.id,
                          );
                          return (
                            <div
                              key={tr.id}
                              className="rounded-xl border border-white/8 bg-black/25 px-3 py-2 flex items-center justify-between gap-2.5"
                            >
                              <div className="flex items-center gap-2.5 min-w-0">
                                <img
                                  src={tr.coverUrl || FALLBACK_ART}
                                  alt=""
                                  referrerPolicy="no-referrer"
                                  className="h-9 w-9 rounded-md object-cover shrink-0"
                                />
                                <div className="min-w-0">
                                  <p className="text-xs font-semibold text-white truncate">
                                    {tr.title}
                                  </p>
                                  <p className="text-[11px] text-[#A79EC4] truncate">
                                    {tr.artist}
                                  </p>
                                </div>
                              </div>
                              <button
                                type="button"
                                disabled={alreadyAdded}
                                onClick={() =>
                                  void addTrackToSharedPlaylist({
                                    playlist: selectedPlaylist,
                                    track: tr,
                                    user,
                                    currentTracks: playlistTracks,
                                  }).then((res) => {
                                    if (res === 'duplicate') {
                                      showToast(`"${tr.title}" ya estaba en la playlist`, 'err');
                                    } else {
                                      showToast(`"${tr.title}" añadida a "${selectedPlaylist.name}"`);
                                    }
                                  })
                                }
                                className={`px-3 py-1.5 rounded-full text-[11px] font-semibold shrink-0 transition-colors ${
                                  alreadyAdded
                                    ? 'bg-white/10 text-[#6EE7B7]'
                                    : 'bg-[#241645] hover:bg-[#9333EA] text-white'
                                }`}
                              >
                                {alreadyAdded ? 'Añadida' : '+ Añadir'}
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    </>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ===================================================================== */}
      {/* MODAL: CREAR SALA PRIVADA                                             */}
      {/* ===================================================================== */}
      {createRoomOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
          <div
            role="dialog"
            aria-modal="true"
            className="w-full max-w-md rounded-2xl border border-[#322952] bg-[#130F21] p-6 flex flex-col gap-4 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h2 className="font-display text-lg font-bold text-white">
                Crear sala privada
              </h2>
              <button
                type="button"
                onClick={() => setCreateRoomOpen(false)}
                className="p-1.5 rounded-md text-[#A79EC4] hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleCreateRoomSubmit} className="flex flex-col gap-3.5">
              <div className="flex flex-col gap-1">
                <label className="text-xs font-medium text-[#DDD6FE]">Nombre de la sala</label>
                <input
                  type="text"
                  required
                  value={newRoomName}
                  onChange={(e) => setNewRoomName(e.target.value)}
                  placeholder="Ej. Sesión nocturna con amigos"
                  className="rounded-xl border border-[#322952] bg-[#0A0812] px-3 py-2 text-sm text-white focus:border-[#A855F7] focus:outline-none"
                />
              </div>

              <div className="flex flex-col gap-1">
                <label className="text-xs font-medium text-[#DDD6FE]">
                  ¿Quién controla la reproducción?
                </label>
                <select
                  value={newRoomPlaybackPerm}
                  onChange={(e) =>
                    setNewRoomPlaybackPerm(e.target.value as RoomPlaybackPermission)
                  }
                  className="rounded-xl border border-[#322952] bg-[#0A0812] px-3 py-2 text-xs sm:text-sm text-white focus:border-[#A855F7] focus:outline-none"
                >
                  <option value="host_only">Solo yo (Anfitrión)</option>
                  <option value="everyone">Todos los participantes</option>
                </select>
              </div>

              <div className="flex flex-col gap-1">
                <label className="text-xs font-medium text-[#DDD6FE]">
                  ¿Quién puede añadir canciones a la cola?
                </label>
                <select
                  value={newRoomQueuePerm}
                  onChange={(e) => setNewRoomQueuePerm(e.target.value as RoomQueuePermission)}
                  className="rounded-xl border border-[#322952] bg-[#0A0812] px-3 py-2 text-xs sm:text-sm text-white focus:border-[#A855F7] focus:outline-none"
                >
                  <option value="everyone">Todos añaden directamente</option>
                  <option value="suggest_only">Participantes proponen canciones</option>
                  <option value="host_only">Solo el anfitrión</option>
                </select>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setCreateRoomOpen(false)}
                  className="px-4 py-2 rounded-xl border border-white/15 text-xs font-medium text-[#DDD6FE]"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={creatingRoom}
                  className="px-5 py-2 rounded-xl bg-[#9333EA] hover:bg-[#A855F7] text-xs font-semibold text-white"
                >
                  {creatingRoom ? 'Creando...' : 'Crear sala'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* MODAL: CREAR PLAYLIST COMPARTIDA                                      */}
      {/* ===================================================================== */}
      {createPlaylistOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
          <div
            role="dialog"
            aria-modal="true"
            className="w-full max-w-md rounded-2xl border border-[#322952] bg-[#130F21] p-6 flex flex-col gap-4 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h2 className="font-display text-lg font-bold text-white">
                Crear playlist compartida
              </h2>
              <button
                type="button"
                onClick={() => setCreatePlaylistOpen(false)}
                className="p-1.5 rounded-md text-[#A79EC4] hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleCreatePlaylistSubmit} className="flex flex-col gap-3.5">
              <div className="flex flex-col gap-1">
                <label className="text-xs font-medium text-[#DDD6FE]">Nombre</label>
                <input
                  type="text"
                  required
                  value={newPlName}
                  onChange={(e) => setNewPlName(e.target.value)}
                  placeholder="Ej. Temazos para el coche"
                  className="rounded-xl border border-[#322952] bg-[#0A0812] px-3 py-2 text-sm text-white focus:border-[#A855F7] focus:outline-none"
                />
              </div>

              <div className="flex flex-col gap-1">
                <label className="text-xs font-medium text-[#DDD6FE]">Descripción</label>
                <input
                  type="text"
                  value={newPlDesc}
                  onChange={(e) => setNewPlDesc(e.target.value)}
                  placeholder="Descripción breve (opcional)"
                  className="rounded-xl border border-[#322952] bg-[#0A0812] px-3 py-2 text-sm text-white focus:border-[#A855F7] focus:outline-none"
                />
              </div>

              {personalPlaylists.some((p) => p.trackIds.length > 0) && (
                <div className="flex flex-col gap-1">
                  <label className="text-xs font-medium text-[#DDD6FE]">
                    Importar canciones de una lista tuya (opcional)
                  </label>
                  <select
                    value={newPlSeedPersonalId}
                    onChange={(e) => setNewPlSeedPersonalId(e.target.value)}
                    className="rounded-xl border border-[#322952] bg-[#0A0812] px-3 py-2 text-xs sm:text-sm text-white focus:border-[#A855F7] focus:outline-none"
                  >
                    <option value="">Empezar vacía</option>
                    {personalPlaylists
                      .filter((p) => p.trackIds.length > 0)
                      .map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name} ({p.trackIds.length} pistas)
                        </option>
                      ))}
                  </select>
                </div>
              )}

              <div className="flex flex-col gap-2 pt-1 text-xs text-[#DDD6FE]">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={newPlAllowReorder}
                    onChange={(e) => setNewPlAllowReorder(e.target.checked)}
                    className="accent-[#9333EA]"
                  />
                  <span>Editores pueden cambiar el orden</span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={newPlAllowDelete}
                    onChange={(e) => setNewPlAllowDelete(e.target.checked)}
                    className="accent-[#9333EA]"
                  />
                  <span>Editores pueden borrar canciones de otros</span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={newPlAllowInvite}
                    onChange={(e) => setNewPlAllowInvite(e.target.checked)}
                    className="accent-[#9333EA]"
                  />
                  <span>Participantes pueden invitar amigos</span>
                </label>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setCreatePlaylistOpen(false)}
                  className="px-4 py-2 rounded-xl border border-white/15 text-xs font-medium text-[#DDD6FE]"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={creatingPlaylist || !newPlName.trim()}
                  className="px-5 py-2 rounded-xl bg-[#9333EA] hover:bg-[#A855F7] text-xs font-semibold text-white disabled:opacity-50"
                >
                  {creatingPlaylist ? 'Creando...' : 'Crear playlist'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* MODAL: INVITAR AMIGOS A SALA O PLAYLIST                               */}
      {/* ===================================================================== */}
      {inviteModalTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
          <div
            role="dialog"
            aria-modal="true"
            className="w-full max-w-md rounded-2xl border border-[#322952] bg-[#130F21] p-6 flex flex-col gap-4 shadow-2xl"
          >
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <h2 className="font-display text-base font-bold text-white truncate">
                  Invitar amigos a &ldquo;{inviteModalTarget.title}&rdquo;
                </h2>
                <p className="text-xs text-[#A79EC4]">
                  Solo tus amigos aceptados aparecen aquí.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setInviteModalTarget(null)}
                className="p-1.5 rounded-md text-[#A79EC4] hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {inviteModalTarget.kind === 'playlist' && (
              <div className="flex items-center justify-between gap-2 rounded-xl border border-white/10 bg-black/25 px-3 py-2 text-xs">
                <span className="text-[#DDD6FE]">Permiso al invitar:</span>
                <select
                  value={inviteRole}
                  onChange={(e) => setInviteRole(e.target.value as 'editor' | 'viewer')}
                  className="bg-transparent text-[#C084FC] font-semibold focus:outline-none"
                >
                  <option value="editor" className="bg-[#120C23]">
                    Editor (añade canciones)
                  </option>
                  <option value="viewer" className="bg-[#120C23]">
                    Oyente (solo escucha)
                  </option>
                </select>
              </div>
            )}

            {friendships.length === 0 ? (
              <div className="rounded-xl border border-white/10 bg-black/25 p-5 text-center flex flex-col items-center gap-2.5">
                <p className="text-xs text-[#A79EC4]">
                  Todavía no tienes amigos en MeloDix. Agrega amigos con tu código o su correo.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setInviteModalTarget(null);
                    setFriendsDrawerOpen(true);
                  }}
                  className="px-4 py-1.5 rounded-full bg-[#9333EA] text-xs font-semibold text-white"
                >
                  Abrir amigos
                </button>
              </div>
            ) : (
              <div className="flex flex-col gap-2 max-h-64 overflow-y-auto">
                {friendships.map((f) => {
                  const isAlreadyMember = inviteModalTarget.existingUids.includes(f.friendUid);
                  const st = inviteStatusMap[f.friendUid];
                  return (
                    <div
                      key={f.id}
                      className="rounded-xl border border-white/8 bg-black/25 px-3 py-2 flex items-center justify-between gap-2"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <AvatarCircle name={f.friendName} photoUrl={f.friendPhotoUrl} size="sm" />
                        <span className="text-xs font-medium text-white truncate">
                          {f.friendName}
                        </span>
                      </div>
                      {isAlreadyMember ? (
                        <span className="text-[11px] font-medium text-[#6EE7B7]">Ya participa</span>
                      ) : st === 'sent' ? (
                        <span className="text-[11px] font-medium text-[#6EE7B7]">Invitado</span>
                      ) : st === 'pending' ? (
                        <span className="text-[11px] font-medium text-[#C084FC]">Pendiente</span>
                      ) : (
                        <button
                          type="button"
                          disabled={st === 'sending'}
                          onClick={() => void handleSendInviteToFriend(f)}
                          className="px-3 py-1 rounded-full bg-[#9333EA] hover:bg-[#A855F7] text-[11px] font-semibold text-white"
                        >
                          {st === 'sending' ? 'Enviando...' : 'Invitar'}
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
