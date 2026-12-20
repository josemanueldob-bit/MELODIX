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
  private barH = 68;

  // Current animated state (0 = fully open, closedY = fully closed)
  private offsetPx = 844;
  private velocityPxPerSec = 0;
  private isOpenTarget = false;
  private engaged = false;

  // Spring loop
  private springRafId: number | null = null;
  private springLastTs = 0;
  private springTarget = 844;
  private springStiffness = 360;
  private springDamping = 34;
  private springNotifyClose = false;
  private springNotifyOpen = false;

  // Drag state
  private dragging = false;
  private dragMode: 'up' | 'down' | null = null;
  private dragOriginY = 0;
  private dragStartOffset = 844;
  private dragLastY = 0;
  private dragLastTs = 0;
  private dragVelocityY = 0; // px/ms, positive = downward
  private dragRafId: number | null = null;

  constructor(callbacks: MobileSheetCallbacks) {
    this.cbs = callbacks;
  }

  public updateCallbacks(callbacks: MobileSheetCallbacks): void {
    this.cbs = callbacks;
  }

  public setElements(partial: Partial<MobileSheetElements>): void {
    Object.assign(this.els, partial);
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
    const bh = this.els.footerEl?.offsetHeight || 68;
    if (bh > 32 && bh < 180) this.barH = bh;
  }

  private setEngaged(next: boolean): void {
    if (this.engaged === next) return;
    this.engaged = next;
    this.cbs.onEngagedChange?.(next);
  }

  private cancelSpring(): void {
    if (this.springRafId !== null) {
      window.cancelAnimationFrame(this.springRafId);
      this.springRafId = null;
    }
    this.springNotifyClose = false;
    this.springNotifyOpen = false;
  }

  private cancelDragRaf(): void {
    if (this.dragRafId !== null) {
      window.cancelAnimationFrame(this.dragRafId);
      this.dragRafId = null;
    }
  }

  private applyVisuals(): void {
    const { sheetEl, backdropEl, shellEl, footerEl, handleEl } = this.els;
    const safeClosed = Math.max(240, this.closedY);
    const rawOffset = this.offsetPx;
    const progress = clamp(1 - rawOffset / safeClosed, 0, 1);
    const isHidden = !this.dragging && this.springRafId === null && !this.isOpenTarget && progress <= 0.002;
    const isFullyOpen = !this.dragging && this.springRafId === null && this.isOpenTarget && Math.abs(rawOffset) < 0.8;

    if (sheetEl) {
      if (isHidden) {
        sheetEl.style.visibility = 'hidden';
        sheetEl.style.pointerEvents = 'none';
        sheetEl.style.transform = `translate3d(0, ${safeClosed.toFixed(1)}px, 0)`;
        sheetEl.style.borderTopLeftRadius = '0px';
        sheetEl.style.borderTopRightRadius = '0px';
      } else {
        sheetEl.style.visibility = 'visible';
        sheetEl.style.pointerEvents = isFullyOpen || this.isOpenTarget ? 'auto' : 'none';
        const displayY = rawOffset < 0 ? rubberBand(rawOffset, 54) : rawOffset;
        sheetEl.style.transform = `translate3d(0, ${displayY.toFixed(1)}px, 0)`;
        const showRadius = !isFullyOpen && rawOffset > 2 && rawOffset < safeClosed - 2;
        const radius = showRadius ? '22px' : '0px';
        sheetEl.style.borderTopLeftRadius = radius;
        sheetEl.style.borderTopRightRadius = radius;
      }
    }

    if (backdropEl) {
      if (isHidden || progress <= 0.002) {
        backdropEl.style.visibility = 'hidden';
        backdropEl.style.opacity = '0';
      } else {
        backdropEl.style.visibility = 'visible';
        backdropEl.style.opacity = (progress * 0.82).toFixed(3);
      }
    }

    if (shellEl) {
      if (isHidden || progress <= 0.002 || this.reducedMotion) {
        // Clear transform completely when closed so fixed descendants (Sidebar drawer, modals) never get trapped
        shellEl.style.transform = '';
        shellEl.style.borderRadius = '';
        shellEl.style.overflow = '';
      } else {
        const scale = 1 - progress * 0.055;
        const shiftY = progress * 8;
        const radius = Math.min(20, progress * 22);
        shellEl.style.transform = `translate3d(0, ${shiftY.toFixed(1)}px, 0) scale(${scale.toFixed(4)})`;
        shellEl.style.borderRadius = `${radius.toFixed(1)}px`;
        shellEl.style.overflow = 'hidden';
      }
    }

    if (footerEl) {
      if (isHidden || progress <= 0.002) {
        footerEl.style.opacity = '1';
      } else {
        footerEl.style.opacity = clamp(1 - progress * 2.25, 0, 1).toFixed(3);
      }
    }

    if (handleEl) {
      if (isHidden || progress <= 0.02 || isFullyOpen) {
        handleEl.style.opacity = '0';
      } else {
        const fadeIn = clamp(progress * 4, 0, 1);
        const fadeOut = clamp(1 - Math.max(0, (progress - 0.88) / 0.12), 0, 1);
        handleEl.style.opacity = (fadeIn * fadeOut * 0.95).toFixed(3);
      }
    }
  }

  private scheduleDragApply(): void {
    if (this.dragRafId !== null) return;
    this.dragRafId = window.requestAnimationFrame(() => {
      this.dragRafId = null;
      if (this.dragging) {
        this.applyVisuals();
      }
    });
  }

  private startSpring(
    target: number,
    initialVelocityPxPerSec: number,
    stiffness: number,
    damping: number,
    opts?: { notifyOpen?: boolean; notifyClose?: boolean },
  ): void {
    this.cancelSpring();
    this.cancelDragRaf();
    this.springTarget = target;
    this.springStiffness = stiffness;
    this.springDamping = damping;
    this.velocityPxPerSec = clamp(initialVelocityPxPerSec, -2600, 2600);
    this.springNotifyOpen = Boolean(opts?.notifyOpen);
    this.springNotifyClose = Boolean(opts?.notifyClose);

    if (this.reducedMotion) {
      this.offsetPx = target;
      this.velocityPxPerSec = 0;
      const shouldOpen = this.springNotifyOpen;
      const shouldClose = this.springNotifyClose;
      this.springNotifyOpen = false;
      this.springNotifyClose = false;
      this.setEngaged(target <= 1);
      this.applyVisuals();
      if (shouldOpen) this.cbs.onRequestOpen();
      if (shouldClose) this.cbs.onRequestClose();
      return;
    }

    this.springLastTs = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(0.032, Math.max(0.001, (now - this.springLastTs) / 1000));
      this.springLastTs = now;

      const displacement = this.offsetPx - this.springTarget;
      const springForce = -this.springStiffness * displacement;
      const dampingForce = -this.springDamping * this.velocityPxPerSec;
      const accel = springForce + dampingForce;

      this.velocityPxPerSec += accel * dt;
      this.offsetPx += this.velocityPxPerSec * dt;

      const settled =
        Math.abs(this.offsetPx - this.springTarget) < 0.75 &&
        Math.abs(this.velocityPxPerSec) < 24;

      if (settled) {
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

    // Already at rest or already springing to this exact target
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

    this.setEngaged(true);
    if (open && this.offsetPx >= this.closedY - 4) {
      // Emerging from the top edge of the mini-player bar feels immediate and anchored
      this.offsetPx = Math.max(0, this.closedY - this.barH);
      this.applyVisuals();
      this.startSpring(0, -680, 390, 36);
    } else if (open) {
      this.startSpring(0, this.velocityPxPerSec, 390, 36);
    } else {
      this.startSpring(this.closedY, this.velocityPxPerSec, 340, 34);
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
    this.cancelDragRaf();

    this.dragging = true;
    this.dragMode = mode;
    this.dragOriginY = clientY;
    this.dragLastY = clientY;
    this.dragLastTs = performance.now();
    this.dragVelocityY = 0;

    if (mode === 'up' && !wasSpringing && this.offsetPx >= this.closedY - 2) {
      // Anchor the real sheet right at the top edge of the mini-player bar
      this.dragStartOffset = Math.max(0, this.closedY - this.barH);
    } else {
      // Catch mid-air or drag seamlessly from the exact current pixel
      this.dragStartOffset = Math.max(0, this.offsetPx);
    }

    this.offsetPx = this.dragStartOffset;
    this.setEngaged(true);
    this.applyVisuals();
  }

  public moveDrag(clientY: number): void {
    if (!this.dragging) return;
    const now = performance.now();
    const dt = now - this.dragLastTs;
    if (dt > 0) {
      const instantVy = (clientY - this.dragLastY) / dt; // positive = downward px/ms
      this.dragVelocityY = this.dragVelocityY * 0.35 + instantVy * 0.65;
      this.dragLastY = clientY;
      this.dragLastTs = now;
    }

    const deltaY = clientY - this.dragOriginY; // positive = finger moved down
    const nextOffset = this.dragStartOffset + deltaY;
    // Allow negative values (past top) so rubberBand creates smooth iOS resistance
    this.offsetPx = Math.min(this.closedY, nextOffset);
    this.scheduleDragApply();
  }

  public endDrag(clientY: number | null, cancelled: boolean): void {
    if (!this.dragging) return;
    const mode = this.dragMode;
    this.dragging = false;
    this.dragMode = null;
    this.cancelDragRaf();

    if (clientY !== null) {
      const deltaY = clientY - this.dragOriginY;
      this.offsetPx = Math.min(this.closedY, this.dragStartOffset + deltaY);
    }

    const vyPxPerSec = this.dragVelocityY * 1000; // positive = downward, negative = upward
    const closedDist = this.offsetPx;
    const openDist = Math.max(0, this.closedY - this.offsetPx);

    let shouldOpen: boolean;
    if (cancelled) {
      shouldOpen = this.isOpenTarget;
    } else if (vyPxPerSec < -380) {
      shouldOpen = true;
    } else if (vyPxPerSec > 380) {
      shouldOpen = false;
    } else if (mode === 'up') {
      shouldOpen = openDist >= Math.min(125, this.closedY * 0.22);
    } else {
      shouldOpen = closedDist < Math.min(135, this.closedY * 0.22);
    }

    const prevOpenTarget = this.isOpenTarget;
    this.isOpenTarget = shouldOpen;

    if (shouldOpen) {
      const stiffness = this.offsetPx < 0 ? 440 : 390;
      const damping = this.offsetPx < 0 ? 38 : 36;
      this.startSpring(0, vyPxPerSec, stiffness, damping, {
        notifyOpen: !prevOpenTarget,
      });
    } else {
      this.startSpring(this.closedY, vyPxPerSec, 340, 34, {
        notifyClose: prevOpenTarget,
      });
    }
  }

  public reset(): void {
    this.cancelSpring();
    this.cancelDragRaf();
    this.dragging = false;
    this.dragMode = null;
    this.isOpenTarget = false;
    this.offsetPx = this.closedY;
    this.velocityPxPerSec = 0;
    this.setEngaged(false);
    this.applyVisuals();
  }

  public dispose(): void {
    this.cancelSpring();
    this.cancelDragRaf();
    this.dragging = false;
    this.dragMode = null;
  }
}
