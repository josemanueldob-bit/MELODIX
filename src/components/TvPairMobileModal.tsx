/*
 * SPDX-License-Identifier: GPL-3.0-or-later
 * Copyright (C) 2026 Colaboradores de MeloDix
 */

import { useEffect, useState } from 'react';
import { CheckCircle2, Loader2, Tv, XCircle } from 'lucide-react';
import {
  loginWithGoogleReturningCredential,
  mapAuthErrorMessage,
} from '../services/firebase';
import type { AppLanguage } from '../types/music';

interface TvPairMobileModalProps {
  sessionId: string;
  shortCode: string;
  language: AppLanguage;
  onDone: () => void;
}

type MobilePairState = 'checking' | 'ready' | 'approving' | 'approved' | 'error' | 'cancelled';

function formatCode(raw: string): string {
  const clean = raw.toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (clean.length <= 3) return clean;
  return `${clean.slice(0, 3)} ${clean.slice(3, 6)}`;
}

export function TvPairMobileModal({
  sessionId,
  shortCode,
  language,
  onDone,
}: TvPairMobileModalProps) {
  const isEn = language === 'en';
  const [state, setState] = useState<MobilePairState>('checking');
  const [errorMsg, setErrorMsg] = useState('');
  const [linkedEmail, setLinkedEmail] = useState('');

  useEffect(() => {
    let active = true;
    const verify = async () => {
      try {
        const res = await fetch(
          `/api/tv-auth/session/${encodeURIComponent(sessionId)}/info?c=${encodeURIComponent(shortCode)}`,
          { cache: 'no-store' },
        );
        const data = (await res.json().catch(() => ({}))) as { error?: string; status?: string };
        if (!active) return;
        if (!res.ok) {
          setState('error');
          setErrorMsg(
            data.error || (isEn ? 'This QR code has expired.' : 'El código QR ha caducado.'),
          );
          return;
        }
        setState('ready');
      } catch {
        if (!active) return;
        setState('error');
        setErrorMsg(
          isEn
            ? 'Could not reach MeloDix server.'
            : 'No pudimos conectar con el servidor de MeloDix.',
        );
      }
    };
    void verify();
    return () => {
      active = false;
    };
  }, [sessionId, shortCode, isEn]);

  const handleConfirm = async () => {
    setState('approving');
    setErrorMsg('');
    try {
      const { user, googleIdToken } = await loginWithGoogleReturningCredential();
      if (!googleIdToken) {
        setState('error');
        setErrorMsg(
          isEn
            ? 'Google did not return a pairing token. Please try again.'
            : 'Google no devolvió el token de vinculación. Vuelve a intentarlo.',
        );
        return;
      }

      const res = await fetch(
        `/api/tv-auth/session/${encodeURIComponent(sessionId)}/approve`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          cache: 'no-store',
          body: JSON.stringify({
            shortCode,
            googleIdToken,
            displayName: user.displayName || undefined,
            email: user.email || undefined,
            photoURL: user.photoURL || undefined,
          }),
        },
      );
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setState('error');
        setErrorMsg(
          data.error || (isEn ? 'Could not link your TV.' : 'No pudimos vincular tu TV.'),
        );
        return;
      }

      setLinkedEmail(user.email || user.displayName || '');
      setState('approved');
    } catch (err) {
      setState('error');
      setErrorMsg(mapAuthErrorMessage(err).message);
    }
  };

  const handleCancel = async () => {
    try {
      await fetch(`/api/tv-auth/session/${encodeURIComponent(sessionId)}/cancel`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ shortCode }),
      });
    } catch {
      // Non-fatal
    }
    setState('cancelled');
  };

  return (
    <div
      className="fixed inset-0 z-[220] flex items-center justify-center p-5 text-white"
      style={{
        background:
          'radial-gradient(circle at 50% 15%, rgba(124, 58, 237, 0.28) 0%, transparent 55%), #07050C',
      }}
    >
      <div className="w-full max-w-sm rounded-3xl bg-[#110D1B] border border-white/15 p-7 shadow-2xl shadow-black/70 flex flex-col items-center text-center gap-5">
        <div className="flex items-center gap-3">
          <img
            src="/icon.svg"
            alt="Logo de MeloDix"
            className="h-10 w-10 rounded-xl border border-white/20"
          />
          <span className="font-display text-xl font-bold">MeloDix TV</span>
        </div>

        <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-white/10">
          {state === 'approved' ? (
            <CheckCircle2 className="h-8 w-8 text-emerald-400" aria-hidden="true" />
          ) : state === 'error' || state === 'cancelled' ? (
            <XCircle className="h-8 w-8 text-rose-400" aria-hidden="true" />
          ) : state === 'checking' || state === 'approving' ? (
            <Loader2 className="h-8 w-8 animate-spin text-white" aria-hidden="true" />
          ) : (
            <Tv className="h-8 w-8 text-white" aria-hidden="true" />
          )}
        </div>

        {state === 'checking' && (
          <p className="text-base text-white/75">
            {isEn ? 'Checking TV code...' : 'Verificando código de la TV...'}
          </p>
        )}

        {(state === 'ready' || state === 'approving') && (
          <>
            <div>
              <h1 className="font-display text-2xl font-bold">
                {isEn ? 'Link this TV?' : '¿Vincular esta TV?'}
              </h1>
              <p className="mt-1.5 text-sm text-white/65">
                {isEn
                  ? 'Confirm the code matches your TV screen.'
                  : 'Comprueba que este código coincide con el de tu televisor.'}
              </p>
            </div>

            <div className="w-full rounded-2xl bg-white/[0.06] border border-white/12 py-3.5 px-4">
              <span className="font-mono text-3xl font-bold tracking-[0.2em] text-white tabular-nums">
                {formatCode(shortCode)}
              </span>
            </div>

            <button
              type="button"
              disabled={state === 'approving'}
              onClick={() => void handleConfirm()}
              className="w-full flex items-center justify-center gap-2 rounded-xl bg-white hover:bg-white/90 text-[#090611] py-3.5 text-base font-semibold transition-colors disabled:opacity-60"
            >
              {state === 'approving' && (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              )}
              <span>
                {isEn ? 'Confirm with Google' : 'Confirmar con Google en la TV'}
              </span>
            </button>

            <button
              type="button"
              disabled={state === 'approving'}
              onClick={() => void handleCancel()}
              className="text-sm text-white/60 hover:text-white transition-colors"
            >
              {isEn ? 'Cancel' : 'Cancelar'}
            </button>
          </>
        )}

        {state === 'approved' && (
          <>
            <div>
              <h1 className="font-display text-2xl font-bold text-white">
                {isEn ? 'TV linked!' : '¡TV vinculada!'}
              </h1>
              <p className="mt-2 text-sm text-white/70">
                {linkedEmail
                  ? isEn
                    ? `Your TV is now signing in as ${linkedEmail}.`
                    : `Tu televisor ya está iniciando sesión como ${linkedEmail}.`
                  : isEn
                    ? 'You can return to your TV now.'
                    : 'Ya puedes volver al televisor.'}
              </p>
            </div>
            <button
              type="button"
              onClick={onDone}
              className="w-full rounded-xl bg-white hover:bg-white/90 text-[#090611] py-3 text-base font-semibold transition-colors"
            >
              {isEn ? 'Open MeloDix' : 'Abrir MeloDix'}
            </button>
          </>
        )}

        {(state === 'error' || state === 'cancelled') && (
          <>
            <div>
              <h1 className="font-display text-xl font-bold text-white">
                {state === 'cancelled'
                  ? isEn
                    ? 'Cancelled'
                    : 'Cancelado'
                  : isEn
                    ? 'Could not link TV'
                    : 'No se pudo vincular'}
              </h1>
              {errorMsg && <p className="mt-2 text-sm text-white/65">{errorMsg}</p>}
            </div>
            <button
              type="button"
              onClick={onDone}
              className="w-full rounded-xl bg-white/15 hover:bg-white/25 text-white py-3 text-base font-medium transition-colors"
            >
              {isEn ? 'Go to MeloDix' : 'Ir a MeloDix'}
            </button>
          </>
        )}
      </div>
    </div>
  );
}
