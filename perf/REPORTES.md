# Historial de Rendimiento y Optimización — MeloDix

Esta carpeta **no** se incluye en la APK (`webDir: "dist"`), ni en la app de PC (`build-desktop.yml`), ni en `dist/`.
Para ejecutar una nueva medición (cada **3 mensajes** o tras cambios importantes), usar:

```bash
node perf/run-benchmark.mjs
```

---

## Tabla de mediciones

| Fecha (UTC) | `tsc --noEmit` | `vite build` | `dist/` total | JS total (gzip) | `GET /` | `/api/catalog/spanish/artists` | `/api/music/explore` | Exclusión `perf/` |
|---|---:|---:|---:|---:|---:|---:|---:|---|
| 2026-12-19 17:47 | 2461 ms | 5062 ms | 8.50 MB | 529.6 KB gz | 115 ms | 5 ms | 21 ms | OK |
| 2026-12-19 17:53 | 2093 ms | 4753 ms | 8.50 MB | 529.6 KB gz | 103 ms | 5 ms | 11 ms | OK |
| 2026-12-19 18:07 | 2341 ms | 5058 ms | 8.50 MB | 529.6 KB gz | 116 ms | 5 ms | 16 ms | OK |
| 2026-12-19 18:11 | 2068 ms | 4899 ms | 8.50 MB | 529.6 KB gz | 104 ms | 4 ms | 22 ms | OK |
| 2026-12-19 18:17 | 2355 ms | 4983 ms | 8.50 MB | 529.6 KB gz | 104 ms | 5 ms | 20 ms | OK |
| 2026-12-19 18:23 | 2255 ms | 4923 ms | 8.50 MB | 529.6 KB gz | 100 ms | 7 ms | 20 ms | OK |
| 2026-12-19 18:28 | 2255 ms | 4689 ms | 8.50 MB | 529.6 KB gz | 105 ms | 4 ms | 22 ms | OK |
| 2026-12-19 18:33 | 1916 ms | 4672 ms | 8.50 MB | 529.6 KB gz | 113 ms | 6 ms | 15 ms | OK |
| 2026-12-19 18:41 | 2066 ms | 4945 ms | 8.50 MB | 529.6 KB gz | 110 ms | 7 ms | 15 ms | OK |
| 2026-12-19 18:45 | 2219 ms | 5543 ms | 8.50 MB | 529.6 KB gz | 117 ms | 6 ms | 17 ms | OK |
| 2026-12-19 18:52 | 1854 ms | 4697 ms | 8.51 MB | 529.9 KB gz | 99 ms | 6 ms | 15 ms | OK |
| 2026-12-19 18:58 | 1905 ms | 4561 ms | 8.51 MB | 530.2 KB gz | 108 ms | 12 ms | 15 ms | OK |
| 2026-12-19 19:08 | 1910 ms | 4620 ms | 8.51 MB | 530.2 KB gz | 99 ms | 4 ms | 13 ms | OK |
| 2026-12-19 19:14 | 2176 ms | 4918 ms | 8.53 MB | 536.5 KB gz | 101 ms | 4 ms | 15 ms | OK |

---

## Detalle del baseline inicial (2026-12-19 17:47 UTC)

- **Archivos en `dist/`:** 41 archivos (8.50 MB totales)
- **JS total:** 1977.3 KB raw / 529.6 KB gzip
- **CSS total:** 184.8 KB raw / 26.0 KB gzip
- **Top 5 chunks JS:**
  1. `assets/firebase-BSeuVzJs.js` — 574.2 KB (170.8 KB gz)
  2. `assets/react-vendor-DeBUAFtw.js` — 394.5 KB (118.8 KB gz)
  3. `assets/index-HhN57Zxv.js` — 347.3 KB (89.7 KB gz)
  4. `workbox-afac4cd2.js` — 170.4 KB (37.1 KB gz)
  5. `assets/TogetherView-BmIsgaHt.js` — 93.3 KB (15.7 KB gz)
- **Endpoints locales (`http://127.0.0.1:3000`):**
  - `/` — `200` en 115 ms (3.4 KB)
  - `/api/music/explore` — `200` en 21 ms (27.8 KB)
  - `/api/catalog/spanish/artists` — `200` en 5 ms (0.1 KB)
  - `/api/catalog/latin/artists` — `200` en 16 ms (82.1 KB)
  - `/api/music/suggest?q=bad` — `200` en 179 ms (1.3 KB)

### Observaciones iniciales para próximas optimizaciones
- **Puntos fuertes:** El compilado de TypeScript (2.5 s), el build (5.1 s) y la caché de los endpoints principales (`/api/music/explore` en 21 ms, catálogos en 5–16 ms) van muy rápidos.
- **Cosas a vigilar:** El tamaño total de `dist/` es 8.50 MB mientras que JS+CSS suman ~2.16 MB raw; el resto son assets estáticos (imágenes/GIF/iconos). También `firebase` (170.8 KB gz) es el chunk JS más grande.
