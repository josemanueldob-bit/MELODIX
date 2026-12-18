/*
 * SPDX-License-Identifier: GPL-3.0-or-later
 * Copyright (C) 2026 Colaboradores de MeloDix
 */

import { memo } from 'react';
import {
  BarChart2,
  Compass,
  Disc3,
  Heart,
  Home,
  ListMusic,
  Plus,
  Settings,
  Sparkles,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import type { AppLanguage, NavView, Playlist } from '../types/music';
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
  onDeletePlaylist: (playlistId: string) => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
  language?: AppLanguage;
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
  onDeletePlaylist,
  mobileOpen,
  onCloseMobile,
  language = 'es',
}: SidebarProps) {
  const t = getTranslations(language).sidebar;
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
      {mobileOpen && (
        <div
          className="fixed inset-0 z-40 bg-black/70 lg:hidden"
          onClick={onCloseMobile}
          aria-hidden="true"
        />
      )}
      <aside
        className={`glass-chrome fixed inset-y-0 left-0 z-50 shrink-0 bg-[#0A0713] border-r border-[#241A3D] flex flex-col transition-all duration-200 lg:static lg:translate-x-0 ${
          mobileOpen ? 'translate-x-0 w-64' : '-translate-x-full'
        } ${expandedDesktop ? 'lg:w-60' : 'lg:w-[68px]'}`}
        aria-label={t.mainNavLabel}
      >
        <div
          className={`px-3 pt-[calc(0.5rem+var(--safe-top))] pb-[calc(0.75rem+var(--safe-bottom))] flex flex-col gap-4 overflow-y-auto lg:flex-1 lg:min-h-0 lg:pt-3 lg:pb-4 ${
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
                      <button
                        type="button"
                        onClick={() => onDeletePlaylist(pl.id)}
                        aria-label={t.deletePlaylist(pl.name)}
                        className="opacity-0 group-hover:opacity-100 focus-visible:opacity-100 p-1.5 rounded-md text-[#8B7FA8] hover:text-[#F87171] transition-opacity shrink-0"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
          {/* Mobile: Settings positioned directly below playlists for easy reach */}
          <div className="pt-3 border-t border-[#241A3D] lg:hidden">
            {settingsButton}
          </div>
        </div>

        {/* Desktop: Settings pinned at the bottom of the sidebar */}
        <div
          className={`hidden lg:block shrink-0 border-t border-[#241A3D] ${
            expandedDesktop ? 'p-4' : 'p-3'
          }`}
        >
          {settingsButton}
        </div>
      </aside>
    </>
  );
});
