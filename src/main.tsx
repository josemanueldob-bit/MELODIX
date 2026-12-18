import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import { installStandaloneApiInterceptor, isCapacitorNative } from './services/standaloneApi.ts';
import './index.css';

installStandaloneApiInterceptor();
if (isCapacitorNative() && typeof document !== 'undefined') {
  document.body.classList.add('melodix-native');
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>,
);
