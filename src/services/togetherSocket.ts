/*
 * SPDX-License-Identifier: GPL-3.0-or-later
 * Copyright (C) 2026 Colaboradores de MeloDix
 */

import type { User } from 'firebase/auth';
import type {
  RoomPlaybackPermission,
  RoomQueuePermission,
  TogetherParticipant,
  TogetherQueueItem,
  TogetherReaction,
  TogetherRoomRecord,
  Track,
} from '../types/music';
import { isCapacitorNative } from './platform';

export interface TogetherWsCallbacks {
  onRoom: (room: TogetherRoomRecord | null) => void;
  onParticipants: (participants: TogetherParticipant[]) => void;
  onQueue: (items: TogetherQueueItem[]) => void;
  onReactions: (reactions: TogetherReaction[]) => void;
  onConnectionChange?: (connected: boolean) => void;
  onFallback?: () => void;
}

interface ClockSample {
  rttMs: number;
  offsetMs: number;
  atMs: number;
}

interface RoomSession {
  roomId: string;
  user: User;
  subscribers: Set<TogetherWsCallbacks>;
  room: TogetherRoomRecord | null;
  participants: TogetherParticipant[];
  queue: TogetherQueueItem[];
  reactions: TogetherReaction[];
  seedRoom?: TogetherRoomRecord | null;
  seedQueue?: TogetherQueueItem[];
  ws: WebSocket | null;
  connected: boolean;
  closed: boolean;
  permanentError: boolean;
  reconnectAttempts: number;
  reconnectTimer: number | null;
  pingTimer: number | null;
  calibTimers: number[];
  openTimeoutTimer: number | null;
  fallbackFired: boolean;
  clockSamples: ClockSample[];
  clockOffsetMs: number;
  bestRttMs: number | null;
}

const activeSessions = new Map<string, RoomSession>();

function getWebSocketUrl(): string | null {
  if (typeof window === 'undefined' || isCapacitorNative()) return null;
  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${protocol}//${window.location.host}/ws/together`;
}

function clearTimers(session: RoomSession): void {
  if (session.reconnectTimer !== null) {
    window.clearTimeout(session.reconnectTimer);
    session.reconnectTimer = null;
  }
  if (session.pingTimer !== null) {
    window.clearInterval(session.pingTimer);
    session.pingTimer = null;
  }
  if (session.calibTimers.length > 0) {
    for (const tid of session.calibTimers) {
      window.clearTimeout(tid);
    }
    session.calibTimers = [];
  }
  if (session.openTimeoutTimer !== null) {
    window.clearTimeout(session.openTimeoutTimer);
    session.openTimeoutTimer = null;
  }
}

function recordClockSample(session: RoomSession, clientTs: number, serverTs: number): void {
  const recvMs = Date.now();
  const rttMs = recvMs - clientTs;
  if (!Number.isFinite(rttMs) || rttMs < 0 || rttMs > 5000) return;
  const offsetMs = serverTs + rttMs / 2 - recvMs;
  if (!Number.isFinite(offsetMs)) return;
  session.clockSamples = [...session.clockSamples, { rttMs, offsetMs, atMs: recvMs }].slice(-6);
  // Pick the lowest-RTT sample (NTP best-sample heuristic) for tightest clock estimate
  let best = session.clockSamples[0];
  for (let i = 1; i < session.clockSamples.length; i += 1) {
    if (session.clockSamples[i].rttMs < best.rttMs) best = session.clockSamples[i];
  }
  session.clockOffsetMs = Math.round(best.offsetMs);
  session.bestRttMs = Math.round(best.rttMs);
}

function sendClockPing(session: RoomSession): void {
  if (session.ws && session.ws.readyState === WebSocket.OPEN) {
    sendOnSession(session, { type: 'ping', clientTs: Date.now() });
  }
}

function scheduleClockCalibration(session: RoomSession): void {
  for (const tid of session.calibTimers) {
    window.clearTimeout(tid);
  }
  session.calibTimers = [];
  sendClockPing(session);
  for (const delay of [350, 900]) {
    const tid = window.setTimeout(() => {
      sendClockPing(session);
    }, delay);
    session.calibTimers.push(tid);
  }
}

function notifyConnection(session: RoomSession, connected: boolean): void {
  session.connected = connected;
  for (const sub of session.subscribers) {
    sub.onConnectionChange?.(connected);
  }
}

function triggerFallback(session: RoomSession): void {
  if (session.fallbackFired || session.closed) return;
  session.fallbackFired = true;
  for (const sub of session.subscribers) {
    sub.onFallback?.();
  }
}

function emitState(
  session: RoomSession,
  kind: 'all' | 'room' | 'participants' | 'queue' | 'reactions',
): void {
  for (const sub of session.subscribers) {
    if (kind === 'all' || kind === 'room') sub.onRoom(session.room);
    if (kind === 'all' || kind === 'participants') sub.onParticipants(session.participants);
    if (kind === 'all' || kind === 'queue') sub.onQueue(session.queue);
    if (kind === 'all' || kind === 'reactions') sub.onReactions(session.reactions);
  }
}

function sendOnSession(session: RoomSession, payload: Record<string, unknown>): boolean {
  if (!session.ws || session.ws.readyState !== WebSocket.OPEN) return false;
  try {
    session.ws.send(JSON.stringify(payload));
    return true;
  } catch {
    return false;
  }
}

function connectSession(session: RoomSession): void {
  if (session.closed) return;
  const wsUrl = getWebSocketUrl();
  if (!wsUrl || typeof WebSocket === 'undefined') {
    triggerFallback(session);
    return;
  }

  clearTimers(session);
  let ws: WebSocket;
  try {
    ws = new WebSocket(wsUrl);
  } catch {
    triggerFallback(session);
    return;
  }
  session.ws = ws;

  session.openTimeoutTimer = window.setTimeout(() => {
    session.openTimeoutTimer = null;
    if (!session.connected && !session.closed) {
      triggerFallback(session);
    }
  }, 2500);

  ws.onopen = () => {
    if (session.closed || session.ws !== ws) {
      ws.close();
      return;
    }
    if (session.openTimeoutTimer !== null) {
      window.clearTimeout(session.openTimeoutTimer);
      session.openTimeoutTimer = null;
    }
    session.reconnectAttempts = 0;

    void session.user
      .getIdToken()
      .then((idToken) => {
        if (session.closed || session.ws !== ws || ws.readyState !== WebSocket.OPEN) return;
        sendOnSession(session, {
          type: 'room:join',
          roomId: session.roomId,
          idToken,
          user: {
            displayName:
              session.user.displayName?.trim() ||
              session.user.email?.split('@')[0] ||
              'Oyente MeloDix',
            ...(session.user.photoURL ? { photoUrl: session.user.photoURL } : {}),
          },
          ...(session.seedRoom ? { seedRoom: session.seedRoom } : {}),
          ...(session.seedQueue ? { seedQueue: session.seedQueue } : {}),
        });
      })
      .catch(() => {
        triggerFallback(session);
      });

    session.pingTimer = window.setInterval(() => {
      sendClockPing(session);
    }, 25_000);
  };

  ws.onmessage = (event) => {
    if (session.closed || session.ws !== ws) return;
    let msg: Record<string, unknown>;
    try {
      msg = JSON.parse(String(event.data)) as Record<string, unknown>;
    } catch {
      return;
    }
    const type = typeof msg.type === 'string' ? msg.type : '';

    if (type === 'pong') {
      if (typeof msg.clientTs === 'number' && typeof msg.ts === 'number') {
        recordClockSample(session, msg.clientTs, msg.ts);
      }
      return;
    }

    if (type === 'room:init') {
      session.room = (msg.room as TogetherRoomRecord | null) ?? null;
      session.seedRoom = session.room;
      session.participants = Array.isArray(msg.participants)
        ? (msg.participants as TogetherParticipant[])
        : [];
      session.queue = Array.isArray(msg.queue) ? (msg.queue as TogetherQueueItem[]) : [];
      session.seedQueue = session.queue;
      session.reactions = Array.isArray(msg.reactions)
        ? (msg.reactions as TogetherReaction[])
        : [];
      if (typeof msg.serverNowMs === 'number' && session.clockSamples.length === 0) {
        session.clockOffsetMs = Math.round(msg.serverNowMs - Date.now());
      }
      session.permanentError = false;
      notifyConnection(session, true);
      scheduleClockCalibration(session);
      emitState(session, 'all');
      return;
    }

    if (type === 'presence:update') {
      session.participants = Array.isArray(msg.participants)
        ? (msg.participants as TogetherParticipant[])
        : [];
      emitState(session, 'participants');
      return;
    }

    if (type === 'playback:state' && session.room) {
      session.room = {
        ...session.room,
        currentTrack:
          msg.currentTrack === null
            ? null
            : ((msg.currentTrack as Track | undefined) ?? session.room.currentTrack),
        isPlaying: msg.isPlaying === true,
        positionSec: typeof msg.positionSec === 'number' ? msg.positionSec : session.room.positionSec,
        syncTimestampMs:
          typeof msg.syncTimestampMs === 'number' ? msg.syncTimestampMs : Date.now(),
        updatedByUid:
          typeof msg.updatedByUid === 'string' ? msg.updatedByUid : session.room.updatedByUid,
        updatedAtMs: Date.now(),
      };
      emitState(session, 'room');
      return;
    }

    if (type === 'room:meta' && session.room) {
      session.room = {
        ...session.room,
        ...(msg.playbackPermission === 'everyone' || msg.playbackPermission === 'host_only'
          ? { playbackPermission: msg.playbackPermission }
          : {}),
        ...(msg.queuePermission === 'everyone' ||
        msg.queuePermission === 'host_only' ||
        msg.queuePermission === 'suggest_only'
          ? { queuePermission: msg.queuePermission }
          : {}),
        ...(typeof msg.isActive === 'boolean' ? { isActive: msg.isActive } : {}),
        updatedAtMs: Date.now(),
      };
      emitState(session, 'room');
      return;
    }

    if (type === 'queue:added' && msg.item) {
      const item = msg.item as TogetherQueueItem;
      if (!session.queue.some((q) => q.id === item.id)) {
        session.queue = [...session.queue, item].sort(
          (a, b) => a.orderIndex - b.orderIndex || a.createdAtMs - b.createdAtMs,
        );
        emitState(session, 'queue');
      }
      return;
    }

    if (type === 'queue:approved' && typeof msg.itemId === 'string') {
      session.queue = session.queue.map((q) =>
        q.id === msg.itemId ? { ...q, status: 'queued' } : q,
      );
      emitState(session, 'queue');
      return;
    }

    if (type === 'queue:removed' && typeof msg.itemId === 'string') {
      session.queue = session.queue.filter((q) => q.id !== msg.itemId);
      emitState(session, 'queue');
      return;
    }

    if (type === 'reaction:new' && msg.reaction) {
      const reaction = msg.reaction as TogetherReaction;
      if (!session.reactions.some((r) => r.id === reaction.id)) {
        session.reactions = [reaction, ...session.reactions].slice(0, 30);
        emitState(session, 'reactions');
      }
      return;
    }

    if (type === 'room:error') {
      const code = typeof msg.code === 'string' ? msg.code : '';
      if (code === 'forbidden' || code === 'not_found') {
        session.permanentError = true;
        notifyConnection(session, false);
        emitState(session, 'room');
        if (code === 'not_found') {
          session.room = null;
          emitState(session, 'room');
        }
        ws.close();
        return;
      }
      if (code === 'unauthorized' || code === 'auth_unavailable') {
        notifyConnection(session, false);
        triggerFallback(session);
      }
    }
  };

  ws.onerror = () => {
    if (session.ws !== ws) return;
    notifyConnection(session, false);
    triggerFallback(session);
  };

  ws.onclose = () => {
    if (session.ws !== ws) return;
    session.ws = null;
    clearTimers(session);
    notifyConnection(session, false);
    if (session.closed || session.permanentError) return;

    triggerFallback(session);
    const MAX_RECONNECT_ATTEMPTS = 5;
    if (session.reconnectAttempts >= MAX_RECONNECT_ATTEMPTS) {
      return;
    }
    const delay = Math.min(8000, 1000 * 2 ** Math.min(3, session.reconnectAttempts));
    session.reconnectAttempts += 1;
    session.reconnectTimer = window.setTimeout(() => {
      session.reconnectTimer = null;
      connectSession(session);
    }, delay);
  };
}

export function subscribeTogetherSocket(
  roomId: string,
  user: User,
  callbacks: TogetherWsCallbacks,
  seed?: { room?: TogetherRoomRecord | null; queue?: TogetherQueueItem[] },
): () => void {
  let session = activeSessions.get(roomId);
  if (!session) {
    session = {
      roomId,
      user,
      subscribers: new Set(),
      room: seed?.room ?? null,
      participants: [],
      queue: seed?.queue ?? [],
      reactions: [],
      seedRoom: seed?.room ?? null,
      seedQueue: seed?.queue ?? [],
      ws: null,
      connected: false,
      closed: false,
      permanentError: false,
      reconnectAttempts: 0,
      reconnectTimer: null,
      pingTimer: null,
      calibTimers: [],
      openTimeoutTimer: null,
      fallbackFired: false,
      clockSamples: [],
      clockOffsetMs: 0,
      bestRttMs: null,
    };
    activeSessions.set(roomId, session);
    session.subscribers.add(callbacks);
    connectSession(session);
  } else {
    session.user = user;
    if (seed?.room && !session.seedRoom) session.seedRoom = seed.room;
    if (seed?.queue && (!session.seedQueue || session.seedQueue.length === 0)) {
      session.seedQueue = seed.queue;
    }
    session.subscribers.add(callbacks);
    if (session.connected) {
      callbacks.onConnectionChange?.(true);
      if (session.room) callbacks.onRoom(session.room);
      callbacks.onParticipants(session.participants);
      callbacks.onQueue(session.queue);
      callbacks.onReactions(session.reactions);
    } else if (session.fallbackFired) {
      callbacks.onFallback?.();
    }
  }

  const activeSession = session;
  return () => {
    activeSession.subscribers.delete(callbacks);
    if (activeSession.subscribers.size === 0) {
      activeSession.closed = true;
      clearTimers(activeSession);
      if (activeSession.ws) {
        sendOnSession(activeSession, { type: 'room:leave', roomId: activeSession.roomId });
        activeSession.ws.close();
        activeSession.ws = null;
      }
      activeSessions.delete(roomId);
    }
  };
}

export function isTogetherSocketConnected(roomId: string): boolean {
  const s = activeSessions.get(roomId);
  return Boolean(s && s.connected && s.ws && s.ws.readyState === WebSocket.OPEN);
}

export function getTogetherServerNowMs(roomId: string): number {
  const s = activeSessions.get(roomId);
  if (!s || !s.connected) return Date.now();
  return Date.now() + s.clockOffsetMs;
}

export function getTogetherClockStats(
  roomId: string,
): { offsetMs: number; rttMs: number | null; connected: boolean } {
  const s = activeSessions.get(roomId);
  if (!s) return { offsetMs: 0, rttMs: null, connected: false };
  return {
    offsetMs: s.clockOffsetMs,
    rttMs: s.bestRttMs,
    connected: s.connected,
  };
}

export function sendWsPlaybackUpdate(params: {
  roomId: string;
  track: Track | null;
  isPlaying: boolean;
  positionSec: number;
}): boolean {
  const s = activeSessions.get(params.roomId);
  if (!s || !s.connected) return false;
  return sendOnSession(s, {
    type: 'playback:update',
    roomId: params.roomId,
    track: params.track,
    isPlaying: params.isPlaying,
    positionSec: params.positionSec,
  });
}

export function sendWsPermissionsUpdate(params: {
  roomId: string;
  playbackPermission?: RoomPlaybackPermission;
  queuePermission?: RoomQueuePermission;
  isActive?: boolean;
}): boolean {
  const s = activeSessions.get(params.roomId);
  if (!s || !s.connected) return false;
  return sendOnSession(s, {
    type: 'permissions:update',
    roomId: params.roomId,
    ...(params.playbackPermission ? { playbackPermission: params.playbackPermission } : {}),
    ...(params.queuePermission ? { queuePermission: params.queuePermission } : {}),
    ...(typeof params.isActive === 'boolean' ? { isActive: params.isActive } : {}),
  });
}

export function sendWsQueueAdd(roomId: string, item: TogetherQueueItem): boolean {
  const s = activeSessions.get(roomId);
  if (!s || !s.connected) return false;
  return sendOnSession(s, {
    type: 'queue:add',
    roomId,
    item,
  });
}

export function sendWsQueueApprove(roomId: string, itemId: string): boolean {
  const s = activeSessions.get(roomId);
  if (!s || !s.connected) return false;
  return sendOnSession(s, {
    type: 'queue:approve',
    roomId,
    itemId,
  });
}

export function sendWsQueueRemove(roomId: string, itemId: string): boolean {
  const s = activeSessions.get(roomId);
  if (!s || !s.connected) return false;
  return sendOnSession(s, {
    type: 'queue:remove',
    roomId,
    itemId,
  });
}

export function sendWsReaction(roomId: string, id: string, emoji: string): boolean {
  const s = activeSessions.get(roomId);
  if (!s || !s.connected) return false;
  return sendOnSession(s, {
    type: 'reaction:send',
    roomId,
    id,
    emoji,
  });
}
