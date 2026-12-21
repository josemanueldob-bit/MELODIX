import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import { isCapacitorNative, isElectronDesktop } from './services/platform.ts';
import './index.css';

const nativeShell = isCapacitorNative();
const desktopShell = isElectronDesktop();

if (nativeShell) {
  if (typeof document !== 'undefined') {
    document.body.classList.add('melodix-native');
  }
  const win = window as unknown as { __melodixApiReady?: Promise<void> };
  win.__melodixApiReady = import('./services/standaloneApi.ts').then((m) => {
    m.installStandaloneApiInterceptor();
  });
} else if (desktopShell && typeof document !== 'undefined') {
  document.body.classList.add('melodix-desktop');
}

// Packaged apps (Windows Electron & Android APK) already ship files locally.
// Remove any stale Service Worker from older builds so updates never stay stuck on an old version.
if (typeof window !== 'undefined' && typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
  if (nativeShell || desktopShell) {
    void (async () => {
      try {
        const hadController = Boolean(navigator.serviceWorker.controller);
        const regs = await navigator.serviceWorker.getRegistrations();
        await Promise.all(regs.map((reg) => reg.unregister().catch(() => false)));
        if ('caches' in window) {
          const names = await caches.keys();
          await Promise.all(
            names
              .filter((name) => /workbox|precache/i.test(name))
              .map((name) => caches.delete(name).catch(() => false)),
          );
        }
        if (hadController && regs.length > 0 && !sessionStorage.getItem('melodix_sw_purged')) {
          sessionStorage.setItem('melodix_sw_purged', '1');
          window.location.reload();
        }
      } catch {
        // Ignore restricted WebView environments
      }
    })();
  } else {
    window.addEventListener('load', () => {
      void navigator.serviceWorker
        .register('/sw.js', { scope: '/', updateViaCache: 'none' })
        .catch(() => {
          // Ignore registration errors in unsupported environments
        });
    });
  }
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>,
);
