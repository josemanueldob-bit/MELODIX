/*
 * SPDX-License-Identifier: GPL-3.0-or-later
 * Copyright (C) 2026 Colaboradores de MeloDix
 */

const crypto = require('node:crypto');
const fs = require('node:fs');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');

const OP_HANDSHAKE = 0;
const OP_FRAME = 1;
const OP_CLOSE = 2;
const OP_PING = 3;
const OP_PONG = 4;

const RECONNECT_DELAY_MS = 15000;
const CLIENT_ID_RE = /^\d{15,22}$/;

function clampText(value, minLen, maxLen, fallback) {
  const raw = typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '';
  let out = raw || fallback || '';
  if (out.length > maxLen) {
    out = `${out.slice(0, maxLen - 1).trimEnd()}…`;
  }
  if (out.length < minLen) {
    out = out.padEnd(minLen, ' ');
  }
  return out;
}

function isValidHttpsUrl(raw) {
  if (typeof raw !== 'string' || !raw.trim() || raw.length > 256) return false;
  try {
    const parsed = new URL(raw.trim());
    return parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

function encodePacket(op, payload) {
  const body = Buffer.from(JSON.stringify(payload), 'utf8');
  const header = Buffer.alloc(8);
  header.writeUInt32LE(op, 0);
  header.writeUInt32LE(body.length, 4);
  return Buffer.concat([header, body]);
}

function getCandidateIpcPaths() {
  const paths = [];
  if (process.platform === 'win32') {
    for (let i = 0; i < 10; i += 1) {
      paths.push(`\\\\?\\pipe\\discord-ipc-${i}`);
    }
    return paths;
  }

  const bases = [];
  const pushUnique = (dir) => {
    if (dir && typeof dir === 'string' && !bases.includes(dir)) {
      bases.push(dir);
    }
  };

  pushUnique(process.env.XDG_RUNTIME_DIR);
  pushUnique(process.env.TMPDIR);
  pushUnique(process.env.TMP);
  pushUnique(process.env.TEMP);
  pushUnique(os.tmpdir());
  pushUnique('/tmp');

  if (typeof process.getuid === 'function') {
    const uidDir = `/run/user/${process.getuid()}`;
    pushUnique(uidDir);
    pushUnique(path.join(uidDir, 'app', 'com.discordapp.Discord'));
    pushUnique(path.join(uidDir, 'snap.discord'));
  }

  for (const base of bases) {
    if (!fs.existsSync(base)) continue;
    for (let i = 0; i < 10; i += 1) {
      const candidate = path.join(base, `discord-ipc-${i}`);
      if (fs.existsSync(candidate)) {
        paths.push(candidate);
      }
    }
  }
  return paths;
}

class DiscordRpcClient {
  constructor(options = {}) {
    this.defaultClientId =
      typeof options.defaultClientId === 'string' && CLIENT_ID_RE.test(options.defaultClientId.trim())
        ? options.defaultClientId.trim()
        : '';
    this.onStatusChange =
      typeof options.onStatusChange === 'function' ? options.onStatusChange : () => {};
    this.enabled = false;
    this.clientId = this.defaultClientId;
    this.socket = null;
    this.readBuffer = Buffer.alloc(0);
    this.connected = false;
    this.connecting = false;
    this.destroyed = false;
    this.reconnectTimer = null;
    this.pendingActivity = undefined;
    this.lastActivity = null;
    this.status = {
      state: this.clientId ? 'disabled' : 'missing_client_id',
      clientIdConfigured: Boolean(this.clientId),
      error: null,
    };
  }

  _setStatus(state, error = null) {
    const next = {
      state,
      clientIdConfigured: Boolean(this.clientId),
      error: error ? String(error).slice(0, 160) : null,
    };
    if (
      this.status.state === next.state &&
      this.status.clientIdConfigured === next.clientIdConfigured &&
      this.status.error === next.error
    ) {
      return;
    }
    this.status = next;
    try {
      this.onStatusChange(next);
    } catch {
      // Ignore listener errors
    }
  }

  getStatus() {
    return { ...this.status };
  }

  setConfig(config = {}) {
    if (this.destroyed) return this.getStatus();
    const nextEnabled = Boolean(config.enabled);
    const providedId = typeof config.clientId === 'string' ? config.clientId.trim() : '';
    const nextClientId = CLIENT_ID_RE.test(providedId) ? providedId : this.defaultClientId;
    const clientChanged = nextClientId !== this.clientId;

    this.enabled = nextEnabled;
    this.clientId = nextClientId;

    if (!this.enabled) {
      this._clearReconnect();
      if (this.connected) {
        this._sendClear();
      }
      this._disconnectSocket();
      this._setStatus(this.clientId ? 'disabled' : 'missing_client_id');
      return this.getStatus();
    }

    if (!this.clientId) {
      this._clearReconnect();
      this._disconnectSocket();
      this._setStatus('missing_client_id');
      return this.getStatus();
    }

    if (clientChanged && (this.socket || this.connected || this.connecting)) {
      this._disconnectSocket();
    }

    if (!this.connected && !this.connecting) {
      void this._connect();
    } else if (this.connected && this.lastActivity) {
      this._sendActivity(this.lastActivity);
    }
    return this.getStatus();
  }

  updatePresence(payload) {
    if (this.destroyed) return;
    if (!payload || !payload.title) {
      this.clear();
      return;
    }

    const title = clampText(payload.title, 2, 128, 'MeloDix');
    const artistBase = clampText(payload.artist, 2, 100, 'Artista desconocido');
    const isPlaying = Boolean(payload.isPlaying);
    const stateText = isPlaying
      ? artistBase
      : clampText(`${artistBase} · En pausa`, 2, 128, 'En pausa');

    const activity = {
      type: 2, // LISTENING
      details: title,
      state: stateText,
      instance: false,
    };

    const durationSec =
      typeof payload.durationSec === 'number' && Number.isFinite(payload.durationSec)
        ? Math.max(0, Math.floor(payload.durationSec))
        : 0;
    const positionSec =
      typeof payload.positionSec === 'number' && Number.isFinite(payload.positionSec)
        ? Math.max(0, Math.floor(payload.positionSec))
        : 0;

    if (isPlaying && durationSec > 0) {
      const nowSec = Math.floor(Date.now() / 1000);
      const safePos = Math.min(positionSec, durationSec);
      activity.timestamps = {
        start: nowSec - safePos,
        end: nowSec + Math.max(1, durationSec - safePos),
      };
    }

    const assets = {
      large_text: clampText(payload.album, 2, 128, 'MeloDix'),
      small_text: isPlaying ? 'Reproduciendo en MeloDix' : 'En pausa en MeloDix',
    };
    if (isValidHttpsUrl(payload.coverUrl)) {
      assets.large_image = payload.coverUrl.trim();
    }
    activity.assets = assets;

    const buttons = [];
    if (isValidHttpsUrl(payload.trackUrl)) {
      buttons.push({
        label: clampText(payload.trackButtonLabel, 2, 32, 'Escuchar en YouTube'),
        url: payload.trackUrl.trim(),
      });
    }
    if (isValidHttpsUrl(payload.appUrl)) {
      buttons.push({
        label: clampText(payload.appButtonLabel, 2, 32, 'Abrir en MeloDix'),
        url: payload.appUrl.trim(),
      });
    }
    if (buttons.length > 0) {
      activity.buttons = buttons.slice(0, 2);
    }

    this.lastActivity = activity;
    if (!this.enabled || !this.clientId) return;

    if (this.connected) {
      this._sendActivity(activity);
    } else {
      this.pendingActivity = activity;
      if (!this.connecting && !this.reconnectTimer) {
        void this._connect();
      }
    }
  }

  clear() {
    this.lastActivity = null;
    this.pendingActivity = null;
    if (this.connected) {
      this._sendClear();
    }
  }

  destroy() {
    this.destroyed = true;
    this._clearReconnect();
    if (this.connected) {
      try {
        this._sendClear();
      } catch {
        // Ignore on shutdown
      }
    }
    this._disconnectSocket();
  }

  _sendActivity(activity) {
    if (!this.socket || this.socket.destroyed || !this.connected) return;
    try {
      const frame = encodePacket(OP_FRAME, {
        cmd: 'SET_ACTIVITY',
        args: {
          pid: process.pid,
          activity,
        },
        nonce: crypto.randomUUID(),
      });
      this.socket.write(frame);
    } catch {
      this._handleDisconnect();
    }
  }

  _sendClear() {
    if (!this.socket || this.socket.destroyed || !this.connected) return;
    try {
      const frame = encodePacket(OP_FRAME, {
        cmd: 'SET_ACTIVITY',
        args: {
          pid: process.pid,
          activity: null,
        },
        nonce: crypto.randomUUID(),
      });
      this.socket.write(frame);
    } catch {
      // Ignore write error while clearing
    }
  }

  _clearReconnect() {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }

  _scheduleReconnect() {
    if (this.destroyed || !this.enabled || !this.clientId || this.reconnectTimer) return;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      if (!this.destroyed && this.enabled && this.clientId && !this.connected && !this.connecting) {
        void this._connect();
      }
    }, RECONNECT_DELAY_MS);
    if (typeof this.reconnectTimer.unref === 'function') {
      this.reconnectTimer.unref();
    }
  }

  _disconnectSocket() {
    this.connected = false;
    this.connecting = false;
    this.readBuffer = Buffer.alloc(0);
    const sock = this.socket;
    this.socket = null;
    if (sock) {
      sock.removeAllListeners();
      try {
        if (!sock.destroyed) {
          sock.end();
          sock.destroy();
        }
      } catch {
        // Ignore close errors
      }
    }
  }

  _handleDisconnect(errorMsg = null) {
    this._disconnectSocket();
    if (!this.enabled || this.destroyed) return;
    if (!this.clientId) {
      this._setStatus('missing_client_id');
      return;
    }
    this._setStatus('waiting_discord', errorMsg);
    this._scheduleReconnect();
  }

  _trySocketPath(socketPath) {
    return new Promise((resolve, reject) => {
      const sock = net.createConnection(socketPath);
      const onError = (err) => {
        sock.removeAllListeners();
        try {
          sock.destroy();
        } catch {
          // Ignore
        }
        reject(err);
      };
      sock.once('error', onError);
      sock.once('connect', () => {
        sock.off('error', onError);
        resolve(sock);
      });
    });
  }

  async _connect() {
    if (this.destroyed || !this.enabled || !this.clientId || this.connecting || this.connected) {
      return;
    }
    this.connecting = true;
    this._setStatus('connecting');

    const candidates = getCandidateIpcPaths();
    let connectedSocket = null;
    for (const candidate of candidates) {
      if (this.destroyed || !this.enabled) {
        this.connecting = false;
        return;
      }
      try {
        connectedSocket = await this._trySocketPath(candidate);
        break;
      } catch {
        // Try next IPC slot
      }
    }

    if (!connectedSocket) {
      this.connecting = false;
      if (this.enabled && !this.destroyed) {
        this._setStatus('waiting_discord');
        this._scheduleReconnect();
      }
      return;
    }

    this.socket = connectedSocket;
    this.readBuffer = Buffer.alloc(0);

    connectedSocket.on('data', (chunk) => this._onData(chunk));
    connectedSocket.on('close', () => this._handleDisconnect());
    connectedSocket.on('error', () => this._handleDisconnect());

    try {
      connectedSocket.write(
        encodePacket(OP_HANDSHAKE, {
          v: 1,
          client_id: this.clientId,
        }),
      );
    } catch {
      this._handleDisconnect();
    }
  }

  _onData(chunk) {
    this.readBuffer = Buffer.concat([this.readBuffer, chunk]);
    while (this.readBuffer.length >= 8) {
      const op = this.readBuffer.readUInt32LE(0);
      const len = this.readBuffer.readUInt32LE(4);
      if (len < 0 || len > 1024 * 1024) {
        this._handleDisconnect('Respuesta IPC inválida');
        return;
      }
      if (this.readBuffer.length < 8 + len) {
        return;
      }
      const payloadBuf = this.readBuffer.subarray(8, 8 + len);
      this.readBuffer = this.readBuffer.subarray(8 + len);

      let data = null;
      try {
        data = JSON.parse(payloadBuf.toString('utf8'));
      } catch {
        continue;
      }

      if (op === OP_PING && this.socket && !this.socket.destroyed) {
        try {
          this.socket.write(encodePacket(OP_PONG, data || {}));
        } catch {
          this._handleDisconnect();
        }
        continue;
      }

      if (op === OP_CLOSE) {
        const msg =
          data && typeof data.message === 'string'
            ? data.message
            : 'Discord cerró la conexión IPC';
        this._handleDisconnect(msg);
        return;
      }

      if (op === OP_FRAME && data && typeof data === 'object') {
        if (data.cmd === 'DISPATCH' && data.evt === 'READY') {
          this.connecting = false;
          this.connected = true;
          this._setStatus('connected');
          const next = this.pendingActivity !== undefined ? this.pendingActivity : this.lastActivity;
          this.pendingActivity = undefined;
          if (next) {
            this._sendActivity(next);
          }
        } else if (data.evt === 'ERROR') {
          const msg =
            data.data && typeof data.data.message === 'string'
              ? data.data.message
              : 'Error de Discord Rich Presence';
          this._setStatus('error', msg);
        }
      }
    }
  }
}

module.exports = {
  DiscordRpcClient,
  CLIENT_ID_RE,
};
