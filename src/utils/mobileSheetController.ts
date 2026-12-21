/*
 * SPDX-License-Identifier: GPL-3.0-or-later
 * Copyright (C) 2026 Colaboradores de MeloDix
 */

/**
 * Imperative 60/120fps single-sheet spring physics controller for the mobile Now Playing player.
 * Drives ONE real persistent LyricsView sheet (no clone/preview swap) with:
 * - Rubber-band resistance past the top edge
 * - Mid-gesture direction reversal & catchable spring animations
 * - Synchronized dimmed backdrop & subtle depth scale on the background app shell
 * - Zero React re-renders per frame
 */

export interface MobileSheetElements {
  sheetEl: HTMLDivElement | null;
  backdropEl: HTMLDivElement | null;
  shellEl: HTMLDivElement | null;
  footerEl: HTMLElement | null;
  handleEl: HTMLDivElement | null;
}

export interface MobileSheetCallbacks {
  onRequestOpen: () => void;
  onRequestClose: () => void;
  onEngagedChange?: (engaged: boolean) => void;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function rubberBand(overshoot: number, limit = 54): number {
  const abs = Math.abs(overshoot);
  const sign = overshoot < 0 ? -1 : 1;
  return sign * ((abs * 0.55) / (1 + (abs * 0.55) / limit));
}

export class MobileSheetController {
  private els: MobileSheetElements = {
    sheetEl: null,
    backdropEl: null,
    shellEl: null,
    footerEl: null,
    handleEl: null,
  };
  private cbs: MobileSheetCallbacks;
  private reducedMotion = false;

  // Geometry
  private closedY = 844;

  // Current animated state (0 = fully open, closedY = fully closed)
  private offsetPx = 844;
  private velocityPxPerSec = 0;
  private isOpenTarget = false;
  private engaged = false;
  private lastRadiusPx = -1;

  // Spring loop
  private springRafId: number | null = null;
  private springLastTs = 0;
  private springStartTs = 0;
  private springTarget = 844;
  private springStiffness = 440;
  private springDamping = 41;
  private springNotifyClose = false;
  private springNotifyOpen = false;

  // Drag state
  private dragging = false;
  private dragMode: 'up' | 'down' | null = null;
  private dragOriginY = 0;
  private dragStartOffset = 844;
  private dragSamples: Array<{ y: number; t: number }> = [];
  private safetyListenersBound = false;

  constructor(callbacks: MobileSheetCallbacks) {
    this.cbs = callbacks;
  }

  public updateCallbacks(callbacks: MobileSheetCallbacks): void {
    this.cbs = callbacks;
  }

  public setElements(partial: Partial<MobileSheetElements>): void {
    Object.assign(this.els, partial);
    // Never leave stale transform trapped on the app shell
    if (this.els.shellEl && this.els.shellEl.style.transform) {
      this.els.shellEl.style.transform = '';
    }
    this.measure();
    if (!this.dragging && this.springRafId === null) {
      this.offsetPx = this.isOpenTarget ? 0 : this.closedY;
      this.applyVisuals();
    }
  }

  public setReducedMotion(value: boolean): void {
    this.reducedMotion = value;
  }

  public getOffset(): number {
    return this.offsetPx;
  }

  public isDragging(): boolean {
    return this.dragging;
  }

  public measure(): void {
    const h = this.els.sheetEl?.offsetHeight || (typeof window !== 'undefined' ? window.innerHeight : 844);
    if (h > 100) this.closedY = h;
  }

  private setEngaged(next: boolean): void {
    if (this.engaged === next) return;
    this.engaged = next;
    this.cbs.onEngagedChange?.(next);
  }

  private handleSafetyCancel = (): void => {
    if (this.dragging) {
      this.endDrag(null, true);
    }
  };

  private bindSafetyListeners(): void {
    if (this.safetyListenersBound || typeof window === 'undefined') return;
    this.safetyListenersBound = true;
    window.addEventListener('blur', this.handleSafetyCancel);
    window.addEventListener('touchcancel', this.handleSafetyCancel, { passive: true });
    document.addEventListener('visibilitychange', this.handleSafetyCancel);
  }

  private unbindSafetyListeners(): void {
    if (!this.safetyListenersBound || typeof window === 'undefined') return;
    this.safetyListenersBound = false;
    window.removeEventListener('blur', this.handleSafetyCancel);
    window.removeEventListener('touchcancel', this.handleSafetyCancel);
    document.removeEventListener('visibilitychange', this.handleSafetyCancel);
  }

  private cancelSpring(): void {
    if (this.springRafId !== null) {
      window.cancelAnimationFrame(this.springRafId);
      this.springRafId = null;
    }
    this.springNotifyClose = false;
    this.springNotifyOpen = false;
  }

  private pushSample(y: number, t: number): void {
    const samples = this.dragSamples;
    samples.push({ y, t });
    const cutoff = t - 110;
    while (samples.length > 2 && samples[0].t < cutoff) {
      samples.shift();
    }
    if (samples.length > 10) {
      samples.splice(0, samples.length - 10);
    }
  }

  private computeVelocityPxPerSec(): number {
    const samples = this.dragSamples;
    if (samples.length < 2) return 0;
    const now = performance.now();
    const newest = samples[samples.length - 1];
    // If finger stayed paused > 95ms before lifting, treat as zero flick velocity
    if (now - newest.t > 95) return 0;

    let oldest = samples[0];
    for (let i = samples.length - 2; i >= 0; i -= 1) {
      const candidate = samples[i];
      if (newest.t - candidate.t >= 18) {
        oldest = candidate;
        break;
      }
      oldest = candidate;
    }
    const dt = newest.t - oldest.t;
    if (dt < 6) return 0;
    return clamp(((newest.y - oldest.y) / dt) * 1000, -3000, 3000);
  }

  private setSheetRadius(sheetEl: HTMLDivElement, radiusPx: number): void {
    if (this.lastRadiusPx === radiusPx) return;
    this.lastRadiusPx = radiusPx;
    const r = radiusPx === 0 ? '0px' : `${radiusPx}px`;
    sheetEl.style.borderTopLeftRadius = r;
    sheetEl.style.borderTopRightRadius = r;
  }

  private applyVisuals(): void {
    const { sheetEl, backdropEl, shellEl, footerEl, handleEl } = this.els;
    const safeClosed = Math.max(240, this.closedY);
    const rawOffset = this.offsetPx;
    const progress = clamp(1 - rawOffset / safeClosed, 0, 1);
    const isMoving = this.dragging || this.springRafId !== null;
    const isHidden = !isMoving && !this.isOpenTarget && progress <= 0.002;
    const isFullyOpen = !isMoving && this.isOpenTarget && Math.abs(rawOffset) < 1;

    if (sheetEl) {
      if (isHidden) {
        sheetEl.style.opacity = '0';
        sheetEl.style.pointerEvents = 'none';
        sheetEl.style.transform = `translate3d(0, ${safeClosed.toFixed(1)}px, 0) scale(0.96)`;
        this.setSheetRadius(sheetEl, 26);
      } else {
        // Pure compositor opacity dissolve so the list underneath reveals naturally
        const sheetOpacity = isFullyOpen
          ? 1
          : clamp(Math.pow(clamp(progress / 0.78, 0, 1), 0.72), 0, 1);
        sheetEl.style.opacity = sheetOpacity.toFixed(3);

        // Keep pointerEvents active while dragging down so Android WebView never drops touches mid-gesture
        const keepInteractive =
          isFullyOpen ||
          (this.dragging && this.dragMode === 'down') ||
          (this.isOpenTarget && !this.dragging);
        sheetEl.style.pointerEvents = keepInteractive ? 'auto' : 'none';

        const displayY = rawOffset < 0 ? rubberBand(rawOffset, 48) : rawOffset;
        const sheetScale = rawOffset < 0 ? 1 : 0.96 + progress * 0.04;
        sheetEl.style.transform = `translate3d(0, ${displayY.toFixed(1)}px, 0) scale(${sheetScale.toFixed(4)})`;

        // Static rounded top corners during motion avoids per-frame GPU clip-mask rebuilds on mobile!
        this.setSheetRadius(sheetEl, isFullyOpen ? 0 : 26);
      }
    }

    if (backdropEl) {
      backdropEl.style.opacity =
        isHidden || progress <= 0.002 ? '0' : (progress * progress * 0.65).toFixed(3);
    }

    // Never scale the entire app DOM during mobile drags (major source of frame drops & stuck sheets)
    if (shellEl && shellEl.style.transform) {
      shellEl.style.transform = '';
    }

    if (footerEl) {
      if (isHidden || progress <= 0.002) {
        footerEl.style.opacity = '1';
        footerEl.style.transform = '';
        footerEl.style.pointerEvents = 'auto';
      } else {
        const reveal = clamp((0.62 - progress) / 0.62, 0, 1);
        footerEl.style.opacity = reveal.toFixed(3);
        const riseY = (1 - reveal) * 16;
        const pillScale = 0.965 + reveal * 0.035;
        footerEl.style.transform = `translate3d(0, ${riseY.toFixed(1)}px, 0) scale(${pillScale.toFixed(4)})`;
        footerEl.style.pointerEvents = reveal > 0.55 ? 'auto' : 'none';
      }
    }

    if (handleEl) {
      if (isHidden || progress <= 0.06 || isFullyOpen) {
        handleEl.style.opacity = '0';
      } else {
        const fadeIn = clamp(progress * 3.5, 0, 1);
        const fadeOut = clamp(1 - Math.max(0, (progress - 0.84) / 0.16), 0, 1);
        handleEl.style.opacity = (fadeIn * fadeOut * 0.9).toFixed(3);
      }
    }
  }

  private settleSpring(): void {
    this.springRafId = null;
    this.offsetPx = this.springTarget;
    this.velocityPxPerSec = 0;
    const shouldOpen = this.springNotifyOpen;
    const shouldClose = this.springNotifyClose;
    this.springNotifyOpen = false;
    this.springNotifyClose = false;
    this.setEngaged(this.isOpenTarget);
    this.applyVisuals();
    if (shouldOpen) this.cbs.onRequestOpen();
    if (shouldClose) this.cbs.onRequestClose();
  }

  private startSpring(
    target: number,
    initialVelocityPxPerSec: number,
    stiffness: number,
    damping: number,
    opts?: { notifyOpen?: boolean; notifyClose?: boolean },
  ): void {
    this.cancelSpring();
    this.springTarget = target;
    this.springStiffness = stiffness;
    this.springDamping = damping;
    this.velocityPxPerSec = clamp(initialVelocityPxPerSec, -3000, 3000);
    this.springNotifyOpen = Boolean(opts?.notifyOpen);
    this.springNotifyClose = Boolean(opts?.notifyClose);

    if (this.reducedMotion) {
      this.settleSpring();
      return;
    }

    const nowTs = performance.now();
    this.springStartTs = nowTs;
    this.springLastTs = nowTs;

    const tick = (now: number) => {
      const rawDt = (now - this.springLastTs) / 1000;
      const dt = Math.min(0.05, Math.max(0.001, rawDt));
      this.springLastTs = now;

      // Sub-step physics if a frame dropped (> 20ms) so spring stays rock-solid and never stalls
      const steps = dt > 0.02 ? 2 : 1;
      const subDt = dt / steps;
      for (let s = 0; s < steps; s += 1) {
        const displacement = this.offsetPx - this.springTarget;
        const accel = -this.springStiffness * displacement - this.springDamping * this.velocityPxPerSec;
        this.velocityPxPerSec += accel * subDt;
        this.offsetPx += this.velocityPxPerSec * subDt;
      }

      const elapsedMs = now - this.springStartTs;
      const settled =
        elapsedMs >= 520 ||
        (Math.abs(this.offsetPx - this.springTarget) < 1.0 &&
          Math.abs(this.velocityPxPerSec) < 42);

      if (settled) {
        this.settleSpring();
        return;
      }

      this.applyVisuals();
      this.springRafId = window.requestAnimationFrame(tick);
    };

    this.springRafId = window.requestAnimationFrame(tick);
  }

  /**
   * Synchronizes the physical sheet position with React's open/closed state (e.g. tap, chevron, back button, navigation).
   */
  public syncOpenState(open: boolean, animate = true): void {
    this.measure();
    if (this.dragging) {
      this.isOpenTarget = open;
      return;
    }
    const target = open ? 0 : this.closedY;
    const wasOpenTarget = this.isOpenTarget;
    this.isOpenTarget = open;

    if (Math.abs(this.offsetPx - target) < 1 && this.springRafId === null) {
      this.setEngaged(open);
      this.applyVisuals();
      return;
    }
    if (this.springRafId !== null && wasOpenTarget === open && Math.abs(this.springTarget - target) < 2) {
      return;
    }

    if (!animate) {
      this.cancelSpring();
      this.offsetPx = target;
      this.velocityPxPerSec = 0;
      this.setEngaged(open);
      this.applyVisuals();
      return;
    }

    if (open && this.offsetPx >= this.closedY - 4) {
      this.offsetPx = this.closedY;
      this.applyVisuals();
      this.startSpring(0, -1050, 440, 42);
    } else if (open) {
      this.startSpring(0, Math.min(this.velocityPxPerSec, -350), 440, 42);
    } else {
      const initialDownVel = this.offsetPx <= 4 ? 820 : Math.max(this.velocityPxPerSec, 380);
      this.startSpring(this.closedY, initialDownVel, 400, 39);
    }
  }

  /**
   * Begins dragging the real player sheet (either upward from mini-player or downward from open player).
   * Can also catch the sheet mid-spring!
   */
  public beginDrag(mode: 'up' | 'down', clientY: number): void {
    this.measure();
    const wasSpringing = this.springRafId !== null;
    this.cancelSpring();
    this.bindSafetyListeners();

    this.dragging = true;
    this.dragMode = mode;
    this.dragOriginY = clientY;
    this.dragSamples = [];
    this.pushSample(clientY, performance.now());

    if (mode === 'up' && !wasSpringing && this.offsetPx >= this.closedY - 2) {
      this.dragStartOffset = this.closedY;
    } else {
      this.dragStartOffset = Math.max(0, this.offsetPx);
    }

    this.offsetPx = this.dragStartOffset;
    this.applyVisuals();
  }

  public moveDrag(clientY: number): void {
    if (!this.dragging) return;
    this.pushSample(clientY, performance.now());

    const deltaY = clientY - this.dragOriginY;
    this.offsetPx = Math.min(this.closedY, this.dragStartOffset + deltaY);
    this.applyVisuals();
  }

  public endDrag(clientY: number | null, cancelled: boolean): void {
    if (!this.dragging) return;
    const mode = this.dragMode;
    this.dragging = false;
    this.dragMode = null;
    this.unbindSafetyListeners();

    if (clientY !== null) {
      this.pushSample(clientY, performance.now());
      const deltaY = clientY - this.dragOriginY;
      this.offsetPx = Math.min(this.closedY, this.dragStartOffset + deltaY);
    }

    const vyPxPerSec = this.computeVelocityPxPerSec();
    this.dragSamples = [];
    const closedDist = this.offsetPx;
    const openDist = Math.max(0, this.closedY - this.offsetPx);

    let shouldOpen: boolean;
    if (cancelled) {
      shouldOpen = this.isOpenTarget;
    } else if (vyPxPerSec < -280) {
      shouldOpen = true;
    } else if (vyPxPerSec > 280) {
      shouldOpen = false;
    } else if (mode === 'up') {
      shouldOpen = openDist >= Math.min(100, this.closedY * 0.16);
    } else {
      shouldOpen = closedDist < Math.min(100, this.closedY * 0.16);
    }

    const prevOpenTarget = this.isOpenTarget;
    this.isOpenTarget = shouldOpen;

    if (shouldOpen) {
      const stiffness = this.offsetPx < 0 ? 480 : 440;
      const damping = this.offsetPx < 0 ? 44 : 42;
      this.startSpring(0, Math.min(vyPxPerSec, -220), stiffness, damping, {
        notifyOpen: !prevOpenTarget,
      });
    } else {
      this.startSpring(this.closedY, Math.max(vyPxPerSec, 360), 400, 39, {
        notifyClose: prevOpenTarget,
      });
    }
  }

  public reset(): void {
    this.cancelSpring();
    this.unbindSafetyListeners();
    this.dragging = false;
    this.dragMode = null;
    this.dragSamples = [];
    this.isOpenTarget = false;
    this.offsetPx = this.closedY;
    this.velocityPxPerSec = 0;
    this.setEngaged(false);
    this.applyVisuals();
  }

  public dispose(): void {
    this.cancelSpring();
    this.unbindSafetyListeners();
    this.dragging = false;
    this.dragMode = null;
    this.dragSamples = [];
  }
}
