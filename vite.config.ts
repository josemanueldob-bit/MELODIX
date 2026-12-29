import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import {defineConfig} from 'vite';
import {VitePWA} from 'vite-plugin-pwa';

export default defineConfig(() => {
  let appVersion = '2.5.3';
  try {
    const pkgRaw = fs.readFileSync(path.resolve(__dirname, 'package.json'), 'utf8');
    const pkg = JSON.parse(pkgRaw) as { version?: string };
    if (pkg.version) appVersion = pkg.version;
  } catch {
    // Fallback to default version
  }

  return {
    define: {
      __APP_VERSION__: JSON.stringify(appVersion),
    },
    plugins: [
      react(),
      tailwindcss(),
      VitePWA({
        registerType: 'autoUpdate',
        injectRegister: false,
        includeAssets: [
          'apple-touch-icon.png',
          'icon.svg',
          'pwa-192x192.png',
          'pwa-512x512.png',
          'pwa-maskable-512x512.png',
        ],
        manifest: {
          id: '/',
          name: 'MeloDix',
          short_name: 'MeloDix',
          description:
            'Reproductor musical libre bajo licencia GNU GPL-3.0 con letras sincronizadas, estadísticas de escucha y sincronización entre dispositivos.',
          theme_color: '#0A0713',
          background_color: '#090611',
          display: 'standalone',
          start_url: '/',
          scope: '/',
          icons: [
            {
              src: '/pwa-192x192.png',
              sizes: '192x192',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/pwa-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/pwa-maskable-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'maskable',
            },
          ],
        },
        workbox: {
          skipWaiting: true,
          clientsClaim: true,
          globPatterns: ['**/*.{js,css,html,ico,png,svg,woff,woff2}'],
          maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
          navigateFallbackDenylist: [/^\/api\//, /^\/descargas/, /^\/web/],
          runtimeCaching: [
            {
              urlPattern: /^https:\/\/fonts\.googleapis\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'google-fonts-cache',
                expiration: {
                  maxEntries: 10,
                  maxAgeSeconds: 60 * 60 * 24 * 365,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
            {
              urlPattern: /^https:\/\/fonts\.gstatic\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'gstatic-fonts-cache',
                expiration: {
                  maxEntries: 10,
                  maxAgeSeconds: 60 * 60 * 24 * 365,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
          ],
        },
        devOptions: {
          enabled: false,
          type: 'module',
        },
      }),
      // Copies src/assets into dist/ so root-relative URLs like
      // "/src/assets/images/..." (e.g. generate_image output) still resolve
      // in production builds. Do not remove.
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(__dirname, 'dist');
          const srcAssets = path.resolve(__dirname, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, {recursive: true, force: true});
          }
        },
      },
      {
        name: 'prune-unused-aistudio-dist-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) return;
          const distAistudio = path.resolve(__dirname, 'dist/assets/aistudio');
          if (!fs.existsSync(distAistudio)) return;
          const collectText = (dir: string): string => {
            if (!fs.existsSync(dir)) return '';
            let out = '';
            for (const entry of fs.readdirSync(dir, {withFileTypes: true})) {
              const full = path.join(dir, entry.name);
              if (entry.isDirectory()) out += collectText(full);
              else if (/\.(ts|tsx|js|jsx|css|html|json)$/.test(entry.name)) {
                out += fs.readFileSync(full, 'utf8');
              }
            }
            return out;
          };
          const refs =
            collectText(path.resolve(__dirname, 'src')) +
            (fs.existsSync(path.resolve(__dirname, 'index.html'))
              ? fs.readFileSync(path.resolve(__dirname, 'index.html'), 'utf8')
              : '') +
            (fs.existsSync(path.resolve(__dirname, 'public/descargas.html'))
              ? fs.readFileSync(path.resolve(__dirname, 'public/descargas.html'), 'utf8')
              : '');
          for (const entry of fs.readdirSync(distAistudio)) {
            if (!refs.includes(entry)) {
              fs.rmSync(path.join(distAistudio, entry), {recursive: true, force: true});
            }
          }
        },
      },
      {
        name: 'disable-hmr-client-ws',
        apply: 'serve',
        transform(code: string, id: string) {
          if (
            process.env.DISABLE_HMR === 'true' &&
            id.includes('vite/dist/client/client.mjs')
          ) {
            return code.replace(
              /let wsTransport = createWebSocketModuleRunnerTransport\(\{[\s\S]*?\}\);/,
              'let wsTransport = { async connect() {}, async disconnect() {}, send() {} };',
            );
          }
          return null;
        },
      },
    ],
    // Pre-bundle pre-installed React hook libraries at boot so lazy discovery
    // with HMR disabled cannot split React across mismatched .vite/deps hashes.
    optimizeDeps: {
      include: ['react', 'react-dom', 'react-dom/client', 'lucide-react'],
    },
    resolve: {
      dedupe: ['react', 'react-dom'],
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    build: {
      rollupOptions: {
        output: {
          manualChunks(id) {
            if (id.includes('node_modules')) {
              if (id.includes('firebase/firestore') || id.includes('@firebase/firestore')) {
                return 'firebase-firestore';
              }
              if (id.includes('firebase/auth') || id.includes('@firebase/auth')) {
                return 'firebase-auth';
              }
              if (id.includes('firebase') || id.includes('@firebase')) {
                return 'firebase-core';
              }
              if (id.includes('lucide-react')) return 'icons';
              if (id.includes('react-dom') || id.includes('/react/')) return 'react-vendor';
            }
            return undefined;
          },
        },
      },
    },
    server: {
      host: '0.0.0.0',
      port: 3000,
      allowedHosts: true as const,
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
