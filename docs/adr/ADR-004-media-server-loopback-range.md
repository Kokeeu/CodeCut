# ADR-004 — Micro-servidor local `127.0.0.1` con `Range`

- Estado: aceptado (Fase 0)
- Fecha: 2026-12-13

## Contexto

En Tauri, `<video>` necesita scrubbing y frame-step fluidos. `asset://` es inestable con seeks grandes en WebView2 y cargar blobs completos agota RAM. Además, `timelineThumbnails.js` captura frames con `crossOrigin = 'anonymous'`: sin CORS correcto el canvas queda contaminado.

## Decisión

Un micro-servidor en `127.0.0.1` con puerto efímero que exige token aleatorio de 256 bits por sesión y un `mediaId` opaco previamente autorizado. Nunca acepta una ruta arbitraria en la URL. Implementa `HEAD`, `GET`, `Accept-Ranges: bytes`, `206`, `416` y CORS restringido al origen exacto del WebView.

## Consecuencias

- El registro de rutas es explícito: solo se sirven archivos elegidos por el usuario vía diálogo nativo o drag-and-drop.
- `UserMediaPath` es solo lectura; jamás entra en limpieza. Solo `ManagedTempDir` se borra (invariante #1 del plan).
- En la Fase 0 (modo navegador) no se crea este servidor: la importación sigue con `File` + `objectURL`.
