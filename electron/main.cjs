/*
 * SPDX-License-Identifier: GPL-3.0-or-later
 * Copyright (C) 2026 Colaboradores de MeloDix
 */

const { app, BrowserWindow, dialog, ipcMain, Menu, shell } = require('electron');
const fs = require('node:fs');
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

  app.whenReady().then(() => {
    ipcMain.handle('melodix:quit', () => {
      app.quit();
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
