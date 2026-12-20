/*
 * SPDX-License-Identifier: GPL-3.0-or-later
 * Copyright (C) 2026 Colaboradores de MeloDix
 */

import { initializeApp } from 'firebase/app';
import {
  EmailAuthProvider,
  GoogleAuthProvider,
  browserLocalPersistence,
  createUserWithEmailAndPassword,
  getAuth,
  indexedDBLocalPersistence,
  initializeAuth,
  linkWithCredential,
  reauthenticateWithCredential,
  reauthenticateWithPopup,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithCredential,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
  type Auth,
  type User,
} from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';
import {
  hasNativeGoogleSignIn,
  nativeGoogleSignOut,
  nativeSignInWithGoogle,
} from './nativeMedia';
import { isCapacitorNative } from './platform';

export const app = initializeApp(firebaseConfig);

function createFirebaseAuth(): Auth {
  if (isCapacitorNative()) {
    try {
      return initializeAuth(app, {
        persistence: [browserLocalPersistence, indexedDBLocalPersistence],
      });
    } catch {
      return getAuth(app);
    }
  }
  return getAuth(app);
}

export const auth: Auth = createFirebaseAuth();
export const FIREBASE_PROJECT_ID = firebaseConfig.projectId;
export const FIREBASE_DATABASE_ID = firebaseConfig.firestoreDatabaseId;
export const ADMIN_EMAIL = 'jose.manuel.dob@gmail.com';
export const ADMIN_EMAILS = [
  'jose.manuel.dob@gmail.com',
  'carla.macias2622@gmail.com',
] as const;

const ADMIN_EMAIL_SET = new Set<string>(ADMIN_EMAILS);

export function isAdminUser(user: User | null | undefined): boolean {
  if (!user) return false;
  if (user.email && ADMIN_EMAIL_SET.has(user.email.trim().toLowerCase())) {
    return true;
  }
  return Boolean(
    user.providerData?.some(
      (p) => p.email && ADMIN_EMAIL_SET.has(p.email.trim().toLowerCase()),
    ),
  );
}

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null,
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export async function registerWithEmail(
  email: string,
  password: string,
  displayName: string,
): Promise<User> {
  const cred = await createUserWithEmailAndPassword(auth, email.trim(), password);
  const cleanName = displayName.trim() || email.trim().split('@')[0] || 'Oyente MeloDix';
  try {
    await updateProfile(cred.user, { displayName: cleanName.slice(0, 80) });
  } catch {
    // Non-fatal profile name update
  }
  try {
    await sendEmailVerification(cred.user);
  } catch {
    // Non-fatal verification dispatch
  }
  return cred.user;
}

export async function loginWithEmail(email: string, password: string): Promise<User> {
  const cred = await signInWithEmailAndPassword(auth, email.trim(), password);
  return cred.user;
}

export async function resetPasswordWithEmail(email: string): Promise<void> {
  await sendPasswordResetEmail(auth, email.trim());
}

export async function loginWithGoogle(): Promise<User> {
  if (isCapacitorNative()) {
    if (!hasNativeGoogleSignIn()) {
      const err = new Error('Actualiza el APK para usar Google en el móvil.') as Error & { code?: string };
      err.code = 'auth/native-google-update-required';
      throw err;
    }
    const idToken = await nativeSignInWithGoogle(firebaseConfig.oAuthClientId);
    const credential = GoogleAuthProvider.credential(idToken);
    const cred = await signInWithCredential(auth, credential);
    return cred.user;
  }
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  const cred = await signInWithPopup(auth, provider);
  return cred.user;
}

export async function loginWithGoogleReturningCredential(): Promise<{
  user: User;
  googleIdToken: string | null;
}> {
  if (isCapacitorNative()) {
    if (!hasNativeGoogleSignIn()) {
      const err = new Error('Actualiza el APK para usar Google en el móvil.') as Error & { code?: string };
      err.code = 'auth/native-google-update-required';
      throw err;
    }
    const idToken = await nativeSignInWithGoogle(firebaseConfig.oAuthClientId);
    const credential = GoogleAuthProvider.credential(idToken);
    const cred = await signInWithCredential(auth, credential);
    return { user: cred.user, googleIdToken: idToken || null };
  }
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  const cred = await signInWithPopup(auth, provider);
  const oauthCred = GoogleAuthProvider.credentialFromResult(cred);
  return { user: cred.user, googleIdToken: oauthCred?.idToken ?? null };
}

export async function loginWithGoogleIdToken(googleIdToken: string): Promise<User> {
  const credential = GoogleAuthProvider.credential(googleIdToken);
  const cred = await signInWithCredential(auth, credential);
  return cred.user;
}

export async function logoutAccount(): Promise<void> {
  if (isCapacitorNative()) {
    nativeGoogleSignOut();
  }
  await signOut(auth);
}

export async function linkPasswordToCurrentUser(newPassword: string): Promise<User> {
  const user = auth.currentUser;
  if (!user || !user.email) {
    throw new Error('No hay una sesión con correo electrónico activa.');
  }
  const credential = EmailAuthProvider.credential(user.email, newPassword);
  try {
    const res = await linkWithCredential(user, credential);
    return res.user;
  } catch (err) {
    const code =
      typeof err === 'object' && err !== null && 'code' in err
        ? String((err as { code?: unknown }).code)
        : '';
    if (code === 'auth/requires-recent-login') {
      if (isCapacitorNative() && hasNativeGoogleSignIn()) {
        const idToken = await nativeSignInWithGoogle(firebaseConfig.oAuthClientId);
        await reauthenticateWithCredential(user, GoogleAuthProvider.credential(idToken));
      } else {
        const provider = new GoogleAuthProvider();
        provider.setCustomParameters({ prompt: 'select_account' });
        await reauthenticateWithPopup(user, provider);
      }
      const res = await linkWithCredential(user, credential);
      return res.user;
    }
    throw err;
  }
}

export function mapAuthErrorMessage(error: unknown): {
  message: string;
  needsEmailProviderEnable?: boolean;
  unauthorizedDomainUrl?: string;
} {
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code?: unknown }).code)
      : '';
  const rawMessage =
    error instanceof Error
      ? error.message
      : typeof error === 'object' && error !== null && 'message' in error
        ? String((error as { message?: unknown }).message)
        : '';

  if (code === 'auth/native-google-update-required') {
    return {
      message:
        'Esta versión del APK no incluye el acceso nativo de Google. Instala la nueva versión compilada o inicia sesión con correo y contraseña.',
    };
  }
  if (rawMessage.includes('GOOGLE_SIGNIN_CANCELLED') || rawMessage.includes('12501')) {
    return { message: 'Se canceló el inicio de sesión con Google.' };
  }
  if (rawMessage.includes('DEVELOPER_ERROR') || rawMessage.includes('10:') || rawMessage.endsWith('_10')) {
    return {
      unauthorizedDomainUrl: `https://console.firebase.google.com/project/${FIREBASE_PROJECT_ID}/settings/general`,
      message:
        'Falta registrar la app Android (com.melodix.app) y su huella SHA-1 en Firebase Console → Project settings. Mientras tanto puedes entrar con correo y contraseña.',
    };
  }
  if (code === 'auth/native-google-missing-token') {
    return {
      message:
        'Google no devolvió el token de sesión. Comprueba la configuración OAuth en Firebase Console o entra con correo y contraseña.',
    };
  }
  if (code === 'auth/operation-not-allowed') {
    return {
      needsEmailProviderEnable: true,
      message:
        'Este método de acceso no está activado en Firebase Console (Authentication → Sign-in method) o la página necesita recargarse. Recarga la ventana e inténtalo de nuevo.',
    };
  }
  if (code === 'auth/operation-not-supported-in-this-environment' || code === 'auth/web-storage-unsupported') {
    return {
      message:
        'Este entorno móvil no admite ventanas emergentes de Google. Usa el acceso con correo y contraseña o instala la última versión del APK.',
    };
  }
  if (code === 'auth/email-already-in-use') {
    return {
      message:
        'Ya existe una cuenta con ese correo. Usa "Iniciar sesión", "Continuar con Google" o restablece tu contraseña.',
    };
  }
  if (code === 'auth/invalid-email') {
    return { message: 'El formato del correo electrónico no es válido.' };
  }
  if (code === 'auth/weak-password' || code === 'auth/password-does-not-meet-requirements') {
    return {
      message:
        'La contraseña debe tener al menos 6 caracteres y cumplir los requisitos de seguridad configurados.',
    };
  }
  if (code === 'auth/provider-already-linked' || code === 'auth/credential-already-in-use') {
    return {
      message: 'Esta cuenta ya tiene una contraseña vinculada para entrar con correo.',
    };
  }
  if (code === 'auth/requires-recent-login') {
    return {
      message: 'Por seguridad, vuelve a iniciar sesión con Google antes de vincular una contraseña.',
    };
  }
  if (
    code === 'auth/invalid-credential' ||
    code === 'auth/wrong-password' ||
    code === 'auth/user-not-found'
  ) {
    return {
      message:
        'Correo o contraseña incorrectos. Si te registraste con Google en el ordenador, pulsa "¿Olvidaste tu contraseña?" para crear una contraseña, o pulsa "Crear cuenta".',
    };
  }
  if (code === 'auth/account-exists-with-different-credential') {
    return {
      message:
        'Ese correo ya está vinculado con otro método de acceso. Inicia sesión con Google o restablece la contraseña.',
    };
  }
  if (code === 'auth/popup-blocked') {
    return {
      message:
        'El sistema bloqueó la ventana de Google. Permite ventanas emergentes o entra con correo y contraseña.',
    };
  }
  if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
    return { message: 'Se cerró la ventana de acceso antes de completar el inicio.' };
  }
  if (code === 'auth/unauthorized-domain') {
    const host = typeof window !== 'undefined' ? window.location.hostname : '';
    const domain = host || 'localhost';
    return {
      unauthorizedDomainUrl: `https://console.firebase.google.com/project/${FIREBASE_PROJECT_ID}/authentication/settings`,
      message: `El dominio (${domain}) debe añadirse en Firebase Console → Authentication → Settings → Authorized domains.`,
    };
  }
  if (code === 'auth/network-request-failed') {
    return { message: 'Error de red al conectar con Firebase. Revisa tu conexión e inténtalo de nuevo.' };
  }
  if (code === 'auth/too-many-requests') {
    return { message: 'Demasiados intentos seguidos. Espera un momento antes de volver a probar.' };
  }
  return {
    message: code
      ? `No pudimos completar el acceso (${code}). Inténtalo de nuevo o recarga la página.`
      : rawMessage
        ? `No pudimos completar el acceso: ${rawMessage.slice(0, 140)}`
        : 'No pudimos completar el acceso. Revisa tu conexión o inténtalo de nuevo.',
  };
}
