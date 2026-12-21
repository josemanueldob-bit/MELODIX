/*
 * SPDX-License-Identifier: GPL-3.0-or-later
 * Copyright (C) 2026 Colaboradores de MeloDix
 */

import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import QRCode from 'qrcode';
import {
  CheckCircle2,
  Loader2,
  Mail,
  RefreshCw,
  Smartphone,
  ArrowLeft,
  Monitor,
} from 'lucide-react';
import {
  loginWithEmail,
  loginWithGoogleIdToken,
  mapAuthErrorMessage,
} from '../services/firebase';
import { isTvBackKey } from './TvModeStageParts';
import type { AppLanguage } from '../types/music';

interface TvQrLoginScreenProps {
  language: AppLanguage;
  onSkip: () => void;
  onExitTvMode: () => void;
  onAuthenticated: () => void;
  canExitTvMode?: boolean;
}

type QrPhase =
  | 'creating'
  | 'waiting'
  | 'scanned'
  | 'approved'
  | 'expired'
  | 'cancelled'
  | 'error';

interface PairSessionState {
  sessionId: string;
  shortCode: string;
  pollToken: string;
  expiresAt: number;
  qrUrl: string;
}

function formatCode(raw: string): string {
  const clean = raw.toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (clean.length <= 3) return clean;
  return `${clean.slice(0, 3)} ${clean.slice(3, 6)}`;
}

function formatCountdown(msRemaining: number): string {
  const totalSec = Math.max(0, Math.ceil(msRemaining / 1000));
  const min = Math.floor(totalSec / 60);
  const sec = totalSec % 60;
  return `${String(min).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
}

export function TvQrLoginScreen({
  language,
  onSkip,
  onExitTvMode,
  onAuthenticated,
  canExitTvMode = true,
}: TvQrLoginScreenProps) {
  const isEn = language === 'en';
  const [phase, setPhase] = useState<QrPhase>('creating');
  const [session, setSession] = useState<PairSessionState | null>(null);
  const [qrDataUrl, setQrDataUrl] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [msLeft, setMsLeft] = useState(0);
  const [approvedName, setApprovedName] = useState('');

  // Optional inline email/password login mode for users without Google
  const [emailMode, setEmailMode] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [emailLoading, setEmailLoading] = useState(false);
  const [emailError, setEmailError] = useState('');

  const pollTimerRef = useRef<number | null>(null);
  const createAbortRef = useRef<AbortController | null>(null);
  const mountedRef = useRef(true);
  const skipButtonRef = useRef<HTMLButtonElement | null>(null);
  const backToQrButtonRef = useRef<HTMLButtonElement | null>(null);

  // Ensure TV remotes always start with a visible focus ring and Back works intuitively
  useEffect(() => {
    const timer = window.setTimeout(() => {
      if (emailMode) {
        backToQrButtonRef.current?.focus();
      } else {
        skipButtonRef.current?.focus();
      }
    }, 60);
    return () => window.clearTimeout(timer);
  }, [emailMode]);

  useEffect(() => {
    const onBack = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isInput = Boolean(
        target &&
          (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable),
      );
      if (!isTvBackKey(e, isInput)) return;
      e.preventDefault();
      if (emailMode) {
        setEmailMode(false);
      } else {
        onSkip();
      }
    };
    window.addEventListener('keydown', onBack);
    return () => window.removeEventListener('keydown', onBack);
  }, [emailMode, onSkip]);

  const stopPolling = useCallback(() => {
    if (pollTimerRef.current !== null) {
      window.clearInterval(pollTimerRef.current);
      pollTimerRef.current = null;
    }
  }, []);

  const createSession = useCallback(async () => {
    stopPolling();
    createAbortRef.current?.abort();
    const abort = new AbortController();
    createAbortRef.current = abort;

    setPhase('creating');
    setErrorMsg('');
    setQrDataUrl('');
    setApprovedName('');

    const isLocalOrigin =
      typeof window === 'undefined' ||
      window.location.hostname === 'localhost' ||
      window.location.hostname === '127.0.0.1' ||
      !/^https?:\/\//i.test(window.location.origin);

    try {
      const res = await fetch('/api/tv-auth/session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        cache: 'no-store',
        signal: abort.signal,
      });
      if (!res.ok) {
        if (isLocalOrigin) {
          throw new Error(
            isEn
              ? 'QR login needs MeloDix TV connected to your web server URL. Sign in with email below for now.'
              : 'El inicio con QR necesita que la app de TV esté conectada al servidor web de MeloDix (no modo local). Mientras tanto, puedes entrar con tu correo.',
          );
        }
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(data.error || 'No se pudo generar el código QR.');
      }
      if (isLocalOrigin) {
        throw new Error(
          isEn
            ? 'Cannot generate a scannable QR link from localhost. Open MeloDix TV from your published URL or sign in with email.'
            : 'No se puede generar un QR escaneable desde localhost. Abre MeloDix TV desde la URL pública o entra con tu correo.',
        );
      }
      const data = (await res.json()) as {
        sessionId: string;
        shortCode: string;
        pollToken: string;
        expiresAt: number;
      };

      const origin = window.location.origin;
      const qrUrl = `${origin}/?tvpair=${encodeURIComponent(data.sessionId)}&c=${encodeURIComponent(data.shortCode)}`;
      const dataUrl = await QRCode.toDataURL(qrUrl, {
        width: 420,
        margin: 2,
        errorCorrectionLevel: 'M',
        color: {
          dark: '#0A0713',
          light: '#FFFFFF',
        },
      });

      if (!mountedRef.current || abort.signal.aborted) return;

      setSession({
        sessionId: data.sessionId,
        shortCode: data.shortCode,
        pollToken: data.pollToken,
        expiresAt: data.expiresAt,
        qrUrl,
      });
      setQrDataUrl(dataUrl);
      setMsLeft(Math.max(0, data.expiresAt - Date.now()));
      setPhase('waiting');
    } catch (err) {
      if (abort.signal.aborted || !mountedRef.current) return;
      setPhase('error');
      setErrorMsg(
        err instanceof Error
          ? err.message
          : isEn
            ? 'Could not generate QR code.'
            : 'No pudimos generar el código QR.',
      );
    }
  }, [isEn, stopPolling]);

  useEffect(() => {
    mountedRef.current = true;
    void createSession();
    return () => {
      mountedRef.current = false;
      stopPolling();
      createAbortRef.current?.abort();
    };
  }, [createSession, stopPolling]);

  // Countdown timer
  useEffect(() => {
    if (!session || (phase !== 'waiting' && phase !== 'scanned')) return;
    const tick = () => {
      const remaining = Math.max(0, session.expiresAt - Date.now());
      setMsLeft(remaining);
      if (remaining === 0) {
        stopPolling();
        setPhase('expired');
      }
    };
    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, [session, phase, stopPolling]);

  // Poll server for mobile scan / approval
  useEffect(() => {
    if (!session || (phase !== 'waiting' && phase !== 'scanned')) {
      stopPolling();
      return;
    }

    let inFlight = false;
    const poll = async () => {
      if (inFlight || !mountedRef.current) return;
      inFlight = true;
      try {
        const res = await fetch(
          `/api/tv-auth/session/${encodeURIComponent(session.sessionId)}/poll`,
          {
            method: 'GET',
            headers: {
              'X-TV-Poll-Token': session.pollToken,
            },
            cache: 'no-store',
          },
        );
        if (!res.ok) return;
        const data = (await res.json()) as {
          status?: string;
          googleIdToken?: string;
          displayName?: string;
          email?: string;
        };
        if (!mountedRef.current) return;

        if (data.status === 'scanned') {
          setPhase('scanned');
        } else if (data.status === 'expired') {
          stopPolling();
          setPhase('expired');
        } else if (data.status === 'cancelled') {
          stopPolling();
          setPhase('cancelled');
        } else if (data.status === 'approved' && data.googleIdToken) {
          stopPolling();
          setPhase('approved');
          setApprovedName(data.displayName || data.email || '');
          try {
            await loginWithGoogleIdToken(data.googleIdToken);
            if (!mountedRef.current) return;
            window.setTimeout(() => {
              if (mountedRef.current) onAuthenticated();
            }, 650);
          } catch (authErr) {
            if (!mountedRef.current) return;
            const mapped = mapAuthErrorMessage(authErr);
            setPhase('error');
            setErrorMsg(mapped.message);
          }
        }
      } catch {
        // Transient network hiccup: keep polling silently until expiry
      } finally {
        inFlight = false;
      }
    };

    pollTimerRef.current = window.setInterval(() => {
      void poll();
    }, 2000);
    return stopPolling;
  }, [session, phase, stopPolling, onAuthenticated]);

  const handleEmailSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!email.trim() || !password) return;
    setEmailLoading(true);
    setEmailError('');
    try {
      await loginWithEmail(email.trim(), password);
      onAuthenticated();
    } catch (err) {
      setEmailError(mapAuthErrorMessage(err).message);
    } finally {
      setEmailLoading(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[180] flex flex-col overflow-y-auto tv-no-scrollbar text-white select-none"
      style={{
        background:
          'radial-gradient(circle at 75% 32%, rgba(124, 58, 237, 0.24) 0%, transparent 54%), radial-gradient(circle at 18% 82%, rgba(56, 40, 96, 0.34) 0%, transparent 58%), #07050C',
      }}
    >
      {/* Top Bar */}
      <header className="shrink-0 flex items-center justify-between gap-6 px-8 lg:px-14 pt-7 pb-4">
        <div className="flex items-center gap-3.5 shrink-0">
          <img
            src="/icon.svg"
            alt="Logo de MeloDix"
            className="h-10 w-10 rounded-xl object-cover border border-white/20 shadow-lg shadow-black/50"
          />
          <span className="font-display text-2xl font-bold tracking-tight text-white whitespace-nowrap">
            MeloDix TV
          </span>
        </div>

        <div className="flex items-center gap-3">
          <button
            ref={skipButtonRef}
            type="button"
            data-tv-focusable="true"
            onClick={onSkip}
            className="px-5 py-2.5 rounded-xl bg-white/10 hover:bg-white/20 text-sm lg:text-base font-medium text-white transition-colors whitespace-nowrap"
          >
            {isEn ? 'Continue without account' : 'Continuar sin cuenta'}
          </button>
          {canExitTvMode && (
            <button
              type="button"
              data-tv-focusable="true"
              onClick={onExitTvMode}
              className="flex items-center gap-2 px-4 py-2.5 rounded-xl bg-white/[0.06] hover:bg-white/15 text-sm lg:text-base font-medium text-white/80 hover:text-white transition-colors whitespace-nowrap"
            >
              <Monitor className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{isEn ? 'Exit TV' : 'Salir TV'}</span>
            </button>
          )}
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 flex items-center justify-center px-8 lg:px-16 py-6">
        {!emailMode ? (
          <div className="w-full max-w-5xl grid grid-cols-1 lg:grid-cols-[1.15fr_0.85fr] gap-10 lg:gap-16 items-center">
            {/* Left: Instructions + Pairing Code */}
            <div className="flex flex-col gap-6">
              <div>
                <h1 className="font-display text-4xl sm:text-5xl lg:text-6xl font-bold tracking-tight text-white leading-[1.06]">
                  {isEn ? 'Log in on your TV' : 'Inicia sesión en tu TV'}
                </h1>
                <p className="mt-3 text-lg lg:text-xl text-white/65 max-w-xl">
                  {isEn
                    ? 'Scan the QR code with your phone to sync your favorites, playlists and listening history.'
                    : 'Escanea el código QR con tu móvil para conectar tus favoritos, playlists y tu cuenta al instante.'}
                </p>
              </div>

              <ol className="flex flex-col gap-3 text-base lg:text-lg text-white/85">
                <li className="flex items-center gap-3.5">
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white text-[#090611] font-bold text-sm">
                    1
                  </span>
                  <span>
                    {isEn ? 'Open the camera on your phone' : 'Abre la cámara de tu móvil'}
                  </span>
                </li>
                <li className="flex items-center gap-3.5">
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white text-[#090611] font-bold text-sm">
                    2
                  </span>
                  <span>
                    {isEn
                      ? 'Scan the QR code on the right'
                      : 'Escanea el código QR de la pantalla'}
                  </span>
                </li>
                <li className="flex items-center gap-3.5">
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white text-[#090611] font-bold text-sm">
                    3
                  </span>
                  <span>
                    {isEn
                      ? 'Tap confirm with Google on your phone'
                      : 'Pulsa confirmar con tu cuenta de MeloDix'}
                  </span>
                </li>
              </ol>

              {/* Big Pairing Code + Countdown */}
              <div className="flex flex-wrap items-center gap-5 pt-1">
                <div className="rounded-2xl bg-white/[0.07] border border-white/15 px-6 py-3.5">
                  <p className="text-xs uppercase tracking-[0.16em] text-white/55 font-medium">
                    {isEn ? 'Pairing code' : 'Código de vinculación'}
                  </p>
                  <p className="mt-1 font-mono text-3xl lg:text-4xl font-bold tracking-[0.18em] text-white tabular-nums">
                    {session ? formatCode(session.shortCode) : '--- ---'}
                  </p>
                </div>

                {(phase === 'waiting' || phase === 'scanned') && (
                  <div className="font-mono text-base tabular-nums text-white/60">
                    {isEn ? 'Expires in' : 'Caduca en'}{' '}
                    <span className="text-white font-semibold">{formatCountdown(msLeft)}</span>
                  </div>
                )}
              </div>

              {/* Live Status */}
              <div className="flex items-center gap-3 text-base lg:text-lg min-h-[28px]">
                {phase === 'creating' && (
                  <>
                    <Loader2 className="h-5 w-5 animate-spin text-white/75" aria-hidden="true" />
                    <span className="text-white/70">
                      {isEn ? 'Preparing QR code...' : 'Generando código QR...'}
                    </span>
                  </>
                )}
                {phase === 'waiting' && (
                  <>
                    <Smartphone className="h-5 w-5 text-white/75" aria-hidden="true" />
                    <span className="text-white/75">
                      {isEn
                        ? 'Waiting for scan from your phone...'
                        : 'Esperando escaneo desde tu móvil...'}
                    </span>
                  </>
                )}
                {phase === 'scanned' && (
                  <>
                    <Loader2 className="h-5 w-5 animate-spin text-emerald-300" aria-hidden="true" />
                    <span className="text-emerald-200 font-medium">
                      {isEn
                        ? 'Phone connected! Confirm sign-in on your mobile.'
                        : '¡Móvil conectado! Confirma en tu teléfono.'}
                    </span>
                  </>
                )}
                {phase === 'approved' && (
                  <>
                    <CheckCircle2 className="h-5 w-5 text-emerald-400" aria-hidden="true" />
                    <span className="text-emerald-200 font-semibold">
                      {approvedName
                        ? isEn
                          ? `Signing in as ${approvedName}...`
                          : `Iniciando sesión como ${approvedName}...`
                        : isEn
                          ? 'Signed in! Loading your TV...'
                          : '¡Listo! Conectando tu cuenta...'}
                    </span>
                  </>
                )}
                {(phase === 'expired' || phase === 'cancelled') && (
                  <span className="text-amber-200 font-medium">
                    {phase === 'cancelled'
                      ? isEn
                        ? 'Request cancelled from your phone.'
                        : 'Se canceló la solicitud desde tu móvil.'
                      : isEn
                        ? 'This QR code has expired.'
                        : 'El código QR ha caducado.'}
                  </span>
                )}
                {phase === 'error' && (
                  <span className="text-rose-200 font-medium">{errorMsg}</span>
                )}
              </div>

              {/* Actions */}
              <div className="flex flex-wrap items-center gap-3 pt-1">
                <button
                  type="button"
                  data-tv-focusable="true"
                  onClick={() => void createSession()}
                  disabled={phase === 'creating' || phase === 'approved'}
                  className="flex items-center gap-2.5 px-5 py-3 rounded-xl bg-white hover:bg-white/90 text-[#090611] text-base font-semibold transition-colors disabled:opacity-60"
                >
                  <RefreshCw className="h-4 w-4" aria-hidden="true" />
                  <span>{isEn ? 'New QR code' : 'Nuevo código QR'}</span>
                </button>
                <button
                  type="button"
                  data-tv-focusable="true"
                  onClick={() => {
                    setEmailError('');
                    setEmailMode(true);
                  }}
                  className="flex items-center gap-2.5 px-5 py-3 rounded-xl bg-white/10 hover:bg-white/20 text-white text-base font-medium transition-colors"
                >
                  <Mail className="h-4 w-4" aria-hidden="true" />
                  <span>{isEn ? 'Sign in with email' : 'Entrar con correo'}</span>
                </button>
              </div>
            </div>

            {/* Right: Crisp White High-Contrast QR Card */}
            <div className="flex flex-col items-center">
              <div className="relative flex h-[300px] w-[300px] sm:h-[340px] sm:w-[340px] lg:h-[380px] lg:w-[380px] items-center justify-center rounded-[28px] bg-white p-5 shadow-2xl shadow-black/70">
                {qrDataUrl && (phase === 'waiting' || phase === 'scanned') ? (
                  <img
                    src={qrDataUrl}
                    alt={isEn ? 'QR code to sign in on MeloDix TV' : 'Código QR para iniciar sesión en MeloDix TV'}
                    className="h-full w-full object-contain rounded-xl"
                  />
                ) : phase === 'creating' ? (
                  <Loader2 className="h-12 w-12 animate-spin text-[#1D1530]" aria-hidden="true" />
                ) : phase === 'approved' ? (
                  <CheckCircle2 className="h-24 w-24 text-emerald-500" aria-hidden="true" />
                ) : (
                  <div className="flex flex-col items-center gap-4 text-center px-4 text-[#140F22]">
                    <p className="text-lg font-semibold">
                      {phase === 'cancelled'
                        ? isEn
                          ? 'Cancelled'
                          : 'Cancelado'
                        : phase === 'error'
                          ? isEn
                            ? 'Error'
                            : 'Error'
                          : isEn
                            ? 'Code expired'
                            : 'Código caducado'}
                    </p>
                    <button
                      type="button"
                      data-tv-focusable="true"
                      onClick={() => void createSession()}
                      className="px-5 py-2.5 rounded-xl bg-[#090611] text-white text-sm font-semibold hover:bg-[#1E1630] transition-colors"
                    >
                      {isEn ? 'Generate new' : 'Generar otro'}
                    </button>
                  </div>
                )}

                {phase === 'scanned' && (
                  <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 rounded-[28px] bg-white/92 backdrop-blur-sm text-[#090611] p-6 text-center">
                    <Smartphone className="h-12 w-12 text-emerald-600" aria-hidden="true" />
                    <p className="text-xl font-bold">
                      {isEn ? 'Check your phone' : 'Mira tu móvil'}
                    </p>
                    <p className="text-sm text-[#3F3A4D]">
                      {isEn
                        ? 'Confirm sign-in to link your account.'
                        : 'Confirma el inicio de sesión para vincular tu cuenta.'}
                    </p>
                  </div>
                )}
              </div>

              <p className="mt-5 text-sm text-white/50 text-center max-w-xs">
                {isEn
                  ? 'Make sure the code on your phone matches the one shown here.'
                  : 'Comprueba que el código en tu móvil coincide con el de esta pantalla.'}
              </p>
            </div>
          </div>
        ) : (
          /* Inline Email / Password Login for TV */
          <form
            onSubmit={handleEmailSubmit}
            className="w-full max-w-md rounded-3xl bg-white/[0.06] border border-white/15 backdrop-blur-xl p-8 flex flex-col gap-5 shadow-2xl shadow-black/60"
          >
            <button
              ref={backToQrButtonRef}
              type="button"
              data-tv-focusable="true"
              onClick={() => setEmailMode(false)}
              className="self-start flex items-center gap-2 text-sm text-white/75 hover:text-white transition-colors"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              <span>{isEn ? 'Back to QR code' : 'Volver al código QR'}</span>
            </button>

            <h2 className="font-display text-3xl font-bold text-white">
              {isEn ? 'Sign in with email' : 'Entrar con correo'}
            </h2>

            <div className="flex flex-col gap-3.5">
              <label className="flex flex-col gap-1.5 text-sm text-white/75">
                <span>{isEn ? 'Email' : 'Correo electrónico'}</span>
                <input
                  type="email"
                  data-tv-focusable="true"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="tu@correo.com"
                  className="rounded-xl bg-white/10 border border-white/15 px-4 py-3 text-base text-white placeholder:text-white/35 focus:outline-none focus:border-white/70"
                />
              </label>
              <label className="flex flex-col gap-1.5 text-sm text-white/75">
                <span>{isEn ? 'Password' : 'Contraseña'}</span>
                <input
                  type="password"
                  data-tv-focusable="true"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="rounded-xl bg-white/10 border border-white/15 px-4 py-3 text-base text-white placeholder:text-white/35 focus:outline-none focus:border-white/70"
                />
              </label>
            </div>

            {emailError && (
              <p className="text-sm text-rose-200 bg-rose-500/15 border border-rose-400/25 rounded-xl px-4 py-2.5">
                {emailError}
              </p>
            )}

            <button
              type="submit"
              data-tv-focusable="true"
              disabled={emailLoading}
              className="mt-1 flex items-center justify-center gap-2 rounded-xl bg-white hover:bg-white/90 text-[#090611] py-3.5 text-base font-semibold transition-colors disabled:opacity-60"
            >
              {emailLoading && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
              <span>{isEn ? 'Sign in' : 'Iniciar sesión'}</span>
            </button>
          </form>
        )}
      </main>
    </div>
  );
}
