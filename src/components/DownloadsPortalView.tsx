/*
 * SPDX-License-Identifier: GPL-3.0-or-later
 * Copyright (C) 2026 Colaboradores de MeloDix
 */

import { useEffect, useState } from 'react';
import {
  ArrowLeft,
  Download,
  ExternalLink,
  GitBranch,
  Globe,
  Laptop,
  MessageCircle,
  Monitor,
  Smartphone,
  Sparkles,
  Tv,
} from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';
import type { NavView } from '../types/music';
import { buildAppShareWhatsAppText, openWhatsAppShare } from '../utils/shareLinks';

interface DownloadsPortalViewProps {
  onNavigate: (view: NavView) => void;
}

interface ApkReleaseStatus {
  available: boolean;
  downloadUrl: string;
  version: string;
  sizeBytes: number | null;
  releasesPageUrl: string;
  actionsPageUrl: string;
  desktopAvailable?: boolean;
  desktopWindowsUrl?: string;
  desktopPortableUrl?: string;
  desktopLinuxUrl?: string;
}

const DEFAULT_APK_STATUS: ApkReleaseStatus = {
  available: false,
  downloadUrl: 'https://github.com/josemanueldob-bit/MELODIX/releases/latest/download/MeloDix.apk',
  version: 'v2.5.3',
  sizeBytes: null,
  releasesPageUrl: 'https://github.com/josemanueldob-bit/MELODIX/releases',
  actionsPageUrl: 'https://github.com/josemanueldob-bit/MELODIX/actions',
  desktopAvailable: false,
  desktopWindowsUrl: 'https://github.com/josemanueldob-bit/MELODIX/releases/latest/download/MeloDix-Windows-Setup.exe',
  desktopPortableUrl: 'https://github.com/josemanueldob-bit/MELODIX/releases/latest/download/MeloDix-Windows-Portable.exe',
  desktopLinuxUrl: 'https://github.com/josemanueldob-bit/MELODIX/releases/latest/download/MeloDix-Linux.AppImage',
};

const METRICS = [
  { value: '300+', label: 'Artistas verificados' },
  { value: '20', label: 'Géneros musicales' },
  { value: '5 Bandas', label: 'Ecualizador Web Audio' },
  { value: 'GPL-3.0', label: 'Licencia libre' },
];

const RELEASE_NOTES = [
  {
    version: 'v2.5.3 · Versión actual',
    date: 'Diciembre 2026',
    title: 'Reproducción continua al cambiar de pestaña',
    bullets: [
      'En escritorio ya no se cambia de YouTube a audio directo al cambiar de pestaña, evitando que la canción vuelva a empezar desde 0:00.',
      'En traspasos a audio directo (móvil/segundo plano o mejora en primer plano) se conserva el segundo exacto con pendingSeekTarget, espera a loadedmetadata antes de reproducir y usa startSec en SoundCloud.',
      'loadTrack() solo reinicia a 0:00 cuando la pista termina de verdad (ended).',
    ],
  },
  {
    version: 'v2.5.2',
    date: 'Diciembre 2026',
    title: 'Repetir canción corregido y carga más rápida en móvil',
    bullets: [
      'Corregido el modo Repetir canción y bucles de 1 tema: ahora reinician siempre desde 0:00 en ExoPlayer nativo, YouTube, stream remoto, local y synth (incluso si cambias de vista).',
      'Carga más rápida en el APK de Android reduciendo las peticiones simultáneas de InnerTube (top 3 clientes más rápidos con fallback y sin lanzar IDs alternativos en paralelo).',
      'Espera breve para el primer visitorData en arranque en frío y timeouts ajustados para redes 4G/5G (2200 ms normal / 2800–3000 ms señal débil).',
      'Prefetch del stream directo de respaldo en web móvil adelantado de 1500 ms a 700 ms.',
    ],
  },
  {
    version: 'v2.5.1',
    date: 'Diciembre 2026',
    title: 'Arranque casi instantáneo y filtros estrictos contra remixes',
    bullets: [
      'Preresolución en lote de ytVideoId oficiales (prefer: yt) al abrir artistas, álbumes y cola (12/12 temas de Quevedo en 861 ms en frío y 14 ms en caché).',
      'Respuesta inmediata desde YouTube Music eliminando la espera extra de 60 ms y dando prioridad a fuentes oficiales sobre SoundCloud.',
      'Precalentamiento del reproductor web reducido de 1800 ms a 300 ms y cola en primer plano mucho más ligera.',
      'Bloqueo estricto de remixes, mashups y subidas DJ no oficiales en SoundCloud (corregidos Jukiar, Clarent - LOVE, TUCHAT y LA GRACIOSA) con caché local v4.',
      'Corrección del parámetro collab en descargas offline.',
    ],
  },
  {
    version: 'v2.5.0',
    date: 'Diciembre 2026',
    title: 'Descargas en paralelo, resolución por lotes y streaming SoundCloud mucho más rápido',
    bullets: [
      'Resolución por lotes en servidor (POST /api/music/resolve-batch) y descargas offline de 3 pistas en paralelo con progreso real agregado (media de 97 ms/canción frente a 374 ms antes).',
      'Precarga paralela de 6 segmentos HLS en SoundCloud manteniendo seek instantáneo (HTTP 206).',
      'Limpieza inteligente de títulos de catálogo (remasterizaciones, directos, Ao Vivo, A COLORS SHOW y créditos) sin perder precisión frente a variantes no pedidas.',
      'Catálogo español completo (68 artistas y 14.072 canciones únicas), portadas de respaldo en Wrapped corregidas y aviso claro ante límites de traducción.',
      'Publicación de escritorio en GitHub Releases más fiable: subida secuencial con timeout de 180 s y hasta 3 reintentos por archivo.',
    ],
  },
  {
    version: 'v2.4.3',
    date: 'Diciembre 2026',
    title: 'Agenda compartida de IDs, progreso sincronizado y APK mucho más rápido',
    bullets: [
      'Nueva agenda compartida de identificadores permanentes (YouTube, SoundCloud, JioSaavn y Audius, sin archivos de audio ni enlaces caducables) para saltarse la búsqueda entre dispositivos y usuarios.',
      'SoundCloud restaurado en el APK de Android al corregir la obtención del identificador de cliente.',
      'La notificación de Android ya no avanza en falso mientras la canción carga o se atasca: muestra estado real de carga y la barra de la app se mantiene siempre sincronizada con ExoPlayer.',
      'Vigilante nativo de 6 segundos que reintenta sin caché local si el audio queda congelado en 0:00 y cambia automáticamente de fuente si sigue sin avanzar.',
      'Arranque mucho más rápido dentro del APK: tope global de 950 ms, los 5 clientes de YouTube en paralelo y salto directo de búsqueda cuando ya se conoce el ID (de 420 ms a 4 ms en servidor y de 450 ms a 90 ms en APK).',
    ],
  },
  {
    version: 'v2.4.2',
    date: 'Diciembre 2026',
    title: 'Arranque por debajo de 1 segundo y caché más fiable',
    bullets: [
      'Tope estricto de 850 ms en el servidor con carrera paralela entre JioSaavn, YouTube Music, SoundCloud y Audius; en 500 canciones probadas, 0 superaron 1 segundo (media 305,6 ms en frío y 3,1 ms en caché).',
      'Desbloqueo síncrono del audio móvil en el toque inicial, tope de 900 ms en audio directo antes del fallback y tiempos de recuperación de YouTube más cortos.',
      'Corrección de la caché negativa ante timeouts, timeout por segmento de SoundCloud reducido a 3 s y enriquecimiento de caché en segundo plano para próximas reproducciones.',
    ],
  },
  {
    version: 'v2.4.1',
    date: 'Diciembre 2026',
    title: 'Audio móvil y Safari/iOS corregidos, rangos exactos y estaciones más vivas',
    bullets: [
      'Corrección del silencio en móvil y al cambiar de canción en segundo plano: reproductor único desbloqueado en navegadores móviles y sincronización continua de silencio y velocidad al reanudar o reconectar.',
      'Compatibilidad completa con HEAD y Range: bytes=0-1 en iOS/Safari, caché de inicio protegida frente a sondas de 2 bytes y recuperación ante cortes para evitar finales falsos a los 10 segundos.',
      'Ajuste automático de calidad y bajada de bitrate (320 → 160 → 96 kbps) sobre rutas del proxy de audio, más limpieza de enlaces firmados no reproducibles en la precarga web.',
      'Ambientes estacionales actualizados: más copos en movimiento en Invierno y palmeras mecidas por el viento en Verano.',
    ],
  },
  {
    version: 'v2.4.0',
    date: 'Diciembre 2026',
    title: 'Segundo plano más fiable, seek instantáneo en SoundCloud, catálogo español y seguridad reforzada',
    bullets: [
      'Paso proactivo y sin cortes de YouTube a audio directo antes de apagar la pantalla o cambiar de pestaña, con pre-calentamiento paralelo en servidor y corrección de disponibilidad en SoundCloud.',
      'Adelantar y retroceder por segmento en SoundCloud desde el primer segundo, cachés negativas temporales y blindaje global del servidor.',
      'Catálogo español completo (68 artistas, 4.636 lanzamientos y 14.090 canciones únicas) y limpieza de capturas sin uso.',
      'Seguridad reforzada: sincronización de catálogos protegida, proxy de portadas endurecido, verificación criptográfica en vinculación TV, cabeceras estándar y reglas de base de datos más estrictas.',
    ],
  },
  {
    version: 'v2.3.3',
    date: 'Diciembre 2026',
    title: 'Arranque mucho más rápido en móvil, AutoEQ automático + OPPO Enco Buds Pro y barra más limpia',
    bullets: [
      'Arranque más rápido en móvil y Android APK: carrera paralela entre clientes de YouTube, IDs alternativos, JioSaavn y SoundCloud, prioridad a audio progresivo frente a HLS (ventana de 350 ms), precalentamiento en segundo plano, reutilización HTTP y buffer inicial de 350 ms en ExoPlayer.',
      'Pre-resolución ligera de enlaces en las primeras canciones visibles de Inicio y listas (sin gastar datos fuera de Wi-Fi) y caducidad más precisa de URLs firmadas de YouTube (4,5 h).',
      'Detección automática de auriculares Bluetooth/USB/cable para AutoEQ en Android (sin permisos extra) y navegadores compatibles, junto al nuevo perfil OPPO Enco Buds Pro.',
      'Barra de reproducción más limpia en escritorio: Letras, Ecualizador, Volumen y menú «⋯» con fuente/calidad, radio similar, temporizador y «No me interesa».',
    ],
  },
  {
    version: 'v2.3.2',
    date: 'Diciembre 2026',
    title: 'DSP nativo en Android, regreso de MeloDix Retro, selector de fuente y SoundCloud con Web Audio',
    bullets: [
      'Bass Boost, Claridad vocal, Balance L/R, Modo Mono y Crossfeed suave (filtro paso bajo 700 Hz) ahora funcionan también de forma nativa en el motor ExoPlayer de Android APK.',
      'Regresa el widget MeloDix Retro («la máquina») como 4.º widget nativo en Android junto a Studio, Vinilo y Onda.',
      'SoundCloud (/api/music/sc-stream) y streams propios pasan por el motor Web Audio real en web y PC, priorizando AAC 160 en Wi-Fi y mostrando la etiqueta real de calidad.',
      'Perfiles de audio por dispositivo (Auriculares, Coche, Altavoz, Noche + perfiles propios), coincidencia exacta reforzada en SoundCloud/Audius (22–25 s) y salto de silencios inicial/final.',
    ],
  },
  {
    version: 'v2.3.1',
    date: 'Diciembre 2026',
    title: 'Clientes de YouTube sin HTTP 400, copias alternativas y HLS seguro en Android',
    bullets: [
      'Eliminados los clientes de YouTube caducados (HTTP 400) y actualizados a ANDROID_VR 1.61.48, IOS 20.10.4, ANDROID 20.10.38 y respaldo MWEB.',
      'Prueba automática de IDs alternativos verificados (altYtVideoIds) y búsqueda multi-proveedor en pistas que solo están en YouTube, como «Quiero más».',
      'Ruta /api/music/yt-stream añadida en el servidor web y User-Agent nativo de ExoPlayer alineado a 1.61.48.',
      'Exclusión automática de listas dinámicas .m3u8 en SimpleCache para evitar cortes por manifiestos caducados en segundo plano.',
      'Validación simétrica de variantes (en vivo/live, acústico/acoustic, remix) para no mezclar ni degradar versiones.',
    ],
  },
  {
    version: 'v2.3.0',
    date: 'Diciembre 2026',
    title: 'Audio blindado en segundo plano, calidad Pro y coincidencia exacta de canciones',
    bullets: [
      'Reconexión nativa de red (NetworkCallback), caché en disco SimpleCache (100 MB) y salto de caché en reintentos avanzados para evitar cortes y silencios al bloquear el móvil.',
      'Prioridad Opus (~160 kbps) y calidad adaptativa (96–320 kbps) en YouTube Music, con cambio automático a AAC si el primer formato falla.',
      'Ecualizador de 10 bandas, normalización real por canción (loudnessDb), perfiles de dinámica (Suave / Normal / Potente) y preamp anti-distorsión nativos en Android.',
      'Atenuación negativa directa en ExoPlayer para evitar silenciados en móviles Xiaomi/MIUI/HyperOS.',
      'Coincidencia exacta de canciones: eliminados los respaldos al primer resultado y bloqueadas variantes no deseadas (slowed, reverb, karaoke, cover, instrumental, live, remix).',
    ],
  },
  {
    version: 'v2.2.2',
    date: 'Diciembre 2026',
    title: 'Cambio instantáneo (gapless) entre canciones en segundo plano',
    bullets: [
      'Doble reproductor <audio> en web y escritorio: la siguiente pista se precarga lista para sonar sin esperar al cambio de fuente ni a la decodificación.',
      'Cola nativa precargada en ExoPlayer (Android APK): encola automáticamente la siguiente canción antes de que termine la actual para transiciones prácticamente sin corte.',
      'Limpia la precarga en espera automáticamente al activar «Repetir una» o con el ahorro de datos activo.',
    ],
  },
  {
    version: 'v2.2.1',
    date: 'Diciembre 2026',
    title: 'Actualizador integrado en Android con barra de progreso y mejoras de audio en segundo plano',
    bullets: [
      'Actualizador nativo dentro del APK de Android: descarga la nueva versión con barra de progreso y abre automáticamente el instalador del sistema sin pasar por el navegador.',
      'Resolución paralela más rápida en segundo plano (JioSaavn, SoundCloud y Audius en paralelo) para reducir cortes y saltos al bloquear la pantalla.',
      'Migración del respaldo de audio JioSaavn a servidor activo y reintentos inteligentes al recuperar conexión.',
      'Pequeño ajuste en los gestos del reproductor móvil para evitar arrastres accidentales al pulsar botones y cerrar bien las animaciones al salir de la app.',
    ],
  },
  {
    version: 'v2.2.0',
    date: 'Diciembre 2026',
    title: 'Precarga inteligente en segundo plano, salto automático sin silencios y favoritas en caché Wi-Fi',
    bullets: [
      'Precarga inteligente de las próximas 3 canciones de la cola (con audio listo en Wi-Fi) para evitar esperas y cortes al bloquear el móvil.',
      'Cambio automático a audio directo al salir de la app y salto inmediato a la siguiente canción si una pista no tiene respaldo disponible.',
      'Nueva opción para guardar automáticamente tus canciones favoritas en caché al estar en Wi-Fi (sin gastar datos móviles).',
      'Deslizamiento y apertura del reproductor móvil aún más ligeros y suaves.',
    ],
  },
  {
    version: 'v2.1.0',
    date: 'Diciembre 2026',
    title: 'APK de móvil corregido, reproductor móvil ultra fluido, memoria de scroll e indicador de carga',
    bullets: [
      'Descarga corregida en móvil: el servidor y el portal entregan siempre MeloDix.apk (~12 MB) en móvil y separan MeloDix-TV.apk para Smart TV.',
      'Movimiento 1:1 más fluido y natural al abrir, bajar o arrastrar el reproductor en móvil.',
      'Al salir de un álbum de vuelta al perfil del artista o usar atrás/adelante, vuelves exactamente al punto donde estabas.',
      'Transiciones más finas al cambiar de vista y brillo animado en la barra de progreso mientras una canción está cargando.',
    ],
  },
  {
    version: 'v2.0.0',
    date: 'Diciembre 2026',
    title: 'Tarjetas para compartir, gestos en mini-reproductor, temporizador de apagado y arranque ultrarrápido',
    bullets: [
      'Nuevas tarjetas para compartir en Historia (9:16) y Post (4:5): comparte en un toque tu resumen Wrapped, tu artista #1 o cualquier canción desde Reproduciendo (WhatsApp, Instagram o descarga en PNG).',
      'Gestos en el mini-reproductor móvil: desliza hacia izquierda o derecha para cambiar de canción con vibración suave, o hacia arriba para abrir el reproductor completo.',
      'Temporizador de apagado global en móvil y ordenador (5–60 min o al terminar la canción actual) con bajada suave de volumen de 12 segundos antes de pausar, junto al crossfade y normalización de volumen.',
      'Arranque más rápido y menos consumo: carga diferida de Explorar y los nuevos modales, transiciones más ligeras en letras e inicio y limpieza automática de cachés antiguas al actualizar.',
    ],
  },
  {
    version: 'v1.9.9',
    date: 'Diciembre 2026',
    title: 'Actualizador automático mejorado y gestos del reproductor móvil ultra fluidos',
    bullets: [
      'Nuevo actualizador integrado en Windows: descarga la nueva versión dentro de la propia app con barra de progreso, abre el instalador y cierra MeloDix automáticamente para completar la actualización.',
      'Mejoras en el aviso de actualización para web y móvil: comprueba primero si la nueva versión web está lista en lugar de repetir descargas, muestra el tamaño real de cada plataforma y guía paso a paso en Android.',
      'Notas de actualización más limpias en el aviso emergente (sin la lista repetida de nombres de archivo).',
      'Gestos de deslizar arriba y abajo en el reproductor móvil mucho más suaves y sin quedarse pillados a mitad de pantalla.',
    ],
  },
  {
    version: 'v1.9.8',
    date: 'Diciembre 2026',
    title: 'Wrapped con música en todas las pestañas, sin parpadeos y reproductor más fluido',
    bullets: [
      'Wrapped renovado: ahora suena música real en todas las pestañas en móvil, con control flotante de reproducción, botón de sonido y vinilo/ecualizador sincronizados.',
      'Adiós al parpadeo en Wrapped: animaciones optimizadas en GPU, barra de progreso sin redibujos continuos y carga anticipada de portadas.',
      'Reproducción en segundo plano en móvil más estable: evita cortes y salta automáticamente a la siguiente canción.',
      'Cierre y apertura del reproductor móvil más fluidos y naturales al deslizar.',
      'Modo TV más limpio (retirado el mando remoto por QR) y corrección del despliegue en GitHub Pages.',
    ],
  },
  {
    version: 'v1.9.7',
    date: 'Diciembre 2026',
    title: 'Modo TV bloqueado en Smart TV, mando mejorado y más fluidez',
    bullets: [
      'En Smart TV, el Modo TV queda bloqueado para que no se pueda salir accidentalmente (sin botones «Salir TV» ni «Todos los ajustes», ni salida con Escape/Atrás desde Inicio).',
      'Mucho más fluido en TVs con pocos recursos: reloj de reproducción separado de la interfaz, portadas con carga diferida, transiciones por GPU y opción para desactivar videoclips de fondo.',
      'Mejor soporte de mando en Samsung Tizen, LG webOS y Android TV: Play/Pause, Siguiente/Anterior, ±10 s y Silenciar con aviso visual en pantalla, además de memoria de foco y trampa de foco en Ajustes.',
      'Protección anti-apagado de pantalla mientras suena música, desplazamiento sutil en reposo para evitar quemados OLED, márgenes de seguridad overscan y búsquedas recientes guardadas.',
    ],
  },
  {
    version: 'v1.9.6',
    date: 'Diciembre 2026',
    title: 'Nuevo Modo TV y APK para Android TV / Google TV',
    bullets: [
      'Interfaz de 10 pies pensada para el salón con navegación D-Pad, teclado en pantalla y escenario Reproduciendo con letras karaoke.',
      'Flujo automático para generar el APK específico de Android TV / Google TV con soporte Leanback y banner oficial.',
    ],
  },
  {
    version: 'v1.9.5',
    date: 'Diciembre 2026',
    title: 'Playlists más cómodas, nuevos ajustes móviles y reproductor mucho más fluido',
    bullets: [
      'Mantén pulsada una canción dentro de una playlist para arrastrarla y cambiarla de orden, con vibración suave y guardado automático.',
      'En tu biblioteca del móvil, mantén pulsada la portada de una playlist (o de Mis favoritos) para descargarla entera y escucharla sin conexión, con barra de progreso y marca verde al terminar.',
      'Nuevos botones de Reproducir, Reproducir aleatoria y Descargar offline dentro de cada playlist y en Mis favoritos.',
      'Nuevos Ajustes en móvil organizados por secciones, con tarjeta de perfil, barra real de almacenamiento, botón de Borrar caché y menús inferiores adaptados a cada tema.',
      'Corregidos los paneles de Ajustes y Biblioteca que se veían transparentes en el tema Cristal.',
      'Adelantar, atrasar o pausar la canción ya no hace saltos ni parpadeos en la barra de progreso ni en la letra.',
      'Deslizar hacia arriba para abrir el reproductor en móvil ahora es más fluido y sin parpadeos ni flashes al arrancar el fondo animado.',
      'Inicio más limpio: se quitaron la barra de géneros, el texto «Streaming completo en vivo» y la barra de ánimos y variedad.',
    ],
  },
  {
    version: 'v1.9.4',
    date: 'Diciembre 2026',
    title: 'Más fluida en móvil, menos batería y arranque de canciones más rápido',
    bullets: [
      'Scroll mucho más suave en móvil: se eliminaron los desenfoques de cristal repetidos en Ajustes y se aligeraron en Letras.',
      'El reloj de la canción ya no hace trabajar a toda la app cada segundo: solo se actualizan la barra de progreso, el contador, el visualizador y la letra visible.',
      'Caché ampliada de canciones y búsquedas (hasta 500 temas, enlaces guardados 12 h y búsquedas 30 min en servidor) para repetir temas al instante.',
      'Precarga optimizada: solo precarga la siguiente canción de la cola (y en Wi-Fi al abrir), ahorrando datos móviles y batería.',
      'Audio adaptativo automático: arranca en 160 kbps cuando vas con datos móviles o poca señal para empezar antes, y mantiene 320 kbps en Wi-Fi.',
    ],
  },
  {
    version: 'v1.9.3',
    date: 'Diciembre 2026',
    title: 'Descubrimiento inteligente, Top 100 por país y audio más estable',
    bullets: [
      'Nueva fila «Descubrir nuevo» separada de «Volver a escuchar» para encontrar canciones que aún no conoces sin que tus favoritas las tapen.',
      'Radio infinita real desde cualquier canción o desde el reproductor, con relleno automático cuando quedan pocos temas en la cola.',
      'Aprende de tus gustos: si saltas un tema en menos de 15 segundos sale menos, y el botón «No me interesa» evita que vuelva a aparecer (con opción Deshacer).',
      'Mixes diarios que cambian según la hora del día y tu estado de ánimo, además de selector de variedad en la cola (Mis favoritos, Equilibrado o Descubrir).',
      'Avisos en Inicio con los últimos lanzamientos de los artistas que sigues y nueva sección Top 100 por país con 15 países, buscador y reproducción completa.',
      'Audio más estable: retoma en el mismo segundo al cambiar entre Wi-Fi y datos, guarda hasta 6 canciones (45 MB) en memoria temporal anti-cortes y salta antes a una fuente alternativa si una tarda.',
      'Calidad adaptativa (320 kbps en Wi-Fi / 160 kbps en datos) configurable en Ajustes → Audio, todo guardado en tu dispositivo sin gastar más datos en la nube.',
    ],
  },
  {
    version: 'v1.9.2',
    date: 'Diciembre 2026',
    title: 'Portada sin parpadeos, pegar al importar y letras mejor sincronizadas',
    bullets: [
      'La portada ya se ve nítida y sin parpadeos al deslizar hacia arriba desde el mini-reproductor.',
      'Ya no se reinicia la canción al pulsar rápido dos veces Play/Pausa en Android.',
      'Ya funciona pegar texto y enlaces al importar listas desde el móvil (tanto con el botón Pegar como manteniendo pulsado).',
      'El fondo oscuro del menú lateral ahora sale y se va al mismo ritmo que el menú, sin cambios bruscos de tono.',
      'Las letras ahora eligen la versión que coincide con la duración real de la canción para evitar desfases, y los versos largos ya no se cortan por la derecha.',
    ],
  },
  {
    version: 'v1.9.1',
    date: 'Diciembre 2026',
    title: 'Reproductor móvil más cómodo y menor consumo de datos',
    bullets: [
      'Al deslizar el mini-reproductor se ve igual que el reproductor completo, con el mismo fondo, colores y controles.',
      'Nuevos gestos: deslizar hacia abajo para cerrar el reproductor y deslizar la portada a los lados para cambiar de canción.',
      'La letra real y las portadas de las siguientes canciones se cargan por adelantado para evitar esperas.',
      'El historial ocupa hasta un 73 % menos espacio y se limpiaron datos antiguos repetidos.',
    ],
  },
  {
    version: 'v1.9.0',
    date: 'Diciembre 2026',
    title: 'Inicio más ligero y Estadísticas más rápidas',
    bullets: [
      'Las escuchas antiguas se pasaron al historial diario para abrir la app con mucha menos carga.',
      'Al iniciar solo se descarga la última semana; el resto se carga al entrar en Estadísticas o Wrapped.',
      'Menos consultas repetidas en Together y guardado de ajustes más eficiente.',
    ],
  },
  {
    version: 'v1.8.0',
    date: 'Diciembre 2026',
    title: 'Play/Pausa más rápido y reproductor más fluido',
    bullets: [
      'El botón Play/Pausa responde al instante en móvil sin toques dobles por accidente.',
      'Abrir el reproductor deslizando hacia arriba ya no da parpadeos ni pantallazos en negro.',
      'Mejoras generales de estabilidad y catálogo de música en español restaurado con más de 14.000 canciones.',
    ],
  },
  {
    version: 'v1.7.0',
    date: 'Diciembre 2026',
    title: 'Actualización de versión global del proyecto a v1.7.0',
    bullets: [
      'Actualizada la numeración de versión en la aplicación, el portal de descargas y los fallbacks de lanzamientos a v1.7.0.',
    ],
  },
  {
    version: 'v1.6.0 · Velocidad Extrema, Caché de Álbumes y Widgets Fluidos',
    date: 'Diciembre 2026',
    title: 'Búsquedas más rápidas, apertura instantánea de álbumes, arranque optimizado y transición completa del mini-reproductor',
    bullets: [
      'Búsquedas más ágiles: menor retardo en sugerencias (120 ms → 75 ms), límites de espera optimizados en proveedores externos y caché HTTP.',
      'Nueva caché en servidor para álbumes externos con deduplicación de peticiones y precarga en segundo plano de las vistas de álbum, artista y letras.',
      'Arranque más ligero: fuentes de Google no bloqueantes y paquete de imágenes un 67,8 % más ligero sin quitar animaciones ni transiciones.',
      'Transición de pantalla completa al subir el mini-reproductor y widgets de Android más fluidos (MeloDix Onda a 20 fotogramas / 110 ms, selección limpia de 3 widgets).',
    ],
  },
  {
    version: 'v1.55.0 · Segundo Plano, Arrastre Completo, Sync y Widgets',
    date: 'Diciembre 2026',
    title: 'Salto automático en segundo plano, mini-reproductor sin tope, ajustes sincronizados y nuevos widgets',
    bullets: [
      'Corregido el salto automático al terminar una canción en segundo plano manteniendo la cola activa (playlist o aleatorio) y el dispositivo despierto durante el cambio.',
      'El mini-reproductor inferior ahora se puede arrastrar libremente hasta la parte superior de la pantalla sin el tope anterior.',
      'Todos tus ajustes y tu tema de color (Morado, Azul, Esmeralda, Carmesí, Rosa, Cristal) se sincronizan ahora con tu cuenta en cualquier dispositivo.',
      'Nuevo widget MeloDix Retro, burbujas animadas en MeloDix Onda y vistas previas reales en el selector de widgets de Android.',
    ],
  },
  {
    version: 'v1.5 · Importar Listas, 4 Widgets Android y Espectro Pro',
    date: 'Diciembre 2026',
    title: 'Importación de listas, widgets neón para Android y visualizador afinado al ritmo real',
    bullets: [
      'Nueva pestaña "Importar lista" junto a "Crear nueva lista": pega un enlace de YouTube/YouTube Music, escribe canciones en texto o sube archivos .txt, .csv, .m3u o .json.',
      '4 nuevos widgets nativos para la pantalla de inicio de Android: MeloDix Studio, MeloDix Vinilo, MeloDix Onda y MeloDix Pulso.',
      'Visualizador de espectro mejorado con bandas logarítmicas, auto-ganancia adaptativa y detección de golpe de graves al ritmo real de la canción.',
      'Corregido el fallo del visualizador que seguía moviéndose al silenciar el audio o bajar el volumen a cero.',
    ],
  },
  {
    version: 'v1.4 · Letras en Pantalla Completa y Ajustes por Defecto',
    date: 'Diciembre 2026',
    title: 'Fondo adaptativo real en pantalla completa, tipografía ampliada y alineación izquierda L por defecto',
    bullets: [
      'Configuración predeterminada de letras fijada en Alineación izquierda y Tamaño L para todos los usuarios.',
      'Pantalla completa de letras conserva el fondo dinámico difuminado de la portada (también en tema Cristal) en lugar de pasar a negro.',
      'Escala tipográfica ampliada y ancho de lectura expandido en pantalla completa para que los versos se lean cómodos a distancia.',
      'Actualización de versión global del proyecto, compilación y lanzamientos a v1.4.0.',
    ],
  },
  {
    version: 'v1.3 · Idioma Inglés, Recomendaciones y Mejoras PC/Android',
    date: 'Diciembre 2026',
    title: 'Soporte de idioma inglés, recomendaciones personalizadas en Inicio y estabilidad reforzada',
    bullets: [
      'Nuevo selector de idioma Español / English disponible en Ajustes → General con guardado automático.',
      'Nueva sección en Inicio con las canciones más recomendadas y mejores para ti según tu historial, favoritos y tendencias en vivo.',
      'Escritorio: inicio en pantalla completa con atajo F11, inicio de sesión persistente entre reinicios y dominio localhost compatible con Google.',
      'Android: corrección de ForegroundServiceDidNotStartInTimeException al iniciar o cerrar la reproducción en segundo plano.',
    ],
  },
  {
    version: 'v1.2 · Reproductor Móvil, Favoritos y Wrapped Ajustado',
    date: 'Diciembre 2026',
    title: 'Diseño móvil más compacto, entrada rápida en escritorio y Wrapped mejorado',
    bullets: [
      'Controles del reproductor móvil más compactos y reunidos hacia arriba, con un diseño más limpio sin la fila inferior.',
      'Botón circular "+" conectado directamente con Favoritos y tus playlists en un solo toque.',
      'Animación de entrada conservada en móvil y ultra rápida en ordenador.',
      'MeloDix Wrapped ajustado para verse completo en pantalla y sin la barra flotante inferior.',
    ],
  },
  {
    version: 'v0.4 · Catálogo Global Latinoamérica & APK CI',
    date: 'Diciembre 2026',
    title: 'Toda Latinoamérica, Brasil y el Caribe + Compilación Android APK',
    bullets: [
      'Más de 240 artistas de 21 países y regiones junto con 68 artistas españoles verificados y 20 géneros musicales oficiales.',
      'Configuración nativa de Capacitor Android y flujo automático en GitHub Actions para generar MeloDix.apk.',
      'Singles independientes, colaboraciones cruzadas, remixes y sessions enlazadas directamente a cada artista participante.',
    ],
  },
  {
    version: 'v0.3.5 · Audio, Letras y Diseño Móvil',
    date: 'Diciembre 2026',
    title: 'Letras ampliadas, color híbrido morado y diseño móvil optimizado',
    bullets: [
      'Letras sincronizadas ampliadas en escritorio y móvil con selector rápido A / A+ / A++ y búsqueda combinada LRCLIB + Lyrics.ovh.',
      'Reproductor móvil a pantalla completa con color de portada arriba y zona inferior en morado MeloDix.',
      'Lista de reproducción visible directamente desde el primer momento en pantallas móviles.',
    ],
  },
  {
    version: 'v0.3 · Experiencia Social y Resumen Anual',
    date: 'Diciembre 2026',
    title: 'MeloDix Wrapped y Escuchar Juntos',
    bullets: [
      'MeloDix Wrapped con tarjetas interactivas por año, artistas más escuchados, ADN musical y horas totales.',
      'Salas de Escuchar Juntos para reproducción sincronizada en grupo en tiempo real.',
    ],
  },
  {
    version: 'v0.2 · Nube y Motor de Audio',
    date: '2026',
    title: 'Sincronización Firestore y Ecualizador de 5 Bandas',
    bullets: [
      'Inicio de sesión con Google o correo electrónico y sincronización en la nube con Firebase Firestore.',
      'Ecualizador Web Audio de 5 bandas y soporte de archivos locales (MP3, FLAC, WAV, OGG).',
    ],
  },
];

function formatBytesMb(bytes: number | null): string {
  if (!bytes || bytes <= 0) return 'Compilación universal';
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function DownloadsPortalView({ onNavigate }: DownloadsPortalViewProps) {
  const { isInstallable, isInstalled, isIOS, isAndroid, install } = usePWAInstall();
  const [apkStatus, setApkStatus] = useState<ApkReleaseStatus>(DEFAULT_APK_STATUS);
  const [checkingApk, setCheckingApk] = useState(true);
  const [actionNotice, setActionNotice] = useState('');

  const originUrl = typeof window !== 'undefined' ? window.location.origin : '';

  useEffect(() => {
    let cancelled = false;
    fetch('/api/releases/apk-status')
      .then((res) => (res.ok ? res.json() : null))
      .then((data: ApkReleaseStatus | null) => {
        if (!cancelled && data) {
          setApkStatus(data);
        }
      })
      .catch(() => {
        // Keep defaults on error
      })
      .finally(() => {
        if (!cancelled) setCheckingApk(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const handleDownloadApk = async () => {
    if (apkStatus.available) {
      const a = document.createElement('a');
      a.href = apkStatus.downloadUrl;
      a.download = 'MeloDix.apk';
      a.rel = 'noopener noreferrer';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setActionNotice('Descarga iniciada: MeloDix.apk desde GitHub Releases.');
      return;
    }

    if (isInstallable) {
      const accepted = await install();
      if (accepted) {
        setActionNotice('MeloDix se está instalando en tu dispositivo ahora mismo.');
        return;
      }
    }

    if (isInstalled) {
      setActionNotice('MeloDix ya está instalado como aplicación en este dispositivo.');
      return;
    }

    const targetEl = document.getElementById('obten-melodix');
    targetEl?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    setActionNotice(
      isIOS
        ? 'Mientras compilas el APK en GitHub: abre MeloDix en Safari, pulsa Compartir y elige "Añadir a pantalla de inicio" para instalarla al instante.'
        : isAndroid
          ? 'Mientras compilas el APK en GitHub: pulsa el menú ⋮ de Chrome > "Instalar aplicación" para usar MeloDix con icono propio ahora mismo.'
          : 'Mientras compilas el APK en GitHub: pulsa el icono de Instalar en la barra de Chrome/Edge o descarga el lanzador de Windows (.bat) aquí abajo.',
    );
  };

  const handleDownloadWindowsBat = () => {
    const targetUrl = `${originUrl || window.location.origin}/`;
    const batLines = [
      '@echo off',
      `set "MELODIX_URL=${targetUrl}"`,
      'where msedge >nul 2>nul && (start "" msedge --app="%MELODIX_URL%" & exit /b)',
      'where chrome >nul 2>nul && (start "" chrome --app="%MELODIX_URL%" & exit /b)',
      'start "" "%MELODIX_URL%"',
    ].join('\r\n');
    const blob = new Blob([batLines], { type: 'application/x-bat;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'MeloDix-Windows.bat';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    setActionNotice(
      'Descargado MeloDix-Windows.bat. Haz doble clic para abrir MeloDix como aplicación de escritorio.',
    );
  };

  return (
    <section
      aria-label="Centro oficial de descargas y novedades de MeloDix"
      className="relative -mx-3 -my-3 sm:-mx-4 sm:-my-5 lg:-mx-7 lg:-my-6 px-4 py-6 sm:px-8 sm:py-8 flex flex-col gap-12 overflow-hidden"
      style={{
        backgroundColor: '#07050D',
        backgroundImage:
          'linear-gradient(to right, rgba(168, 85, 247, 0.05) 1px, transparent 1px), linear-gradient(to bottom, rgba(168, 85, 247, 0.05) 1px, transparent 1px)',
        backgroundSize: '36px 36px',
      }}
    >
      {/* Top Radial Halo */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute top-0 left-1/2 -translate-x-1/2 h-[380px] w-[720px] rounded-full blur-3xl opacity-35"
        style={{
          background:
            'radial-gradient(circle, rgba(147, 51, 234, 0.45) 0%, rgba(88, 28, 135, 0.15) 55%, transparent 75%)',
        }}
      />

      {/* Top Navigation Row */}
      <div className="relative z-10 mx-auto w-full max-w-5xl flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={() => onNavigate({ type: 'about' })}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-white/10 bg-white/[0.04] hover:bg-white/[0.08] text-xs font-medium text-[#E9D5FF] transition-colors whitespace-nowrap"
        >
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Volver a Sobre nosotros</span>
        </button>

        <a
          href="/descargas.html"
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg border border-[#432D75] bg-[#160F2A] hover:bg-[#221640] text-xs font-medium text-[#DDD6FE] transition-colors whitespace-nowrap"
        >
          <Globe className="h-3.5 w-3.5 text-[#C084FC]" aria-hidden="true" />
          <span>Abrir web independiente</span>
          <ExternalLink className="h-3 w-3 text-[#C084FC]" aria-hidden="true" />
        </a>
      </div>

      {/* HERO SHOWCASE (Clean centered hero in MeloDix ultraviolet) */}
      <header className="relative z-10 mx-auto w-full max-w-4xl flex flex-col items-center text-center gap-5 pt-2">
        <p className="font-mono text-xs tracking-[0.14em] uppercase text-[#C084FC]">
          Código abierto · Android · Escritorio
        </p>

        <h1 className="font-display text-4xl sm:text-6xl font-bold tracking-tight text-white leading-[1.06] text-balance">
          MeloDix <span className="text-[#C084FC] italic font-semibold">Studio</span>
        </h1>

        <p className="max-w-2xl text-sm sm:text-base text-[#C7BDE4] leading-relaxed">
          El reproductor musical de código abierto con catálogo global, letras sincronizadas ampliadas, ecualizador de 5 bandas y salas en grupo.
        </p>

        <div className="pt-2 flex flex-wrap items-center justify-center gap-3">
          {(() => {
            const ua = typeof navigator !== 'undefined' ? navigator.userAgent.toLowerCase() : '';
            const isWin = ua.includes('windows') || ua.includes('win32') || ua.includes('win64');
            const isLinux = ua.includes('linux') && !isAndroid;

            if (isWin && apkStatus.desktopAvailable && apkStatus.desktopWindowsUrl) {
              return (
                <a
                  href={apkStatus.desktopWindowsUrl}
                  download="MeloDix-Windows-Setup.exe"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-2.5 px-6 py-3.5 rounded-full bg-white hover:bg-[#F3E8FF] text-[#0A0713] text-sm font-semibold shadow-[0_14px_38px_rgba(147,51,234,0.35)] transition-colors whitespace-nowrap"
                >
                  <Laptop className="h-4 w-4" aria-hidden="true" />
                  <span>Descargar para Windows (.exe)</span>
                </a>
              );
            }

            if (isLinux && apkStatus.desktopAvailable && apkStatus.desktopLinuxUrl) {
              return (
                <a
                  href={apkStatus.desktopLinuxUrl}
                  download="MeloDix-Linux.AppImage"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-2.5 px-6 py-3.5 rounded-full bg-white hover:bg-[#F3E8FF] text-[#0A0713] text-sm font-semibold shadow-[0_14px_38px_rgba(147,51,234,0.35)] transition-colors whitespace-nowrap"
                >
                  <Monitor className="h-4 w-4" aria-hidden="true" />
                  <span>Descargar para Linux (.AppImage)</span>
                </a>
              );
            }

            return (
              <button
                type="button"
                onClick={() => void handleDownloadApk()}
                className="inline-flex items-center gap-2.5 px-6 py-3.5 rounded-full bg-white hover:bg-[#F3E8FF] text-[#0A0713] text-sm font-semibold shadow-[0_14px_38px_rgba(147,51,234,0.35)] transition-colors whitespace-nowrap"
              >
                <Download className="h-4 w-4" aria-hidden="true" />
                <span>
                  {isAndroid && apkStatus.available
                    ? 'Descargar para Android (.apk)'
                    : apkStatus.available
                      ? 'Descargar MeloDix APK'
                      : 'Instalar App al instante'}
                </span>
              </button>
            );
          })()}

          <button
            type="button"
            onClick={() => openWhatsAppShare(buildAppShareWhatsAppText())}
            className="inline-flex items-center gap-2 px-5 py-3.5 rounded-full border border-emerald-500/40 bg-emerald-500/15 hover:bg-emerald-500/25 text-sm font-semibold text-emerald-100 transition-colors whitespace-nowrap"
          >
            <MessageCircle className="h-4 w-4 text-emerald-300" aria-hidden="true" />
            <span>Compartir por WhatsApp</span>
          </button>
        </div>

        <p className="text-xs text-[#9E91BF]">
          Gratis y sin anuncios · Android 8.0+ · Windows (.exe) · Linux (.AppImage) · Web
        </p>

        <div className="mt-2 w-full overflow-hidden rounded-2xl border border-white/12 bg-[#0E0A18] shadow-[0_24px_70px_rgba(0,0,0,0.65)]">
          <img
            src="/melodix-og.jpg"
            alt="MeloDix en ordenador y móvil con interfaz ultravioleta y forma de onda"
            referrerPolicy="no-referrer"
            className="w-full h-auto aspect-video object-cover block"
          />
        </div>

        {/* 4 Metric Tiles */}
        <div className="mt-4 w-full grid grid-cols-2 lg:grid-cols-4 gap-3">
          {METRICS.map((item) => (
            <div
              key={item.label}
              className="rounded-xl border border-white/10 bg-white/[0.03] px-4 py-4 flex flex-col items-center justify-center gap-1"
            >
              <span className="font-display text-xl sm:text-2xl font-bold text-white tabular-nums">
                {item.value}
              </span>
              <span className="text-[11px] font-mono uppercase tracking-wider text-[#9E91BF]">
                {item.label}
              </span>
            </div>
          ))}
        </div>
      </header>

      {/* OBTÉN MELODIX SECTION */}
      <div id="obten-melodix" className="relative z-10 mx-auto w-full max-w-4xl flex flex-col gap-6">
        <div className="text-center flex flex-col gap-1.5">
          <p className="font-mono text-xs uppercase tracking-[0.14em] text-[#C084FC]">Descargar</p>
          <h2 className="font-display text-3xl sm:text-4xl font-bold text-white tracking-tight">
            Obtén <span className="text-[#C084FC] italic font-semibold">MeloDix</span>
          </h2>
        </div>

        <div className="rounded-2xl border border-white/12 bg-[#0E0A18]/95 p-5 sm:p-8 flex flex-col gap-5">
          <div className="text-center flex flex-col gap-1">
            <h3 className="font-display text-xl sm:text-2xl font-bold text-white">
              Descargar MeloDix Native {apkStatus.version} APK
            </h3>
            <p className="text-xs sm:text-sm text-[#A79EC4]">
              {checkingApk
                ? 'Comprobando última compilación disponible en GitHub Releases...'
                : apkStatus.available
                  ? 'Compilación universal lista para descargar e instalar en dispositivos Android.'
                  : 'Proyecto Capacitor y flujo GitHub Actions listos para compilar el APK universal.'}
            </p>
          </div>

          {actionNotice && (
            <div
              role="status"
              className="rounded-xl border border-[#7E22CE]/60 bg-[#1B1035] px-4 py-3 text-xs text-[#E9D5FF] leading-relaxed"
            >
              {actionNotice}
            </div>
          )}

          {/* Featured Primary Banner Card */}
          <div className="rounded-xl bg-gradient-to-r from-[#6B21A8] via-[#7E22CE] to-[#9333EA] p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-[0_12px_36px_rgba(147,51,234,0.28)]">
            <div className="flex items-center gap-3.5">
              <div className="h-11 w-11 rounded-lg bg-black/25 border border-white/20 flex items-center justify-center shrink-0">
                <Download className="h-5 w-5 text-white" aria-hidden="true" />
              </div>
              <div>
                <h4 className="font-display text-base font-bold text-white">
                  MeloDix Universal APK
                </h4>
                <p className="text-xs text-white/85">
                  Android 8.0 – 16+ · {formatBytesMb(apkStatus.sizeBytes)}
                </p>
              </div>
            </div>

            {apkStatus.available ? (
              <a
                href={apkStatus.downloadUrl}
                download="MeloDix.apk"
                rel="noopener noreferrer"
                className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-full bg-white hover:bg-[#F3E8FF] text-[#090611] text-xs font-bold transition-colors whitespace-nowrap shrink-0"
              >
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Descargar APK</span>
              </a>
            ) : (
              <button
                type="button"
                onClick={() => void handleDownloadApk()}
                className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-full bg-white hover:bg-[#F3E8FF] text-[#090611] text-xs font-bold transition-colors whitespace-nowrap shrink-0"
              >
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Instalar Web App ahora</span>
              </button>
            )}
          </div>

          {/* 3x2 Secondary Platform Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {apkStatus.desktopAvailable && apkStatus.desktopWindowsUrl ? (
              <a
                href={apkStatus.desktopWindowsUrl}
                download="MeloDix-Windows-Setup.exe"
                rel="noopener noreferrer"
                className="text-left rounded-xl border border-white/10 bg-white/[0.03] hover:bg-white/[0.06] p-4 flex flex-col gap-1.5 transition-colors"
              >
                <span className="font-mono text-[11px] uppercase tracking-wider text-[#C084FC] flex items-center gap-1.5">
                  <Laptop className="h-3.5 w-3.5" aria-hidden="true" />
                  Escritorio Windows
                </span>
                <span className="font-display text-sm font-bold text-white">
                  Instalador Windows (.exe)
                </span>
                <span className="text-xs text-[#A79EC4] leading-relaxed">
                  App nativa de escritorio para Windows 10 y 11 sin depender del navegador.
                </span>
              </a>
            ) : (
              <button
                type="button"
                onClick={handleDownloadWindowsBat}
                className="text-left rounded-xl border border-white/10 bg-white/[0.03] hover:bg-white/[0.06] p-4 flex flex-col gap-1.5 transition-colors"
              >
                <span className="font-mono text-[11px] uppercase tracking-wider text-[#C084FC] flex items-center gap-1.5">
                  <Laptop className="h-3.5 w-3.5" aria-hidden="true" />
                  Escritorio Windows
                </span>
                <span className="font-display text-sm font-bold text-white">
                  Windows (.bat / .exe en GitHub)
                </span>
                <span className="text-xs text-[#A79EC4] leading-relaxed">
                  Ejecuta Build Desktop Apps en GitHub Actions para obtener el .exe o usa este acceso directo.
                </span>
              </button>
            )}

            <a
              href={
                apkStatus.desktopAvailable && apkStatus.desktopPortableUrl
                  ? apkStatus.desktopPortableUrl
                  : apkStatus.available
                    ? apkStatus.downloadUrl
                    : apkStatus.releasesPageUrl
              }
              target={apkStatus.desktopAvailable || apkStatus.available ? undefined : '_blank'}
              rel="noopener noreferrer"
              download={
                apkStatus.desktopAvailable
                  ? 'MeloDix-Windows-Portable.exe'
                  : apkStatus.available
                    ? 'MeloDix.apk'
                    : undefined
              }
              className="rounded-xl border border-white/10 bg-white/[0.03] hover:bg-white/[0.06] p-4 flex flex-col gap-1.5 transition-colors"
            >
              <span className="font-mono text-[11px] uppercase tracking-wider text-[#C084FC] flex items-center gap-1.5">
                <Tv className="h-3.5 w-3.5" aria-hidden="true" />
                {apkStatus.desktopAvailable ? 'Windows Portable' : 'Android TV y Tablet'}
              </span>
              <span className="font-display text-sm font-bold text-white">
                {apkStatus.desktopAvailable ? 'Windows Portable (.exe)' : 'APK Universal adaptable'}
              </span>
              <span className="text-xs text-[#A79EC4] leading-relaxed">
                {apkStatus.desktopAvailable
                  ? 'Versión sin instalación: descarga el ejecutable, haz doble clic y escucha.'
                  : 'Compatible con pantallas panorámicas, móviles y tablets Android.'}
              </span>
            </a>

            <button
              type="button"
              onClick={() => onNavigate({ type: 'home' })}
              className="text-left rounded-xl border border-white/10 bg-white/[0.03] hover:bg-white/[0.06] p-4 flex flex-col gap-1.5 transition-colors"
            >
              <span className="font-mono text-[11px] uppercase tracking-wider text-[#C084FC] flex items-center gap-1.5">
                <Smartphone className="h-3.5 w-3.5" aria-hidden="true" />
                iPhone e iPad
              </span>
              <span className="font-display text-sm font-bold text-white">
                Acceso en pantalla de inicio
              </span>
              <span className="text-xs text-[#A79EC4] leading-relaxed">
                En Safari pulsa Compartir y elige Añadir a pantalla de inicio.
              </span>
            </button>

            <a
              href={apkStatus.actionsPageUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="rounded-xl border border-white/10 bg-white/[0.03] hover:bg-white/[0.06] p-4 flex flex-col gap-1.5 transition-colors"
            >
              <span className="font-mono text-[11px] uppercase tracking-wider text-[#C084FC] flex items-center gap-1.5">
                <GitBranch className="h-3.5 w-3.5" aria-hidden="true" />
                Desarrolladores
              </span>
              <span className="font-display text-sm font-bold text-white">
                GitHub Actions (APK & Escritorio)
              </span>
              <span className="text-xs text-[#A79EC4] leading-relaxed">
                Flujos automáticos para compilar MeloDix.apk, Windows (.exe) y Linux (.AppImage).
              </span>
            </a>

            <a
              href={
                apkStatus.desktopAvailable && apkStatus.desktopLinuxUrl
                  ? apkStatus.desktopLinuxUrl
                  : '/'
              }
              download={apkStatus.desktopAvailable ? 'MeloDix-Linux.AppImage' : undefined}
              className="rounded-xl border border-white/10 bg-white/[0.03] hover:bg-white/[0.06] p-4 flex flex-col gap-1.5 transition-colors"
            >
              <span className="font-mono text-[11px] uppercase tracking-wider text-[#C084FC] flex items-center gap-1.5">
                <Monitor className="h-3.5 w-3.5" aria-hidden="true" />
                Linux · macOS · Web
              </span>
              <span className="font-display text-sm font-bold text-white">
                {apkStatus.desktopAvailable ? 'Linux (.AppImage)' : 'Reproductor en navegador'}
              </span>
              <span className="text-xs text-[#A79EC4] leading-relaxed">
                {apkStatus.desktopAvailable
                  ? 'Paquete universal AppImage para distribuciones Linux de 64 bits.'
                  : 'Ejecuta MeloDix al instante desde cualquier sistema operativo.'}
              </span>
            </a>

            <a
              href="#novedades-portal"
              className="rounded-xl border border-white/10 bg-white/[0.03] hover:bg-white/[0.06] p-4 flex flex-col gap-1.5 transition-colors"
            >
              <span className="font-mono text-[11px] uppercase tracking-wider text-[#C084FC] flex items-center gap-1.5">
                <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                Lanzamientos
              </span>
              <span className="font-display text-sm font-bold text-white">
                Novedades {apkStatus.version}
              </span>
              <span className="text-xs text-[#A79EC4] leading-relaxed">
                Consulta todas las mejoras de audio, catálogos y sincronización.
              </span>
            </a>
          </div>
        </div>
      </div>

      {/* RELEASE NOTES */}
      <div
        id="novedades-portal"
        className="relative z-10 mx-auto w-full max-w-4xl flex flex-col gap-4 pb-8"
      >
        <div>
          <h2 className="font-display text-xl font-bold text-white">
            Novedades y Actualizaciones
          </h2>
          <p className="text-xs text-[#9E91BF]">
            Cambios recientes en catálogos musicales, compilación Android y reproductor
          </p>
        </div>

        <div className="flex flex-col gap-3">
          {RELEASE_NOTES.map((release) => (
            <article
              key={release.version}
              className="rounded-xl border border-white/10 bg-[#0E0A18]/90 p-5 flex flex-col gap-2"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-mono font-semibold text-[#C084FC]">
                  {release.version}
                </span>
                <span className="font-mono text-[#8B7FA8]">{release.date}</span>
              </div>
              <h3 className="font-display text-base font-bold text-white">
                {release.title}
              </h3>
              <ul className="list-disc pl-5 flex flex-col gap-1.5 text-xs text-[#C7BDE4] leading-relaxed">
                {release.bullets.map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ul>
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}
