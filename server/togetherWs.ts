/*
 * SPDX-License-Identifier: GPL-3.0-or-later
 * Copyright (C) 2026 Colaboradores de MeloDix
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import type http from 'node:http';
import path from 'node:path';
import type { Duplex } from 'node:stream';
import { WebSocket, WebSocketServer } from 'ws';

const GOOGLE_CERTS_URL =
  'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';

const ALLOWED_REACTIONS = new Set(['🔥', '💜', '🎵', '👏', '🤯', '😢', '🕺', '⚡']);
const MAX_ROOM_PARTICIPANTS = 60;
const MAX_ROOM_QUEUE = 180;
const MAX_ROOM_REACTIONS = 30;
const ROOM_IDLE_TTL_MS = 30 * 60 * 1000;
const HEARTBEAT_INTERVAL_MS = 30_000;

interface WsTrack {
  id: string;
  canonicalId?: string;
  title: string;
  artist: string;
  collaborators?: string[];
  artistBrowseId?: string;
  album: string;
  genre: string;
  durationSec: number;
  year: number;
  coverUrl?: string;
  sourceType: 'stream' | 'local' | 'synth';
  streamUrl?: string;
  ytVideoId?: string;
  streamProvider?: string;
  isPreview?: boolean;
  formatLabel: string;
  sampleRateLabel: string;
}

interface WsRoomMeta {
  id: string;
  name: string;
  ownerId: string;
  ownerName: string;
  ownerPhotoUrl?: string;
  memberUids: string[];
  sourcePlaylistId?: string;
  sourcePlaylistName?: string;
  playbackPermission: 'host_only' | 'everyone';
  queuePermission: 'host_only' | 'everyone' | 'suggest_only';
  isActive: boolean;
  currentTrack: WsTrack | null;
  isPlaying: boolean;
  positionSec: number;
  syncTimestampMs: number;
  updatedByUid?: string;
  createdAtMs: number;
  updatedAtMs: number;
}

interface WsParticipant {
  uid: string;
  displayName: string;
  photoUrl?: string;
  role: 'host' | 'guest';
  isOnline: boolean;
  lastSeenMs: number;
}

interface WsQueueItem {
  id: string;
  trackId: string;
  track: WsTrack;
  status: 'queued' | 'suggested';
  orderIndex: number;
  addedByUid: string;
  addedByName: string;
  addedByPhotoUrl?: string;
  createdAtMs: number;
}

interface WsReaction {
  id: string;
  uid: string;
  displayName: string;
  emoji: string;
  createdAtMs: number;
}

interface RoomState {
  meta: WsRoomMeta;
  participants: Map<string, WsParticipant>;
  queue: WsQueueItem[];
  reactions: WsReaction[];
  sockets: Set<AuthedSocket>;
  lastActiveAtMs: number;
}

interface AuthedSocket extends WebSocket {
  isAlive: boolean;
  userUid: string | null;
  userName: string;
  userPhotoUrl?: string;
  roomId: string | null;
  lastMsgAtMs: number;
  msgCountWindow: number;
}

interface CachedCerts {
  certs: Record<string, string>;
  expiresAtMs: number;
}

interface FirebaseServerConfig {
  projectId: string;
  databaseId: string;
}

let certCache: CachedCerts | null = null;
let cachedFirebaseConfig: FirebaseServerConfig | null = null;

function resolveFirebaseConfig(appRoot: string): FirebaseServerConfig {
  if (cachedFirebaseConfig) return cachedFirebaseConfig;
  let projectId = process.env.FIREBASE_PROJECT_ID?.trim() || '';
  let databaseId = process.env.FIREBASE_DATABASE_ID?.trim() || '';
  if (!projectId || !databaseId) {
    try {
      const raw = fs.readFileSync(path.resolve(appRoot, 'firebase-applet-config.json'), 'utf8');
      const parsed = JSON.parse(raw) as { projectId?: string; firestoreDatabaseId?: string };
      if (!projectId && typeof parsed.projectId === 'string' && parsed.projectId.trim()) {
        projectId = parsed.projectId.trim();
      }
      if (
        !databaseId &&
        typeof parsed.firestoreDatabaseId === 'string' &&
        parsed.firestoreDatabaseId.trim()
      ) {
        databaseId = parsed.firestoreDatabaseId.trim();
      }
    } catch {
      // Fallback below
    }
  }
  cachedFirebaseConfig = { projectId, databaseId: databaseId || '(default)' };
  return cachedFirebaseConfig;
}

function fromFirestoreValue(raw: unknown): unknown {
  if (!raw || typeof raw !== 'object') return null;
  const v = raw as Record<string, unknown>;
  if ('nullValue' in v) return null;
  if ('booleanValue' in v) return Boolean(v.booleanValue);
  if ('integerValue' in v) return Number(v.integerValue);
  if ('doubleValue' in v) return Number(v.doubleValue);
  if ('stringValue' in v) return String(v.stringValue);
  if ('timestampValue' in v) {
    const ms = Date.parse(String(v.timestampValue));
    return Number.isFinite(ms) ? ms : Date.now();
  }
  if ('arrayValue' in v) {
    const arr = (v.arrayValue as { values?: unknown[] } | undefined)?.values;
    return Array.isArray(arr) ? arr.map(fromFirestoreValue) : [];
  }
  if ('mapValue' in v) {
    const fields = (v.mapValue as { fields?: Record<string, unknown> } | undefined)?.fields;
    if (!fields || typeof fields !== 'object') return {};
    const out: Record<string, unknown> = {};
    for (const [k, fv] of Object.entries(fields)) {
      out[k] = fromFirestoreValue(fv);
    }
    return out;
  }
  return null;
}

function decodeFirestoreFields(fields: unknown): Record<string, unknown> {
  if (!fields || typeof fields !== 'object') return {};
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(fields as Record<string, unknown>)) {
    out[k] = fromFirestoreValue(v);
  }
  return out;
}

type RoomAuthResult =
  | { status: 'ok'; roomMeta: WsRoomMeta }
  | { status: 'forbidden' }
  | { status: 'unauthorized' }
  | { status: 'not_found' }
  | { status: 'unavailable' };

async function authorizeAndFetchRoom(
  config: FirebaseServerConfig,
  roomId: string,
  idToken: string,
  uid: string,
  fallbackName: string,
): Promise<RoomAuthResult> {
  if (!config.projectId || !idToken) return { status: 'unavailable' };
  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    config.projectId,
  )}/databases/${encodeURIComponent(config.databaseId)}/documents/togetherRooms/${encodeURIComponent(roomId)}`;
  try {
    const res = await fetch(url, {
      headers: { Authorization: `Bearer ${idToken}` },
      signal: AbortSignal.timeout(4000),
    });
    if (res.status === 401) return { status: 'unauthorized' };
    if (res.status === 403) return { status: 'forbidden' };
    if (res.status === 404) return { status: 'not_found' };
    if (!res.ok) return { status: 'unavailable' };
    const json = (await res.json()) as { fields?: Record<string, unknown> };
    const data = decodeFirestoreFields(json.fields);
    if (typeof data.createdAt === 'number') data.createdAtMs = data.createdAt;
    if (typeof data.updatedAt === 'number') data.updatedAtMs = data.updatedAt;
    if (typeof data.syncTimestampMs !== 'number' && typeof data.syncAt === 'number') {
      data.syncTimestampMs = data.syncAt;
    }
    const roomMeta = sanitizeRoomSeed(roomId, data, String(data.ownerId || ''), fallbackName);
    if (roomMeta.ownerId !== uid && !roomMeta.memberUids.includes(uid)) {
      return { status: 'forbidden' };
    }
    return { status: 'ok', roomMeta };
  } catch {
    return { status: 'unavailable' };
  }
}

async function fetchRoomQueueFromFirestore(
  config: FirebaseServerConfig,
  roomId: string,
  idToken: string,
): Promise<WsQueueItem[]> {
  if (!config.projectId || !idToken) return [];
  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    config.projectId,
  )}/databases/${encodeURIComponent(config.databaseId)}/documents/togetherRooms/${encodeURIComponent(
    roomId,
  )}/queue?pageSize=120`;
  try {
    const res = await fetch(url, {
      headers: { Authorization: `Bearer ${idToken}` },
      signal: AbortSignal.timeout(4000),
    });
    if (!res.ok) return [];
    const json = (await res.json()) as {
      documents?: Array<{ name?: string; fields?: Record<string, unknown> }>;
    };
    const docs = Array.isArray(json.documents) ? json.documents : [];
    const out: WsQueueItem[] = [];
    const seen = new Set<string>();
    for (const d of docs.slice(0, MAX_ROOM_QUEUE)) {
      const data = decodeFirestoreFields(d.fields);
      const docId = typeof d.name === 'string' ? d.name.split('/').pop() : undefined;
      if (!data.id && docId) data.id = docId;
      if (typeof data.createdAt === 'number') data.createdAtMs = data.createdAt;
      const item = sanitizeQueueItem(data, 'host', 'Oyente MeloDix');
      if (item && !seen.has(item.id)) {
        seen.add(item.id);
        out.push(item);
      }
    }
    out.sort((a, b) => a.orderIndex - b.orderIndex || a.createdAtMs - b.createdAtMs);
    return out;
  } catch {
    return [];
  }
}

function base64UrlDecode(input: string): Buffer {
  const normalized = input.replace(/-/g, '+').replace(/_/g, '/');
  const pad = normalized.length % 4;
  return Buffer.from(pad ? normalized + '='.repeat(4 - pad) : normalized, 'base64');
}

async function getGooglePublicCerts(): Promise<Record<string, string>> {
  const now = Date.now();
  if (certCache && certCache.expiresAtMs > now) {
    return certCache.certs;
  }
  const res = await fetch(GOOGLE_CERTS_URL, { signal: AbortSignal.timeout(4000) });
  if (!res.ok) {
    throw new Error(`Failed to fetch Firebase public certs (${res.status})`);
  }
  const certs = (await res.json()) as Record<string, string>;
  const cc = res.headers.get('cache-control') || '';
  const maxAgeMatch = cc.match(/max-age=(\d+)/i);
  const ttlSec = maxAgeMatch ? Math.min(21600, Math.max(300, Number(maxAgeMatch[1]))) : 3600;
  certCache = { certs, expiresAtMs: now + ttlSec * 1000 };
  return certs;
}

async function verifyFirebaseIdToken(
  token: string,
  expectedProjectId: string,
): Promise<{ uid: string; name?: string; picture?: string } | null> {
  if (!token || !expectedProjectId) return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;

  try {
    const [headerB64, payloadB64, sigB64] = parts;
    const header = JSON.parse(base64UrlDecode(headerB64).toString('utf8')) as {
      alg?: string;
      kid?: string;
    };
    if (header.alg !== 'RS256' || typeof header.kid !== 'string') return null;

    const certs = await getGooglePublicCerts();
    const certPem = certs[header.kid];
    if (!certPem) return null;

    const verifier = crypto.createVerify('RSA-SHA256');
    verifier.update(`${headerB64}.${payloadB64}`);
    verifier.end();
    const signatureValid = verifier.verify(certPem, base64UrlDecode(sigB64));
    if (!signatureValid) return null;

    const payload = JSON.parse(base64UrlDecode(payloadB64).toString('utf8')) as {
      iss?: string;
      aud?: string;
      sub?: string;
      user_id?: string;
      exp?: number;
      iat?: number;
      name?: string;
      email?: string;
      picture?: string;
    };

    const nowSec = Math.floor(Date.now() / 1000);
    if (typeof payload.exp !== 'number' || payload.exp <= nowSec) return null;
    if (typeof payload.iat === 'number' && payload.iat > nowSec + 300) return null;
    if (payload.aud !== expectedProjectId) return null;
    if (payload.iss !== `https://securetoken.google.com/${expectedProjectId}`) return null;
    const uid = typeof payload.sub === 'string' ? payload.sub : payload.user_id;
    if (!uid || uid.length > 128) return null;

    return {
      uid: sanitizeId(uid),
      name:
        typeof payload.name === 'string' && payload.name.trim()
          ? clip(payload.name.trim(), 80)
          : typeof payload.email === 'string'
            ? clip(payload.email.split('@')[0] || 'Oyente MeloDix', 80)
            : undefined,
      picture:
        typeof payload.picture === 'string' && /^https?:\/\//i.test(payload.picture)
          ? clip(payload.picture, 600)
          : undefined,
    };
  } catch {
    return null;
  }
}

function sanitizeId(raw: unknown, fallback = 'id'): string {
  if (typeof raw !== 'string') return fallback;
  const clean = raw.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128);
  return clean || fallback;
}

function clip(raw: unknown, max: number, fallback = ''): string {
  if (typeof raw !== 'string') return fallback;
  return raw.slice(0, max);
}

function sanitizeTrack(raw: unknown): WsTrack | null {
  if (!raw || typeof raw !== 'object') return null;
  const d = raw as Record<string, unknown>;
  if (typeof d.id !== 'string' || typeof d.title !== 'string' || typeof d.artist !== 'string') {
    return null;
  }
  const sourceType: WsTrack['sourceType'] =
    d.sourceType === 'local' || d.sourceType === 'synth' ? d.sourceType : 'stream';
  const durationSec = Math.max(0, Math.min(36_000, Math.round(Number(d.durationSec) || 180)));
  const year = Math.max(1900, Math.min(2100, Math.round(Number(d.year) || new Date().getFullYear())));
  const out: WsTrack = {
    id: sanitizeId(d.id, 'trk'),
    title: clip(d.title.trim() || 'Sin título', 240),
    artist: clip(d.artist.trim() || 'Artista', 200),
    album: clip(typeof d.album === 'string' && d.album.trim() ? d.album.trim() : d.title, 200),
    genre: clip(typeof d.genre === 'string' && d.genre.trim() ? d.genre.trim() : 'Música', 80),
    durationSec,
    year,
    sourceType,
    formatLabel: clip(typeof d.formatLabel === 'string' ? d.formatLabel : 'Streaming', 60),
    sampleRateLabel: clip(
      typeof d.sampleRateLabel === 'string' ? d.sampleRateLabel : 'Audio HD',
      60,
    ),
  };
  if (typeof d.canonicalId === 'string' && d.canonicalId.trim()) {
    out.canonicalId = clip(d.canonicalId.trim(), 128);
  }
  if (typeof d.artistBrowseId === 'string' && d.artistBrowseId.trim()) {
    out.artistBrowseId = clip(d.artistBrowseId.trim(), 120);
  }
  if (typeof d.coverUrl === 'string' && /^https?:\/\//i.test(d.coverUrl.trim())) {
    out.coverUrl = clip(d.coverUrl.trim(), 600);
  }
  if (typeof d.streamUrl === 'string' && /^https?:\/\//i.test(d.streamUrl.trim())) {
    out.streamUrl = clip(d.streamUrl.trim(), 800);
  }
  if (typeof d.ytVideoId === 'string' && d.ytVideoId.trim()) {
    out.ytVideoId = clip(d.ytVideoId.trim(), 40);
  }
  if (typeof d.streamProvider === 'string' && d.streamProvider.trim()) {
    out.streamProvider = clip(d.streamProvider.trim(), 40);
  }
  if (typeof d.isPreview === 'boolean') {
    out.isPreview = d.isPreview;
  }
  if (Array.isArray(d.collaborators)) {
    out.collaborators = d.collaborators
      .filter((c): c is string => typeof c === 'string' && c.trim().length > 0)
      .slice(0, 12)
      .map((c) => clip(c.trim(), 80));
  }
  return out;
}

function sanitizeRoomSeed(roomId: string, raw: unknown, fallbackOwnerUid: string, fallbackOwnerName: string): WsRoomMeta {
  const now = Date.now();
  const d = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const ownerId = sanitizeId(d.ownerId, fallbackOwnerUid);
  const memberUids = Array.isArray(d.memberUids)
    ? Array.from(
        new Set(
          d.memberUids
            .filter((m): m is string => typeof m === 'string' && m.trim().length > 0)
            .slice(0, MAX_ROOM_PARTICIPANTS)
            .map((m) => sanitizeId(m)),
        ),
      )
    : [ownerId];
  if (!memberUids.includes(ownerId)) memberUids.unshift(ownerId);

  return {
    id: roomId,
    name: clip(typeof d.name === 'string' && d.name.trim() ? d.name.trim() : 'Sala Together', 100),
    ownerId,
    ownerName: clip(
      typeof d.ownerName === 'string' && d.ownerName.trim() ? d.ownerName.trim() : fallbackOwnerName,
      80,
    ),
    ...(typeof d.ownerPhotoUrl === 'string' && /^https?:\/\//i.test(d.ownerPhotoUrl)
      ? { ownerPhotoUrl: clip(d.ownerPhotoUrl, 600) }
      : {}),
    memberUids,
    ...(typeof d.sourcePlaylistId === 'string' ? { sourcePlaylistId: sanitizeId(d.sourcePlaylistId) } : {}),
    ...(typeof d.sourcePlaylistName === 'string'
      ? { sourcePlaylistName: clip(d.sourcePlaylistName, 100) }
      : {}),
    playbackPermission: d.playbackPermission === 'everyone' ? 'everyone' : 'host_only',
    queuePermission:
      d.queuePermission === 'everyone' || d.queuePermission === 'suggest_only'
        ? d.queuePermission
        : 'host_only',
    isActive: d.isActive !== false,
    currentTrack: sanitizeTrack(d.currentTrack),
    isPlaying: d.isPlaying === true,
    positionSec: Math.max(0, Math.min(86_400, Number(d.positionSec) || 0)),
    syncTimestampMs:
      typeof d.syncTimestampMs === 'number' && Number.isFinite(d.syncTimestampMs)
        ? d.syncTimestampMs
        : now,
    ...(typeof d.updatedByUid === 'string' ? { updatedByUid: sanitizeId(d.updatedByUid) } : {}),
    createdAtMs: typeof d.createdAtMs === 'number' ? d.createdAtMs : now,
    updatedAtMs: now,
  };
}

function sanitizeQueueItem(raw: unknown, fallbackUid: string, fallbackName: string): WsQueueItem | null {
  if (!raw || typeof raw !== 'object') return null;
  const d = raw as Record<string, unknown>;
  const track = sanitizeTrack(d.track);
  if (!track) return null;
  const id = sanitizeId(d.id, `qi_${Date.now().toString(36)}`);
  return {
    id,
    trackId: track.id,
    track,
    status: d.status === 'suggested' ? 'suggested' : 'queued',
    orderIndex: typeof d.orderIndex === 'number' && Number.isFinite(d.orderIndex) ? d.orderIndex : Date.now(),
    addedByUid: sanitizeId(d.addedByUid, fallbackUid),
    addedByName: clip(
      typeof d.addedByName === 'string' && d.addedByName.trim() ? d.addedByName.trim() : fallbackName,
      80,
    ),
    ...(typeof d.addedByPhotoUrl === 'string' && /^https?:\/\//i.test(d.addedByPhotoUrl)
      ? { addedByPhotoUrl: clip(d.addedByPhotoUrl, 600) }
      : {}),
    createdAtMs: typeof d.createdAtMs === 'number' ? d.createdAtMs : Date.now(),
  };
}

function sendJson(ws: WebSocket, payload: Record<string, unknown>): void {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

function broadcastRoom(room: RoomState, payload: Record<string, unknown>): void {
  const encoded = JSON.stringify(payload);
  for (const client of room.sockets) {
    if (client.readyState === WebSocket.OPEN) {
      client.send(encoded);
    }
  }
}

function sortedParticipants(room: RoomState): WsParticipant[] {
  return Array.from(room.participants.values()).sort(
    (a, b) => Number(b.isOnline) - Number(a.isOnline) || (a.role === 'host' ? -1 : 1),
  );
}

export function attachTogetherWebSocketServer(httpServer: http.Server, appRoot: string): WebSocketServer {
  const firebaseConfig = resolveFirebaseConfig(appRoot);
  const projectId = firebaseConfig.projectId;
  const rooms = new Map<string, RoomState>();
  const authCache = new Map<string, number>(); // key `${roomId}:${uid}` -> expiresAtMs
  const AUTH_CACHE_TTL_MS = 60_000;
  const wss = new WebSocketServer({
    noServer: true,
    maxPayload: 32 * 1024,
  });

  const detachFromRoom = (ws: AuthedSocket) => {
    const rid = ws.roomId;
    const uid = ws.userUid;
    ws.roomId = null;
    if (!rid) return;
    const room = rooms.get(rid);
    if (!room) return;
    room.sockets.delete(ws);
    room.lastActiveAtMs = Date.now();

    if (uid) {
      // Only mark offline if this user has no other active sockets in the same room (e.g. mobile + PC tabs)
      const stillConnected = Array.from(room.sockets).some((s) => s.userUid === uid);
      if (!stillConnected) {
        const existing = room.participants.get(uid);
        if (existing) {
          room.participants.set(uid, {
            ...existing,
            isOnline: false,
            lastSeenMs: Date.now(),
          });
        }
      }
    }

    broadcastRoom(room, {
      type: 'presence:update',
      roomId: rid,
      participants: sortedParticipants(room),
    });
  };

  httpServer.on('upgrade', (request: http.IncomingMessage, socket: Duplex, head: Buffer) => {
    let pathname = '';
    try {
      const parsed = new URL(request.url || '/', 'http://localhost');
      pathname = parsed.pathname;
    } catch {
      return;
    }
    if (pathname !== '/ws/together') return;

    wss.handleUpgrade(request, socket, head, (ws) => {
      wss.emit('connection', ws, request);
    });
  });

  wss.on('connection', (rawWs: WebSocket) => {
    const ws = rawWs as AuthedSocket;
    ws.isAlive = true;
    ws.userUid = null;
    ws.userName = 'Oyente MeloDix';
    ws.roomId = null;
    ws.lastMsgAtMs = Date.now();
    ws.msgCountWindow = 0;

    ws.on('pong', () => {
      ws.isAlive = true;
    });

    ws.on('message', async (rawData) => {
      const now = Date.now();
      if (now - ws.lastMsgAtMs > 10_000) {
        ws.lastMsgAtMs = now;
        ws.msgCountWindow = 1;
      } else {
        ws.msgCountWindow += 1;
        if (ws.msgCountWindow > 80) {
          sendJson(ws, { type: 'room:error', code: 'rate_limit', message: 'Demasiados mensajes.' });
          return;
        }
      }

      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(String(rawData)) as Record<string, unknown>;
      } catch {
        return;
      }
      const type = typeof msg.type === 'string' ? msg.type : '';

      if (type === 'ping') {
        const clientTs =
          typeof msg.clientTs === 'number' && Number.isFinite(msg.clientTs)
            ? msg.clientTs
            : undefined;
        sendJson(ws, {
          type: 'pong',
          ts: now,
          ...(clientTs !== undefined ? { clientTs } : {}),
        });
        return;
      }

      if (type === 'room:join') {
        const roomId = sanitizeId(msg.roomId, '');
        if (!roomId || roomId.length < 3) {
          sendJson(ws, { type: 'room:error', code: 'invalid_room', message: 'Sala no válida.' });
          return;
        }

        const idToken = typeof msg.idToken === 'string' ? msg.idToken : '';
        const verified = await verifyFirebaseIdToken(idToken, projectId);
        if (!verified) {
          sendJson(ws, {
            type: 'room:error',
            code: 'unauthorized',
            message: 'Sesión no verificada para salas en tiempo real.',
          });
          return;
        }

        const userMeta = msg.user && typeof msg.user === 'object' ? (msg.user as Record<string, unknown>) : {};
        const displayName = clip(
          verified.name ||
            (typeof userMeta.displayName === 'string' ? userMeta.displayName.trim() : '') ||
            'Oyente MeloDix',
          80,
          'Oyente MeloDix',
        );
        const photoUrl =
          verified.picture ||
          (typeof userMeta.photoUrl === 'string' && /^https?:\/\//i.test(userMeta.photoUrl)
            ? clip(userMeta.photoUrl, 600)
            : undefined);

        // Verify room membership authoritatively via Firestore REST API using the user's own Bearer token
        let room = rooms.get(roomId);
        const cacheKey = `${roomId}:${verified.uid}`;
        const cachedExp = authCache.get(cacheKey) ?? 0;
        const alreadyTrustedInRoom = Boolean(
          room &&
            cachedExp > now &&
            (room.meta.ownerId === verified.uid || room.meta.memberUids.includes(verified.uid)),
        );

        let authResult: RoomAuthResult | null = null;
        if (!alreadyTrustedInRoom) {
          authResult = await authorizeAndFetchRoom(
            firebaseConfig,
            roomId,
            idToken,
            verified.uid,
            displayName,
          );
          if (authResult.status === 'forbidden') {
            authCache.delete(cacheKey);
            sendJson(ws, {
              type: 'room:error',
              code: 'forbidden',
              message: 'No tienes permiso para entrar en esta sala privada.',
            });
            return;
          }
          if (authResult.status === 'unauthorized') {
            authCache.delete(cacheKey);
            sendJson(ws, {
              type: 'room:error',
              code: 'unauthorized',
              message: 'Sesión caducada o no válida.',
            });
            return;
          }
          if (authResult.status === 'not_found') {
            authCache.delete(cacheKey);
            sendJson(ws, {
              type: 'room:error',
              code: 'not_found',
              message: 'La sala ya no existe.',
            });
            return;
          }
          if (authResult.status === 'unavailable') {
            const inExistingRoom = Boolean(
              room &&
                (room.meta.ownerId === verified.uid || room.meta.memberUids.includes(verified.uid)),
            );
            if (!inExistingRoom) {
              sendJson(ws, {
                type: 'room:error',
                code: 'auth_unavailable',
                message: 'No se pudo comprobar el acceso a la sala ahora mismo.',
              });
              return;
            }
          } else {
            authCache.set(cacheKey, now + AUTH_CACHE_TTL_MS);
          }
        }

        // Leave previous room cleanly if switching
        if (ws.roomId && ws.roomId !== roomId) {
          detachFromRoom(ws);
        }

        ws.userUid = verified.uid;
        ws.userName = displayName;
        ws.userPhotoUrl = photoUrl;
        ws.roomId = roomId;

        if (!room) {
          const authMeta =
            authResult && authResult.status === 'ok'
              ? authResult.roomMeta
              : sanitizeRoomSeed(roomId, msg.seedRoom, verified.uid, displayName);
          const remoteQueue = await fetchRoomQueueFromFirestore(firebaseConfig, roomId, idToken);
          // Re-check in case another socket created the room while awaiting Firestore
          room = rooms.get(roomId);
          if (!room) {
            room = {
              meta: authMeta,
              participants: new Map(),
              queue: remoteQueue,
              reactions: [],
              sockets: new Set(),
              lastActiveAtMs: Date.now(),
            };
            rooms.set(roomId, room);
          }
        } else if (authResult && authResult.status === 'ok') {
          // Refresh authoritative membership and metadata from Firestore without overwriting fresher live playback
          room.meta.memberUids = authResult.roomMeta.memberUids;
          room.meta.name = authResult.roomMeta.name;
          room.meta.ownerId = authResult.roomMeta.ownerId;
          room.meta.playbackPermission = authResult.roomMeta.playbackPermission;
          room.meta.queuePermission = authResult.roomMeta.queuePermission;
          room.meta.isActive = authResult.roomMeta.isActive;
          // Evict any active sockets whose users were removed from the room
          for (const sock of Array.from(room.sockets)) {
            if (
              sock.userUid &&
              sock.userUid !== room.meta.ownerId &&
              !room.meta.memberUids.includes(sock.userUid)
            ) {
              authCache.delete(`${roomId}:${sock.userUid}`);
              room.participants.delete(sock.userUid);
              sendJson(sock, {
                type: 'room:error',
                code: 'forbidden',
                message: 'Ya no eres miembro de esta sala.',
              });
              detachFromRoom(sock);
              sock.close();
            }
          }
        }

        const joinNowMs = Date.now();
        room.sockets.add(ws);
        room.lastActiveAtMs = joinNowMs;
        const role: 'host' | 'guest' = room.meta.ownerId === verified.uid ? 'host' : 'guest';
        room.participants.set(verified.uid, {
          uid: verified.uid,
          displayName,
          ...(photoUrl ? { photoUrl } : {}),
          role,
          isOnline: true,
          lastSeenMs: joinNowMs,
        });

        sendJson(ws, {
          type: 'room:init',
          roomId,
          serverNowMs: joinNowMs,
          room: room.meta,
          participants: sortedParticipants(room),
          queue: room.queue,
          reactions: room.reactions,
        });

        broadcastRoom(room, {
          type: 'presence:update',
          roomId,
          participants: sortedParticipants(room),
        });
        return;
      }

      if (type === 'room:leave') {
        detachFromRoom(ws);
        return;
      }

      const roomId = ws.roomId;
      const uid = ws.userUid;
      if (!roomId || !uid) return;
      const room = rooms.get(roomId);
      if (!room) return;
      room.lastActiveAtMs = now;

      if (
        room.meta.ownerId !== uid &&
        !room.meta.memberUids.includes(uid)
      ) {
        sendJson(ws, { type: 'room:error', code: 'forbidden', message: 'Ya no tienes acceso a esta sala.' });
        detachFromRoom(ws);
        ws.close();
        return;
      }

      if (type === 'playback:update') {
        const canControl =
          room.meta.ownerId === uid || room.meta.playbackPermission === 'everyone';
        if (!canControl) {
          sendJson(ws, { type: 'room:error', code: 'forbidden', message: 'Solo el anfitrión controla la reproducción.' });
          return;
        }
        const nextTrack = msg.track === null ? null : sanitizeTrack(msg.track);
        const isPlaying = msg.isPlaying === true;
        const positionSec = Math.max(0, Math.min(86_400, Number(msg.positionSec) || 0));

        room.meta.currentTrack = msg.track === null ? null : (nextTrack ?? room.meta.currentTrack);
        room.meta.isPlaying = isPlaying;
        room.meta.positionSec = positionSec;
        room.meta.syncTimestampMs = now;
        room.meta.updatedByUid = uid;
        room.meta.updatedAtMs = now;

        broadcastRoom(room, {
          type: 'playback:state',
          roomId,
          serverNowMs: now,
          currentTrack: room.meta.currentTrack,
          isPlaying: room.meta.isPlaying,
          positionSec: room.meta.positionSec,
          syncTimestampMs: room.meta.syncTimestampMs,
          updatedByUid: uid,
        });
        return;
      }

      if (type === 'permissions:update') {
        if (room.meta.ownerId !== uid) return;
        if (msg.playbackPermission === 'host_only' || msg.playbackPermission === 'everyone') {
          room.meta.playbackPermission = msg.playbackPermission;
        }
        if (
          msg.queuePermission === 'host_only' ||
          msg.queuePermission === 'everyone' ||
          msg.queuePermission === 'suggest_only'
        ) {
          room.meta.queuePermission = msg.queuePermission;
        }
        if (typeof msg.isActive === 'boolean') {
          room.meta.isActive = msg.isActive;
        }
        room.meta.updatedByUid = uid;
        room.meta.updatedAtMs = now;
        broadcastRoom(room, {
          type: 'room:meta',
          roomId,
          playbackPermission: room.meta.playbackPermission,
          queuePermission: room.meta.queuePermission,
          isActive: room.meta.isActive,
        });
        return;
      }

      if (type === 'queue:add') {
        const isHost = room.meta.ownerId === uid;
        if (!isHost && room.meta.queuePermission === 'host_only') return;
        if (room.queue.length >= MAX_ROOM_QUEUE) return;
        const item = sanitizeQueueItem(msg.item, uid, ws.userName);
        if (!item) return;
        // Force server-authoritative status & sender identity
        item.addedByUid = uid;
        item.addedByName = ws.userName;
        if (ws.userPhotoUrl) item.addedByPhotoUrl = ws.userPhotoUrl;
        item.status =
          !isHost && room.meta.queuePermission === 'suggest_only'
            ? 'suggested'
            : item.status;
        // Idempotent guard
        if (room.queue.some((q) => q.id === item.id)) return;
        const maxOrder = room.queue.reduce((mx, q) => Math.max(mx, q.orderIndex), 0);
        item.orderIndex = maxOrder + 1000;
        room.queue.push(item);
        broadcastRoom(room, { type: 'queue:added', roomId, item });
        return;
      }

      if (type === 'queue:approve') {
        if (room.meta.ownerId !== uid) return;
        const itemId = sanitizeId(msg.itemId, '');
        const found = room.queue.find((q) => q.id === itemId);
        if (!found) return;
        found.status = 'queued';
        broadcastRoom(room, { type: 'queue:approved', roomId, itemId });
        return;
      }

      if (type === 'queue:remove') {
        const itemId = sanitizeId(msg.itemId, '');
        const idx = room.queue.findIndex((q) => q.id === itemId);
        if (idx === -1) return;
        const item = room.queue[idx];
        const canRemove =
          room.meta.ownerId === uid ||
          item.addedByUid === uid ||
          room.meta.queuePermission === 'everyone' ||
          room.meta.playbackPermission === 'everyone';
        if (!canRemove) return;
        room.queue.splice(idx, 1);
        broadcastRoom(room, { type: 'queue:removed', roomId, itemId });
        return;
      }

      if (type === 'reaction:send') {
        const emoji = typeof msg.emoji === 'string' ? msg.emoji : '';
        if (!ALLOWED_REACTIONS.has(emoji)) return;
        const reactionId = sanitizeId(msg.id, `rx_${now.toString(36)}_${Math.random().toString(36).slice(2, 6)}`);
        if (room.reactions.some((r) => r.id === reactionId)) return;
        const reaction: WsReaction = {
          id: reactionId,
          uid,
          displayName: ws.userName,
          emoji,
          createdAtMs: now,
        };
        room.reactions = [reaction, ...room.reactions].slice(0, MAX_ROOM_REACTIONS);
        broadcastRoom(room, { type: 'reaction:new', roomId, reaction });
        return;
      }
    });

    ws.on('close', () => {
      detachFromRoom(ws);
    });

    ws.on('error', () => {
      detachFromRoom(ws);
    });
  });

  const heartbeatTimer = setInterval(() => {
    const now = Date.now();
    for (const rawClient of wss.clients) {
      const client = rawClient as AuthedSocket;
      if (!client.isAlive) {
        detachFromRoom(client);
        client.terminate();
        continue;
      }
      client.isAlive = false;
      client.ping();
    }
    // Sweep idle empty rooms and expired auth cache entries
    for (const [rid, room] of rooms.entries()) {
      if (room.sockets.size === 0 && now - room.lastActiveAtMs > ROOM_IDLE_TTL_MS) {
        rooms.delete(rid);
      }
    }
    for (const [key, exp] of authCache.entries()) {
      if (exp <= now) authCache.delete(key);
    }
  }, HEARTBEAT_INTERVAL_MS);
  heartbeatTimer.unref?.();

  httpServer.on('close', () => {
    clearInterval(heartbeatTimer);
    wss.close();
  });

  return wss;
}
