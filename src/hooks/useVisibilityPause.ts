/*
 * SPDX-License-Identifier: GPL-3.0-or-later
 * Copyright (C) 2026 Colaboradores de MeloDix
 */

import { useEffect, useState } from 'react';

/**
 * Returns `true` after the tab/app has remained hidden continuously for `delayMs`.
 * Returning to the foreground resets immediately to `false`, avoiding reconnect churn
 * on quick tab switches while pausing realtime Firestore listeners in the background.
 */
export function useVisibilityPause(delayMs = 90_000): boolean {
  const [paused, setPaused] = useState(false);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    let timer: number | null = null;

    const clearTimer = () => {
      if (timer !== null) {
        window.clearTimeout(timer);
        timer = null;
      }
    };

    const syncVisibility = () => {
      if (document.visibilityState === 'hidden') {
        if (timer !== null || paused) return;
        timer = window.setTimeout(() => {
          timer = null;
          if (document.visibilityState === 'hidden') {
            setPaused(true);
          }
        }, delayMs);
      } else {
        clearTimer();
        setPaused(false);
      }
    };

    syncVisibility();
    document.addEventListener('visibilitychange', syncVisibility);
    window.addEventListener('pageshow', syncVisibility);

    return () => {
      clearTimer();
      document.removeEventListener('visibilitychange', syncVisibility);
      window.removeEventListener('pageshow', syncVisibility);
    };
  }, [delayMs, paused]);

  return paused;
}
