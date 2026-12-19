# Arquitectura — SiwoCut 9:16

[Inicio](../README.md) · [Compilación](BUILD_MULTIPLATFORM.md) · [Decisiones técnicas](adr/)

La versión del editor se fija en [tauri.conf.json](../src-tauri/tauri.conf.json). El formato de proyecto tiene su propia versión, `0.23`, definida en [projectDefaults.ts](../client/src/lib/projectDefaults.ts). El lector admite también los formatos `0.17` a `0.22`.

## Capas actuales

```text
Cliente (client/)          React 18 + Tailwind + TypeScript estricto
  Editor UI · Reducer puro · BackendAdapter (solo Tauri)
      │  IPC tipado (tauri-specta + Request binario)
      │  HTTP Range local 127.0.0.1 (codecut-media-server)
Shell Tauri (src-tauri/)   Comandos finos, diálogos, prefs atómicas, eventos
Núcleo puro (crates/codecut-core)  Modelos, validación, pipeline FFmpeg, jobs
Motores                    codecut-engine-cli (desktop) · codecut-engine-android (Android ARM64)
```

## Mapa del repositorio

| Directorio | Responsabilidad |
| --- | --- |
| [client/src](../client/src/) | Interfaz React, edición, vista previa y línea de tiempo |
| [src-tauri](../src-tauri/) | Ventana nativa, comandos IPC, proyectos, preferencias y puente Android |
| [codecut-core](../crates/codecut-core/) | Modelos, validación, grafo FFmpeg, trabajos y cola |
| [codecut-engine-cli](../crates/codecut-engine-cli/) | Procesos de escritorio, aceleración por hardware e importación desde YouTube |
| [codecut-engine-android](../crates/codecut-engine-android/) | MediaCodec, archivos de la galería y perfil de exportación móvil |
| [codecut-media-server](../crates/codecut-media-server/) | Lectura por rangos para el reproductor local |
| [assets/fonts](../assets/fonts/) | Fuentes que comparten la vista previa y la exportación |
| [scripts](../scripts/) | Descarga de herramientas, compilación de FFmpeg y configuración de Android |

## Frontera del cliente

El [adaptador del cliente](../client/src/lib/backend/) concentra las llamadas IPC.

- `adapter.ts` — interfaz `BackendAdapter` (`health`, `media`, `export`, `youtube`, `project`, `prefs`, `capabilities`).
- `tauriAdapter.ts` — implementación única Tauri v2 (`invoke` + eventos `export-progress`/`youtube-progress`, diálogos nativos, drag-and-drop nativo con `mediaId`/`sourcePath`, proyecto y preferencias en `app_data_dir`).
- `bindings.ts` — generado por `tauri-specta` al arrancar la app en debug; prohibido editarlo a mano tras generarlo.
- `index.ts` — reexporta `backend = tauriBackend`.

Ningún componente ni hook llama a `fetch`, `XMLHttpRequest`, `EventSource` ni `invoke` fuera de `client/src/lib/backend/`.

## Preferencias nativas

Las preferencias de usuario (`custom-templates`, `custom-themes`, `workspace-layout`) se persisten en `app_data_dir/prefs/*.json` mediante `src-tauri/src/commands/prefs.rs` (`read_app_pref` / `write_app_pref`, con lista blanca cerrada de claves, validación JSON y escritura atómica `.tmp` + `rename`). Al iniciar en `client/src/main.tsx`, `prefsStorage.ts` hidrata la caché síncrona y realiza una migración única desde `localStorage` cuando existen datos previos.

## Flujo de exportación

El [cliente](../client/src/lib/exportRequest.ts) prepara los PNG de uno en uno y reutiliza los textos y avatares idénticos. `tauriAdapter` abre una sesión temporal (`begin_export_staging`), transfiere cada overlay PNG por `upload_export_overlay` (`InvokeBody::Raw` binario con cabeceras en escritorio; `InvokeBody::Json` base64 en Android WebView, con validación previa de firma PNG y cuota total de `512 MB` por sesión), inicia `start_export_command` con `mediaIds` y `stagingId`, recibe eventos tipados `export-progress` y guarda el MP4 con `save_export` (diálogo nativo «Guardar como…» en escritorio o `Movies/SiwoCut/` vía `MediaStore` en Android).

## Flujo de medios

Lectura directa desde disco registrada en `codecut-media-server` (token 256 bits, `mediaId` opaco, `Range` 206), hasta `50` archivos de video y `120` clips. En escritorio no existe tope artificial de `1 GB` por video local (solo validación de archivo legible y no vacío). En Android, `pick_native_media` usa `ACTION_OPEN_DOCUMENT` (`SiwoCutAndroidPlugin.kt`) para obtener permisos SAF persistibles, resuelve `content://` en caché confinada (`siwocut-saf-cache`, presupuesto de `2 GB` con evicción LRU que protege medios activos y copias `.tmp`, y aviso suave en UI desde `1.5 GB`) sin tocar los originales de la galería y guarda los MP4 finales en `Movies/SiwoCut/` vía `MediaStore`.

Los metadatos derivados pesados (`duration`, `thumbnail`, `waveform` y tiles JPEG del timeline) se almacenan aparte en `app_cache_dir/media-cache/` (`src-tauri/src/media_cache.rs`, índice SHA-256 por `mediaFingerprint`, tope LRU de `256 MB`, escritura atómica). El documento conserva todos los archivos del pool, enlaza clips y PIP por `fileId` estable (manteniendo `fileName` como respaldo para proyectos `0.17`/`0.18`), guarda `exportConfig` y metadatos del documento (`projectId`, `name`, `createdAt`, `updatedAt`) fuera del undo, y saca `waveform`/`filmstripBase64` del autoguardado. Todas las escrituras de proyecto y autoguardado usan `paths::write_file_atomic`, y `write_project_path` restringe el guardado directo a rutas autorizadas en la sesión actual.

## Biblioteca local, `.siwocut` y re-vinculación

El editor permite guardar un proyecto en la biblioteca o en un archivo elegido por el usuario.

- **Biblioteca local (`src-tauri/src/project_library.rs`):** cada proyecto gestionado vive en `app_data_dir/projects/<projectId>/` con `project.json`, `autosave.json`, `cover.jpg` y `assets/<assetId>` (avatares y capas de imagen externalizados al guardar en biblioteca, con límite estricto de ID ASCII y firma de imagen verificada). El índice atómico `app_data_dir/projects-index.json` lista proyectos locales y hasta `25` externos recientes ordenados por `updatedAt`.
- **Archivos `.siwocut` portables:** El JSON guarda referencias a los videos y admite hasta 32 MiB. [projectImages.ts](../client/src/lib/projectImages.ts) agrupa las imágenes repetidas en `imageAssets` y resuelve `inline:<índice>` al abrir. Se mantiene la lectura de `.codecut` y `.json`. `tauri.conf.json` registra `.siwocut` (y `.codecut` legado) en `fileAssociations` y `src-tauri/src/lib.rs` captura argumentos iniciales del SO o `RunEvent::Opened` (`open-project-requested`) para abrirlos directamente. En escritorio, `paths::migrate_legacy_app_data` copia al primer arranque la biblioteca y las preferencias desde el antiguo `app_data_dir` de `com.codecut.editor` sin borrar el original.
- **Re-vinculación por carpeta (`relink_media_folder`):** si faltan `N` medios al abrir un proyecto en escritorio, `PendingFilesBanner` ofrece *«Re-vincular carpeta…»* escaneando recursivamente y emparejando por nombre + tamaño, huella `size` o nombre exacto.
- **Sesión y seguridad al cerrar:** `useProjectState` rastrea `projectSession` (`currentProjectId`, `storageKind`, `isDirty`, `lastSavedAt`), habilita `Ctrl+S` / `Ctrl+Shift+S` y activa `useExitConfirmation(hasFiles && isDirty)` más confirmación antes de cambiar o crear proyecto.

## Pista de audio independiente y normalización `loudnorm` (`ADR-010`)

- **Soporte de audio en medios:** `MediaRegistry`, `codecut-media-server` (incluidos `.flac`/`.opus`), `pick_native_audio` (filtro desktop + `audio/*` SAF en Android), `probe_media`, `extract_waveform` y `relink_media_folder` aceptan archivos de solo audio además de permitir reutilizar el stream `[i:a]` de cualquier video importado en el pool.
- **Normalización por clip (`-14 LUFS`):** `MediaEngine::analyze_loudness` mide sonoridad integrada antes de armar el grafo únicamente para clips con `audio.normalize = true`, `has_audio != false` y `!mute`, persiste el resultado en `temp_root/loudness-cache/` y participa en la clave `clip-base-v3` de `clip_cache.rs` sin invalidar clips intactos.
- **Mezcla global (`audio_graph.rs`) y preview (`audioTrackPlayer.ts`):** los clips de audio en tiempo global se mezclan tras las transiciones con `atrim`, `aloop`, `afade`, `volume`, `adelay`, envolvente de *ducking* sobre los intervalos audibles principales y `amix=normalize=0` + `alimiter`; el preview sincroniza `<audio>` + `AudioContext` con `playbackClock` aplicando exactamente los mismos intervalos de *ducking*.

## Capas de imagen / stickers / portadas (`ADR-011`)

- **Importación y límites:** `pick_native_images` selecciona múltiples imágenes PNG/JPEG/WebP de hasta `15 MB` en escritorio (diálogo nativo) y Android (`SiwoCutAndroidPlugin.pickImage`), validando firma mágica. Cada clip admite hasta `30` capas y el request admite hasta `360` archivos PNG rasterizados (`MAX_IMAGE_OVERLAY_FILES`) dentro de la cuota de staging de `512 MB`.
- **Persistencia de imágenes.** Al guardar en biblioteca local, los `dataUrl` de `imageLayers[]` se externalizan como `assets/img-<assetId>.img` (`save_project_asset` / `load_project_asset`) manteniendo portabilidad inline en `.siwocut`.
- **Render 1:1 y exportación:** `imageLayerOverlay.ts` rasteriza cada `ClipImageLayer` con anclaje centrado `(0.5, 0.5)`, `borderRadius` y margen de sombra exacto sobre `OverlayKind::Image`; `codecut-core/src/pipeline/image_graph.rs` los compone sobre PIP/scrims/barras y por debajo de textos y `xfade` compartiendo `text_graph::append_animated_overlay_filter`.

## Color por clip y fondos alternativos (`ADR-011`)

- **Color y fondo desde el formato 0.22.** `ProjectClip.color` (`ClipColor`: `brightness`, `contrast`, `saturation`, `vignette`, `preset`) y `ProjectMeta.background` (`BackgroundSpec`: `mode` `'blur' | 'solid' | 'gradient' | 'cover'`, `color`, `gradientFrom`, `gradientTo`, `gradientAngle`), manteniendo retrocompatibilidad con `blur` / `blurEnabled`.
- **Grafo FFmpeg (`clip_graph.rs`) y caché (`clip_cache.rs`):** `eq` + `vignette` se aplican sobre el clip principal (y encuadre completo en `cover`), `gradient` genera un frame estático `36x64` escalado bilinear, y `clip-base-v3` incluye `ClipColor` y `ResolvedBackground` en el hash SHA-256.

## Modelo de documento

El historial de edición vive en [useProjectState](../client/src/hooks/useProjectState.ts). Solo [reduceProjectDocument](../client/src/lib/projectDocument.ts) modifica el documento. Los archivos, la reproducción, la selección, el zoom, la distribución de paneles y `exportConfig` quedan fuera del historial. La [guía del repositorio](../AGENTS.md#modelo-que-no-se-puede-romper) recoge los invariantes del modelo.

## DAG de crates (obligatorio)

- `codecut-core` no depende de `tauri`, `axum` ni de motores.
- `codecut-engine-cli` y `codecut-engine-android` dependen solo de `codecut-core`.
- `src-tauri` ensambla core + motor + media-server + persistencia en `app_data_dir`.
- Ningún comando en `src-tauri/src/commands/` construye filtros ni ejecuta procesos.

## Invariante de seguridad #1

Los videos de entrada del usuario (`UserMediaPath`) son solo lectura y nunca se borran. Solo `ManagedTempDir` —directorio único por job con overlays PNG, `filter_script.txt`, `text_*.txt` y el MP4 temporal—, `clip-cache/`, `media-cache/` y las carpetas de proyecto confinadas en `app_data_dir/projects/<projectId>/` (bajo borrado explícito `delete_library_project` con validación de ID ASCII) pueden eliminarse, verificando confinamiento canónico.

## Antecedentes

El historial conserva los planes originales de [migración a Rust y Tauri](https://github.com/Kokeeu/SiwoCut/blob/3227d38b05ced97fc8b6374bed4bed3e35158e4d/docs/PLAN_MIGRACION_RUST_TAURI.md), [evolución del editor](https://github.com/Kokeeu/SiwoCut/blob/cedeed3efaa34744d15e2054e1886f6302b041e1/plan.md) y [rediseño móvil](https://github.com/Kokeeu/SiwoCut/blob/3227d38b05ced97fc8b6374bed4bed3e35158e4d/plan.md). Las decisiones aceptadas se documentan en [docs/adr](adr/).
