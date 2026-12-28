/*
 * SPDX-License-Identifier: GPL-3.0-or-later
 * Copyright (C) 2026 Colaboradores de MeloDix
 */

import crypto from 'node:crypto';
import type { Express, Request, Response } from 'express';
import {
  getClientIp,
  loadFirebaseServerAuthConfig,
  verifyGoogleOAuthIdToken,
} from './authSecurity.ts';

const SESSION_TTL_MS = 5 * 60 * 1000;
const CLEANUP_INTERVAL_MS = 60 * 1000;
const MAX_ACTIVE_SESSIONS = 500;
const MAX_FAILED_CODE_ATTEMPTS = 5;
const CREATE_LIMIT_PER_MIN = 20;
const INFO_LIMIT_PER_MIN = 20;
const APPROVE_LIMIT_PER_MIN = 15;
const CANCEL_LIMIT_PER_MIN = 20;
const POLL_LIMIT_PER_MIN = 90;
const SHORT_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

type PairStatus = 'pending' | 'scanned' | 'approved' | 'cancelled';

interface TvPairSession {
  sessionId: string;
  shortCode: string;
  pollTokenHash: Buffer;
  status: PairStatus;
  failedAttempts: number;
  createdAtMs: number;
  expiresAtMs: number;
  googleIdToken?: string;
  displayName?: string;
  email?: string;
  photoURL?: string;
}

interface RateBucket {
  count: number;
  resetAtMs: number;
}

function sha256(value: string): Buffer {
  return crypto.createHash('sha256').update(value, 'utf8').digest();
}

function safeEqual(a: string, b: string): boolean {
  return crypto.timingSafeEqual(sha256(a), sha256(b));
}

function safeEqualHash(candidate: string, expectedHash: Buffer): boolean {
  return crypto.timingSafeEqual(sha256(candidate), expectedHash);
}

function generateShortCode(): string {
  const bytes = crypto.randomBytes(6);
  let out = '';
  for (let i = 0; i < 6; i += 1) {
    out += SHORT_CODE_ALPHABET[bytes[i] % SHORT_CODE_ALPHABET.length];
  }
  return out;
}

function normalizeShortCode(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
}

function isValidSessionId(raw: unknown): raw is string {
  return typeof raw === 'string' && /^[a-f0-9]{32}$/.test(raw);
}

function isPlausibleGoogleIdToken(raw: unknown): raw is string {
  if (typeof raw !== 'string') return false;
  if (raw.length < 100 || raw.length > 8192) return false;
  const parts = raw.split('.');
  if (parts.length !== 3) return false;
  if (!parts.every((p) => /^[A-Za-z0-9\-_]+$/.test(p))) return false;
  try {
    const payloadRaw = Buffer.from(parts[1], 'base64url').toString('utf8');
    const payload = JSON.parse(payloadRaw) as { iss?: unknown; exp?: unknown };
    const iss = typeof payload.iss === 'string' ? payload.iss : '';
    const exp = typeof payload.exp === 'number' ? payload.exp : 0;
    const validIssuer = iss === 'https://accounts.google.com' || iss === 'accounts.google.com';
    const nowSec = Math.floor(Date.now() / 1000);
    return validIssuer && exp > nowSec + 15;
  } catch {
    return false;
  }
}

function sanitizeOptionalText(raw: unknown, maxLen: number): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  return trimmed.slice(0, maxLen);
}

function sanitizePhotoUrl(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 600) return undefined;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return undefined;
    return parsed.toString();
  } catch {
    return undefined;
  }
}

function setNoStoreHeaders(res: Response): void {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
  res.setHeader('Pragma', 'no-cache');
}

export function registerTvAuthPairingRoutes(app: Express, appRoot: string = process.cwd()): void {
  const { oAuthClientId } = loadFirebaseServerAuthConfig(appRoot);
  const sessions = new Map<string, TvPairSession>();
  const createLimits = new Map<string, RateBucket>();
  const infoLimits = new Map<string, RateBucket>();
  const approveLimits = new Map<string, RateBucket>();
  const cancelLimits = new Map<string, RateBucket>();
  const pollLimits = new Map<string, RateBucket>();

  const MAX_RATE_BUCKETS = 2000;
  const checkRate = (
    buckets: Map<string, RateBucket>,
    key: string,
    limit: number,
  ): boolean => {
    const now = Date.now();
    if (buckets.size > MAX_RATE_BUCKETS) {
      for (const [k, v] of buckets) {
        if (now >= v.resetAtMs) buckets.delete(k);
      }
      while (buckets.size > MAX_RATE_BUCKETS) {
        const oldest = buckets.keys().next().value;
        if (oldest === undefined) break;
        buckets.delete(oldest);
      }
    }
    const existing = buckets.get(key);
    if (!existing || now >= existing.resetAtMs) {
      buckets.set(key, { count: 1, resetAtMs: now + 60_000 });
      return true;
    }
    if (existing.count >= limit) return false;
    existing.count += 1;
    return true;
  };

  const cleanup = () => {
    const now = Date.now();
    for (const [id, session] of sessions.entries()) {
      if (now >= session.expiresAtMs) {
        sessions.delete(id);
      }
    }
    for (const [key, bucket] of createLimits.entries()) {
      if (now >= bucket.resetAtMs) createLimits.delete(key);
    }
    for (const [key, bucket] of infoLimits.entries()) {
      if (now >= bucket.resetAtMs) infoLimits.delete(key);
    }
    for (const [key, bucket] of approveLimits.entries()) {
      if (now >= bucket.resetAtMs) approveLimits.delete(key);
    }
    for (const [key, bucket] of cancelLimits.entries()) {
      if (now >= bucket.resetAtMs) cancelLimits.delete(key);
    }
    for (const [key, bucket] of pollLimits.entries()) {
      if (now >= bucket.resetAtMs) pollLimits.delete(key);
    }
  };

  const timer = setInterval(cleanup, CLEANUP_INTERVAL_MS);
  if (typeof timer.unref === 'function') timer.unref();

  // TV creates a new short-lived QR pairing session
  app.post('/api/tv-auth/session', (req: Request, res: Response) => {
    setNoStoreHeaders(res);
    const ip = getClientIp(req);
    if (!checkRate(createLimits, ip, CREATE_LIMIT_PER_MIN)) {
      res.status(429).json({ error: 'Demasiados intentos. Espera unos segundos.' });
      return;
    }

    cleanup();
    if (sessions.size >= MAX_ACTIVE_SESSIONS) {
      const oldestKey = sessions.keys().next().value;
      if (oldestKey) sessions.delete(oldestKey);
    }

    const sessionId = crypto.randomBytes(16).toString('hex');
    const pollToken = crypto.randomBytes(24).toString('hex');
    const shortCode = generateShortCode();
    const now = Date.now();
    const expiresAtMs = now + SESSION_TTL_MS;

    sessions.set(sessionId, {
      sessionId,
      shortCode,
      pollTokenHash: sha256(pollToken),
      status: 'pending',
      failedAttempts: 0,
      createdAtMs: now,
      expiresAtMs,
    });

    res.status(201).json({
      sessionId,
      shortCode,
      pollToken,
      expiresAt: expiresAtMs,
    });
  });

  // Phone opens QR link and verifies pairing session
  app.get('/api/tv-auth/session/:sessionId/info', (req: Request, res: Response) => {
    setNoStoreHeaders(res);
    const ip = getClientIp(req);
    if (!checkRate(infoLimits, ip, INFO_LIMIT_PER_MIN)) {
      res.status(429).json({ error: 'Demasiados intentos. Espera unos segundos.' });
      return;
    }

    const { sessionId } = req.params;
    const shortCode = normalizeShortCode(req.query.c);

    if (!isValidSessionId(sessionId) || shortCode.length !== 6) {
      res.status(400).json({ error: 'Código de vinculación no válido.' });
      return;
    }

    const session = sessions.get(sessionId);
    if (!session || Date.now() >= session.expiresAtMs) {
      sessions.delete(sessionId);
      res.status(404).json({ error: 'El código QR ha caducado.' });
      return;
    }

    if (!safeEqual(shortCode, session.shortCode)) {
      session.failedAttempts += 1;
      if (session.failedAttempts >= MAX_FAILED_CODE_ATTEMPTS) {
        sessions.delete(sessionId);
        res.status(429).json({ error: 'Demasiados intentos fallidos. Genera un nuevo código QR.' });
        return;
      }
      res.status(403).json({ error: 'El código no coincide con el televisor.' });
      return;
    }

    if (session.status === 'pending') {
      session.status = 'scanned';
    }

    res.json({
      status: session.status,
      shortCode: session.shortCode,
      expiresAt: session.expiresAtMs,
    });
  });

  // Phone approves pairing with a cryptographically verified Google ID token (single-use handoff)
  app.post('/api/tv-auth/session/:sessionId/approve', async (req: Request, res: Response) => {
    setNoStoreHeaders(res);
    const ip = getClientIp(req);
    if (!checkRate(approveLimits, ip, APPROVE_LIMIT_PER_MIN)) {
      res.status(429).json({ error: 'Demasiados intentos. Espera unos segundos.' });
      return;
    }

    const { sessionId } = req.params;
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
      string,
      unknown
    >;
    const shortCode = normalizeShortCode(body.shortCode);

    if (!isValidSessionId(sessionId) || shortCode.length !== 6) {
      res.status(400).json({ error: 'Solicitud de vinculación no válida.' });
      return;
    }

    const session = sessions.get(sessionId);
    if (!session || Date.now() >= session.expiresAtMs) {
      sessions.delete(sessionId);
      res.status(404).json({ error: 'El código QR ha caducado. Genera uno nuevo en tu TV.' });
      return;
    }

    if (!safeEqual(shortCode, session.shortCode)) {
      session.failedAttempts += 1;
      if (session.failedAttempts >= MAX_FAILED_CODE_ATTEMPTS) {
        sessions.delete(sessionId);
        res.status(429).json({ error: 'Demasiados intentos fallidos. Genera un nuevo código QR.' });
        return;
      }
      res.status(403).json({ error: 'El código no coincide con el televisor.' });
      return;
    }

    if (session.status !== 'pending' && session.status !== 'scanned') {
      res.status(409).json({ error: 'Este código ya fue utilizado o cancelado.' });
      return;
    }

    const googleIdToken = body.googleIdToken;
    if (typeof googleIdToken !== 'string' || !isPlausibleGoogleIdToken(googleIdToken)) {
      res.status(400).json({
        error: 'No se pudo validar el token de Google. Intenta confirmar de nuevo.',
      });
      return;
    }

    const verifiedGoogle = await verifyGoogleOAuthIdToken(googleIdToken, oAuthClientId || undefined);
    if (!verifiedGoogle) {
      res.status(401).json({
        error: 'La firma del token de Google no es válida o ha caducado. Vuelve a intentarlo.',
      });
      return;
    }

    // Re-check session validity after async certificate/signature verification
    if (!sessions.has(sessionId) || Date.now() >= session.expiresAtMs) {
      sessions.delete(sessionId);
      res.status(404).json({ error: 'El código QR ha caducado. Genera uno nuevo en tu TV.' });
      return;
    }
    if (session.status !== 'pending' && session.status !== 'scanned') {
      res.status(409).json({ error: 'Este código ya fue utilizado o cancelado.' });
      return;
    }

    session.googleIdToken = googleIdToken;
    session.displayName = verifiedGoogle.name ?? sanitizeOptionalText(body.displayName, 80);
    session.email = verifiedGoogle.email ?? sanitizeOptionalText(body.email, 254);
    session.photoURL = verifiedGoogle.picture ?? sanitizePhotoUrl(body.photoURL);
    session.status = 'approved';

    res.json({ ok: true, status: 'approved' });
  });

  // Phone cancels pairing
  app.post('/api/tv-auth/session/:sessionId/cancel', (req: Request, res: Response) => {
    setNoStoreHeaders(res);
    const ip = getClientIp(req);
    if (!checkRate(cancelLimits, ip, CANCEL_LIMIT_PER_MIN)) {
      res.status(429).json({ error: 'Demasiados intentos. Espera unos segundos.' });
      return;
    }

    const { sessionId } = req.params;
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
      string,
      unknown
    >;
    const shortCode = normalizeShortCode(body.shortCode);

    if (!isValidSessionId(sessionId) || shortCode.length !== 6) {
      res.status(400).json({ error: 'Solicitud no válida.' });
      return;
    }

    const session = sessions.get(sessionId);
    if (!session || Date.now() >= session.expiresAtMs) {
      sessions.delete(sessionId);
      res.status(404).json({ error: 'Sesión no encontrada.' });
      return;
    }

    if (!safeEqual(shortCode, session.shortCode)) {
      session.failedAttempts += 1;
      if (session.failedAttempts >= MAX_FAILED_CODE_ATTEMPTS) {
        sessions.delete(sessionId);
      }
      res.status(404).json({ error: 'Sesión no encontrada.' });
      return;
    }

    session.status = 'cancelled';
    session.googleIdToken = undefined;
    res.json({ ok: true });
  });

  // TV polls status with its private pollToken; approved credential is delivered once and deleted
  app.get('/api/tv-auth/session/:sessionId/poll', (req: Request, res: Response) => {
    setNoStoreHeaders(res);
    const ip = getClientIp(req);
    if (!checkRate(pollLimits, ip, POLL_LIMIT_PER_MIN)) {
      res.status(429).json({ error: 'Demasiadas consultas.' });
      return;
    }

    const { sessionId } = req.params;
    const pollToken = typeof req.headers['x-tv-poll-token'] === 'string'
      ? req.headers['x-tv-poll-token'].trim()
      : '';

    if (!isValidSessionId(sessionId) || !/^[a-f0-9]{48}$/.test(pollToken)) {
      res.status(401).json({ error: 'No autorizado.' });
      return;
    }

    const session = sessions.get(sessionId);
    if (!session || Date.now() >= session.expiresAtMs) {
      sessions.delete(sessionId);
      res.json({ status: 'expired' });
      return;
    }

    if (!safeEqualHash(pollToken, session.pollTokenHash)) {
      res.status(403).json({ error: 'Token no válido.' });
      return;
    }

    if (session.status === 'approved' && session.googleIdToken) {
      const payload = {
        status: 'approved' as const,
        googleIdToken: session.googleIdToken,
        displayName: session.displayName,
        email: session.email,
        photoURL: session.photoURL,
      };
      // Single-use: wipe immediately from memory after delivery
      sessions.delete(sessionId);
      res.json(payload);
      return;
    }

    if (session.status === 'cancelled') {
      sessions.delete(sessionId);
      res.json({ status: 'cancelled' });
      return;
    }

    res.json({
      status: session.status,
      expiresAt: session.expiresAtMs,
    });
  });
}
