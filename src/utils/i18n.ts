/*
 * SPDX-License-Identifier: GPL-3.0-or-later
 * Copyright (C) 2026 Colaboradores de MeloDix
 */

import type { AppLanguage } from '../types/music';

export const DEFAULT_LANGUAGE: AppLanguage = 'es';

export function isValidLanguage(value: unknown): value is AppLanguage {
  return value === 'es' || value === 'en';
}

export function getDateLocale(lang: AppLanguage): string {
  return lang === 'en' ? 'en-US' : 'es-ES';
}

export function getLocalizedGreeting(hour: number, lang: AppLanguage): string {
  if (lang === 'en') {
    if (hour >= 5 && hour < 12) return 'Good morning';
    if (hour >= 12 && hour < 19) return 'Good afternoon';
    return 'Good evening';
  }
  if (hour >= 6 && hour < 13) return 'Buenos días';
  if (hour >= 13 && hour < 20) return 'Buenas tardes';
  return 'Buenas noches';
}

export interface TranslationBundle {
  header: {
    toggleSidebar: string;
    back: string;
    forward: string;
    searchPlaceholder: string;
    searchLabel: string;
    clearSearch: string;
    account: string;
    manageAccount: string;
    signInOrCreate: string;
    admin: string;
    adminShort: string;
    aboutAria: string;
    myAccount: string;
  };
  sidebar: {
    mainNavLabel: string;
    libraryNavLabel: string;
    closeMobile: string;
    home: string;
    stats: string;
    explore: string;
    together: string;
    library: string;
    favorites: string;
    playlists: string;
    newPlaylist: string;
    deletePlaylist: (name: string) => string;
    settings: string;
    settingsTitle: string;
  };
  home: {
    sectionAria: string;
    subtitleSuffix: string;
    yourWrapped: (year: number) => string;
    refreshMixes: string;
    featuredBadge: string;
    play: string;
    pause: string;
    radio: string;
    addFav: (title: string) => string;
    removeFav: (title: string) => string;
    moreForYou: string;
    recommendedTitle: string;
    recommendedSubtitlePersonalized: string;
    recommendedSubtitleDefault: string;
    playAll: string;
    fromLibrary: string;
    viewAll: string;
    tracksCount: (count: number) => string;
    yourFavorites: string;
    exploreHits: string;
    songMixes: string;
    trendingTitle: string;
    spanishMusic: string;
    exploreAll: string;
    reasonTopPlayed: string;
    reasonFollowedArtist: string;
    reasonFavorite: string;
    reasonTopArtist: string;
    reasonTopGenre: string;
    reasonTrending: string;
    reasonMix: string;
    followedArtistsTitle: string;
    followedArtistsSubtitle: string;
  };
  transport: {
    ariaLabel: string;
    noTrack: string;
    pickSong: string;
    openLyrics: (title: string) => string;
    addToPlaylist: (title: string) => string;
    shuffleOn: string;
    shuffleOff: string;
    prev: string;
    next: string;
    play: string;
    pause: string;
    repeatLabel: (mode: 'off' | 'all' | 'one') => string;
    seekLabel: string;
    openLyricsBtn: string;
    openEqBtn: string;
    mute: string;
    unmute: string;
    masterVolume: string;
  };
  libraryHero: {
    sectionAria: string;
    play: string;
    pause: string;
    inPlaylist: string;
    addToPlaylist: string;
  };
  auth: {
    titleSignedIn: string;
    titleSignedOut: string;
    subtitleSignedIn: string;
    subtitleSignedOut: string;
    closeAria: string;
    listenerFallback: string;
    admin: string;
    syncing: string;
    synced: string;
    cloudHint: string;
    linkPasswordLabel: string;
    linkPasswordHint: (email: string) => string;
    minChars: string;
    linkBtn: string;
    signOut: string;
    tabLogin: string;
    tabRegister: string;
    displayName: string;
    displayNamePlaceholder: string;
    email: string;
    emailPlaceholder: string;
    password: string;
    forgotPassword: string;
    connecting: string;
    registerSubmit: string;
    loginSubmit: string;
    orDivider: string;
    continueGoogle: string;
  };
  settings: {
    ariaLabel: string;
    searchPlaceholder: string;
    searchLabel: string;
    clearSearch: string;
    systemEyebrow: string;
    title: string;
    categoriesAria: string;
    noMatches: string;
    sections: {
      general: string;
      integrations: string;
      playback: string;
      audio: string;
      library: string;
      lyrics: string;
      appearance: string;
      scrobbler: string;
      sources: string;
      about: string;
    };
    generalTitle: string;
    generalSubtitle: string;
    languageTitle: string;
    languageSubtitle: string;
    languageUpdated: (label: string) => string;
    startupViewTitle: string;
    startupViewSubtitle: string;
    startupViewToast: (label: string) => string;
    startupHome: string;
    startupExplore: string;
    startupLibrary: string;
    expandSidebarTitle: string;
    expandSidebarDesc: string;
    expanded: string;
    compact: string;
    autoLyricsTitle: string;
    autoLyricsDesc: string;
    auto: string;
    manual: string;
    resetTitle: string;
    resetSubtitle: string;
    resetBtn: string;
    resetToast: string;
    appearanceTitle: string;
    appearanceSubtitle: string;
    accentColorTitle: string;
    accentColorSubtitle: string;
    primaryTheme: string;
    aboutTitle: string;
    aboutSubtitle: string;
    aboutVersionLine: (version: string) => string;
    viewLicense: string;
  };
}

const ES: TranslationBundle = {
  header: {
    toggleSidebar: 'Alternar barra lateral',
    back: 'Vista anterior',
    forward: 'Vista siguiente',
    searchPlaceholder: 'Buscar canciones, artistas...',
    searchLabel: 'Buscar en MeloDix',
    clearSearch: 'Limpiar búsqueda rápida',
    account: 'Cuenta',
    manageAccount: 'Gestionar cuenta sincronizada',
    signInOrCreate: 'Iniciar sesión o crear cuenta',
    admin: 'Administrador',
    adminShort: 'Admin',
    aboutAria: 'Sobre nosotros — Información del proyecto MeloDix',
    myAccount: 'Mi cuenta',
  },
  sidebar: {
    mainNavLabel: 'Navegación principal',
    libraryNavLabel: 'Biblioteca musical',
    closeMobile: 'Cerrar menú lateral',
    home: 'Inicio',
    stats: 'Estadísticas',
    explore: 'Explorar',
    together: 'MeloDix Together',
    library: 'Biblioteca',
    favorites: 'Favoritos',
    playlists: 'Listas',
    newPlaylist: 'Crear nueva lista de reproducción',
    deletePlaylist: (name) => `Eliminar lista "${name}"`,
    settings: 'Ajustes',
    settingsTitle: 'Ajustes y licencias',
  },
  home: {
    sectionAria: 'Inicio de MeloDix',
    subtitleSuffix: 'Streaming completo en vivo',
    yourWrapped: (year) => `Tu Wrapped ${year}`,
    refreshMixes: 'Actualizar mezclas',
    featuredBadge: 'Para ti · Selección destacada',
    play: 'Reproducir',
    pause: 'Pausar',
    radio: 'Radio',
    addFav: (title) => `Guardar "${title}" en favoritos`,
    removeFav: (title) => `Quitar "${title}" de favoritos`,
    moreForYou: 'Más para ti',
    recommendedTitle: 'Recomendadas y mejores para ti',
    recommendedSubtitlePersonalized: 'Elegidas según tus favoritos, artistas y escuchas recientes',
    recommendedSubtitleDefault: 'Lo mejor del momento seleccionado para empezar',
    playAll: 'Reproducir todo',
    fromLibrary: 'De tu biblioteca',
    viewAll: 'Ver todo',
    tracksCount: (count) => `${count} ${count === 1 ? 'pista' : 'pistas'}`,
    yourFavorites: 'Tus Favoritos',
    exploreHits: 'Explorar Éxitos',
    songMixes: 'Mixes de canciones',
    trendingTitle: 'Tendencias y descubrimientos',
    spanishMusic: 'Música Española',
    exploreAll: 'Explorar todo',
    reasonTopPlayed: 'Top escucha',
    reasonFollowedArtist: 'Sigues',
    reasonFavorite: 'Favorita',
    reasonTopArtist: 'Artista top',
    reasonTopGenre: 'Tu género',
    reasonTrending: 'Éxito actual',
    reasonMix: 'Para ti',
    followedArtistsTitle: 'Artistas que sigues',
    followedArtistsSubtitle: 'Más canciones suyas aparecen en tus recomendaciones',
  },
  transport: {
    ariaLabel: 'Controles de reproducción',
    noTrack: 'Sin pista seleccionada',
    pickSong: 'Busca o elige una canción',
    openLyrics: (title) => `Abrir portada y letra de ${title}`,
    addToPlaylist: (title) => `Añadir "${title}" a una lista`,
    shuffleOn: 'Desactivar reproducción aleatoria',
    shuffleOff: 'Activar reproducción aleatoria',
    prev: 'Pista anterior',
    next: 'Siguiente pista',
    play: 'Iniciar reproducción',
    pause: 'Pausar reproducción',
    repeatLabel: (mode) =>
      `Modo repetición: ${mode === 'off' ? 'desactivado' : mode === 'all' ? 'todas' : 'una pista'}`,
    seekLabel: 'Posición de reproducción',
    openLyricsBtn: 'Abrir letras sincronizadas',
    openEqBtn: 'Abrir ecualizador',
    mute: 'Silenciar audio',
    unmute: 'Activar sonido',
    masterVolume: 'Volumen maestro',
  },
  libraryHero: {
    sectionAria: 'Pista en reproducción',
    play: 'Reproducir',
    pause: 'Pausar',
    inPlaylist: 'En tu lista',
    addToPlaylist: 'Añadir a mi lista',
  },
  auth: {
    titleSignedIn: 'Tu cuenta MeloDix',
    titleSignedOut: 'Cuenta y sincronización',
    subtitleSignedIn: 'Biblioteca y estadísticas guardadas en la nube',
    subtitleSignedOut: 'Guarda tus listas, gustos y tiempo de escucha entre dispositivos',
    closeAria: 'Cerrar ventana de cuenta',
    listenerFallback: 'Oyente MeloDix',
    admin: 'Administrador',
    syncing: 'Sincronizando cambios...',
    synced: 'Sincronizado en la nube',
    cloudHint:
      'Si instalas MeloDix en otro móvil u ordenador e inicias sesión con esta cuenta, tus favoritos, listas y tiempo de escucha aparecerán al instante.',
    linkPasswordLabel: 'Añadir contraseña para entrar también con correo',
    linkPasswordHint: (email) => `Tu sesión actual solo usa Google. Crea una contraseña para ${email}.`,
    minChars: 'Mínimo 6 caracteres',
    linkBtn: 'Vincular',
    signOut: 'Cerrar sesión',
    tabLogin: 'Iniciar sesión',
    tabRegister: 'Crear cuenta',
    displayName: 'Nombre visible',
    displayNamePlaceholder: 'Ej. Jose Manuel',
    email: 'Correo electrónico',
    emailPlaceholder: 'tu@correo.com',
    password: 'Contraseña',
    forgotPassword: '¿Crear o restablecer contraseña?',
    connecting: 'Conectando...',
    registerSubmit: 'Crear cuenta con correo',
    loginSubmit: 'Entrar con mi cuenta',
    orDivider: 'o bien',
    continueGoogle: 'Continuar con Google',
  },
  settings: {
    ariaLabel: 'Ajustes de MeloDix',
    searchPlaceholder: 'Buscar en ajustes...',
    searchLabel: 'Buscar en ajustes',
    clearSearch: 'Limpiar búsqueda de ajustes',
    systemEyebrow: 'Sistema',
    title: 'Ajustes',
    categoriesAria: 'Categorías de ajustes',
    noMatches: 'Sin coincidencias',
    sections: {
      general: 'General',
      integrations: 'Integraciones',
      playback: 'Reproducción',
      audio: 'Audio',
      library: 'Biblioteca',
      lyrics: 'Letras',
      appearance: 'Apariencia',
      scrobbler: 'Estadísticas',
      sources: 'Fuentes',
      about: 'Acerca de',
    },
    generalTitle: 'General',
    generalSubtitle: 'Idioma, comportamiento inicial y barra lateral',
    languageTitle: 'Idioma de la aplicación',
    languageSubtitle: 'Cambia el idioma de la interfaz de MeloDix al instante',
    languageUpdated: (label) => `Idioma: ${label}`,
    startupViewTitle: 'Pantalla al iniciar',
    startupViewSubtitle: 'Vista que se abrirá por defecto al entrar en MeloDix',
    startupViewToast: (label) => `Pantalla inicial: ${label}`,
    startupHome: 'Inicio',
    startupExplore: 'Explorar',
    startupLibrary: 'Biblioteca',
    expandSidebarTitle: 'Expandir barra lateral en escritorio',
    expandSidebarDesc: 'Muestra los nombres de navegación y tus listas de reproducción junto a los iconos',
    expanded: 'Expandida',
    compact: 'Compacta',
    autoLyricsTitle: 'Abrir portada y letra al reproducir',
    autoLyricsDesc: 'Al pulsar el título de una pista abre directamente su escenario inmersivo de letra',
    auto: 'Automático',
    manual: 'Manual',
    resetTitle: 'Restablecer preferencias',
    resetSubtitle: 'Vuelve a los valores iniciales de apariencia y reproducción de MeloDix',
    resetBtn: 'Restablecer ajustes',
    resetToast: 'Preferencias restablecidas a valores de fábrica.',
    appearanceTitle: 'Apariencia',
    appearanceSubtitle: 'Personalización visual, visualizador y fluidez de interfaz',
    accentColorTitle: 'Color de la aplicación',
    accentColorSubtitle: 'Elige entre 6 temas. Cristal es transparente y adopta los colores de la canción actual.',
    primaryTheme: 'Principal',
    aboutTitle: 'Acerca de MeloDix',
    aboutSubtitle: 'Versión, licencia GNU GPL-3.0 y libertades del proyecto',
    aboutVersionLine: (version) => `Versión ${version} · GPL-3.0-or-later · Al día`,
    viewLicense: 'Ver licencia GPL-3.0',
  },
};

const EN: TranslationBundle = {
  header: {
    toggleSidebar: 'Toggle sidebar',
    back: 'Previous view',
    forward: 'Next view',
    searchPlaceholder: 'Search songs, artists...',
    searchLabel: 'Search MeloDix',
    clearSearch: 'Clear quick search',
    account: 'Account',
    manageAccount: 'Manage synced account',
    signInOrCreate: 'Sign in or create account',
    admin: 'Admin',
    adminShort: 'Admin',
    aboutAria: 'About us — MeloDix project info',
    myAccount: 'My account',
  },
  sidebar: {
    mainNavLabel: 'Main navigation',
    libraryNavLabel: 'Music library',
    closeMobile: 'Close sidebar',
    home: 'Home',
    stats: 'Stats',
    explore: 'Explore',
    together: 'MeloDix Together',
    library: 'Library',
    favorites: 'Favorites',
    playlists: 'Playlists',
    newPlaylist: 'Create new playlist',
    deletePlaylist: (name) => `Delete playlist "${name}"`,
    settings: 'Settings',
    settingsTitle: 'Settings and licenses',
  },
  home: {
    sectionAria: 'MeloDix Home',
    subtitleSuffix: 'Full live streaming',
    yourWrapped: (year) => `Your Wrapped ${year}`,
    refreshMixes: 'Refresh mixes',
    featuredBadge: 'For you · Featured pick',
    play: 'Play',
    pause: 'Pause',
    radio: 'Radio',
    addFav: (title) => `Save "${title}" to favorites`,
    removeFav: (title) => `Remove "${title}" from favorites`,
    moreForYou: 'More for you',
    recommendedTitle: 'Recommended & best for you',
    recommendedSubtitlePersonalized: 'Ranked from your favorites, top artists, and recent plays',
    recommendedSubtitleDefault: 'Top picks right now curated to get you started',
    playAll: 'Play all',
    fromLibrary: 'From your library',
    viewAll: 'View all',
    tracksCount: (count) => `${count} ${count === 1 ? 'track' : 'tracks'}`,
    yourFavorites: 'Your Favorites',
    exploreHits: 'Explore Hits',
    songMixes: 'Song mixes',
    trendingTitle: 'Trending & discoveries',
    spanishMusic: 'Spanish Music',
    exploreAll: 'Explore all',
    reasonTopPlayed: 'Top played',
    reasonFollowedArtist: 'Following',
    reasonFavorite: 'Favorite',
    reasonTopArtist: 'Top artist',
    reasonTopGenre: 'Your genre',
    reasonTrending: 'Top trending',
    reasonMix: 'For you',
    followedArtistsTitle: 'Artists you follow',
    followedArtistsSubtitle: 'More of their tracks appear in your recommendations',
  },
  transport: {
    ariaLabel: 'Playback controls',
    noTrack: 'No track selected',
    pickSong: 'Search or pick a song',
    openLyrics: (title) => `Open cover and lyrics for ${title}`,
    addToPlaylist: (title) => `Add "${title}" to a playlist`,
    shuffleOn: 'Disable shuffle',
    shuffleOff: 'Enable shuffle',
    prev: 'Previous track',
    next: 'Next track',
    play: 'Start playback',
    pause: 'Pause playback',
    repeatLabel: (mode) =>
      `Repeat mode: ${mode === 'off' ? 'off' : mode === 'all' ? 'all tracks' : 'one track'}`,
    seekLabel: 'Playback position',
    openLyricsBtn: 'Open synced lyrics',
    openEqBtn: 'Open equalizer',
    mute: 'Mute audio',
    unmute: 'Unmute audio',
    masterVolume: 'Master volume',
  },
  libraryHero: {
    sectionAria: 'Now playing track',
    play: 'Play',
    pause: 'Pause',
    inPlaylist: 'In playlist',
    addToPlaylist: 'Add to playlist',
  },
  auth: {
    titleSignedIn: 'Your MeloDix account',
    titleSignedOut: 'Account & sync',
    subtitleSignedIn: 'Library and listening stats saved to the cloud',
    subtitleSignedOut: 'Keep your playlists, likes, and stats synced across devices',
    closeAria: 'Close account dialog',
    listenerFallback: 'MeloDix Listener',
    admin: 'Admin',
    syncing: 'Syncing changes...',
    synced: 'Synced to cloud',
    cloudHint:
      'When you install MeloDix on another phone or computer and sign in with this account, your favorites, playlists, and listening history appear right away.',
    linkPasswordLabel: 'Add a password to also sign in with email',
    linkPasswordHint: (email) => `Your current session only uses Google. Create a password for ${email}.`,
    minChars: 'At least 6 characters',
    linkBtn: 'Link',
    signOut: 'Sign out',
    tabLogin: 'Sign in',
    tabRegister: 'Create account',
    displayName: 'Display name',
    displayNamePlaceholder: 'e.g. Alex Rivera',
    email: 'Email address',
    emailPlaceholder: 'you@example.com',
    password: 'Password',
    forgotPassword: 'Create or reset password?',
    connecting: 'Connecting...',
    registerSubmit: 'Create account with email',
    loginSubmit: 'Sign in to my account',
    orDivider: 'or',
    continueGoogle: 'Continue with Google',
  },
  settings: {
    ariaLabel: 'MeloDix Settings',
    searchPlaceholder: 'Search settings...',
    searchLabel: 'Search settings',
    clearSearch: 'Clear settings search',
    systemEyebrow: 'System',
    title: 'Settings',
    categoriesAria: 'Settings categories',
    noMatches: 'No matches',
    sections: {
      general: 'General',
      integrations: 'Integrations',
      playback: 'Playback',
      audio: 'Audio',
      library: 'Library',
      lyrics: 'Lyrics',
      appearance: 'Appearance',
      scrobbler: 'Stats',
      sources: 'Sources',
      about: 'About',
    },
    generalTitle: 'General',
    generalSubtitle: 'Language, startup screen, and sidebar behavior',
    languageTitle: 'App language',
    languageSubtitle: 'Switch MeloDix interface language immediately',
    languageUpdated: (label) => `Language: ${label}`,
    startupViewTitle: 'Startup screen',
    startupViewSubtitle: 'View opened by default when launching MeloDix',
    startupViewToast: (label) => `Startup screen: ${label}`,
    startupHome: 'Home',
    startupExplore: 'Explore',
    startupLibrary: 'Library',
    expandSidebarTitle: 'Expand desktop sidebar',
    expandSidebarDesc: 'Keep navigation labels and playlists visible next to the icons',
    expanded: 'Expanded',
    compact: 'Compact',
    autoLyricsTitle: 'Open artwork & lyrics on play',
    autoLyricsDesc: 'Clicking a song title opens its immersive lyrics view automatically',
    auto: 'Automatic',
    manual: 'Manual',
    resetTitle: 'Reset preferences',
    resetSubtitle: 'Restore default MeloDix appearance and playback settings',
    resetBtn: 'Reset settings',
    resetToast: 'Preferences restored to defaults.',
    appearanceTitle: 'Appearance',
    appearanceSubtitle: 'Visual customization, visualizer, and interface smoothness',
    accentColorTitle: 'App accent color',
    accentColorSubtitle: 'Choose between 6 themes. Glass is translucent and adapts to the playing song colors.',
    primaryTheme: 'Primary',
    aboutTitle: 'About MeloDix',
    aboutSubtitle: 'Version, GNU GPL-3.0 license, and project freedoms',
    aboutVersionLine: (version) => `Version ${version} · GPL-3.0-or-later · Up to date`,
    viewLicense: 'View GPL-3.0 license',
  },
};

export function getTranslations(lang: AppLanguage): TranslationBundle {
  return lang === 'en' ? EN : ES;
}
