# Historial de cambios de MeloDix

## v2.5.3

### Corregido
- **Canción reiniciándose al cambiar de pestaña**: En navegadores de escritorio ya no se fuerza el cambio de YouTube a audio directo al ocultar la pestaña, evitando cortes y reinicios innecesarios.
- **Traspasos a audio directo desde el segundo exacto**: Tanto en primer plano como en segundo plano (móvil), `tryUpgradeToDirectStream()` conserva la posición con `pendingSeekTarget`, espera a `loadedmetadata` antes de llamar a `play()` y pasa `&startSec=` en streams de SoundCloud (manteniendo conectado el ecualizador Web Audio).
- **Reinicio solo al llegar al final real**: `loadTrack()` ya no utiliza heurística de proximidad al final y solo reinicia a `0:00` cuando la pista ha terminado de verdad (`ended`).

## v2.5.2

### Corregido
- **Repetir canción (`repeatMode === 'one'`) y bucles de 1 tema**: Al terminar una pista, el reproductor volvía a llamar a `play()`/`resume()` sin reiniciar la posición a `0:00`, dejando ExoPlayer nativo, el iframe de YouTube o streams con offset detenidos al final. Nuevo método `replayCurrentTrack()` que reinicia limpiamente desde `0:00` en todos los modos (nativo, stream remoto, local, YouTube y synth), también al cambiar de vista.

### Mejorado
- **Carga más rápida en móvil y APK Android**: Reducida la ráfaga simultánea en `/api/music/yt-stream` y `resolveYouTubeAudioStream` (ahora compiten primero los **3 clientes InnerTube más rápidos** con fallback a los restantes y sin lanzar IDs alternativos en paralelo, evitando saturar datos móviles y el puente `CapacitorHttp`).
- **Menos fallos en frío y timeouts adaptados a 4G/5G**: Espera breve de hasta `600 ms` para el primer `visitorData` en arranque en frío, timeouts de cliente InnerTube ampliados a `2200 ms` y tope de resolución en `/api/music/resolve` ajustado (`2200 ms` normal / `2800–3000 ms` señal débil).
- **Respaldo directo más rápido en web móvil**: Prefetch del stream directo de respaldo adelantado de `1500 ms` a `700 ms` tras iniciar la reproducción en primer plano.

## v2.5.1

### Mejorado
- **Arranque instantáneo al abrir artistas, álbumes y cola**: Nuevo modo `prefer: 'yt'` en `POST /api/music/resolve-batch` que preresuelve en lote el `ytVideoId` oficial de las canciones de catálogo en segundo plano. En pruebas reales (12 temas de Quevedo sin `ytVideoId`): **12/12 en 861 ms (72 ms/pista)** en frío y **14 ms (1,2 ms/pista)** en caché.
- **Respuesta inmediata desde YouTube Music**: Eliminada la espera adicional de 60 ms tras encontrar un tema oficial y priorización de JioSaavn / YouTube Music sobre SoundCloud tanto en `/api/music/resolve` como en resolución por lotes.
- **Precalentamiento más rápido y cola ligera**: El reproductor de YouTube en web se precalienta a los `300 ms` (antes `1800 ms`) y en primer plano la cola siguiente concentra la búsqueda de stream directo en la pista inmediata mientras el resto se preresuelve en lote.

### Corregido
- **Eliminados remixes, mashups y subidas DJ no oficiales en SoundCloud**: Filtrado estricto sobre título, autor, género, etiquetas y descripción; bloqueo de mashups ` x `, pistas no verificadas con `< 500` reproducciones y diferencias de duración excesivas; caché negativa de búsquedas en SoundCloud (`10 min`) y renovación de caché local a `melodix_resolved_cache_v4` para limpiar IDs antiguos (*Jukiar*, *Clarent - LOVE*, *TUCHAT*, *LA GRACIOSA*).
- **Parámetro de colaboradores en descargas offline**: Corregido `collaborators` → `collab` al resolver pistas en `offlineCache.ts`.

## v2.5.0

### Mejorado
- **Resolución por lotes y descargas offline mucho más rápidas**: Nuevo endpoint `POST /api/music/resolve-batch` que preresuelve hasta 25–30 canciones en una sola petición (reduciendo drásticamente el riesgo de límite de tasa en álbumes y playlists) y descargas paralelas de **3 pistas simultáneas** con progreso real agregado. En pruebas reales: resolución media bajó de **374 ms a 97 ms/canción** (~**3,8× más rápido**) y **8 ms** en caché para un lote de 18.
- **SoundCloud HLS paralelo**: Precarga en ventana deslizante de **6 segmentos simultáneos** en `/api/music/sc-stream`, manteniendo reproducción inmediata y seek exacto (`HTTP 206`).
- **Limpieza inteligente de títulos de catálogo**: Eliminación de sufijos de edición/ruido (`(Remasterizado 2024)`, `(En Directo)`, `(Ao Vivo)`, `(A COLORS SHOW)`, giras y créditos `feat.`) al resolver flujos, mejorando coincidencias sin perder seguridad frente a variantes no pedidas (`Remix`, `Slowed`, `En Directo`, `Ao Vivo`).

### Corregido
- **Catálogo español completo y portadas de Wrapped**: Regenerado `data/spanish-catalog.json` (68 artistas, 4.631 lanzamientos y 14.072 pistas únicas) y corregidas las rutas de portadas de respaldo en Wrapped.
- **Publicación de escritorio en GitHub Releases**: Subida secuencial mediante `gh release upload --clobber` con timeout de **180 s**, hasta **3 reintentos** por archivo y límite de **15 minutos** por job para evitar cuelgues al publicar los instaladores.
- **Traducción de letras ante límites de proveedor**: `/api/music/lyrics/translate` devuelve ahora `HTTP 429` con mensaje claro en español cuando el servicio externo está saturado.

## v2.4.3

### Novedades
- **Agenda compartida de identificadores permanentes (`/trackDirectory`)**: Las cuentas verificadas comparten automáticamente los IDs permanentes de cada canción (YouTube, SoundCloud, JioSaavn y Audius — nunca archivos de audio ni enlaces caducables) para saltarse la búsqueda en todos los dispositivos y usuarios. Caché local de 14 días y consulta a Firestore limitada a 300 ms para no frenar nunca la reproducción.

### Corregido
- **SoundCloud restaurado en el APK de Android**: La obtención de `client_id` enviaba cabecera móvil y recibía HTML sin scripts; ahora usa cabecera de escritorio para resolver SoundCloud correctamente desde el móvil.
- **Desincronización entre notificación de Android y pantalla de la app**: La notificación dejaba de mostrar progreso ficticio cuando ExoPlayer aún estaba cargando o atascado (ahora reporta `STATE_BUFFERING` con velocidad `0` hasta que suena audio real), el temporizador de progreso vuelve a activarse siempre al entrar en `STATE_READY` y sigue activo para que la barra dentro de la app no se quede en `0:00`.
- **Recuperación automática ante audio congelado en Android**: Nuevo vigilante nativo de 6 segundos que reintenta la pista saltando la caché local si el tiempo no avanza y avisa a la app para cambiar de fuente al instante si sigue bloqueada.

### Mejorado
- **Modo carretera / poca cobertura (2–3 rayas)**: Calidad automática baja antes a **96 kbps** (~12 KB/s) cuando flaquea la señal o hay microcortes; tiempos de resolución adaptativos (sigue siendo **< 1 s** con buena señal, y da hasta **2,2–2,6 s** cuando la cobertura es débil para no cortar la búsqueda antes de tiempo); precarga ligera de **2 canciones por delante** también en datos móviles/2G–3G (con 28 s de margen de descarga); y en Android ExoPlayer buffer adelantado de hasta **2 minutos**, 2,5 s de colchón tras cada microcorte, timeouts HTTP ampliados (`10/22 s`) y vigilante/reintentos reforzados para aguantar túneles y cambios de antena.
- **Arranque mucho más rápido en el APK y en el servidor**: Tope global de 950 ms dentro del resolvedor nativo del dispositivo (eliminando esperas en cadena entre proveedores), carrera simultánea de los 5 clientes de YouTube en lugar de dos tandas y salto completo de búsqueda cuando ya existe `ytVideoId`, `scTrackId` o `audiusId` (en pruebas reales: *Vívelo* de SFDK baja de 420 ms a 4 ms en servidor y de 450 ms a 90 ms en APK; < 1 ms con Audius).

## v2.4.2

### Mejorado
- **Arranque por debajo de 1 segundo en el servidor**: Tope estricto de 850 ms en `/api/music/resolve` compitiendo en paralelo entre JioSaavn, YouTube Music, SoundCloud y Audius, con enriquecimiento en segundo plano para dejar las siguientes reproducciones en caché (< 30 ms). En pruebas con 500 canciones: **0 por encima de 1 s** tanto en frío (media 305,6 ms) como en caché (media 3,1 ms).
- **Audio móvil inmediato**: Desbloqueo síncrono del reproductor en el toque inicial con WAV silencioso seguro, tope de 900 ms en `prefer=stream` antes de saltar al fallback en móvil y espera de recuperación de YouTube reducida (`3,2/4,8 s`).
- **Tiempos de espera en SoundCloud y caché negativa corregidos**: Timeout por segmento de `sc-stream` bajado a 3 s, eliminación del envenenamiento de caché negativa ante tiempos de espera agotados, ejecución del límite de tiempo dentro de la cola de concurrencia y seguimiento consistente de disponibilidad en JioSaavn.

## v2.4.1

### Corregido
- **Audio en móvil y Safari/iOS totalmente fiable**: Se evita el silencio al cambiar de canción en segundo plano manteniendo un único reproductor ya desbloqueado por el usuario en navegadores móviles (en lugar de cambiar a un deck secundario sin gesto previo), se elimina el silenciamiento residual durante precargas y se sincronizan siempre silencio y velocidad tras cada recarga, reintento, cambio de red o vuelta al primer plano.
- **Compatibilidad `HEAD` y `Range: bytes=0-1` en el proxy de audio**: `/api/music/sc-stream` responde ahora con `206` y tamaño exacto ante sondas iniciales de iOS/Safari (almacenando el fMP4 en paralelo en RAM para seek instantáneo) y atiende peticiones `HEAD` sin descargar la pista entera. `/api/music/stream` ignora sondas de 2 bytes para no contaminar la caché de inicio, valida los rangos recibidos, reintenta si falla la continuación del audio y corta limpiamente para evitar finales falsos a los 10 segundos.
- **Bajada de bitrate y precarga web corregidas**: El ajuste automático de calidad y la bajada de bitrate (`320 → 160 → 96 kbps`) funcionan también sobre rutas proxeadas `/api/music/stream?url=...`, la precarga en web descarta enlaces firmados no reproducibles de YouTube cacheados desde la app nativa y los fallos al adelantar antes de cargar metadatos quedan protegidos.

### Mejorado
- **Ambientes estacionales mejorados**: Invierno cuenta ahora con 26 copos de nieve en varias capas con caída y balanceo continuos, y Verano incorpora palmeras articuladas que se mecen suavemente con el viento.

## v2.4.0

### Mejorado
- **Segundo plano y primer segundo más rápidos y fiables**: Las canciones activas en YouTube pasan de forma proactiva a audio directo antes de salir de la app o apagar la pantalla (sin cortes al cambiar cuando ya hay audio cargado), también en pestañas ocultas de escritorio. Además se corrige el enfriamiento erróneo de SoundCloud ante búsquedas sin coincidencia y se pre-calienta el stream directo en paralelo en el servidor.
- **Búsqueda instantánea en SoundCloud y caché negativa**: Soporte de seek por segmento (`?startSec=`) en `sc-stream` para adelantar o retroceder desde el primer segundo, cachés negativas temporales para pistas sin respaldo directo y límites de concurrencia más manejadores globales en el servidor.
- **Catálogo español completo**: Generado `data/spanish-catalog.json` (68 artistas, 4.636 lanzamientos y 14.090 canciones únicas) y eliminado material de captura sin uso del repositorio.

### Seguridad
- **Protección de rutas y proxy de portadas**: Verificación de sesión y límites por IP en la sincronización de catálogos y traducción de letras; proxy de portadas endurecido frente a redirecciones y direcciones internas (tope de 5 MB, rechazo de SVG y CORS acotado); cabeceras estándar de seguridad y `X-Powered-By` desactivado.
- **Vinculación con TV y reglas de base de datos reforzadas**: Verificación criptográfica real RS256 de tokens de Google en `/api/tv-auth` con bloqueo tras 5 intentos fallidos por sesión y límites por IP, más validación de URLs seguras y usuarios verificados en `firestore.rules`.

## v2.3.3

### Novedades
- **Detección automática de auriculares para AutoEQ + OPPO Enco Buds Pro**: En el APK de Android (vía `AudioManager` / `AudioDeviceCallback`, sin permisos extra de Bluetooth) y en navegadores compatibles, MeloDix detecta los cascos Bluetooth, USB o por cable conectados y aplica automáticamente su curva AutoEQ. Incluye el nuevo perfil **OPPO Enco Buds Pro**.

### Mejorado
- **Arranque mucho más rápido en móvil y Android APK**: Carrera en paralelo desde el primer instante entre los 3 clientes principales de YouTube, IDs alternativos, JioSaavn y SoundCloud (sin esperas en cadena); prioridad a streams progresivos frente a `.m3u8` (ventana de 350 ms); precalentamiento de `visitorData`, `client_id` de SoundCloud (con caché persistente) y `SimpleCache` al abrir la app; reutilización de conexiones HTTP y buffer inicial más ágil en ExoPlayer (350 ms, manteniendo el buffer largo de 90 s); pre-resolución ligera de enlaces en las primeras canciones visibles de Inicio y listas (sin gastar datos descargando audio fuera de Wi-Fi); y caducidad más precisa de URLs firmadas de YouTube (4,5 h).
- **Barra de reproducción más limpia en escritorio**: Deja visibles solo **Letras**, **Ecualizador**, **Más opciones (`⋯`)** y **Volumen**, agrupando **Cambiar versión o fuente** (con etiqueta de calidad), **Iniciar radio similar**, **Temporizador de apagado** (con punto indicador cuando está activo) y **No me interesa** en un menú desplegable.

## v2.3.2

### Novedades
- **DSP completo nativo en Android (ExoPlayer)**: **Bass Boost**, **Claridad vocal**, **Balance L/R**, **Modo Mono** y **Crossfeed suave** (filtro paso bajo IIR de 700 Hz sin asignaciones de memoria por frame) ahora funcionan directamente dentro del motor nativo `MeloDixMediaService` mediante un `AudioProcessor` estéreo propio y ecualización/bajos integrados. Se mantiene salida PCM compatible (`setEnableFloatOutput(false)`) para evitar fallos del ecualizador en móviles Xiaomi/MIUI/MediaTek.
- **Regresa el widget MeloDix Retro («la máquina») en Android**: Restaurado como 4.º widget nativo junto a Studio, Vinilo y Onda, con consola pixel-art verde lima, pantalla CRT, ecualizador segmentado, barra de progreso dorada, cruceta (anterior), botón dorado (reproducir/pausa), avance rápido (siguiente) y vista previa real en el selector.
- **Controles de sonido rápidos y perfiles por dispositivo**: Nuevos mandos de **Bass Boost**, **Claridad vocal**, **Balance L/R**, **Modo Mono**, **Crossfeed suave** para auriculares y combos con un toque (**Auriculares**, **Coche**, **Altavoz**, **Noche** + perfiles propios guardables).
- **Etiqueta real de calidad en el reproductor**: Muestra exactamente qué formato está sonando (`AAC 320`, `AAC 160 · SC`, `MP3 · SC`, `YT Audio`) y avisa en ámbar si la calidad se ajustó temporalmente por cobertura o cortes de red.
- **Selector manual «Cambiar versión o fuente»**: Consulta en paralelo YouTube Music, YouTube, JioSaavn, SoundCloud y Audius y te deja cambiar de versión o fuente en un toque manteniendo el segundo exacto de reproducción.
- **Ruta `/api/music/sources` en servidor**: Devuelve candidatos verificados y etiquetados (`Audio de estudio`, `Stream directo`, `Videoclip`, `Letra`) filtrando covers, karaoke, instrumentales, directos y remixes no solicitados.

### Mejorado
- **Procesamiento real de audio en SoundCloud y streams propios (web y PC)**: El ecualizador de 10 bandas, AutoEQ, Bass Boost, Claridad vocal, Balance L/R, Mono, Crossfeed, limitador, nivelado de volumen, salto de silencios y visualizador ahora actúan también sobre `/api/music/sc-stream` y `/api/music/stream` en escritorio y web (en navegador móvil se mantiene salida directa para proteger el segundo plano).
- **Mayor bitrate real en Wi-Fi**: Prioriza `AAC 160` en SoundCloud (`hls` MP4 `sq`) por encima de MP3 estándar cuando hay buena conexión, manteniendo el formato más ligero solo en ahorro de datos o mala cobertura.
- **Prioridad al audio de estudio frente a videoclips**: Tanto la resolución automática (`/api/music/resolve`) como las alternativas priorizan canales `Topic` y pistas `Official Audio` / `Audio Oficial` por encima de videoclips con intros habladas.
- **Reproducción más estable con circuit breaker y calidad adaptativa**: Los proveedores que fallan dos veces seguidas entran en pausa temporal (90 s) en servidor y cliente; los microcortes repetidos (`waiting` / `stalled`) bajan automáticamente la calidad en modo automático (`160` / `96 kbps`) antes de que la canción se detenga.
- **Salto de silencios y nivelación en el plan B**: `skipSilence` queda activado por defecto e incluye recorte del silencio inicial (primeros 8 s) y final en pistas analizadas por Web Audio; además se aplica compensación de volumen por proveedor en SoundCloud, Audius y JioSaavn y nivelación suave RMS cuando falta `loudnessDb`.

### Corregido
- **Duración exacta en respaldos SoundCloud y Audius**: Reducido el margen máximo de duración de `48 s` a `22–25 s`, ampliados los filtros de versiones alteradas y reutilizada la duración en caché (`resolvedMediaCache`) al pedir `prefer=stream` para evitar versiones incorrectas o alargadas.
- **Failover más rápido en navegador**: Evita consultas redundantes a `prefer=stream` cuando la pista ya falló en un proveedor directo y pasa inmediatamente a probar copias alternativas verificadas.

## v2.3.1

### Corrección crítica de audio en YouTube Music y segundo plano
- **Eliminados los clientes de YouTube caducados (HTTP 400)**: actualizados `IOS 19.45.4` y `ANDROID 19.29.37` (que ya devolvían HTTP 400) a `ANDROID_VR 1.61.48`, `IOS 20.10.4`, `ANDROID 20.10.38` y respaldo `MWEB`.
- **Respaldo automático con IDs alternativos**: si falla el vídeo principal (por ejemplo en pistas solo disponibles en YouTube como «Quiero más»), MeloDix prueba automáticamente las copias verificadas alternativas (`altYtVideoIds`) y la búsqueda multi-proveedor antes de caer al reproductor web.
- **Ruta `/api/music/yt-stream` añadida en servidor**: garantiza respuestas JSON consistentes tanto en el modo empaquetado como en web/servidor.
- **ExoPlayer actualizado y caché HLS segura**: `User-Agent` nativo alineado a `ANDROID_VR 1.61.48` y exclusión automática de listas `.m3u8` en `SimpleCache` para evitar manifiestos caducados en segundo plano.
- **Validación simétrica de variantes**: si pides *remix*, *en vivo* o *acústico*, acepta equivalentes exactos (ES/EN) pero sigue rechazando versiones no pedidas (*slowed*, *reverb*, *karaoke*, *cover*, *instrumental*) o sustituciones por versión de estudio.

## v2.3.0

### Audio en segundo plano y datos móviles más sólidos
- **Reconexión nativa de red (`NetworkCallback`)**: si pierdes cobertura o cambias de Wi-Fi a 4G/5G con la pantalla apagada, el servicio Android retoma ExoPlayer al instante en cuanto vuelve la red.
- **Caché nativa en disco (`SimpleCache` de 100 MB)** y buffers ampliados (15 s / 90 s): los reintentos reutilizan lo ya descargado para reducir cortes y gasto de datos; a partir del segundo reintento salta la caché por si un fragmento quedó caducado o corrupto.
- **Reintentos en segundo plano con respaldo AAC**: conserva siempre el identificador exacto de YouTube aunque la pantalla esté apagada y cambia automáticamente de Opus a AAC si el primer formato falla.

### Calidad de sonido Pro
- **Prioridad Opus (~160 kbps) y calidad adaptativa en YouTube Music**: elige Opus 251 con buena señal y baja automáticamente a un bitrate más ligero (96–160 kbps) cuando hay mala cobertura.
- **Ecualizador, BassBoost y normalización real nativos en Android**: conectados directamente al `audioSessionId` de ExoPlayer usando el `loudnessDb` real de cada canción, con perfiles de dinámica (**Suave / Normal / Potente**) y preamp automático anti-distorsión.
- **Atenuación segura en Xiaomi/MIUI/HyperOS**: el ajuste negativo de volumen se aplica de forma directa en ExoPlayer y `LoudnessEnhancer` queda reservado exclusivamente para refuerzo positivo (`0..500` mB).

### Coincidencia exacta de canciones
- **Cero resultados inventados**: eliminados los respaldos inseguros que devolvían el primer resultado sin verificar (`ytSongs[0]` / `allowed[0]`).
- **Filtro estricto de variantes no deseadas**: rechaza versiones `slowed`, `reverb`, `nightcore`, `sped up`, `karaoke`, `instrumental`, `8D`, `cover`, `live`, `acoustic`, `remix`, `mashup`, `bootleg` o `sin voz` salvo que el título original las pida explícitamente.

## v2.2.2

### Cambio instantáneo entre canciones (gapless)
- **Doble reproductor `<audio>` en web y escritorio**: precarga y decodifica la siguiente canción en un segundo reproductor en espera para cambiar casi al instante sin resetear la fuente, manteniendo intacto el comportamiento en segundo plano.
- **Cola nativa precargada en Android (ExoPlayer)**: añade la siguiente pista directamente a la cola del reproductor nativo antes de que termine la actual para transiciones prácticamente sin silencio tanto al finalizar la canción como al pulsar siguiente (compatible con APK anteriores).
- **Respeto a Repetir una y ahorro de datos**: limpia automáticamente la pista en espera cuando activas «Repetir una» o cuando el ahorro de datos desactiva la precarga.

## v2.2.1

### Actualizador integrado en Android
- **Descarga e instalación directa dentro del APK**: al salir una nueva versión en Android, MeloDix la descarga dentro de la propia app con barra de progreso y abre automáticamente el instalador del sistema (actualiza encima sin perder tus datos).
- **Gestión guiada del permiso de instalación**: si Android aún no ha dado permiso para instalar apps desconocidas, te lleva al ajuste y conserva el APK ya descargado para continuar al instante.
- **Compatibilidad con versiones anteriores**: los APK antiguos sin este módulo siguen pudiendo actualizarse desde el navegador con normalidad.

### Audio en segundo plano y gestos
- **Resolución paralela más rápida**: busca copias de respaldo en JioSaavn, SoundCloud y Audius en paralelo para mejorar la reproducción al cambiar de app o bloquear el móvil.
- **JioSaavn migrado a servidor activo y TTL en fallos**: evita bloqueos permanentes de pistas tras un corte de red puntual.
- **Gestos móviles afinados**: excluye los botones del inicio del arrastre y liquida cualquier animación pendiente cuando la app pasa a segundo plano.

## v2.2.0

### Reproducción en segundo plano y precarga inteligente
- **Precarga de las próximas 3 canciones de la cola**: deja resueltas y listas en memoria las siguientes pistas (con audio completo en Wi-Fi y solo 1 pista ligera en datos móviles) para evitar esperas y cortes al cambiar de app o bloquear la pantalla.
- **Relevo directo y salto automático sin silencios**: al salir de la app se cambia a audio directo y, si una pista no tiene copia reproducible o tarda demasiado, salta limpiamente a la siguiente sin quedarse muda.
- **Favoritas automáticas en caché Wi-Fi (opcional)**: nuevo ajuste en Configuración para ir guardando en caché hasta 15 favoritas únicamente cuando estás en Wi-Fi, sin consumir datos móviles.

### Fluidez móvil
- **Gestos del reproductor móvil más rápidos y suaves**: menor latencia al iniciar el arrastre y transiciones más ligeras al subir y bajar la hoja.

## v2.1.0

### Descargas y APK de móvil
- **Descarga correcta del APK universal de móvil**: corregido el selector en servidor, portal de descargas y actualizador para entregar siempre `MeloDix.apk` (~12 MB) en teléfonos y tablets, manteniendo `MeloDix-TV.apk` (~9,7 MB) separado para Smart TV.

### Navegación y reproductor más fluidos
- **Reproductor móvil con física natural**: movimiento 1:1 más suave al subir, bajar o arrastrar el reproductor, con respuesta inmediata al tacto y transiciones más limpias.
- **Memoria de scroll al volver atrás**: al salir de un álbum de vuelta al perfil del artista (o al usar las flechas atrás y adelante), la app regresa exactamente al punto donde estabas en lugar de volver al principio.
- **Transiciones suaves entre vistas**: abrir álbumes, artistas, playlists y explorar ahora tiene una entrada rápida y ligera.
- **Indicador de carga en la barra de progreso**: cuando una canción tarda en arrancar o se está cargando, la barra de progreso muestra un brillo animado para indicar el progreso de carga.
- **Título limpio en ventana y pestaña**: el título de la pestaña web y de la app de escritorio se muestra siempre como `MeloDix`.

## v2.0.0

### Tarjetas para compartir y Wrapped
- **Compartir en Historia (9:16) y Post (4:5)**: genera tarjetas visuales listas para Instagram, WhatsApp o guardar en PNG de tu resumen **Wrapped**, tu **Artista #1** o **cualquier canción** directamente desde el menú de Reproduciendo.

### Experiencia de audio Pro
- **Temporizador de apagado en móvil y ordenador**: elige 5, 10, 15, 30, 45 o 60 minutos —o «Al terminar esta canción»— con una bajada suave de volumen de 12 segundos antes de pausar, accesible desde la barra inferior en escritorio y desde el menú del reproductor.
- **Crossfade y normalización integrados**: el fundido suave entre canciones y el igualador de volumen conviven sin cortes con el temporizador de apagado.

### Gestos y arranque ultrarrápido
- **Deslizar para cambiar de canción en el mini-reproductor móvil**: desliza hacia izquierda o derecha para pasar a la siguiente o anterior pista con respuesta táctil suave, sin interferir con el deslizado hacia arriba para abrir el reproductor.
- **Inicio más ligero y fluido**: carga diferida de Explorar y de los nuevos modales, además de transiciones optimizadas en letras e inicio para consumir menos batería.

## v1.9.9

### Actualizador automático mejorado
- **Actualización integrada en Windows**: la app de escritorio ahora descarga la nueva versión dentro de la propia ventana con barra de progreso, ejecuta el instalador y se cierra sola para actualizarse de verdad sin quedarse en bucle.
- **Aviso inteligente en web y móvil**: comprueba si ya hay una nueva versión web antes de descargar, muestra el tamaño real de cada plataforma (en lugar del tamaño del APK en Windows) y muestra pasos claros en Android para instalar el APK encima sin perder datos.
- **Notas más limpias**: se ocultaron los nombres de archivo repetidos en el aviso de actualización para dejar el resumen más claro.

### Fluidez del reproductor en móvil
- **Deslizar arriba y abajo sin tirones**: se eliminaron los bloqueos y parones en la animación del reproductor móvil y se blindaron los gestos táctiles para que la pantalla nunca se quede pillada a mitad de camino.

## v1.9.8

### Wrapped con música en todas las pestañas y sin parpadeos en móvil
- **Música real en todas las pestañas del Wrapped**: ahora cada capítulo (Portada, Artista, Minutos, Canción, Ritmo, ADN y Tarjeta) reproduce música automáticamente en móvil y en la vista «Ver todo», con un botón de sonido en la cabecera y una barra inferior flotante para pausar, reanudar o cambiar de pestaña con el pulgar.
- **Fin del parpadeo en móvil**: se eliminó el redibujo continuo de la barra de progreso y los filtros pesados de fondo, se pasaron las transiciones a GPU (`opacity` y `transform`) y se precargan las portadas para evitar pantallazos al cambiar de tarjeta.
- **Diseño mejorado**: contador animado de minutos, ecualizador en vivo sobre la canción que está sonando, vinilo sincronizado con la reproducción, dial de 24 horas con marcas horarias, ranking de géneros numerado y controles más cómodos en pantalla táctil.

### Móvil, TV y despliegue
- **Reproducción en segundo plano más fiable en móvil**: mantiene el audio activo entre canciones sin perder el foco y continúa automáticamente al terminar cada pista.
- **Recogida fluida del reproductor móvil**: al deslizar hacia abajo el panel de Reproduciendo, se funde y encoge suavemente mientras sube el mini-reproductor inferior.
- **Modo TV y GitHub Pages**: se retiró el mando remoto por QR del Modo TV (manteniendo el inicio de sesión por QR) y se corrigió el flujo automático de despliegue de GitHub Pages.

## v1.9.7

### Modo TV bloqueado en Smart TV y optimización de rendimiento
- **Bloqueo real en Smart TV**: cuando la app se abre en una televisión, el Modo TV queda bloqueado y no se puede salir (se ocultan los botones «Salir TV» y «Todos los ajustes», se desactiva la salida con Escape/Atrás desde Inicio y se impide navegar fuera del Modo TV). En ordenador y móvil se puede entrar y salir normalmente.
- **Mucho más fluido en TVs con pocos recursos**: el reloj de reproducción se aisló del resto de la vista para evitar redibujos continuos, se añadió carga diferida de portadas, transiciones por GPU y un interruptor en **Ajustes de TV** para activar o desactivar los videoclips de fondo (guardado en el dispositivo).
- **Mando a distancia y navegación D-Pad mejorados**: soporte ampliado para Samsung Tizen, LG webOS y Android TV (Atrás, Play/Pause, Play, Pause, Stop, Siguiente/Anterior, Avanzar/Retroceder 10 s y Silenciar con aviso visual en pantalla), navegación real dentro de las barras de progreso y volumen, memoria de foco al volver de una playlist o de Reproduciendo, trampa de foco en Ajustes y foco inicial + botón Atrás en el inicio con QR.
- **Experiencia de salón mejorada**: bloqueo para que la pantalla no se apague mientras suena música, desplazamiento sutil del badge en reposo para evitar quemados en OLED, márgenes de seguridad contra overscan en Smart TV, búsquedas recientes guardadas, cancelación de búsquedas antiguas y corrección del contador de colecciones en Biblioteca.

## v1.9.6

### Modo TV y APK para Android TV / Google TV
- **Nuevo Modo TV (experiencia de 10 pies)**: interfaz pensada para el salón, accesible desde el botón **Modo TV** en la barra lateral o abriendo `/tv` o `?tv=1`. Se activa automáticamente en el APK de TV y navegadores de Smart TV.
- **Control total con mando (D-Pad)**: navegación espacial por flechas, `Enter` para seleccionar, `Espacio` para reproducir/pausar, `Esc` para volver y teclas multimedia del mando.
- **Teclado en pantalla**: busca canciones, artistas y álbumes directamente desde el mando a distancia sin necesitar teclado físico.
- **Escenario Reproduciendo y Modo Ambiente**: carátula grande, fondo adaptativo al color de la portada, visualizador de espectro, letras karaoke sincronizadas a tamaño salón y salvapantallas automático tras inactividad.
- **APK específico para Android TV / Google TV**: nuevo flujo automático en GitHub Actions (`build-android-tv-apk.yml`) con soporte Leanback, banner 16:9 oficial y pantalla horizontal bloqueada.

## v1.9.5

### Playlists y descargas sin conexión
- **Ordena tus playlists manteniendo pulsado**: dentro de cualquier playlist, mantén pulsada una canción para arrastrarla y moverla de sitio, con vibración suave, desplazamiento automático y guardado en tu cuenta si has iniciado sesión.
- **Descarga playlists desde la biblioteca (móvil)**: mantén pulsada la portada de una playlist (o de **Mis favoritos**) en tu biblioteca para descargarla completa y escucharla sin conexión. Verás el progreso con opción de cancelar y una marca verde cuando todas las canciones estén guardadas.
- **Reproducción aleatoria en tus listas**: dentro de cada playlist y de **Mis favoritos** ahora tienes botones directos de **Reproducir**, **Reproducir aleatoria** y **Descargar offline**.

### Nuevos Ajustes en móvil
- **Diseño renovado por secciones**: los ajustes en móvil ahora se ven como una app nativa, con tarjeta de perfil, bloques claros (*Cuenta*, *Audio y reproducción*, *Descargas y almacenamiento*, *Preferencias* e *Información*), interruptores y menús desplegables inferiores adaptados al color de tu tema.
- **Control real del almacenamiento**: nueva barra visual con el espacio usado por descargas offline y caché temporal, junto al botón **Borrar caché**.
- **Tema Cristal corregido**: los menús y ventanas que se abren dentro de Ajustes y Biblioteca ya no se ven transparentes ni se superponen con el mini-reproductor.

### Fluidez, reproductor y limpieza visual
- **Adelantar y pausar sin saltos visuales**: al mover la barra de progreso (tanto en la vista de Letras como en la barra inferior) o al pausar, el tiempo y la letra ya no rebotan atrás y adelante.
- **Subida del reproductor móvil más fluida y sin parpadeos**: el gesto sigue al dedo desde el primer momento sin tirones ni destellos al abrir el fondo animado.
- **Inicio más limpio**: se eliminaron la barra de filtros por género, la etiqueta «Streaming completo en vivo» y los selectores de ánimo y variedad de Inicio (la variedad sigue disponible en el reproductor).

## v1.9.4

### Fluidez, batería y scroll en móvil
- **Scroll mucho más suave**: eliminados los desenfoques de cristal repetidos en **Ajustes** y aligerados en **Letras** manteniendo el mismo aspecto oscuro translúcido.
- **Menos trabajo cada segundo**: el reloj de la canción se separó del resto de la aplicación para que Inicio, Explorar, tus listas y el menú no se repinten cada segundo mientras suena música (solo se actualizan la barra de progreso, el contador, el visualizador y la letra cuando está visible).

### Arranque de canciones y ahorro de datos
- **Mejor caché de búsquedas y canciones**: ampliada la memoria de canciones resueltas (hasta **500 temas** y enlaces guardados durante **12 horas**, identificadores de YouTube **14 días**) y ampliada la caché de búsquedas en servidor (**30 minutos**) para que repetir canciones o artistas sea casi instantáneo.
- **Precarga inteligente solo de la siguiente canción**: la app ahora precarga únicamente el siguiente tema de la cola (en lugar de 3 canciones + hasta 10 al abrir Inicio), reduciendo mucho el gasto de datos y batería.
- **Inicio rápido en 160 kbps con datos o poca señal**: en modo **Automática**, cuando vas con datos móviles, modo ahorro o mala cobertura / velocidad baja, las canciones arrancan en **160 kbps** para empezar antes; en Wi-Fi normal mantienen **320 kbps**.

## v1.9.3

### Descubrimiento y recomendaciones
- **Fila «Descubrir nuevo» separada de «Volver a escuchar»**: ahora tus favoritas de siempre no tapan la música nueva. En Inicio tienes una fila exclusiva con canciones que todavía no has escuchado, sacadas de artistas parecidos a los que más pones y sigues.
- **Radio infinita de verdad**: pulsa el icono de radio en cualquier canción o en el reproductor para iniciar una sesión continua. Además, cuando te quedan pocas canciones en la cola, MeloDix añade automáticamente temas parecidos para que la música no se pare.
- **Aprende de tus saltos y gustos**: si pasas una canción en menos de 15 segundos la recomienda menos, y con el nuevo botón de **No me interesa** (pulgar abajo) deja de salirte, con opción **Deshacer** por si pulsas sin querer.
- **Mixes diarios según la hora y tu ánimo**: cada día se crean listas automáticas como *Descubrimiento de hoy*, *Estilo [tu artista]*, *Modo mañana / tarde / noche* y *Tus esenciales*, junto con un selector de ánimo en Inicio para elegir lo que te apetece escuchar en ese momento.
- **Control de variedad de la cola**: elige desde Inicio o desde el reproductor si quieres escuchar solo **Mis favoritos**, un modo **Equilibrado** o **Descubrir** más música nueva parecida.
- **Novedades de artistas que sigues**: Inicio ahora destaca los lanzamientos recientes de los artistas que sigues con acceso directo para abrirlos y escucharlos al instante.
- **Top 100 por país**: nueva sección en **Explorar → Top 100 por país** (y acceso rápido desde Inicio) con las 100 canciones más escuchadas de 15 países, buscador interno y reproducción completa.

### Estabilidad y calidad de audio
- **Recuperación automática al cambiar de red**: si cambias de Wi-Fi a datos o recuperas cobertura en mitad de una canción, la reproducción vuelve justo en el mismo segundo sin empezar de cero.
- **Caché temporal anti-cortes**: la canción que suena y la siguiente se guardan temporalmente en tu dispositivo (hasta 6 canciones o 45 MB) para que el cambio sea instantáneo y aguante mejor túneles, ascensores o zonas con poca señal.
- **Salto más rápido a otra fuente si una falla**: si el servidor principal tarda demasiado en responder o se queda pillado, la app prueba automáticamente una alternativa antes y recuerda qué fuente va lenta en ese momento.
- **Calidad adaptativa (Wi-Fi / datos)**: prioriza **Alta calidad (320 kbps)** con Wi-Fi y **Audio ligero (160 kbps)** cuando vas con datos o señal débil para reducir cortes. Puedes elegir **Auto**, **Alta** o **Ligera** y vaciar la caché temporal en **Ajustes → Audio**.

### Consumo y rendimiento
- **Sin gastar más datos en la nube**: todas las nuevas preferencias de descubrimiento, listas diarias y memoria temporal de audio se guardan únicamente en tu dispositivo, así que el uso de tu cuenta en la nube no aumenta.

## v1.9.2

### Qué se ha arreglado
- **La portada ya se ve bien y no parpadea al abrir el reproductor**: antes, al deslizar hacia arriba desde el mini-reproductor, la carátula subía algo oscura y daba un pequeño parpadeo al terminar de abrirse. Ahora se ve nítida desde el primer momento y entra de forma suave.
- **Ya no se reinicia la canción al pulsar rápido Play/Pausa**: si tocabas dos veces seguidas el botón de Play/Pausa en Android, la canción volvía al segundo `0:00` y la barra de progreso saltaba. Ya está solucionado.
- **Ya deja pegar texto al importar listas**: en el móvil ahora funciona tanto el botón **Pegar** como mantener pulsado para pegar enlaces o listas de canciones.
- **Menú lateral más suave en móvil**: el fondo oscuro que sale detrás del menú al deslizar hacia la derecha ahora aparece y desaparece al mismo ritmo que el menú, sin cambios bruscos de tono ni retrasos.
- **Letras mejor sincronizadas y sin recortes**: la app ahora busca la letra que coincide con la duración real de la canción y evita versiones distintas (en vivo, *remix*, *slowed* o videoclips con intros largas) para que no se desfasen. Además, los versos largos ya no se cortan por el lado derecho.

## v1.9.1

### Novedades y mejoras
- **Vista previa del reproductor igual al reproductor completo**: al subir el mini-reproductor en móvil ya se ven el mismo fondo cristal, los mismos colores adaptados a la portada, la misma posición de la imagen y los mismos botones, sin saltos raros.
- **Más gestos cómodos en móvil**: ahora puedes deslizar hacia abajo para cerrar el reproductor y deslizar la portada a izquierda o derecha para cambiar de canción (con una vibración suave).
- **Letra y carátulas listas al instante**: la frase real de la canción aparece desde el primer segundo al abrir el reproductor, y las portadas y colores de las próximas canciones se van cargando por adelantado.
- **Menor consumo de datos en la nube**: el historial de escucha ocupa bastante menos espacio (hasta un 73 % menos) y se limpiaron datos antiguos repetidos. En **Together**, cuando dejas la app oculta más de minuto y medio se pausan las actualizaciones visuales para gastar menos, pero la música sigue sonando normal.

## v1.9.0

### Novedades y mejoras
- **Inicio mucho más ligero**: las escuchas antiguas se pasaron al nuevo historial diario para que la app no tenga que cargar cientos de registros cada vez que la abres.
- **Estadísticas y Wrapped mucho más rápidos**: el arranque solo descarga la última semana y el historial completo de 90 días se carga únicamente cuando entras a ver tus estadísticas, guardándose en memoria para no repetir descargas.
- **Menos uso innecesario de datos**: se eliminó una consulta duplicada en **Together** y los cambios de ajustes se agrupan antes de guardarse.

## v1.8.0

### Novedades y mejoras
- **Play/Pausa más rápido en móvil**: el botón responde al instante al soltar el dedo, sin retrasos ni toques dobles por accidente.
- **Apertura del reproductor más fluida**: deslizar hacia arriba el mini-reproductor ya no da parpadeos ni pantallazos en negro.
- **Más estabilidad y catálogo español completo**: mejoras generales de rendimiento y seguridad, y catálogo de música en español restaurado con más de 14.000 canciones.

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
