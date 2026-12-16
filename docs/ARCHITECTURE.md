# Arquitectura — Codecut 9:16

> Estado: Fases 0–6 completadas (migración Rust + Tauri v2 + TypeScript estricto + Android offline + CI/CD + optimizaciones de pipeline cerradas; `codecut-server` LAN opcional según ADR-005). El cliente es 100 % TypeScript estricto (`allowJs: false`) y el backend está consolidado en el workspace Rust + Tauri v2 (`codecut-engine-cli` en escritorio y `codecut-engine-android` en Android).

## Capas objetivo

```text
Cliente (client/)          React 18 + Tailwind + TypeScript
  Editor UI · Reducer puro · BackendAdapter
      │  IPC tipado (Tauri) o HTTP (legacy/LAN)
      │  HTTP Range local 127.0.0.1 (solo Tauri)
Shell Tauri (src-tauri/)   Comandos finos, diálogos, eventos
Núcleo puro (crates/codecut-core)  Modelos, validación, pipeline FFmpeg, jobs
Motores                    codecut-engine-cli (desktop) · codecut-engine-android (Fase 5)
                           codecut-server (opcional, post-Fase 5)
```

## Frontera del cliente (desde la Fase 0)

Todo acceso a red pasa por `client/src/lib/backend/`:

- `adapter.ts` — interfaz `BackendAdapter` (`health`, `media`, `export`, `youtube`, `capabilities` y `project` opcional: guardado/apertura/autoguardado nativo y revinculación).
- `httpAdapter.ts` — implementación HTTP opcional (`/api/...` + SSE, prevista para offload LAN con `codecut-server` opcional post-Fase 5). Es el único lugar con `fetch`, `XMLHttpRequest` y `EventSource`.
- `tauriAdapter.ts` — implementación principal Tauri v2 (`invoke` + eventos `export-progress`/`youtube-progress`, diálogo nativo, drag-and-drop con `mediaId`/`sourcePath` y export sin subir videos). `index.ts` la elige cuando detecta el runtime Tauri.
- `bindings.ts` — generado por `tauri-specta` al arrancar la app en debug; prohibido editarlo a mano tras generarlo.

Ningún componente ni hook llama a `fetch('/api/...')` ni crea `EventSource` fuera de esa carpeta.

## Flujo de export

1. **Tauri (escritorio y Android):** `tauriAdapter` abre una sesión temporal (`begin_export_staging`), sube cada overlay PNG por `upload_export_overlay` (`InvokeBody::Raw` binario con cabeceras en escritorio; `InvokeBody::Json` base64 en Android WebView, con validación previa de firma PNG y cuota total por sesión), inicia `start_export_command` con `mediaIds` y `stagingId`, recibe eventos tipados `export-progress` y guarda el MP4 con `save_export` (diálogo nativo «Guardar como…» en escritorio o `Movies/Codecut/` vía `MediaStore` en Android). Desaparece la subida multipart de gigabytes.
2. **Adaptador HTTP opcional (`httpAdapter`):** construye `FormData` (`createExportFormData`), sube a `POST /api/trim`, escucha `GET /api/trim/progress/:jobId` (SSE) y descarga el MP4 (previsto para el servidor LAN opcional post-Fase 5).

## Flujo de medios

- **Tauri (escritorio y Android):** lectura directa desde disco registrada en `codecut-media-server` (token 256 bits, `mediaId` opaco, `Range` 206). En Android, `pick_native_media` usa `ACTION_OPEN_DOCUMENT` (`CodecutAndroidPlugin.kt`) para obtener permisos SAF persistibles, resuelve `content://` en caché confinada (`codecut-saf-cache`, tope 2 GB con evicción LRU que protege medios activos y copias `.tmp`) sin tocar los originales de la galería y guarda los MP4 finales en `Movies/Codecut/` vía `MediaStore`. `PROJECT_VERSION 0.18` añade `sourcePath`/`sourceUri`/`mediaFingerprint` de forma aditiva; si una ruta o URI falta se ofrece «Re-vincular archivo» sin perder clips ni textos.
- **Modo navegador (fallback):** `VideoUploader` lee `File`/`FileList`, extrae metadata con `<video>` y persiste hasta 200 MB en IndexedDB (`codecut-media`).

## Modelo de documento

El documento con undo vive en `useProjectState` y solo cambia por `reduceProjectDocument` (`lib/projectDocument.ts` desde la Fase 0). Fuera del undo: archivos, reproducción, clip activo, texto seleccionado, zoom y `exportConfig`. Ver `AGENTS.md` raíz e invariantes de `plan.md` §4.

## DAG de crates (obligatorio)

- `codecut-core` no depende de `tauri`, `axum` ni de motores.
- `codecut-engine-cli` y `codecut-engine-android` dependen solo de `codecut-core`.
- `src-tauri` y `codecut-server` ensamblan core + motor + media-server.
- Ningún comando en `src-tauri/src/commands/` construye filtros ni ejecuta procesos.

## Invariante de seguridad #1

Los videos de entrada del usuario (`UserMediaPath`) son solo lectura y nunca se borran. Solo `ManagedTempDir` —directorio único por job con overlays PNG, `filter_script.txt`, `text_*.txt` y el MP4 temporal— puede eliminarse, verificando confinamiento canónico dentro de `temp_root`.
