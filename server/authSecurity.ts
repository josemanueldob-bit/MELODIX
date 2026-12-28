/*
 * SPDX-License-Identifier: GPL-3.0-or-later
 * Copyright (C) 2026 Colaboradores de MeloDix
 */

import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import type { NextFunction, Request, Response } from 'express';

const FIREBASE_CERTS_URL =
  'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';
const GOOGLE_OAUTH_CERTS_URL = 'https://www.googleapis.com/oauth2/v1/certs';

interface CachedCerts {
  certs: Record<string, string>;
  expiresAtMs: number;
}

export interface FirebaseServerAuthConfig {
  projectId: string;
  oAuthClientId: string;
}

export interface VerifiedFirebaseUser {
  uid: string;
  email?: string;
  emailVerified: boolean;
  name?: string;
}

export interface VerifiedGoogleOAuthUser {
  sub: string;
  email?: string;
  emailVerified: boolean;
  name?: string;
  picture?: string;
}

let firebaseCertCache: CachedCerts | null = null;
let googleOAuthCertCache: CachedCerts | null = null;

function base64UrlDecode(input: string): Buffer {
  const normalized = input.replace(/-/g, '+').replace(/_/g, '/');
  const pad = normalized.length % 4;
  return Buffer.from(pad ? normalized + '='.repeat(4 - pad) : normalized, 'base64');
}

function parseMaxAgeSeconds(cacheControl: string): number {
  const match = cacheControl.match(/max-age=(\d+)/i);
  if (!match) return 3600;
  return Math.min(21600, Math.max(300, Number(match[1])));
}

async function fetchCertsCached(url: string, current: CachedCerts | null): Promise<CachedCerts> {
  const now = Date.now();
  if (current && current.expiresAtMs > now) return current;
  const res = await fetch(url, { signal: AbortSignal.timeout(4500) });
  if (!res.ok) {
    throw new Error(`Failed to fetch public certificates (${res.status})`);
  }
  const certs = (await res.json()) as Record<string, string>;
  const ttlSec = parseMaxAgeSeconds(res.headers.get('cache-control') || '');
  return { certs, expiresAtMs: now + ttlSec * 1000 };
}

export function loadFirebaseServerAuthConfig(appRoot: string): FirebaseServerAuthConfig {
  let projectId = (process.env.FIREBASE_PROJECT_ID || '').trim();
  let oAuthClientId = (process.env.GOOGLE_OAUTH_CLIENT_ID || '').trim();
  if (!projectId || !oAuthClientId) {
    try {
      const cfgPath = path.resolve(appRoot, 'firebase-applet-config.json');
      if (fs.existsSync(cfgPath)) {
        const raw = JSON.parse(fs.readFileSync(cfgPath, 'utf8')) as {
          projectId?: unknown;
          oAuthClientId?: unknown;
        };
        if (!projectId && typeof raw.projectId === 'string') projectId = raw.projectId.trim();
        if (!oAuthClientId && typeof raw.oAuthClientId === 'string') {
          oAuthClientId = raw.oAuthClientId.trim();
        }
      }
    } catch {
      // Fall back to env vars only
    }
  }
  return { projectId, oAuthClientId };
}

export function getClientIp(req: Request): string {
  const expressIp = typeof req.ip === 'string' ? req.ip.trim() : '';
  const socketIp = (req.socket?.remoteAddress || 'unknown').trim();
  // When behind a managed proxy (Cloud Run / explicit trust proxy), the proxy appends
  // the real client IP at the end of X-Forwarded-For; never trust the client-controlled first hop.
  const isBehindProxy = Boolean(process.env.K_SERVICE || process.env.TRUST_PROXY === '1');
  if (isBehindProxy) {
    if (expressIp && expressIp !== socketIp) return expressIp.slice(0, 64);
    const fwd = req.headers['x-forwarded-for'];
    if (typeof fwd === 'string' && fwd.length > 0) {
      const parts = fwd.split(',').map((s) => s.trim()).filter(Boolean);
      const rightmost = parts[parts.length - 1]?.slice(0, 64);
      if (rightmost) return rightmost;
    }
  }
  return (expressIp || socketIp || 'unknown').slice(0, 64);
}

export function createIpRateLimiter(options: {
  windowMs: number;
  maxRequests: number;
  maxBuckets?: number;
  message?: string;
  skip?: (req: Request) => boolean;
}) {
  const buckets = new Map<string, { count: number; resetAt: number }>();
  const maxBuckets = options.maxBuckets ?? 2000;
  const message = options.message ?? 'Demasiadas peticiones seguidas. Espera un momento.';

  return (req: Request, res: Response, next: NextFunction): void => {
    if (options.skip?.(req)) {
      next();
      return;
    }
    const clientIp = getClientIp(req);
    const now = Date.now();
    if (buckets.size > maxBuckets) {
      for (const [k, v] of buckets) {
        if (v.resetAt <= now) buckets.delete(k);
      }
      if (buckets.size > maxBuckets) {
        const oldest = buckets.keys().next().value;
        if (oldest) buckets.delete(oldest);
      }
    }
    const bucket = buckets.get(clientIp);
    if (!bucket || bucket.resetAt <= now) {
      buckets.set(clientIp, { count: 1, resetAt: now + options.windowMs });
      next();
      return;
    }
    bucket.count += 1;
    if (bucket.count > options.maxRequests) {
      res.setHeader('Retry-After', String(Math.max(1, Math.ceil((bucket.resetAt - now) / 1000))));
      res.status(429).json({ error: message });
      return;
    }
    next();
  };
}

function verifyRs256Jwt(
  token: string,
  certs: Record<string, string>,
): Record<string, unknown> | null {
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  if (!parts.every((p) => p.length > 0 && /^[A-Za-z0-9\-_]+$/.test(p))) return null;
  const [headerB64, payloadB64, sigB64] = parts;
  const header = JSON.parse(base64UrlDecode(headerB64).toString('utf8')) as {
    alg?: unknown;
    kid?: unknown;
  };
  if (header.alg !== 'RS256' || typeof header.kid !== 'string') return null;
  const certPem = certs[header.kid];
  if (!certPem) return null;
  const verifier = crypto.createVerify('RSA-SHA256');
  verifier.update(`${headerB64}.${payloadB64}`);
  verifier.end();
  const valid = verifier.verify(certPem, base64UrlDecode(sigB64));
  if (!valid) return null;
  const payload = JSON.parse(base64UrlDecode(payloadB64).toString('utf8')) as unknown;
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return null;
  return payload as Record<string, unknown>;
}

export async function verifyFirebaseIdToken(
  token: string,
  expectedProjectId: string,
): Promise<VerifiedFirebaseUser | null> {
  if (!token || token.length < 100 || token.length > 8192 || !expectedProjectId) return null;
  try {
    firebaseCertCache = await fetchCertsCached(FIREBASE_CERTS_URL, firebaseCertCache);
    const payload = verifyRs256Jwt(token, firebaseCertCache.certs);
    if (!payload) return null;
    const nowSec = Math.floor(Date.now() / 1000);
    const exp = typeof payload.exp === 'number' ? payload.exp : 0;
    const iat = typeof payload.iat === 'number' ? payload.iat : 0;
    if (exp <= nowSec || (iat > 0 && iat > nowSec + 300)) return null;
    if (payload.aud !== expectedProjectId) return null;
    if (payload.iss !== `https://securetoken.google.com/${expectedProjectId}`) return null;
    const uid = typeof payload.sub === 'string' ? payload.sub : typeof payload.user_id === 'string' ? payload.user_id : '';
    if (!uid || uid.length > 128) return null;
    return {
      uid,
      email: typeof payload.email === 'string' ? payload.email.slice(0, 254) : undefined,
      emailVerified: payload.email_verified === true,
      name: typeof payload.name === 'string' ? payload.name.trim().slice(0, 80) : undefined,
    };
  } catch {
    return null;
  }
}

export async function verifyGoogleOAuthIdToken(
  token: string,
  expectedClientId?: string,
): Promise<VerifiedGoogleOAuthUser | null> {
  if (!token || token.length < 100 || token.length > 8192) return null;
  try {
    googleOAuthCertCache = await fetchCertsCached(GOOGLE_OAUTH_CERTS_URL, googleOAuthCertCache);
    const payload = verifyRs256Jwt(token, googleOAuthCertCache.certs);
    if (!payload) return null;
    const nowSec = Math.floor(Date.now() / 1000);
    const exp = typeof payload.exp === 'number' ? payload.exp : 0;
    const iat = typeof payload.iat === 'number' ? payload.iat : 0;
    if (exp <= nowSec + 15 || (iat > 0 && iat > nowSec + 300)) return null;
    const iss = typeof payload.iss === 'string' ? payload.iss : '';
    if (iss !== 'https://accounts.google.com' && iss !== 'accounts.google.com') return null;
    if (expectedClientId && payload.aud !== expectedClientId) return null;
    const sub = typeof payload.sub === 'string' ? payload.sub : '';
    if (!sub || sub.length > 128) return null;
    const picture =
      typeof payload.picture === 'string' && /^https:\/\//i.test(payload.picture)
        ? payload.picture.slice(0, 600)
        : undefined;
    return {
      sub,
      email: typeof payload.email === 'string' ? payload.email.slice(0, 254) : undefined,
      emailVerified: payload.email_verified === true,
      name: typeof payload.name === 'string' ? payload.name.trim().slice(0, 80) : undefined,
      picture,
    };
  } catch {
    return null;
  }
}

export function isPrivateIpAddress(rawIp: string): boolean {
  const ip = rawIp.trim().toLowerCase().replace(/^\[|\]$/g, '');
  const version = net.isIP(ip);
  if (version === 4) {
    const parts = ip.split('.').map(Number);
    if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
      return true;
    }
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
    if (a === 169 && b === 254) return true; // Link-local & cloud metadata
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 192 && b === 0) return true;
    if (a >= 224) return true; // Multicast & reserved
    return false;
  }
  if (version === 6) {
    if (ip === '::' || ip === '::1') return true;
    if (ip.startsWith('fc') || ip.startsWith('fd')) return true; // Unique local
    if (/^fe[89ab]/.test(ip)) return true; // Link-local
    if (ip.startsWith('ff')) return true; // Multicast
    const mapped = ip.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/i);
    if (mapped) return isPrivateIpAddress(mapped[1]);
    return false;
  }
  return true;
}

export async function validatePublicHttpsUrl(rawUrl: string): Promise<URL | null> {
  if (!rawUrl || rawUrl.length > 1000) return null;
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return null;
  }
  if (parsed.protocol !== 'https:') return null;
  if (parsed.username || parsed.password) return null;
  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (
    !host ||
    host === 'localhost' ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host.endsWith('.localhost')
  ) {
    return null;
  }
  if (net.isIP(host)) {
    return isPrivateIpAddress(host) ? null : parsed;
  }
  try {
    const records = await dns.lookup(host, { all: true, verbatim: true });
    if (!Array.isArray(records) || records.length === 0) return null;
    for (const rec of records) {
      if (!rec.address || isPrivateIpAddress(rec.address)) {
        return null;
      }
    }
    return parsed;
  } catch {
    return null;
  }
}

export function extractBearerToken(req: Request): string | null {
  const header = req.headers.authorization;
  if (typeof header !== 'string') return null;
  const match = /^Bearer\s+(\S+)$/i.exec(header.trim());
  return match ? match[1] : null;
}

export function isAllowedCoverCorsOrigin(origin: string | undefined, reqHost: string | undefined): string | null {
  if (!origin) return null;
  let parsed: URL;
  try {
    parsed = new URL(origin);
  } catch {
    return null;
  }
  const host = parsed.hostname.toLowerCase();
  if (reqHost) {
    const normalizedReqHost = reqHost.split(':')[0]?.toLowerCase();
    if (normalizedReqHost && host === normalizedReqHost) {
      return origin;
    }
  }
  if (
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host.endsWith('.run.app') ||
    origin === 'capacitor://localhost' ||
    origin === 'https://localhost'
  ) {
    return origin;
  }
  return null;
}
