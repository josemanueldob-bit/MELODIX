/*
 * SPDX-License-Identifier: GPL-3.0-or-later
 * Copyright (C) 2026 Colaboradores de MeloDix
 */

import {
  arrayRemove,
  arrayUnion,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  increment,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import type { User } from 'firebase/auth';
import type {
  FriendDirectoryProfile,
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
import { normalizeMusicGenre, sanitizeFormatLabel } from '../utils/genre';
import { createPlaylistRecord } from '../utils/playerLogic';
import { OperationType, handleFirestoreError } from './firebase';
import { db } from './firestoreDb';
import { syncPlaylistUpsert, syncSavedTrack } from './cloudSync';
import {
  getTogetherClockStats,
  getTogetherServerNowMs,
  isTogetherSocketConnected,
  sendWsPermissionsUpdate,
  sendWsPlaybackUpdate,
  sendWsQueueAdd,
  sendWsQueueApprove,
  sendWsQueueRemove,
  sendWsReaction,
  subscribeTogetherSocket,
} from './togetherSocket';

export { getTogetherClockStats, getTogetherServerNowMs };

const playbackCheckpointTimers = new Map<string, number>();
const lastCheckpointedTrackId = new Map<string, string>();

function scheduleTrackCheckpoint(params: {
  roomId: string;
  uid: string;
  track: Track | null;
  isPlaying: boolean;
  positionSec: number;
}): void {
  const { roomId, uid, track, isPlaying, positionSec } = params;
  const trackKey = `${track?.id ?? '__none__'}|${isPlaying ? 1 : 0}|${Math.floor(Math.max(0, positionSec) / 10)}`;
  if (lastCheckpointedTrackId.get(roomId) === trackKey) return;

  const existingTimer = playbackCheckpointTimers.get(roomId);
  if (existingTimer !== undefined) {
    window.clearTimeout(existingTimer);
  }
  const timerId = window.setTimeout(() => {
    playbackCheckpointTimers.delete(roomId);
    if (lastCheckpointedTrackId.get(roomId) === trackKey) return;
    lastCheckpointedTrackId.set(roomId, trackKey);
    void updateDoc(doc(db, 'togetherRooms', roomId), {
      currentTrack: track ? serializeTrackForCloud(track) : null,
      isPlaying: Boolean(isPlaying),
      positionSec: Math.max(0, Math.min(86400, Number(positionSec) || 0)),
      syncAt: serverTimestamp(),
      syncTimestampMs: Date.now(),
      updatedByUid: uid,
      updatedAt: serverTimestamp(),
    }).catch(() => {
      // Best-effort restart checkpoint; live WS remains authoritative
      lastCheckpointedTrackId.delete(roomId);
    });
  }, 2500);
  playbackCheckpointTimers.set(roomId, timerId);
}

export const ALLOWED_ROOM_REACTIONS = ['🔥', '💜', '🎵', '👏', '🤯', '😢', '🕺', '⚡'] as const;

export function safeId(raw: string, fallback = 'item'): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128);
  return cleaned || fallback;
}

function clip(val: string | undefined, max: number, fallback = ''): string {
  return (val ?? fallback).slice(0, max);
}

function makeShortId(prefix: string): string {
  const ts = Date.now().toString(36);
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}_${ts}${rand}`.slice(0, 28);
}

export async function sha256Hex(text: string): Promise<string> {
  const encoded = new TextEncoder().encode(text);
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const digest = await crypto.subtle.digest('SHA-256', encoded);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  // Fallback deterministic 64-hex hash if crypto.subtle is unavailable
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < encoded.length; i += 1) {
    h1 ^= encoded[i];
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= encoded[i] + i;
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  const part = `${(h1 >>> 0).toString(16).padStart(8, '0')}${(h2 >>> 0).toString(16).padStart(8, '0')}`;
  return (part + part + part + part).slice(0, 64);
}

export async function getUserFriendCode(uidRaw: string): Promise<string> {
  const uid = safeId(uidRaw);
  const hash = await sha256Hex(`melodix_friend_${uid}`);
  return `MDX-${hash.slice(0, 8).toUpperCase()}`;
}

export function friendshipPairId(uidA: string, uidB: string): { pairId: string; uid1: string; uid2: string } {
  const a = safeId(uidA);
  const b = safeId(uidB);
  const [uid1, uid2] = a < b ? [a, b] : [b, a];
  return { pairId: `${uid1}__${uid2}`, uid1, uid2 };
}

function toMs(value: unknown, fallback = Date.now()): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (
    value &&
    typeof value === 'object' &&
    'toMillis' in value &&
    typeof (value as { toMillis: () => number }).toMillis === 'function'
  ) {
    return (value as { toMillis: () => number }).toMillis();
  }
  return fallback;
}

function reportTogetherListenerError(
  label: string,
  err: Error,
  onError?: (err: Error) => void,
) {
  const code = (err as { code?: unknown }).code;
  const isPerm = code === 'permission-denied' || err.message.toLowerCase().includes('permission');
  if (isPerm && onError) {
    console.warn(`${label} (reglas de Firestore pendientes):`, err.message);
  } else {
    console.error(`${label}:`, err);
  }
  onError?.(err);
}

export function serializeTrackForCloud(track: Track): Record<string, unknown> {
  const id = safeId(track.id, 'trk');
  const title = clip((track.title || '').trim() || 'Sin título', 240, 'Sin título');
  const artist = clip((track.artist || '').trim() || 'Artista', 200, 'Artista');
  const album = clip((track.album || track.title || 'Álbum').trim(), 200, 'Álbum');
  const genre = clip(normalizeMusicGenre(track.genre, track), 80, 'Música');
  const durationSec = Math.max(0, Math.min(36000, Math.round(Number(track.durationSec) || 180)));
  const year = Math.max(1900, Math.min(2100, Math.round(Number(track.year) || new Date().getFullYear())));
  const sourceType: Track['sourceType'] =
    track.sourceType === 'synth' || track.sourceType === 'local' ? track.sourceType : 'stream';

  const out: Record<string, unknown> = {
    id,
    title,
    artist,
    album,
    genre,
    durationSec,
    year,
    sourceType,
    formatLabel: clip(sanitizeFormatLabel(track.formatLabel), 60, 'Streaming'),
    sampleRateLabel: clip((track.sampleRateLabel || 'Audio HD').trim(), 60, 'Audio HD'),
  };

  if (track.canonicalId?.trim()) out.canonicalId = clip(track.canonicalId.trim(), 128);
  if (track.artistBrowseId?.trim()) out.artistBrowseId = clip(track.artistBrowseId.trim(), 120);
  const cleanCoverUrl = track.coverUrl?.trim() ?? '';
  if (/^https?:\/\//i.test(cleanCoverUrl)) out.coverUrl = clip(cleanCoverUrl, 600);
  const cleanStreamUrl = track.streamUrl?.trim() ?? '';
  if (/^https?:\/\//i.test(cleanStreamUrl)) out.streamUrl = clip(cleanStreamUrl, 2048);
  if (track.ytVideoId?.trim()) out.ytVideoId = clip(track.ytVideoId.trim(), 40);
  if (track.streamProvider?.trim()) out.streamProvider = clip(track.streamProvider.trim(), 40);
  if (typeof track.isPreview === 'boolean') out.isPreview = track.isPreview;
  if (Array.isArray(track.collaborators) && track.collaborators.length > 0) {
    out.collaborators = track.collaborators
      .filter((c): c is string => typeof c === 'string' && c.trim().length > 0)
      .slice(0, 12)
      .map((c) => clip(c.trim(), 80));
  }
  return out;
}

function hydrateCloudTrack(raw: unknown): Track | null {
  if (!raw || typeof raw !== 'object') return null;
  const d = raw as Record<string, unknown>;
  if (typeof d.id !== 'string' || typeof d.title !== 'string' || typeof d.artist !== 'string') {
    return null;
  }
  const album = typeof d.album === 'string' ? d.album : d.title;
  return {
    id: d.id,
    ...(typeof d.canonicalId === 'string' ? { canonicalId: d.canonicalId } : {}),
    title: d.title,
    artist: d.artist,
    ...(Array.isArray(d.collaborators)
      ? { collaborators: d.collaborators.filter((c): c is string => typeof c === 'string') }
      : {}),
    ...(typeof d.artistBrowseId === 'string' ? { artistBrowseId: d.artistBrowseId } : {}),
    album,
    genre: normalizeMusicGenre(typeof d.genre === 'string' ? d.genre : undefined, {
      title: d.title,
      artist: d.artist,
      album,
    }),
    durationSec: typeof d.durationSec === 'number' ? d.durationSec : 180,
    year: typeof d.year === 'number' ? d.year : new Date().getFullYear(),
    ...(typeof d.coverUrl === 'string' ? { coverUrl: d.coverUrl } : {}),
    sourceType:
      d.sourceType === 'synth' || d.sourceType === 'local' ? d.sourceType : 'stream',
    ...(typeof d.streamUrl === 'string' ? { streamUrl: d.streamUrl } : {}),
    ...(typeof d.ytVideoId === 'string' ? { ytVideoId: d.ytVideoId } : {}),
    ...(typeof d.streamProvider === 'string'
      ? { streamProvider: d.streamProvider as Track['streamProvider'] }
      : { streamProvider: 'YouTube Music' }),
    isPreview: typeof d.isPreview === 'boolean' ? d.isPreview : false,
    formatLabel: sanitizeFormatLabel(typeof d.formatLabel === 'string' ? d.formatLabel : undefined),
    sampleRateLabel:
      typeof d.sampleRateLabel === 'string' ? d.sampleRateLabel : 'Audio HD · Completa',
  };
}

const FRIEND_IDENTITY_CACHE_KEY = 'melodix_friend_identity_sig_v1';

export async function publishFriendIdentity(user: User): Promise<string> {
  const uid = safeId(user.uid);
  const code = await getUserFriendCode(uid);
  const displayName = clip(
    user.displayName?.trim() || user.email?.split('@')[0] || 'Oyente MeloDix',
    80,
    'Oyente MeloDix',
  );
  const photoUrl = user.photoURL?.trim() ? clip(user.photoURL.trim(), 600) : undefined;
  const emailLower = user.email?.trim().toLowerCase() ?? '';
  const signature = `${uid}|${displayName}|${photoUrl ?? ''}|${emailLower}`;

  try {
    if (typeof localStorage !== 'undefined' && localStorage.getItem(FRIEND_IDENTITY_CACHE_KEY) === signature) {
      return code;
    }
  } catch {
    // Ignore storage access errors
  }

  let ok = true;
  const codePath = `friendCodes/${code}`;
  const codeRef = doc(db, 'friendCodes', code);
  try {
    try {
      await updateDoc(codeRef, {
        displayName,
        ...(photoUrl ? { photoUrl } : {}),
        updatedAt: serverTimestamp(),
      });
    } catch {
      await setDoc(codeRef, {
        code,
        uid,
        displayName,
        ...(photoUrl ? { photoUrl } : {}),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    ok = false;
    console.warn(`No se pudo publicar friendCode en ${codePath}:`, error);
  }

  if (emailLower) {
    const emailHash = await sha256Hex(emailLower);
    const emailRef = doc(db, 'emailHandles', emailHash);
    try {
      try {
        await updateDoc(emailRef, {
          displayName,
          ...(photoUrl ? { photoUrl } : {}),
          updatedAt: serverTimestamp(),
        });
      } catch {
        await setDoc(emailRef, {
          id: emailHash,
          uid,
          displayName,
          ...(photoUrl ? { photoUrl } : {}),
          updatedAt: serverTimestamp(),
        });
      }
    } catch (error) {
      ok = false;
      console.warn('No se pudo publicar emailHandle:', error);
    }
  }

  if (ok) {
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(FRIEND_IDENTITY_CACHE_KEY, signature);
      }
    } catch {
      // Ignore storage write errors
    }
  }

  return code;
}

export async function lookupUserForFriend(rawQuery: string): Promise<FriendDirectoryProfile | null> {
  const trimmed = rawQuery.trim();
  if (!trimmed) return null;

  if (trimmed.includes('@')) {
    const hash = await sha256Hex(trimmed.toLowerCase());
    const path = `emailHandles/${hash}`;
    try {
      const snap = await getDoc(doc(db, 'emailHandles', hash));
      if (!snap.exists()) return null;
      const d = snap.data();
      if (typeof d.uid !== 'string' || typeof d.displayName !== 'string') return null;
      return {
        uid: d.uid,
        displayName: d.displayName,
        ...(typeof d.photoUrl === 'string' ? { photoUrl: d.photoUrl } : {}),
        friendCode: await getUserFriendCode(d.uid),
      };
    } catch (error) {
      handleFirestoreError(error, OperationType.GET, path);
    }
  }

  const normalizedCode = trimmed.toUpperCase();
  if (!/^[a-zA-Z0-9_-]{4,32}$/.test(normalizedCode)) return null;
  const path = `friendCodes/${normalizedCode}`;
  try {
    const snap = await getDoc(doc(db, 'friendCodes', normalizedCode));
    if (!snap.exists()) return null;
    const d = snap.data();
    if (typeof d.uid !== 'string' || typeof d.displayName !== 'string') return null;
    return {
      uid: d.uid,
      displayName: d.displayName,
      ...(typeof d.photoUrl === 'string' ? { photoUrl: d.photoUrl } : {}),
      friendCode: normalizedCode,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function sendFriendRequest(
  user: User,
  target: FriendDirectoryProfile,
): Promise<'sent' | 'accepted_mutual' | 'already_friends' | 'already_pending'> {
  const myUid = safeId(user.uid);
  const targetUid = safeId(target.uid);
  if (myUid === targetUid) {
    throw new Error('No puedes enviarte una solicitud de amistad a ti mismo.');
  }

  const { pairId } = friendshipPairId(myUid, targetUid);
  try {
    const existingFriend = await getDoc(doc(db, 'friendships', pairId));
    if (existingFriend.exists()) {
      return 'already_friends';
    }
  } catch {
    // Proceed to friend request creation (server rules enforce !areFriends)
  }

  // Check if the other user already sent us a pending request -> auto accept
  const reverseId = `${targetUid}__${myUid}`;
  const reverseRef = doc(db, 'friendRequests', reverseId);
  try {
    const reverseSnap = await getDoc(reverseRef);
    if (reverseSnap.exists() && reverseSnap.data().status === 'pending') {
      const rd = reverseSnap.data();
      await acceptFriendRequest(user, {
        id: reverseId,
        fromUid: targetUid,
        fromName: typeof rd.fromName === 'string' ? rd.fromName : target.displayName,
        fromPhotoUrl: typeof rd.fromPhotoUrl === 'string' ? rd.fromPhotoUrl : target.photoUrl,
        toUid: myUid,
        toName: typeof rd.toName === 'string' ? rd.toName : (user.displayName || 'Oyente MeloDix'),
        toPhotoUrl: user.photoURL || undefined,
        status: 'pending',
        createdAtMs: toMs(rd.createdAt),
      });
      return 'accepted_mutual';
    }
  } catch {
    // Proceed to normal request creation
  }

  const reqId = `${myUid}__${targetUid}`;
  const path = `friendRequests/${reqId}`;
  const ref = doc(db, 'friendRequests', reqId);
  const myName = clip(
    user.displayName?.trim() || user.email?.split('@')[0] || 'Oyente MeloDix',
    80,
    'Oyente MeloDix',
  );
  const myPhoto = user.photoURL?.trim() ? clip(user.photoURL.trim(), 600) : undefined;
  const toName = clip(target.displayName || 'Oyente MeloDix', 80, 'Oyente MeloDix');
  const toPhoto = target.photoUrl?.trim() ? clip(target.photoUrl.trim(), 600) : undefined;

  try {
    const existing = await getDoc(ref);
    if (existing.exists()) {
      const st = existing.data().status;
      if (st === 'pending') return 'already_pending';
      await updateDoc(ref, {
        status: 'pending',
        fromName: myName,
        ...(myPhoto ? { fromPhotoUrl: myPhoto } : {}),
        updatedAt: serverTimestamp(),
      });
      return 'sent';
    }

    await setDoc(ref, {
      id: reqId,
      fromUid: myUid,
      fromName: myName,
      ...(myPhoto ? { fromPhotoUrl: myPhoto } : {}),
      toUid: targetUid,
      toName,
      ...(toPhoto ? { toPhotoUrl: toPhoto } : {}),
      status: 'pending',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return 'sent';
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function acceptFriendRequest(user: User, req: FriendRequestRecord): Promise<void> {
  const myUid = safeId(user.uid);
  const otherUid = safeId(req.fromUid);
  const { pairId, uid1, uid2 } = friendshipPairId(myUid, otherUid);
  const myName = clip(
    user.displayName?.trim() || user.email?.split('@')[0] || req.toName || 'Oyente MeloDix',
    80,
    'Oyente MeloDix',
  );
  const myPhoto = user.photoURL?.trim() ? clip(user.photoURL.trim(), 600) : req.toPhotoUrl;
  const otherName = clip(req.fromName || 'Amigo MeloDix', 80, 'Amigo MeloDix');
  const otherPhoto = req.fromPhotoUrl;

  const isMeFirst = uid1 === myUid;
  const user1Name = isMeFirst ? myName : otherName;
  const user1PhotoUrl = isMeFirst ? myPhoto : otherPhoto;
  const user2Name = isMeFirst ? otherName : myName;
  const user2PhotoUrl = isMeFirst ? otherPhoto : myPhoto;

  const batch = writeBatch(db);
  batch.update(doc(db, 'friendRequests', safeId(req.id)), {
    status: 'accepted',
    updatedAt: serverTimestamp(),
  });
  batch.set(doc(db, 'friendships', pairId), {
    id: pairId,
    uid1,
    uid2,
    memberUids: [uid1, uid2],
    user1Name,
    ...(user1PhotoUrl ? { user1PhotoUrl: clip(user1PhotoUrl, 600) } : {}),
    user2Name,
    ...(user2PhotoUrl ? { user2PhotoUrl: clip(user2PhotoUrl, 600) } : {}),
    createdBy: myUid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `friendships/${pairId}`);
  }
}

export async function declineFriendRequest(requestId: string): Promise<void> {
  const path = `friendRequests/${requestId}`;
  try {
    await updateDoc(doc(db, 'friendRequests', requestId), {
      status: 'declined',
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function removeFriendship(pairId: string): Promise<void> {
  const path = `friendships/${pairId}`;
  try {
    await deleteDoc(doc(db, 'friendships', pairId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export function subscribeFriendships(
  uidRaw: string,
  onData: (friends: FriendshipRecord[]) => void,
  onError?: (err: Error) => void,
): Unsubscribe {
  const uid = safeId(uidRaw);
  const q = query(
    collection(db, 'friendships'),
    where('memberUids', 'array-contains', uid),
    limit(100),
  );
  return onSnapshot(
    q,
    (snap) => {
      const list: FriendshipRecord[] = [];
      snap.forEach((docSnap) => {
        const d = docSnap.data();
        if (typeof d.uid1 !== 'string' || typeof d.uid2 !== 'string') return;
        const amFirst = d.uid1 === uid;
        list.push({
          id: docSnap.id,
          uid1: d.uid1,
          uid2: d.uid2,
          friendUid: amFirst ? d.uid2 : d.uid1,
          friendName: amFirst
            ? typeof d.user2Name === 'string'
              ? d.user2Name
              : 'Amigo'
            : typeof d.user1Name === 'string'
              ? d.user1Name
              : 'Amigo',
          friendPhotoUrl: amFirst
            ? typeof d.user2PhotoUrl === 'string'
              ? d.user2PhotoUrl
              : undefined
            : typeof d.user1PhotoUrl === 'string'
              ? d.user1PhotoUrl
              : undefined,
          createdAtMs: toMs(d.createdAt),
        });
      });
      list.sort((a, b) => a.friendName.localeCompare(b.friendName, 'es'));
      onData(list);
    },
    (err) => {
      reportTogetherListenerError('Error suscribiendo amistades', err, onError);
    },
  );
}

export function subscribeIncomingFriendRequests(
  uidRaw: string,
  onData: (requests: FriendRequestRecord[]) => void,
  onError?: (err: Error) => void,
): Unsubscribe {
  const uid = safeId(uidRaw);
  const q = query(
    collection(db, 'friendRequests'),
    where('toUid', '==', uid),
    limit(50),
  );
  return onSnapshot(
    q,
    (snap) => {
      const list: FriendRequestRecord[] = [];
      snap.forEach((docSnap) => {
        const d = docSnap.data();
        if (d.status !== 'pending') return;
        list.push({
          id: docSnap.id,
          fromUid: String(d.fromUid ?? ''),
          fromName: String(d.fromName ?? 'Oyente MeloDix'),
          ...(typeof d.fromPhotoUrl === 'string' ? { fromPhotoUrl: d.fromPhotoUrl } : {}),
          toUid: String(d.toUid ?? ''),
          toName: String(d.toName ?? ''),
          ...(typeof d.toPhotoUrl === 'string' ? { toPhotoUrl: d.toPhotoUrl } : {}),
          status: 'pending',
          createdAtMs: toMs(d.createdAt),
        });
      });
      list.sort((a, b) => b.createdAtMs - a.createdAtMs);
      onData(list);
    },
    (err) => {
      reportTogetherListenerError('Error suscribiendo solicitudes entrantes', err, onError);
    },
  );
}

export function subscribeOutgoingFriendRequests(
  uidRaw: string,
  onData: (requests: FriendRequestRecord[]) => void,
  onError?: (err: Error) => void,
): Unsubscribe {
  const uid = safeId(uidRaw);
  const q = query(
    collection(db, 'friendRequests'),
    where('fromUid', '==', uid),
    limit(50),
  );
  return onSnapshot(
    q,
    (snap) => {
      const list: FriendRequestRecord[] = [];
      snap.forEach((docSnap) => {
        const d = docSnap.data();
        if (d.status !== 'pending') return;
        list.push({
          id: docSnap.id,
          fromUid: String(d.fromUid ?? ''),
          fromName: String(d.fromName ?? ''),
          toUid: String(d.toUid ?? ''),
          toName: String(d.toName ?? 'Oyente MeloDix'),
          ...(typeof d.toPhotoUrl === 'string' ? { toPhotoUrl: d.toPhotoUrl } : {}),
          status: 'pending',
          createdAtMs: toMs(d.createdAt),
        });
      });
      onData(list);
    },
    (err) => {
      reportTogetherListenerError('Error suscribiendo solicitudes enviadas', err, onError);
    },
  );
}

export function subscribeIncomingInvites(
  uidRaw: string,
  onData: (invites: TogetherInviteRecord[]) => void,
  onError?: (err: Error) => void,
): Unsubscribe {
  const uid = safeId(uidRaw);
  const q = query(
    collection(db, 'togetherInvites'),
    where('toUid', '==', uid),
    limit(50),
  );
  return onSnapshot(
    q,
    (snap) => {
      const list: TogetherInviteRecord[] = [];
      snap.forEach((docSnap) => {
        const d = docSnap.data();
        if (d.status !== 'pending') return;
        if (d.kind !== 'room' && d.kind !== 'playlist') return;
        list.push({
          id: docSnap.id,
          kind: d.kind,
          targetId: String(d.targetId ?? ''),
          targetTitle: String(d.targetTitle ?? ''),
          fromUid: String(d.fromUid ?? ''),
          fromName: String(d.fromName ?? 'Amigo'),
          ...(typeof d.fromPhotoUrl === 'string' ? { fromPhotoUrl: d.fromPhotoUrl } : {}),
          toUid: String(d.toUid ?? ''),
          role:
            d.role === 'editor' || d.role === 'viewer' ? d.role : 'participant',
          status: 'pending',
          createdAtMs: toMs(d.createdAt),
        });
      });
      list.sort((a, b) => b.createdAtMs - a.createdAtMs);
      onData(list);
    },
    (err) => {
      reportTogetherListenerError('Error suscribiendo invitaciones Together', err, onError);
    },
  );
}

export async function sendTogetherInvite(params: {
  user: User;
  friend: FriendshipRecord;
  kind: 'room' | 'playlist';
  targetId: string;
  targetTitle: string;
  role: 'participant' | 'editor' | 'viewer';
}): Promise<'sent' | 'already_pending'> {
  const { user, friend, kind, targetId, targetTitle, role } = params;
  const fromUid = safeId(user.uid);
  const toUid = safeId(friend.friendUid);
  const cleanTargetId = safeId(targetId);
  const inviteId = `${toUid}__${kind}__${cleanTargetId}`;
  const path = `togetherInvites/${inviteId}`;
  const ref = doc(db, 'togetherInvites', inviteId);

  const fromName = clip(
    user.displayName?.trim() || user.email?.split('@')[0] || 'Oyente MeloDix',
    80,
    'Oyente MeloDix',
  );
  const fromPhoto = user.photoURL?.trim() ? clip(user.photoURL.trim(), 600) : undefined;
  const cleanTitle = clip(targetTitle.trim() || 'MeloDix Together', 120, 'MeloDix Together');

  try {
    const existing = await getDoc(ref);
    if (existing.exists()) {
      if (existing.data().status === 'pending') {
        return 'already_pending';
      }
      await updateDoc(ref, {
        status: 'pending',
        role,
        targetTitle: cleanTitle,
        fromName,
        ...(fromPhoto ? { fromPhotoUrl: fromPhoto } : {}),
        updatedAt: serverTimestamp(),
      });
      return 'sent';
    }

    await setDoc(ref, {
      id: inviteId,
      kind,
      targetId: cleanTargetId,
      targetTitle: cleanTitle,
      fromUid,
      fromName,
      ...(fromPhoto ? { fromPhotoUrl: fromPhoto } : {}),
      toUid,
      role,
      status: 'pending',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return 'sent';
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function acceptTogetherInvite(
  user: User,
  invite: TogetherInviteRecord,
): Promise<void> {
  const uid = safeId(user.uid);
  const displayName = clip(
    user.displayName?.trim() || user.email?.split('@')[0] || 'Oyente MeloDix',
    80,
    'Oyente MeloDix',
  );
  const photoUrl = user.photoURL?.trim() ? clip(user.photoURL.trim(), 600) : undefined;
  const inviteRef = doc(db, 'togetherInvites', invite.id);

  if (invite.kind === 'playlist') {
    const playlistRef = doc(db, 'sharedPlaylists', invite.targetId);
    const memberRef = doc(db, 'sharedPlaylists', invite.targetId, 'members', uid);
    const batch = writeBatch(db);
    batch.update(inviteRef, { status: 'accepted', updatedAt: serverTimestamp() });
    batch.update(playlistRef, {
      memberUids: arrayUnion(uid),
      updatedAt: serverTimestamp(),
    });
    batch.set(memberRef, {
      uid,
      displayName,
      ...(photoUrl ? { photoUrl } : {}),
      role: invite.role === 'viewer' ? 'viewer' : 'editor',
      joinedAt: serverTimestamp(),
    });
    try {
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `sharedPlaylists/${invite.targetId}`);
    }
    return;
  }

  const roomRef = doc(db, 'togetherRooms', invite.targetId);
  const partRef = doc(db, 'togetherRooms', invite.targetId, 'participants', uid);
  const batch = writeBatch(db);
  batch.update(inviteRef, { status: 'accepted', updatedAt: serverTimestamp() });
  batch.update(roomRef, {
    memberUids: arrayUnion(uid),
    updatedAt: serverTimestamp(),
  });
  batch.set(partRef, {
    uid,
    displayName,
    ...(photoUrl ? { photoUrl } : {}),
    role: 'guest',
    isOnline: true,
    lastSeen: serverTimestamp(),
    lastSeenMs: Date.now(),
  });
  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `togetherRooms/${invite.targetId}`);
  }
}

export async function declineTogetherInvite(inviteId: string): Promise<void> {
  const path = `togetherInvites/${inviteId}`;
  try {
    await updateDoc(doc(db, 'togetherInvites', inviteId), {
      status: 'declined',
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

// =======================
// B. PLAYLISTS COMPARTIDAS
// =======================

export function subscribeSharedPlaylists(
  uidRaw: string,
  onData: (playlists: SharedPlaylistRecord[]) => void,
  onError?: (err: Error) => void,
): Unsubscribe {
  const uid = safeId(uidRaw);
  const q = query(
    collection(db, 'sharedPlaylists'),
    where('memberUids', 'array-contains', uid),
    limit(40),
  );
  return onSnapshot(
    q,
    (snap) => {
      const list: SharedPlaylistRecord[] = [];
      snap.forEach((docSnap) => {
        const d = docSnap.data();
        if (typeof d.name !== 'string' || typeof d.ownerId !== 'string') return;
        list.push({
          id: docSnap.id,
          name: d.name,
          description: typeof d.description === 'string' ? d.description : '',
          ownerId: d.ownerId,
          ownerName: typeof d.ownerName === 'string' ? d.ownerName : 'Creador',
          ...(typeof d.ownerPhotoUrl === 'string' ? { ownerPhotoUrl: d.ownerPhotoUrl } : {}),
          memberUids: Array.isArray(d.memberUids)
            ? d.memberUids.filter((m): m is string => typeof m === 'string')
            : [d.ownerId],
          allowMemberReorder: d.allowMemberReorder !== false,
          allowMemberDelete: d.allowMemberDelete === true,
          allowMemberInvite: d.allowMemberInvite !== false,
          trackCount: typeof d.trackCount === 'number' ? d.trackCount : 0,
          ...(typeof d.coverUrl === 'string' ? { coverUrl: d.coverUrl } : {}),
          createdAtMs: toMs(d.createdAt),
          updatedAtMs: toMs(d.updatedAt),
        });
      });
      list.sort((a, b) => b.updatedAtMs - a.updatedAtMs);
      onData(list);
    },
    (err) => {
      reportTogetherListenerError('Error suscribiendo playlists compartidas', err, onError);
    },
  );
}

export function subscribeSharedPlaylistDetails(
  playlistId: string,
  callbacks: {
    onMembers: (members: SharedPlaylistMember[]) => void;
    onTracks: (tracks: SharedPlaylistTrack[]) => void;
    onError?: (err: Error) => void;
  },
): () => void {
  const pid = safeId(playlistId);
  const unsubMembers = onSnapshot(
    query(collection(db, 'sharedPlaylists', pid, 'members'), limit(30)),
    (snap) => {
      const list: SharedPlaylistMember[] = [];
      snap.forEach((docSnap) => {
        const d = docSnap.data();
        list.push({
          uid: docSnap.id,
          displayName: typeof d.displayName === 'string' ? d.displayName : 'Participante',
          ...(typeof d.photoUrl === 'string' ? { photoUrl: d.photoUrl } : {}),
          role:
            d.role === 'owner' || d.role === 'viewer' ? d.role : 'editor',
          joinedAtMs: toMs(d.joinedAt),
        });
      });
      list.sort((a, b) => (a.role === 'owner' ? -1 : b.role === 'owner' ? 1 : a.joinedAtMs - b.joinedAtMs));
      callbacks.onMembers(list);
    },
    (err) => callbacks.onError?.(err),
  );

  const unsubTracks = onSnapshot(
    query(collection(db, 'sharedPlaylists', pid, 'tracks'), limit(250)),
    (snap) => {
      const list: SharedPlaylistTrack[] = [];
      snap.forEach((docSnap) => {
        const d = docSnap.data();
        const hydrated = hydrateCloudTrack(d.track);
        if (!hydrated) return;
        list.push({
          id: docSnap.id,
          trackId: typeof d.trackId === 'string' ? d.trackId : hydrated.id,
          track: hydrated,
          orderIndex: typeof d.orderIndex === 'number' ? d.orderIndex : 0,
          addedByUid: typeof d.addedByUid === 'string' ? d.addedByUid : '',
          addedByName: typeof d.addedByName === 'string' ? d.addedByName : 'Participante',
          ...(typeof d.addedByPhotoUrl === 'string' ? { addedByPhotoUrl: d.addedByPhotoUrl } : {}),
          addedAtMs: toMs(d.addedAt),
        });
      });
      list.sort((a, b) => a.orderIndex - b.orderIndex || a.addedAtMs - b.addedAtMs);
      callbacks.onTracks(list);
    },
    (err) => callbacks.onError?.(err),
  );

  return () => {
    unsubMembers();
    unsubTracks();
  };
}

export async function createSharedPlaylist(params: {
  user: User;
  name: string;
  description: string;
  allowMemberReorder?: boolean;
  allowMemberDelete?: boolean;
  allowMemberInvite?: boolean;
  initialTracks?: Track[];
}): Promise<string> {
  const {
    user,
    name,
    description,
    allowMemberReorder = true,
    allowMemberDelete = false,
    allowMemberInvite = true,
    initialTracks = [],
  } = params;
  const uid = safeId(user.uid);
  const playlistId = makeShortId('sp');
  const displayName = clip(
    user.displayName?.trim() || user.email?.split('@')[0] || 'Creador MeloDix',
    80,
    'Creador MeloDix',
  );
  const photoUrl = user.photoURL?.trim() ? clip(user.photoURL.trim(), 600) : undefined;

  const uniqueTracks: Track[] = [];
  const seen = new Set<string>();
  for (const t of initialTracks) {
    const tid = safeId(t.id);
    if (!seen.has(tid)) {
      seen.add(tid);
      uniqueTracks.push(t);
    }
    if (uniqueTracks.length >= 100) break;
  }

  const coverUrl = uniqueTracks.find((t) => t.coverUrl)?.coverUrl;

  const batch = writeBatch(db);
  batch.set(doc(db, 'sharedPlaylists', playlistId), {
    id: playlistId,
    name: clip(name.trim() || 'Playlist colaborativa', 100, 'Playlist colaborativa'),
    description: clip(description.trim() || 'Lista compartida en MeloDix Together', 240, ''),
    ownerId: uid,
    ownerName: displayName,
    ...(photoUrl ? { ownerPhotoUrl: photoUrl } : {}),
    memberUids: [uid],
    allowMemberReorder: Boolean(allowMemberReorder),
    allowMemberDelete: Boolean(allowMemberDelete),
    allowMemberInvite: Boolean(allowMemberInvite),
    trackCount: uniqueTracks.length,
    ...(coverUrl ? { coverUrl: clip(coverUrl, 600) } : {}),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  batch.set(doc(db, 'sharedPlaylists', playlistId, 'members', uid), {
    uid,
    displayName,
    ...(photoUrl ? { photoUrl } : {}),
    role: 'owner',
    joinedAt: serverTimestamp(),
  });

  uniqueTracks.forEach((tr, idx) => {
    const cloudTrack = serializeTrackForCloud(tr);
    const tid = String(cloudTrack.id);
    batch.set(doc(db, 'sharedPlaylists', playlistId, 'tracks', tid), {
      id: tid,
      trackId: tid,
      track: cloudTrack,
      orderIndex: (idx + 1) * 1000,
      addedByUid: uid,
      addedByName: displayName,
      ...(photoUrl ? { addedByPhotoUrl: photoUrl } : {}),
      addedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  });

  try {
    await batch.commit();
    return playlistId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `sharedPlaylists/${playlistId}`);
  }
}

export async function updateSharedPlaylistSettings(
  playlistId: string,
  patch: Partial<
    Pick<
      SharedPlaylistRecord,
      'name' | 'description' | 'allowMemberReorder' | 'allowMemberDelete' | 'allowMemberInvite'
    >
  >,
): Promise<void> {
  const pid = safeId(playlistId);
  const payload: Record<string, unknown> = { updatedAt: serverTimestamp() };
  if (typeof patch.name === 'string') payload.name = clip(patch.name.trim() || 'Playlist', 100);
  if (typeof patch.description === 'string') payload.description = clip(patch.description.trim(), 240);
  if (typeof patch.allowMemberReorder === 'boolean') payload.allowMemberReorder = patch.allowMemberReorder;
  if (typeof patch.allowMemberDelete === 'boolean') payload.allowMemberDelete = patch.allowMemberDelete;
  if (typeof patch.allowMemberInvite === 'boolean') payload.allowMemberInvite = patch.allowMemberInvite;

  try {
    await updateDoc(doc(db, 'sharedPlaylists', pid), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `sharedPlaylists/${pid}`);
  }
}

export async function updateSharedPlaylistMemberRole(
  playlistId: string,
  memberUid: string,
  role: Exclude<SharedPlaylistRole, 'owner'>,
): Promise<void> {
  const pid = safeId(playlistId);
  const uid = safeId(memberUid);
  try {
    await updateDoc(doc(db, 'sharedPlaylists', pid, 'members', uid), { role });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `sharedPlaylists/${pid}/members/${uid}`);
  }
}

export async function removeSharedPlaylistMember(
  playlistId: string,
  memberUid: string,
): Promise<void> {
  const pid = safeId(playlistId);
  const uid = safeId(memberUid);
  const batch = writeBatch(db);
  batch.delete(doc(db, 'sharedPlaylists', pid, 'members', uid));
  batch.update(doc(db, 'sharedPlaylists', pid), {
    memberUids: arrayRemove(uid),
    updatedAt: serverTimestamp(),
  });
  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `sharedPlaylists/${pid}/members/${uid}`);
  }
}

export async function deleteSharedPlaylist(playlistId: string): Promise<void> {
  const pid = safeId(playlistId);
  const drainSubcollection = async (sub: string) => {
    while (true) {
      const snap = await getDocs(query(collection(db, 'sharedPlaylists', pid, sub), limit(350)));
      if (snap.empty) break;
      const batch = writeBatch(db);
      snap.forEach((d) => batch.delete(d.ref));
      await batch.commit();
      if (snap.size < 350) break;
    }
  };
  try {
    await drainSubcollection('tracks');
    await drainSubcollection('members');
    await deleteDoc(doc(db, 'sharedPlaylists', pid));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `sharedPlaylists/${pid}`);
  }
}

export async function addTrackToSharedPlaylist(params: {
  playlist: SharedPlaylistRecord;
  track: Track;
  user: User;
  currentTracks: SharedPlaylistTrack[];
}): Promise<'added' | 'duplicate'> {
  const { playlist, track, user, currentTracks } = params;
  const pid = safeId(playlist.id);
  const cloudTrack = serializeTrackForCloud(track);
  const tid = String(cloudTrack.id);

  if (currentTracks.some((item) => item.trackId === tid || item.id === tid)) {
    return 'duplicate';
  }

  const trackRef = doc(db, 'sharedPlaylists', pid, 'tracks', tid);
  let existing;
  try {
    existing = await getDoc(trackRef);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `sharedPlaylists/${pid}/tracks/${tid}`);
  }
  if (existing.exists()) {
    return 'duplicate';
  }

  const maxOrder = currentTracks.reduce((mx, t) => Math.max(mx, t.orderIndex), 0);
  const uid = safeId(user.uid);
  const displayName = clip(
    user.displayName?.trim() || user.email?.split('@')[0] || 'Oyente MeloDix',
    80,
    'Oyente MeloDix',
  );
  const photoUrl = user.photoURL?.trim() ? clip(user.photoURL.trim(), 600) : undefined;

  const batch = writeBatch(db);
  batch.set(trackRef, {
    id: tid,
    trackId: tid,
    track: cloudTrack,
    orderIndex: maxOrder + 1000,
    addedByUid: uid,
    addedByName: displayName,
    ...(photoUrl ? { addedByPhotoUrl: photoUrl } : {}),
    addedAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  const parentPatch: Record<string, unknown> = {
    trackCount: increment(1),
    updatedAt: serverTimestamp(),
  };
  if (!playlist.coverUrl && typeof cloudTrack.coverUrl === 'string') {
    parentPatch.coverUrl = cloudTrack.coverUrl;
  }
  batch.update(doc(db, 'sharedPlaylists', pid), parentPatch);

  try {
    await batch.commit();
    return 'added';
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `sharedPlaylists/${pid}/tracks/${tid}`);
  }
}

export async function reorderSharedPlaylistTracks(
  playlistId: string,
  first: SharedPlaylistTrack,
  second: SharedPlaylistTrack,
): Promise<void> {
  const pid = safeId(playlistId);
  const batch = writeBatch(db);
  batch.update(doc(db, 'sharedPlaylists', pid, 'tracks', first.id), {
    orderIndex: second.orderIndex === first.orderIndex ? first.orderIndex + 1 : second.orderIndex,
    updatedAt: serverTimestamp(),
  });
  batch.update(doc(db, 'sharedPlaylists', pid, 'tracks', second.id), {
    orderIndex: first.orderIndex,
    updatedAt: serverTimestamp(),
  });
  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `sharedPlaylists/${pid}/tracks`);
  }
}

export async function removeTrackFromSharedPlaylist(
  playlist: SharedPlaylistRecord,
  trackDocId: string,
): Promise<void> {
  const pid = safeId(playlist.id);
  const tid = safeId(trackDocId);
  const batch = writeBatch(db);
  batch.delete(doc(db, 'sharedPlaylists', pid, 'tracks', tid));
  batch.update(doc(db, 'sharedPlaylists', pid), {
    trackCount: increment(-1),
    updatedAt: serverTimestamp(),
  });
  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `sharedPlaylists/${pid}/tracks/${tid}`);
  }
}

export async function saveSharedPlaylistToPersonalLibrary(params: {
  user: User | null;
  sharedPlaylist: SharedPlaylistRecord;
  sharedTracks: SharedPlaylistTrack[];
  existingPlaylists: Playlist[];
  existingSavedTracks: Track[];
  favoriteIds: string[];
  onApplyLocal: (nextPlaylist: Playlist, newTracks: Track[], isUpdate: boolean) => void;
}): Promise<{ savedPlaylist: Playlist; addedTracksCount: number; totalUniqueCount: number }> {
  const {
    user,
    sharedPlaylist,
    sharedTracks,
    existingPlaylists,
    existingSavedTracks,
    favoriteIds,
    onApplyLocal,
  } = params;

  const targetId = `sp_${safeId(sharedPlaylist.id)}`;
  const existing = existingPlaylists.find(
    (p) => p.id === targetId || p.name.trim().toLowerCase() === sharedPlaylist.name.trim().toLowerCase(),
  );

  const uniqueTrackMap = new Map<string, Track>();
  for (const item of sharedTracks) {
    if (!uniqueTrackMap.has(item.track.id)) {
      uniqueTrackMap.set(item.track.id, item.track);
    }
  }
  const uniqueTracks = Array.from(uniqueTrackMap.values());
  const existingTrackIdSet = new Set(existingSavedTracks.map((t) => t.id));
  const newTracksToSave = uniqueTracks.filter((t) => !existingTrackIdSet.has(t.id));

  let savedPlaylist: Playlist;
  let isUpdate = false;
  if (existing) {
    isUpdate = true;
    const mergedTrackIds = Array.from(
      new Set([...existing.trackIds, ...uniqueTracks.map((t) => t.id)]),
    );
    savedPlaylist = {
      ...existing,
      trackIds: mergedTrackIds,
      description: sharedPlaylist.description || existing.description,
    };
  } else {
    const created = createPlaylistRecord(
      sharedPlaylist.name,
      sharedPlaylist.description || `Guardada desde MeloDix Together (${sharedPlaylist.ownerName})`,
    );
    savedPlaylist = {
      id: targetId,
      name: created ? created.name : sharedPlaylist.name,
      description: created ? created.description : sharedPlaylist.description,
      trackIds: uniqueTracks.map((t) => t.id),
      createdAt: Date.now(),
    };
  }

  onApplyLocal(savedPlaylist, newTracksToSave, isUpdate);

  if (user) {
    const favSet = new Set(favoriteIds);
    await syncPlaylistUpsert(user.uid, savedPlaylist, !isUpdate);
    await Promise.all(
      newTracksToSave.map((t) => syncSavedTrack(user.uid, t, favSet.has(t.id))),
    );
  }

  return {
    savedPlaylist,
    addedTracksCount: newTracksToSave.length,
    totalUniqueCount: savedPlaylist.trackIds.length,
  };
}

// =======================
// A. ESCUCHAR JUNTOS (SALAS)
// =======================

export function subscribeTogetherRooms(
  uidRaw: string,
  onData: (rooms: TogetherRoomRecord[]) => void,
  onError?: (err: Error) => void,
): Unsubscribe {
  const uid = safeId(uidRaw);
  const q = query(
    collection(db, 'togetherRooms'),
    where('memberUids', 'array-contains', uid),
    limit(25),
  );
  return onSnapshot(
    q,
    (snap) => {
      const list: TogetherRoomRecord[] = [];
      snap.forEach((docSnap) => {
        const d = docSnap.data();
        if (typeof d.name !== 'string' || typeof d.ownerId !== 'string') return;
        list.push({
          id: docSnap.id,
          name: d.name,
          ownerId: d.ownerId,
          ownerName: typeof d.ownerName === 'string' ? d.ownerName : 'Anfitrión',
          ...(typeof d.ownerPhotoUrl === 'string' ? { ownerPhotoUrl: d.ownerPhotoUrl } : {}),
          memberUids: Array.isArray(d.memberUids)
            ? d.memberUids.filter((m): m is string => typeof m === 'string')
            : [d.ownerId],
          ...(typeof d.sourcePlaylistId === 'string' ? { sourcePlaylistId: d.sourcePlaylistId } : {}),
          ...(typeof d.sourcePlaylistName === 'string'
            ? { sourcePlaylistName: d.sourcePlaylistName }
            : {}),
          playbackPermission: d.playbackPermission === 'everyone' ? 'everyone' : 'host_only',
          queuePermission:
            d.queuePermission === 'everyone' || d.queuePermission === 'suggest_only'
              ? d.queuePermission
              : 'host_only',
          isActive: d.isActive !== false,
          currentTrack: hydrateCloudTrack(d.currentTrack),
          isPlaying: d.isPlaying === true,
          positionSec: typeof d.positionSec === 'number' ? d.positionSec : 0,
          syncTimestampMs: typeof d.syncTimestampMs === 'number' ? d.syncTimestampMs : toMs(d.syncAt),
          ...(typeof d.updatedByUid === 'string' ? { updatedByUid: d.updatedByUid } : {}),
          createdAtMs: toMs(d.createdAt),
          updatedAtMs: toMs(d.updatedAt),
        });
      });
      list.sort((a, b) => Number(b.isActive) - Number(a.isActive) || b.updatedAtMs - a.updatedAtMs);
      onData(list);
    },
    (err) => {
      reportTogetherListenerError('Error suscribiendo salas Together', err, onError);
    },
  );
}

export function subscribeRoomLive(
  roomId: string,
  callbacks: {
    onRoom: (room: TogetherRoomRecord | null) => void;
    onParticipants: (participants: TogetherParticipant[]) => void;
    onQueue: (items: TogetherQueueItem[]) => void;
    onReactions: (reactions: TogetherReaction[]) => void;
    onConnectionChange?: (connected: boolean) => void;
    onError?: (err: Error) => void;
  },
  options?: {
    user?: User | null;
    seedRoom?: TogetherRoomRecord | null;
    seedQueue?: TogetherQueueItem[];
  },
): () => void {
  const rid = safeId(roomId);
  let firestoreUnsub: (() => void) | null = null;
  let wsUnsub: (() => void) | null = null;
  let disposed = false;

  const stopFirestore = () => {
    if (firestoreUnsub) {
      firestoreUnsub();
      firestoreUnsub = null;
    }
  };

  const startFirestore = () => {
    if (disposed || firestoreUnsub) return;
    const unsubRoom = onSnapshot(
      doc(db, 'togetherRooms', rid),
      (docSnap) => {
      if (!docSnap.exists()) {
        callbacks.onRoom(null);
        return;
      }
      const d = docSnap.data();
      callbacks.onRoom({
        id: docSnap.id,
        name: String(d.name ?? 'Sala Together'),
        ownerId: String(d.ownerId ?? ''),
        ownerName: String(d.ownerName ?? 'Anfitrión'),
        ...(typeof d.ownerPhotoUrl === 'string' ? { ownerPhotoUrl: d.ownerPhotoUrl } : {}),
        memberUids: Array.isArray(d.memberUids)
          ? d.memberUids.filter((m): m is string => typeof m === 'string')
          : [],
        ...(typeof d.sourcePlaylistId === 'string' ? { sourcePlaylistId: d.sourcePlaylistId } : {}),
        ...(typeof d.sourcePlaylistName === 'string'
          ? { sourcePlaylistName: d.sourcePlaylistName }
          : {}),
        playbackPermission: d.playbackPermission === 'everyone' ? 'everyone' : 'host_only',
        queuePermission:
          d.queuePermission === 'everyone' || d.queuePermission === 'suggest_only'
            ? d.queuePermission
            : 'host_only',
        isActive: d.isActive !== false,
        currentTrack: hydrateCloudTrack(d.currentTrack),
        isPlaying: d.isPlaying === true,
        positionSec: typeof d.positionSec === 'number' ? d.positionSec : 0,
        syncTimestampMs: typeof d.syncTimestampMs === 'number' ? d.syncTimestampMs : toMs(d.syncAt),
        ...(typeof d.updatedByUid === 'string' ? { updatedByUid: d.updatedByUid } : {}),
        createdAtMs: toMs(d.createdAt),
        updatedAtMs: toMs(d.updatedAt),
      });
    },
    (err) => callbacks.onError?.(err),
  );

  const unsubParticipants = onSnapshot(
    query(collection(db, 'togetherRooms', rid, 'participants'), limit(25)),
    (snap) => {
      const now = Date.now();
      const list: TogetherParticipant[] = [];
      snap.forEach((docSnap) => {
        const d = docSnap.data();
        const lastSeenMs = typeof d.lastSeenMs === 'number' ? d.lastSeenMs : toMs(d.lastSeen);
        list.push({
          uid: docSnap.id,
          displayName: typeof d.displayName === 'string' ? d.displayName : 'Participante',
          ...(typeof d.photoUrl === 'string' ? { photoUrl: d.photoUrl } : {}),
          role: d.role === 'host' ? 'host' : 'guest',
          isOnline: d.isOnline === true && now - lastSeenMs < 75_000,
          lastSeenMs,
        });
      });
      list.sort((a, b) => Number(b.isOnline) - Number(a.isOnline) || (a.role === 'host' ? -1 : 1));
      callbacks.onParticipants(list);
    },
    (err) => callbacks.onError?.(err),
  );

  const unsubQueue = onSnapshot(
    query(collection(db, 'togetherRooms', rid, 'queue'), limit(160)),
    (snap) => {
      const list: TogetherQueueItem[] = [];
      snap.forEach((docSnap) => {
        const d = docSnap.data();
        const hydrated = hydrateCloudTrack(d.track);
        if (!hydrated) return;
        list.push({
          id: docSnap.id,
          trackId: typeof d.trackId === 'string' ? d.trackId : hydrated.id,
          track: hydrated,
          status: d.status === 'suggested' ? 'suggested' : 'queued',
          orderIndex: typeof d.orderIndex === 'number' ? d.orderIndex : 0,
          addedByUid: typeof d.addedByUid === 'string' ? d.addedByUid : '',
          addedByName: typeof d.addedByName === 'string' ? d.addedByName : 'Participante',
          ...(typeof d.addedByPhotoUrl === 'string' ? { addedByPhotoUrl: d.addedByPhotoUrl } : {}),
          createdAtMs: toMs(d.createdAt),
        });
      });
      list.sort((a, b) => a.orderIndex - b.orderIndex || a.createdAtMs - b.createdAtMs);
      callbacks.onQueue(list);
    },
    (err) => callbacks.onError?.(err),
  );

  const unsubReactions = onSnapshot(
    query(
      collection(db, 'togetherRooms', rid, 'reactions'),
      orderBy('createdAtMs', 'desc'),
      limit(30),
    ),
    (snap) => {
      const list: TogetherReaction[] = [];
      snap.forEach((docSnap) => {
        const d = docSnap.data();
        if (typeof d.emoji !== 'string') return;
        list.push({
          id: docSnap.id,
          uid: String(d.uid ?? ''),
          displayName: String(d.displayName ?? ''),
          emoji: d.emoji,
          createdAtMs: typeof d.createdAtMs === 'number' ? d.createdAtMs : toMs(d.createdAt),
        });
      });
      list.sort((a, b) => b.createdAtMs - a.createdAtMs);
      callbacks.onReactions(list);
    },
    (err) => callbacks.onError?.(err),
  );

    firestoreUnsub = () => {
      unsubRoom();
      unsubParticipants();
      unsubQueue();
      unsubReactions();
    };
  };

  if (options?.user) {
    wsUnsub = subscribeTogetherSocket(
      rid,
      options.user,
      {
        onRoom: callbacks.onRoom,
        onParticipants: callbacks.onParticipants,
        onQueue: callbacks.onQueue,
        onReactions: callbacks.onReactions,
        onConnectionChange: (connected) => {
          if (connected) {
            stopFirestore();
          } else {
            startFirestore();
          }
          callbacks.onConnectionChange?.(connected);
        },
        onFallback: () => {
          startFirestore();
        },
      },
      {
        room: options.seedRoom ?? null,
        queue: options.seedQueue ?? [],
      },
    );
  } else {
    startFirestore();
  }

  return () => {
    disposed = true;
    const pendingCheckpoint = playbackCheckpointTimers.get(rid);
    if (pendingCheckpoint !== undefined) {
      window.clearTimeout(pendingCheckpoint);
      playbackCheckpointTimers.delete(rid);
    }
    wsUnsub?.();
    stopFirestore();
  };
}

export async function createTogetherRoom(params: {
  user: User;
  name: string;
  playbackPermission?: RoomPlaybackPermission;
  queuePermission?: RoomQueuePermission;
  initialTrack?: Track | null;
  queueTracks?: Track[];
  sourcePlaylist?: SharedPlaylistRecord | null;
}): Promise<string> {
  const {
    user,
    name,
    playbackPermission = 'host_only',
    queuePermission = 'everyone',
    initialTrack = null,
    queueTracks = [],
    sourcePlaylist = null,
  } = params;

  const uid = safeId(user.uid);
  const roomId = makeShortId('rm');
  const displayName = clip(
    user.displayName?.trim() || user.email?.split('@')[0] || 'Anfitrión MeloDix',
    80,
    'Anfitrión MeloDix',
  );
  const photoUrl = user.photoURL?.trim() ? clip(user.photoURL.trim(), 600) : undefined;
  const nowMs = Date.now();

  const dedupedQueue: Track[] = [];
  const seen = new Set<string>();
  for (const t of queueTracks) {
    const tid = safeId(t.id);
    if (!seen.has(tid)) {
      seen.add(tid);
      dedupedQueue.push(t);
    }
    if (dedupedQueue.length >= 80) break;
  }

  const starterTrack = initialTrack ?? dedupedQueue[0] ?? null;
  const serializedStarter = starterTrack ? serializeTrackForCloud(starterTrack) : null;

  const batch = writeBatch(db);
  batch.set(doc(db, 'togetherRooms', roomId), {
    id: roomId,
    name: clip(name.trim() || 'Sala de escucha', 100, 'Sala de escucha'),
    ownerId: uid,
    ownerName: displayName,
    ...(photoUrl ? { ownerPhotoUrl: photoUrl } : {}),
    memberUids: [uid],
    ...(sourcePlaylist ? { sourcePlaylistId: safeId(sourcePlaylist.id) } : {}),
    ...(sourcePlaylist ? { sourcePlaylistName: clip(sourcePlaylist.name, 100) } : {}),
    playbackPermission,
    queuePermission,
    isActive: true,
    currentTrack: serializedStarter,
    isPlaying: Boolean(serializedStarter),
    positionSec: 0,
    syncAt: serverTimestamp(),
    syncTimestampMs: nowMs,
    updatedByUid: uid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  batch.set(doc(db, 'togetherRooms', roomId, 'participants', uid), {
    uid,
    displayName,
    ...(photoUrl ? { photoUrl } : {}),
    role: 'host',
    isOnline: true,
    lastSeen: serverTimestamp(),
    lastSeenMs: nowMs,
  });

  dedupedQueue.forEach((tr, idx) => {
    const itemId = makeShortId('qi');
    const cloudTrack = serializeTrackForCloud(tr);
    batch.set(doc(db, 'togetherRooms', roomId, 'queue', itemId), {
      id: itemId,
      trackId: String(cloudTrack.id),
      track: cloudTrack,
      status: 'queued',
      orderIndex: (idx + 1) * 1000,
      addedByUid: uid,
      addedByName: displayName,
      ...(photoUrl ? { addedByPhotoUrl: photoUrl } : {}),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  });

  try {
    await batch.commit();
    return roomId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `togetherRooms/${roomId}`);
  }
}

export async function updateRoomPlaybackState(params: {
  roomId: string;
  uid: string;
  track: Track | null;
  isPlaying: boolean;
  positionSec: number;
}): Promise<void> {
  const rid = safeId(params.roomId);
  const uid = safeId(params.uid);
  const positionSec = Math.max(0, Math.min(86400, Number(params.positionSec) || 0));

  // Real-time fast path: broadcast through WebSocket without spending Firestore writes
  if (
    sendWsPlaybackUpdate({
      roomId: rid,
      track: params.track,
      isPlaying: Boolean(params.isPlaying),
      positionSec,
    })
  ) {
    // Only persist a debounced checkpoint when the track itself changes (survives server restarts)
    scheduleTrackCheckpoint({
      roomId: rid,
      uid,
      track: params.track,
      isPlaying: Boolean(params.isPlaying),
      positionSec,
    });
    return;
  }

  const nowMs = Date.now();
  try {
    await updateDoc(doc(db, 'togetherRooms', rid), {
      currentTrack: params.track ? serializeTrackForCloud(params.track) : null,
      isPlaying: Boolean(params.isPlaying),
      positionSec,
      syncAt: serverTimestamp(),
      syncTimestampMs: nowMs,
      updatedByUid: uid,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `togetherRooms/${rid}`);
  }
}

export async function updateRoomPermissions(params: {
  roomId: string;
  uid: string;
  playbackPermission?: RoomPlaybackPermission;
  queuePermission?: RoomQueuePermission;
  isActive?: boolean;
}): Promise<void> {
  const rid = safeId(params.roomId);
  const uid = safeId(params.uid);
  const payload: Record<string, unknown> = {
    updatedByUid: uid,
    updatedAt: serverTimestamp(),
  };
  if (params.playbackPermission) payload.playbackPermission = params.playbackPermission;
  if (params.queuePermission) payload.queuePermission = params.queuePermission;
  if (typeof params.isActive === 'boolean') payload.isActive = params.isActive;
  try {
    await updateDoc(doc(db, 'togetherRooms', rid), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `togetherRooms/${rid}`);
  }
  sendWsPermissionsUpdate({
    roomId: rid,
    playbackPermission: params.playbackPermission,
    queuePermission: params.queuePermission,
    isActive: params.isActive,
  });
}

export async function updateRoomPresence(
  roomId: string,
  user: User,
  role: 'host' | 'guest',
  isOnline: boolean,
): Promise<void> {
  const rid = safeId(roomId);
  // WebSocket handles live presence automatically via socket lifecycle
  if (isTogetherSocketConnected(rid)) return;
  const uid = safeId(user.uid);
  const displayName = clip(
    user.displayName?.trim() || user.email?.split('@')[0] || 'Oyente MeloDix',
    80,
    'Oyente MeloDix',
  );
  const photoUrl = user.photoURL?.trim() ? clip(user.photoURL.trim(), 600) : undefined;
  const ref = doc(db, 'togetherRooms', rid, 'participants', uid);
  const patch = {
    displayName,
    ...(photoUrl ? { photoUrl } : {}),
    isOnline,
    lastSeen: serverTimestamp(),
    lastSeenMs: Date.now(),
  };
  try {
    try {
      await updateDoc(ref, patch);
    } catch {
      await setDoc(ref, {
        uid,
        role,
        ...patch,
      });
    }
  } catch {
    // Presence updates are best-effort
  }
}

export async function addTrackToRoomQueue(params: {
  room: TogetherRoomRecord;
  track: Track;
  user: User;
  currentQueue: TogetherQueueItem[];
  asSuggestion?: boolean;
}): Promise<'queued' | 'suggested'> {
  const { room, track, user, currentQueue, asSuggestion = false } = params;
  const rid = safeId(room.id);
  const uid = safeId(user.uid);
  const isHost = room.ownerId === uid;
  const status: 'queued' | 'suggested' =
    asSuggestion || (!isHost && room.queuePermission === 'suggest_only') ? 'suggested' : 'queued';

  const maxOrder = currentQueue.reduce((mx, item) => Math.max(mx, item.orderIndex), 0);
  const itemId = makeShortId('qi');
  const cloudTrack = serializeTrackForCloud(track);
  const displayName = clip(
    user.displayName?.trim() || user.email?.split('@')[0] || 'Oyente MeloDix',
    80,
    'Oyente MeloDix',
  );
  const photoUrl = user.photoURL?.trim() ? clip(user.photoURL.trim(), 600) : undefined;

  const sanitizedWsTrack = hydrateCloudTrack(cloudTrack) ?? track;
  const wsItem: TogetherQueueItem = {
    id: itemId,
    trackId: String(cloudTrack.id),
    track: sanitizedWsTrack,
    status,
    orderIndex: maxOrder + 1000,
    addedByUid: uid,
    addedByName: displayName,
    ...(photoUrl ? { addedByPhotoUrl: photoUrl } : {}),
    createdAtMs: Date.now(),
  };
  const persistQueueDoc = () =>
    setDoc(doc(db, 'togetherRooms', rid, 'queue', itemId), {
      id: itemId,
      trackId: String(cloudTrack.id),
      track: cloudTrack,
      status,
      orderIndex: maxOrder + 1000,
      addedByUid: uid,
      addedByName: displayName,
      ...(photoUrl ? { addedByPhotoUrl: photoUrl } : {}),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

  if (sendWsQueueAdd(rid, wsItem)) {
    // Keep a best-effort durable copy in Firestore so queue survives server restarts
    void persistQueueDoc().catch(() => {});
    return status;
  }

  try {
    await persistQueueDoc();
    return status;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `togetherRooms/${rid}/queue/${itemId}`);
  }
}

export async function approveRoomSuggestion(roomId: string, itemId: string): Promise<void> {
  const rid = safeId(roomId);
  const qid = safeId(itemId);
  const persist = () =>
    updateDoc(doc(db, 'togetherRooms', rid, 'queue', qid), {
      status: 'queued',
      updatedAt: serverTimestamp(),
    });
  if (sendWsQueueApprove(rid, qid)) {
    void persist().catch(() => {});
    return;
  }
  try {
    await persist();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `togetherRooms/${rid}/queue/${qid}`);
  }
}

export async function removeRoomQueueItem(roomId: string, itemId: string): Promise<void> {
  const rid = safeId(roomId);
  const qid = safeId(itemId);
  const persist = () => deleteDoc(doc(db, 'togetherRooms', rid, 'queue', qid));
  if (sendWsQueueRemove(rid, qid)) {
    void persist().catch(() => {});
    return;
  }
  try {
    await persist();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `togetherRooms/${rid}/queue/${qid}`);
  }
}

export async function sendRoomReaction(roomId: string, user: User, emoji: string): Promise<void> {
  const rid = safeId(roomId);
  const uid = safeId(user.uid);
  const reactionId = makeShortId('rx');
  if (sendWsReaction(rid, reactionId, emoji)) return;
  const displayName = clip(
    user.displayName?.trim() || user.email?.split('@')[0] || 'Oyente MeloDix',
    80,
    'Oyente MeloDix',
  );
  try {
    await setDoc(doc(db, 'togetherRooms', rid, 'reactions', reactionId), {
      id: reactionId,
      uid,
      displayName,
      emoji,
      createdAt: serverTimestamp(),
      createdAtMs: Date.now(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `togetherRooms/${rid}/reactions/${reactionId}`);
  }
}

export async function leaveTogetherRoom(roomId: string, uidRaw: string): Promise<void> {
  const rid = safeId(roomId);
  const uid = safeId(uidRaw);
  const batch = writeBatch(db);
  batch.delete(doc(db, 'togetherRooms', rid, 'participants', uid));
  batch.update(doc(db, 'togetherRooms', rid), {
    memberUids: arrayRemove(uid),
    updatedAt: serverTimestamp(),
  });
  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `togetherRooms/${rid}`);
  }
}

export async function deleteTogetherRoom(roomId: string): Promise<void> {
  const rid = safeId(roomId);
  const drainSubcollection = async (sub: string) => {
    while (true) {
      const snap = await getDocs(query(collection(db, 'togetherRooms', rid, sub), limit(350)));
      if (snap.empty) break;
      const batch = writeBatch(db);
      snap.forEach((d) => batch.delete(d.ref));
      await batch.commit();
      if (snap.size < 350) break;
    }
  };
  try {
    await drainSubcollection('participants');
    await drainSubcollection('queue');
    await drainSubcollection('reactions');
    await deleteDoc(doc(db, 'togetherRooms', rid));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `togetherRooms/${rid}`);
  }
}
