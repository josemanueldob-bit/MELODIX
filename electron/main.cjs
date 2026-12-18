/*
 * SPDX-License-Identifier: GPL-3.0-or-later
 * Copyright (C) 2026 Colaboradores de MeloDix
 */

const { app, BrowserWindow, dialog, shell } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const appRoot = path.resolve(__dirname, '..');
process.env.NODE_ENV = 'production';
process.env.PORT = '0';
process.env.MELODIX_HOST = '127.0.0.1';
process.env.MELODIX_ELECTRON = '1';
process.env.MELODIX_APP_ROOT = appRoot;

let mainWindow = null;
let localServer = null;

async function createAppWindow() {
  const serverEntry = path.join(appRoot, 'dist-electron', 'server.mjs');
  if (!fs.existsSync(serverEntry)) {
    throw new Error(`No se encontró el servidor interno en: ${serverEntry}`);
  }

  const serverModule = await import(pathToFileURL(serverEntry).href);
  if (typeof serverModule.startServer !== 'function') {
    throw new Error('El módulo del servidor interno no exporta startServer().');
  }

  const { port, server } = await serverModule.startServer();
  localServer = server;

  const iconPath = path.join(appRoot, 'public', 'pwa-512x512.png');
  const windowOptions = {
    width: 1280,
    height: 820,
    minWidth: 900,
    minHeight: 620,
    title: 'MeloDix',
    backgroundColor: '#090611',
    autoHideMenuBar: true,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
    },
  };
  if (fs.existsSync(iconPath)) {
    windowOptions.icon = iconPath;
  }

  mainWindow = new BrowserWindow(windowOptions);
  mainWindow.on('closed', () => {
    mainWindow = null;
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

  await mainWindow.loadURL(`http://127.0.0.1:${port}/`);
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
    if (localServer) {
      try {
        localServer.close();
      } catch {
        // Ignore shutdown error
      }
      localServer = null;
    }
  });
}
