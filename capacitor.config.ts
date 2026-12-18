/*
 * SPDX-License-Identifier: GPL-3.0-or-later
 * Copyright (C) 2026 Colaboradores de MeloDix
 */

interface CapacitorConfig {
  appId: string;
  appName: string;
  webDir: string;
  backgroundColor?: string;
  android?: {
    allowMixedContent?: boolean;
    backgroundColor?: string;
    captureInput?: boolean;
    webContentsDebuggingEnabled?: boolean;
  };
  server?: {
    url?: string;
    cleartext?: boolean;
    androidScheme?: string;
  };
}

const serverUrl = process.env.MELODIX_SERVER_URL?.trim();

const config: CapacitorConfig = {
  appId: 'com.melodix.app',
  appName: 'MeloDix',
  webDir: 'dist',
  backgroundColor: '#090611',
  android: {
    allowMixedContent: false,
    backgroundColor: '#090611',
    captureInput: true,
    webContentsDebuggingEnabled: false,
  },
  ...(serverUrl
    ? {
        server: {
          url: serverUrl,
          cleartext: serverUrl.startsWith('http://'),
          androidScheme: 'https',
        },
      }
    : {
        server: {
          androidScheme: 'https',
        },
      }),
};

export default config;
