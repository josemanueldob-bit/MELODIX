import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import { isCapacitorNative, isElectronDesktop } from './services/platform.ts';
import './index.css';

if (isCapacitorNative()) {
  if (typeof document !== 'undefined') {
    document.body.classList.add('melodix-native');
  }
  const win = window as unknown as { __melodixApiReady?: Promise<void> };
  win.__melodixApiReady = import('./services/standaloneApi.ts').then((m) => {
    m.installStandaloneApiInterceptor();
  });
} else if (isElectronDesktop() && typeof document !== 'undefined') {
  document.body.classList.add('melodix-desktop');
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>,
);
