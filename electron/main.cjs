/*
 * SPDX-License-Identifier: GPL-3.0-or-later
 * Copyright (C) 2026 Colaboradores de MeloDix
 */

const { app, BrowserWindow, dialog, ipcMain, Menu, shell } = require('electron');
const { spawn } = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs');
const https = require('node:https');
const net = require('node:net');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { DiscordRpcClient } = require('./discordRpc.cjs');

const appRoot = path.resolve(__dirname, '..');
const DESKTOP_HOST = 'localhost';
const PREFERRED_PORTS = [41737, 41738, 41739, 41740];

process.env.NODE_ENV = 'production';
process.env.MELODIX_HOST = DESKTOP_HOST;
process.env.MELODIX_ELECTRON = '1';
process.env.MELODIX_APP_ROOT = appRoot;

function checkPortAvailable(port, host) {
  return new Promise((resolve) => {
    const tester = net.createServer();
    tester.unref();
    tester.once('error', () => resolve(false));
    tester.listen(port, host, () => {
      tester.close(() => resolve(true));
    });
  });
}

async function resolveDesktopPort() {
  for (const candidate of PREFERRED_PORTS) {
    if (await checkPortAvailable(candidate, DESKTOP_HOST)) {
      return candidate;
    }
  }
  return 0;
}

let mainWindow = null;
let localServer = null;
const discordRpc = new DiscordRpcClient({
  defaultClientId: process.env.MELODIX_DISCORD_CLIENT_ID || '1583979997272473722',
  onStatusChange: (status) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('melodix:discord-status-change', status);
    }
  },
});

async function createAppWindow() {
  const serverEntry = path.join(appRoot, 'dist-electron', 'server.mjs');
  if (!fs.existsSync(serverEntry)) {
    throw new Error(`No se encontró el servidor interno en: ${serverEntry}`);
  }

  let port;
  if (localServer && localServer.listening && localServer.address()) {
    port = localServer.address().port;
  } else {
    const selectedPort = await resolveDesktopPort();
    process.env.PORT = String(selectedPort);

    const serverModule = await import(pathToFileURL(serverEntry).href);
    if (typeof serverModule.startServer !== 'function') {
      throw new Error('El módulo del servidor interno no exporta startServer().');
    }

    const started = await serverModule.startServer();
    port = started.port;
    localServer = started.server;
  }

  const iconPath = path.join(appRoot, 'public', 'pwa-512x512.png');
  const windowOptions = {
    width: 1280,
    height: 820,
    minWidth: 900,
    minHeight: 620,
    fullscreen: true,
    fullscreenable: true,
    title: 'MeloDix',
    backgroundColor: '#090611',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  };
  if (fs.existsSync(iconPath)) {
    windowOptions.icon = iconPath;
  }

  mainWindow = new BrowserWindow(windowOptions);
  mainWindow.setMenuBarVisibility(false);
  mainWindow.on('page-title-updated', (event) => {
    event.preventDefault();
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.setTitle('MeloDix');
    }
  });
  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  mainWindow.webContents.on('context-menu', (_event, params) => {
    if (!params.isEditable) return;
    const menu = Menu.buildFromTemplate([
      { role: 'undo', label: 'Deshacer' },
      { role: 'redo', label: 'Rehacer' },
      { type: 'separator' },
      { role: 'cut', label: 'Cortar' },
      { role: 'copy', label: 'Copiar' },
      { role: 'paste', label: 'Pegar' },
      { type: 'separator' },
      { role: 'selectAll', label: 'Seleccionar todo' },
    ]);
    menu.popup({ window: mainWindow });
  });

  mainWindow.webContents.on('before-input-event', (event, input) => {
    if (
      input.type === 'keyDown' &&
      input.key === 'F11' &&
      !input.isAutoRepeat &&
      !input.control &&
      !input.alt &&
      !input.meta
    ) {
      event.preventDefault();
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.setFullScreen(!mainWindow.isFullScreen());
      }
    }
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    const allowedPopupHosts = [
      'accounts.google.com',
      'melodix-9cf46.firebaseapp.com',
      'melodix-9cf46.web.app',
    ];
    try {
      const parsed = new URL(url);
      if (
        url === 'about:blank' ||
        parsed.hostname === '127.0.0.1' ||
        parsed.hostname === 'localhost' ||
        allowedPopupHosts.some((h) => parsed.hostname === h || parsed.hostname.endsWith(`.${h}`))
      ) {
        return {
          action: 'allow',
          overrideBrowserWindowOptions: {
            backgroundColor: '#090611',
            autoHideMenuBar: true,
          },
        };
      }
    } catch {
      // Fall through to external browser
    }
    if (/^https?:\/\//i.test(url)) {
      void shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  // Packaged desktop always serves fresh files from the local server.
  // Clearing serviceworkers + HTTP cache prevents old installed versions from staying stuck on localhost.
  try {
    const ses = mainWindow.webContents.session;
    await ses.clearStorageData({ storages: ['serviceworkers', 'cachestorage'] });
    await ses.clearCache();
  } catch {
    // Ignore cache clear failures and continue startup
  }

  await mainWindow.loadURL(`http://localhost:${port}/`);
}

function handleStartupError(err) {
  const detail = err && err.stack ? err.stack : String(err);
  console.error('MeloDix desktop startup error:', detail);
  try {
    dialog.showErrorBox(
      'MeloDix — Error al iniciar',
      `No se pudo iniciar la aplicación de escritorio.\n\n${err?.message || String(err)}`,
    );
  } catch {
    // Ignore if dialog cannot be shown
  }
  app.quit();
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  const ALLOWED_UPDATE_HOSTS = [
    'github.com',
    'objects.githubusercontent.com',
    'release-assets.githubusercontent.com',
  ];

  function isAllowedUpdateUrl(rawUrl, requireRepoPath = false) {
    if (typeof rawUrl !== 'string' || !rawUrl.trim()) return false;
    try {
      const parsed = new URL(rawUrl);
      if (parsed.protocol !== 'https:') return false;
      const host = parsed.hostname.toLowerCase();
      if (!ALLOWED_UPDATE_HOSTS.includes(host)) return false;
      if (requireRepoPath || host === 'github.com') {
        if (!parsed.pathname.toLowerCase().startsWith('/josemanueldob-bit/melodix/')) {
          return false;
        }
      }
      return true;
    } catch {
      return false;
    }
  }

  function sanitizeUpdateFilename(rawName) {
    const base = path.basename(String(rawName || 'MeloDix-Windows-Setup.exe'));
    const safe = base.replace(/[^A-Za-z0-9._-]/g, '');
    if (!safe || safe === '.' || safe === '..') return 'MeloDix-Windows-Setup.exe';
    return safe;
  }

  function sendUpdateProgress(payload) {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('melodix:update-progress', payload);
    }
  }

  function downloadHttpsFile(url, destPath, redirectsLeft = 8) {
    return new Promise((resolve, reject) => {
      if (!isAllowedUpdateUrl(url, false)) {
        reject(new Error('URL de actualización no permitida.'));
        return;
      }

      const req = https.get(
        url,
        {
          headers: {
            'User-Agent': 'MeloDix-Desktop-Updater',
            Accept: 'application/octet-stream,*/*',
          },
        },
        (res) => {
          const status = res.statusCode || 0;
          if (status >= 300 && status < 400 && res.headers.location) {
            res.resume();
            if (redirectsLeft <= 0) {
              reject(new Error('Demasiadas redirecciones al descargar la actualización.'));
              return;
            }
            const nextUrl = new URL(res.headers.location, url).toString();
            downloadHttpsFile(nextUrl, destPath, redirectsLeft - 1).then(resolve, reject);
            return;
          }

          if (status < 200 || status >= 300) {
            res.resume();
            reject(new Error(`Error al descargar la actualización (HTTP ${status}).`));
            return;
          }

          const totalBytes = Number(res.headers['content-length'] || 0) || 0;
          let receivedBytes = 0;
          let lastEmitAt = 0;

          const file = fs.createWriteStream(destPath);
          const fail = (err) => {
            try {
              file.close();
            } catch {
              // ignore
            }
            try {
              if (fs.existsSync(destPath)) fs.unlinkSync(destPath);
            } catch {
              // ignore
            }
            reject(err);
          };

          res.on('data', (chunk) => {
            receivedBytes += chunk.length;
            const now = Date.now();
            if (now - lastEmitAt >= 120 || (totalBytes > 0 && receivedBytes >= totalBytes)) {
              lastEmitAt = now;
              const percent =
                totalBytes > 0 ? Math.min(100, Math.round((receivedBytes / totalBytes) * 100)) : null;
              sendUpdateProgress({
                phase: 'downloading',
                receivedBytes,
                totalBytes,
                percent,
              });
            }
          });

          res.on('error', fail);
          file.on('error', fail);
          file.on('finish', () => {
            file.close((closeErr) => {
              if (closeErr) {
                fail(closeErr);
                return;
              }
              resolve({ receivedBytes, totalBytes });
            });
          });
          res.pipe(file);
        },
      );

      req.setTimeout(30000, () => {
        req.destroy(new Error('Tiempo de espera agotado al descargar la actualización.'));
      });
      req.on('error', (err) => {
        try {
          if (fs.existsSync(destPath)) fs.unlinkSync(destPath);
        } catch {
          // ignore
        }
        reject(err);
      });
    });
  }

  let updateInProgress = false;

  app.whenReady().then(() => {
    ipcMain.handle('melodix:quit', () => {
      app.quit();
    });
    ipcMain.handle('melodix:open-external', async (_event, url) => {
      try {
        const parsed = new URL(typeof url === 'string' ? url : '');
        if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
          await shell.openExternal(parsed.toString());
          return { ok: true };
        }
      } catch {
        // invalid URL
      }
      return { ok: false, error: 'URL no permitida.' };
    });
    ipcMain.handle('melodix:install-update', async (_event, payload) => {
      if (updateInProgress) {
        return { ok: false, error: 'Ya hay una actualización en curso.' };
      }
      const rawUrl = payload && typeof payload.url === 'string' ? payload.url : '';
      if (!isAllowedUpdateUrl(rawUrl, true)) {
        return { ok: false, error: 'Enlace de actualización no válido.' };
      }
      const safeName = sanitizeUpdateFilename(payload && payload.filename);
      const isPortable = Boolean(process.env.PORTABLE_EXECUTABLE_FILE);
      const updateDir =
        isPortable && process.platform === 'win32'
          ? app.getPath('downloads')
          : path.join(app.getPath('temp'), 'MeloDix-Update');
      const destPath = path.join(updateDir, safeName);

      updateInProgress = true;
      try {
        fs.mkdirSync(updateDir, { recursive: true });
        sendUpdateProgress({ phase: 'downloading', receivedBytes: 0, totalBytes: 0, percent: 0 });
        await downloadHttpsFile(rawUrl, destPath);

        const stat = fs.statSync(destPath);
        if (!stat || stat.size < 1024 * 100) {
          throw new Error('El archivo descargado parece incompleto.');
        }

        // Verify optional SHA-256 checksum when supplied by release metadata
        const expectedSha =
          payload && typeof payload.sha256 === 'string'
            ? payload.sha256.trim().toLowerCase()
            : '';
        if (expectedSha && /^[a-f0-9]{64}$/.test(expectedSha)) {
          const hash = crypto.createHash('sha256');
          await new Promise((resolve, reject) => {
            const rs = fs.createReadStream(destPath);
            rs.on('data', (chunk) => hash.update(chunk));
            rs.on('end', resolve);
            rs.on('error', reject);
          });
          const actualSha = hash.digest('hex').toLowerCase();
          if (actualSha !== expectedSha) {
            try {
              fs.unlinkSync(destPath);
            } catch {
              // ignore cleanup error
            }
            throw new Error('La verificación de integridad (SHA-256) de la actualización ha fallado.');
          }
        }

        if (process.platform === 'win32' && !isPortable && safeName.toLowerCase().endsWith('.exe')) {
          const fd = fs.openSync(destPath, 'r');
          const magic = Buffer.alloc(2);
          try {
            fs.readSync(fd, magic, 0, 2, 0);
          } finally {
            fs.closeSync(fd);
          }
          if (magic[0] !== 0x4d || magic[1] !== 0x5a) {
            try {
              fs.unlinkSync(destPath);
            } catch {
              // ignore cleanup error
            }
            throw new Error('El instalador descargado no es un ejecutable de Windows válido.');
          }
          sendUpdateProgress({ phase: 'launching', receivedBytes: stat.size, totalBytes: stat.size, percent: 100 });
          const child = spawn(destPath, [], {
            detached: true,
            stdio: 'ignore',
            windowsHide: false,
          });
          child.unref();
          setTimeout(() => {
            app.quit();
          }, 450);
          return { ok: true, mode: 'installer', path: destPath };
        }

        if (process.platform === 'linux' && safeName.toLowerCase().endsWith('.appimage')) {
          try {
            fs.chmodSync(destPath, 0o755);
          } catch {
            // ignore chmod failure
          }
        }

        shell.showItemInFolder(destPath);
        sendUpdateProgress({ phase: 'done', receivedBytes: stat.size, totalBytes: stat.size, percent: 100 });
        return { ok: true, mode: 'downloaded', path: destPath };
      } catch (err) {
        const message = err && err.message ? err.message : 'No se pudo descargar la actualización.';
        sendUpdateProgress({ phase: 'error', receivedBytes: 0, totalBytes: 0, percent: null, message });
        return { ok: false, error: message };
      } finally {
        updateInProgress = false;
      }
    });
    ipcMain.handle('melodix:discord-config', (_event, config) => {
      return discordRpc.setConfig(config || {});
    });
    ipcMain.handle('melodix:discord-presence', (_event, payload) => {
      discordRpc.updatePresence(payload || null);
    });
    ipcMain.handle('melodix:discord-clear', () => {
      discordRpc.clear();
    });
    ipcMain.handle('melodix:discord-status', () => {
      return discordRpc.getStatus();
    });
    createAppWindow().catch(handleStartupError);

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) {
        createAppWindow().catch(handleStartupError);
      }
    });
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') {
      app.quit();
    }
  });

  app.on('will-quit', () => {
    discordRpc.destroy();
    if (localServer) {
      try {
        if (typeof localServer.closeAllConnections === 'function') {
          localServer.closeAllConnections();
        }
        localServer.close();
      } catch {
        // Ignore shutdown error
      }
      localServer = null;
    }
  });
}
