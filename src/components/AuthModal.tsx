/*
 * SPDX-License-Identifier: GPL-3.0-or-later
 * Copyright (C) 2026 Colaboradores de MeloDix
 */

import { useEffect, useState, type FormEvent } from 'react';
import {
  CheckCircle2,
  Cloud,
  KeyRound,
  LogOut,
  Mail,
  User as UserIcon,
  X,
} from 'lucide-react';
import type { User } from 'firebase/auth';
import {
  isAdminUser,
  linkPasswordToCurrentUser,
  loginWithEmail,
  loginWithGoogle,
  logoutAccount,
  mapAuthErrorMessage,
  registerWithEmail,
  resetPasswordWithEmail,
} from '../services/firebase';

import type { AppLanguage } from '../types/music';
import { getTranslations } from '../utils/i18n';

interface AuthModalProps {
  open: boolean;
  user: User | null;
  syncing: boolean;
  syncError?: string;
  onClose: () => void;
  language?: AppLanguage;
}

export function AuthModal({
  open,
  user,
  syncing,
  syncError,
  onClose,
  language = 'es',
}: AuthModalProps) {
  const t = getTranslations(language).auth;
  const isAdmin = isAdminUser(user);
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [linkPassword, setLinkPassword] = useState('');
  const [hasLinkedPassword, setHasLinkedPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [unauthorizedUrl, setUnauthorizedUrl] = useState('');
  const [infoMsg, setInfoMsg] = useState('');

  const hasPasswordProvider =
    hasLinkedPassword ||
    Boolean(user?.providerData?.some((p) => p.providerId === 'password'));

  useEffect(() => {
    setHasLinkedPassword(false);
    setLinkPassword('');
    setErrorMsg('');
    setUnauthorizedUrl('');
    setInfoMsg('');
  }, [user?.uid]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const cleanEmail = email.trim();
    if (!cleanEmail || !password) {
      setErrorMsg('Introduce tu correo y contraseña.');
      setInfoMsg('');
      return;
    }
    if (mode === 'register' && password.length < 6) {
      setErrorMsg('La contraseña debe tener al menos 6 caracteres.');
      setInfoMsg('');
      return;
    }

    setSubmitting(true);
    setErrorMsg('');
    setUnauthorizedUrl('');
    setInfoMsg('');
    try {
      if (mode === 'register') {
        await registerWithEmail(cleanEmail, password, displayName);
      } else {
        await loginWithEmail(cleanEmail, password);
      }
      setPassword('');
      onClose();
    } catch (err) {
      const mapped = mapAuthErrorMessage(err);
      setErrorMsg(mapped.message);
      setUnauthorizedUrl(mapped.unauthorizedDomainUrl ?? '');
    } finally {
      setSubmitting(false);
    }
  };

  const handlePasswordReset = async () => {
    const cleanEmail = email.trim();
    if (!cleanEmail) {
      setErrorMsg('Escribe primero tu correo electrónico arriba para enviarte el enlace.');
      setInfoMsg('');
      return;
    }
    setSubmitting(true);
    setErrorMsg('');
    setUnauthorizedUrl('');
    setInfoMsg('');
    try {
      await resetPasswordWithEmail(cleanEmail);
      setInfoMsg(
        `Hemos enviado un enlace a ${cleanEmail} para crear o restablecer tu contraseña (revisa también la carpeta de spam).`,
      );
    } catch (err) {
      const mapped = mapAuthErrorMessage(err);
      setErrorMsg(mapped.message);
      setUnauthorizedUrl(mapped.unauthorizedDomainUrl ?? '');
    } finally {
      setSubmitting(false);
    }
  };

  const handleGoogle = async () => {
    setSubmitting(true);
    setErrorMsg('');
    setUnauthorizedUrl('');
    setInfoMsg('');
    try {
      await loginWithGoogle();
      onClose();
    } catch (err) {
      const mapped = mapAuthErrorMessage(err);
      setErrorMsg(mapped.message);
      setUnauthorizedUrl(mapped.unauthorizedDomainUrl ?? '');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSignOut = async () => {
    setSubmitting(true);
    try {
      await logoutAccount();
      onClose();
    } finally {
      setSubmitting(false);
    }
  };

  const handleLinkPassword = async (e: FormEvent) => {
    e.preventDefault();
    if (linkPassword.length < 6) {
      setErrorMsg('La contraseña debe tener al menos 6 caracteres.');
      setInfoMsg('');
      return;
    }
    setSubmitting(true);
    setErrorMsg('');
    setInfoMsg('');
    try {
      await linkPasswordToCurrentUser(linkPassword);
      setHasLinkedPassword(true);
      setLinkPassword('');
      setInfoMsg('Contraseña vinculada. Ya puedes entrar también con tu correo y contraseña.');
    } catch (err) {
      setErrorMsg(mapAuthErrorMessage(err).message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="auth-modal-title"
        className="w-full max-w-md rounded-2xl border border-[#322952] bg-[#130F21] p-6 flex flex-col gap-5 shadow-2xl shadow-black/70"
      >
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-3">
            <img
              src="/assets/aistudio/Imagen_de_ChatGPT_18_dic_2026__09_29_52_e61e2569.png"
              alt="MeloDix"
              className="h-10 w-10 rounded-lg object-cover border border-[#3B2F63] shrink-0"
            />
            <div>
              <h2 id="auth-modal-title" className="font-display text-lg font-bold text-[#F5F3FF]">
                {user ? t.titleSignedIn : t.titleSignedOut}
              </h2>
              <p className="text-xs text-[#A79EC4]">
                {user ? t.subtitleSignedIn : t.subtitleSignedOut}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t.closeAria}
            className="p-1.5 rounded-md text-[#A79EC4] hover:text-[#F5F3FF] hover:bg-[#1D1733]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {user ? (
          <div className="flex flex-col gap-4">
            <div className="rounded-xl border border-[#2C204A] bg-[#0D0918] p-4 flex items-center gap-3.5">
              {user.photoURL ? (
                <img
                  src={user.photoURL}
                  alt={user.displayName || 'Avatar'}
                  referrerPolicy="no-referrer"
                  className="h-12 w-12 rounded-full object-cover border border-[#9333EA]"
                />
              ) : (
                <div className="h-12 w-12 rounded-full bg-[#9333EA]/25 border border-[#A855F7]/50 flex items-center justify-center text-[#E9D5FF] font-display font-bold text-lg">
                  {(user.displayName || user.email || 'M').charAt(0).toUpperCase()}
                </div>
              )}
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold text-[#F5F3FF] truncate">
                  {user.displayName || t.listenerFallback}
                </p>
                {isAdmin && (
                  <p className="text-[11px] font-semibold text-[#FACC15] leading-tight">
                    {t.admin}
                  </p>
                )}
                <p className="text-xs text-[#A79EC4] truncate">{user.email}</p>
                <p className="inline-flex items-center gap-1.5 text-[11px] text-[#C084FC] mt-1">
                  <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{syncing ? t.syncing : t.synced}</span>
                </p>
              </div>
            </div>

            <div className="rounded-xl border border-[#261C40] bg-[#0B0815] p-3.5 flex items-start gap-3 text-xs text-[#B6A9D6]">
              <Cloud className="h-4 w-4 text-[#C084FC] shrink-0 mt-0.5" aria-hidden="true" />
              <p>{t.cloudHint}</p>
            </div>

            {!hasPasswordProvider && user.email && (
              <form
                onSubmit={handleLinkPassword}
                className="rounded-xl border border-[#2C204A] bg-[#0D0918] p-3.5 flex flex-col gap-2.5"
                noValidate
              >
                <div className="flex flex-col gap-0.5">
                  <label
                    htmlFor="auth-link-password-input"
                    className="text-xs font-semibold text-[#DDD6FE]"
                  >
                    {t.linkPasswordLabel}
                  </label>
                  <p className="text-[11px] text-[#8B7FA8]">
                    {t.linkPasswordHint(user.email)}
                  </p>
                </div>
                <div className="flex gap-2">
                  <input
                    id="auth-link-password-input"
                    type="password"
                    value={linkPassword}
                    onChange={(e) => {
                      setLinkPassword(e.target.value);
                      if (errorMsg) setErrorMsg('');
                    }}
                    placeholder={t.minChars}
                    className="flex-1 min-w-0 rounded-lg border border-[#322952] bg-[#0A0812] px-3 py-2 text-xs text-[#F5F3FF] placeholder:text-[#7D709E] focus:border-[#A855F7] focus:outline-none"
                  />
                  <button
                    type="submit"
                    disabled={submitting}
                    className="px-3 py-2 rounded-lg bg-[#9333EA] hover:bg-[#A855F7] text-xs font-semibold text-white transition-colors disabled:opacity-50 shrink-0"
                  >
                    {t.linkBtn}
                  </button>
                </div>
              </form>
            )}

            {errorMsg && (
              <p
                role="alert"
                className="rounded-lg border border-[#F87171]/35 bg-[#F87171]/10 px-3 py-2 text-xs text-[#FCA5A5] leading-relaxed"
              >
                {errorMsg}
              </p>
            )}

            {infoMsg && (
              <p
                role="status"
                className="rounded-lg border border-[#A855F7]/40 bg-[#9333EA]/15 px-3 py-2 text-xs text-[#E9D5FF] leading-relaxed"
              >
                {infoMsg}
              </p>
            )}

            {syncError && (
              <p
                role="alert"
                className="rounded-xl border border-[#F87171]/35 bg-[#F87171]/10 px-3.5 py-2.5 text-xs text-[#FCA5A5] leading-relaxed"
              >
                {syncError}
              </p>
            )}

            <button
              type="button"
              disabled={submitting}
              onClick={handleSignOut}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl border border-[#3B2A63] bg-[#1B1230] hover:bg-[#271B45] text-sm font-semibold text-[#F5F3FF] transition-colors disabled:opacity-50"
            >
              <LogOut className="h-4 w-4 text-[#C084FC]" aria-hidden="true" />
              <span>{t.signOut}</span>
            </button>
          </div>
        ) : (
          <>
            <div className="grid grid-cols-2 rounded-xl border border-[#2C204A] bg-[#0B0815] p-1">
              <button
                type="button"
                onClick={() => {
                  setMode('login');
                  setErrorMsg('');
                  setInfoMsg('');
                }}
                className={`py-2 rounded-lg text-xs font-semibold transition-colors ${
                  mode === 'login'
                    ? 'bg-[#9333EA] text-white'
                    : 'text-[#A79EC4] hover:text-[#F5F3FF]'
                }`}
              >
                {t.tabLogin}
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('register');
                  setErrorMsg('');
                  setInfoMsg('');
                }}
                className={`py-2 rounded-lg text-xs font-semibold transition-colors ${
                  mode === 'register'
                    ? 'bg-[#9333EA] text-white'
                    : 'text-[#A79EC4] hover:text-[#F5F3FF]'
                }`}
              >
                {t.tabRegister}
              </button>
            </div>

            <form onSubmit={handleSubmit} className="flex flex-col gap-3.5" noValidate>
              {mode === 'register' && (
                <div className="flex flex-col gap-1.5">
                  <label htmlFor="auth-name-input" className="text-xs font-medium text-[#DDD6FE]">
                    {t.displayName}
                  </label>
                  <div className="relative">
                    <UserIcon
                      className="h-4 w-4 text-[#8B7FA8] absolute left-3 top-1/2 -translate-y-1/2"
                      aria-hidden="true"
                    />
                    <input
                      id="auth-name-input"
                      type="text"
                      value={displayName}
                      onChange={(e) => setDisplayName(e.target.value)}
                      placeholder={t.displayNamePlaceholder}
                      className="w-full rounded-lg border border-[#322952] bg-[#0A0812] pl-9 pr-3 py-2.5 text-sm text-[#F5F3FF] placeholder:text-[#7D709E] focus:border-[#A855F7] focus:outline-none"
                    />
                  </div>
                </div>
              )}

              <div className="flex flex-col gap-1.5">
                <label htmlFor="auth-email-input" className="text-xs font-medium text-[#DDD6FE]">
                  {t.email}
                </label>
                <div className="relative">
                  <Mail
                    className="h-4 w-4 text-[#8B7FA8] absolute left-3 top-1/2 -translate-y-1/2"
                    aria-hidden="true"
                  />
                  <input
                    id="auth-email-input"
                    type="email"
                    required
                    value={email}
                    onChange={(e) => {
                      setEmail(e.target.value);
                      if (errorMsg) setErrorMsg('');
                      if (infoMsg) setInfoMsg('');
                    }}
                    placeholder={t.emailPlaceholder}
                    className="w-full rounded-lg border border-[#322952] bg-[#0A0812] pl-9 pr-3 py-2.5 text-sm text-[#F5F3FF] placeholder:text-[#7D709E] focus:border-[#A855F7] focus:outline-none"
                  />
                </div>
              </div>

              <div className="flex flex-col gap-1.5">
                <div className="flex items-center justify-between gap-2">
                  <label htmlFor="auth-password-input" className="text-xs font-medium text-[#DDD6FE]">
                    {t.password}
                  </label>
                  {mode === 'login' && (
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={handlePasswordReset}
                      className="text-[11px] font-medium text-[#C084FC] hover:text-[#E9D5FF] underline underline-offset-2 disabled:opacity-50"
                    >
                      {t.forgotPassword}
                    </button>
                  )}
                </div>
                <div className="relative">
                  <KeyRound
                    className="h-4 w-4 text-[#8B7FA8] absolute left-3 top-1/2 -translate-y-1/2"
                    aria-hidden="true"
                  />
                  <input
                    id="auth-password-input"
                    type="password"
                    required
                    value={password}
                    onChange={(e) => {
                      setPassword(e.target.value);
                      if (errorMsg) setErrorMsg('');
                      if (infoMsg) setInfoMsg('');
                    }}
                    placeholder={mode === 'register' ? t.minChars : '••••••••'}
                    className="w-full rounded-lg border border-[#322952] bg-[#0A0812] pl-9 pr-3 py-2.5 text-sm text-[#F5F3FF] placeholder:text-[#7D709E] focus:border-[#A855F7] focus:outline-none"
                  />
                </div>
              </div>

              {errorMsg && (
                <div
                  role="alert"
                  className="rounded-lg border border-[#F87171]/35 bg-[#F87171]/10 px-3 py-2 text-xs text-[#FCA5A5] leading-relaxed flex flex-col gap-2"
                >
                  <p>{errorMsg}</p>
                  {unauthorizedUrl && (
                    <a
                      href={unauthorizedUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex self-start items-center gap-1.5 rounded-md bg-[#F87171]/20 hover:bg-[#F87171]/30 border border-[#F87171]/40 px-2.5 py-1 text-[11px] font-semibold text-white transition-colors"
                    >
                      {unauthorizedUrl.includes('/settings/general')
                        ? (language === 'en'
                            ? 'Open Firebase Console → Project settings'
                            : 'Abrir Firebase Console → Configuración del proyecto')
                        : (language === 'en'
                            ? 'Open Firebase Console → Authorized domains'
                            : 'Abrir Firebase Console → Authorized domains')}
                    </a>
                  )}
                </div>
              )}

              {infoMsg && (
                <p
                  role="status"
                  className="rounded-lg border border-[#A855F7]/40 bg-[#9333EA]/15 px-3 py-2 text-xs text-[#E9D5FF] leading-relaxed"
                >
                  {infoMsg}
                </p>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="w-full py-2.5 rounded-xl bg-[#9333EA] hover:bg-[#A855F7] text-sm font-semibold text-white transition-colors disabled:opacity-50"
              >
                {submitting
                  ? t.connecting
                  : mode === 'register'
                    ? t.registerSubmit
                    : t.loginSubmit}
              </button>
            </form>

            <div className="flex items-center gap-3">
              <span className="h-px flex-1 bg-[#261D3D]" />
              <span className="text-[11px] uppercase tracking-wider text-[#8B7FA8]">{t.orDivider}</span>
              <span className="h-px flex-1 bg-[#261D3D]" />
            </div>

            <button
              type="button"
              disabled={submitting}
              onClick={handleGoogle}
              className="w-full inline-flex items-center justify-center gap-2.5 px-4 py-2.5 rounded-xl border border-[#38275E] bg-[#171029] hover:bg-[#22173D] text-sm font-medium text-[#F5F3FF] transition-colors disabled:opacity-50"
            >
              <svg className="h-4 w-4" viewBox="0 0 24 24" aria-hidden="true">
                <path
                  fill="#EA4335"
                  d="M12 10.2v3.9h5.5c-.2 1.3-1.5 3.9-5.5 3.9-3.3 0-6-2.7-6-6s2.7-6 6-6c1.9 0 3.1.8 3.8 1.5l2.6-2.5C16.7 3.4 14.6 2.5 12 2.5 6.8 2.5 2.5 6.8 2.5 12s4.3 9.5 9.5 9.5c5.5 0 9.1-3.8 9.1-9.2 0-.6-.1-1.1-.2-1.6H12z"
                />
              </svg>
              <span>{t.continueGoogle}</span>
            </button>
          </>
        )}
      </div>
    </div>
  );
}
