/*
 * SPDX-License-Identifier: GPL-3.0-or-later
 * Copyright (C) 2026 Colaboradores de MeloDix
 */

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('melodixDesktop', {
  isElectron: true,
  isPortable: Boolean(process.env.PORTABLE_EXECUTABLE_FILE),
  quitApp: () => ipcRenderer.invoke('melodix:quit'),
  installUpdate: (payload) => ipcRenderer.invoke('melodix:install-update', payload),
  openExternalUpdate: (url) => ipcRenderer.invoke('melodix:open-external', url),
  onUpdateProgress: (callback) => {
    if (typeof callback !== 'function') return () => {};
    const listener = (_event, progress) => callback(progress);
    ipcRenderer.on('melodix:update-progress', listener);
    return () => ipcRenderer.removeListener('melodix:update-progress', listener);
  },
  setDiscordConfig: (config) => ipcRenderer.invoke('melodix:discord-config', config),
  updateDiscordPresence: (payload) => ipcRenderer.invoke('melodix:discord-presence', payload),
  clearDiscordPresence: () => ipcRenderer.invoke('melodix:discord-clear'),
  getDiscordStatus: () => ipcRenderer.invoke('melodix:discord-status'),
  onDiscordStatusChange: (callback) => {
    if (typeof callback !== 'function') return () => {};
    const listener = (_event, status) => callback(status);
    ipcRenderer.on('melodix:discord-status-change', listener);
    return () => ipcRenderer.removeListener('melodix:discord-status-change', listener);
  },
});
