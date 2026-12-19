/*
 * SPDX-License-Identifier: GPL-3.0-or-later
 * Copyright (C) 2026 Colaboradores de MeloDix
 */

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('melodixDesktop', {
  isElectron: true,
  quitApp: () => ipcRenderer.invoke('melodix:quit'),
});
