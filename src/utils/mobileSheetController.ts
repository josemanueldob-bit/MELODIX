/*
 * SPDX-License-Identifier: GPL-3.0-or-later
 * Copyright (C) 2026 Colaboradores de MeloDix
 */

import { triggerHaptic } from './haptics';

/**
 * Imperative 60/120fps single-sheet spring physics controller for the mobile Now Playing player.
 * Drives ONE real persistent LyricsView sheet (no clone/preview swap) with:
 * - Pure compositor translate3d(0, y, 0) for exact 1:1 finger tracking and razor-sharp text/artwork
 * - Coalesced requestAnimationFrame drag updates (zero redundant writes on 120/240Hz touch digitizers)
 * - Fixed 4ms micro-substepped critically damped springs (identical feel across 60/90/120Hz displays)
 * - Velocity-weighted projection commit + rubber-band resistance + catchable mid-spring reversal
 * - Immediate frame-0 animateOpen()/animateClose() for zero-lag chevron/mini-player taps
 * - Yields background canvas GPU budget via body[data-melodix-sheet-moving] during motion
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

function smoothstep(t: number): number {
  const c = clamp(t, 0, 1);
  return c * c * (3 - 2 * c);
}

function rubberBand(overshoot: number, limit = 44): number {
  const abs = Math.abs(overshoot);
  const sign = overshoot < 0 ? -1 : 1;
  return sign * ((abs * 0.52) / (1 + (abs * 0.52) / limit));
}

const SHEET_RADIUS_PX = 24;
const SUBSTEP_SEC = 0.004;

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
  private lastVisibility: '' | 'hidden' | 'visible' = '';
  private lastShadowOn = false;
  private movingFlagOn = false;

  // Spring loop
  private springRafId: number | null = null;
  private springLastTs = 0;
  private springStartTs = 0;
  private springTarget = 844;
  private springStiffness = 520;
  private springDamping = 46;
  private springNotifyClose = false;
  private springNotifyOpen = false;

  // Coalesced drag paint loop
  private dragRafId: number | null = null;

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

  public isAnimating(): boolean {
    return this.springRafId !== null;
  }

  public isOpen(): boolean {
    return this.isOpenTarget;
  }

  public measure(): void {
    const h = this.els.sheetEl?.offsetHeight || (typeof window !== 'undefined' ? window.innerHeight : 844);
    if (h > 100) this.closedY = h;
  }

  private setMovingFlag(moving: boolean): void {
    if (this.movingFlagOn === moving || typeof document === 'undefined') return;
    this.movingFlagOn = moving;
    if (moving) {
      document.body.dataset.melodixSheetMoving = '1';
    } else {
      delete document.body.dataset.melodixSheetMoving;
    }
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
    if (
      typeof document !== 'undefined' &&
      document.visibilityState === 'hidden' &&
      this.springRafId !== null
    ) {
      this.cancelSpring();
      this.settleSpring();
    }
  };

  private handleTouchCancel = (): void => {
    if (this.dragging) {
      // Honor user momentum/position on WebView touchcancel instead of abruptly snapping back
      this.endDrag(null, false);
    }
  };

  private bindSafetyListeners(): void {
    if (this.safetyListenersBound || typeof window === 'undefined') return;
    this.safetyListenersBound = true;
    window.addEventListener('blur', this.handleSafetyCancel);
    window.addEventListener('touchcancel', this.handleTouchCancel, { passive: true });
    document.addEventListener('visibilitychange', this.handleSafetyCancel);
  }

  private unbindSafetyListeners(): void {
    if (!this.safetyListenersBound || typeof window === 'undefined') return;
    this.safetyListenersBound = false;
    window.removeEventListener('blur', this.handleSafetyCancel);
    window.removeEventListener('touchcancel', this.handleTouchCancel);
    document.removeEventListener('visibilitychange', this.handleSafetyCancel);
  }

  private cancelDragRaf(): void {
    if (this.dragRafId !== null) {
      window.cancelAnimationFrame(this.dragRafId);
      this.dragRafId = null;
    }
  }

  private scheduleDragVisuals(): void {
    if (this.dragRafId !== null) return;
    this.dragRafId = window.requestAnimationFrame(() => {
      this.dragRafId = null;
      this.applyVisuals();
    });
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
    const prev = samples[samples.length - 1];
    if (prev && t <= prev.t) {
      prev.y = y;
      return;
    }
    samples.push({ y, t });
    const cutoff = t - 120;
    while (samples.length > 2 && samples[0].t < cutoff) {
      samples.shift();
    }
    if (samples.length > 12) {
      samples.splice(0, samples.length - 12);
    }
  }

  private computeVelocityPxPerSec(): number {
    const samples = this.dragSamples;
    if (samples.length < 2) return 0;
    const now = performance.now();
    const newest = samples[samples.length - 1];
    const ageMs = now - newest.t;
    // Allow brief main-thread hitches (up to 130ms) without zeroing flick velocity;
    // smoothly decay after 70ms so intentional stop-and-hold still settles cleanly.
    if (ageMs > 130) return 0;
    const releaseDecay = ageMs <= 70 ? 1 : 1 - (ageMs - 70) / 60;

    // Exponentially weighted velocity across recent intervals rejects single-frame digitizer noise
    let weightedSum = 0;
    let totalWeight = 0;
    const cutoff = newest.t - 110;
    for (let i = samples.length - 1; i >= 1; i -= 1) {
      const curr = samples[i];
      const prev = samples[i - 1];
      if (curr.t < cutoff) break;
      const dt = curr.t - prev.t;
      if (dt < 1) continue;
      const instV = ((curr.y - prev.y) / dt) * 1000;
      const recency = Math.max(0.18, 1 - (newest.t - curr.t) / 120);
      const weight = recency * Math.min(dt, 24);
      weightedSum += instV * weight;
      totalWeight += weight;
    }
    if (totalWeight <= 0) return 0;
    return clamp((weightedSum / totalWeight) * releaseDecay, -4200, 4200);
  }

  private setSheetRadius(sheetEl: HTMLDivElement, radiusPx: number): void {
    if (this.lastRadiusPx === radiusPx) return;
    this.lastRadiusPx = radiusPx;
    const r = radiusPx === 0 ? '0px' : `${radiusPx}px`;
    sheetEl.style.borderTopLeftRadius = r;
    sheetEl.style.borderTopRightRadius = r;
  }

  private setSheetVisibility(sheetEl: HTMLDivElement, vis: 'hidden' | 'visible'): void {
    if (this.lastVisibility === vis) return;
    this.lastVisibility = vis;
    sheetEl.style.visibility = vis;
  }

  private setSheetShadow(sheetEl: HTMLDivElement, on: boolean): void {
    // Keep shadow off the full-screen overflow-hidden layer to avoid expensive
    // per-frame software blur rasterization during mobile drag/spring animations.
    if (this.lastShadowOn === on) return;
    this.lastShadowOn = on;
    if (sheetEl.style.boxShadow && sheetEl.style.boxShadow !== 'none') {
      sheetEl.style.boxShadow = 'none';
    }
  }

  private applyVisuals(): void {
    const { sheetEl, backdropEl, shellEl, footerEl, handleEl } = this.els;
    const safeClosed = Math.max(240, this.closedY);
    const rawOffset = this.offsetPx;
    const progress = clamp(1 - rawOffset / safeClosed, 0, 1);
    const isMoving = this.dragging || this.springRafId !== null;
    const isHidden = !isMoving && !this.isOpenTarget && progress <= 0.002;
    const isFullyOpen = !isMoving && this.isOpenTarget && Math.abs(rawOffset) < 0.75;

    this.setMovingFlag(isMoving);

    if (sheetEl) {
      if (isHidden) {
        this.setSheetVisibility(sheetEl, 'hidden');
        this.setSheetShadow(sheetEl, false);
        sheetEl.style.opacity = '0';
        sheetEl.style.pointerEvents = 'none';
        sheetEl.style.transform = `translate3d(0, ${safeClosed.toFixed(1)}px, 0)`;
        this.setSheetRadius(sheetEl, SHEET_RADIUS_PX);
      } else {
        this.setSheetVisibility(sheetEl, 'visible');
        this.setSheetShadow(sheetEl, false);

        // Keep full-screen sheet completely opaque while gliding to avoid expensive
        // group-alpha offscreen flattening passes on mobile GPUs/WebViews.
        if (sheetEl.style.opacity !== '1') {
          sheetEl.style.opacity = '1';
        }

        // Keep pointerEvents active while dragging down so mobile WebViews never drop touches mid-gesture
        const keepInteractive =
          isFullyOpen ||
          (this.dragging && this.dragMode === 'down') ||
          (this.isOpenTarget && !this.dragging && this.springRafId === null);
        sheetEl.style.pointerEvents = keepInteractive ? 'auto' : 'none';

        // Exact 1:1 vertical tracking — zero scale distortion or edge drift
        const displayY = rawOffset < 0 ? rubberBand(rawOffset, 44) : rawOffset;
        sheetEl.style.transform = `translate3d(0, ${displayY.toFixed(2)}px, 0)`;

        // Fixed radius while detached (set ONCE instead of mutating every pixel 0->40px,
        // eliminating full-layer re-rasterization stutter right when dragging down starts).
        this.setSheetRadius(sheetEl, isFullyOpen ? 0 : SHEET_RADIUS_PX);
      }
    }

    if (backdropEl) {
      backdropEl.style.opacity =
        isHidden || progress <= 0.002 ? '0' : (smoothstep(progress) * 0.58).toFixed(3);
    }

    // Never scale the entire app DOM during mobile drags (prevents frame drops & stuck transforms)
    if (shellEl && shellEl.style.transform) {
      shellEl.style.transform = '';
    }

    if (footerEl) {
      if (isHidden || progress <= 0.002) {
        footerEl.style.opacity = '1';
        footerEl.style.transform = '';
        footerEl.style.pointerEvents = 'auto';
      } else {
        const reveal = smoothstep((0.52 - progress) / 0.52);
        footerEl.style.opacity = reveal.toFixed(3);
        const riseY = (1 - reveal) * 16;
        footerEl.style.transform = `translate3d(0, ${riseY.toFixed(2)}px, 0)`;
        footerEl.style.pointerEvents = reveal > 0.6 ? 'auto' : 'none';
      }
    }

    if (handleEl) {
      if (isHidden || progress <= 0.08 || isFullyOpen) {
        handleEl.style.opacity = '0';
      } else {
        const fadeIn = smoothstep((progress - 0.08) / 0.16);
        const fadeOut = 1 - smoothstep((progress - 0.86) / 0.14);
        handleEl.style.opacity = (fadeIn * fadeOut * 0.88).toFixed(3);
      }
    }
  }

  private settleSpring(): void {
    this.springRafId = null;
    this.offsetPx = this.isOpenTarget ? 0 : this.closedY;
    this.velocityPxPerSec = 0;
    const shouldOpen = this.springNotifyOpen;
    const shouldClose = this.springNotifyClose;
    this.springNotifyOpen = false;
    this.springNotifyClose = false;
    this.setMovingFlag(false);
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
    this.cancelDragRaf();
    this.cancelSpring();
    this.springTarget = target;
    this.springStiffness = stiffness;
    this.springDamping = damping;
    this.velocityPxPerSec = clamp(initialVelocityPxPerSec, -3400, 3400);
    this.springNotifyOpen = Boolean(opts?.notifyOpen);
    this.springNotifyClose = Boolean(opts?.notifyClose);

    if (this.reducedMotion) {
      this.settleSpring();
      return;
    }

    this.setMovingFlag(true);
    const nowTs = performance.now();
    this.springStartTs = nowTs;
    this.springLastTs = nowTs;

    const tick = (now: number) => {
      const rawDt = (now - this.springLastTs) / 1000;
      const dt = Math.min(0.048, Math.max(0.001, rawDt));
      this.springLastTs = now;

      // Fixed 4ms micro-substepping makes spring physics identical across 60Hz, 90Hz, and 120Hz screens
      let remaining = dt;
      while (remaining > 0) {
        const step = Math.min(remaining, SUBSTEP_SEC);
        const displacement = this.offsetPx - this.springTarget;
        const accel = -this.springStiffness * displacement - this.springDamping * this.velocityPxPerSec;
        this.velocityPxPerSec += accel * step;
        this.offsetPx += this.velocityPxPerSec * step;
        remaining -= step;
      }

      const elapsedMs = now - this.springStartTs;
      const closingToEdge = !this.isOpenTarget && this.offsetPx >= this.closedY;
      const settled =
        closingToEdge ||
        elapsedMs >= 580 ||
        (Math.abs(this.offsetPx - this.springTarget) < 0.75 &&
          Math.abs(this.velocityPxPerSec) < 28);

      if (settled) {
        this.settleSpring();
        return;
      }

      this.applyVisuals();
      this.springRafId = window.requestAnimationFrame(tick);
    };

    // Paint frame 0 immediately so tap-to-open/close feels instantaneous
    this.applyVisuals();
    this.springRafId = window.requestAnimationFrame(tick);
  }

  /**
   * Immediately launches the open spring on frame 0 (e.g. mini-player tap) without waiting
   * for React to re-render App.tsx first, then notifies onRequestOpen when settled.
   */
  public animateOpen(): void {
    this.measure();
    if (this.dragging) {
      this.isOpenTarget = true;
      return;
    }
    const wasOpenTarget = this.isOpenTarget;
    this.isOpenTarget = true;
    if (this.springRafId !== null && wasOpenTarget && Math.abs(this.springTarget) < 1) {
      return;
    }
    if (Math.abs(this.offsetPx) < 0.75 && this.springRafId === null) {
      this.setEngaged(true);
      this.applyVisuals();
      if (!wasOpenTarget) this.cbs.onRequestOpen();
      return;
    }
    const startFromBottom = this.offsetPx >= this.closedY - 4;
    if (startFromBottom) this.offsetPx = this.closedY;
    const distanceScaledVel = Math.max(1250, this.closedY * 1.65);
    const launchVel = startFromBottom ? -distanceScaledVel : Math.min(this.velocityPxPerSec, -520);
    this.startSpring(0, launchVel, 490, 41.5, { notifyOpen: !wasOpenTarget });
  }

  /**
   * Immediately launches the close spring on frame 0 (e.g. minimize chevron tap) without waiting
   * for React to re-render App.tsx first, then notifies onRequestClose when settled.
   */
  public animateClose(): void {
    this.measure();
    if (this.dragging) {
      this.isOpenTarget = false;
      return;
    }
    const wasOpenTarget = this.isOpenTarget;
    this.isOpenTarget = false;
    if (this.springRafId !== null && !wasOpenTarget && Math.abs(this.springTarget - this.closedY) < 1) {
      return;
    }
    if (Math.abs(this.offsetPx - this.closedY) < 0.75 && this.springRafId === null) {
      this.setEngaged(false);
      this.applyVisuals();
      if (wasOpenTarget) this.cbs.onRequestClose();
      return;
    }
    const startFromTop = this.offsetPx <= 4;
    const distanceScaledVel = Math.max(1250, this.closedY * 1.7);
    const launchVel = startFromTop ? distanceScaledVel : Math.max(this.velocityPxPerSec, 760);
    // Aim slightly past closedY so the sheet glides off-screen without visibly braking
    this.startSpring(this.closedY + 28, launchVel, 460, 38, { notifyClose: wasOpenTarget });
  }

  /**
   * Synchronizes the physical sheet position with React's open/closed state (e.g. back button, navigation).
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

    if (Math.abs(this.offsetPx - target) < 0.75 && this.springRafId === null) {
      this.setEngaged(open);
      this.applyVisuals();
      return;
    }
    if (this.springRafId !== null && wasOpenTarget === open && Math.abs(this.springTarget - target) < 2) {
      return;
    }

    if (!animate) {
      this.cancelDragRaf();
      this.cancelSpring();
      this.offsetPx = target;
      this.velocityPxPerSec = 0;
      this.setMovingFlag(false);
      this.setEngaged(open);
      this.applyVisuals();
      return;
    }

    if (open) {
      const distanceScaledVel = Math.max(1250, this.closedY * 1.65);
      if (this.offsetPx >= this.closedY - 4) {
        this.offsetPx = this.closedY;
        this.startSpring(0, -distanceScaledVel, 490, 41.5);
      } else {
        this.startSpring(0, Math.min(this.velocityPxPerSec, -520), 490, 41.5);
      }
    } else {
      const distanceScaledVel = Math.max(1250, this.closedY * 1.7);
      const initialDownVel = this.offsetPx <= 4 ? distanceScaledVel : Math.max(this.velocityPxPerSec, 760);
      this.startSpring(this.closedY + 28, initialDownVel, 460, 38);
    }
  }

  /**
   * Begins dragging the real player sheet (either upward from mini-player or downward from open player).
   * Can also catch the sheet mid-spring without losing momentum.
   */
  public beginDrag(mode: 'up' | 'down', clientY: number, seedY?: number, seedTimeMs?: number): void {
    this.measure();
    const wasSpringing = this.springRafId !== null;
    this.cancelDragRaf();
    this.cancelSpring();
    this.bindSafetyListeners();

    const now = performance.now();
    this.dragging = true;
    this.dragMode = mode;
    this.dragSamples = [];
    const hasSeed = typeof seedY === 'number' && typeof seedTimeMs === 'number' && seedTimeMs < now;
    if (hasSeed) {
      this.pushSample(seedY, seedTimeMs);
    }
    this.pushSample(clientY, now);

    // Anchor to seedY when starting from rest so the first few pixels of a fast flick
    // are reflected immediately instead of feeling sticky/dead-zoned.
    this.dragOriginY = !wasSpringing && hasSeed ? seedY : clientY;

    if (mode === 'up' && !wasSpringing && this.offsetPx >= this.closedY - 2) {
      this.dragStartOffset = this.closedY;
    } else {
      this.dragStartOffset = Math.max(0, this.offsetPx);
    }

    const initialDelta = clientY - this.dragOriginY;
    this.offsetPx = Math.min(this.closedY, this.dragStartOffset + initialDelta);
    this.applyVisuals();
  }

  public moveDrag(clientY: number): void {
    if (!this.dragging) return;
    this.pushSample(clientY, performance.now());

    const deltaY = clientY - this.dragOriginY;
    this.offsetPx = Math.min(this.closedY, this.dragStartOffset + deltaY);
    this.scheduleDragVisuals();
  }

  public endDrag(clientY: number | null, cancelled: boolean): void {
    if (!this.dragging) return;
    const mode = this.dragMode;
    this.dragging = false;
    this.dragMode = null;
    this.cancelDragRaf();
    this.unbindSafetyListeners();

    if (clientY !== null) {
      this.pushSample(clientY, performance.now());
      const deltaY = clientY - this.dragOriginY;
      this.offsetPx = Math.min(this.closedY, this.dragStartOffset + deltaY);
    }

    const vyPxPerSec = this.computeVelocityPxPerSec();
    this.dragSamples = [];

    // Fluid Interfaces velocity-weighted projection: effortless for both short flicks & slow drags
    const projectedOffset = this.offsetPx + vyPxPerSec * 0.165;
    const closeThreshold = Math.min(125, this.closedY * 0.16);
    const openThreshold = this.closedY - Math.min(115, this.closedY * 0.15);

    let shouldOpen: boolean;
    if (cancelled) {
      shouldOpen = this.isOpenTarget;
    } else if (vyPxPerSec < -240) {
      shouldOpen = true;
    } else if (vyPxPerSec > 240) {
      shouldOpen = false;
    } else if (mode === 'up') {
      shouldOpen = projectedOffset <= openThreshold;
    } else {
      shouldOpen = projectedOffset < closeThreshold;
    }

    const prevOpenTarget = this.isOpenTarget;
    this.isOpenTarget = shouldOpen;

    if (!cancelled && shouldOpen !== prevOpenTarget) {
      triggerHaptic(7);
    }

    if (shouldOpen) {
      const stiffness = this.offsetPx < 0 ? 520 : 490;
      const damping = this.offsetPx < 0 ? 43 : 41.5;
      this.startSpring(0, Math.min(vyPxPerSec, -320), stiffness, damping, {
        notifyOpen: !prevOpenTarget,
      });
    } else {
      this.startSpring(this.closedY + 28, Math.max(vyPxPerSec, 640), 460, 38, {
        notifyClose: prevOpenTarget,
      });
    }
  }

  public reset(): void {
    this.cancelDragRaf();
    this.cancelSpring();
    this.unbindSafetyListeners();
    this.dragging = false;
    this.dragMode = null;
    this.dragSamples = [];
    this.isOpenTarget = false;
    this.offsetPx = this.closedY;
    this.velocityPxPerSec = 0;
    this.setMovingFlag(false);
    this.setEngaged(false);
    this.applyVisuals();
  }

  public dispose(): void {
    this.cancelDragRaf();
    this.cancelSpring();
    this.unbindSafetyListeners();
    this.dragging = false;
    this.dragMode = null;
    this.dragSamples = [];
    this.setMovingFlag(false);
  }
}
