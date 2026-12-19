# Protocolo de Optimización y Pruebas de Rendimiento (MeloDix)

> **Solo desarrollo / repositorio.** Esta carpeta (`perf/`) **NO** se incluye en:
> - La APK de Android (`capacitor.config.json` usa únicamente `webDir: "dist"`).
> - La app de escritorio de PC (`.github/workflows/build-desktop.yml` empaqueta solo la lista blanca `electron/**/*`, `dist/**/*`, `dist-electron/**/*`, `data/*.json`, iconos concretos, `public/descargas.html` y `package.json`).
> - El bundle web de producción (`dist/`).

---

## Regla de ejecución (cada 3 mensajes)

Todos los asistentes / sesiones que trabajen en este repositorio deben seguir este ciclo:

1. **Contador de cambios / mensajes:** cada **3 mensajes del usuario** (o inmediatamente después de un cambio grande en `src/`, `server.ts`, `vite.config.ts` o dependencias), ejecutar el benchmark:
   ```bash
   node perf/run-benchmark.mjs
   ```
2. **Registrar el resultado:** añadir la nueva fila generada en `perf/REPORTES.md` y comprobar `perf/metrics.json`.
3. **Detectar regresiones:** si respecto a la última medición válida ocurre cualquiera de estos casos, avisar al usuario y proponer una optimización concreta:
   - El tiempo de `tsc --noEmit` o `vite build` sube **> 15%**.
   - El peso total de JS en `dist/` (gzip) sube **> 10%**.
   - Algún endpoint local tarda **> 800 ms** de forma repetida (o **> 200 ms** en catálogos locales).
   - Cualquier archivo de `perf/` aparece dentro de `dist/`.
4. **Antes de optimizar:** leer siempre `perf/REPORTES.md` y `perf/metrics.json` para tener contexto histórico real (qué ya se midió, qué tarda más y qué cuellos de botella existen).
5. **No contaminar builds:** nunca importar nada de `perf/` desde `src/`, `server.ts`, `electron/` ni copiar archivos de `perf/` a `public/`.

---

## Qué mide `perf/run-benchmark.mjs`

| Métrica | Cómo se mide | Objetivo orientativo |
|---|---|---|
| TypeScript (`tsc --noEmit`) | Tiempo real de ejecución | < 8 s |
| Build web (`vite build`) | Tiempo real de ejecución | < 10 s |
| Tamaño `dist/` total | Suma de bytes en `dist/` | Lo más bajo posible |
| JS principal (raw / gzip) | Suma de `dist/assets/*.js` | Vigilar crecimiento |
| Top 5 chunks JS | Archivos `.js` más pesados | Dividir con `lazy()` si crecen |
| Latencia HTTP local | `GET` a `http://127.0.0.1:3000` | `/` < 100 ms, catálogos < 200 ms |
| Verificación de exclusión | Comprueba que `dist/perf` no existe | Siempre `false` |

---

## Qué revisar si algo se vuelve lento

- **Chunks JS grandes:** usar `lazy()` + `Suspense` en vistas o modales pesados y revisar `manualChunks` en `vite.config.ts`.
- **Imágenes en `public/assets/aistudio/`:** confirmar que `prune-unused-aistudio-dist-assets` sigue eliminando capturas sin referencia al hacer build.
- **API lenta en `server.ts`:** revisar caché en memoria, timeouts y llamadas externas en paralelo (`Promise.allSettled`).
- **Renderizado en PC/móvil:** revisar efectos sin limpiar, listas muy largas y listeners globales.
