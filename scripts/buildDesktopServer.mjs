/*
 * SPDX-License-Identifier: GPL-3.0-or-later
 * Copyright (C) 2026 Colaboradores de MeloDix
 */

import esbuild from 'esbuild';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const outFile = path.resolve('dist-electron', 'server.mjs');
fs.mkdirSync(path.dirname(outFile), { recursive: true });

await esbuild.build({
  entryPoints: [path.resolve('server.ts')],
  outfile: outFile,
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: ['node20'],
  external: ['vite'],
  define: {
    'process.env.NODE_ENV': '"production"',
  },
  banner: {
    js: "import { createRequire as __melodixCreateRequire } from 'node:module'; const require = __melodixCreateRequire(import.meta.url);",
  },
  logLevel: 'info',
});

// Smoke-test the bundle completely outside the repo (no node_modules access)
const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'melodix-server-verify-'));
const tempEntry = path.join(tempDir, 'server.mjs');
fs.copyFileSync(outFile, tempEntry);

process.env.MELODIX_ELECTRON = '1';
process.env.MELODIX_HOST = 'localhost';
process.env.PORT = '0';
process.env.NODE_ENV = 'production';
process.env.MELODIX_APP_ROOT = process.cwd();

let server = null;
try {
  const mod = await import(pathToFileURL(tempEntry).href);
  if (typeof mod.startServer !== 'function') {
    throw new Error('dist-electron/server.mjs does not export startServer()');
  }
  const started = await mod.startServer();
  server = started.server;

  // Hit endpoints that exercise express -> qs -> side-channel -> call-bind-apply-helpers
  const baseUrl = `http://localhost:${started.port}`;
  const routes = [
    '/',
    '/api/catalog/latin/artists?q=bad',
    '/api/catalog/spanish/artists?q=test',
  ];
  for (const route of routes) {
    const res = await fetch(`${baseUrl}${route}`);
    if (res.status >= 500) {
      throw new Error(`Smoke test failed on ${route}: HTTP ${res.status}`);
    }
    console.log(`[verify] ${route} -> HTTP ${res.status}`);
  }
  console.log('[verify] Desktop server bundle is 100% self-contained and starts cleanly.');
} finally {
  if (server) {
    await new Promise((resolve) => server.close(resolve));
  }
  fs.rmSync(tempDir, { recursive: true, force: true });
}
