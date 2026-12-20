/*
 * SPDX-License-Identifier: GPL-3.0-or-later
 * Copyright (C) 2026 Colaboradores de MeloDix
 */

import { useSyncExternalStore } from 'react';

type Listener = () => void;

let currentSec = 0;
let currentWholeSec = 0;

const exactListeners = new Set<Listener>();
const wholeListeners = new Set<Listener>();

function emit(listeners: Set<Listener>): void {
  listeners.forEach((fn) => fn());
}

export function getPlaybackTimeSec(): number {
  return currentSec;
}

export function getPlaybackWholeSec(): number {
  return currentWholeSec;
}

export function setPlaybackTimeSec(sec: number): void {
  const safeSec = Number.isFinite(sec) && sec > 0 ? sec : 0;
  const changedExact = safeSec !== currentSec;
  currentSec = safeSec;

  const nextWhole = Math.floor(safeSec);
  const changedWhole = nextWhole !== currentWholeSec;
  currentWholeSec = nextWhole;

  if (changedExact && exactListeners.size > 0) {
    emit(exactListeners);
  }
  if (changedWhole && wholeListeners.size > 0) {
    emit(wholeListeners);
  }
}

function subscribeExact(listener: Listener): () => void {
  exactListeners.add(listener);
  return () => {
    exactListeners.delete(listener);
  };
}

function subscribeWhole(listener: Listener): () => void {
  wholeListeners.add(listener);
  return () => {
    wholeListeners.delete(listener);
  };
}

function subscribeNone(): () => void {
  return () => {};
}

export function usePlaybackTimeSec(mode: 'whole' | 'exact' = 'whole', enabled = true): number {
  return useSyncExternalStore(
    enabled ? (mode === 'exact' ? subscribeExact : subscribeWhole) : subscribeNone,
    mode === 'exact' ? getPlaybackTimeSec : getPlaybackWholeSec,
    mode === 'exact' ? getPlaybackTimeSec : getPlaybackWholeSec,
  );
}
