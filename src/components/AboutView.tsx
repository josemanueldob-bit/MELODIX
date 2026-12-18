/*
 * SPDX-License-Identifier: GPL-3.0-or-later
 * Copyright (C) 2026 Colaboradores de MeloDix
 */

import {
  ArrowRight,
  BarChart2,
  BookOpen,
  Cloud,
  Compass,
  Disc3,
  ExternalLink,
  Globe,
  Headphones,
  Home,
  MicVocal,
  Scale,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
} from 'lucide-react';
import type { NavView } from '../types/music';

interface AboutViewProps {
  isSignedIn: boolean;
  onNavigate: (view: NavView) => void;
  onOpenFullLicense: () => void;
  onOpenAuth: () => void;
}

const PILLARS = [
  {
    icon: Globe,
    title: 'Catálogos abiertos y streaming unificado',
    description:
      'Explora y reproduce música en streaming de catálogos abiertos, Audio HD y Audius junto con tus archivos locales (MP3, FLAC, WAV, OGG) desde una sola interfaz.',
  },
  {
    icon: SlidersHorizontal,
    title: 'Motor de audio Web Audio de 5 bandas',
    description:
      'Ecualizador integrado con presets personalizables, control de velocidad de reproducción y analizador de espectro en tiempo real.',
  },
  {
    icon: MicVocal,
    title: 'Letras sincronizadas y escena inmersiva',
    description:
      'Carga automática de letras sincronizadas mediante LRCLIB con paleta cromática extraída de la portada del álbum en reproducción.',
  },
  {
    icon: Cloud,
    title: 'Privacidad local o nube con Firestore',
    description:
      'Tus favoritos, listas, estadísticas y ajustes funcionan offline en tu navegador y, si inicias sesión, se sincronizan entre dispositivos con Firebase.',
  },
];

const FREEDOMS = [
  {
    number: '01',
    title: 'Libertad de uso',
    detail: 'Ejecuta MeloDix sin anuncios, suscripciones ni restricciones comerciales o educativas.',
  },
  {
    number: '02',
    title: 'Código auditable',
    detail: 'Inspecciona el reproductor, el proxy de audio y las reglas de seguridad en código abierto.',
  },
  {
    number: '03',
    title: 'Libre distribución',
    detail: 'Comparte copias exactas de la aplicación o instálala directamente como PWA en tu equipo.',
  },
  {
    number: '04',
    title: 'Copyleft recíproco',
    detail: 'Toda mejora publicada sobre MeloDix conserva las mismas libertades bajo GNU GPL-3.0.',
  },
];

export function AboutView({
  isSignedIn,
  onNavigate,
  onOpenFullLicense,
  onOpenAuth,
}: AboutViewProps) {
  return (
    <section aria-label="Sobre nosotros — Proyecto MeloDix" className="flex flex-col gap-6 pb-8">
      {/* Hero Editorial Card */}
      <div className="relative overflow-hidden rounded-2xl border border-[#342459] bg-gradient-to-br from-[#1B1136] via-[#120B24] to-[#0B0714] p-6 sm:p-8 lg:p-10">
        <div
          className="pointer-events-none absolute -right-24 -top-24 h-72 w-72 rounded-full bg-[#9333EA]/20 blur-3xl"
          aria-hidden="true"
        />
        <div
          className="pointer-events-none absolute -bottom-28 left-1/3 h-64 w-64 rounded-full bg-[#6D28D9]/15 blur-3xl"
          aria-hidden="true"
        />

        <div className="relative z-10 flex flex-col lg:flex-row items-start lg:items-center justify-between gap-6">
          <div className="flex flex-col sm:flex-row items-start sm:items-center gap-5 max-w-3xl">
            <img
              src="/assets/aistudio/Imagen_de_ChatGPT_18_dic_2026__09_29_52_e61e2569.png"
              alt="Logotipo oficial de MeloDix"
              className="h-20 w-20 sm:h-24 sm:w-24 rounded-2xl object-cover border border-[#4B347D] bg-[#0A0713] shadow-2xl shrink-0"
            />
            <div className="flex flex-col gap-2">
              <div className="flex flex-wrap items-center gap-2 text-xs font-mono text-[#C084FC]">
                <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                <span>SOBRE NOSOTROS · PROYECTO MELODIX · GNU GPL-3.0</span>
              </div>
              <h1 className="font-display text-2xl sm:text-4xl font-bold tracking-tight text-[#F5F3FF]">
                Música libre, abierta y sin ataduras
              </h1>
              <p className="text-sm sm:text-base text-[#D3C9ED] leading-relaxed">
                <strong>MeloDix</strong> es un reproductor musical, gestor de biblioteca y estación de
                escucha web de código abierto nacido para devolver el control al oyente: streaming sin
                interrupciones, audio de alta fidelidad, letras sincronizadas y respeto total por tus datos.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => onNavigate({ type: 'home' })}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#9333EA] hover:bg-[#A855F7] text-xs font-semibold text-white transition-colors"
            >
              <Home className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Ir a Inicio</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate({ type: 'explore' })}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-[#3E2B6B] bg-[#191030] hover:bg-[#231742] text-xs font-semibold text-[#E9D5FF] transition-colors"
            >
              <Compass className="h-3.5 w-3.5 text-[#C084FC]" aria-hidden="true" />
              <span>Explorar música</span>
            </button>
          </div>
        </div>
      </div>

      {/* What MeloDix Offers Grid */}
      <div className="flex flex-col gap-3">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-lg font-bold text-[#F5F3FF]">
              Cómo funciona el proyecto
            </h2>
            <p className="text-xs text-[#9E91BF]">
              Una arquitectura modular construida con software libre y estándares web modernos
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {PILLARS.map((pillar) => {
            const Icon = pillar.icon;
            return (
              <div
                key={pillar.title}
                className="rounded-xl border border-[#281D45] bg-[#120C21] p-5 flex items-start gap-4 hover:border-[#3E2B6B] transition-colors"
              >
                <div className="h-10 w-10 rounded-xl border border-[#38275E] bg-[#1B1233] flex items-center justify-center shrink-0">
                  <Icon className="h-5 w-5 text-[#C084FC]" aria-hidden="true" />
                </div>
                <div className="flex flex-col gap-1">
                  <h3 className="font-display text-sm font-semibold text-[#F5F3FF]">
                    {pillar.title}
                  </h3>
                  <p className="text-xs text-[#B4A7D6] leading-relaxed">{pillar.description}</p>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Quick Access Row to Core Tools */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="lg:col-span-2 rounded-xl border border-[#281D45] bg-[#120C21] p-5 sm:p-6 flex flex-col justify-between gap-5">
          <div className="flex items-start justify-between gap-4">
            <div className="flex items-center gap-3">
              <div className="h-10 w-10 rounded-xl border border-[#38275E] bg-[#1B1233] flex items-center justify-center shrink-0">
                <Scale className="h-5 w-5 text-[#C084FC]" aria-hidden="true" />
              </div>
              <div>
                <h2 className="font-display text-base font-bold text-[#F5F3FF]">
                  Compromiso Open Source · GNU GPL-3.0
                </h2>
                <p className="text-xs text-[#9E91BF]">
                  Software libre copyleft mantenido junto a la comunidad
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onOpenFullLicense}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#38275E] bg-[#1A1130] hover:bg-[#241842] text-xs font-medium text-[#E9D5FF] transition-colors shrink-0"
            >
              <BookOpen className="h-3.5 w-3.5 text-[#C084FC]" aria-hidden="true" />
              <span>Leer licencia</span>
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {FREEDOMS.map((item) => (
              <div
                key={item.number}
                className="rounded-lg border border-[#241A3D] bg-[#0D0818] p-3.5 flex flex-col gap-1"
              >
                <p className="text-xs font-semibold text-[#C084FC]">
                  {item.number}. {item.title}
                </p>
                <p className="text-xs text-[#A79EC4] leading-relaxed">{item.detail}</p>
              </div>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-3 pt-1">
            <button
              type="button"
              onClick={() => onNavigate({ type: 'portal' })}
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-[#9333EA] hover:bg-[#A855F7] text-xs font-semibold text-white transition-colors"
            >
              <Globe className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Descargas (Windows y Móvil) y novedades</span>
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
            <a
              href="/descargas.html"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border border-[#49327C] bg-[#211342] hover:bg-[#2C1A57] text-xs font-medium text-[#F5F3FF] transition-colors"
            >
              <span>Abrir página web externa</span>
              <ExternalLink className="h-3 w-3 text-[#C084FC]" aria-hidden="true" />
            </a>
            <a
              href="https://github.com/josemanueldob-bit/MeloDix0.1"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border border-[#38275E] bg-[#191030] hover:bg-[#231742] text-xs font-medium text-[#F5F3FF] transition-colors"
            >
              <Globe className="h-3.5 w-3.5 text-[#C084FC]" aria-hidden="true" />
              <span>Repositorio en GitHub</span>
              <ExternalLink className="h-3 w-3 text-[#8B7FA8]" aria-hidden="true" />
            </a>
            <a
              href="https://www.gnu.org/licenses/gpl-3.0.html"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border border-[#2C204A] bg-[#140E24] hover:bg-[#1E1538] text-xs font-medium text-[#DDD6FE] transition-colors"
            >
              <ShieldCheck className="h-3.5 w-3.5 text-[#C084FC]" aria-hidden="true" />
              <span>Texto oficial GNU GPL-3.0</span>
              <ExternalLink className="h-3 w-3 text-[#8B7FA8]" aria-hidden="true" />
            </a>
          </div>
        </div>

        {/* Ecosystem & Quick Actions Card */}
        <div className="rounded-xl border border-[#281D45] bg-[#120C21] p-5 sm:p-6 flex flex-col justify-between gap-4">
          <div className="flex flex-col gap-3">
            <div className="flex items-center gap-3">
              <img
                src="/assets/aistudio/Emblema_M_met_lico_ultravioleta_b5347fda.png"
                alt="Emblema metálico MeloDix"
                className="h-10 w-10 rounded-xl object-cover border border-[#38275E] shrink-0"
              />
              <div>
                <h2 className="font-display text-base font-bold text-[#F5F3FF]">
                  Tu espacio en MeloDix
                </h2>
                <p className="text-xs text-[#9E91BF]">Accesos directos de la app</p>
              </div>
            </div>

            <p className="text-xs text-[#B4A7D6] leading-relaxed">
              Combina reproducción en streaming, archivos locales, estadísticas personales y sincronización opcional en Firestore cuando quieras guardar tu colección en la nube.
            </p>
          </div>

          <div className="flex flex-col gap-2">
            <button
              type="button"
              onClick={onOpenAuth}
              className="w-full flex items-center justify-between px-3.5 py-2.5 rounded-lg border border-[#38275E] bg-[#191030] hover:bg-[#241842] text-xs font-medium text-[#F5F3FF] transition-colors"
            >
              <span className="flex items-center gap-2">
                <Cloud className="h-3.5 w-3.5 text-[#C084FC]" aria-hidden="true" />
                <span>{isSignedIn ? 'Gestionar sincronización en la nube' : 'Conectar cuenta y Firestore'}</span>
              </span>
              <ArrowRight className="h-3.5 w-3.5 text-[#9687BC]" aria-hidden="true" />
            </button>

            <button
              type="button"
              onClick={() => onNavigate({ type: 'library' })}
              className="w-full flex items-center justify-between px-3.5 py-2.5 rounded-lg border border-[#2C204A] bg-[#140E24] hover:bg-[#1E1538] text-xs font-medium text-[#DDD6FE] transition-colors"
            >
              <span className="flex items-center gap-2">
                <Disc3 className="h-3.5 w-3.5 text-[#C084FC]" aria-hidden="true" />
                <span>Abrir mi biblioteca</span>
              </span>
              <ArrowRight className="h-3.5 w-3.5 text-[#9687BC]" aria-hidden="true" />
            </button>

            <button
              type="button"
              onClick={() => onNavigate({ type: 'stats' })}
              className="w-full flex items-center justify-between px-3.5 py-2.5 rounded-lg border border-[#2C204A] bg-[#140E24] hover:bg-[#1E1538] text-xs font-medium text-[#DDD6FE] transition-colors"
            >
              <span className="flex items-center gap-2">
                <BarChart2 className="h-3.5 w-3.5 text-[#C084FC]" aria-hidden="true" />
                <span>Ver estadísticas de escucha</span>
              </span>
              <ArrowRight className="h-3.5 w-3.5 text-[#9687BC]" aria-hidden="true" />
            </button>

            <button
              type="button"
              onClick={() => onNavigate({ type: 'equalizer' })}
              className="w-full flex items-center justify-between px-3.5 py-2.5 rounded-lg border border-[#2C204A] bg-[#140E24] hover:bg-[#1E1538] text-xs font-medium text-[#DDD6FE] transition-colors"
            >
              <span className="flex items-center gap-2">
                <Headphones className="h-3.5 w-3.5 text-[#C084FC]" aria-hidden="true" />
                <span>Ajustar ecualizador y audio</span>
              </span>
              <ArrowRight className="h-3.5 w-3.5 text-[#9687BC]" aria-hidden="true" />
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}
