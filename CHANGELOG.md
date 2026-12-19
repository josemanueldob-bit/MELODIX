# Historial de cambios de MeloDix

## v1.7.0

### Versión
- Actualización de la versión del proyecto a **v1.7.0**.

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
