# Historial de cambios de MeloDix

## v1.8.0

### Novedades y mejoras
- **Play/Pausa instantáneo en móvil**: respuesta táctil inmediata al soltar el botón (`pointerup` sin retardo de clic sintetizado y sin doble disparo), `touch-action: manipulation`, animaciones GPU más ligeras y aislamiento de botones (`data-no-swipe`) para que un pequeño movimiento del dedo no convierta la pulsación en arrastre.
- **Deslizamiento hacia arriba del mini-reproductor sin parpadeos**: eliminado el redibujado de `border-radius` en cada fotograma, coordenadas subpíxel fluidas con `translate3d`, capa GPU aislada (`backface-visibility` y `contain`), precarga anticipada de la vista de Letras y entrega sincronizada con doble `requestAnimationFrame` + fundido suave para eliminar el pantallazo negro.
- **Optimización de Firebase y seguridad**: consolidación del envío de escuchas por canción/pausa/cierre de pestaña, eliminación de lecturas redundantes en sincronización y salas **Together**, heartbeat reducido y pausado en segundo plano, reglas `firestore.rules` reforzadas y desplegadas, y limitador anti-bots en metadatos del servidor (sin afectar streams ni portadas).
- **Catálogo español restaurado**: regenerado `data/spanish-catalog.json` con 68 artistas, 4.622 lanzamientos y 14.067 pistas únicas.
- **Versión global v1.8.0**: actualizada en `package.json`, `vite.config.ts`, `appUpdate.ts`, `AboutView`, `DownloadsPortalView`, `standaloneApi.ts` y `server.ts`.

## v1.7.0

### Novedades y mejoras
- **Discord Rich Presence (Escritorio — Windows y Linux)**: muestra la canción actual, artista, portada HTTPS, barra de progreso en vivo, estado play/pausa y botones directos en tu perfil de Discord con el **Application ID** oficial de MeloDix integrado por defecto e interruptor en **Ajustes → Integraciones**.
- **Letra Pro (letra por letra)**: animación tipo karaoke a 60 fps por carácter con suavizado por sílabas, soporte para etiquetas LRC mejoradas (`<mm:ss.xx>`) y selector rápido para activarla o desactivarla.
- **Descargas offline reales**: guarda pistas sueltas o álbumes completos en caché local (IndexedDB) junto con portada y letras `.lrc`, con exportación `.lrc` y nueva sección **Descargadas offline** en **Tu biblioteca**.
- **Reproductor deslizante 1:1 en móvil**: el panel de reproducción completa ahora sigue tu dedo en tiempo real en GPU desde el reproductor inferior, con precarga instantánea y detección de velocidad del gesto.
- **Optimizaciones de velocidad**: carga diferida de Firestore (-37,7 % en el peso inicial web, de 578 KB a 360 KB gzip), búsquedas en frío ~30–42 % más rápidas y procesado de **Letra Pro** 3,1× más rápido.
- **Crossfade real entre canciones**: fundido suave de salida y entrada configurable de 0 a 12 s en **Ajustes → Audio**.
- **Normalización de volumen y salto de silencios**: compresor dinámico suave Web Audio para equilibrar volúmenes y detección automática de silencios finales en pistas locales.
- **Ecualizador de 10 bandas + AutoEQ**: control de 31 Hz a 16 kHz con 8 preajustes y 20 perfiles de compensación por auriculares buscables.
- **Traducción y romanización de letras**: botones **Traducir** y **Romanizar** directamente en la vista de Letras con caché local y por servidor.
- **Importar playlists de Spotify y Apple Music**: pega enlaces públicos de playlists o álbumes de Spotify, Apple Music o YouTube Music para resolver las canciones automáticamente.
- **Fondos animados tipo Canvas**: aura visual fluida reactiva al ritmo y a los colores de la portada en Letras (activable o desactivable desde el menú de Letras o Ajustes).
- **Ajuste de desfase de letra (`±0.5 s`)**: adelanta o retrasa las letras sincronizadas por canción (guardado automáticamente en tu dispositivo).
- **Búsqueda por letra**: nuevo modo **Buscar por letra** en **Explorar** para encontrar canciones escribiendo un verso y ver la línea coincidente.

## v1.6.0

### Novedades y mejoras de rendimiento
- **Búsquedas más rápidas**: reducido el tiempo de espera del autocompletado (120 ms → 75 ms), ajustados los tiempos límite de proveedores externos para evitar bloqueos lentos y añadida caché HTTP (`Cache-Control`).
- **Apertura instantánea de álbumes**: nueva caché en servidor para álbumes de catálogo externo (`albumCache` de 15 min + deduplicación de peticiones en vuelo) y precarga en segundo plano de las vistas de álbum, artista y reproductor tras la animación inicial.
- **Entrada a la aplicación más veloz**: carga no bloqueante de tipografías de Google Fonts y reducción de peso total del paquete web (**8,54 MB → 2,75 MB**, -67,8 %) manteniendo todas las animaciones y transiciones intactas.
- **Transición fluida del mini reproductor**: al deslizar hacia arriba ahora se despliega una vista de reproducción completa con fondo difuminado, portada escalable y controles progresivos.
- **Widgets de Android más fluidos**: **MeloDix Onda** mantiene su mismo diseño con 20 fotogramas suaves (110 ms) y sincronización de estado más rápida; se elimina el 4.º widget de la vista previa para dejar una selección limpia de 3 widgets (Studio, Vinilo y Onda).

## v1.55.0

### Novedades y mejoras
- **Última canción al abrir la app**: cada vez que entras a MeloDix vuelve a aparecer la última canción que estabas escuchando, cargada y en pausa lista para pulsar Play.
- **Sincronización completa de ajustes en tu cuenta**: el tema de color, la estación, el idioma, la configuración de letras, la vista inicial y el resto de preferencias se guardan ahora en la nube y se restauran al iniciar sesión en cualquier dispositivo.
- **Widgets de Android renovados**:
  - **MeloDix Onda**: nuevo diseño de cápsula de cristal líquido con burbujas animadas en 3D.
  - **MeloDix Retro**: sustituye a MeloDix Pulso con estética retro verde lima y el emblema metálico «M» de MeloDix.
  - **Selector de widgets mejorado**: ahora muestra vistas previas reales de cada widget en lugar de cuadrículas genéricas.

### Correcciones
- **Siguiente canción en segundo plano**: corregido el fallo que detenía la reproducción al finalizar una pista en segundo plano; ahora continúa con la siguiente de la lista o una aleatoria según el modo activo.
- **Mini reproductor sin tope superior**: eliminado el límite vertical que impedía arrastrar el mini reproductor hasta la parte superior de la pantalla.
