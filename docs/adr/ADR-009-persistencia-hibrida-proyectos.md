# ADR-009 — Caché persistente de medios y persistencia híbrida (`PROJECT_VERSION 0.19`)

- Estado: aceptado (Fase 1 de evolución v0.19; completado en Fase 2)
- Fecha: 2026-12-16

## Contexto

En `v0.18.1`, Codecut heredaba tres cuellos de botella del modelo web previo:

1. `useProjectAutosave` serializaba `waveform` y `filmstripBase64` dentro de `autosave.json` cada 2 segundos, provocando escrituras grandes y repetitivas.
2. El guardado `.json` (`PROJECT_VERSION 0.18`) enlazaba clips y PIP por `fileName` (colisionaba si dos carpetas distintas tenían archivos con el mismo nombre), descartaba los medios del pool no colocados en el timeline y no persistía `exportConfig`.
3. `save_project_file` usaba `std::fs::write` directo sobre el destino en escritorio en lugar de escritura atómica, y no existía mecanismo seguro para guardar directo sobre una ruta ya abierta sin repetir diálogo.

## Decisión

1. **Caché de medios separada en `app_cache_dir/media-cache/` (`src-tauri/src/media_cache.rs`):**
   - Cada entrada (`<sha256>.json`) se indexa por `mediaFingerprint` (`name` + `size` + `mtimeMs`, con respaldo de ruta/URI cuando falta `mtimeMs`) y almacena `duration`, `thumbnail`, `waveform` y `frames` (tiles JPEG del timeline).
   - Escritura atómica vía `paths::write_file_atomic`, limpieza de temporales `*.tmp` al arrancar y evicción LRU automática con tope de `256 MB` (`DEFAULT_MEDIA_CACHE_MAX_BYTES`).
   - `useProjectAutosave` elimina `waveform` y `filmstripBase64` del payload; el autoguardado pasa a ocupar pocos kilobytes.
2. **Esquema `PROJECT_VERSION 0.19` (retrocompatible con `0.17` y `0.18`):**
   - Los clips y PIP persisten su `fileId` estable (manteniendo `fileName` como respaldo para abrir proyectos `0.17` y `0.18`).
   - `files[]` conserva todos los archivos del pool (incluidos los aún no añadidos al timeline).
   - Se persisten `exportConfig` (validado con `sanitizeExportConfig`) y metadatos ligeros del documento (`projectId`, `name`, `createdAt`, `updatedAt`) fuera del historial de undo.
3. **Endurecimiento de persistencia y rutas autorizadas (`src-tauri/src/commands/project.rs`):**
   - Helper compartido `paths::write_file_atomic` (`*.tmp.<uuid>` + `rename`) aplicado a `save_project_file`, `save_autosave`, `write_project_path`, `prefs.rs` y `media_cache.rs`.
   - `AppState.authorized_project_paths` registra únicamente las rutas elegidas por el usuario en diálogos nativos de abrir/guardar durante la sesión; `write_project_path` solo escribe si la ruta normalizada pertenece a ese conjunto.
4. **Sin duplicar videos (modelo híbrido Opción C, completado en Fase 2):**
   - El archivo de proyecto sigue guardando referencias (`fileId`, `sourcePath`, `sourceUri`, `mediaFingerprint`) sin empaquetar copias de video en `.zip`.

## Consecuencias

- Reabrir un video ya procesado recupera `waveform`, `thumbnail` y tiles del timeline desde `media-cache/` sin volver a ejecutar `ffprobe`/`extract_waveform` ni decodificar fotogramas.
- Dos videos homónimos en carpetas distintas se distinguen de forma determinista por `fileId` y `sourcePath`.
- Queda lista la base segura para la biblioteca gestionada en `app_data_dir/projects/`, el ciclo `.codecut` (`Ctrl+S` / `Ctrl+Shift+S`) y «Re-vincular carpeta» en Fase 2.
