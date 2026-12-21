/*
 * SPDX-License-Identifier: GPL-3.0-or-later
 * Copyright (C) 2026 Colaboradores de MeloDix
 */

import { memo, useEffect, useRef } from 'react';
import {
  BarChart2,
  Compass,
  Disc3,
  Heart,
  Home,
  ListMusic,
  Pencil,
  Plus,
  Settings,
  Sparkles,
  Trash2,
  Tv,
  Users,
  X,
} from 'lucide-react';
import type { AppLanguage, NavView, Playlist } from '../types/music';
import { triggerHaptic } from '../utils/haptics';
import { getTranslations } from '../utils/i18n';
import { getActiveWrappedYear, isWrappedSeasonActive } from '../utils/wrappedStats';

interface SidebarProps {
  activeView: NavView;
  onSelectView: (view: NavView) => void;
  playlists: Playlist[];
  favoriteCount: number;
  totalCount: number;
  togetherPendingCount?: number;
  isAdmin?: boolean;
  expandedDesktop: boolean;
  onOpenNewPlaylist: () => void;
  onEditPlaylist?: (playlistId: string) => void;
  onDeletePlaylist: (playlistId: string) => void;
  mobileOpen: boolean;
  onOpenMobile?: () => void;
  onCloseMobile: () => void;
  swipeEnabled?: boolean;
  language?: AppLanguage;
  onPrefetchView?: (viewType: NavView['type']) => void;
}

const DRAWER_WIDTH_PX = 256;

function isInsideHorizontalScroller(el: HTMLElement | null): boolean {
  let node: HTMLElement | null = el;
  while (node && node !== document.body) {
    if (node.scrollWidth > node.clientWidth + 4) {
      const ox = window.getComputedStyle(node).overflowX;
      if (ox === 'auto' || ox === 'scroll') return true;
    }
    node = node.parentElement;
  }
  return false;
}

export const Sidebar = memo(function Sidebar({
  activeView,
  onSelectView,
  playlists,
  favoriteCount,
  totalCount,
  togetherPendingCount = 0,
  isAdmin = false,
  expandedDesktop,
  onOpenNewPlaylist,
  onEditPlaylist,
  onDeletePlaylist,
  mobileOpen,
  onOpenMobile,
  onCloseMobile,
  swipeEnabled = true,
  language = 'es',
  onPrefetchView,
}: SidebarProps) {
  const t = getTranslations(language).sidebar;
  const asideRef = useRef<HTMLElement | null>(null);
  const backdropRef = useRef<HTMLDivElement | null>(null);
  const mobileOpenRef = useRef(mobileOpen);
  const swipeEnabledRef = useRef(swipeEnabled);
  const onOpenMobileRef = useRef(onOpenMobile);
  const onCloseMobileRef = useRef(onCloseMobile);
  mobileOpenRef.current = mobileOpen;
  swipeEnabledRef.current = swipeEnabled;
  onOpenMobileRef.current = onOpenMobile;
  onCloseMobileRef.current = onCloseMobile;

  const gestureRef = useRef({
    active: false,
    dragging: false,
    opening: false,
    startX: 0,
    startY: 0,
    startProgress: 0,
    lastX: 0,
    lastTime: 0,
    vx: 0,
    progress: mobileOpen ? 1 : 0,
    latestProgress: mobileOpen ? 1 : 0,
    snapping: false,
    pendingTargetOpen: null as boolean | null,
    raf: null as number | null,
    snapTimer: null as number | null,
  });

  // Clear temporary inline drag styles strictly after React commits the matching mobileOpen state
  useEffect(() => {
    const g = gestureRef.current;
    const aside = asideRef.current;
    const backdrop = backdropRef.current;
    if (!aside) return;
    if (window.innerWidth >= 1024) return;
    if (g.dragging || g.snapping) return;

    g.progress = mobileOpen ? 1 : 0;
    g.pendingTargetOpen = null;
    aside.style.transition = '';
    aside.style.transform = '';
    if (backdrop) {
      backdrop.style.transition = '';
      backdrop.style.opacity = '';
      backdrop.style.visibility = '';
      backdrop.style.pointerEvents = '';
    }
  }, [mobileOpen]);

  useEffect(() => {
    const aside = asideRef.current;
    const backdrop = backdropRef.current;
    if (!aside) return;
    const g = gestureRef.current;

    const resetInline = () => {
      aside.style.transition = 'none';
      aside.style.transform = '';
      if (backdrop) {
        backdrop.style.transition = 'none';
        backdrop.style.opacity = '';
        backdrop.style.visibility = '';
        backdrop.style.pointerEvents = '';
      }
      // Re-enable Tailwind transitions cleanly on the next frame after class state matches
      window.requestAnimationFrame(() => {
        if (!g.dragging && !g.snapping) {
          aside.style.transition = '';
          if (backdrop) backdrop.style.transition = '';
        }
      });
    };

    const applyProgress = (p: number, animateMs = 0) => {
      const clamped = Math.max(0, Math.min(1, p));
      g.progress = clamped;
      const offsetX = (-DRAWER_WIDTH_PX * (1 - clamped)).toFixed(1);
      const ease = 'cubic-bezier(0.22, 1, 0.36, 1)';
      const trans = animateMs > 0 ? `transform ${animateMs}ms ${ease}` : 'none';
      const opTrans = animateMs > 0 ? `opacity ${animateMs}ms ${ease}` : 'none';

      aside.style.transition = trans;
      aside.style.transform = `translate3d(${offsetX}px, 0, 0)`;
      if (backdrop) {
        // Keep visible while fading out during a close animation; hide only once settled at 0
        const isVisible = clamped > 0.005 || (animateMs > 0 && g.snapping);
        backdrop.style.visibility = isVisible ? 'visible' : 'hidden';
        backdrop.style.pointerEvents = clamped > 0.005 ? 'auto' : 'none';
        backdrop.style.transition = opTrans;
        // bg-black/70 already applies the 0.70 alpha, so animate element opacity 0 -> 1 cleanly
        backdrop.style.opacity = clamped.toFixed(3);
      }
    };

    const clearTimers = () => {
      if (g.raf !== null) {
        window.cancelAnimationFrame(g.raf);
        g.raf = null;
      }
      if (g.snapTimer !== null) {
        window.clearTimeout(g.snapTimer);
        g.snapTimer = null;
      }
    };

    const getCurrentRenderedProgress = (): number => {
      const cs = window.getComputedStyle(aside).transform;
      if (cs && cs !== 'none') {
        const match = cs.match(/matrix\(([^)]+)\)/);
        if (match) {
          const parts = match[1].split(',').map((n) => parseFloat(n.trim()));
          const tx = parts[4];
          if (Number.isFinite(tx)) {
            return Math.max(0, Math.min(1, 1 + tx / DRAWER_WIDTH_PX));
          }
        }
      }
      if (g.pendingTargetOpen !== null) return g.pendingTargetOpen ? 1 : 0;
      return mobileOpenRef.current ? 1 : 0;
    };

    const detachTouchMove = () => {
      window.removeEventListener('touchmove', onTouchMove);
    };

    const attachTouchMove = () => {
      window.removeEventListener('touchmove', onTouchMove);
      window.addEventListener('touchmove', onTouchMove, { passive: false });
    };

    const onTouchStart = (e: globalThis.TouchEvent) => {
      if (window.innerWidth >= 1024) return;
      if (e.touches.length !== 1) return;
      const touch = e.touches[0];
      if (!touch) return;
      const target = e.target as HTMLElement | null;

      // Read exact live position so interrupting a snap never jumps back to 0 or 1
      const currentP = g.snapping ? getCurrentRenderedProgress() : mobileOpenRef.current ? 1 : 0;
      const visuallyOpen = currentP > 0.5;

      if (visuallyOpen) {
        if (!target?.closest('aside') && g.snapping && g.pendingTargetOpen === false) {
          // User tapped outside while closing — let the close finish smoothly
          return;
        }
        clearTimers();
        g.snapping = false;
        g.active = true;
        g.dragging = false;
        g.opening = false;
      } else {
        if (!swipeEnabledRef.current || !onOpenMobileRef.current) return;
        if (
          target?.closest(
            'footer, input, textarea, select, [role="dialog"], [data-no-drawer-swipe="true"], [data-lyrics-stage="true"]',
          )
        ) {
          return;
        }
        if (isInsideHorizontalScroller(target)) return;
        clearTimers();
        g.snapping = false;
        g.active = true;
        g.dragging = false;
        g.opening = true;
      }

      g.startX = touch.clientX;
      g.startY = touch.clientY;
      g.startProgress = currentP;
      g.progress = currentP;
      g.lastX = touch.clientX;
      g.lastTime = performance.now();
      g.vx = 0;
      attachTouchMove();
    };

    const onTouchMove = (e: globalThis.TouchEvent) => {
      if (!g.active || window.innerWidth >= 1024) return;
      const touch = e.touches[0];
      if (!touch) return;

      const dx = touch.clientX - g.startX;
      const dy = Math.abs(touch.clientY - g.startY);
      const now = performance.now();
      const dt = now - g.lastTime;
      if (dt > 0) {
        const instantVx = (touch.clientX - g.lastX) / dt;
        g.vx = g.vx * 0.45 + instantVx * 0.55;
        g.lastX = touch.clientX;
        g.lastTime = now;
      }

      const nextProgress = Math.max(0, Math.min(1, g.startProgress + dx / DRAWER_WIDTH_PX));
      g.latestProgress = nextProgress;

      if (!g.dragging) {
        if (g.opening) {
          if (dx > 16 && dx > dy * 1.5) {
            g.dragging = true;
            // Apply live finger position immediately so drawer and backdrop appear together on frame 0
            applyProgress(nextProgress, 0);
          } else if (dy > 9 || dx < -8) {
            g.active = false;
            detachTouchMove();
            return;
          } else {
            return;
          }
        } else {
          if (dx < -14 && Math.abs(dx) > dy * 1.4) {
            g.dragging = true;
            applyProgress(nextProgress, 0);
          } else if (dy > 11 || dx > 10) {
            g.active = false;
            detachTouchMove();
            return;
          } else {
            return;
          }
        }
      }

      if (e.cancelable) e.preventDefault();

      if (g.raf === null) {
        g.raf = window.requestAnimationFrame(() => {
          g.raf = null;
          if (g.dragging) {
            applyProgress(g.latestProgress, 0);
          }
        });
      }
    };

    const finish = (cancelled: boolean) => {
      if (!g.active) return;
      const wasDragging = g.dragging;
      const wasOpening = g.opening;
      g.active = false;
      g.dragging = false;
      detachTouchMove();
      if (g.raf !== null) {
        window.cancelAnimationFrame(g.raf);
        g.raf = null;
      }
      if (!wasDragging) return;

      const shouldOpen = cancelled
        ? !wasOpening
        : wasOpening
          ? g.progress > 0.32 || (g.vx > 0.28 && g.progress > 0.08)
          : !(g.progress < 0.72 || (g.vx < -0.28 && g.progress < 0.94));

      if (!cancelled && shouldOpen !== mobileOpenRef.current) {
        triggerHaptic(shouldOpen ? 10 : 7);
      }

      const remaining = Math.abs((shouldOpen ? 1 : 0) - g.progress);
      const animMs = Math.max(120, Math.round(110 + remaining * 120));
      g.snapping = true;
      g.pendingTargetOpen = shouldOpen;
      applyProgress(shouldOpen ? 1 : 0, animMs);

      g.snapTimer = window.setTimeout(() => {
        g.snapTimer = null;
        g.snapping = false;
        const alreadyMatches = shouldOpen === mobileOpenRef.current;
        if (shouldOpen && !mobileOpenRef.current) {
          onOpenMobileRef.current?.();
        } else if (!shouldOpen && mobileOpenRef.current) {
          onCloseMobileRef.current();
        }
        if (alreadyMatches) {
          g.pendingTargetOpen = null;
          resetInline();
        }
      }, animMs + 16);
    };

    const onTouchEnd = () => finish(false);
    const onTouchCancel = () => finish(true);

    window.addEventListener('touchstart', onTouchStart, { passive: true });
    window.addEventListener('touchend', onTouchEnd, { passive: true });
    window.addEventListener('touchcancel', onTouchCancel, { passive: true });

    return () => {
      clearTimers();
      g.snapping = false;
      g.pendingTargetOpen = null;
      aside.style.transform = '';
      aside.style.transition = '';
      if (backdrop) {
        backdrop.style.opacity = '';
        backdrop.style.transition = '';
        backdrop.style.visibility = '';
        backdrop.style.pointerEvents = '';
      }
      window.removeEventListener('touchstart', onTouchStart);
      window.removeEventListener('touchmove', onTouchMove);
      window.removeEventListener('touchend', onTouchEnd);
      window.removeEventListener('touchcancel', onTouchCancel);
    };
  }, []);

  const handleSelect = (view: NavView) => {
    onSelectView(view);
    onCloseMobile();
  };

  const wrappedActive = isWrappedSeasonActive(new Date(), isAdmin);
  const wrappedYear = getActiveWrappedYear();

  const navItems: Array<{
    key: NavView['type'];
    label: string;
    icon: typeof Home;
    badge?: string | number;
    view: NavView;
  }> = [
    { key: 'home', label: t.home, icon: Home, view: { type: 'home' } },
    { key: 'stats', label: t.stats, icon: BarChart2, view: { type: 'stats' } },
    ...(wrappedActive
      ? [
          {
            key: 'wrapped' as const,
            label: `Wrapped ${wrappedYear}`,
            icon: Sparkles,
            view: { type: 'wrapped' as const },
          },
        ]
      : []),
    { key: 'explore', label: t.explore, icon: Compass, view: { type: 'explore' } },
    {
      key: 'together',
      label: t.together,
      icon: Users,
      ...(togetherPendingCount > 0 ? { badge: togetherPendingCount } : {}),
      view: { type: 'together' },
    },
    { key: 'library', label: t.library, icon: Disc3, badge: totalCount, view: { type: 'library' } },
    { key: 'favorites', label: t.favorites, icon: Heart, badge: favoriteCount, view: { type: 'favorites' } },
  ];

  const isSettingsActive = activeView.type === 'settings';

  const settingsButton = (
    <button
      type="button"
      onClick={() => handleSelect({ type: 'settings' })}
      title={t.settingsTitle}
      aria-label={t.settings}
      aria-current={isSettingsActive ? 'page' : undefined}
      className={`w-full flex items-center rounded-xl text-xs font-medium transition-colors whitespace-nowrap ${
        expandedDesktop || mobileOpen
          ? 'justify-between px-3 py-2.5'
          : 'lg:h-10 lg:w-10 lg:mx-auto lg:justify-center'
      } ${
        isSettingsActive
          ? 'bg-[#21153D] text-[#F5F3FF] border border-[#432D75]'
          : 'text-[#B6A9D6] hover:text-[#F5F3FF] hover:bg-[#160F28] border border-transparent'
      }`}
    >
      <span className="flex items-center gap-2.5">
        <Settings className="h-[18px] w-[18px] text-[#C084FC] shrink-0" aria-hidden="true" />
        <span className={expandedDesktop ? 'inline' : 'lg:hidden'}>{t.settings}</span>
      </span>
    </button>
  );

  return (
    <>
      <div
        ref={backdropRef}
        className={`fixed inset-0 z-40 bg-black/70 lg:hidden transition-[opacity,visibility] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] will-change-[opacity] ${
          mobileOpen ? 'opacity-100 visible pointer-events-auto' : 'opacity-0 invisible pointer-events-none'
        }`}
        onClick={onCloseMobile}
        aria-hidden="true"
      />
      <aside
        ref={asideRef}
        className={`glass-chrome fixed inset-y-0 left-0 z-50 w-64 shrink-0 bg-[#0A0713] border-r border-[#241A3D] flex flex-col transition-transform duration-200 will-change-transform lg:static lg:translate-x-0 lg:transition-[width] ${
          mobileOpen ? 'translate-x-0' : '-translate-x-full'
        } ${expandedDesktop ? 'lg:w-60' : 'lg:w-[68px]'}`}
        aria-label={t.mainNavLabel}
      >
        <div
          className={`flex-1 min-h-0 px-3 pt-[calc(0.5rem+var(--safe-top))] pb-3 flex flex-col gap-4 overflow-y-auto lg:pt-3 lg:pb-4 ${
            expandedDesktop ? 'lg:p-4' : ''
          }`}
        >
          {/* Mobile Header inside drawer */}
          <div className="flex items-center justify-between px-1 lg:hidden">
            <button
              type="button"
              onClick={() => handleSelect({ type: 'about' })}
              aria-label="Sobre nosotros — Información de MeloDix"
              className="flex items-center gap-2.5 rounded-lg py-1 pr-2 hover:bg-[#19112E] transition-colors"
            >
              <img
                src="/assets/aistudio/Imagen_de_ChatGPT_18_dic_2026__09_29_52_e61e2569.png"
                alt="Logo de MeloDix"
                className="h-8 w-8 rounded-lg object-cover shrink-0 border border-[#3B2F63]"
              />
              <span className="font-display text-base font-bold tracking-tight text-[#F5F3FF]">
                MeloDix
              </span>
            </button>
            <button
              type="button"
              onClick={onCloseMobile}
              aria-label={t.closeMobile}
              className="p-1.5 rounded-md text-[#A79EC4] hover:text-[#F5F3FF] hover:bg-[#1D1433]"
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          <nav className="flex flex-col gap-1.5" aria-label={t.libraryNavLabel}>
            {navItems.map((item) => {
              const Icon = item.icon;
              const isActive = activeView.type === item.key;
              return (
                <button
                  key={item.key}
                  type="button"
                  title={item.label}
                  aria-label={item.label}
                  aria-current={isActive ? 'page' : undefined}
                  onClick={() => handleSelect(item.view)}
                  onPointerEnter={onPrefetchView ? () => onPrefetchView(item.key) : undefined}
                  onFocus={onPrefetchView ? () => onPrefetchView(item.key) : undefined}
                  className={`flex items-center rounded-xl transition-colors whitespace-nowrap ${
                    expandedDesktop || mobileOpen
                      ? 'w-full justify-between px-3 py-2.5 text-sm font-medium'
                      : 'lg:h-11 lg:w-11 lg:mx-auto lg:justify-center'
                  } ${
                    isActive
                      ? 'bg-[#21153D] text-[#F5F3FF] border border-[#432D75]'
                      : 'text-[#9687BC] hover:text-[#F5F3FF] hover:bg-[#160F28] border border-transparent'
                  }`}
                >
                  <span className="flex items-center gap-3">
                    <Icon className="h-[18px] w-[18px] shrink-0" aria-hidden="true" />
                    <span className={expandedDesktop ? 'inline' : 'lg:hidden'}>{item.label}</span>
                  </span>
                  {item.badge !== undefined && (
                    <span
                      className={`font-mono text-xs tabular-nums text-[#8B7FA8] ${
                        expandedDesktop ? 'inline' : 'hidden'
                      }`}
                    >
                      {item.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>

          {/* Playlists list */}
          <div className="pt-3 border-t border-[#241A3D] flex flex-col gap-1.5">
            <div
              className={`flex items-center px-1 ${
                expandedDesktop || mobileOpen ? 'justify-between' : 'lg:justify-center'
              }`}
            >
              <h2
                className={`text-xs font-semibold text-[#9687BC] ${
                  expandedDesktop ? 'block' : 'hidden lg:hidden'
                } ${mobileOpen ? '!block' : ''}`}
              >
                {t.playlists}
              </h2>
              <button
                type="button"
                onClick={onOpenNewPlaylist}
                title={t.newPlaylist}
                aria-label={t.newPlaylist}
                className="p-2 rounded-lg text-[#9687BC] hover:text-[#C084FC] hover:bg-[#1A1130] transition-colors"
              >
                <Plus className="h-4 w-4" />
              </button>
            </div>

            <div className="flex flex-col gap-1">
              {playlists.map((pl) => {
                const isActive =
                  activeView.type === 'playlist' && activeView.playlistId === pl.id;
                return (
                  <div key={pl.id} className="group flex items-center gap-1">
                    <button
                      type="button"
                      title={pl.name}
                      aria-label={pl.name}
                      onClick={() => handleSelect({ type: 'playlist', playlistId: pl.id })}
                      className={`flex-1 min-w-0 flex items-center rounded-lg text-sm transition-colors ${
                        expandedDesktop || mobileOpen
                          ? 'justify-between px-3 py-2'
                          : 'lg:h-10 lg:w-10 lg:mx-auto lg:justify-center'
                      } ${
                        isActive
                          ? 'bg-[#21153D] text-[#F5F3FF] font-medium border border-[#432D75]'
                          : 'text-[#9687BC] hover:text-[#F5F3FF] hover:bg-[#160F28] border border-transparent'
                      }`}
                    >
                      <span className="flex items-center gap-2.5 min-w-0">
                        <ListMusic className="h-4 w-4 shrink-0" aria-hidden="true" />
                        <span className={`truncate ${expandedDesktop ? 'inline' : 'lg:hidden'}`}>
                          {pl.name}
                        </span>
                      </span>
                      <span
                        className={`font-mono text-xs tabular-nums text-[#8B7FA8] ml-2 shrink-0 ${
                          expandedDesktop ? 'inline' : 'hidden'
                        }`}
                      >
                        {pl.trackIds.length}
                      </span>
                    </button>
                    {(expandedDesktop || mobileOpen) && (
                      <div className="flex items-center gap-0.5 shrink-0">
                        {onEditPlaylist && (
                          <button
                            type="button"
                            onClick={() => onEditPlaylist(pl.id)}
                            aria-label={`Editar ${pl.name}`}
                            className="opacity-0 group-hover:opacity-100 focus-visible:opacity-100 p-1.5 rounded-md text-[#8B7FA8] hover:text-[#C084FC] transition-opacity"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => onDeletePlaylist(pl.id)}
                          aria-label={t.deletePlaylist(pl.name)}
                          className="opacity-0 group-hover:opacity-100 focus-visible:opacity-100 p-1.5 rounded-md text-[#8B7FA8] hover:text-[#F87171] transition-opacity"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* TV Mode + Settings pinned at the bottom on both mobile (above nav buttons) and desktop */}
        <div
          className={`shrink-0 border-t border-[#241A3D] px-3 pt-3 pb-[calc(1.5rem+var(--safe-bottom))] lg:pb-3 flex flex-col gap-1.5 ${
            expandedDesktop ? 'lg:p-4' : 'lg:p-3'
          }`}
        >
          {isAdmin && (
            <button
              type="button"
              onClick={() => handleSelect({ type: 'tv' })}
              title={language === 'en' ? 'TV Mode (Admin)' : 'Modo TV (Admin)'}
              aria-label={language === 'en' ? 'TV Mode' : 'Modo TV'}
              aria-current={activeView.type === 'tv' ? 'page' : undefined}
              className={`w-full flex items-center rounded-xl text-xs font-medium transition-colors whitespace-nowrap ${
                expandedDesktop || mobileOpen
                  ? 'justify-between px-3 py-2.5'
                  : 'lg:h-10 lg:w-10 lg:mx-auto lg:justify-center'
              } ${
                activeView.type === 'tv'
                  ? 'bg-[#21153D] text-[#F5F3FF] border border-[#432D75]'
                  : 'text-[#B6A9D6] hover:text-[#F5F3FF] hover:bg-[#160F28] border border-transparent'
              }`}
            >
              <span className="flex items-center gap-2.5">
                <Tv className="h-[18px] w-[18px] text-[#C084FC] shrink-0" aria-hidden="true" />
                <span className={expandedDesktop ? 'inline' : 'lg:hidden'}>
                  {language === 'en' ? 'TV Mode' : 'Modo TV'}
                </span>
              </span>
            </button>
          )}
          {settingsButton}
        </div>
      </aside>
    </>
  );
});
