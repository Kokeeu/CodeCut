# ADR-006 — Runtime JS independiente para `yt-dlp`

- Estado: aceptado (Fase 0)
- Fecha: 2026-12-13

## Contexto

Hoy `server/lib/youtubeDownloader.js` pasa `--js-runtimes node:${process.execPath}`. Sin Node.js en producción, YouTube puede fallar al resolver firmas.

## Decisión

El motor nativo resuelve un runtime JS ligero en orden: `deno` → `node` → `bun` → `qjs`, y lo expone en `health` con aviso claro si falta. Nunca se exige instalar Node al usuario final.

## Consecuencias

- En la Fase 0 el servidor Node actual no cambia: sigue pasando su propio runtime.
- En la Fase 2/3, `codecut-engine-cli/src/youtube.rs` implementa la detección y el sidecar `deno` opcional se gestiona con `scripts/fetch-binaries.mjs` con SHA-256.
- YouTube sigue siendo solo videos públicos individuales: sin playlists, directos, cookies ni contenido protegido.
